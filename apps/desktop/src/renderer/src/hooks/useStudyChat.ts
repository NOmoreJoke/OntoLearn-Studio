import { useCallback, useEffect, useState } from 'react'
import type { StudyChatConfigDTO, StudyChatModel, StudyChatStateDTO } from '@ontolearn/contracts'
import { STUDY_CHAT_DEEPSEEK_ORIGIN } from '@ontolearn/contracts'

const DEFAULT_CONFIG: StudyChatConfigDTO = {
  provider: 'deepseek',
  endpointOrigin: STUDY_CHAT_DEEPSEEK_ORIGIN,
  hasApiKey: false,
  defaultModel: 'deepseek-flash',
  lastTestStatus: 'not-tested',
  lastLatencyMs: null,
  lastErrorCode: null,
  sessionTokens: 0,
}

const DEFAULT_STATE: StudyChatStateDTO = {
  config: DEFAULT_CONFIG,
  messages: [],
  busy: false,
}

export interface StudyChatController {
  state: StudyChatStateDTO
  sending: boolean
  configBusy: boolean
  lastTurnError: string | null
  refresh(): Promise<void>
  saveKey(apiKey: string, defaultModel?: StudyChatModel): Promise<boolean>
  setModel(defaultModel: StudyChatModel): Promise<void>
  clearKey(): Promise<void>
  testConnection(): Promise<void>
  sendMessage(args: {
    message: string
    webSearch: boolean
    thinking: boolean
    publicTopicHint?: string | null
  }): Promise<boolean>
  cancelMessage(): Promise<void>
  clearMessages(): Promise<void>
  openCitation(url: string): Promise<void>
}

export function useStudyChat(): StudyChatController {
  const [state, setState] = useState<StudyChatStateDTO>(DEFAULT_STATE)
  const [sending, setSending] = useState(false)
  const [configBusy, setConfigBusy] = useState(false)
  const [lastTurnError, setLastTurnError] = useState<string | null>(null)
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.getStudyChatState) return
    const reply = await bridge.getStudyChatState()
    if (reply.ok) {
      setState(reply.data)
    }
  }, [])

  useEffect(() => {
    let active = true
    const bridge = window.ontolearn
    if (!bridge?.getStudyChatState) return undefined
    void bridge.getStudyChatState().then((reply) => {
      if (active && reply.ok) {
        setState(reply.data)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const saveKey = useCallback(async (apiKey: string, defaultModel?: StudyChatModel) => {
    const bridge = window.ontolearn
    if (!bridge?.saveStudyChatKey) return false
    setConfigBusy(true)
    setLastTurnError(null)
    try {
      const reply = await bridge.saveStudyChatKey({ apiKey, defaultModel })
      if (!reply.ok) {
        setLastTurnError(reply.error.code)
        return false
      }
      setState((prev) => ({ ...prev, config: reply.data }))
      return true
    } finally {
      setConfigBusy(false)
    }
  }, [])

  const setModel = useCallback(async (defaultModel: StudyChatModel) => {
    const bridge = window.ontolearn
    if (!bridge?.setStudyChatModel) return
    setConfigBusy(true)
    try {
      const reply = await bridge.setStudyChatModel({ defaultModel })
      if (reply.ok) {
        setState((prev) => ({ ...prev, config: reply.data }))
      }
    } finally {
      setConfigBusy(false)
    }
  }, [])

  const clearKey = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.clearStudyChatKey) return
    setConfigBusy(true)
    setLastTurnError(null)
    try {
      const reply = await bridge.clearStudyChatKey()
      if (reply.ok) {
        setState({ config: reply.data, messages: [], busy: false })
      }
    } finally {
      setConfigBusy(false)
    }
  }, [])

  const testConnection = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.testStudyChatConnection) return
    setConfigBusy(true)
    setLastTurnError(null)
    try {
      const reply = await bridge.testStudyChatConnection()
      if (!reply.ok) {
        setLastTurnError(reply.error.code)
        return
      }
      setState((prev) => ({ ...prev, config: reply.data }))
    } finally {
      setConfigBusy(false)
    }
  }, [])

  const sendMessage = useCallback(
    async (args: {
      message: string
      webSearch: boolean
      thinking: boolean
      publicTopicHint?: string | null
    }) => {
      const bridge = window.ontolearn
      if (!bridge?.sendStudyChatMessage) return false
      const requestId = crypto.randomUUID()
      setActiveRequestId(requestId)
      setSending(true)
      setLastTurnError(null)
      try {
        const reply = await bridge.sendStudyChatMessage({
          requestId,
          message: args.message,
          webSearch: args.webSearch,
          thinking: args.thinking,
          publicTopicHint: args.publicTopicHint ?? null,
        })
        if (!reply.ok) {
          setLastTurnError(reply.error.code)
          return false
        }
        setState((prev) => ({ ...prev, config: reply.data.config }))
        if (reply.data.status !== 'answered') {
          setLastTurnError(reply.data.errorCode ?? 'PROVIDER_UNAVAILABLE')
          return false
        }
        await refresh()
        return true
      } finally {
        setSending(false)
        setActiveRequestId(null)
      }
    },
    [refresh],
  )

  const cancelMessage = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.cancelStudyChatMessage) return
    const reply = await bridge.cancelStudyChatMessage(
      activeRequestId ? { requestId: activeRequestId } : undefined,
    )
    if (reply.ok) {
      setState(reply.data)
    }
    setSending(false)
    setActiveRequestId(null)
  }, [activeRequestId])

  const clearMessages = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.clearStudyChatMessages) return
    const reply = await bridge.clearStudyChatMessages()
    if (reply.ok) {
      setState(reply.data)
      setLastTurnError(null)
    }
  }, [])

  const openCitation = useCallback(async (url: string) => {
    const bridge = window.ontolearn
    if (!bridge?.openStudyChatCitation) return
    await bridge.openStudyChatCitation({ url })
  }, [])

  return {
    state,
    sending,
    configBusy,
    lastTurnError,
    refresh,
    saveKey,
    setModel,
    clearKey,
    testConnection,
    sendMessage,
    cancelMessage,
    clearMessages,
    openCitation,
  }
}
