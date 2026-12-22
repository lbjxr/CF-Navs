import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { resetJwtSecretCache } from '../../worker/lib/jwt'
import { createSession } from '../../worker/lib/session'
import { isSessionRevoked, revokeSession, revokedSessionKey } from '../../worker/lib/sessionRevocation'
import { clearAllCachedSessions, validateSession } from '../../worker/middleware/auth'
import authRoutes from '../../worker/routes/auth'
import type { Env } from '../../worker/types'

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
const databases: Array<ReturnType<typeof createSqliteD1>> = []

function createEnv() {
  const instance = createSqliteD1(schema)
  databases.push(instance)
  const kvValues = new Map<string, string>()
  const env = {
    DB: instance.db,
    SESSION: {
      async get(key: string) { return kvValues.get(key) ?? null },
      async put(key: string, value: string) { kvValues.set(key, value) },
      async delete(key: string) { kvValues.delete(key) },
    },
  } as unknown as Env
  return { env, instance, kvValues }
}

afterEach(() => { for (const instance of databases.splice(0)) instance.close() })

beforeEach(() => {
  resetJwtSecretCache()
  clearAllCachedSessions()
})

async function me(env: Env, token: string) {
  return authRoutes.request('https://example.com/me', { headers: { authorization: `Bearer ${token}` } }, env)
}

