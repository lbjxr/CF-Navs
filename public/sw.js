// CF-Navs service worker.
// Strategy:
// - App shell: publish after all built scripts and stylesheets finish caching.
// - Hashed assets: cache first. Standalone documents: stale-while-revalidate.
// - `/api/category-icon/*` is network-only. The Worker performs the authoritative visibility gate before
//   its edge cache, and Cache Storage cannot revoke a private/public transition for an old entry.
// - Any icon response marked `no-store` (private objects fetched with a signed access key)
//   is never written to Cache Storage — Cache Storage does not honour Cache-Control on its own.
// - `/api/icon/*` and `/api/iconify/*` do not write bookmark icon responses to Cache Storage; Iconify
//   keeps its existing asset cache because it is not a user-private object endpoint.
// - Other `/api/*` requests: network only.

// Vite sets these markers from the generated HTML and build output.
const CACHE = 'cf-navs-v17'
const BUILD_SHELL = null
const RUNTIME_CACHE_PREFIX = 'cf-navs-v'
const SHELL_STATE_CACHE = 'cf-navs-shell-state'
const PREVIOUS_ASSETS_CACHE = 'cf-navs-previous-build-assets'
const SHELL_URL = '/index.html'
const SHELL_NAVIGATIONS = new Set(['/', SHELL_URL, '/admin', '/admin/', '/install', '/install/', '/recover', '/recover/'])
const STATIC_FILES = [SHELL_URL, '/manifest.webmanifest', '/icon.ico', '/icon.png']
const MAX_ICON_CACHE_BYTES = 512 * 1024
const MAX_PREVIOUS_ASSETS = 50
const SEARCH_ENGINE_ICON_CACHE = 'cf-navs-search-engine-icons-v1'
const SEARCH_ENGINE_ICON_CACHE_TTL_MS = 60 * 60 * 1000
const SEARCH_ENGINE_ICON_MAX_ENTRIES = 8
const SEARCH_ENGINE_ICON_MAX_BYTES = 8 * 1024
const SEARCH_ENGINE_ICON_CACHE_MAX_BYTES = 64 * 1024
const SENSITIVE_SEARCH_ICON_QUERY_KEY = /^(?:key|token|access_token|auth|authorization|signature|sig|credential|password|code|x-amz-.+|x-goog-.+)$/i
let searchEngineIconCacheWriteTail = Promise.resolve()
const allowedSearchEngineIconUrls = new Set()

function isBuildAsset(request) {
  const pathname = new URL(
    typeof request === 'string' ? request : request.url,
    self.location.origin,
  ).pathname
  return pathname === '/assets' || pathname.startsWith('/assets/')
}

function isHtmlResponse(response) {
  const contentType = response.headers.get('content-type') || ''
  return contentType.toLowerCase().includes('text/html')
}

function isCacheableResponse(request, response) {
  if (!response.ok) return false
  if (!isBuildAsset(request)) return true
  return !isHtmlResponse(response)
}

