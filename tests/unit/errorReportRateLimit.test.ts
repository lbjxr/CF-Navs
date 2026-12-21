import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { clearErrorReportRateLimitMemory, consumeErrorReportQuota } from '../../worker/lib/errorReportRateLimit'
import errorReportRoutes from '../../worker/routes/errorReport'

class MemoryD1 {
  rows = new Map<string, { count: number; reset_at: number }>()
  prepare() {
    return {
      bind: (key: string, resetAt: number, now: number) => ({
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
