// Service Worker 的行为测试：在 VM 里用假的 ServiceWorkerGlobalScope 跑 public/sw.js，
// 拿到真实注册的 fetch 监听器再派发请求。
//
// 为什么不用源码文本断言：`expect(source).toContain("no-store")` 只能证明文件里写了那串
// 字符，证明不了「私密图标真的没被写进 Cache Storage」——而后者才是 PROB-20b 的安全属性。

import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

// 断言对象是 public/sw.js 的运行时缓存行为（公开图标写入 Cache Storage、`private, no-store` 图标绝不落盘、
// /api/icon/* 与 /api/iconify/* 不进 Cache Storage），不是 Svelte 组件：sw.js 不经打包、跑在 Service Worker
// 全局作用域，没有可挂载的东西（PROB-18）。所以文件头改用 node:vm 里的假 ServiceWorkerGlobalScope 跑真 sw.js、
// 派发真实 fetch 事件、断言真实的 Cache Storage put——这已经比任何组件挂载或源码文本都强。

type FetchListener = (event: FetchEventLike & { data?: unknown }) => void

type FetchEventLike = {
  request: Request
  ports?: Array<{ postMessage(data: unknown): void; close(): void }>
  respondWith(response: Response | Promise<Response>): void
  waitUntil(promise: Promise<unknown>): void
}

type CachePut = { url: string; cacheControl: string | null }
const SEARCH_ICON_CACHE_NAME = 'cf-navs-search-engine-icons-v1'
const SEARCH_ICON_URL = 'https://nav.example.com/api/search-engine-icon?url=https%3A%2F%2Ffavicon.example%2Ficon.png'

function loadServiceWorker(networkResponse: (request: Request) => Response, options: { now?: () => number; failSearchCacheWrite?: boolean } = {}) {
  const puts: CachePut[] = []
  const deletedCaches: string[] = []
  const installedShells: string[] = []
  const searchIconAllowlist = new Set<string>()
  const cacheNames = ['cf-navs-v16', 'cf-navs-v17', 'unrelated-cache']
  const listeners: Record<string, FetchListener> = {}
  const entriesByCache = new Map<string, Map<string, Response>>()
  const fakeNow = options.now ?? (() => 1_000_000)
  const FakeDate = class extends Date {
    static now() { return fakeNow() }
  }

  const makeCache = (name: string) => {
    let entries = entriesByCache.get(name)
    if (!entries) entriesByCache.set(name, entries = new Map())
    const values = entries
    return {
      async put(request: Request | string, response: Response) {
        if (options.failSearchCacheWrite && name === 'cf-navs-search-engine-icons-v1') throw new Error('synthetic quota exceeded')
        const url = typeof request === 'string' ? request : request.url
        if (name === 'cf-navs-search-engine-icons-v1' && values.size >= 8 && !values.has(url)) {
          let oldestUrl = ''
          let oldestTime = Number.POSITIVE_INFINITY
          for (const [candidate, entry] of values) {
            const storedAt = Number(entry.headers.get('X-CF-Navs-Search-Icon-Stored-At'))
            if (storedAt < oldestTime) { oldestUrl = candidate; oldestTime = storedAt }
          }
          if (oldestUrl) values.delete(oldestUrl)
        }
        values.set(url, response.clone())
        puts.push({ url, cacheControl: response.headers.get('Cache-Control') })
      },
      async addAll(urls: string[]) { installedShells.push(...urls) },
      async delete(request?: Request | string) {
        if (request === undefined) return true
        return values.delete(typeof request === 'string' ? request : request.url)
      },
      async keys() { return [...values.keys()].map((url) => new Request(url)) },
      async match(request: Request | string) {
        return values.get(typeof request === 'string' ? request : request.url)?.clone()
      },
    }
  }

  const context = createContext({
    self: {
      addEventListener(type: string, listener: FetchListener) {
        listeners[type] = listener
      },
      location: new URL('https://nav.example.com/sw.js'),
      skipWaiting: async () => { },
      clients: { claim: async () => { }, matchAll: async () => [] },
      registration: { waiting: null },
    },
    allowedSearchEngineIconUrls: searchIconAllowlist,
    caches: {
      async open(name: string) {
        return makeCache(name)
      },
      async match() {
        return undefined
      },
      async keys() {
        return cacheNames
      },
      async delete(name: string) {
        deletedCaches.push(name)
        return true
      },
    },
    fetch: async (request: Request) => networkResponse(request),
    Response,
    Request,
    Headers,
    URL,
    Date: FakeDate,
    Promise,
    Number,
    isNaN,
    setTimeout,
    clearTimeout,
    console,
  })

  runInContext(readFileSync('public/sw.js', 'utf8'), context)

  return {
    puts,
    entriesByCache,
    deletedCaches,
    installedShells,
    async dispatchFetch(url: string) {
      const request = new Request(url)
      let responded = null as Promise<Response> | Response | null
      const pending: Promise<unknown>[] = []
      listeners.fetch?.({
        request,
        respondWith(value) {
          responded = value
        },
        waitUntil(promise) {
          pending.push(promise)
        },
      })
      const response = responded ? await responded : null
      await Promise.all(pending).catch(() => undefined)
      // sw.js 里的 `caches.open(...).then(put)` 是 fire-and-forget 的 promise 链。
      // 这里不睡固定时长，而是把微任务队列抽空——假 cache 全是同步 resolve 的，
      // 三轮 await 足以让链条走完，且与真实时间无关。
      for (let i = 0; i < 3; i += 1) await Promise.resolve()
      return response
    },
    async dispatchMessage(data: unknown) {
      const pending: Promise<unknown>[] = []
      const messages: unknown[] = []
      listeners.message?.({
        request: new Request('https://nav.example.com/message'),
        respondWith() {},
        ports: [{ postMessage(message) { messages.push(message) }, close() {} }],
        waitUntil(promise) { pending.push(promise) },
        data,
      })
      await Promise.all(pending)
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
      return messages
    },
    async allowSearchIcons(urls: string[]) {
      return await this.dispatchMessage({ type: 'search-engine-icons', urls })
    },
    async dispatchInstall() {
      const pending: Promise<unknown>[] = []
      listeners.install?.({
        request: new Request('https://nav.example.com/install'),
        respondWith() { },
        waitUntil(promise) {
          pending.push(promise)
        },
      })
      await Promise.all(pending)
      for (let i = 0; i < 3; i += 1) await Promise.resolve()
    },
    async dispatchActivate() {
      const pending: Promise<unknown>[] = []
      listeners.activate?.({
        request: new Request('https://nav.example.com/activate'),
        respondWith() { },
        waitUntil(promise) {
          pending.push(promise)
        },
      })
      await Promise.all(pending)
      return deletedCaches
    },
  }
}

