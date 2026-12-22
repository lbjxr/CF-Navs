import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSqliteD1 } from '../helpers/d1Sqlite'
import { hashPassword } from '../../worker/lib/crypto'
import { createSession } from '../../worker/lib/session'
import { cacheValidatedSession, clearAllCachedSessions, validateSession } from '../../worker/middleware/auth'
import authRoutes from '../../worker/routes/auth'
import type { Env } from '../../worker/types'

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
const open: ReturnType<typeof createSqliteD1>[] = []
afterEach(() => {
  vi.restoreAllMocks()
  clearAllCachedSessions()
  for (const instance of open.splice(0)) instance.close()
})

async function fixture() {
  const instance = createSqliteD1(schema)
  open.push(instance)
  instance.sqlite.prepare('INSERT INTO settings(key, value) VALUES (?, ?), (?, ?)')
    .run('admin_username', JSON.stringify('admin'), 'admin_password', JSON.stringify(await hashPassword('valid-password')))
  const env = {
    DB: instance.db,
    SESSION: { get: async () => null, put: async () => {}, delete: async () => {} },
  } as unknown as Env
  const derive = vi.spyOn(crypto.subtle, 'deriveBits')
  const login = (body: string, headers: Record<string, string> = {}) => authRoutes.request('https://example.test/login', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body,
  }, env)
  return { instance, derive, login }
}

describe('cached D1 revocation', () => {
  const logout = (env: Env, token: string) => authRoutes.request('https://example.test/logout', {
    method: 'POST', headers: { authorization: `Bearer ${token}` },
  }, env)

  async function sessionFixture() {
    const instance = createSqliteD1(schema)
    open.push(instance)
    const env = { DB: instance.db, SESSION: { get: async () => null, put: async () => {}, delete: async () => {} } } as unknown as Env
    const session = await createSession(env, 'admin')
    return { instance, env, session }
  }

  it('stores a digest in D1 and rejects after at most the existing cache lifetime despite stale KV misses', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const { instance, env, session } = await sessionFixture()
    expect(await (await logout(env, session.token)).json()).toMatchObject({ data: { revoked: true } })
    const rows = instance.sqlite.prepare('SELECT token_hash, expires_at FROM session_revocations').all()
    expect(rows).toEqual([{ token_hash: expect.stringMatching(/^[a-f0-9]{64}$/), expires_at: session.expires_at }])
    // A different isolate can still have a positive cache populated before logout.
    cacheValidatedSession(session.token, { username: 'admin', exp: session.expires_at })
    vi.mocked(Date.now).mockReturnValue(now + 14_999)
    instance.statements.length = 0
    expect(await validateSession(env, session.token)).toMatchObject({ username: 'admin' })
    expect(instance.statements).toEqual([])
    vi.mocked(Date.now).mockReturnValue(now + 15_000)
    expect(await validateSession(env, session.token)).toBeNull()
  })

  it('migrates a v5 database on its first uncached auth lookup', async () => {
    const { instance, env, session } = await sessionFixture()
    instance.sqlite.exec("DROP TABLE session_revocations; INSERT INTO settings(key, value) VALUES ('schema_version', '5')")
    clearAllCachedSessions()
    expect(await validateSession(env, session.token)).toMatchObject({ username: 'admin' })
    expect(instance.sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'session_revocations'").get()).toBeTruthy()
  })

  it('does not extend the positive cache when requests keep arriving', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const { instance, env, session } = await sessionFixture()
    clearAllCachedSessions()
    expect(await validateSession(env, session.token)).toMatchObject({ username: 'admin' })
    const reads = () => instance.statements.filter((sql) => sql.includes('FROM session_revocations')).length
    expect(reads()).toBeGreaterThan(0)
    const initialReads = reads()
    vi.mocked(Date.now).mockReturnValue(now + 10_000)
    await validateSession(env, session.token)
    expect(reads()).toBe(initialReads)
    vi.mocked(Date.now).mockReturnValue(now + 15_000)
    await validateSession(env, session.token)
    expect(reads()).toBeGreaterThan(initialReads)
  })

  it('does not turn a delayed revocation lookup into a fresh 15-second cache window', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const { instance, env, session } = await sessionFixture()
    clearAllCachedSessions()
    const prepare = instance.db.prepare.bind(instance.db)
    vi.spyOn(instance.db, 'prepare').mockImplementation((sql) => {
      const statement = prepare(sql)
      if (sql.includes('FROM session_revocations')) {
        const bind = statement.bind.bind(statement)
        statement.bind = (...args) => {
          const bound = bind(...args)
          const first = bound.first.bind(bound)
          bound.first = async () => {
            const row = await first()
            vi.mocked(Date.now).mockReturnValue(now + 14_000)
            return row as never
          }
          return bound
        }
      }
      return statement
    })
    await validateSession(env, session.token)
    instance.statements.length = 0
    vi.mocked(Date.now).mockReturnValue(now + 15_000)
    await validateSession(env, session.token)
    expect(instance.statements.some((sql) => sql.includes('FROM session_revocations'))).toBe(true)
  })

  it('does not report success when the D1 tombstone cannot be committed', async () => {
    const { instance, env, session } = await sessionFixture()
    const failing = { ...env, DB: { ...instance.db, prepare(sql: string) {
      if (sql.includes('INSERT INTO session_revocations')) throw new Error('D1 unavailable')
      return instance.db.prepare(sql)
    } } } as unknown as Env
    expect(await (await logout(failing, session.token)).json()).toMatchObject({ code: 0, data: { revoked: false, reason: 'store_unavailable' } })
  })

  it('does not authorize an uncached request if the revocation lookup fails', async () => {
    const { instance, env, session } = await sessionFixture()
    clearAllCachedSessions()
    const failing = { ...env, DB: { ...instance.db, prepare(sql: string) {
      if (sql.includes('FROM session_revocations')) throw new Error('D1 unavailable')
      return instance.db.prepare(sql)
    } } } as unknown as Env
    await expect(validateSession(failing, session.token)).rejects.toThrow('D1 unavailable')
  })
})

describe('login resource bounds', () => {
  it('rejects passwords over 256 characters before PBKDF2', async () => {
    const { login, derive } = await fixture()
    const response = await login(JSON.stringify({ username: 'admin', password: 'p'.repeat(257) }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ code: 1002 })
    expect(derive).not.toHaveBeenCalled()
  })

  it('rejects oversized actual login bodies before bootstrap', async () => {
    const { instance, login, derive } = await fixture()
    instance.statements.length = 0
    const response = await login(JSON.stringify({ username: 'admin', password: 'valid-password', padding: 'x'.repeat(8192) }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ code: 1002 })
    expect(instance.statements.some((sql) => sql.includes('FROM settings'))).toBe(false)
    expect(derive).not.toHaveBeenCalled()
  })

  it('rejects an oversized declared login body before reading credentials', async () => {
    const { instance, login, derive } = await fixture()
    instance.statements.length = 0
    const response = await login('{}', { 'content-length': '9000' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ code: 1002 })
    expect(instance.statements.some((sql) => sql.includes('FROM settings'))).toBe(false)
    expect(derive).not.toHaveBeenCalled()
  })

  it('continues to verify a 256-character password as credentials, not an invalid request', async () => {
    const { login, derive } = await fixture()
    const response = await login(JSON.stringify({ username: 'admin', password: 'p'.repeat(256) }))
    expect(await response.json()).toMatchObject({ code: 1001 })
    expect(derive).toHaveBeenCalledTimes(1)
  })
})
