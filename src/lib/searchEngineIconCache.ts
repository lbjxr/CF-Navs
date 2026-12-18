const SEARCH_ENGINE_ICON_PATH = '/api/search-engine-icon'
const MAX_SEARCH_ENGINE_ICON_URL_LENGTH = 2048
const SENSITIVE_QUERY_KEY = /^(?:key|token|access_token|auth|authorization|signature|sig|credential|password|code|x-amz-.+|x-goog-.+)$/i

export function createSearchEngineIconRequestUrl(iconUrl: string, origin: string): string {
  const request = new URL(SEARCH_ENGINE_ICON_PATH, origin)
  request.searchParams.set('url', iconUrl)
  return request.href
}


export function isCacheableSearchEngineIconUrl(iconUrl: string | null | undefined): boolean {
  if (!iconUrl || iconUrl.length === 0 || iconUrl.length > MAX_SEARCH_ENGINE_ICON_URL_LENGTH) return false
  try {
    const url = new URL(iconUrl)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash &&
      ![...url.searchParams.keys()].some((key) => SENSITIVE_QUERY_KEY.test(key))
  } catch {
    return false
  }
}
