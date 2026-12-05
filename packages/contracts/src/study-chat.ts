import { z } from 'zod'
import type { BridgeResult } from './index'

export const STUDY_CHAT_DEEPSEEK_ORIGIN = 'https://api.deepseek.com' as const
export const STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT =
  'https://api.deepseek.com/chat/completions' as const

export const studyChatModelSchema = z.enum(['deepseek-flash', 'deepseek-chat'])
export type StudyChatModel = z.infer<typeof studyChatModelSchema>

export type StudyChatTestStatus = 'not-tested' | 'ok' | 'failed'

export interface StudyChatConfigDTO {
  provider: 'deepseek'
  endpointOrigin: typeof STUDY_CHAT_DEEPSEEK_ORIGIN
  hasApiKey: boolean
  defaultModel: StudyChatModel
  lastTestStatus: StudyChatTestStatus
  lastLatencyMs: number | null
  lastErrorCode: string | null
  sessionTokens: number
}

export interface StudyChatCitationDTO {
  title: string
  url: string
  snippet?: string
}

export interface StudyChatUsageDTO {
  durationMs: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cachedTokens?: number
}

export interface StudyChatMessageDTO {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoningSummary?: string | null
  citations: StudyChatCitationDTO[]
  model?: StudyChatModel
  webSearchUsed?: boolean
  webSearchRequested?: boolean
  usage?: StudyChatUsageDTO | null
  createdAt: string
}

export interface StudyChatStateDTO {
  config: StudyChatConfigDTO
  messages: StudyChatMessageDTO[]
  busy: boolean
}

export const studyChatSaveKeyArgsSchema = z.strictObject({
  apiKey: z
    .string()
    .regex(
      /^[\x21-\x7e]{1,512}$/,
      'API Key must be 1-512 printable ASCII characters without whitespace',
    ),
  defaultModel: studyChatModelSchema.optional(),
})
export type StudyChatSaveKeyArgs = z.infer<typeof studyChatSaveKeyArgsSchema>

export const studyChatSetModelArgsSchema = z.strictObject({
  defaultModel: studyChatModelSchema,
})
export type StudyChatSetModelArgs = z.infer<typeof studyChatSetModelArgsSchema>

export const studyChatSendArgsSchema = z.strictObject({
  requestId: z.uuidv4(),
  message: z
    .string()
    .max(4000)
    .refine((value) => value.trim().length > 0),
  webSearch: z.boolean(),
  thinking: z.boolean(),
  publicTopicHint: z.string().max(120).nullable().optional(),
})
export type StudyChatSendArgs = z.infer<typeof studyChatSendArgsSchema>

export const studyChatCancelArgsSchema = z.strictObject({
  requestId: z.uuidv4().optional(),
})
export type StudyChatCancelArgs = z.infer<typeof studyChatCancelArgsSchema>

export const studyChatOpenCitationArgsSchema = z.strictObject({
  url: z.string().min(1).max(2048),
})
export type StudyChatOpenCitationArgs = z.infer<typeof studyChatOpenCitationArgsSchema>

export interface StudyChatTurnResultDTO {
  requestId: string
  status: 'answered' | 'cancelled' | 'failed'
  message: StudyChatMessageDTO | null
  config: StudyChatConfigDTO
  errorCode: string | null
}

export interface StudyChatBridge {
  getStudyChatState(): Promise<BridgeResult<StudyChatStateDTO>>
  saveStudyChatKey(args: StudyChatSaveKeyArgs): Promise<BridgeResult<StudyChatConfigDTO>>
  setStudyChatModel(args: StudyChatSetModelArgs): Promise<BridgeResult<StudyChatConfigDTO>>
  clearStudyChatKey(): Promise<BridgeResult<StudyChatConfigDTO>>
  testStudyChatConnection(): Promise<BridgeResult<StudyChatConfigDTO>>
  sendStudyChatMessage(args: StudyChatSendArgs): Promise<BridgeResult<StudyChatTurnResultDTO>>
  cancelStudyChatMessage(args?: StudyChatCancelArgs): Promise<BridgeResult<StudyChatStateDTO>>
  clearStudyChatMessages(): Promise<BridgeResult<StudyChatStateDTO>>
  openStudyChatCitation(args: StudyChatOpenCitationArgs): Promise<BridgeResult<{ opened: boolean }>>
}

export const studyChatIpcMethods = Object.freeze({
  'studyChat:state': 'getStudyChatState',
  'studyChat:save-key': 'saveStudyChatKey',
  'studyChat:set-model': 'setStudyChatModel',
  'studyChat:clear-key': 'clearStudyChatKey',
  'studyChat:test-connection': 'testStudyChatConnection',
  'studyChat:send': 'sendStudyChatMessage',
  'studyChat:cancel': 'cancelStudyChatMessage',
  'studyChat:clear': 'clearStudyChatMessages',
  'studyChat:open-citation': 'openStudyChatCitation',
} as const satisfies Record<`studyChat:${string}`, keyof StudyChatBridge>)

export type StudyChatIpcMap = {
  [Channel in keyof typeof studyChatIpcMethods]: {
    args: Parameters<StudyChatBridge[(typeof studyChatIpcMethods)[Channel]]>
    result: Awaited<ReturnType<StudyChatBridge[(typeof studyChatIpcMethods)[Channel]]>>
  }
}

export const studyChatIpcArgumentSchemas = {
  'studyChat:state': z.undefined().optional(),
  'studyChat:save-key': studyChatSaveKeyArgsSchema,
  'studyChat:set-model': studyChatSetModelArgsSchema,
  'studyChat:clear-key': z.undefined().optional(),
  'studyChat:test-connection': z.undefined().optional(),
  'studyChat:send': studyChatSendArgsSchema,
  'studyChat:cancel': studyChatCancelArgsSchema.optional(),
  'studyChat:clear': z.undefined().optional(),
  'studyChat:open-citation': studyChatOpenCitationArgsSchema,
} as const satisfies Record<keyof StudyChatIpcMap, z.ZodType>
