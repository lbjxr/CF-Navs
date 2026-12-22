import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { clearErrorReportRateLimitMemory, consumeErrorReportQuota } from '../../worker/lib/errorReportRateLimit'
import errorReportRoutes from '../../worker/routes/errorReport'

class MemoryD1 {
  rows = new Map<string, { count: number; reset_at: number }>()
  prepare(sql: string) {
    return {
      bind: (key: string, resetAt: number, now: number) => ({
        run: async () => {
          if (!sql.includes('DELETE FROM error_report_rate_limits')) throw new Error('unexpected SQL')
          for (const [client, row] of this.rows) if (row.reset_at <= Number(key)) this.rows.delete(client)
          return { success: true }
        },
        first: async () => {
          const current = this.rows.get(key)
          const next = !current || current.reset_at <= now
            ? { count: 1, reset_at: resetAt }
            : { count: current.count + 1, reset_at: current.reset_at }
          this.rows.set(key, next)
          return next
        },
      }),
    }
  }
}

describe('error report rate limit', () => {
  beforeEach(() => clearErrorReportRateLimitMemory())

  it('prunes expired IP rows while preserving active counters using an expiry index', async () => {
    const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    const instance = createSqliteD1(schema)
    try {
      instance.sqlite.prepare('INSERT INTO error_report_rate_limits VALUES (?, ?, ?), (?, ?, ?)')
        .run('expired', 12, 999, 'active', 3, 50_000)
      expect(await consumeErrorReportQuota({ DB: instance.db } as never, 'new', 1000)).toBe(true)
      expect(instance.sqlite.prepare('SELECT client_key, count FROM error_report_rate_limits ORDER BY client_key').all())
        .toEqual([{ client_key: 'active', count: 3 }, { client_key: 'new', count: 1 }])
      expect(instance.sqlite.prepare('EXPLAIN QUERY PLAN DELETE FROM error_report_rate_limits WHERE reset_at <= ?').all(1000))
        .toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringContaining('USING INDEX') })]))
    } finally {
      instance.close()
    }
  })

  it('emits one log line with no controls in payload, trusted IP or user agent fields', async () => {
    const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    const instance = createSqliteD1(schema)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const { Hono } = await import('hono')
      const app = new Hono<import('../../worker/types').HonoEnv>()
      app.use('*', async (c, next) => { c.set('clientIp', '203.0.113.1\r\nforged'); await next() })
      app.route('/', errorReportRoutes)
      const response = await app.request('https://example.test/error-report', {
        method: 'POST', headers: { 'user-agent': 'fixture\tagent' },
        body: JSON.stringify({ message: 'bad\r\nerror', category: 'net\u0000work', url: 'https://example.test/\npath' }),
      }, { DB: instance.db } as never)
      expect(response.status).toBe(200)
      expect(logged).toHaveBeenCalledTimes(1)
      const line = logged.mock.calls[0][0] as string
      expect([...line].some((character) => /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(character))).toBe(false)
      expect(line).toContain('[NETWORK] baderror')
      expect(line).toContain('IP: 203.0.113.1forged | UA: fixtureagent')
    } finally {
      logged.mockRestore()
      instance.close()
    }
  })

  it('allows twelve requests per IP and resets after the window', async () => {
    const db = new MemoryD1()
    const env = { DB: db } as never
    for (let index = 0; index < 12; index += 1) expect(await consumeErrorReportQuota(env, '203.0.113.1', 1000)).toBe(true)
    expect(await consumeErrorReportQuota(env, '203.0.113.1', 1000)).toBe(false)
    expect(await consumeErrorReportQuota(env, '203.0.113.1', 61_001)).toBe(true)
  })

  it('keeps independent counters per IP', async () => {
    const db = new MemoryD1()
    const env = { DB: db } as never
    expect(await consumeErrorReportQuota(env, '203.0.113.1', 1000)).toBe(true)
    expect(await consumeErrorReportQuota(env, '203.0.113.2', 1000)).toBe(true)
    expect(db.rows.size).toBe(2)
  })

  it('creates error_report_rate_limits on an upgraded v4 database during the first report', async () => {
    const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    const v4 = schema.replace(/CREATE TABLE IF NOT EXISTS error_report_rate_limits \([\s\S]*?\);\n/, '')
      .replace(/CREATE INDEX IF NOT EXISTS idx_error_report_rate_limits_reset[^;]+;\n/, '')
    const instance = createSqliteD1(v4)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      instance.sqlite.exec("INSERT INTO settings (key, value) VALUES ('schema_version', '4')")
      const response = await errorReportRoutes.request('https://navs.example.test/error-report', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.5' },
        body: JSON.stringify({ message: 'fixture error', category: 'scripting', timestamp: 1000 }),
      }, { DB: instance.db } as never)

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ code: 0 })
      expect(instance.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'error_report_rate_limits'").get()).toBeTruthy()
    } finally {
      logged.mockRestore()
      instance.close()
    }
  })
})
