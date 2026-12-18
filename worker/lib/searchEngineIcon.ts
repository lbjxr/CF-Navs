import { parseTargetUrl } from './pageMetadata'

const MAX_SEARCH_ENGINE_ICON_URL_LENGTH = 2048
const SENSITIVE_QUERY_KEY = /^(?:key|token|access_token|auth|authorization|signature|sig|credential|password|code|x-amz-.+|x-goog-.+)$/i
export const MAX_SEARCH_ENGINE_ICON_BYTES = 8 * 1024

export function getSearchEngineIconCacheKey(rawUrl: string | null, origin: string): Request | null {
  if (!rawUrl || !isSafeSearchEngineIconUrl(rawUrl)) return null
  const url = new URL('/api/search-engine-icon', origin)
  url.searchParams.set('url', rawUrl)
  return new Request(url.href)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}


export function isSafeSearchEngineIconUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_SEARCH_ENGINE_ICON_URL_LENGTH) return false

  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash &&
      ![...url.searchParams.keys()].some((key) => SENSITIVE_QUERY_KEY.test(key)) &&
      parseTargetUrl(value) !== null
  } catch {
    return false
  }
}

export function isConfiguredSearchEngineIcon(settings: unknown, iconUrl: string): boolean {
  if (!isRecord(settings) || !Array.isArray(settings.engines)) return false
  return settings.engines.some((candidate) => (
    isRecord(candidate) && typeof candidate.icon === 'string' && candidate.icon.trim() === iconUrl
  ))
}

export function isCacheableSearchEngineIconResponse(response: Response, maxBytes = MAX_SEARCH_ENGINE_ICON_BYTES): boolean {
  if (response.status !== 200 || response.redirected || response.headers.get('X-Icon-Fallback') === '1') return false
  if (/(?:^|,)\s*(?:no-store|private)\s*(?:,|$)/i.test(response.headers.get('Cache-Control') ?? '')) return false
  const contentType = (response.headers.get('Content-Type') ?? '').split(';', 1)[0].trim().toLowerCase()
  if (!contentType.startsWith('image/')) return false
  const contentLength = response.headers.get('Content-Length') ?? ''
  if (!/^\d+$/.test(contentLength)) return false
  const length = Number(contentLength)
  return Number.isSafeInteger(length) && length > 0 && length <= maxBytes
}
