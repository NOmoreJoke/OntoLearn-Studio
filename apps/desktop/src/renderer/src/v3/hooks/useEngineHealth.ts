import { useCallback, useEffect, useState } from 'react'

export interface EngineHealthDisplayState {
  status: 'checking' | 'connected' | 'offline'
  engineVersion: string | null
  protocolVersion: number | null
  detail: string
  refresh: () => void
}

interface PreloadHealthResponse {
  ok: boolean
  data?: {
    engineVersion?: string
    protocolVersion?: number
  }
  error?: {
    code?: string
    messageKey?: string
  }
}

interface PreloadWindowBridge {
  ontolearn?: {
    getEngineHealth?: () => Promise<PreloadHealthResponse>
  }
}

function getHealthGetter(): (() => Promise<PreloadHealthResponse>) | undefined {
  const win = window as unknown as PreloadWindowBridge
  return win.ontolearn?.getEngineHealth
}

export function useEngineHealth(): EngineHealthDisplayState {
  const hasBridge = typeof window !== 'undefined' && Boolean(getHealthGetter())
  const [status, setStatus] = useState<'checking' | 'connected' | 'offline'>(
    hasBridge ? 'checking' : 'offline',
  )
  const [engineVersion, setEngineVersion] = useState<string | null>(null)
  const [protocolVersion, setProtocolVersion] = useState<number | null>(null)
  const [detail, setDetail] = useState<string>(
    hasBridge ? '正在核对本地语义内核状态' : '浏览器预览模式 · 使用内置确定性 TS 内核',
  )

  const applyResponse = useCallback((res: PreloadHealthResponse) => {
    if (res.ok && res.data?.engineVersion) {
      setStatus('connected')
      setEngineVersion(res.data.engineVersion)
      setProtocolVersion(res.data.protocolVersion ?? 2)
      setDetail(`Python RDFLib/pySHACL 内核就绪 (${res.data.engineVersion})`)
    } else {
      setStatus('offline')
      setEngineVersion(null)
      setProtocolVersion(null)
      setDetail(
        res.error?.code ? `内核受限 (${res.error.code}) · TS 确定性内核接管` : 'TS 确定性内核接管',
      )
    }
  }, [])

  const applyOffline = useCallback((msg: string) => {
    setStatus('offline')
    setEngineVersion(null)
    setProtocolVersion(null)
    setDetail(msg)
  }, [])

  const refresh = useCallback(() => {
    const getter = getHealthGetter()
    if (!getter) {
      applyOffline('浏览器预览模式 · 使用内置确定性 TS 内核')
      return
    }
    setStatus('checking')
    void getter()
      .then(applyResponse)
      .catch(() => applyOffline('内核未响应 · 使用 TS 确定性内核'))
  }, [applyOffline, applyResponse])

  useEffect(() => {
    const getter = getHealthGetter()
    if (!getter) {
      return
    }
    let cancelled = false
    void getter()
      .then((res) => {
        if (!cancelled) {
          applyResponse(res)
        }
      })
      .catch(() => {
        if (!cancelled) {
          applyOffline('内核未响应 · 使用 TS 确定性内核')
        }
      })
    return () => {
      cancelled = true
    }
  }, [applyOffline, applyResponse])

  return {
    status,
    engineVersion,
    protocolVersion,
    detail,
    refresh,
  }
}
