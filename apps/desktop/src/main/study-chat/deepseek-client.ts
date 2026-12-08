import { z } from 'zod'
import type { StudyChatCitationDTO, StudyChatModel, StudyChatUsageDTO } from '@ontolearn/contracts'
import { sanitizeCitationUrl } from './url-guard'

export const MAX_STUDY_CHAT_HISTORY = 12
export const MAX_PUBLIC_TOPIC_HINT_CHARS = 120
export const MAX_DEEPSEEK_RESPONSE_BYTES = 512 * 1024
export const DEFAULT_DEEPSEEK_TIMEOUT_MS = 45_000

const BASE_STUDY_SYSTEM_PROMPT =
  '你是 OntoLearn Studio 的本体论协同学习助手，只负责清晰解答本体论、知识图谱、RDF/OWL/SHACL 与架构选型等学习概念问题；在开启联网工具时可检索公开资料并附带可核验来源。你不具备、也不声称具备任何读写用户本地项目文件或修改数据库的权限。'

export interface DeepSeekHistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface BuildDeepSeekStudyPayloadInput {
  message: string
  history?: readonly DeepSeekHistoryTurn[]
  defaultModel: StudyChatModel
  webSearch: boolean
  thinking: boolean
  publicTopicHint?: string | null
  maxTokens?: number
}

export interface DeepSeekStudyPayload {
  model: StudyChatModel
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  thinking: { type: 'enabled' | 'disabled' }
  max_tokens: number
  stream: false
  tools?: Array<{ type: 'deepseek_web_search'; name: 'deepseek_web_search' }>
}

export function normalizePublicTopicHint(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  let stripped = ''
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)
    stripped += code < 32 || code === 127 ? ' ' : raw[i]
  }
  const cleaned = stripped.replace(/\s+/g, ' ').trim()
  if (!cleaned) return null
  return cleaned.slice(0, MAX_PUBLIC_TOPIC_HINT_CHARS)
}

export function buildDeepSeekStudyPayload(
  input: BuildDeepSeekStudyPayloadInput,
): DeepSeekStudyPayload {
  const topicHint = normalizePublicTopicHint(input.publicTopicHint)
  const systemContent = topicHint
    ? `${BASE_STUDY_SYSTEM_PROMPT}\n当前公开学习主题：${topicHint}`
    : BASE_STUDY_SYSTEM_PROMPT

  const recentHistory = (input.history ?? [])
    .slice(-MAX_STUDY_CHAT_HISTORY)
    .filter((item) => item.content.trim().length > 0)
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, 8000),
    }))

  const model: StudyChatModel = input.webSearch ? 'deepseek-flash' : input.defaultModel
  const payload: DeepSeekStudyPayload = {
    model,
    messages: [
      { role: 'system', content: systemContent },
      ...recentHistory,
      { role: 'user', content: input.message.trim() },
    ],
    thinking: { type: input.thinking ? 'enabled' : 'disabled' },
    max_tokens: input.maxTokens ?? 2048,
    stream: false,
  }

  if (input.webSearch) {
    payload.tools = [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }]
  }

  return payload
}

