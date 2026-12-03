import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import fc from 'fast-check'
import { afterEach, describe, expect, it } from 'vitest'
import {
  STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT,
  studyChatIpcArgumentSchemas,
  studyChatIpcMethods,
} from '@ontolearn/contracts'
import {
  buildDeepSeekStudyPayload,
  mapDeepSeekHttpError,
  maskSecretFromMessage,
  MAX_PUBLIC_TOPIC_HINT_CHARS,
  normalizePublicTopicHint,
  parseDeepSeekStudyResponse,
} from '../../apps/desktop/src/main/study-chat/deepseek-client'
import {
  createTestSafeStorageAdapter,
  StudyChatService,
} from '../../apps/desktop/src/main/study-chat/study-chat-service'
import {
  resolveDeepSeekEndpoint,
  sanitizeCitationUrl,
} from '../../apps/desktop/src/main/study-chat/url-guard'

const tempDirs: string[] = []
const servers: http.Server[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ontolearn-w10-study-chat-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve())
        }),
    ),
  )
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

const FORBIDDEN_PROJECT_TOOLS = [
  'ontology_read',
  'ontology_propose',
  'mapping_propose',
  'query_draft',
  'query_execute',
  'quality_check',
  'reasoning_run',
  'behavior_test',
  'scenario_run',
  'result_read',
]

describe('W10 StudyChat property-based security & boundary invariants', () => {
  it('never registers local project tools, strips tools when webSearch=false, and locks webSearch=true to deepseek-flash + deepseek_web_search', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 500 }),
        fc.constantFrom('deepseek-flash' as const, 'deepseek-chat' as const),
        fc.boolean(),
        fc.boolean(),
        fc.option(fc.string({ minLength: 1, maxLength: 200 }), { nil: null }),
        (message, defaultModel, webSearch, thinking, topicHint) => {
          const payload = buildDeepSeekStudyPayload({
            message,
            defaultModel,
            webSearch,
            thinking,
            publicTopicHint: topicHint,
          })
          const serialized = JSON.stringify(payload)
          for (const forbiddenTool of FORBIDDEN_PROJECT_TOOLS) {
            expect(serialized).not.toContain(`"name":"${forbiddenTool}"`)
          }
          if (!webSearch) {
            expect(payload.tools).toBeUndefined()
            expect(payload.model).toBe(defaultModel)
          } else {
            expect(payload.model).toBe('deepseek-flash')
            expect(payload.tools).toEqual([
              { type: 'deepseek_web_search', name: 'deepseek_web_search' },
            ])
          }
          const sys = payload.messages[0]!.content
          const expectedHint = normalizePublicTopicHint(topicHint)
          if (!expectedHint) {
            expect(sys).not.toContain('当前公开学习主题：')
          } else {
            const idx = sys.indexOf('当前公开学习主题：')
            expect(idx).toBeGreaterThanOrEqual(0)
            const suffix = sys.slice(idx + '当前公开学习主题：'.length)
            expect(suffix).toBe(expectedHint)
            expect(suffix.length).toBeLessThanOrEqual(MAX_PUBLIC_TOPIC_HINT_CHARS)
            expect(suffix).not.toMatch(/[\r\n\t]/)
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('sanitizeCitationUrl permits only credential-free https URLs and rejects all non-https schemes', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('http:', 'file:', 'javascript:', 'data:', 'ftp:'),
        fc.webUrl(),
        (badScheme, rawWebUrl) => {
          const parsed = new URL(rawWebUrl)
          const bad = `${badScheme}//${parsed.host}${parsed.pathname}`
          expect(sanitizeCitationUrl(bad)).toBeNull()
          const withCreds = `https://user:pass@${parsed.host}/path`
          expect(sanitizeCitationUrl(withCreds)).toBeNull()
          const good = `https://${parsed.host}${parsed.pathname}`
          expect(sanitizeCitationUrl(good)).toBe(new URL(good).toString())
        },
      ),
      { numRuns: 60 },
    )
  })

  it('resolveDeepSeekEndpoint ignores overrides when packaged or non-loopback', () => {
    expect(
      resolveDeepSeekEndpoint(
        { ONTOLEARN_STUDY_CHAT_TEST_ENDPOINT: 'http://127.0.0.1:9999/chat/completions' },
        true,
      ),
    ).toBe(STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT)

    expect(
      resolveDeepSeekEndpoint(
        { ONTOLEARN_STUDY_CHAT_TEST_ENDPOINT: 'https://evil.example.com/chat' },
        false,
      ),
    ).toBe(STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT)

    expect(
      resolveDeepSeekEndpoint(
        { ONTOLEARN_STUDY_CHAT_TEST_ENDPOINT: 'http://127.0.0.1:43210/chat/completions' },
        false,
      ),
    ).toBe('http://127.0.0.1:43210/chat/completions')
  })

  it('maskSecretFromMessage redacts all secret occurrences and contracts stay strict', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 8, maxLength: 64 }), (secret) => {
        const errorText = `HTTP 401 failed with Bearer ${secret} at endpoint`
        expect(maskSecretFromMessage(errorText, secret)).not.toContain(secret)
      }),
    )
    expect(Object.keys(studyChatIpcMethods)).toHaveLength(9)
    expect(
      studyChatIpcArgumentSchemas['studyChat:send'].safeParse({
        requestId: randomUUID(),
        message: '解释 OWA',
        webSearch: true,
        thinking: false,
        projectId: 'should-fail-strict',
      }).success,
    ).toBe(false)
  })
})

