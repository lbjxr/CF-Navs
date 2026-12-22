import { Hono } from 'hono'
import type { ChangePasswordReq, LoginReq, LogoutResp } from '../../shared/types'
import { ErrCode } from '../../shared/types'
import {
  authRequired,
  clearAllCachedSessions,
  clearAllSessions,
  clearCachedSession,
  extractBearerToken,
} from '../middleware/auth'
import { clearLoginFailures, getClientIp, loginRateLimit } from '../middleware/rateLimit'
import { ensureAdminBootstrap, type AdminCredentials } from '../lib/bootstrap'
import { hashPassword, verifyPassword } from '../lib/crypto'
import { fail, ok } from '../lib/response'
import { createSession } from '../lib/session'
import { revokeSession } from '../lib/sessionRevocation'
import { hasSessionBinding } from '../lib/sessionStore'
import type { HonoEnv } from '../types'
import { readJson, serverError } from '../lib/routeHelpers'

const ADMIN_PASSWORD_KEY = 'admin_password'
const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 256

export { getSessionTtlSeconds } from '../lib/session'

export function isValidNewPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH
}

// 公开：登录。受保护：登出、改密码、当前用户——worker/index.ts 把它们挂进统一
// authRequired 的受保护子应用；逐路由的 authRequired 保留为纵深防御（幂等，不重复校验）。
export const authPublicRoutes = new Hono<HonoEnv>()
export const authProtectedRoutes = new Hono<HonoEnv>()

authPublicRoutes.post('/login', loginRateLimit, async (c) => {
  const body = await readJson<LoginReq>(c, 4096)
  if (!body) return c.json(fail(ErrCode.BAD_REQUEST, 'invalid request body'))

  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = body.password
  if (!username || typeof password !== 'string' || !password) {
    return c.json(fail(ErrCode.BAD_REQUEST, 'username and password are required'))
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return c.json(fail(ErrCode.BAD_REQUEST, `password must not exceed ${MAX_PASSWORD_LENGTH} characters`))
  }

  let credentials: AdminCredentials
  try {
    credentials = await ensureAdminBootstrap(c.env)
  } catch (error) {
    return serverError(c, 'admin bootstrap failed', error)
  }

  const ip = getClientIp(c)
  const passwordOk = username === credentials.username && (await verifyPassword(password, credentials.passwordHash))
  if (!passwordOk) {
    return c.json(fail(ErrCode.UNAUTHORIZED, 'invalid credentials'))
  }

  if (credentials.resetApplied) {
    await clearAllSessions(c.env)
    clearAllCachedSessions()
  }

  const sessionPromise = createSession(c.env, credentials.username)
  const loginFailurePromise = clearLoginFailures(c.env, ip)
  const [data] = await Promise.all([sessionPromise, loginFailurePromise])
  return c.json(ok(data))
})

authProtectedRoutes.post('/logout', authRequired, async (c) => {
  // authRequired 已经校验过 token，这里只是取回原始串用于写撤销记录。
  const token = extractBearerToken(c.req.header('Authorization'))
  if (!token) {
    return c.json(fail(ErrCode.UNAUTHORIZED, 'unauthorized'), 401)
  }

  // Cached auth may reach logout even after a binding is removed; report rather than skip revocation.
  let result: LogoutResp
  if (!c.env.DB || typeof c.env.DB.prepare !== 'function' || !hasSessionBinding(c.env)) {
    result = { revoked: false, reason: 'store_unconfigured' }
  } else {
    try {
      await revokeSession(c.env.DB, token, c.get('sessionExpiresAt'))
      result = { revoked: true }
    } catch {
      // D1 写失败仍让前端清本地登录态，但不能声称 token 已撤销。
      result = { revoked: false, reason: 'store_unavailable' }
    }
  }

  clearCachedSession(token)
  return c.json(ok(result))
})

authProtectedRoutes.post('/password', authRequired, async (c) => {
  const body = await readJson<ChangePasswordReq>(c)
  if (!body) return c.json(fail(ErrCode.BAD_REQUEST, 'invalid request body'))

  if (typeof body.current_password !== 'string' || !body.current_password) {
    return c.json(fail(ErrCode.BAD_REQUEST, 'current password is required'))
  }

  if (!isValidNewPassword(body.new_password)) {
    return c.json(fail(ErrCode.BAD_REQUEST, `new password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters`))
  }

  let credentials: AdminCredentials
  try {
    credentials = await ensureAdminBootstrap(c.env, { applyCredentialReset: false })
  } catch (error) {
    return serverError(c, 'admin bootstrap failed', error)
  }

  const currentPasswordOk = await verifyPassword(body.current_password, credentials.passwordHash)
  if (!currentPasswordOk) {
    return c.json(fail(ErrCode.BAD_REQUEST, 'current password is incorrect'))
  }

  try {
    // 新密码与新的 JWT 签名密钥同一条语句写入：要么都生效，要么都不生效。
    await clearAllSessions(c.env, [[ADMIN_PASSWORD_KEY, await hashPassword(body.new_password)]])
    clearAllCachedSessions()
    return c.json(ok(null))
  } catch (error) {
    return serverError(c, 'failed to update password', error)
  }
})

authProtectedRoutes.get('/me', authRequired, (c) => {
  return c.json(ok({ username: c.get('username') }))
})

/** 两组合并的完整认证路由（单测与独立挂载用）。 */
export const authRoutes = new Hono<HonoEnv>()
authRoutes.route('/', authPublicRoutes)
authRoutes.route('/', authProtectedRoutes)

export default authRoutes
