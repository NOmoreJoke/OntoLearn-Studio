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
  sanitizeProviderErrorMessage,
  type StudyChatErrorCode,
} from './deepseek-client'
import { resolveDeepSeekEndpoint, sanitizeCitationUrl } from './url-guard'

const MAX_MESSAGES_IN_MEMORY = 20
const MAX_SEEN_REQUEST_IDS = 200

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

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.stat(targetPath)
    return true
  } catch {
    return false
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
  private opSeq = 0
  private credentialEpoch = 0
  private activeRequest: { opSeq: number; requestId: string; controller: AbortController } | null =
    null
  private activeTest: { opSeq: number; controller: AbortController } | null = null
  private readonly seenRequestIds = new Set<string>()
  private metaWriteQueue: Promise<void> = Promise.resolve()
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

  private enqueueMetaOp<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.metaWriteQueue.then(fn, fn)
    this.metaWriteQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async writeMetaFile(payload: StoredMeta): Promise<void> {
    await fs.mkdir(this.options.storageDir, { recursive: true, mode: 0o700 })
    const tmpPath = `${this.metaPath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), { mode: 0o600 })
      await fs.rename(tmpPath, this.metaPath)
    } catch (error) {
      await fs.unlink(tmpPath).catch(() => {})
      throw error
    }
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

  private trackRequestId(requestId: string): boolean {
    if (this.seenRequestIds.has(requestId)) {
      return false
    }
    this.seenRequestIds.add(requestId)
    if (this.seenRequestIds.size > MAX_SEEN_REQUEST_IDS) {
      const oldest = this.seenRequestIds.values().next().value
      if (oldest) {
        this.seenRequestIds.delete(oldest)
      }
    }
    return true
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

    let nextCiphertext: string
    try {
      const encrypted = this.options.encryption.encryptString(args.apiKey)
      nextCiphertext = Buffer.from(encrypted).toString('base64')
    } catch {
      return fail('CREDENTIAL_UNAVAILABLE')
    }

    const requestEpoch = this.credentialEpoch
    try {
      await this.enqueueMetaOp(async () => {
        if (this.closed || this.credentialEpoch !== requestEpoch) {
          throw new Error('SUPERSEDED')
        }
        const nextModel = args.defaultModel ?? this.defaultModel
        await this.writeMetaFile({
          format: 1,
          defaultModel: nextModel,
          ciphertextBase64: nextCiphertext,
        })
        if (this.closed || this.credentialEpoch !== requestEpoch) {
          throw new Error('SUPERSEDED')
        }
        this.ciphertextBase64 = nextCiphertext
        this.defaultModel = nextModel
        this.lastTestStatus = 'not-tested'
        this.lastLatencyMs = null
        this.lastErrorCode = null
      })
      return ok(this.configSnapshot())
    } catch (error) {
      if ((error as Error)?.message === 'SUPERSEDED') {
        return fail('CANCELLED')
      }
      return fail('CREDENTIAL_UNAVAILABLE')
    }
  }

  async setModel(args: StudyChatSetModelArgs): Promise<BridgeResult<StudyChatConfigDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    const requestEpoch = this.credentialEpoch
    try {
      await this.enqueueMetaOp(async () => {
        if (this.closed) throw new Error('CLOSED')
        const ciphertextSnapshot =
          this.credentialEpoch === requestEpoch ? this.ciphertextBase64 : null
        await this.writeMetaFile({
          format: 1,
          defaultModel: args.defaultModel,
          ciphertextBase64: ciphertextSnapshot,
        })
        if (this.closed || this.credentialEpoch !== requestEpoch) {
          throw new Error('SUPERSEDED')
        }
        this.defaultModel = args.defaultModel
        this.lastTestStatus = 'not-tested'
        this.lastLatencyMs = null
        this.lastErrorCode = null
      })
      return ok(this.configSnapshot())
    } catch (error) {
      if ((error as Error)?.message === 'SUPERSEDED') {
        return fail('CANCELLED')
      }
      return fail('CREDENTIAL_UNAVAILABLE')
    }
  }

  async clearKey(): Promise<BridgeResult<StudyChatConfigDTO>> {
    this.credentialEpoch += 1
    this.activeRequest?.controller.abort('KEY_CLEARED')
    this.activeRequest = null
    this.activeTest?.controller.abort('KEY_CLEARED')
    this.activeTest = null

    const hadStoredKey = this.ciphertextBase64 !== null
    this.ciphertextBase64 = null
    this.lastTestStatus = 'not-tested'
    this.lastLatencyMs = null
    this.lastErrorCode = null
    this.messages = []
    this.sessionTokens = 0

    try {
      await this.enqueueMetaOp(async () => {
        this.ciphertextBase64 = null
        this.lastTestStatus = 'not-tested'
        this.lastLatencyMs = null
        this.lastErrorCode = null
        if (!hadStoredKey && !(await fileExists(this.metaPath))) {
          return
        }
        await this.writeMetaFile({
          format: 1,
          defaultModel: this.defaultModel,
          ciphertextBase64: null,
        })
      })
      return ok(this.configSnapshot())
    } catch {
      if (hadStoredKey || (await fileExists(this.metaPath))) {
        return fail('CREDENTIAL_UNAVAILABLE')
      }
      return ok(this.configSnapshot())
    }
  }

  async testConnection(): Promise<BridgeResult<StudyChatConfigDTO>> {
    if (this.closed) return fail('PROVIDER_UNAVAILABLE')
    if (this.activeTest) return fail('BUSY', true)

    let apiKey: string
    try {
      apiKey = this.readApiKey()
    } catch (error) {
      const code =
        (error as Error).message === 'CREDENTIAL_UNAVAILABLE'
          ? 'CREDENTIAL_UNAVAILABLE'
          : 'API_KEY_MISSING'
      this.lastTestStatus = 'failed'
      this.lastLatencyMs = null
      this.lastErrorCode = code
      return fail(code)
    }

    const myEpoch = this.credentialEpoch
    const myOpSeq = ++this.opSeq
    const controller = new AbortController()
    this.activeTest = { opSeq: myOpSeq, controller }
    const startedAt = Date.now()
    let timedOut = false
    const timer = setTimeout(
      () => {
        timedOut = true
        controller.abort('TIMEOUT')
      },
      Math.min(this.timeoutMs, 20_000),
    )

    const isStillOwner = () =>
      !this.closed && this.credentialEpoch === myEpoch && this.activeTest?.opSeq === myOpSeq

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
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        if (!isStillOwner()) return ok(this.configSnapshot())
        this.lastTestStatus = 'failed'
        this.lastLatencyMs = null
        this.lastErrorCode = 'PROVIDER_UNAVAILABLE'
        return ok(this.configSnapshot())
      }

      const bodyText = await readBoundedText(response)
      if (!isStillOwner()) {
        return ok(this.configSnapshot())
      }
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
      if (!isStillOwner()) {
        return ok(this.configSnapshot())
      }
      const sanitizedCode = sanitizeProviderErrorMessage(error, apiKey)
      const code = mapDeepSeekHttpError(null, {
        aborted: controller.signal.aborted && !timedOut,
        timedOut,
        code: sanitizedCode,
      })
      this.lastTestStatus = 'failed'
      this.lastLatencyMs = null
      this.lastErrorCode = code
      return ok(this.configSnapshot())
    } finally {
      clearTimeout(timer)
      if (this.activeTest?.opSeq === myOpSeq) {
        this.activeTest = null
      }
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

    if (!this.trackRequestId(args.requestId)) {
      return fail('INVALID_INPUT')
    }

    const myEpoch = this.credentialEpoch
    const myOpSeq = ++this.opSeq
    const controller = new AbortController()
    this.activeRequest = { opSeq: myOpSeq, requestId: args.requestId, controller }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort('TIMEOUT')
    }, this.timeoutMs)
    const startedAt = Date.now()

    const isStillOwner = () =>
      !this.closed && this.credentialEpoch === myEpoch && this.activeRequest?.opSeq === myOpSeq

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
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        return ok({
          requestId: args.requestId,
          status: 'failed',
          message: null,
          config: this.configSnapshot(),
          errorCode: 'PROVIDER_UNAVAILABLE',
        })
      }

      const bodyText = await readBoundedText(response)
      if (!isStillOwner()) {
        return ok({
          requestId: args.requestId,
          status: 'cancelled',
          message: null,
          config: this.configSnapshot(),
          errorCode: 'CANCELLED',
        })
      }
      if (!response.ok) {
        const errorCode = mapDeepSeekHttpError(response.status)
        return ok({
          requestId: args.requestId,
          status: 'failed',
          message: null,
          config: this.configSnapshot(),
          errorCode,
        })
      }

      const parsed = parseDeepSeekStudyResponse(bodyText)
      if (!isStillOwner()) {
        return ok({
          requestId: args.requestId,
          status: 'cancelled',
          message: null,
          config: this.configSnapshot(),
          errorCode: 'CANCELLED',
        })
      }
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
        webSearchRequested: args.webSearch,
        webSearchUsed: args.webSearch && parsed.citations.length > 0,
        usage: parsed.usage ? { ...parsed.usage, durationMs } : null,
        createdAt: now,
      }
      if (parsed.usage) {
        this.sessionTokens += parsed.usage.totalTokens
      }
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
      const sanitizedCode = sanitizeProviderErrorMessage(error, apiKey)
      const errorCode = mapDeepSeekHttpError(null, {
        aborted,
        timedOut,
        code: sanitizedCode,
      })
      return ok({
        requestId: args.requestId,
        status: aborted ? 'cancelled' : 'failed',
        message: null,
        config: this.configSnapshot(),
        errorCode,
      })
    } finally {
      clearTimeout(timer)
      if (this.activeRequest?.opSeq === myOpSeq) {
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
    this.credentialEpoch += 1
    this.activeRequest?.controller.abort('CLOSED')
    this.activeRequest = null
    this.activeTest?.controller.abort('CLOSED')
    this.activeTest = null
  }
}

async function readBoundedText(response: Response): Promise<string> {
  const headerLength = Number(response.headers.get('content-length') ?? '0')
  if (Number.isFinite(headerLength) && headerLength > MAX_DEEPSEEK_RESPONSE_BYTES) {
    if (response.body) {
      await response.body.cancel().catch(() => {})
    }
    throw new Error('RESPONSE_LIMIT')
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let totalBytes = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.byteLength === 0) continue
        totalBytes += value.byteLength
        if (totalBytes > MAX_DEEPSEEK_RESPONSE_BYTES) {
          await reader.cancel('RESPONSE_LIMIT').catch(() => {})
          throw new Error('RESPONSE_LIMIT')
        }
        chunks.push(value)
      }
      return Buffer.concat(chunks, totalBytes).toString('utf8')
    } finally {
      reader.releaseLock()
    }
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
