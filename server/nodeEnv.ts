// Node Env 组装：把各运行时适配器收口为共享应用的 Env（worker/types.ts）。

import type { Env } from '../worker/types'
import { configToEnvVars, type ServerConfig } from './config'
import type { AssetsLike, D1Like, KvLike } from './runtime'

export interface NodeEnvParts {
  db: D1Like
  kv: KvLike
  assets: AssetsLike
}

export function assembleEnv(config: ServerConfig, parts: NodeEnvParts): Env {
  return {
    DB: parts.db as unknown as D1Database,
    SESSION: parts.kv as unknown as KVNamespace,
    ASSETS: parts.assets as unknown as Fetcher,
    ...configToEnvVars(config),
  }
}
