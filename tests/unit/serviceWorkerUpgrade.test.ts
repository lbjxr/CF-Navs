import { createHash, webcrypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const ORIGIN = 'https://nav.example.test'
const SHELL = '/index.html'
const SHELL_STATE = 'cf-navs-shell-state'
const PREVIOUS_ASSETS = 'cf-navs-previous-build-assets'
const SOURCE = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')

function build(id: string, hash: string, title: string) {
  const script = `/assets/index-${hash}.js`
  const style = `/assets/index-${hash}.css`
  const html = `<!doctype html><title>${title}</title><link rel="stylesheet" href="${style}"><script type="module" src="${script}"></script>`
  return { cache: `cf-navs-v${id}`, script, style, html }
}

type Build = ReturnType<typeof build>
const oldBuild = build('111111111111', 'deadbeef', 'Previous build')
const newBuild = build('222222222222', '12345678', 'Candidate build')

function urlOf(input: Request | URL | string): URL {
  return new URL(input instanceof Request ? input.url : input, ORIGIN)
}

function response(body: string | null, type: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': type } })
}

function installedEntries(release: Build): Record<string, Response> {
  return {
    [SHELL]: response(release.html, 'text/html; charset=utf-8'),
    [release.script]: response(`export const release = '${release.cache}'`, 'text/javascript; charset=utf-8'),
    [release.style]: response(`/* ${release.cache} */ body{margin:0}`, 'text/css; charset=utf-8'),
  }
}

function buildResponse(release: Build, path: string): Response {
  const entry = installedEntries(release)[path === '/' ? SHELL : path]
  if (entry) return entry
  if (path === '/manifest.webmanifest') return response('{}', 'application/manifest+json')
  if (path === '/icon.png' || path === '/icon.ico') return response('icon', 'image/png')
  return response('missing asset', 'text/plain', 404)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function createCacheStorage(initial: Record<string, Record<string, Response>> = {}) {
  const storage = new Map(Object.entries(initial).map(([name, entries]) => [
    name,
    new Map(Object.entries(entries).map(([path, value]) => [urlOf(path).href, value])),
  ]))
  const remove = vi.fn(async (name: string) => storage.delete(name))
  const beforePut = vi.fn((_name: string, _path: string): void | Promise<void> => undefined)

  return {
    beforePut,
    remove,
    cacheNames: () => [...storage.keys()],
    paths: (name: string) => [...(storage.get(name)?.keys() ?? [])].map((key) => {
      const url = new URL(key)
      return url.pathname + url.search
    }).sort(),
    async match(input: Request | string, options?: { cacheName?: string }) {
      const key = urlOf(input).href
      if (options?.cacheName) return storage.get(options.cacheName)?.get(key)?.clone()
      for (const cache of storage.values()) {
        const found = cache.get(key)
        if (found) return found.clone()
      }
    },
    keys: async () => [...storage.keys()],
    delete: remove,
    async open(name: string) {
      const entries = storage.get(name) ?? new Map<string, Response>()
      storage.set(name, entries)
      return {
        keys: async () => [...entries.keys()].map((key) => new Request(key)),
        match: async (input: Request | string) => entries.get(urlOf(input).href)?.clone(),
        delete: async (input: Request | string) => entries.delete(urlOf(input).href),
        async put(input: Request | string, value: Response) {
          const url = urlOf(input)
          await beforePut(name, url.pathname)
          const copy = value.clone()
          // Cache.put resolves after consuming the full response stream.
          await value.arrayBuffer()
          entries.set(url.href, copy)
        },
      }
    },
  }
}

type Storage = ReturnType<typeof createCacheStorage>
type Network = (path: string) => Response | Promise<Response>
type WindowClient = { url: string; postMessage: (message: unknown) => void }
type LifetimeEvent = { waitUntil: (promise: Promise<unknown>) => void }
type RequestEvent = LifetimeEvent & {
  request: Request
  respondWith: (response: Response | Promise<Response>) => void
}
type MessageEvent = LifetimeEvent & { data: unknown }
type WorkerEvent = LifetimeEvent | RequestEvent | MessageEvent

function serviceWorker(release: Build, storage: Storage, network: Network, hasActiveWorker = false) {
  const listeners = new Map<string, (event: WorkerEvent) => void>()
  const fetch = vi.fn(async (input: Request | URL | string) => network(urlOf(input).pathname))
  const skipWaiting = vi.fn(async () => { })
  const claim = vi.fn(async () => { })
  const postMessage = vi.fn()
  const matchAll = vi.fn(async (): Promise<WindowClient[]> => [{ url: `${ORIGIN}/`, postMessage }])
  const registration = { active: hasActiveWorker ? {} : null, installing: null as object | null, waiting: null as object | null }
  const buildShell = {
    sha256: createHash('sha256').update(release.html).digest('hex'),
    assets: [release.script, release.style],
  }

  const context = createContext({
    self: {
      location: new URL('/sw.js', ORIGIN),
      registration,
      skipWaiting,
      clients: { claim, matchAll },
      addEventListener: (type: string, listener: (event: WorkerEvent) => void) => listeners.set(type, listener),
      crypto: webcrypto,
    },
    caches: storage, fetch, Request, Response, Headers, URL,
    crypto: webcrypto, TextEncoder, TextDecoder, AbortController, AbortSignal,
    setTimeout, clearTimeout, console,
  })
  const script = SOURCE
    .replace(/const CACHE = 'cf-navs-v[^']+'/, `const CACHE = '${release.cache}'`)
    .replace('const BUILD_SHELL = null', `const BUILD_SHELL = ${JSON.stringify(buildShell)}`)
  runInContext(script, context)

  async function lifecycle(type: 'install' | 'activate') {
    const pending: Promise<unknown>[] = []
    listeners.get(type)?.({ waitUntil: (promise) => pending.push(promise) })
    expect(pending.length).toBeGreaterThan(0)
    await Promise.all(pending)
  }

  return {
    skipWaiting, claim, matchAll, postMessage, fetch, registration,
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    async precache(urls: string[]) {
      const pending: Promise<unknown>[] = []
      listeners.get('message')?.({
        data: { type: 'precache-assets', urls },
        waitUntil: (promise) => pending.push(promise),
      })
      await Promise.all(pending)
      return pending.length
    },
    async request(path: string, navigate = false) {
      const request = new Request(urlOf(path), { redirect: 'manual' })
      if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' })
      const pending: Promise<unknown>[] = []
      let result: Response | Promise<Response> | undefined
      listeners.get('fetch')?.({
        request,
        respondWith: (value) => { result = value },
        waitUntil: (promise) => pending.push(promise),
      })
      const resultResponse = await result
      await Promise.all(pending)
      return resultResponse
    },
  }
}

describe('service worker build upgrades', () => {
  it.each([
    ['/assets/late-write-abcdef12.js', 'text/javascript'],
    ['https://api.iconify.design/test.svg', 'image/svg+xml'],
  ])('keeps the request alive until its cache write completes for %s', async (url, mime) => {
    const storage = createCacheStorage({ [oldBuild.cache]: installedEntries(oldBuild) })
    const pendingPut = deferred<void>()
    storage.beforePut.mockImplementation(() => pendingPut.promise)
    const worker = serviceWorker(oldBuild, storage, () => new Response('retained code', {
      headers: { 'content-type': mime, 'content-length': '13' },
    }))
    let completed = false
    const request = worker.request(url).then((response) => { completed = true; return response })
    try {
      await vi.waitFor(() => expect(storage.beforePut).toHaveBeenCalledOnce())
      expect(completed).toBe(false)
      expect(await storage.match(url, { cacheName: oldBuild.cache })).toBeUndefined()
    } finally {
      pendingPut.resolve()
    }
    expect(await (await request)?.text()).toBe('retained code')
    expect(await (await storage.match(url, { cacheName: oldBuild.cache }))?.text()).toBe('retained code')
  })

  it.each(['installing', 'waiting'] as const)('ignores optional precaching while an update is %s', async (state) => {
    const chunk = '/assets/BookmarkEditModal-vQ1_c9dF.js'
    const storage = createCacheStorage({ [oldBuild.cache]: installedEntries(oldBuild) })
    const worker = serviceWorker(oldBuild, storage, () => response('export const ready = true', 'text/javascript'), true)
    worker.registration[state] = {}

    expect(await worker.precache([chunk])).toBe(0)
    expect(worker.fetch).not.toHaveBeenCalled()
    expect(storage.beforePut).not.toHaveBeenCalled()
  })

  it('still precaches valid optional build assets when no update is pending', async () => {
    const chunk = '/assets/BookmarkEditModal-vQ1_c9dF.js'
    const fallback = '/assets/Missing-abcde123.js'
    const storage = createCacheStorage({ [oldBuild.cache]: installedEntries(oldBuild) })
    const worker = serviceWorker(oldBuild, storage, (path) => path === chunk
      ? response('export const ready = true', 'text/javascript')
      : response('<!doctype html>fallback', 'text/html'), true)

    expect(await worker.precache([chunk, fallback, '/guide/', `https://other.example.test${chunk}`])).toBe(1)
    expect(worker.fetch.mock.calls.map(([input]) => urlOf(input).pathname)).toEqual([chunk, fallback])
    expect(await (await storage.match(chunk, { cacheName: oldBuild.cache }))?.text()).toBe('export const ready = true')
    expect(await storage.match(fallback, { cacheName: oldBuild.cache })).toBeUndefined()
  })

  it('publishes the complete candidate to the old worker before activation', async () => {
    const storage = createCacheStorage({
      [oldBuild.cache]: installedEntries(oldBuild),
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
    })
    const oldWorker = serviceWorker(oldBuild, storage, (path) => path === '/'
      ? buildResponse(newBuild, path)
      : response('missing asset', 'text/plain', 404))
    const pendingStyle = deferred<Response>()
    const pendingPut = deferred<void>()
    const pendingPublication = deferred<void>()
    storage.beforePut.mockImplementation((name, path) => {
      if (name === newBuild.cache && path === newBuild.style) return pendingPut.promise
      if (name === SHELL_STATE && path === SHELL) return pendingPublication.promise
    })
    const candidate = serviceWorker(newBuild, storage, (path) => (
      path === newBuild.style ? pendingStyle.promise : buildResponse(newBuild, path)
    ), true)
    let installationCompleted = false
    const installation = candidate.install().then(() => { installationCompleted = true })
    void installation.catch(() => undefined)

    try {
      await vi.waitFor(() => expect(candidate.fetch.mock.calls.map(([input]) => urlOf(input).pathname)).toContain(newBuild.style))
      expect(candidate.fetch.mock.calls.map(([input]) => urlOf(input).pathname)).toContain('/')
      expect(candidate.skipWaiting).not.toHaveBeenCalled()
      expect(await storage.match(SHELL, { cacheName: newBuild.cache })).toBeUndefined()
      expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)
      expect(await (await oldWorker.request('/', true))?.text()).toBe(oldBuild.html)
      expect(await (await oldWorker.request(SHELL, true))?.text()).toBe(oldBuild.html)
      expect(await (await storage.match(SHELL, { cacheName: oldBuild.cache }))?.text()).toBe(oldBuild.html)
      expect(oldWorker.postMessage).not.toHaveBeenCalled()

      pendingStyle.resolve(buildResponse(newBuild, newBuild.style))
      await vi.waitFor(() => expect(storage.beforePut).toHaveBeenCalledWith(newBuild.cache, newBuild.style))
      expect(candidate.skipWaiting).not.toHaveBeenCalled()
      expect(await storage.match(SHELL, { cacheName: newBuild.cache })).toBeUndefined()
      expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)

      pendingPut.resolve()
      await vi.waitFor(() => expect(storage.beforePut).toHaveBeenCalledWith(SHELL_STATE, SHELL))
      expect(candidate.skipWaiting).toHaveBeenCalledOnce()
      expect(installationCompleted).toBe(false)
      expect(candidate.postMessage).not.toHaveBeenCalled()
      expect(await (await storage.match(SHELL, { cacheName: newBuild.cache }))?.text()).toBe(newBuild.html)
      expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)
      expect(await (await oldWorker.request('/', true))?.text()).toBe(oldBuild.html)
    } finally {
      pendingStyle.resolve(buildResponse(newBuild, newBuild.style))
      pendingPut.resolve()
      pendingPublication.resolve()
      await installation
    }

    expect(candidate.skipWaiting).toHaveBeenCalledOnce()
    expect(candidate.claim).not.toHaveBeenCalled()
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)
    expect(await (await storage.match(SHELL, { cacheName: newBuild.cache }))?.text()).toBe(newBuild.html)
    expect(storage.paths(newBuild.cache)).toEqual(expect.arrayContaining([newBuild.script, newBuild.style]))
    expect(storage.cacheNames()).toContain(oldBuild.cache)

    const publication = storage.beforePut.mock.calls.findIndex(([name, path]) => name === SHELL_STATE && path === SHELL)
    expect(storage.beforePut.mock.invocationCallOrder[publication]).toBeGreaterThan(candidate.skipWaiting.mock.invocationCallOrder[0])
    oldWorker.fetch.mockClear()
    expect(await (await oldWorker.request('/', true))?.text()).toBe(newBuild.html)
    expect(await (await oldWorker.request(SHELL, true))?.text()).toBe(newBuild.html)
    expect(await (await oldWorker.request(newBuild.script))?.text()).toBe(`export const release = '${newBuild.cache}'`)
    expect(await (await oldWorker.request(newBuild.style))?.text()).toBe(`/* ${newBuild.cache} */ body{margin:0}`)
    expect(oldWorker.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['HTTP 503', () => response('unavailable', 'text/css', 503)],
    ['wrong MIME', () => response('<!doctype html>fallback', 'text/html')],
    ['empty response', () => response(null, 'text/css')],
    ['interrupted response body', () => new Response(new ReadableStream({
      start(controller) { controller.error(new Error('Connection interrupted')) },
    }), { headers: { 'content-type': 'text/css' } })],
    ['cache write failure', null],
  ] as const)('discards only the failed candidate after %s and can retry', async (_failure, failedAsset) => {
    const storage = createCacheStorage({
      [oldBuild.cache]: installedEntries(oldBuild),
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
      [PREVIOUS_ASSETS]: { '/assets/retained-abcdef12.js': response('retained', 'text/javascript') },
      'unrelated-cache': { '/elsewhere': response('unrelated', 'text/plain') },
    })
    let fail = true
    if (!failedAsset) {
      storage.beforePut.mockImplementation((name, path) => {
        if (fail && name === newBuild.cache && path === newBuild.style) throw new Error('Cache write failed')
      })
    }
    const network: Network = (path) => fail && path === newBuild.style && failedAsset
      ? failedAsset()
      : buildResponse(newBuild, path)
    const candidate = serviceWorker(newBuild, storage, network, true)

    await expect(candidate.install()).rejects.toBeDefined()
    expect(candidate.skipWaiting).not.toHaveBeenCalled()
    expect(candidate.postMessage).not.toHaveBeenCalled()
    expect(new Set(storage.remove.mock.calls.map(([name]) => name))).toEqual(new Set([newBuild.cache]))
    expect(storage.cacheNames()).toEqual([oldBuild.cache, SHELL_STATE, PREVIOUS_ASSETS, 'unrelated-cache'])
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)
    const oldWorker = serviceWorker(oldBuild, storage, network)
    expect(await (await oldWorker.request('/', true))?.text()).toBe(oldBuild.html)

    fail = false
    const retry = serviceWorker(newBuild, storage, network, true)
    await retry.install()
    expect(retry.skipWaiting).toHaveBeenCalledOnce()
    expect(await (await storage.match(SHELL, { cacheName: newBuild.cache }))?.text()).toBe(newBuild.html)
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)
  })

  it('keeps the old shell published if writing the version pointer fails', async () => {
    const storage = createCacheStorage({
      [oldBuild.cache]: installedEntries(oldBuild),
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
    })
    storage.beforePut.mockImplementation((name, path) => {
      if (name === SHELL_STATE && path === SHELL) throw new Error('Cache write failed')
    })
    const candidate = serviceWorker(newBuild, storage, (path) => buildResponse(newBuild, path), true)
    const oldWorker = serviceWorker(oldBuild, storage, (path) => buildResponse(newBuild, path))

    await expect(candidate.install()).rejects.toThrow('Cache write failed')
    expect(candidate.skipWaiting).toHaveBeenCalledOnce()
    expect(candidate.postMessage).not.toHaveBeenCalled()
    expect(storage.cacheNames()).toEqual([oldBuild.cache, SHELL_STATE])
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)
    expect(await (await oldWorker.request('/', true))?.text()).toBe(oldBuild.html)
  })

  it('rejects an otherwise valid HTML response from a different build', async () => {
    const storage = createCacheStorage({
      [oldBuild.cache]: installedEntries(oldBuild),
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
    })
    const candidate = serviceWorker(newBuild, storage, (path) => (
      path === '/' || path === SHELL ? buildResponse(oldBuild, path) : buildResponse(newBuild, path)
    ), true)

    await expect(candidate.install()).rejects.toBeDefined()
    expect(candidate.skipWaiting).not.toHaveBeenCalled()
    expect(candidate.postMessage).not.toHaveBeenCalled()
    expect(storage.cacheNames()).toEqual([oldBuild.cache, SHELL_STATE])
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(oldBuild.cache)
    expect(await (await storage.match(SHELL, { cacheName: oldBuild.cache }))?.text()).toBe(oldBuild.html)
  })

  it('notifies only app windows on publication and retains only old hashed JS and CSS on activation', async () => {
    const oldLazyScript = '/assets/BookmarkEditModal-vQ1_c9dF.js'
    const oldLazyStyle = '/assets/CategorySelect-Q_b26Lx1.css'
    const storage = createCacheStorage({
      'cf-navs-v17': { '/api/icon/7': response('legacy icon', 'image/png') },
      [oldBuild.cache]: {
        ...installedEntries(oldBuild),
        [oldLazyScript]: response('export const previous = true', 'application/javascript'),
        [oldLazyStyle]: response('body{margin:2px}', 'text/css'),
        '/assets/application.js': response('not versioned', 'text/javascript'),
        '/assets/fallback-abcde123.js': response('<!doctype html>fallback', 'text/html'),
        '/assets/font-abcde123.woff2': response('font', 'font/woff2'),
        '/api/category-icon/7?key=placeholder': response('private icon', 'image/png'),
        '/guide/': response('<!doctype html>guide', 'text/html'),
        '/icon.png': response('image', 'image/png'),
      },
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
      [PREVIOUS_ASSETS]: { '/assets/older-abcde123.js': response('older', 'text/javascript') },
      'unrelated-cache': { '/elsewhere': response('unrelated', 'text/plain') },
    })
    const candidate = serviceWorker(newBuild, storage, (path) => buildResponse(newBuild, path), true)
    const adminNotice = vi.fn()
    const unrelatedNotice = vi.fn()
    candidate.matchAll.mockResolvedValue([
      { url: `${ORIGIN}/?mode=test`, postMessage: candidate.postMessage },
      { url: `${ORIGIN}/admin`, postMessage: adminNotice },
      { url: `${ORIGIN}/guide/`, postMessage: unrelatedNotice },
      { url: `${ORIGIN}/unrelated/`, postMessage: unrelatedNotice },
    ])
    const canClaim = deferred<void>()
    candidate.claim.mockImplementation(() => canClaim.promise)
    await candidate.install()
    expect(candidate.claim).not.toHaveBeenCalled()
    expect(candidate.matchAll.mock.calls).toEqual([[{ type: 'window', includeUncontrolled: true }]])
    expect(candidate.postMessage.mock.calls).toEqual([[{ type: 'shell-updated' }]])
    expect(adminNotice.mock.calls).toEqual([[{ type: 'shell-updated' }]])
    expect(unrelatedNotice).not.toHaveBeenCalled()

    const activation = candidate.activate()
    void activation.catch(() => undefined)
    try {
      await vi.waitFor(() => expect(candidate.claim).toHaveBeenCalledOnce())
      expect(candidate.postMessage).toHaveBeenCalledOnce()
    } finally {
      canClaim.resolve()
      await activation
    }

    expect(candidate.matchAll).toHaveBeenCalledOnce()
    expect(candidate.postMessage).toHaveBeenCalledOnce()
    expect(adminNotice).toHaveBeenCalledOnce()
    // Other features own independent caches; this migration owns only runtime
    // generations and the two shell/asset stores.
    expect(storage.cacheNames().filter((name) => name.startsWith('cf-navs-v') ||
      name === SHELL_STATE || name === PREVIOUS_ASSETS).sort())
      .toEqual([newBuild.cache, SHELL_STATE, PREVIOUS_ASSETS].sort())
    expect(await (await storage.match('/elsewhere', { cacheName: 'unrelated-cache' }))?.text()).toBe('unrelated')
    expect(storage.paths(PREVIOUS_ASSETS)).toEqual([oldBuild.script, oldBuild.style, oldLazyScript, oldLazyStyle].sort())

    // The deployed asset URL is gone, but a document still holding the old hash can import it.
    candidate.fetch.mockClear()
    expect(await (await candidate.request(oldLazyScript))?.text()).toBe('export const previous = true')
    expect(candidate.fetch).not.toHaveBeenCalled()
    expect(await (await candidate.request('/', true))?.text()).toBe(newBuild.html)
  })

  it('keeps a bounded assets-only fallback after an archive write fails, then retires it on the next upgrade', async () => {
    const oldLazyScript = '/assets/BookmarkEditModal-vQ1_c9dF.js'
    const oldLazyStyle = '/assets/CategorySelect-Q_b26Lx1.css'
    const oldEntries = {
      ...installedEntries(oldBuild),
      [oldLazyScript]: response('export const previous = true', 'application/javascript'),
      [oldLazyStyle]: response('body{margin:2px}', 'text/css'),
      ...Object.fromEntries(Array.from({ length: 53 }, (_, index) => [
        `/assets/chunk-${String(index).padStart(8, '0')}.js`,
        response(`export const chunk = ${index}`, 'text/javascript'),
      ])),
      '/assets/application.js': response('not versioned', 'text/javascript'),
      '/assets/fallback-abcde123.js': response('<!doctype html>fallback', 'text/html'),
      '/assets/queried-abcde123.js?key=placeholder': response('query asset', 'text/javascript'),
      'https://other.example.test/assets/foreign-abcde123.js': response('foreign asset', 'text/javascript'),
      '/assets/font-abcde123.woff2': response('font', 'font/woff2'),
      '/api/category-icon/7?key=placeholder': response('private icon', 'image/png'),
      '/api/icon/7': response('legacy icon', 'image/png'),
      '/guide/': response('<!doctype html>guide', 'text/html'),
      '/manifest.webmanifest': response('{}', 'application/manifest+json'),
      '/icon.png': response('image', 'image/png'),
    }
    const storage = createCacheStorage({
      'cf-navs-v17': { '/api/icon/7': response('older private icon', 'image/png') },
      [oldBuild.cache]: oldEntries,
      [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) },
      [PREVIOUS_ASSETS]: { '/assets/older-abcde123.js': response('older', 'text/javascript') },
      'unrelated-cache': { '/elsewhere': response('unrelated', 'text/plain') },
    })
    storage.beforePut.mockImplementation((name) => {
      if (name === PREVIOUS_ASSETS) throw new DOMException('Archive quota exhausted', 'QuotaExceededError')
    })
    let offline = false
    const candidate = serviceWorker(newBuild, storage, (path) => {
      if (offline) throw new Error('Network offline')
      return buildResponse(newBuild, path)
    }, true)
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    try {
      await candidate.install()
      await candidate.activate()

      expect(candidate.claim).toHaveBeenCalledOnce()
      expect(warning).toHaveBeenCalled()
      expect(storage.cacheNames().filter((name) => name.startsWith('cf-navs-v')).sort())
        .toEqual([oldBuild.cache, newBuild.cache].sort())
      const retained = storage.paths(oldBuild.cache)
      expect(retained).toHaveLength(50)
      expect(retained).toEqual(expect.arrayContaining([oldBuild.script, oldBuild.style, oldLazyScript, oldLazyStyle]))
      expect(retained.every((path) => /^\/assets\/[\w.-]+-[\w-]{8,}\.(js|css)$/.test(path))).toBe(true)
      expect(await storage.match('https://other.example.test/assets/foreign-abcde123.js', { cacheName: oldBuild.cache })).toBeUndefined()
      expect(await (await storage.match('/elsewhere', { cacheName: 'unrelated-cache' }))?.text()).toBe('unrelated')
      expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)

      offline = true
      candidate.fetch.mockClear()
      expect(await (await candidate.request(oldLazyScript))?.text()).toBe('export const previous = true')
      expect(await (await candidate.request(oldLazyStyle))?.text()).toBe('body{margin:2px}')
      expect(candidate.fetch).not.toHaveBeenCalled()
      expect(await (await candidate.request('/', true))?.text()).toBe(newBuild.html)

      storage.beforePut.mockReset()
      const nextBuild = build('333333333333', '87654321', 'Next build')
      const next = serviceWorker(nextBuild, storage, (path) => buildResponse(nextBuild, path), true)
      await next.install()
      await next.activate()

      expect(next.claim).toHaveBeenCalledOnce()
      expect(storage.cacheNames().filter((name) => name.startsWith('cf-navs-v'))).toEqual([nextBuild.cache])
      expect(storage.paths(PREVIOUS_ASSETS)).toEqual([newBuild.script, newBuild.style].sort())
      expect(await storage.match(oldLazyScript, { cacheName: PREVIOUS_ASSETS })).toBeUndefined()
      expect(await (await storage.match('/elsewhere', { cacheName: 'unrelated-cache' }))?.text()).toBe('unrelated')
    } finally {
      warning.mockRestore()
    }
  })

  it('precaches the optional manifest and app icons on first installation', async () => {
    const storage = createCacheStorage()
    const candidate = serviceWorker(newBuild, storage, (path) => buildResponse(newBuild, path))

    await candidate.install()

    expect(storage.paths(newBuild.cache)).toEqual(expect.arrayContaining([
      SHELL, newBuild.script, newBuild.style, '/manifest.webmanifest', '/icon.ico', '/icon.png',
    ]))
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)
    expect(candidate.skipWaiting).toHaveBeenCalledOnce()
  })

  it.each(['/manifest.webmanifest', '/icon.ico', '/icon.png'])('still publishes the complete critical shell when optional %s returns 503', async (unavailable) => {
    const storage = createCacheStorage()
    const candidate = serviceWorker(newBuild, storage, (path) => path === unavailable
      ? response('optional asset unavailable', 'text/plain', 503)
      : buildResponse(newBuild, path))

    await candidate.install()

    expect(candidate.fetch.mock.calls.map(([input]) => urlOf(input).pathname)).toContain(unavailable)
    expect(storage.paths(newBuild.cache)).toEqual(expect.arrayContaining([SHELL, newBuild.script, newBuild.style]))
    expect(await storage.match(unavailable, { cacheName: newBuild.cache })).toBeUndefined()
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)
    expect(candidate.skipWaiting).toHaveBeenCalledOnce()
  })

  it.each([
    ['first install', null, false],
    ['same HTML', newBuild, true],
    ['different cached HTML without an active worker', oldBuild, false],
  ] as const)('publishes without an update notice for %s', async (_scenario, previous, hasActiveWorker) => {
    const storage = createCacheStorage(previous
      ? { [oldBuild.cache]: installedEntries(previous), [SHELL_STATE]: { [SHELL]: new Response(oldBuild.cache) } }
      : {})
    const candidate = serviceWorker(newBuild, storage, (path) => buildResponse(newBuild, path), hasActiveWorker)

    await candidate.install()
    await candidate.activate()

    expect(candidate.skipWaiting).toHaveBeenCalledOnce()
    expect(candidate.claim).toHaveBeenCalledOnce()
    expect(candidate.matchAll).not.toHaveBeenCalled()
    expect(candidate.postMessage).not.toHaveBeenCalled()
    expect(await (await storage.match(SHELL, { cacheName: SHELL_STATE }))?.text()).toBe(newBuild.cache)
  })
})