describe('session revocation', () => {
  it('rejects a token after its D1 digest tombstone is written', async () => {
    const { env } = createEnv()
    const session = await createSession(env, 'admin')
    clearAllCachedSessions()
    expect(await (await me(env, session.token)).json()).toMatchObject({ data: { username: 'admin' } })
    clearAllCachedSessions()

    await revokeSession(env.DB, session.token, session.expires_at)
    expect((await me(env, session.token)).status).toBe(401)
  })

  it('revokes only the selected token', async () => {
    const { env } = createEnv()
    const first = await createSession(env, 'admin')
    const second = await createSession(env, 'admin')
    expect(first.token).not.toBe(second.token)

    await revokeSession(env.DB, first.token, first.expires_at)
    clearAllCachedSessions()
    expect((await me(env, first.token)).status).toBe(401)
    expect(await (await me(env, second.token)).json()).toMatchObject({ data: { username: 'admin' } })
  })

  it('keys records on the token digest, never the raw token', async () => {
    const token = 'header.payload.signature'
    const key = await revokedSessionKey(token)
    expect(key.startsWith('revoked:')).toBe(true)
    expect(key).not.toContain(token)
    expect(key.slice('revoked:'.length)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('does not write a tombstone for an expired token', async () => {
    const { env, instance } = createEnv()
    const now = Date.now()
    await revokeSession(env.DB, 'expired-token', now - 1, now)
    expect(instance.sqlite.prepare('SELECT * FROM session_revocations').all()).toEqual([])
    expect(await isSessionRevoked(env.DB, 'expired-token')).toBe(false)
  })

  it('expires tombstones at the token lifetime and prunes them on logout', async () => {
    const { env, instance } = createEnv()
    const now = Date.now()
    await revokeSession(env.DB, 'short-lived', now + 5_000, now)
    await revokeSession(env.DB, 'long-lived', now + 60_000, now + 5_000)
    expect(instance.sqlite.prepare('SELECT expires_at FROM session_revocations').all()).toEqual([{ expires_at: now + 60_000 }])
    expect(await isSessionRevoked(env.DB, 'short-lived')).toBe(false)
  })

  it('honors an existing KV tombstone during migration', async () => {
    const { env, kvValues } = createEnv()
    const token = 'legacy-token'
    kvValues.set(await revokedSessionKey(token), '1')
    expect(await isSessionRevoked(env.DB, token)).toBe(false)
    clearAllCachedSessions()
    // Legacy lookup remains part of validateSession until old tokens have expired.
    const session = await createSession(env, 'admin')
    kvValues.set(await revokedSessionKey(session.token), '1')
    clearAllCachedSessions()
    expect((await me(env, session.token)).status).toBe(401)
  })

  it('keeps positive validation cached only until the 15-second boundary', async () => {
    const now = Date.now()
    const realNow = Date.now
    Date.now = () => now
    try {
      const { env, instance } = createEnv()
      const session = await createSession(env, 'admin')
      clearAllCachedSessions()
      expect(await (await me(env, session.token)).json()).toMatchObject({ data: { username: 'admin' } })
      const initialRevocationReads = instance.statements.filter((sql) => sql.includes('FROM session_revocations')).length
      Date.now = () => now + 14_999
      await validateSession(env, session.token)
      expect(instance.statements.filter((sql) => sql.includes('FROM session_revocations'))).toHaveLength(initialRevocationReads)
      Date.now = () => now + 15_000
      await validateSession(env, session.token)
      expect(instance.statements.filter((sql) => sql.includes('FROM session_revocations')).length).toBeGreaterThan(initialRevocationReads)
    } finally {
      Date.now = realNow
    }
  })
})

describe('POST /api/logout', () => {
  async function logout(env: Env, token: string) {
    return authRoutes.request('https://example.com/logout', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` },
    }, env)
  }

  it('makes the token unusable afterwards', async () => {
    const { env } = createEnv()
    const session = await createSession(env, 'admin')
    const response = await logout(env, session.token)
    expect(response.status).toBe(200)
    clearAllCachedSessions()
    expect((await me(env, session.token)).status).toBe(401)
  })

  it('reports the revocation as done when the D1 tombstone lands', async () => {
    const { env } = createEnv()
    const session = await createSession(env, 'admin')
    expect(await (await logout(env, session.token)).json()).toEqual({ code: 0, msg: 'ok', data: { revoked: true } })
  })

  it.each(['missing', 'unavailable'] as const)('revokes in D1 without cached auth when legacy KV is %s', async (state) => {
    const { env } = createEnv()
    const session = await createSession(env, 'admin')
    clearAllCachedSessions()
    const target = { ...env, SESSION: state === 'missing' ? undefined : {
      ...env.SESSION, get: async () => { throw new Error('legacy KV down') },
    } } as unknown as Env
    // Exercise the same double middleware mount as the production protected sub-app.
    const response = await authRoutes.request('https://example.test/logout', {
      method: 'POST', headers: { authorization: `Bearer ${session.token}` },
    }, target)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ code: 0, data: { revoked: true } })
    expect(await isSessionRevoked(env.DB, session.token)).toBe(true)
    expect((await me(env, session.token)).status).toBe(401)
  })

  it('rejects a legacy-revoked token at logout when the compatibility store is available', async () => {
    const { env, kvValues, instance } = createEnv()
    const session = await createSession(env, 'admin')
    kvValues.set(await revokedSessionKey(session.token), '1')
    clearAllCachedSessions()
    const response = await logout(env, session.token)
    expect(response.status).toBe(401)
    expect(instance.sqlite.prepare('SELECT * FROM session_revocations').all()).toEqual([])
  })

  it('does not cache logout authorization after D1 write failure without legacy KV', async () => {
    const { env, instance } = createEnv()
    const session = await createSession(env, 'admin')
    clearAllCachedSessions()
    const failing = { DB: { ...instance.db, prepare(sql: string) {
      if (sql.includes('INSERT INTO session_revocations')) throw new Error('D1 write down')
      return instance.db.prepare(sql)
    } } } as unknown as Env
    expect(await (await logout(failing, session.token)).json()).toMatchObject({ data: { revoked: false } })
    expect((await me(failing, session.token)).status).toBe(401)
  })

  it('reports D1 write failures while still letting the client clear local auth', async () => {
    const { env, instance } = createEnv()
    const session = await createSession(env, 'admin')
    const broken = { ...env, DB: {
      ...instance.db,
      prepare(sql: string) {
        if (sql.includes('INSERT INTO session_revocations')) throw new Error('D1 down')
        return instance.db.prepare(sql)
      },
    } } as unknown as Env
    const response = await logout(broken, session.token)
    expect(response.status).toBe(200)
    expect((await response.json() as { data: unknown }).data).toEqual({ revoked: false, reason: 'store_unavailable' })
  })

  it('reports the missing D1 binding when a cached session reaches logout', async () => {
    const { env } = createEnv()
    const session = await createSession(env, 'admin')
    const unbound = { SESSION: env.SESSION } as unknown as Env
    const response = await logout(unbound, session.token)
    expect(response.status).toBe(200)
    expect((await response.json() as { data: unknown }).data).toEqual({ revoked: false, reason: 'store_unconfigured' })
  })

  it('rejects a logout without a valid token', async () => {
    const { env } = createEnv()
    const response = await authRoutes.request('https://example.com/logout', { method: 'POST' }, env)
    expect(response.status).toBe(401)
  })
})
