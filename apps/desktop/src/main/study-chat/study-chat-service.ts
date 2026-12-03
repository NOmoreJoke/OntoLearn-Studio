import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { SafeStorage } from 'electron'
import { z } from 'zod'
import {
  STUDY_CHAT_DEEPSEEK_ORIGIN,
  type BridgeResult,
  type StudyChatConfigDTO,
  type StudyChatMessageDTO,
  type StudyChatModel,
  type StudyChatSaveKeyArgs,
  type StudyChatSendArgs,
  type StudyChatSetModelArgs,
  type StudyChatStateDTO,
  type StudyChatTestStatus,
  type StudyChatTurnResultDTO,
} from '@ontolearn/contracts'
import {
  buildDeepSeekStudyPayload,
  DEFAULT_DEEPSEEK_TIMEOUT_MS,
  mapDeepSeekHttpError,
  MAX_DEEPSEEK_RESPONSE_BYTES,
  parseDeepSeekStudyResponse,
  type StudyChatErrorCode,
} from './deepseek-client'
import { resolveDeepSeekEndpoint, sanitizeCitationUrl } from './url-guard'

const MAX_MESSAGES_IN_MEMORY = 20

const storedMetaSchema = z
  .object({
    format: z.literal(1),
    defaultModel: z.enum(['deepseek-flash', 'deepseek-chat']),
    ciphertextBase64: z.string().min(1).max(65536).nullable(),
  })
  .strict()

type StoredMeta = z.infer<typeof storedMetaSchema>

export type StudyChatEncryptionAdapter = Pick<
  SafeStorage,
  'isEncryptionAvailable' | 'getSelectedStorageBackend' | 'encryptString' | 'decryptString'
>

export interface StudyChatServiceOptions {
  storageDir: string
  endpoint: string
  encryption: StudyChatEncryptionAdapter
  platform?: NodeJS.Platform
  fetchImpl?: typeof fetch
  openExternal?: (url: string) => Promise<void>
  timeoutMs?: number
}

function ok<T>(data: T): BridgeResult<T> {
  return { ok: true, data }
}

function fail(code: StudyChatErrorCode | 'INVALID_URL' | 'INVALID_INPUT', retryable = false) {
  return {
    ok: false as const,
    error: {
      code,
      messageKey: `studyChat.${code.toLowerCase()}`,
      params: {},
      retryable,
    },
  }
}

export class StudyChatService {
  private readonly metaPath: string
  private readonly fetchImpl: typeof fetch
  private readonly platform: NodeJS.Platform
  private readonly timeoutMs: number
  private defaultModel: StudyChatModel = 'deepseek-flash'
  private ciphertextBase64: string | null = null
  private lastTestStatus: StudyChatTestStatus = 'not-tested'
  private lastLatencyMs: number | null = null
  private lastErrorCode: string | null = null
  private sessionTokens = 0
  private messages: StudyChatMessageDTO[] = []
  private activeRequest: { requestId: string; controller: AbortController } | null = null
  private closed = false

  private constructor(private readonly options: StudyChatServiceOptions) {
    this.metaPath = path.join(options.storageDir, 'meta.json')
    this.fetchImpl = options.fetchImpl ?? fetch
    this.platform = options.platform ?? process.platform
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DEEPSEEK_TIMEOUT_MS
  }

  static async open(options: StudyChatServiceOptions): Promise<StudyChatService> {
    const service = new StudyChatService(options)
    await service.loadMeta()
    return service
  }

  private isSecureStorageReady(): boolean {
    if (!this.options.encryption.isEncryptionAvailable()) return false
    if (this.platform === 'linux') {
      const backend = this.options.encryption.getSelectedStorageBackend()
      return ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(backend)
    }
    return true
  }

  private async loadMeta(): Promise<void> {
    try {
      const raw = await fs.readFile(this.metaPath, 'utf8')
      const parsed = storedMetaSchema.safeParse(JSON.parse(raw))
      if (!parsed.success) return
      this.defaultModel = parsed.data.defaultModel
      if (parsed.data.ciphertextBase64 && this.isSecureStorageReady()) {
        try {
          const plain = this.options.encryption
            .decryptString(Buffer.from(parsed.data.ciphertextBase64, 'base64'))
            .trim()
          if (plain.length > 0 && plain.length <= 512) {
            this.ciphertextBase64 = parsed.data.ciphertextBase64
          }
        } catch {
          // Ignore unreadable/re-keyed ciphertexts instead of throwing during startup.
          this.ciphertextBase64 = null
        }
      }
    } catch {
      // Fresh userData directory: start with unconfigured offline-ready state.
    }
  }

