import { useCallback, useEffect, useRef, useState } from 'react'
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

export interface StudyChatPendingTurn {
  message: string
  webSearch: boolean
}

export interface StudyChatController {
  state: StudyChatStateDTO
  sending: boolean
  configBusy: boolean
  pendingTurn: StudyChatPendingTurn | null
  lastTurnError: string | null
  configError: string | null
  refresh(): Promise<void>
  saveKey(apiKey: string, defaultModel?: StudyChatModel): Promise<boolean>
  setModel(defaultModel: StudyChatModel): Promise<void>
  clearKey(): Promise<boolean>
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
  const [localSending, setLocalSending] = useState(false)
  const [configBusy, setConfigBusy] = useState(false)
  const [pendingTurn, setPendingTurn] = useState<StudyChatPendingTurn | null>(null)
  const [lastTurnError, setLastTurnError] = useState<string | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const sendOpSeqRef = useRef(0)
  const configOpSeqRef = useRef(0)

  const refresh = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.getStudyChatState) return
    const reply = await bridge.getStudyChatState()
    if (mountedRef.current && reply.ok) {
      setState(reply.data)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let active = true
    const bridge = window.ontolearn
    if (!bridge?.getStudyChatState) {
      return () => {
        active = false
        mountedRef.current = false
      }
    }
    void bridge.getStudyChatState().then((reply) => {
      if (active && mountedRef.current && reply.ok) {
        setState(reply.data)
      }
    })
    return () => {
      active = false
      mountedRef.current = false
    }
  }, [])

  const saveKey = useCallback(async (apiKey: string, defaultModel?: StudyChatModel) => {
    const bridge = window.ontolearn
    if (!bridge?.saveStudyChatKey) return false
    const mySeq = ++configOpSeqRef.current
    setConfigBusy(true)
    setConfigError(null)
    try {
      const reply = await bridge.saveStudyChatKey({ apiKey, defaultModel })
      if (!mountedRef.current || configOpSeqRef.current !== mySeq) return false
      if (!reply.ok) {
        setConfigError(reply.error.code)
        return false
      }
      setState((prev) => ({ ...prev, config: reply.data }))
      return true
    } finally {
      if (mountedRef.current && configOpSeqRef.current === mySeq) {
        setConfigBusy(false)
      }
    }
  }, [])

  const setModel = useCallback(async (defaultModel: StudyChatModel) => {
    const bridge = window.ontolearn
    if (!bridge?.setStudyChatModel) return
    const mySeq = ++configOpSeqRef.current
    setConfigBusy(true)
    setConfigError(null)
    try {
      const reply = await bridge.setStudyChatModel({ defaultModel })
      if (!mountedRef.current || configOpSeqRef.current !== mySeq) return
      if (!reply.ok) {
        setConfigError(reply.error.code)
        return
      }
      setState((prev) => ({ ...prev, config: reply.data }))
    } finally {
      if (mountedRef.current && configOpSeqRef.current === mySeq) {
        setConfigBusy(false)
      }
    }
  }, [])

  const clearKey = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.clearStudyChatKey) return false
    const myConfigSeq = ++configOpSeqRef.current
    sendOpSeqRef.current += 1
    setConfigBusy(true)
    setConfigError(null)
    setLastTurnError(null)
    setLocalSending(false)
    setPendingTurn(null)
    setActiveRequestId(null)
    try {
      const reply = await bridge.clearStudyChatKey()
      if (!mountedRef.current || configOpSeqRef.current !== myConfigSeq) return false
      if (!reply.ok) {
        setConfigError(reply.error.code)
        return false
      }
      setState({ config: reply.data, messages: [], busy: false })
      return true
    } finally {
      if (mountedRef.current && configOpSeqRef.current === myConfigSeq) {
        setConfigBusy(false)
      }
    }
  }, [])

  const testConnection = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.testStudyChatConnection) return
    const mySeq = ++configOpSeqRef.current
    setConfigBusy(true)
    setConfigError(null)
    try {
      const reply = await bridge.testStudyChatConnection()
      if (!mountedRef.current || configOpSeqRef.current !== mySeq) return
      if (!reply.ok) {
        setConfigError(reply.error.code)
        return
      }
      setState((prev) => ({ ...prev, config: reply.data }))
    } finally {
      if (mountedRef.current && configOpSeqRef.current === mySeq) {
        setConfigBusy(false)
      }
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
      const mySeq = ++sendOpSeqRef.current
      const requestId = crypto.randomUUID()
      setActiveRequestId(requestId)
      setLocalSending(true)
      setPendingTurn({ message: args.message.trim(), webSearch: args.webSearch })
      setLastTurnError(null)
      try {
        const reply = await bridge.sendStudyChatMessage({
          requestId,
          message: args.message,
          webSearch: args.webSearch,
          thinking: args.thinking,
          publicTopicHint: args.publicTopicHint ?? null,
        })
        if (!mountedRef.current || sendOpSeqRef.current !== mySeq) return false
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
        if (mountedRef.current && sendOpSeqRef.current === mySeq) {
          setLocalSending(false)
          setPendingTurn(null)
          setActiveRequestId(null)
        }
      }
    },
    [refresh],
  )

  const cancelMessage = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.cancelStudyChatMessage) return
    const cancelledRequestId = activeRequestId
    sendOpSeqRef.current += 1
    setLocalSending(false)
    setPendingTurn(null)
    setActiveRequestId(null)
    setLastTurnError('CANCELLED')
    const reply = await bridge.cancelStudyChatMessage(
      cancelledRequestId ? { requestId: cancelledRequestId } : undefined,
    )
    if (mountedRef.current && reply.ok) {
      setState(reply.data)
    }
  }, [activeRequestId])

  const clearMessages = useCallback(async () => {
    const bridge = window.ontolearn
    if (!bridge?.clearStudyChatMessages) return
    const reply = await bridge.clearStudyChatMessages()
    if (mountedRef.current && reply.ok) {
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
    sending: localSending || state.busy,
    configBusy,
    pendingTurn,
    lastTurnError,
    configError,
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
