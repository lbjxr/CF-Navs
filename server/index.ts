// Node 入口：组装 Env → createApp() → @hono/node-server 承载。
// 优雅关闭：停收新请求 → 等待 waitUntil 后台任务排空 → 关闭资源（阶段 2 起含 SQLite）。

import { mkdirSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { createApp } from '../worker/app'
import { loadConfig } from './config'
import { createFileAssets, loadHeaderRules } from './fileAssets'
import { assembleEnv } from './nodeEnv'
import { clientIpMiddleware } from './requestContext'
import { createResponseCache, installGlobalCache } from './responseCache'
import { createExecutionContext } from './runtime'
import { createSqliteD1 } from './sqliteD1'
import { createSqliteKv } from './sqliteKv'

const config = loadConfig()
mkdirSync(config.dataDir, { recursive: true })
const d1 = createSqliteD1(config.sqlitePath)
const kv = createSqliteKv(config.kvPath)
installGlobalCache(
  createResponseCache({ maxEntries: config.cacheMaxEntries, maxBytes: config.cacheMaxBytes }).cache,
)
const assets = createFileAssets(config.distDir, await loadHeaderRules(config.distDir))
const env = assembleEnv(config, {
  db: d1.db,
  kv: kv.kv,
  assets,
})
const { ctx, drain } = createExecutionContext()
const app = createApp({ preMiddleware: clientIpMiddleware(config) })

const server = serve(
  {
    fetch: (request: Request) => app.fetch(request, env, ctx as unknown as ExecutionContext),
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    console.log(`[node] CF-Navs listening on http://${info.address}:${info.port}`)
  },
)

let shuttingDown = false
const SHUTDOWN_GRACE_MS = 10_000
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[node] received ${signal}, shutting down…`)
  // Stop accepting connections and wait for in-flight requests before closing SQLite.
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, SHUTDOWN_GRACE_MS)
    server.close(() => {
      clearTimeout(timer)
      resolve()
    })
    if ('closeIdleConnections' in server && typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections()
    }
  })
  await drain()
  kv.close()
  d1.close()
  process.exit(0)
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