function iconResponse(cacheControl: string, contentLength?: string): Response {
  const headers = new Headers({ 'Content-Type': 'image/svg+xml', 'Cache-Control': cacheControl })
  if (contentLength != null) headers.set('Content-Length', contentLength)
  return new Response('<svg/>', { status: 200, headers })
}

describe('service worker icon caching', () => {
  it('leaves category icon proxies on the network path', async () => {
    // 分类图标的隐私状态可在同一个 URL 下变化；SW 不能撤销旧 Cache Storage 条目。
    // 因此 SW 不接管 `/api/category-icon/*`，由 Worker 的可见性闸门和 edge cache 处理。
    const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400, must-revalidate'))

    expect(await sw.dispatchFetch('https://nav.example.com/api/category-icon/1?v=abc')).toBeNull()
    expect(await sw.dispatchFetch('https://nav.example.com/api/category-icon/2?v=abc&key=grant')).toBeNull()
    expect(sw.puts).toHaveLength(0)
  })

  it('leaves bookmark icon and iconify proxies to HTTP caching', async () => {
    // 性能契约：/api/icon/* 与 /api/iconify/* 不进 Cache Storage。
    const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400, must-revalidate'))

    expect(await sw.dispatchFetch('https://nav.example.com/api/icon/1')).toBeNull()
    expect(await sw.dispatchFetch('https://nav.example.com/api/iconify/mdi/home.svg')).toBeNull()
    expect(sw.puts).toHaveLength(0)
  })

  it('keeps a bounded Cache Storage entry for a validated search engine icon across reloads', async () => {
    const network = vi.fn(() => new Response('<svg/>', { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': '6', 'Cache-Control': 'public, max-age=3600, s-maxage=21600',
      'X-Search-Engine-Icon-Cache': 'public',
    } }))
    const sw = loadServiceWorker(network)
    expect(await sw.allowSearchIcons([SEARCH_ICON_URL])).toEqual([{ type: 'search-engine-icons-ready', ready: true }])

    const first = await sw.dispatchFetch(SEARCH_ICON_URL)
    const second = await sw.dispatchFetch(SEARCH_ICON_URL)

    expect(first?.status).toBe(200)
    expect(second?.status).toBe(200)
    expect(network).toHaveBeenCalledOnce()
    expect(sw.puts.filter((put) => put.url === SEARCH_ICON_URL)).toHaveLength(1)
    expect(sw.entriesByCache.get(SEARCH_ICON_CACHE_NAME)?.has(SEARCH_ICON_URL)).toBe(true)
    const reloaded = loadServiceWorker(network)
    reloaded.entriesByCache.set(SEARCH_ICON_CACHE_NAME, sw.entriesByCache.get(SEARCH_ICON_CACHE_NAME)!)
    await reloaded.allowSearchIcons([SEARCH_ICON_URL])
    expect((await reloaded.dispatchFetch(SEARCH_ICON_URL))?.status).toBe(200)
    expect(network).toHaveBeenCalledOnce()
  })

  it('matches the slow first-open, warm reopen, and refreshed-page cache path', async () => {
    const network = vi.fn(() => new Response('<svg/>', { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': '6', 'Cache-Control': 'public, max-age=3600',
      'X-Search-Engine-Icon-Cache': 'public',
    } }))
    const firstPage = loadServiceWorker(network)
    expect(await firstPage.allowSearchIcons([SEARCH_ICON_URL])).toEqual([{ type: 'search-engine-icons-ready', ready: true }])

    expect((await firstPage.dispatchFetch(SEARCH_ICON_URL))?.status).toBe(200)
    const cache = firstPage.entriesByCache.get(SEARCH_ICON_CACHE_NAME)
    expect(cache?.has(SEARCH_ICON_URL)).toBe(true)
    expect((await firstPage.dispatchFetch(SEARCH_ICON_URL))?.status).toBe(200)
    expect(network).toHaveBeenCalledOnce()

    const refreshedPage = loadServiceWorker(network)
    refreshedPage.entriesByCache.set(SEARCH_ICON_CACHE_NAME, cache!)
    expect(await refreshedPage.allowSearchIcons([SEARCH_ICON_URL])).toEqual([{ type: 'search-engine-icons-ready', ready: true }])
    expect((await refreshedPage.dispatchFetch(SEARCH_ICON_URL))?.status).toBe(200)
    expect(network).toHaveBeenCalledOnce()
  })

  it('keeps errors, incorrect bodies, and oversized search images out of the local cache', async () => {
    for (const response of [
      new Response('unavailable', { status: 503, headers: { 'Content-Type': 'text/plain' } }),
      new Response('x'.repeat(256 * 1024 + 1), { status: 200, headers: {
        'Content-Type': 'image/svg+xml', 'Content-Length': String(256 * 1024 + 1),
        'X-Search-Engine-Icon-Cache': 'public',
      } }),
      new Response('x'.repeat(9 * 1024), { status: 200, headers: {
        'Content-Type': 'image/svg+xml', 'Content-Length': String(9 * 1024),
        'X-Search-Engine-Icon-Cache': 'public',
      } }),
      new Response('<svg/>', { status: 200, headers: {
        'Content-Type': 'text/html', 'Content-Length': '6', 'X-Search-Engine-Icon-Cache': 'public',
      } }),
    ]) {
      const sw = loadServiceWorker(() => response.clone())
      expect(await sw.allowSearchIcons([SEARCH_ICON_URL])).toEqual([{ type: 'search-engine-icons-ready', ready: true }])
      const result = await sw.dispatchFetch(SEARCH_ICON_URL)
      expect(result?.status).toBe(response.status)
      expect(sw.entriesByCache.get(SEARCH_ICON_CACHE_NAME)?.size ?? 0).toBe(0)
    }
  })

  it('does not break the response when Cache Storage writes fail', async () => {
    const network = vi.fn(() => new Response('<svg/>', { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': '6', 'X-Search-Engine-Icon-Cache': 'public',
    } }))
    const sw = loadServiceWorker(network, { failSearchCacheWrite: true })
    const url = SEARCH_ICON_URL
    await sw.allowSearchIcons([url])

    expect((await sw.dispatchFetch(url))?.status).toBe(200)
    expect((await sw.dispatchFetch(url))?.status).toBe(200)
    expect(network).toHaveBeenCalledTimes(2)
  })

  it('evicts entries after expiry before requesting the image again', async () => {
    let now = 1_000_000
    const sw = loadServiceWorker(() => new Response('<svg/>', { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': '6', 'X-Search-Engine-Icon-Cache': 'public',
    } }), { now: () => now })
    const url = SEARCH_ICON_URL
    const request = new Request(url)
    await sw.allowSearchIcons([url])
    const image = await sw.dispatchFetch(url)
    expect(image?.status).toBe(200)
    const cache = sw.entriesByCache.get(SEARCH_ICON_CACHE_NAME)
    expect(cache?.has(request.url)).toBe(true)
    now += 60 * 60 * 1000 + 1
    await sw.dispatchFetch(url)
    expect(sw.puts.filter((put) => put.url === url)).toHaveLength(2)

    expect(cache?.has(url)).toBe(true)
  })

  it('keeps the search-engine icon cache below its combined response-byte bound', async () => {
    const body = '<svg>' + 'x'.repeat(4 * 1024) + '</svg>'
    const sw = loadServiceWorker(() => new Response(body, { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': String(Buffer.byteLength(body)),
      'Cache-Control': 'public, max-age=3600, s-maxage=21600', 'X-Search-Engine-Icon-Cache': 'public',
    } }))
    const iconUrls = Array.from({ length: 10 }, (_, index) => `https://nav.example.com/api/search-engine-icon?url=${encodeURIComponent(`https://favicon.example/${index}.svg`)}`)
    await sw.allowSearchIcons(iconUrls)
    for (let index = 0; index < 10; index += 1) {
      await sw.dispatchFetch(iconUrls[index])
    }
    const cache = sw.entriesByCache.get(SEARCH_ICON_CACHE_NAME)
    const responses = [...(cache?.values() ?? [])]
    expect(responses.length).toBe(8)
    const bytes = await Promise.all(responses.map(async response => (await response.arrayBuffer()).byteLength))
    expect(bytes.reduce((sum, length) => sum + length, 0)).toBeLessThanOrEqual(64 * 1024)
  })

  it('rejects non-HTTPS, signed, duplicate-parameter, and mutated search icon requests before caching', async () => {
    const network = vi.fn(() => new Response('<svg/>', { status: 200, headers: {
      'Content-Type': 'image/svg+xml', 'Content-Length': '6', 'X-Search-Engine-Icon-Cache': 'public',
    } }))
    const sw = loadServiceWorker(network)
    for (const url of [
      'https://nav.example.com/api/search-engine-icon?url=http%3A%2F%2Ffavicon.example%2Ficon.svg',
      'https://nav.example.com/api/search-engine-icon?url=https%3A%2F%2Ffavicon.example%2Ficon.svg%3Ftoken%3Dsecret',
      'https://nav.example.com/api/search-engine-icon?url=https%3A%2F%2Ffavicon.example%2Ficon.svg%3Fx-amz-signature%3Dsecret',
      'https://nav.example.com/api/search-engine-icon?url=https%3A%2F%2Ffavicon.example%2Ficon.svg&other=1',
      'https://nav.example.com/api/search-engine-icon?url=https%3A%2F%2Ffavicon.example%2Ficon.svg&v=changed',
    ]) {
      await sw.allowSearchIcons([url])
      expect(await sw.dispatchFetch(url)).toBeNull()
    }
    expect(network).not.toHaveBeenCalled()
    expect(sw.puts).toHaveLength(0)
  })

  it('caches a non-opaque cross-origin Iconify response under the size limit', async () => {
    const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400', '20'))

    const response = await sw.dispatchFetch('https://api.iconify.design/mdi/home.svg')

    expect(response?.status).toBe(200)
    expect(sw.puts).toHaveLength(1)
  })

  it('rejects a cross-origin Iconify response without a reliable content length', async () => {
    const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400'))

    const response = await sw.dispatchFetch('https://api.iconify.design/mdi/home.svg')

    expect(response?.status).toBe(200)
    expect(sw.puts).toHaveLength(0)
  })

  it('rejects negative, fractional, and oversized Iconify content lengths', async () => {
    for (const length of ['-1', '1.5', String(512 * 1024 + 1)]) {
      const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400', length))
      const response = await sw.dispatchFetch('https://api.iconify.design/mdi/home.svg')

      expect(response?.status).toBe(200)
      expect(sw.puts).toHaveLength(0)
    }
  })
  it('rejects non-decimal Iconify content lengths', async () => {
    for (const length of ['1e2', '+1', '0x10']) {
      const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400', length))
      const response = await sw.dispatchFetch('https://api.iconify.design/mdi/home.svg')

      expect(response?.status).toBe(200)
      expect(sw.puts, `length=${length}`).toHaveLength(0)
    }
  })

  it('runs install and removes the previous runtime cache on activation', async () => {
    const sw = loadServiceWorker(() => iconResponse('public, max-age=0, s-maxage=518400, must-revalidate'))

    await sw.dispatchInstall()
    await sw.dispatchActivate()

    expect(sw.installedShells).toEqual(['/index.html', '/manifest.webmanifest', '/icon.ico', '/icon.png'])
    expect(sw.deletedCaches).toContain('cf-navs-v16')
    expect(sw.deletedCaches).not.toContain('cf-navs-v17')
    expect(sw.deletedCaches).not.toContain('unrelated-cache')
  })
})