  private async persistMeta(): Promise<void> {
    await fs.mkdir(this.options.storageDir, { recursive: true, mode: 0o700 })
    const payload: StoredMeta = {
      format: 1,
      defaultModel: this.defaultModel,
      ciphertextBase64: this.ciphertextBase64,
    }
    const tmpPath = `${this.metaPath}.${randomUUID()}.tmp`
    await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), { mode: 0o600 })
    await fs.rename(tmpPath, this.metaPath)
  }

  private readApiKey(): string {
    if (!this.ciphertextBase64) throw new Error('API_KEY_MISSING')
    if (!this.isSecureStorageReady()) throw new Error('CREDENTIAL_UNAVAILABLE')
    const decrypted = this.options.encryption
      .decryptString(Buffer.from(this.ciphertextBase64, 'base64'))
      .trim()
    if (!decrypted) throw new Error('API_KEY_MISSING')
    return decrypted
  }

  configSnapshot(): StudyChatConfigDTO {
    return {
      provider: 'deepseek',
      endpointOrigin: STUDY_CHAT_DEEPSEEK_ORIGIN,
      hasApiKey: this.ciphertextBase64 !== null,
      defaultModel: this.defaultModel,
      lastTestStatus: this.lastTestStatus,
      lastLatencyMs: this.lastLatencyMs,
      lastErrorCode: this.lastErrorCode,
      sessionTokens: this.sessionTokens,
    }
  }

  stateSnapshot(): StudyChatStateDTO {
    return {
      config: this.configSnapshot(),
      messages: structuredClone(this.messages),
      busy: this.activeRequest !== null,
    }
  }

  async getState(): Promise<BridgeResult<StudyChatStateDTO>> {
    return ok(this.stateSnapshot())
  }

  async saveKey(args: StudyChatSaveKeyArgs): Promise<BridgeResult<StudyChatConfigDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    if (!this.isSecureStorageReady()) return fail('CREDENTIAL_UNAVAILABLE')
    try {
      const encrypted = this.options.encryption.encryptString(args.apiKey)
      this.ciphertextBase64 = Buffer.from(encrypted).toString('base64')
      if (args.defaultModel) this.defaultModel = args.defaultModel
      this.lastTestStatus = 'not-tested'
      this.lastLatencyMs = null
      this.lastErrorCode = null
      await this.persistMeta()
      return ok(this.configSnapshot())
    } catch {
      return fail('CREDENTIAL_UNAVAILABLE')
    }
  }

  async setModel(args: StudyChatSetModelArgs): Promise<BridgeResult<StudyChatConfigDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    this.defaultModel = args.defaultModel
    await this.persistMeta().catch(() => {})
    return ok(this.configSnapshot())
  }

  async clearKey(): Promise<BridgeResult<StudyChatConfigDTO>> {
    this.activeRequest?.controller.abort('KEY_CLEARED')
    this.activeRequest = null
    this.ciphertextBase64 = null
    this.lastTestStatus = 'not-tested'
    this.lastLatencyMs = null
    this.lastErrorCode = null
    this.messages = []
    this.sessionTokens = 0
    await this.persistMeta().catch(() => {})
    return ok(this.configSnapshot())
  }

  async testConnection(): Promise<BridgeResult<StudyChatConfigDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    let apiKey: string
    try {
      apiKey = this.readApiKey()
    } catch (error) {
      const code =
        (error as Error).message === 'CREDENTIAL_UNAVAILABLE'
          ? 'CREDENTIAL_UNAVAILABLE'
          : 'API_KEY_MISSING'
      this.lastTestStatus = 'failed'
      this.lastErrorCode = code
      return fail(code)
    }

    const startedAt = Date.now()
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(
      () => {
        timedOut = true
        controller.abort('TIMEOUT')
      },
      Math.min(this.timeoutMs, 20_000),
    )

    try {
      const payload = buildDeepSeekStudyPayload({
        message: 'Reply with OK.',
        defaultModel: this.defaultModel,
        webSearch: false,
        thinking: false,
        maxTokens: 16,
      })
      const response = await this.fetchImpl(this.options.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const bodyText = await readBoundedText(response)
      if (!response.ok) {
        const code = mapDeepSeekHttpError(response.status)
        this.lastTestStatus = 'failed'
        this.lastLatencyMs = null
        this.lastErrorCode = code
        return ok(this.configSnapshot())
      }
      const parsed = parseDeepSeekStudyResponse(bodyText)
      this.lastTestStatus = 'ok'
      this.lastLatencyMs = Math.max(1, Date.now() - startedAt)
      this.lastErrorCode = null
      if (parsed.usage) {
        this.sessionTokens += parsed.usage.totalTokens
      }
      return ok(this.configSnapshot())
    } catch (error) {
      const code = mapDeepSeekHttpError(null, {
        aborted: controller.signal.aborted && !timedOut,
        timedOut,
        code: (error as Error).message,
      })
      this.lastTestStatus = 'failed'
      this.lastLatencyMs = null
      this.lastErrorCode = code
      return ok(this.configSnapshot())
    } finally {
      clearTimeout(timer)
    }
  }

  async sendMessage(args: StudyChatSendArgs): Promise<BridgeResult<StudyChatTurnResultDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    if (this.activeRequest) return fail('BUSY', true)

    let apiKey: string
    try {
      apiKey = this.readApiKey()
    } catch (error) {
      const code =
        (error as Error).message === 'CREDENTIAL_UNAVAILABLE'
          ? 'CREDENTIAL_UNAVAILABLE'
          : 'API_KEY_MISSING'
      return fail(code)
    }

    const controller = new AbortController()
    this.activeRequest = { requestId: args.requestId, controller }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort('TIMEOUT')
    }, this.timeoutMs)
    const startedAt = Date.now()

    try {
      const history = this.messages.map((item) => ({
        role: item.role,
        content: item.content,
      }))
      const payload = buildDeepSeekStudyPayload({
        message: args.message,
        history,
        defaultModel: this.defaultModel,
        webSearch: args.webSearch,
        thinking: args.thinking,
        publicTopicHint: args.publicTopicHint ?? null,
      })
      const response = await this.fetchImpl(this.options.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const bodyText = await readBoundedText(response)
      if (!response.ok) {
        const errorCode = mapDeepSeekHttpError(response.status)
        this.lastErrorCode = errorCode
        return ok({
          requestId: args.requestId,
          status: 'failed',
          message: null,
          config: this.configSnapshot(),
          errorCode,
        })
      }

      const parsed = parseDeepSeekStudyResponse(bodyText)
      const durationMs = Math.max(1, Date.now() - startedAt)
      const now = new Date().toISOString()
      const userMessage: StudyChatMessageDTO = {
        id: `${args.requestId}-user`,
        role: 'user',
        content: args.message.trim(),
        citations: [],
        createdAt: now,
      }
      const assistantMessage: StudyChatMessageDTO = {
        id: `${args.requestId}-assistant`,
        role: 'assistant',
        content: parsed.replyText,
        reasoningSummary: parsed.reasoningSummary,
        citations: parsed.citations,
        model: payload.model,
        webSearchUsed: args.webSearch,
        usage: parsed.usage ? { ...parsed.usage, durationMs } : null,
        createdAt: now,
      }
      if (parsed.usage) {
        this.sessionTokens += parsed.usage.totalTokens
      }
      this.lastTestStatus = 'ok'
      this.lastLatencyMs = durationMs
      this.lastErrorCode = null
      this.messages = [...this.messages, userMessage, assistantMessage].slice(
        -MAX_MESSAGES_IN_MEMORY,
      )
      return ok({
        requestId: args.requestId,
        status: 'answered',
        message: structuredClone(assistantMessage),
        config: this.configSnapshot(),
        errorCode: null,
      })
    } catch (error) {
      const aborted = controller.signal.aborted && !timedOut
      const errorCode = mapDeepSeekHttpError(null, {
        aborted,
        timedOut,
        code: (error as Error).message,
      })
      this.lastErrorCode = errorCode
      return ok({
        requestId: args.requestId,
        status: aborted ? 'cancelled' : 'failed',
        message: null,
        config: this.configSnapshot(),
        errorCode,
      })
    } finally {
      clearTimeout(timer)
      if (this.activeRequest?.requestId === args.requestId) {
        this.activeRequest = null
      }
    }
  }

  cancelMessage(requestId?: string): BridgeResult<StudyChatStateDTO> {
    if (this.activeRequest && (!requestId || this.activeRequest.requestId === requestId)) {
      this.activeRequest.controller.abort('USER_CANCELLED')
      this.activeRequest = null
    }
    return ok(this.stateSnapshot())
  }

  clearMessages(): BridgeResult<StudyChatStateDTO> {
    this.messages = []
    return ok(this.stateSnapshot())
  }

  async openCitation(url: string): Promise<BridgeResult<{ opened: boolean }>> {
    const safeUrl = sanitizeCitationUrl(url)
    if (!safeUrl) return fail('INVALID_URL')
    if (this.options.openExternal) {
      await this.options.openExternal(safeUrl)
      return ok({ opened: true })
    }
    return ok({ opened: false })
  }

  close(): void {
    this.closed = true
    this.activeRequest?.controller.abort('CLOSED')
    this.activeRequest = null
  }
}

async function readBoundedText(response: Response): Promise<string> {
  const headerLength = Number(response.headers.get('content-length') ?? '0')
  if (Number.isFinite(headerLength) && headerLength > MAX_DEEPSEEK_RESPONSE_BYTES) {
    throw new Error('RESPONSE_LIMIT')
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.byteLength > MAX_DEEPSEEK_RESPONSE_BYTES) {
    throw new Error('RESPONSE_LIMIT')
  }
  return buffer.toString('utf8')
}

export function createTestSafeStorageAdapter(): StudyChatEncryptionAdapter {
  const key = randomBytes(32)
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (plain: string) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return Buffer.concat([iv, tag, encrypted])
    },
    decryptString: (payload: Buffer) => {
      if (payload.byteLength < 28) throw new Error('INVALID_CIPHERTEXT')
      const iv = payload.subarray(0, 12)
      const tag = payload.subarray(12, 28)
      const encrypted = payload.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
    },
  }
}

export function buildStudyChatEndpoint(env: NodeJS.ProcessEnv, isPackaged: boolean): string {
  return resolveDeepSeekEndpoint(env, isPackaged)
}
