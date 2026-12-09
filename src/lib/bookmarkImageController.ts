import type { BookmarkCardIconBaseState } from './bookmarkCardIconState'
import { createIconRetry } from './iconRetry'
import { fetchBookmarkIcon, fetchCachedBookmarkIconUrl, revokeLocalIconUrl } from './localBookmarkIconCache'

export type BookmarkImageState = {
  cachedIconFailed: boolean
  fallbackFailed: boolean
  localCachedIconUrl: string
  localCachePending: boolean
}

export const emptyBookmarkImageState: BookmarkImageState = {
  cachedIconFailed: false, fallbackFailed: false, localCachedIconUrl: '', localCachePending: false,
}

type BookmarkImageInput = {
  baseState: BookmarkCardIconBaseState
  localActive: boolean
  reuseCompletedObject: boolean
}

// Owns the ordinary cache/proxy path shared by cards and Spotlight. Trusted local
// copies retain their separate localIconView owner, including failure recovery.
export function createBookmarkImageController(read: () => BookmarkImageInput, publish: (state: BookmarkImageState) => void) {
  let state = emptyBookmarkImageState
  let stateKey = ''
  let localIconReady = false
  const sequence = { current: 0 }
  const retry = createIconRetry(() => {
    const { baseState } = read()
    if (baseState.proxiedHttpIconUrl) void load(baseState.localCacheKey, false, baseState.proxiedHttpIconUrl)
  })

  function update(change: Partial<BookmarkImageState>): void {
    state = { ...state, ...change }
    publish(state)
  }

  function releaseUrl(): void {
    if (!state.localCachedIconUrl) return
    revokeLocalIconUrl(state.localCachedIconUrl)
    update({ localCachedIconUrl: '' })
  }

  async function load(cacheKey: string, waitForCache: boolean, remoteUrl: string): Promise<void> {
    if (read().localActive) return
    if (waitForCache) update({ localCachePending: true })
    const cached = await fetchCachedBookmarkIconUrl(cacheKey, sequence)
    if (cached.stale) return
    const requestSequence = sequence.current
    if (cached.url) {
      localIconReady = true
      releaseUrl()
      update({ localCachedIconUrl: cached.url, localCachePending: false })
      return
    }
    if (remoteUrl) {
      const input = read()
      const remote = await fetchBookmarkIcon(cacheKey, remoteUrl, {
        reuseCompletedObject: input.reuseCompletedObject || input.baseState.hasProjectedImageIcon,
      })
      if (requestSequence !== sequence.current) {
        if (remote.url) revokeLocalIconUrl(remote.url)
        return
      }
      localIconReady = remote.status === 'ready'
      if (remote.url) {
        releaseUrl()
        update({ localCachedIconUrl: remote.url, cachedIconFailed: false, fallbackFailed: false })
      } else if (!state.localCachedIconUrl) {
        update({ cachedIconFailed: true, fallbackFailed: true })
      }
      if (remote.status === 'retryable') retry.failed()
      else if (remote.status === 'unavailable') retry.reset()
    }
    update({ localCachePending: false })
  }

  return {
    set(key: string): void {
      if (key === stateKey) return
      stateKey = key
      localIconReady = false
      retry.reset()
      releaseUrl()
      update({ cachedIconFailed: false, fallbackFailed: false })
      const { baseState, localActive } = read()
      if (baseState.shouldReadLocalIconCache && !localActive) {
        void load(baseState.localCacheKey, baseState.shouldWaitForLocalIconCache, baseState.shouldUseIconProxy ? baseState.proxiedHttpIconUrl : '')
      } else {
        sequence.current += 1
        update({ localCachePending: false })
      }
    },
    failed(): void {
      const { baseState } = read()
      if (state.localCachedIconUrl) {
        releaseUrl()
        localIconReady = false
        if (baseState.proxiedHttpIconUrl) {
          update({ cachedIconFailed: true, fallbackFailed: true })
          retry.failed()
        }
        return
      }
      // Direct native images enter proxy recovery on error too (Issue #28).
      if (!baseState.hasEmbeddedIcon && baseState.proxiedHttpIconUrl) {
        update({ cachedIconFailed: true, fallbackFailed: true })
        retry.failed()
      } else if (!state.cachedIconFailed && (baseState.hasEmbeddedIcon || baseState.shouldUseIconProxy)) {
        update({ cachedIconFailed: true })
        if (baseState.shouldUseIconProxy) retry.failed()
      } else {
        update({ fallbackFailed: true })
      }
    },
    loaded(): void {
      if (localIconReady) retry.reset()
      update({ localCachePending: false, fallbackFailed: false })
    },
    destroy(): void {
      retry.dispose()
      sequence.current += 1
      releaseUrl()
    },
  }
}