const rawCitationSchema = z
  .object({
    title: z.string().optional(),
    name: z.string().optional(),
    url: z.string().optional(),
    link: z.string().optional(),
    snippet: z.string().optional(),
    url_citation: z
      .object({
        title: z.string().optional(),
        url: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()

const deepSeekResponseSchema = z
  .object({
    model: z.string().min(1).optional(),
    citations: z.array(rawCitationSchema).optional(),
    choices: z
      .array(
        z
          .object({
            message: z
              .object({
                content: z.string().nullable().optional(),
                reasoning_content: z.string().nullable().optional(),
                citations: z.array(rawCitationSchema).optional(),
                annotations: z.array(rawCitationSchema).optional(),
              })
              .passthrough(),
          })
          .passthrough(),
      )
      .min(1),
    usage: z
      .object({
        prompt_tokens: z.number().int().nonnegative().optional(),
        completion_tokens: z.number().int().nonnegative().optional(),
        total_tokens: z.number().int().nonnegative().optional(),
        prompt_cache_hit_tokens: z.number().int().nonnegative().optional(),
        prompt_tokens_details: z
          .object({ cached_tokens: z.number().int().nonnegative().optional() })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()

export interface ParsedDeepSeekStudyResponse {
  model: string
  replyText: string
  reasoningSummary: string | null
  citations: StudyChatCitationDTO[]
  usage: Omit<StudyChatUsageDTO, 'durationMs'> | null
}

function collectCitations(
  lists: Array<readonly z.infer<typeof rawCitationSchema>[] | undefined>,
): StudyChatCitationDTO[] {
  const deduped = new Map<string, StudyChatCitationDTO>()
  for (const list of lists) {
    if (!list) continue
    for (const item of list) {
      const candidateUrl = item.url ?? item.link ?? item.url_citation?.url ?? ''
      const safeUrl = sanitizeCitationUrl(candidateUrl)
      if (!safeUrl || deduped.has(safeUrl)) continue
      const rawTitle = item.title ?? item.name ?? item.url_citation?.title ?? safeUrl
      const title =
        rawTitle
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, 160) || safeUrl
      const snippet = item.snippet
        ? item.snippet
            .replace(/[\r\n\t]+/g, ' ')
            .trim()
            .slice(0, 240)
        : undefined
      deduped.set(safeUrl, snippet ? { title, url: safeUrl, snippet } : { title, url: safeUrl })
      if (deduped.size >= 10) return [...deduped.values()]
    }
  }
  return [...deduped.values()]
}

export function parseDeepSeekStudyResponse(jsonText: string): ParsedDeepSeekStudyResponse {
  if (Buffer.byteLength(jsonText, 'utf8') > MAX_DEEPSEEK_RESPONSE_BYTES) {
    throw new Error('RESPONSE_LIMIT')
  }
  let raw: unknown
  try {
    raw = JSON.parse(jsonText)
  } catch {
    throw new Error('INVALID_RESPONSE')
  }
  const parsed = deepSeekResponseSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error('INVALID_RESPONSE')
  }
  const choice = parsed.data.choices[0]!
  const replyText = choice.message.content?.trim() ?? ''
  if (!replyText) {
    throw new Error('INVALID_RESPONSE')
  }
  const reasoningSummary = choice.message.reasoning_content?.trim()
    ? choice.message.reasoning_content.trim().slice(0, 2000)
    : null
  const citations = collectCitations([
    parsed.data.citations,
    choice.message.citations,
    choice.message.annotations,
  ])
  const u = parsed.data.usage
  const usage = u
    ? {
        promptTokens: u.prompt_tokens ?? 0,
        completionTokens: u.completion_tokens ?? 0,
        totalTokens: u.total_tokens ?? (u.prompt_tokens ?? 0) + (u.completion_tokens ?? 0),
        ...(u.prompt_cache_hit_tokens !== undefined ||
        u.prompt_tokens_details?.cached_tokens !== undefined
          ? {
              cachedTokens:
                u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0,
            }
          : {}),
      }
    : null
  return {
    model: parsed.data.model ?? 'deepseek-flash',
    replyText,
    reasoningSummary,
    citations,
    usage,
  }
}

export type StudyChatErrorCode =
  | 'API_KEY_MISSING'
  | 'CREDENTIAL_UNAVAILABLE'
  | 'AUTH_FAILED'
  | 'INSUFFICIENT_BALANCE'
  | 'RATE_LIMITED'
  | 'TIMED_OUT'
  | 'CANCELLED'
  | 'BUSY'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'RESPONSE_LIMIT'

export function mapDeepSeekHttpError(
  status: number | null,
  options?: { aborted?: boolean; timedOut?: boolean; code?: string },
): StudyChatErrorCode {
  if (options?.timedOut) return 'TIMED_OUT'
  if (options?.aborted) return 'CANCELLED'
  if (options?.code === 'RESPONSE_LIMIT') return 'RESPONSE_LIMIT'
  if (options?.code === 'INVALID_RESPONSE') return 'INVALID_RESPONSE'
  if (status === 401 || status === 403) return 'AUTH_FAILED'
  if (status === 402) return 'INSUFFICIENT_BALANCE'
  if (status === 429) return 'RATE_LIMITED'
  if (status !== null && status >= 400) return 'PROVIDER_UNAVAILABLE'
  return 'PROVIDER_UNAVAILABLE'
}

export function maskSecretFromMessage(text: string, secret?: string | null): string {
  if (!secret || secret.length < 4) return text
  return text.split(secret).join('[REDACTED]')
}

export function sanitizeProviderErrorMessage(error: unknown, secret?: string | null): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  return maskSecretFromMessage(raw, secret)
}
