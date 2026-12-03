import { STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT, STUDY_CHAT_DEEPSEEK_ORIGIN } from '@ontolearn/contracts'

const MAX_URL_LENGTH = 2048

/**
 * Only HTTPS external links without embedded credentials are permitted in
 * study-chat citations and external opening.
 */
export function sanitizeCitationUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password) return null
    if (!parsed.hostname) return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Production builds always talk exclusively to https://api.deepseek.com/chat/completions.
 * Unpackaged dev/E2E runs may inject a 127.0.0.1 loopback endpoint for mock verification.
 */
export function resolveDeepSeekEndpoint(env: NodeJS.ProcessEnv, isPackaged: boolean): string {
  const override = env.ONTOLEARN_STUDY_CHAT_TEST_ENDPOINT?.trim()
  if (isPackaged || !override) {
    return STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT
  }
  try {
    const parsed = new URL(override)
    if (
      parsed.protocol === 'http:' &&
      parsed.hostname === '127.0.0.1' &&
      Boolean(parsed.port) &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.toString()
    }
  } catch {
    // Reject malformed overrides by falling back to the official endpoint.
  }
  return STUDY_CHAT_DEEPSEEK_CHAT_ENDPOINT
}

export function isOfficialDeepSeekEndpoint(endpoint: string): boolean {
  try {
    return new URL(endpoint).origin === STUDY_CHAT_DEEPSEEK_ORIGIN
  } catch {
    return false
  }
}