function assetNotFoundResponse() {
  return new Response(null, {
    status: 404,
    statusText: 'Not Found',
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function normalizeBuildAssetResponse(request, response) {
  if (!isBuildAsset(request) || !isHtmlResponse(response)) return response
  return assetNotFoundResponse()
}

// Installation may follow /index.html -> /. Chromium rejects that cached
// redirected Response for navigations whose redirect mode is "manual". Preserve
// bytes/headers but create a fresh response; clone so background shell comparison
// can still read the cached response independently.
function navigationResponse(response) {
  if (!response || !response.redirected) return response
  return new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

function matchCurrentCache(request) {
  return caches.open(CACHE).then((cache) => cache.match(request))
}

async function cacheResponse(request, response) {
  if (!isCacheableResponse(request, response)) return

  const copy = response.clone()
  return caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined)
}

async function cacheIconResponse(request, response) {
  if (!response.ok) return
  if (response.type === 'opaque') return
  // 私密对象的图标带签名授权，服务端标记 `private, no-store`。Cache Storage 不会自己
  // 遵守 Cache-Control，写进去就等于把私密图标留在这台机器上、并让下一个访客（同一
  // 浏览器 profile 下的访客态）cache-first 命中它。必须显式拒收。
  if ((response.headers.get('Cache-Control') || '').includes('no-store')) return

  const contentLengthHeader = response.headers.get('Content-Length')
  if (!contentLengthHeader || !/^\d+$/.test(contentLengthHeader)) return
  const contentLength = Number(contentLengthHeader)
  if (!Number.isSafeInteger(contentLength) || contentLength < 0 || contentLength > MAX_ICON_CACHE_BYTES) return
  const copy = response.clone()
  return caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined)
}

function isSearchEngineIconRequest(request) {
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname !== '/api/search-engine-icon' || request.method !== 'GET') return false
  if ([...url.searchParams.keys()].length !== 1) return false

  try {
    const iconUrl = new URL(url.searchParams.get('url') ?? '')
    return iconUrl.protocol === 'https:' && !iconUrl.username && !iconUrl.password && !iconUrl.hash &&
      ![...iconUrl.searchParams.keys()].some((key) => SENSITIVE_SEARCH_ICON_QUERY_KEY.test(key))
  } catch {
    return false
  }
}

async function pruneSearchEngineIconCache(cache) {
  const now = Date.now()
  const entries = []
  for (const request of await cache.keys()) {
    const response = await cache.match(request)
    const storedAt = Number(response?.headers.get('X-CF-Navs-Search-Icon-Stored-At'))
    const lengthHeader = response?.headers.get('Content-Length') ?? ''
    const length = /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : Number.NaN
    const valid = response?.status === 200 && response.headers.get('X-Search-Engine-Icon-Cache') === 'public' &&
      Number.isSafeInteger(storedAt) && storedAt > 0 && now >= storedAt && now - storedAt < SEARCH_ENGINE_ICON_CACHE_TTL_MS &&
      Number.isSafeInteger(length) && length >= 0 && length <= SEARCH_ENGINE_ICON_MAX_BYTES &&
      (response.headers.get('Content-Type') || '').toLowerCase().startsWith('image/') &&
      !/(?:^|,)\s*(?:no-store|private)\s*(?:,|$)/i.test(response.headers.get('Cache-Control') || '')
    let actualLength = Number.NaN
    if (valid) {
      try { actualLength = (await response.clone().arrayBuffer()).byteLength } catch { /* unreadable entries are invalid */ }
    }
    const integrityValid = valid && actualLength === length
    if (!integrityValid) {
      await cache.delete(request)
      continue
    }
    entries.push({ request, storedAt, length })
  }
  entries.sort((left, right) => left.storedAt - right.storedAt)
  let totalBytes = entries.reduce((total, entry) => total + entry.length, 0)
  while (entries.length > SEARCH_ENGINE_ICON_MAX_ENTRIES || totalBytes > SEARCH_ENGINE_ICON_CACHE_MAX_BYTES) {
    const oldest = entries.shift()
    if (!oldest) break
    totalBytes -= oldest.length
    await cache.delete(oldest.request)
  }
}

async function cacheSearchEngineIcon(request, response) {
  if (!response.ok || response.type === 'opaque' || response.headers.get('X-Search-Engine-Icon-Cache') !== 'public' ||
      !allowedSearchEngineIconUrls.has(request.url) ||
      /(?:^|,)\s*(?:no-store|private)\s*(?:,|$)/i.test(response.headers.get('Cache-Control') || '')) return response
  const contentType = (response.headers.get('Content-Type') || '').toLowerCase()
  const contentLength = response.headers.get('Content-Length') || ''
  const length = /^\d+$/.test(contentLength) ? Number(contentLength) : Number.NaN
  if (!contentType.startsWith('image/') || !Number.isSafeInteger(length) || length < 0 || length > SEARCH_ENGINE_ICON_MAX_BYTES) return response

  const write = async () => {
    try {
      const body = await response.clone().arrayBuffer()
      if (body.byteLength !== length || body.byteLength > SEARCH_ENGINE_ICON_MAX_BYTES) return
      const cache = await caches.open(SEARCH_ENGINE_ICON_CACHE)
      if (!allowedSearchEngineIconUrls.has(request.url)) return
      const headers = new Headers(response.headers)
      headers.set('X-CF-Navs-Search-Icon-Stored-At', String(Date.now()))
      await cache.put(request, new Response(body, { status: 200, headers }))
      await pruneSearchEngineIconCache(cache)
    } catch {
      // Storage errors must not prevent the already-fetched image from rendering.
    }
  }
  const pending = searchEngineIconCacheWriteTail.then(write, write)
  searchEngineIconCacheWriteTail = pending.catch(() => undefined)
  await pending
  return response
}

async function matchSearchEngineIcon(request) {
  if (!allowedSearchEngineIconUrls.has(request.url)) return undefined
  try {
    const cache = await caches.open(SEARCH_ENGINE_ICON_CACHE)
    await pruneSearchEngineIconCache(cache)
    return await cache.match(request)
  } catch {
    return undefined
  }
}

async function updateSearchEngineIconCache(urls) {
  const allowed = new Set()
  for (const value of urls.slice(0, SEARCH_ENGINE_ICON_MAX_ENTRIES)) {
    try {
      const request = new Request(value)
      const url = new URL(request.url)
      const iconUrl = new URL(url.searchParams.get('url') || '')
      if (url.origin === self.location.origin && url.pathname === '/api/search-engine-icon' &&
          [...url.searchParams.keys()].length === 1 && iconUrl.protocol === 'https:' && !iconUrl.username && !iconUrl.password &&
          !iconUrl.hash && ![...iconUrl.searchParams.keys()].some(key => SENSITIVE_SEARCH_ICON_QUERY_KEY.test(key))) {
        allowed.add(request.url)
      }
    } catch {
      // Invalid URLs are never admitted to or retained in Cache Storage.
    }
  }
  allowedSearchEngineIconUrls.clear()
  for (const value of allowed) allowedSearchEngineIconUrls.add(value)
  const cache = await caches.open(SEARCH_ENGINE_ICON_CACHE)
  for (const request of await cache.keys()) {
    if (!allowed.has(request.url)) await cache.delete(request)
  }
  await pruneSearchEngineIconCache(cache)
}

function previousVersionNames(names) {
  const current = BUILD_SHELL ? names.indexOf(CACHE) : -1
  if (current !== -1) names = names.slice(0, current)
  return names.filter((name) => name.startsWith(RUNTIME_CACHE_PREFIX) && name !== CACHE)
}

async function previousShellCache(names) {
  for (const name of names.slice().reverse()) {
    const cache = await caches.open(name)
    const shell = await cache.match(SHELL_URL)
    if (shell?.ok && isHtmlResponse(shell)) return { name, cache, shell }
  }
  return null
}

async function publishedCacheName() {
  const state = await caches.match(SHELL_URL, { cacheName: SHELL_STATE_CACHE })
  const name = await state?.text()
  return /^cf-navs-v[0-9a-f]+$/.test(name ?? '') ? name : null
}

async function matchPublishedShell() {
  if (BUILD_SHELL) {
    const name = await publishedCacheName()
    if (name && name !== CACHE) {
      const shell = await caches.match(SHELL_URL, { cacheName: name })
      if (shell?.ok && isHtmlResponse(shell)) return shell
    }
  }
  return matchCurrentCache(SHELL_URL)
}

function validEntryAsset(path, response) {
  if (response?.status !== 200 || response.redirected) return false
  const type = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
  if (path.endsWith('.css')) return type === 'text/css'
  return /^(?:application|text)\/(?:x-)?(?:javascript|ecmascript)$/.test(type ?? '')
}

async function loadBuiltShell() {
  // Fetch the canonical asset URL. Cloudflare can redirect /index.html to /.
  const request = new Request(new URL('/', self.location.origin), { cache: 'reload', mode: 'same-origin' })
  const response = await fetch(request)
  if (response.status !== 200 || !isHtmlResponse(response)) throw new Error('App shell unavailable')
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  if (sha256 !== BUILD_SHELL.sha256) throw new Error('App shell does not match this build')
  return response
}

async function cacheEntryAsset(cache, previous, path) {
  let response = await previous?.match(path)
  if (!validEntryAsset(path, response)) {
    const request = new Request(new URL(path, self.location.origin), { mode: 'same-origin' })
    response = await fetch(request)
    // A cached 404 from the publication window must not prevent recovery.
    if (response.status === 404) response = await fetch(new Request(request, { cache: 'reload' }))
  }
  if (!validEntryAsset(path, response) || !(await response.clone().arrayBuffer()).byteLength) {
    throw new Error(`App shell asset unavailable: ${path}`)
  }
  await cache.put(path, response)
}

async function cacheOptionalStaticFiles(cache) {
  await Promise.all(STATIC_FILES.filter((path) => path !== SHELL_URL).map(async (path) => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetch(new Request(new URL(path, self.location.origin), { signal: controller.signal }))
      if (response.ok) await cache.put(path, response)
    } catch {
      // Icons and the manifest must not reject an otherwise complete app build.
    } finally {
      clearTimeout(timeout)
    }
  }))
}

