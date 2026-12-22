import { Hono } from 'hono'
import type { FaviconResp, SiteMetaResp } from '../../shared/types'
import {
  extractIconCandidates,
  fetchPageHtml,
  fetchWithTimeout,
  hostnameFallbackTitle,
  parseTargetUrl,
  pickBookmarkTitle,
} from '../lib/pageMetadata'
import { extractManifestIcons, extractManifestUrl, fetchManifestJson } from '../lib/webManifest'
import { cacheResponse, getCachedResponse } from '../lib/iconResponses'
import { ok } from '../lib/response'
import { badRequest } from '../lib/routeHelpers'
import type { HonoEnv } from '../types'

const ICON_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.1'
const OVERALL_DEADLINE_MS = 6000
// 站点名称只需要一次页面抓取，不用像图标那样逐个探测候选，deadline 相应更短。
const SITE_META_DEADLINE_MS = 4000
const SITE_META_CACHE_SECONDS = 6 * 60 * 60

async function canFetchIcon(url: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const { response: headResponse } = await fetchWithTimeout(url, {
      method: 'HEAD',
      headers: {
        Accept: ICON_ACCEPT,
      },
      signal,
    })

    if (headResponse.ok) return true
  } catch {
    // Some hosts reject or mishandle HEAD; always fall through to a tiny GET probe.
  }

  try {
    const { response: getResponse } = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        Accept: ICON_ACCEPT,
        Range: 'bytes=0-0',
      },
      signal,
    })

    return getResponse.ok
  } catch {
    return false
  }
}

function buildFaviconImFallback(hostname: string): string {
  return `https://favicon.im/${encodeURIComponent(hostname)}?larger=true`
}

// 常见的两段式公共后缀：展开父域名时不能停在 co.uk 这类公共后缀上。
const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
  'com.au', 'net.au', 'org.au', 'com.hk', 'com.tw', 'com.sg',
  'co.jp', 'ne.jp', 'or.jp', 'co.kr', 'co.in', 'co.nz', 'co.za', 'com.br', 'com.mx',
])

// REQ-21: 对 api.foo.com 这类 API 子域名，页面可能是空的；
// 依次向上展开到二级域名，每一层都走完整的 link→manifest→favicon.ico 解析链。
export function faviconOrigins(url: URL): string[] {
  const origins: string[] = [url.origin]
  const hostname = url.hostname

  // 纯 IP 地址不展开
  if (/^\[/.test(hostname) || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return origins

  const labels = hostname.split('.')
  // 保留注册域名：普通 TLD 停在三段（二级域名），两段式公共后缀停在四段（如 example.co.uk）
  const suffix = labels.slice(-2).join('.').toLowerCase()
  const minLabels = MULTI_LABEL_PUBLIC_SUFFIXES.has(suffix) ? 3 : 2
  for (let i = 1; i <= labels.length - minLabels; i++) {
    const parent = labels.slice(i).join('.')
    const parentOrigin = `https://${parent}`
    if (parentOrigin !== url.origin) origins.push(parentOrigin)
  }
  return origins
}

export const faviconRoutes = new Hono<HonoEnv>()

faviconRoutes.get('/fetch-favicon', async (c) => {
  const targetUrl = parseTargetUrl(new URL(c.req.url).searchParams.get('url'))
  if (!targetUrl) {
    return badRequest(c, 'invalid url')
  }

  // 解析逻辑：对每个候选 origin（原始地址 + 父域名），
  // 依次尝试 站内 <link> → manifest.icons → /favicon.ico → 下一个 origin。
  // 所有 origin 都没找到时兜底 favicon.im。
  async function resolveIcon(signal: AbortSignal): Promise<string> {
    const origins = faviconOrigins(targetUrl!)
    let fallbackHostname = targetUrl!.hostname
    const fallback = () => buildFaviconImFallback(fallbackHostname)

    for (const origin of origins) {
      if (signal.aborted) return fallback()
      const originUrl = origin === targetUrl!.origin ? targetUrl!.toString() : origin + '/'

      const page = await fetchPageHtml(originUrl, OVERALL_DEADLINE_MS, signal)
      if (page) {
        const finalUrl = new URL(page.finalUrl)
        // 只在首个 origin（用户输入地址）时用重定向落点域名作兜底
        if (origin === targetUrl!.origin) {
          fallbackHostname = finalUrl.hostname
        }

        if (page.html) {
          const candidates = extractIconCandidates(page.html, page.finalUrl).slice(0, 6)
          for (const candidate of candidates) {
            if (signal.aborted) return fallback()
            if (await canFetchIcon(candidate, signal)) {
              return candidate
            }
          }

          // 页面没有可用 <link rel=icon> 时，再解析站点 manifest 里声明的图标。
          const manifestUrl = extractManifestUrl(page.html, page.finalUrl)
          if (manifestUrl) {
            const manifest = await fetchManifestJson(manifestUrl, OVERALL_DEADLINE_MS, signal)
            const icons = manifest ? extractManifestIcons(manifest, manifestUrl) : []
            for (const icon of icons) {
              if (signal.aborted) return fallback()
              if (await canFetchIcon(icon.url, signal)) {
                return icon.url
              }
            }
          }
        }
      }

      if (signal.aborted) return fallback()
      const originFavicon = `${origin}/favicon.ico`
      if (await canFetchIcon(originFavicon, signal)) {
        return originFavicon
      }
    }

    return fallback()
  }

  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), OVERALL_DEADLINE_MS)
  try {
    const icon = await resolveIcon(controller.signal)
    return c.json(ok<FaviconResp>({ icon }))
  } catch {
    // 任何异常也回退到 favicon.im 兜底，保证总能给出一个可用图标
    return c.json(ok<FaviconResp>({ icon: buildFaviconImFallback(targetUrl.hostname) }))
  } finally {
    clearTimeout(deadline)
  }
})

