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
    hasBridge ? '正在核对本地语义内核状态' : '浏览器预览模式 · 使用本地内置语义内核',
  )

  const applyResponse = useCallback((res: PreloadHealthResponse) => {
    if (res.ok && res.data?.engineVersion) {
      setStatus('connected')
      setEngineVersion(res.data.engineVersion)
      setProtocolVersion(res.data.protocolVersion ?? 2)
      setDetail(`本地语义内核就绪（v${res.data.engineVersion}）`)
    } else {
      setStatus('offline')
      setEngineVersion(null)
      setProtocolVersion(null)
      setDetail('本地语义内核暂未响应，已切换离线模式')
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
      applyOffline('浏览器预览模式 · 使用本地内置语义内核')
      return
    }
    setStatus('checking')
    void getter()
      .then(applyResponse)
      .catch(() => applyOffline('本地语义内核暂未响应，已切换离线模式'))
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
          applyOffline('本地语义内核暂未响应，已切换离线模式')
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
