import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { consumeInstallAttempt, ensureInstallRateLimitTable } from '../../worker/lib/installRateLimit'
import { extractBearerToken } from '../../worker/middleware/auth'
import { getSessionTtlSeconds, isValidNewPassword } from '../../worker/routes/auth'

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')

describe('atomic login attempt rate limit', () => {
  it('keeps table fallback to a single query without rebuilding the migrated index', async () => {
    const instance = createSqliteD1(schema)
    try {
      await ensureInstallRateLimitTable(instance.db)
      expect(instance.statements).toHaveLength(1)
      instance.statements.length = 0
      await ensureInstallRateLimitTable(instance.db)
      expect(instance.statements).toHaveLength(1)
      expect(instance.sqlite.prepare('EXPLAIN QUERY PLAN DELETE FROM install_rate_limits WHERE reset_at <= ?').all(Date.now()))
        .toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringContaining('USING INDEX') })]))
    } finally {
      instance.close()
    }
  })
  it('indexes expiry and prunes expired clients without resetting active counters', async () => {
    const instance = createSqliteD1(schema)
    try {
      await ensureInstallRateLimitTable(instance.db)
      const now = Date.now()
      instance.sqlite.prepare('INSERT INTO install_rate_limits VALUES (?, ?, ?), (?, ?, ?)')
        .run('expired', 5, now - 1, 'active', 3, now + 60_000)
      await consumeInstallAttempt(instance.db, 'new-client')
      expect(instance.sqlite.prepare('SELECT client_key, count FROM install_rate_limits ORDER BY client_key').all())
        .toEqual([{ client_key: 'active', count: 3 }, { client_key: 'new-client', count: 1 }])
      expect(instance.sqlite.prepare("EXPLAIN QUERY PLAN DELETE FROM install_rate_limits WHERE reset_at <= ?").all(now))
        .toEqual(expect.arrayContaining([expect.objectContaining({ detail: expect.stringContaining('USING INDEX') })]))
    } finally {
      instance.close()
    }
  })
  it('limits after five concurrent request slots and preserves the count', async () => {
    const instance = createSqliteD1(schema)
    try {
      await ensureInstallRateLimitTable(instance.db)
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => consumeInstallAttempt(instance.db, 'login:203.0.113.3')))
      expect(outcomes.filter(Boolean)).toHaveLength(3)
      const row = instance.sqlite.prepare('SELECT count FROM install_rate_limits WHERE client_key = ?').get('login:203.0.113.3') as { count: number }
      expect(row.count).toBe(8)
    } finally {
      instance.close()
    }
  })
})

describe('extractBearerToken', () => {
  it('returns null for null, undefined, or empty Authorization', () => {
    expect(extractBearerToken(null)).toBeNull()
    expect(extractBearerToken(undefined)).toBeNull()
    expect(extractBearerToken('')).toBeNull()
  })

  it('returns null when Authorization lacks Bearer prefix', () => {
    expect(extractBearerToken('Basic abc')).toBeNull()
    expect(extractBearerToken('token123')).toBeNull()
  })

  it('extracts the token after Bearer prefix (case-insensitive)', () => {
    expect(extractBearerToken('Bearer abc123')).toBe('abc123')
    expect(extractBearerToken('bearer xyz')).toBe('xyz')
  })

  it('trims whitespace around the token', () => {
    expect(extractBearerToken('Bearer   token   ')).toBe('token')
    expect(extractBearerToken('Bearer\ttoken')).toBe('token')
  })

  it('returns null when Bearer is present but token is empty', () => {
    expect(extractBearerToken('Bearer')).toBeNull()
    expect(extractBearerToken('Bearer  ')).toBeNull()
  })
})

describe('getSessionTtlSeconds', () => {
  it('returns the default TTL for undefined, empty, or NaN input', () => {
    // DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60 = 604800
    expect(getSessionTtlSeconds(undefined)).toBe(604800)
    expect(getSessionTtlSeconds('')).toBe(604800)
    expect(getSessionTtlSeconds('not-a-number')).toBe(604800)
  })

  it('parses and returns valid positive integers', () => {
    expect(getSessionTtlSeconds('3600')).toBe(3600)
    expect(getSessionTtlSeconds('86400')).toBe(86400)
  })

  it('returns default for zero or negative values', () => {
    expect(getSessionTtlSeconds('0')).toBe(604800)
    expect(getSessionTtlSeconds('-1')).toBe(604800)
  })

  it('returns default for non-integer finite values (truncated)', () => {
    // parseInt('12.5') → 12 which is > 0
    expect(getSessionTtlSeconds('12.5')).toBe(12)
  })
})

describe('isValidNewPassword', () => {
  it('returns false for non-string values', () => {
    expect(isValidNewPassword(null)).toBe(false)
    expect(isValidNewPassword(undefined)).toBe(false)
    expect(isValidNewPassword(123)).toBe(false)
    expect(isValidNewPassword({})).toBe(false)
  })

  it('returns false for passwords shorter than 8 characters', () => {
    expect(isValidNewPassword('')).toBe(false)
    expect(isValidNewPassword('abc')).toBe(false)
    expect(isValidNewPassword('1234567')).toBe(false)
  })

  it('returns true for passwords between 8 and 256 characters', () => {
    expect(isValidNewPassword('12345678')).toBe(true)
    expect(isValidNewPassword('a'.repeat(8))).toBe(true)
    expect(isValidNewPassword('a'.repeat(256))).toBe(true)
  })

  it('returns false for passwords longer than 256 characters', () => {
    expect(isValidNewPassword('a'.repeat(257))).toBe(false)
  })
})
