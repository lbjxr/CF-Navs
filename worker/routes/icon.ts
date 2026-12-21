import { Hono, type Handler, type MiddlewareHandler } from 'hono'
import type { IconAccessResp } from '../../shared/types'
import { ErrCode } from '../../shared/types'
import {
  getBookmarkIconData,
  getCategory,
  isBookmarkIconAnonymouslyVisibleById,
  isCategoryIconAnonymouslyVisible,
  setIconBlob,
  getSettingValues,
} from '../lib/db'
import {
  dataUriToResponse,
  fetchIcon,
  iconBytesToDataUri,
  iconBytesToResponse,
  isIconifyIconUrl,
} from '../lib/iconData'
import { iconifyUrlFromParams, normalizeIconifySearchQuery, searchIconifyIcons } from '../lib/iconifySearch'
import {
  cachedFallbackIconResponse,
  cacheResponse,
  errorIconResponse,
  fallbackIconResponse,
  ICON_FAILURE_CACHE,
  getCachedResponse,
  iconCacheKey,
  iconFetchFallbackResponse,
  ICON_FALLBACK_CACHE,
  ICON_PRIVATE_CACHE,
  ICON_SUCCESS_CACHE,
  transientIconErrorResponse,
} from '../lib/iconResponses'
import { createIconAccessGrant, verifyIconAccessGrant } from '../lib/iconSignature'
import { getJwtSecret, refreshJwtSecretAfterVerifyFailure } from '../lib/jwt'
import { decodeVersionedIcon } from '../lib/iconRevision'
import { fail, ok } from '../lib/response'
import type { AppContext } from '../lib/routeHelpers'
import type { HonoEnv } from '../types'
import { getSearchEngineIconCacheKey, isCacheableSearchEngineIconResponse, isConfiguredSearchEngineIcon } from '../lib/searchEngineIcon'
import { MAX_ICON_RESPONSE_BYTES } from '../lib/iconData'

