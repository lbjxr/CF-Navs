import type { MiddlewareHandler } from 'hono'
import { ErrCode } from '../../shared/types'
import { fail } from '../lib/response'
import type { Env, HonoEnv, SessionValue } from '../types'
import { getJwtSecret, verifyJwt, rotateJwtSecret, refreshJwtSecretAfterVerifyFailure } from '../lib/jwt'
import { isSessionRevoked, revokedSessionKey } from '../lib/sessionRevocation'
import { hasSessionBinding } from '../lib/sessionStore'
import { appendServerTiming } from '../lib/serverTiming'

const SESSION_MEMORY_CACHE_TTL_MS = 15_000
const SESSION_MEMORY_CACHE_MAX = 256

type CachedSession = {
  session: SessionValue
  expiresAt: number
}

const sessionMemoryCache = new Map<string, CachedSession>()

export function extractBearerToken(authorization: string | undefined | null): string | null {
  if (!authorization) return null
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  return token ? token : null
}

function pruneSessionMemoryCache(now = Date.now()): void {
  for (const [token, cached] of sessionMemoryCache) {
    if (cached.expiresAt <= now || cached.session.exp <= now) {
      sessionMemoryCache.delete(token)
    }
  }

  while (sessionMemoryCache.size > SESSION_MEMORY_CACHE_MAX) {
    const oldest = sessionMemoryCache.keys().next().value as string | undefined
    if (!oldest) break
    sessionMemoryCache.delete(oldest)
  }
}

export function cacheValidatedSession(token: string, session: SessionValue, checkedAt = Date.now()): void {
  const now = Date.now()
  if (!session.username || typeof session.exp !== 'number' || session.exp <= now) {
    sessionMemoryCache.delete(token)
    return
  }

  sessionMemoryCache.set(token, {
    session,
    expiresAt: Math.min(session.exp, checkedAt + SESSION_MEMORY_CACHE_TTL_MS),
  })
  pruneSessionMemoryCache(now)
}

export function clearCachedSession(token: string): void {
  sessionMemoryCache.delete(token)
}

export function clearAllCachedSessions(): void {
  sessionMemoryCache.clear()
}

export async function clearAllSessions(
  env: Env,
  alsoWrite: ReadonlyArray<readonly [key: string, value: unknown]> = [],
): Promise<void> {
  await rotateJwtSecret(env.DB, alsoWrite)
}

export async function validateSession(env: Env, token: string, logout = false): Promise<SessionValue | null> {
  const now = Date.now()
  const cached = sessionMemoryCache.get(token)
  if (cached && cached.expiresAt > now && cached.session.exp > now) return cached.session
  if (cached) sessionMemoryCache.delete(token)

  const secret = await getJwtSecret(env.DB)
  let payload = await verifyJwt(token, secret)
  if (!payload) {
    const refreshed = await refreshJwtSecretAfterVerifyFailure(env.DB)
    if (refreshed) payload = await verifyJwt(token, refreshed)
  }
  if (!payload || !payload.username || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
    sessionMemoryCache.delete(token)
    return null
  }

  const session: SessionValue = { username: payload.username as string, exp: payload.exp as number }
  if (!env.DB || typeof env.DB.prepare !== 'function' || await isSessionRevoked(env.DB, token)) {
    sessionMemoryCache.delete(token)
    return null
  }

  const legacyStoreAvailable = hasSessionBinding(env)
  if (!legacyStoreAvailable && !logout) {
    sessionMemoryCache.delete(token)
    return null
  }
  if (legacyStoreAvailable) {
    try {
      if (await env.SESSION.get(await revokedSessionKey(token)) !== null) {
        sessionMemoryCache.delete(token)
        return null
      }
    } catch (error) {
      if (!logout) throw error
    }
  }

  if (logout) clearCachedSession(token)
  else cacheValidatedSession(token, session, now)
  return session
}

export const authRequired: MiddlewareHandler<HonoEnv> = async (c, next) => {
  if (c.get('authenticated') === true) {
    await next()
    return
  }
  const token = extractBearerToken(c.req.header('Authorization'))
  if (!token) {
    return c.json(fail(ErrCode.UNAUTHORIZED, 'unauthorized'), 401)
  }

  const startedAt = performance.now()
  const session = await validateSession(c.env, token, c.req.method === 'POST' && c.req.path.endsWith('/logout'))
  if (c.req.path === '/api/admin/data' || (c.req.method === 'GET' && /^\/api\/bookmarks\/[1-9][0-9]*$/.test(c.req.path))) {
    appendServerTiming(c, 'auth', startedAt)
  }
  if (!session) {
    return c.json(fail(ErrCode.UNAUTHORIZED, 'unauthorized'), 401)
  }

  c.set('username', session.username)
  c.set('sessionExpiresAt', session.exp)
  c.set('authenticated', true)
  await next()
}
