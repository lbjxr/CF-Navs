import type { MiddlewareHandler } from 'hono'
import { ErrCode } from '../../shared/types'
import { fail } from '../lib/response'
import { hasSessionBinding } from '../lib/sessionStore'
import type { Env, HonoEnv } from '../types'
import { consumeInstallAttempt, ensureInstallRateLimitTable, clearInstallFailures } from '../lib/installRateLimit'

const LOGIN_RATE_LIMIT_PREFIX = 'rl:login:'

/**
 * 信任边界（方案阶段 4）：Node 入口经 server/requestContext 解析出可信 IP 并
 * 注入 c.set('clientIp') 时，优先采用注入值，绝不读取可能被客户端伪造的转发头；
 * Worker 路径不注入，走 Cloudflare 边缘强制写入的 cf-connecting-ip 头。
 */
export function getClientIp(c: {
  req: { header: (name: string) => string | undefined }
  get?: (key: 'clientIp') => string | undefined
}): string {
  const injected = c.get?.('clientIp')
  if (injected) return injected
  const forwarded = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? c.req.header('x-real-ip')
  return forwarded?.split(',')[0]?.trim() || 'unknown'
}

function getRateLimitKey(ip: string): string {
  return `${LOGIN_RATE_LIMIT_PREFIX}${ip}`
}

async function reserveLoginAttempt(env: Env, ip: string): Promise<boolean> {
  await ensureInstallRateLimitTable(env.DB)
  return !(await consumeInstallAttempt(env.DB, getRateLimitKey(ip)))
}

export async function clearLoginFailures(env: Env, ip: string): Promise<void> {
  await clearInstallFailures(env.DB, getRateLimitKey(ip))
}

export const loginRateLimit: MiddlewareHandler<HonoEnv> = async (c, next) => {
  // 缺 `SESSION` 绑定时给出可定位的错误，而不是让 `env.SESSION.get` 抛 TypeError 由
  // 全局 onError 兜成 `code=1500 internal server error`（PROB-31）。登录限流的整个意义
  // 就是那个 KV，没有它不能假装限流成功——口径与 `/install` 的 `bindings_missing` 一致。
  if (!hasSessionBinding(c.env)) {
    return c.json(fail(ErrCode.SERVER_ERROR, 'required SESSION binding is unavailable'))
  }

  const ip = getClientIp(c)
  if (!await reserveLoginAttempt(c.env, ip)) {
    return c.json(fail(ErrCode.RATE_LIMITED, 'too many login attempts'))
  }

  await next()
}