async function installShell() {
  const cache = await caches.open(CACHE)
  if (!BUILD_SHELL) {
    await cache.addAll(STATIC_FILES)
    await self.skipWaiting()
    return
  }

  const existingShell = await cache.match(SHELL_URL)
  const published = await publishedCacheName()
  let updated = false
  try {
    if (published === CACHE && existingShell) {
      const assets = await Promise.all(BUILD_SHELL.assets.map((path) => cache.match(path)))
      if (assets.every((asset, index) => validEntryAsset(BUILD_SHELL.assets[index], asset))) {
        await self.skipWaiting()
        return
      }
    }

    const previousNames = previousVersionNames(await caches.keys())
    if (published && published !== CACHE) previousNames.push(published)
    const previous = await previousShellCache(previousNames)
    const results = await Promise.allSettled([
      loadBuiltShell(),
      ...BUILD_SHELL.assets.map((path) => cacheEntryAsset(cache, previous?.cache, path)),
      cacheOptionalStaticFiles(cache),
    ])
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
    const shell = results[0].value
    updated = Boolean(previous && self.registration.active && await shellChanged(previous.shell, shell))
    await cache.put(SHELL_URL, shell)
    await self.skipWaiting()
    // The old worker may still be handling other requests when installation ends.
    // A single cache entry publishes the complete version for either worker to serve.
    const state = await caches.open(SHELL_STATE_CACHE)
    await state.put(SHELL_URL, new Response(CACHE))
  } catch (error) {
    if (!existingShell) await caches.delete(CACHE).catch(() => undefined)
    throw error
  }
  if (updated) await notifyClients({ type: 'shell-updated' })
}