describe('W10 StudyChatService unit and loopback integration tests', () => {
  it('fails closed on Linux when safeStorage backend is basic_text', async () => {
    const dir = await makeTempDir()
    const service = await StudyChatService.open({
      storageDir: dir,
      endpoint: STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT,
      platform: 'linux',
      encryption: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'basic_text',
        encryptString: () => Buffer.from('x'),
        decryptString: () => 'x',
      },
    })
    const res = await service.saveKey({ apiKey: 'sk-test-secret-123456' })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.code).toBe('CREDENTIAL_UNAVAILABLE')
    service.close()
  })

  it('saves encrypted key without plaintext on disk, runs loopback chat + web_search citations, handles errors and clearKey', async () => {
    const capturedBodies: Array<{ auth: string | undefined; body: Record<string, unknown> }> = []
    let nextStatus = 200
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk) => chunks.push(chunk as Buffer))
      req.on('end', () => {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
        capturedBodies.push({ auth: req.headers.authorization, body: parsed })
        if (nextStatus !== 200) {
          res.writeHead(nextStatus, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'auth error' } }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            model: parsed.model,
            choices: [
              {
                message: {
                  content: '这是对 OWL 与 SHACL 的清晰解答。',
                  citations: [
                    { title: 'W3C OWL 2', url: 'https://www.w3.org/TR/owl2-primer/' },
                    { title: 'Unsafe link', url: 'javascript:alert(1)' },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 80, total_tokens: 120 },
          }),
        )
      })
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address() as { port: number }
    const endpoint = `http://127.0.0.1:${addr.port}/chat/completions`

    const openedUrls: string[] = []
    const dir = await makeTempDir()
    const service = await StudyChatService.open({
      storageDir: dir,
      endpoint,
      encryption: createTestSafeStorageAdapter(),
      openExternal: async (url) => {
        openedUrls.push(url)
      },
    })

    const saved = await service.saveKey({
      apiKey: 'sk-unit-test-secret-999',
      defaultModel: 'deepseek-chat',
    })
    expect(saved.ok).toBe(true)
    const diskText = await fs.readFile(path.join(dir, 'meta.json'), 'utf8')
    expect(diskText).not.toContain('sk-unit-test-secret-999')

    const tested = await service.testConnection()
    expect(tested.ok).toBe(true)
    if (tested.ok) {
      expect(tested.data.lastTestStatus).toBe('ok')
      expect(tested.data.sessionTokens).toBe(120)
    }

    const turn1 = await service.sendMessage({
      requestId: randomUUID(),
      message: '解释一下 OWA',
      webSearch: false,
      thinking: false,
      publicTopicHint: null,
    })
    expect(turn1.ok).toBe(true)
    if (turn1.ok) {
      expect(turn1.data.status).toBe('answered')
      expect(turn1.data.message?.webSearchUsed).toBe(false)
    }
    expect(capturedBodies.at(-1)?.body.tools).toBeUndefined()
    expect(capturedBodies.at(-1)?.body.model).toBe('deepseek-chat')

    const turn2 = await service.sendMessage({
      requestId: randomUUID(),
      message: '联网查行业做法',
      webSearch: true,
      thinking: true,
      publicTopicHint: '04 质量与推导',
    })
    expect(turn2.ok).toBe(true)
    if (turn2.ok) {
      expect(turn2.data.message?.citations).toEqual([
        { title: 'W3C OWL 2', url: 'https://www.w3.org/TR/owl2-primer/' },
      ])
    }
    expect(capturedBodies.at(-1)?.body.model).toBe('deepseek-flash')
    expect(capturedBodies.at(-1)?.body.tools).toEqual([
      { type: 'deepseek_web_search', name: 'deepseek_web_search' },
    ])

    const openOk = await service.openCitation('https://www.w3.org/TR/owl2-primer/')
    expect(openOk.ok).toBe(true)
    expect(openedUrls).toEqual(['https://www.w3.org/TR/owl2-primer/'])
    const openBad = await service.openCitation('file:///etc/passwd')
    expect(openBad.ok).toBe(false)

    nextStatus = 401
    const turnErr = await service.sendMessage({
      requestId: randomUUID(),
      message: 'fail please',
      webSearch: false,
      thinking: false,
    })
    expect(turnErr.ok).toBe(true)
    if (turnErr.ok) {
      expect(turnErr.data.status).toBe('failed')
      expect(turnErr.data.errorCode).toBe('AUTH_FAILED')
    }

    const cleared = await service.clearKey()
    expect(cleared.ok).toBe(true)
    if (cleared.ok) {
      expect(cleared.data.hasApiKey).toBe(false)
      expect(cleared.data.sessionTokens).toBe(0)
    }
    expect(mapDeepSeekHttpError(402)).toBe('INSUFFICIENT_BALANCE')
    expect(() => parseDeepSeekStudyResponse('not-json')).toThrow('INVALID_RESPONSE')
    service.close()
  })
})
