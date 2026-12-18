// Service Worker 注册与页面侧配合逻辑。
//
// 拆成独立模块是为了可测：单元测试跑在 node 环境，没有真实的
// navigator.serviceWorker 和 performance 条目，只能靠注入替身。

const PRECACHE_ASSET_PREFIX = '/assets/'
const PRECACHE_LIMIT = 50

export type PrecacheMessage = { type: 'precache-assets'; urls: string[] }
export type SearchEngineIconCacheMessage = { type: 'search-engine-icons'; urls: string[] }

const SENSITIVE_QUERY_KEY = /^(?:key|token|access_token|auth|authorization|signature|sig|credential|password|code|x-amz-.+|x-goog-.+)$/i

export function createSearchEngineIconCacheMessage(iconUrls: readonly string[], origin: string): SearchEngineIconCacheMessage | null {
  if (!origin) return null
  const urls = [...new Set(iconUrls)].filter((value) => {
    try {
      const url = new URL(value)
      const iconUrl = new URL(url.searchParams.get('url') ?? '')
      const hasCredentials = Boolean(url.username || url.password || url.hash || iconUrl.username || iconUrl.password || iconUrl.hash ||
        [...url.searchParams.keys(), ...iconUrl.searchParams.keys()].some((key) => SENSITIVE_QUERY_KEY.test(key)))
      return url.origin === origin && url.pathname === '/api/search-engine-icon' &&
        [...url.searchParams.keys()].length === 1 && iconUrl.protocol === 'https:' && !hasCredentials
    } catch {
      return false
    }
  }).slice(0, 8)
  return { type: 'search-engine-icons', urls }
}

export function updateSearchEngineIconCache(
  container: { controller?: { postMessage: (message: unknown, transfer: Transferable[]) => void } | null },
  iconUrls: readonly string[],
  origin: string,
): Promise<boolean> {
  const message = createSearchEngineIconCacheMessage(iconUrls, origin)
  const controller = container.controller
  if (!message || !controller || typeof MessageChannel === 'undefined') return Promise.resolve(false)

  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timeout = setTimeout(() => finish(false), 2000)
    const finish = (ready: boolean) => {
      clearTimeout(timeout)
      channel.port1.close()
      resolve(ready)
    }
    channel.port1.onmessage = (event: MessageEvent<{ type?: unknown; ready?: unknown }>) => {
      finish(event.data?.type === 'search-engine-icons-ready' && event.data.ready === true)
    }
    try {
      controller.postMessage(message, [channel.port2])
    } catch {
      finish(false)
    }
  })
}

// 为首访期间用到的额外构建资源补缓存。构建 JS/CSS 由 Worker 从清单完整预缓存。
export function collectPrecacheAssetUrls(
  timeline: Pick<Performance, 'getEntriesByType'>,
  origin = typeof location === 'undefined' ? '' : location.origin,
): string[] {
  let entries: Array<{ name: string }> = []
  try {
    entries = timeline.getEntriesByType('resource') as Array<{ name: string }>
  } catch {
    return []
  }

  const urls = new Set<string>()
  for (const entry of entries) {
    if (urls.size >= PRECACHE_LIMIT) break

    try {
      const url = new URL(entry.name, origin || undefined)
      if (url.origin === origin && url.pathname.startsWith(PRECACHE_ASSET_PREFIX)) {
        urls.add(url.pathname)
      }
    } catch {
      // 忽略无法解析的条目
    }
  }

  return [...urls]
}

export function createPrecacheMessage(urls: string[]): PrecacheMessage | null {
  return urls.length > 0 ? { type: 'precache-assets', urls } : null
}

type ServiceWorkerContainerLike = {
  register: (url: string) => Promise<{ active?: { postMessage: (message: unknown) => void } | null }>
  controller?: { postMessage: (message: unknown) => void } | null
  addEventListener?: (type: 'message', listener: (event: { data?: unknown }) => void) => void
}

// 单独暴露、供页面在模块加载时同步调用。
//
// SW 在新版外壳可以从缓存读取时发出 shell-updated，可能早于 window load。
// 把监听绑定拖到 registerServiceWorker（跑在 load 里）就会漏掉这条消息，提示不弹。
// 分离后监听在脚本求值阶段就挂上，赢下大部分竞态窗口。
export function listenForShellUpdate(
  container: Pick<ServiceWorkerContainerLike, 'addEventListener'>,
  onShellUpdated: () => void,
): void {
  container.addEventListener?.('message', (event) => {
    if ((event.data as { type?: unknown } | undefined)?.type === 'shell-updated') onShellUpdated()
  })
}

export async function registerServiceWorker(
  container: ServiceWorkerContainerLike,
  getAssetUrls: () => string[],
): Promise<void> {
  let registration: Awaited<ReturnType<ServiceWorkerContainerLike['register']>>
  try {
    registration = await container.register('/sw.js')
  } catch {
    // 注册失败不影响应用主体功能
    return
  }

  const message = createPrecacheMessage(getAssetUrls())
  if (!message) return

  // 首次访问未被接管期间，尝试将额外分块交给已激活的 Worker。
  const target = container.controller ?? registration.active ?? null
  target?.postMessage(message)
}
