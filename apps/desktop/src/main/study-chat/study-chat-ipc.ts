import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import {
  internalError,
  safeError,
  studyChatIpcArgumentSchemas,
  type StudyChatIpcMap,
} from '@ontolearn/contracts'
import type { ZodType } from 'zod'
import type { StudyChatService } from './study-chat-service'

export function registerStudyChatIpc({
  ipcMain,
  trusted,
  getStudyChat,
}: {
  ipcMain: Pick<IpcMain, 'handle'>
  trusted: (event: IpcMainInvokeEvent) => boolean
  getStudyChat: () => StudyChatService | undefined
}): void {
  const permission = () => ({
    ok: false as const,
    error: safeError({
      code: 'PERMISSION_DENIED',
      messageKey: 'permission.denied',
      params: {},
      retryable: false,
    }),
  })
  const invalid = () => ({
    ok: false as const,
    error: {
      code: 'INVALID_REQUEST',
      messageKey: 'studyChat.invalid_request',
      params: {},
      retryable: false,
    },
  })
  const unavailable = () => ({
    ok: false as const,
    error: {
      code: 'PROVIDER_UNAVAILABLE',
      messageKey: 'studyChat.provider_unavailable',
      params: {},
      retryable: false,
    },
  })

  const register = <Channel extends keyof StudyChatIpcMap>(
    channel: Channel,
    schema: ZodType<unknown>,
    handle: (
      service: StudyChatService,
      arg: StudyChatIpcMap[Channel]['args'][0],
    ) => StudyChatIpcMap[Channel]['result'] | Promise<StudyChatIpcMap[Channel]['result']>,
  ): void => {
    ipcMain.handle(channel, async (event, ...raw: unknown[]) => {
      if (!trusted(event)) return permission()
      if (raw.length > 1) return invalid()
      const parsed = schema.safeParse(raw[0])
      if (!parsed.success) return invalid()
      const service = getStudyChat()
      if (!service) return unavailable()
      try {
        return await handle(service, parsed.data as StudyChatIpcMap[Channel]['args'][0])
      } catch {
        return { ok: false as const, error: internalError }
      }
    })
  }

  register('studyChat:state', studyChatIpcArgumentSchemas['studyChat:state'], (service) =>
    service.getState(),
  )
  register(
    'studyChat:save-key',
    studyChatIpcArgumentSchemas['studyChat:save-key'],
    (service, arg) => service.saveKey(arg),
  )
  register(
    'studyChat:set-model',
    studyChatIpcArgumentSchemas['studyChat:set-model'],
    (service, arg) => service.setModel(arg),
  )
  register('studyChat:clear-key', studyChatIpcArgumentSchemas['studyChat:clear-key'], (service) =>
    service.clearKey(),
  )
  register(
    'studyChat:test-connection',
    studyChatIpcArgumentSchemas['studyChat:test-connection'],
    (service) => service.testConnection(),
  )
  register('studyChat:send', studyChatIpcArgumentSchemas['studyChat:send'], (service, arg) =>
    service.sendMessage(arg),
  )
  register('studyChat:cancel', studyChatIpcArgumentSchemas['studyChat:cancel'], (service, arg) =>
    service.cancelMessage(arg?.requestId),
  )
  register('studyChat:clear', studyChatIpcArgumentSchemas['studyChat:clear'], (service) =>
    service.clearMessages(),
  )
  register(
    'studyChat:open-citation',
    studyChatIpcArgumentSchemas['studyChat:open-citation'],
    (service, arg) => service.openCitation(arg.url),
  )
}