self.addEventListener('install', (event) => {
  event.waitUntil(installShell())
})

function previousAssetRequests(requests) {
  return requests.filter((request) => {
    const url = new URL(request.url)
    return url.origin === self.location.origin && !url.search && /^\/assets\/[\w.-]+-[\w-]{8,}\.(js|css)$/.test(url.pathname)
  }).slice(0, MAX_PREVIOUS_ASSETS)
}

async function preservePreviousAssets(previous) {
  const requests = previousAssetRequests(await previous.keys())
  if (!requests.length) return

  const archive = await caches.open(PREVIOUS_ASSETS_CACHE)
  for (const request of requests) {
    const response = await previous.match(request)
    if (validEntryAsset(new URL(request.url).pathname, response)) await archive.put(request, response)
  }
}

async function trimPreviousCache(previous) {
  const requests = await previous.keys()
  const keep = new Set(previousAssetRequests(requests).map((request) => request.url))
  for (const request of requests) {
    const response = keep.has(request.url) ? await previous.match(request) : null
    if (!validEntryAsset(new URL(request.url).pathname, response)) await previous.delete(request)
  }
}

async function activateShell() {
  const names = await caches.keys()
  const published = BUILD_SHELL ? await publishedCacheName() : null
  const obsolete = previousVersionNames(names).filter((name) => name !== published)
  let retained = null
  if (BUILD_SHELL && obsolete.length) {
    const previous = await previousShellCache(obsolete)
    // Old documents can still request their hashed chunks after clients.claim().
    // Preserve only build assets from one generation, then purge old runtime caches.
    if (names.includes(PREVIOUS_ASSETS_CACHE)) await caches.delete(PREVIOUS_ASSETS_CACHE)
    if (previous) {
      try {
        await preservePreviousAssets(previous.cache)
      } catch (error) {
        // A quota failure must not discard the only copy of an old lazy chunk.
        // Reuse that generation in place, stripping HTML, icons and API data.
        await caches.delete(PREVIOUS_ASSETS_CACHE)
        await trimPreviousCache(previous.cache)
        retained = previous.name
        console.warn('Previous build assets retained in a trimmed cache after archival failed', error)
      }
    }
  }
  await Promise.all(obsolete.filter((name) => name !== retained).map((name) => caches.delete(name)))
  await self.clients.claim()
}

self.addEventListener('activate', (event) => {
  event.waitUntil(activateShell())
})

// 构建产物预热。
//
// Warm additional chunks the page used before the worker took control.
async function precacheAsset(cache, url) {
  const request = new Request(new URL(url, self.location.origin))
  const cached = await cache.match(request)
  if (cached) {
    if (isCacheableResponse(request, cached)) return
    await cache.delete(request)
  }

  if (BUILD_SHELL && await matchOtherBuildAsset(request)) return

  try {
    const response = normalizeBuildAssetResponse(request, await fetch(request))
    if (isCacheableResponse(request, response)) await cache.put(request, response)
  } catch {
    // 预缓存是 best-effort；失败不应影响页面或其余资源。
  }
}

