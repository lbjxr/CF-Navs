import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../schema.sql', () => ({ default: 'CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);' }))

import { createApp } from '../../worker/app'
import type { ServerConfig } from '../../server/config'
import { assembleEnv } from '../../server/nodeEnv'
import { createSqliteD1 } from '../../server/sqliteD1'
import { createSqliteKv } from '../../server/sqliteKv'
import type { Env } from '../../worker/types'

// Use the production adapters in memory. Unauthenticated requests must fail closed
// before querying D1, even though the adapter is fully available.
const config: ServerConfig = {
  host: '127.0.0.1',
  port: 0,
  sqlitePath: ':memory:',
  kvPath: ':memory:',
  distDir: './dist',
  sessionTtl: 3600,
  setupToken: '',
  initAdminUser: '',
  initAdminPassword: '',
  trustProxy: false,
  trustProxyCidrs: [],
  cacheMaxEntries: 10,
  cacheMaxBytes: 1024 * 1024,
  dataDir: '/tmp/cf-navs-test',
}

describe('node runtime 装配', () => {
  const app = createApp()
  let env: Env
  let d1: ReturnType<typeof createSqliteD1>
  let kv: ReturnType<typeof createSqliteKv>

  beforeEach(() => {
    d1 = createSqliteD1(config.sqlitePath)
    kv = createSqliteKv(config.kvPath)
    env = assembleEnv(config, { db: d1.db, kv: kv.kv, assets: { fetch: async () => new Response(null, { status: 404 }) } })
    vi.spyOn(d1.db, 'prepare')
  })
  afterEach(() => {
    kv.close()
    d1.close()
    vi.restoreAllMocks()
  })

  it('GET /api/health → 200', async () => {
    const res = await app.request('https://navs.example.test/api/health', {}, env)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { code: number; data: { status: string } }
    expect(body.code).toBe(0)
    expect(body.data.status).toBe('ok')
    expect(d1.db.prepare).not.toHaveBeenCalled()
  })

  it('受保护路由无 token → 401（不触达 D1）', async () => {
    const res = await app.request('https://navs.example.test/api/settings', {}, env)
    expect(res.status).toBe(401)
    expect(d1.db.prepare).not.toHaveBeenCalled()
  })

  it('未知 /api 路径 → 401，先行鉴权', async () => {
    const res = await app.request('https://navs.example.test/api/nope', {}, env)
    expect(res.status).toBe(401) // 受保护子应用先行鉴权，未知路径同样 fail-closed
    expect(d1.db.prepare).not.toHaveBeenCalled()
  })
})