// 新增书签时解析站点名称。这是便利功能，任何失败都回退到域名，不向前端报错。
faviconRoutes.get('/fetch-site-meta', async (c) => {
  const targetUrl = parseTargetUrl(new URL(c.req.url).searchParams.get('url'))
  if (!targetUrl) {
    return badRequest(c, 'invalid url')
  }

  const requestedUrl = targetUrl.toString()
  // 用合成的 key 命中 edge cache：不带 Authorization，且按目标地址区分。
  const cacheKey = new Request(
    `https://cf-navs.internal/site-meta?url=${encodeURIComponent(requestedUrl)}`,
    { method: 'GET' },
  )

  const cached = await getCachedResponse(cacheKey)
  if (cached) {
    return new Response(cached.body, {
      status: cached.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  const fallback: SiteMetaResp = {
    title: hostnameFallbackTitle(requestedUrl),
    final_url: requestedUrl,
  }

  async function resolveSiteMeta(signal: AbortSignal): Promise<SiteMetaResp> {
    const page = await fetchPageHtml(requestedUrl, SITE_META_DEADLINE_MS, signal)
    if (!page) {
      return fallback
    }

    return {
      title: pickBookmarkTitle({ html: page.html, finalUrl: page.finalUrl, requestedUrl }),
      final_url: page.finalUrl || requestedUrl,
    }
  }

  let meta = fallback
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), SITE_META_DEADLINE_MS)
  try {
    meta = await resolveSiteMeta(controller.signal)
  } catch {
    meta = fallback
  } finally {
    clearTimeout(deadline)
  }

  // 只缓存真正解析出内容的结果：域名兜底通常意味着这次抓取失败或被拦，
  // 缓存它会让用户重试时一直拿到同一个坏结果。
  if (meta.title && meta.title !== fallback.title) {
    cacheResponse(
      c,
      cacheKey,
      new Response(JSON.stringify(ok<SiteMetaResp>(meta)), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${SITE_META_CACHE_SECONDS}`,
        },
      }),
    )
  }

  return c.json(ok<SiteMetaResp>(meta))
})

export default faviconRoutes