self.addEventListener('message', (event) => {
  const data = event.data
  if (data?.type === 'search-engine-icons' && Array.isArray(data.urls)) {
    event.waitUntil(updateSearchEngineIconCache(data.urls).then(() => {
      const port = event.ports?.[0]
      port?.postMessage({ type: 'search-engine-icons-ready', ready: true })
      port?.close()
    }).catch(() => {
      const port = event.ports?.[0]
      port?.postMessage({ type: 'search-engine-icons-ready', ready: false })
      port?.close()
    }))
    return
  }
  if (!data || data.type !== 'precache-assets' || !Array.isArray(data.urls)) return
  // Optional prefetch work in the old worker can delay activation after a reload.
  if (BUILD_SHELL && (self.registration.installing || self.registration.waiting)) return

  const urls = data.urls
    .filter((value) => typeof value === 'string')
    .filter((value) => {
      try {
        const url = new URL(value, self.location.origin)
        return url.origin === self.location.origin && url.pathname.startsWith('/assets/')
      } catch {
        return false
      }
    })
    .slice(0, 50)

  if (urls.length === 0) return

  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(urls.map((url) => precacheAsset(cache, url))))
      .catch(() => undefined),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  if (isSearchEngineIconRequest(request)) {
    const cachedResponse = matchSearchEngineIcon(request)
    let networkResponse = null
    const getNetworkResponse = () => networkResponse ||= fetch(request)
    event.waitUntil(cachedResponse.then((cached) => cached || getNetworkResponse()
      .then((response) => cacheSearchEngineIcon(request, response.clone()))))
    event.respondWith(cachedResponse.then((cached) => cached || getNetworkResponse()))
    return
  }

  const isIconifyAsset =
    url.protocol === 'https:' &&
    url.hostname === 'api.iconify.design' &&
    url.pathname.endsWith('.svg')
  if (isIconifyAsset) {
    event.respondWith(
      matchCurrentCache(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            event.waitUntil(cacheIconResponse(request, response))
            return response
          }),
      ),
    )
    return
  }

  if (url.origin !== self.location.origin) return

  if (url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate' && SHELL_NAVIGATIONS.has(url.pathname)) {
    event.respondWith(matchPublishedShell().then((cached) => cached || fetch(request)).then(navigationResponse))
    return
  }

  const isStatic = isBuildAsset(request) || STATIC_FILES.includes(url.pathname)
  if (isStatic) {
    event.respondWith(
      matchCachedStatic(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            const safeResponse = normalizeBuildAssetResponse(request, response)
            event.waitUntil(cacheResponse(request, safeResponse))
            return safeResponse
          }),
      ).then((response) => request.mode === 'navigate' ? navigationResponse(response) : response),
    )
    return
  }

  // Standalone documents (such as the guide) keep their own URL and revalidate.
  if (request.mode === 'navigate') {
    event.respondWith(
      matchCurrentCache(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok && isHtmlResponse(response)) event.waitUntil(cacheResponse(request, response))
            return response
          })
          .catch(() => cached || matchPublishedShell())

        if (!cached) return network

        // 后台更新不能让请求悬空：respondWith 之后 waitUntil 保活。
        event.waitUntil(network.catch(() => undefined))
        return cached
      }).then(navigationResponse),
    )
  }
})

async function matchCachedStatic(request) {
  const cached = await matchCurrentCache(request)
  if (cached) {
    if (isCacheableResponse(request, cached)) return cached
    await caches.open(CACHE).then((cache) => cache.delete(request)).catch(() => undefined)
  }

  return BUILD_SHELL && isBuildAsset(request) ? matchOtherBuildAsset(request) : null
}

async function matchOtherBuildAsset(request) {
  const name = await publishedCacheName()
  if (name && name !== CACHE) {
    const asset = await caches.match(request, { cacheName: name })
    if (asset && isCacheableResponse(request, asset)) return asset
  }
  const archived = await caches.match(request, { cacheName: PREVIOUS_ASSETS_CACHE })
  if (archived && isCacheableResponse(request, archived)) return archived

  // Normally activation deletes these caches. One trimmed generation can remain
  // when copying its assets failed; only valid scripts/styles can be read here.
  const previous = previousVersionNames(await caches.keys()).reverse()
  for (const cacheName of previous) {
    const asset = await caches.match(request, { cacheName })
    if (validEntryAsset(new URL(request.url).pathname, asset)) return asset
  }
  return null
}

async function shellChanged(cached, response) {
  try {
    const [before, after] = await Promise.all([cached.clone().text(), response.clone().text()])
    return before !== after
  } catch {
    return false
  }
}

function notifyClients(message) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if (SHELL_NAVIGATIONS.has(new URL(client.url).pathname)) client.postMessage(message)
    }
  }).catch(() => undefined)
}