// 公开：图标代理（Iconify 预览、书签/分类对象图标，匿名可见性闸门在各自处理器内）。
export const iconRoutes = new Hono<HonoEnv>()
// 受保护：签发私密图标授权、Iconify 搜索。由 worker/index.ts 挂进受保护子应用。
export const iconProtectedRoutes = new Hono<HonoEnv>()
function normalizeCategoryIconUrl(value: string): string | null {
  const icon = value.trim()
  if (!icon) return null
  if (/^data:image\//i.test(icon) || /^https?:\/\//i.test(icon)) return icon

  const normalized = normalizeIconifySearchQuery(icon)
  const [prefix, name] = normalized.split(':')
  return prefix && name ? iconifyUrlFromParams(prefix, name) : null
}

iconRoutes.get('/search-engine-icon', async (c) => {
  const requestUrl = new URL(c.req.url)
  if ([...requestUrl.searchParams.keys()].length !== 1 || !requestUrl.searchParams.has('url')) {
    return errorIconResponse('invalid search engine icon', 400)
  }
  const iconUrl = requestUrl.searchParams.get('url') ?? ''
  const cacheKey = getSearchEngineIconCacheKey(iconUrl, requestUrl.origin)
  if (!cacheKey) return errorIconResponse('invalid search engine icon', 400)

  try {
    // Only public sites may expose configured external icons through this read-only proxy.
    const settings = await getSettingValues(c.env.DB, ['public_mode', 'search_engine'])
    if (settings.get('public_mode') !== true || !isConfiguredSearchEngineIcon(settings.get('search_engine'), iconUrl)) {
      return errorIconResponse('search engine icon unavailable', 404)
    }

    const cached = await getCachedResponse(cacheKey)
    if (cached) return cached

    const outcome = await fetchIcon(iconUrl, undefined, MAX_ICON_RESPONSE_BYTES)
    if (!outcome.ok) return errorIconResponse('search engine icon unavailable', outcome.failure === 'missing' ? 404 : 503)

    const response = iconBytesToResponse(outcome.icon, 'public, max-age=3600, s-maxage=21600, stale-while-revalidate=3600')
    if (!isCacheableSearchEngineIconResponse(response)) {
      response.headers.set('Cache-Control', 'no-store')
      response.headers.set('X-Content-Type-Options', 'nosniff')
      return response
    }
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('X-Search-Engine-Icon-Cache', 'public')
    response.headers.set('Cache-Control', 'public, max-age=3600, s-maxage=21600, must-revalidate')
    return cacheResponse(c, cacheKey, response)
  } catch {
    return errorIconResponse('search engine icon unavailable', 503)
  }
})

// 后台预览私密对象图标用的短期授权。签名密钥复用 settings.jwt_secret，因此改密码
// （rotateJwtSecret）会顺带作废全部已签发授权。该端点在 worker/index.ts 上挂
// 受保护子应用的 authRequired，只有登录态能取到。
iconProtectedRoutes.get('/icon-access', async (c) => {
  const grant = await createIconAccessGrant(await getJwtSecret(c.env.DB))
  const data: IconAccessResp = { key: grant.grant, expires_at: grant.expires_at }
  const response = c.json(ok(data))
  response.headers.set('Cache-Control', 'private, no-store')
  return response
})

iconProtectedRoutes.get('/iconify-search', async (c) => {
  const query = normalizeIconifySearchQuery(c.req.query('query') ?? '')
  if (!query) {
    return c.json(fail(ErrCode.BAD_REQUEST, 'invalid iconify query'), 400)
  }

  const data = await searchIconifyIcons(query, c.req.url, (request, response) => {
    cacheResponse(c, request, response)
  })
  if (!data) {
    return c.json(fail(ErrCode.SERVER_ERROR, 'failed to search iconify icons'), 502)
  }

  const response = c.json(ok(data))
  response.headers.set('Cache-Control', 'private, max-age=300')
  return response
})

iconRoutes.get('/iconify/:prefix/:name', async (c) => {
  const iconUrl = iconifyUrlFromParams(c.req.param('prefix'), c.req.param('name'))
  if (!iconUrl) {
    return errorIconResponse('invalid iconify icon', 400)
  }

  try {
    const cacheKey = iconCacheKey(c.req.raw)
    const cached = await getCachedResponse(cacheKey)
    if (cached) {
      return cached
    }

    const outcome = await fetchIcon(iconUrl)
    if (!outcome.ok) {
      return iconFetchFallbackResponse(
        c,
        cacheKey,
        outcome.failure,
        c.req.param('name').replace(/\.svg$/i, ''),
        iconUrl,
      )
    }

    return cacheResponse(c, cacheKey, iconBytesToResponse(outcome.icon, ICON_SUCCESS_CACHE))
  } catch {
    return fallbackIconResponse(c.req.param('name').replace(/\.svg$/i, ''), iconUrl)
  }
})

// 私密对象的图标预览：带合法 `key` 时跳过匿名可见性判定，返回真实图标。
//
// 判定必须发生在 edge cache 命中查询**之前**：命中查询用的键不含身份，先查就会把之前
// 写给匿名访客的兜底图标返回给管理员；而私密响应也绝不能写回那个共享键。因此授权路径
// 全程 cacheKey 为 null（不读不写 edge cache）并带 `private, no-store`；对象代理客户端
// 统一 no-store，Service Worker 不接管这些同源 API。
type IconAccessMode = {
  authorized: boolean
  cacheKey: Request | null
  // 真实图标与兜底图标的缓存策略必须分开：兜底刻意只存 5 分钟，这样后来补上的图标能很快
  // 生效；把它按 7 天的成功策略缓存等于把「暂时没有图标」钉死一周。
  successCache: string
  fallbackCache: string
}

const ANONYMOUS_ACCESS = (request: Request): IconAccessMode => ({
  authorized: false,
  cacheKey: iconCacheKey(request),
  successCache: ICON_SUCCESS_CACHE,
  fallbackCache: ICON_FALLBACK_CACHE,
})

async function resolveIconAccess(
  c: { env: HonoEnv['Bindings']; req: { raw: Request; query(name: string): string | undefined } },
): Promise<IconAccessMode> {
  const key = c.req.query('key')
  // 非法或过期的 key 一律退回匿名路径。缓存键归一化会丢掉 `key`，所以伪造的 key 既不会
  // 让缓存条目碎片化，也拿不到与匿名不同的响应。
  if (!key) return ANONYMOUS_ACCESS(c.req.raw)
  let granted = await verifyIconAccessGrant(await getJwtSecret(c.env.DB), key)
  if (!granted) {
    // 与会话校验相同：另一 isolate 轮换密钥后本地缓存可能过期，按需重读一次。
    const refreshed = await refreshJwtSecretAfterVerifyFailure(c.env.DB)
    if (refreshed) granted = await verifyIconAccessGrant(refreshed, key)
  }
  if (!granted) return ANONYMOUS_ACCESS(c.req.raw)

  return {
    authorized: true,
    cacheKey: null,
    successCache: ICON_PRIVATE_CACHE,
    fallbackCache: ICON_PRIVATE_CACHE,
  }
}

// Only object icons need revocable client caching. Handlers clone the public response into
// caches.default before this boundary; never return its policy (including a Zone TTL override)
// to the browser. Hono's header() wraps finalized responses without copying their body.
const objectIconClientCache: MiddlewareHandler<HonoEnv> = async (c, next) => {
  await next()
  c.header('Cache-Control', c.res.headers.get('Cache-Control')?.includes('private')
    ? ICON_PRIVATE_CACHE
    : ICON_FAILURE_CACHE)
}

function objectIconHandler(
  anonymouslyVisible: (db: D1Database, id: number) => Promise<boolean>,
  serve: (c: AppContext, id: number, access: IconAccessMode) => Promise<Response>,
  errorResponse: typeof fallbackIconResponse,
  errorCache: string,
): Handler<HonoEnv> {
  return async (c) => {
    const id = Number(c.req.param('id'))
    if (!Number.isInteger(id) || id <= 0) return errorIconResponse('invalid id', 400)
    // Keep authorization visible to catch; even a failed private read remains no-store.
    let authorized = false
    try {
      const access = await resolveIconAccess(c)
      authorized = access.authorized
      // The authoritative ancestor/privacy check precedes every shared-cache lookup.
      // Invisible and unknown objects return the same uncached response.
      if (!authorized) {
        // 公开模式关闭时站点仅登录可见：匿名请求与对象不可见走同一响应，不泄露图标或标题前缀。
        const settings = await getSettingValues(c.env.DB, ['public_mode'])
        if (settings.get('public_mode') !== true || !await anonymouslyVisible(c.env.DB, id)) {
          return fallbackIconResponse('', '', ICON_FAILURE_CACHE)
        }
      }
      const cached = access.cacheKey ? await getCachedResponse(access.cacheKey) : undefined
      return cached ?? await serve(c, id, access)
    } catch {
      return errorResponse('', '', authorized ? ICON_PRIVATE_CACHE : errorCache)
    }
  }
}

iconRoutes.get('/icon/:id', objectIconClientCache, objectIconHandler(
  isBookmarkIconAnonymouslyVisibleById,
  async (c, id, { cacheKey, successCache, fallbackCache }) => {
    let bookmark = await getBookmarkIconData(c.env.DB, id)
    if (!bookmark) {
      return fallbackIconResponse('', '', fallbackCache)
    }

    if (bookmark.icon_blob) {
      const response = dataUriToResponse(bookmark.icon_blob, successCache)
      if (!response) {
        await setIconBlob(c.env.DB, id, null, bookmark)
        bookmark = await getBookmarkIconData(c.env.DB, id)
        if (!bookmark) return fallbackIconResponse('', '', fallbackCache)
      } else {
        return cacheResponse(c, cacheKey, response)
      }
    }

    if (!bookmark.icon) {
      return cachedFallbackIconResponse(c, cacheKey, bookmark.title, bookmark.url, fallbackCache)
    }

    if (bookmark.icon.startsWith('data:image/')) {
      await setIconBlob(c.env.DB, id, bookmark.icon, bookmark)
      const response = dataUriToResponse(bookmark.icon, successCache)
      if (!response) return cachedFallbackIconResponse(c, cacheKey, bookmark.title, bookmark.url, fallbackCache)
      return cacheResponse(c, cacheKey, response)
    }

    if (!/^https?:\/\//i.test(bookmark.icon)) {
      return cachedFallbackIconResponse(c, cacheKey, bookmark.title, bookmark.url, fallbackCache)
    }

    const outcome = await fetchIcon(bookmark.icon)
    if (!outcome.ok) {
      return iconFetchFallbackResponse(c, cacheKey, outcome.failure, bookmark.title, bookmark.url, fallbackCache)
    }

    if (!isIconifyIconUrl(bookmark.icon)) {
      await setIconBlob(c.env.DB, id, iconBytesToDataUri(outcome.icon), bookmark)
    }
    return cacheResponse(c, cacheKey, iconBytesToResponse(outcome.icon, successCache))
  },
  fallbackIconResponse,
  ICON_FALLBACK_CACHE,
))

iconRoutes.get('/category-icon/:id', objectIconClientCache, objectIconHandler(
  isCategoryIconAnonymouslyVisible,
  async (c, id, { authorized, cacheKey, successCache, fallbackCache }) => {
    const category = await getCategory(c.env.DB, id)
    if (!category) {
      // 授权路径也不能泄露「id 不存在」与「id 存在但无图标」的区别之外的信息，
      // 因此这里与匿名路径同样传空标题。
      return fallbackIconResponse('', '', fallbackCache)
    }
    if (!category.icon && category.icon_blob) {
      const stored = decodeVersionedIcon(category.icon_blob)
      if (stored) {
        return cacheResponse(c, cacheKey, iconBytesToResponse(stored, successCache))
      }
    }
    const categoryIconUrl = category.icon ? normalizeCategoryIconUrl(category.icon) : null
    if (!categoryIconUrl) {
      return cachedFallbackIconResponse(c, cacheKey, category.title, '', fallbackCache)
    }

    if (categoryIconUrl.startsWith('data:image/')) {
      const response = dataUriToResponse(categoryIconUrl, successCache)
      if (!response) return cachedFallbackIconResponse(c, cacheKey, category.title, '', fallbackCache)
      return cacheResponse(c, cacheKey, response)
    }

    if (!/^https?:\/\//i.test(categoryIconUrl)) {
      return cachedFallbackIconResponse(c, cacheKey, category.title, '', fallbackCache)
    }

    const outcome = await fetchIcon(categoryIconUrl)
    if (!outcome.ok) {
      if (outcome.failure === 'transient') {
        return transientIconErrorResponse(
          category.title,
          categoryIconUrl,
          authorized ? fallbackCache : ICON_FAILURE_CACHE,
        )
      }
      return iconFetchFallbackResponse(
        c,
        cacheKey,
        outcome.failure,
        category.title,
        categoryIconUrl,
        fallbackCache,
      )
    }

    return cacheResponse(c, cacheKey, iconBytesToResponse(outcome.icon, successCache))
  },
  transientIconErrorResponse,
  ICON_FAILURE_CACHE,
))
