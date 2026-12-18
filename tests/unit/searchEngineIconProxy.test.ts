import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../schema.sql', () => ({ default: 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);' }))

import { readFileSync } from 'node:fs'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { publicApi } from '../../worker/index'
import { createApp } from '../../worker/app'
import type { Env } from '../../worker/types'
import { createResponseCache, installGlobalCache } from '../../server/responseCache'

const ORIGIN = 'https://nav.example.test'
const ICON_URL = 'https://favicon.example.test/search.svg'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'
const databaseSchema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')

let database: ReturnType<typeof createSqliteD1>
let fetchMock: ReturnType<typeof vi.fn>
let pending: Promise<unknown>[]
let responseCache: ReturnType<typeof createResponseCache>

beforeEach(() => {
  database = createSqliteD1(databaseSchema)
  database.sqlite.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('public_mode', JSON.stringify(true))
  database.sqlite.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run('search_engine', JSON.stringify({
    current: 'Google', engines: [{ name: 'Google', icon: ICON_URL, url_template: 'https://search.example.test/?q={q}' }],
  }))
  responseCache = createResponseCache({ maxEntries: 50, maxBytes: 1024 * 1024 })
  installGlobalCache(responseCache.cache)
  pending = []
  fetchMock = vi.fn(async () => new Response(SVG, { status: 200, headers: { 'content-type': 'image/svg+xml' } }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  database.close()
  vi.unstubAllGlobals()
})

async function getSearchIcon(iconUrl = ICON_URL) {
  const executionCtx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise) }
  const path = `/search-engine-icon?url=${encodeURIComponent(iconUrl)}`
  const response = await publicApi.request(`${ORIGIN}${path}`, { method: 'GET' }, { DB: database.db } as unknown as Env, executionCtx as never)
  await Promise.all(pending.splice(0))
  return response
}

async function getSelfHostedSearchIcon(iconUrl = ICON_URL) {
  const app = createApp()
  const executionCtx = { waitUntil: (promise: Promise<unknown>) => pending.push(promise) }
  const path = `/api/search-engine-icon?url=${encodeURIComponent(iconUrl)}`
  const response = await app.request(`${ORIGIN}${path}`, { method: 'GET' }, { DB: database.db } as unknown as Env, executionCtx as never)
  await Promise.all(pending.splice(0))
  return response
}

describe('public search engine icon proxy', () => {
  it('fetches only a configured public icon, validates its bytes, and reuses its shared response', async () => {
    const first = await getSearchIcon()
    expect(first.status).toBe(200)
    expect(first.headers.get('Content-Type')).toBe('image/svg+xml')
    expect(first.headers.get('Content-Length')).toBe(String(Buffer.byteLength(SVG)))
    expect(first.headers.get('Cache-Control')).toContain('max-age=3600')
    expect(first.headers.get('X-Search-Engine-Icon-Cache')).toBe('public')
    expect(await first.text()).toContain('<svg')
    expect(fetchMock).toHaveBeenCalledOnce()

    const second = await getSearchIcon()
    expect(second.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(responseCache.stats().entries).toBe(1)
  })

  it('works under the self-hosted runtime cache contract across repeat requests', async () => {
    const first = await getSelfHostedSearchIcon()
    const second = await getSelfHostedSearchIcon()
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(second.headers.get('Cache-Control')).toContain('max-age=3600')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('rejects changed or private settings before reusing a previously cached response', async () => {
    await getSearchIcon()
    database.sqlite.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify(false), 'public_mode')
    expect((await getSearchIcon()).status).toBe(404)

    database.sqlite.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify(true), 'public_mode')
    database.sqlite.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify({ current: '', engines: [] }), 'search_engine')
    expect((await getSearchIcon()).status).toBe(404)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each([
    'http://favicon.example.test/icon.png',
    'https://127.0.0.1/private.png',
    'https://favicon.example.test/icon.png?token=private',
    'https://user:pass@favicon.example.test/icon.png',
    'https://favicon.example.test/icon.png#fragment',
  ])('rejects unsafe configured icon URL %s before the outbound fetch', async (unsafeUrl) => {
    database.sqlite.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify({
      current: 'Unsafe', engines: [{ name: 'Unsafe', icon: unsafeUrl, url_template: 'https://search.example.test/?q={q}' }],
    }), 'search_engine')

    expect((await getSearchIcon(unsafeUrl)).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an unconfigured but otherwise safe URL without fetching it', async () => {
    expect((await getSearchIcon('https://other.example.test/icon.svg')).status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    { response: new Response(`<svg>${'x'.repeat(8 * 1024)}</svg>`, { status: 200, headers: { 'content-type': 'image/svg+xml' } }), status: 200 },
    { response: new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private.svg' } }), status: 404 },
  ])('does not cache an image that cannot enter the browser-cache contract', async ({ response: upstreamResponse, status }) => {
    fetchMock.mockResolvedValueOnce(upstreamResponse.clone())
    const response = await getSearchIcon()
    expect(response.status).toBe(status)
    expect(response.headers.get('X-Search-Engine-Icon-Cache')).toBeNull()
    expect(response.headers.get('Cache-Control')).toMatch(/no-store/)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(responseCache.stats().entries).toBe(0)
  })
})
