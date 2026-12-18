import { afterEach, describe, expect, it, vi } from 'vitest'
import { cacheResponse, iconCacheKey } from '../../worker/lib/iconResponses'

afterEach(() => vi.unstubAllGlobals())

describe('icon response cache publication', () => {
  it('returns the same response and schedules only a cloned public body for storage', async () => {
    const put = vi.fn(async (_request: Request, _response: Response) => undefined)
    vi.stubGlobal('caches', { default: { put } })
    const pending: Promise<unknown>[] = []
    const context = { executionCtx: { waitUntil: (promise: Promise<unknown>) => pending.push(promise) } }
    const request = new Request('https://nav.example.com/api/icon/1')
    const response = new Response('synthetic icon')
    expect(cacheResponse(context, request, response)).toBe(response)
    expect(pending).toHaveLength(1)
    expect(put).toHaveBeenCalledWith(request, expect.any(Response))
    await Promise.all(pending)
    expect(await put.mock.calls[0]![1]!.text()).toBe('synthetic icon')
    expect(await response.text()).toBe('synthetic icon')
  })

  it('does not access the shared cache or schedule writes for an authorized private response', () => {
    const waitUntil = vi.fn()
    const response = new Response('synthetic private icon')
    expect(cacheResponse({ executionCtx: { waitUntil } }, null, response)).toBe(response)
    expect(waitUntil).not.toHaveBeenCalled()
  })
})

describe('icon proxy cache key', () => {
  function key(url: string) {
    return iconCacheKey(new Request(url)).url
  }

  it('collapses arbitrary query strings onto one entry', () => {
    // 图标代理匿名可访问。不归一化的话 `?v=<随机>` 每次都是新键、必然 miss，
    // 每个请求都要走一次 D1 读取，没有 icon_blob 时还会触发一次外站抓取。
    const base = key('https://nav.example.com/api/icon/1')

    expect(key('https://nav.example.com/api/icon/1?')).toBe(base)
    expect(key('https://nav.example.com/api/icon/1?foo=1')).toBe(base)
    expect(key('https://nav.example.com/api/icon/1?v=' + 'x'.repeat(200))).toBe(base)
    expect(key('https://nav.example.com/api/icon/1?v=has space')).toBe(base)
    expect(key('https://nav.example.com/api/icon/1?v=a/b')).toBe(base)
  })

  it('keeps a version-shaped v so icon updates still bust the cache', () => {
    // 前端用 `/api/category-icon/:id?v=...` 在图标改动后失效缓存，这条必须保留
    const a = key('https://nav.example.com/api/category-icon/3?v=abc123')
    const b = key('https://nav.example.com/api/category-icon/3?v=def456')

    expect(a).not.toBe(b)
    expect(a).toContain('v=abc123')
    expect(a).toBe(key('https://nav.example.com/api/category-icon/3?v=abc123&other=1'))
    // cv migrates browser URLs only; the same safe edge bytes remain reusable.
    expect(a).toBe(key('https://nav.example.com/api/category-icon/3?v=abc123&cv=3'))
    expect(a).toBe(key('https://nav.example.com/api/category-icon/3?v=abc123&cv=4'))
  })

  it('keeps different resources on different keys', () => {
    expect(key('https://nav.example.com/api/icon/1')).not.toBe(key('https://nav.example.com/api/icon/2'))
    expect(key('https://nav.example.com/api/icon/1')).not.toBe(key('https://nav.example.com/api/category-icon/1'))
  })

  it('namespaces the key so pre-PROB-20 cache entries become unreachable', () => {
    // 旧条目是在没有可见性判定的情况下写入的，而命中查询发生在判定之前；
    // 递增命名空间后旧键不可达，之后写入的条目一定过了可见性判定。
    expect(key('https://nav.example.com/api/icon/1')).toContain('ns=3')
    expect(key('https://nav.example.com/api/category-icon/1')).toContain('ns=3')
    expect(key('https://nav.example.com/api/iconify/mdi/home.svg')).toContain('ns=3')
  })
})
