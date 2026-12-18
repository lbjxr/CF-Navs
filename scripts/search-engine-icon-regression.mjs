// Real built homepage; all requests are intercepted synthetic fixtures, with no server.
// Usage: node scripts/search-engine-icon-regression.mjs [dist-directory] [evidence-root]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { CdpSession, sleep } from './lib/cdpSession.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.resolve(process.argv[2] || path.join(root, 'dist'))
const outputRoot = path.resolve(process.argv[3] || process.env.SEARCH_ENGINE_ICON_OUTPUT_ROOT ||
  path.join(tmpdir(), 'cf-navs-search-engine-icon-regression'))
assert(!outputRoot.startsWith(`${root}${path.sep}`) && outputRoot !== root, 'Evidence must stay outside the repository')
await mkdir(outputRoot, { recursive: true })
const label = (process.env.SEARCH_ENGINE_ICON_LABEL || path.basename(dist)).replace(/[^a-z0-9_-]/gi, '-')
const output = await mkdtemp(path.join(outputRoot, `fixture-${label}-`))
const reportPath = path.join(output, 'report.json')
const report = { dist, label, delayMs: 1200, proxyMode: true,
  scenarios: [], interceptedIcons: [], fixtureRequests: [], browserLogErrors: [] }
const assets = new Map()
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' }
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="6" fill="#0891b2"/><path d="M9 9h14v14H9z" fill="#f0fdfa"/></svg>')
const ok = data => Buffer.from(JSON.stringify({ code: 0, msg: 'ok', data }))
let cdp
let settings
let fixtureServer
let fixturePort
const requests = new Map()
const scenariosByOrigin = new Map()

async function startFixtureServer() {
  fixtureServer = createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host}`)
    const origin = requestUrl.origin
    const scenario = scenariosByOrigin.get(origin) ?? [...scenariosByOrigin.values()].find(candidate => candidate.iconOrigin === origin) ?? null
    if (!scenario) {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end()
      return
    }
    let body
    let status = 200
    let contentType = 'application/octet-stream'
    let headers = { 'Cache-Control': 'no-store' }
    if (requestUrl.origin === scenario.iconOrigin) {
      if (request.method === 'OPTIONS') {
        status = 204
        body = Buffer.alloc(0)
          headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': '*' }
      } else if (request.method !== 'GET' || !/^\/(?:slow-\d+|fast|flaky)\.svg$/.test(requestUrl.pathname)) {
        status = 404
        body = Buffer.from('Unknown synthetic image')
        contentType = 'text/plain; charset=utf-8'
      } else {
        const record = { scenario: scenario.name, path: requestUrl.pathname, requestUrl: requestUrl.href,
          iconUrl: requestUrl.href, iconPath: requestUrl.pathname, resourceType: 'ServiceWorker',
          requestId: `fixture-server-${report.interceptedIcons.length + 1}`, started: Date.now(), status: 200 }
        report.interceptedIcons.push(record)
        if (requestUrl.pathname.startsWith('/slow-')) await sleep(report.delayMs)
        if (requestUrl.pathname === '/flaky.svg' && scenario.flakyFailures > 0) {
          scenario.flakyFailures -= 1
          status = 503
          body = Buffer.from('Synthetic temporary image failure')
          contentType = 'text/plain; charset=utf-8'
          headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }
        } else {
          body = svg
          contentType = 'image/svg+xml'
          headers = { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff' }
        }
        record.status = status
        record.completed = Date.now()
      }
    } else if (request.method !== 'GET') {
      status = 405
      body = Buffer.from('Method Not Allowed')
      contentType = 'text/plain; charset=utf-8'
    } else if (requestUrl.pathname === '/api/config') {
      body = ok({ site_title: scenario.fixture.settings.site_title, public_mode: true })
      contentType = 'application/json'
    } else if (requestUrl.pathname === '/api/install/status') {
      body = ok({ state: 'installed', schema_version: 4 })
      contentType = 'application/json'
    } else if (requestUrl.pathname === '/api/data/version') {
      body = ok({ version: scenario.fixture.version, dataset_epoch: scenario.fixture.dataset_epoch, icon_epoch: 0,
        site_title: scenario.fixture.settings.site_title, public_mode: true })
      contentType = 'application/json'
    } else if (requestUrl.pathname === '/api/public/data') {
      body = ok(scenario.fixture)
      contentType = 'application/json'
    } else if (requestUrl.pathname === '/api/search-engine-icon') {
      const iconValue = requestUrl.searchParams.get('url')
      let iconUrl
      try { iconUrl = new URL(iconValue ?? '') } catch { iconUrl = null }
      if (!iconUrl || !scenario.fixture.settings.search_engine.engines.some(engine => engine.icon === iconUrl.href)) {
        status = 404
        body = Buffer.from('Icon is not configured')
        contentType = 'text/plain; charset=utf-8'
      } else {
        const record = { scenario: scenario.name, path: requestUrl.pathname, requestUrl: requestUrl.href,
          iconUrl: iconUrl.href, iconPath: iconUrl.pathname, resourceType: 'ServiceWorker',
          requestId: `fixture-server-${report.interceptedIcons.length + 1}`, started: Date.now(), status: 200 }
        report.interceptedIcons.push(record)
        if (Date.now() < (scenario.proxyDelayUntil ?? 0) || iconUrl.pathname.startsWith('/slow-')) await sleep(report.delayMs)
        if (iconUrl.pathname === '/flaky.svg' && scenario.flakyFailures > 0) {
          scenario.flakyFailures -= 1
          status = 503
          body = Buffer.from('Synthetic temporary image failure')
          contentType = 'text/plain; charset=utf-8'
          headers = { 'Cache-Control': 'no-store' }
        } else {
          body = svg
          contentType = 'image/svg+xml'
          headers = { 'Cache-Control': 'public, max-age=3600', 'X-Search-Engine-Icon-Cache': 'public',
            'X-Content-Type-Options': 'nosniff' }
        }
        record.status = status
        record.completed = Date.now()
      }
    } else {
      const assetPath = requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname
      body = assets.get(assetPath)
      if (!body && assetPath.startsWith('/assets/')) {
        const extension = path.extname(assetPath)
        body = Buffer.from(extension === '.css' ? '/* synthetic stylesheet */' : 'export default {};')
        contentType = extension === '.css' ? 'text/css' : 'text/javascript'
      }
      if (!body) {
        status = 404
        body = Buffer.from('Not Found')
        contentType = 'text/plain; charset=utf-8'
      } else {
        contentType = mime[path.extname(assetPath)] || 'application/octet-stream'
        if (assetPath === '/sw.js') {
          headers = { 'Cache-Control': 'no-cache, max-age=0, must-revalidate', 'Service-Worker-Allowed': '/' }
          report.serviceWorkerScriptRequest = { url: requestUrl.href, method: request.method }
        } else if (assetPath.startsWith('/assets/')) headers = { 'Cache-Control': 'public, max-age=31536000, immutable' }
      }
    }
    report.fixtureRequests.push({ method: request.method, url: requestUrl.href, status, contentType, bytes: body.length })
    response.writeHead(status, { 'Content-Type': contentType, 'Content-Length': body.length, ...headers })
    response.end(body)
  })
  await new Promise((resolve, reject) => {
    fixtureServer.once('error', reject)
    fixtureServer.listen(0, '127.0.0.1', resolve)
  })
  return fixtureServer.address().port
}

async function fulfillInterceptedIcon(params) {
  const requestId = params.requestId
  let iconUrl
  try {
    iconUrl = new URL(params.request.url)
  } catch {
    await cdp.send('Fetch.continueRequest', { requestId })
    return
  }
  const scenario = [...scenariosByOrigin.values()].find(candidate => candidate.iconOrigin === iconUrl.origin)
  if (!scenario) {
    await cdp.send('Fetch.continueRequest', { requestId })
    return
  }
  const record = { scenario: scenario.name, path: iconUrl.pathname, requestUrl: params.request.url,
    iconUrl: params.request.url, iconPath: iconUrl.pathname, resourceType: params.resourceType,
    requestId, started: Date.now(), status: 200 }
  report.interceptedIcons.push(record)
  if (iconUrl.pathname.startsWith('/slow-')) await sleep(report.delayMs)
  let status = 200
  let body = svg
  let contentType = 'image/svg+xml'
  let headers = [
    { name: 'Content-Type', value: contentType },
    { name: 'Content-Length', value: String(body.length) },
    { name: 'Cache-Control', value: 'public, max-age=3600' },
    { name: 'Access-Control-Allow-Origin', value: '*' },
    { name: 'X-Content-Type-Options', value: 'nosniff' },
  ]
  if (iconUrl.pathname === '/flaky.svg' && scenario.flakyFailures > 0) {
    scenario.flakyFailures -= 1
    status = 503
    body = Buffer.from('Synthetic temporary image failure')
    contentType = 'text/plain; charset=utf-8'
    headers = [
      { name: 'Content-Type', value: contentType },
      { name: 'Content-Length', value: String(body.length) },
      { name: 'Cache-Control', value: 'no-store' },
      { name: 'Access-Control-Allow-Origin', value: '*' },
    ]
  }
  record.status = status
  record.completed = Date.now()
  try {
    await cdp.send('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: headers, body: body.toString('base64') })
  } catch {
    // The image may have been replaced or canceled after a cache-path switch.
  }
}

async function collectAssets(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const key = `${prefix}/${entry.name}`
    if (entry.isDirectory()) await collectAssets(path.join(directory, entry.name), key)
    else assets.set(key, await readFile(path.join(directory, entry.name)))
  }
}

function makeFixture(origin, iconOrigin, revision = 1) {
  return { version: `engine-icons-${revision}`, dataset_epoch: 'e'.repeat(32), icon_epoch: 0,
    settings: { ...structuredClone(settings), site_title: 'Synthetic search engine fixture', site_title_show: false,
      public_mode: true, theme: 'light', background_preset_id: 'custom', most_visited_count: 0,
      navigation: { position: 'top', always_expanded: true, top_layout: 'scroll' },
      search_engine: { current: 'Fast', engines: [
    { name: 'Slow', icon: `${iconOrigin}/slow-${revision}.svg`, url_template: `${origin}/search/slow?q={q}` },
        { name: 'Fast', icon: '', url_template: `${origin}/search/fast?q={q}` },
        { name: 'Flaky', icon: `${iconOrigin}/flaky.svg`, url_template: `${origin}/search/flaky?q={q}` },
      ] } },
    categories: [{ id: 1, parent_id: null, title: 'Synthetic collection', icon: 'C', sort: 0 }],
    bookmarks: [{ id: 1, category_id: 1, title: 'Synthetic bookmark', url: `${origin}/destination/1`,
      icon: 'B', icon_source: null, icon_display: 'text', icon_blob: null, icon_background_color: null,
      description: 'Synthetic fixture only', description_mode: null, open_method: 1, sort: 0,
      click_count: 0, is_private: false }] }
}

async function waitFor(fn, ...args) {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    const value = await cdp.call(fn, ...args)
    if (value) return value
    await sleep(25)
  }
  throw new Error(`Timed out: ${fn.name}`)
}

function readPicker() {
  const visible = node => {
    if (!node) return false
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0 && box.width > 0 && box.height > 0
  }
  const imageState = frame => {
    const image = frame?.querySelector('img')
    const text = frame?.textContent?.trim() ?? ''
    const imageReady = Boolean(image && image.complete && image.naturalWidth > 0 && visible(image))
    return { text, imageReady, visibleContent: imageReady || Boolean(text && visible(frame)),
      imageSource: image?.getAttribute('src') ?? null, loading: image?.getAttribute('loading') ?? null,
      naturalWidth: image?.naturalWidth ?? null }
  }
  const trigger = document.querySelector('.engine-icon-button')
  const menu = document.querySelector('.engine-menu')
  const menuBox = menu?.getBoundingClientRect()
  return { selected: document.querySelector('.engine-current-name')?.textContent?.trim() ?? null,
    expanded: trigger?.getAttribute('aria-expanded') === 'true', triggerFocused: document.activeElement === trigger,
    menuVisible: visible(menu), current: imageState(document.querySelector('.engine-current-icon')),
    options: [...document.querySelectorAll('.engine-menu-item')].map(option => ({
      name: option.querySelector('.engine-menu-name')?.textContent?.trim(), focused: document.activeElement === option,
      selected: option.getAttribute('aria-selected') === 'true', ...imageState(option.querySelector('.engine-menu-icon')),
    })),
    noOverflow: document.documentElement.scrollWidth <= innerWidth,
    menuWithinViewport: !menuBox || menuBox.left >= 0 && menuBox.right <= innerWidth,
  }
}

async function key(key, code = key) {
  const keyCodes = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, Home: 36, End: 35, Tab: 9 }
  const params = { key, code, windowsVirtualKeyCode: keyCodes[key] || 0 }
  if (key === 'Enter') Object.assign(params, { text: '\r', unmodifiedText: '\r' })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...params })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params })
}

async function activate(selector, mobile) {
  await cdp.call(selector => document.querySelector(selector)?.scrollIntoView({ block: 'nearest', behavior: 'instant' }), selector)
  const point = await cdp.call(selector => {
    const element = document.querySelector(selector)
    if (!element) throw new Error('Missing control: ' + selector)
    const box = element.getBoundingClientRect()
    const point = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    if (!element.contains(document.elementFromPoint(point.x, point.y))) throw new Error('Obscured control: ' + selector)
    return point
  }, selector)
  if (mobile) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else await cdp.mouse(point.x, point.y)
}

function iconRequestCount(scenario, pathPrefix = '') {
  return report.interceptedIcons.filter(request => request.scenario === scenario.name && request.iconPath.startsWith(pathPrefix)).length
}

function proxyRequestCount(scenario, since = -Infinity, iconPath = '') {
  return report.interceptedIcons.filter(request => request.scenario === scenario.name &&
    request.path === '/api/search-engine-icon' && request.started >= since && (!iconPath || request.iconPath === iconPath)).length
}

async function searchEngineCacheState() {
  return cdp.call(async () => {
    const cacheName = 'cf-navs-search-engine-icons-v1'
    const cache = await caches.open(cacheName)
    const entries = await cache.keys()
    let bytes = 0
    for (const request of entries) {
      const response = await cache.match(request)
      if (response) bytes += (await response.clone().arrayBuffer()).byteLength
    }
    const expected = [...document.querySelectorAll('.engine-menu-icon img, .engine-current-icon img')]
      .filter(image => image.complete && image.naturalWidth > 0)
      .map(image => image.getAttribute('src'))
      .filter(src => src?.startsWith(`${location.origin}/api/search-engine-icon?url=`))
    return { entries: entries.length, bytes, urls: entries.map(request => request.url), expected,
      expectedHits: expected.map(value => entries.some(request => request.url === value)),
      failedCached: entries.some(request => decodeURIComponent(request.url).includes('/flaky.svg')) }
  })
}

async function check(scenario, name, action, contract = false) {
  try {
    const metrics = await action()
    scenario.checks.push({ name, passed: true, contract, ...(metrics || {}) })
  } catch (error) {
    scenario.checks.push({ name, passed: false, contract, error: error.message,
      state: await cdp.call(readPicker).catch(() => null) })
  }
}

async function screenshot(scenario, name) {
  await writeFile(path.join(output, `${scenario.name}-${name}.png`), Buffer.from(await cdp.screenshotBase64(), 'base64'))
}

async function reloadReady() {
  await cdp.send('Page.reload', { ignoreCache: false })
  await waitFor(function homepageReady() {
    return document.querySelector('.engine-icon-button') && document.querySelectorAll('.bookmark-card').length === 1
      && document.readyState !== 'loading'
  })
  await sleep(120)
}

async function waitForServiceWorkerControl() {
  await waitFor(function serviceWorkerControlsPage() {
    return Boolean(navigator.serviceWorker?.controller)
  })
}

async function runScenario(config) {
  const scenarioNumber = report.scenarios.length + 1
  const scenario = { ...config, name: `${config.mobile ? 'mobile' : 'desktop'}-cache`,
    origin: `http://search-engine-${scenarioNumber}.localhost:${fixturePort}`,
    iconOrigin: `https://icon-${scenarioNumber}.localhost:${fixturePort}`, flakyFailures: 2, checks: [] }
  scenario.fixture = makeFixture(scenario.origin, scenario.iconOrigin, 1)
  scenariosByOrigin.set(scenario.origin, scenario)
  report.scenarios.push(scenario)
  try {
    await cdp.clearViewport()
    await cdp.setViewport({ width: config.width, height: config.mobile ? 844 : 1000, mobile: config.mobile, scale: config.mobile ? 2 : 1 })
    await cdp.navigate(`${scenario.origin}/`, { waitIdleMs: 100 })
    await waitFor(function homepageReady() {
      return document.querySelector('.engine-icon-button') && document.querySelectorAll('.bookmark-card').length === 1
    })
    scenario.beforeOpen = { state: await cdp.call(readPicker), iconRequests: iconRequestCount(scenario) }
    assert.equal(iconRequestCount(scenario, '/slow-'), 0,
      'A non-current menu icon loaded before the user opened the picker')
    const clicked = Date.now()
    await activate('.engine-icon-button', config.mobile)
    await waitFor(function menuVisible() { return Boolean(document.querySelector('.engine-menu')) })
    scenario.menuVisibleMs = Date.now() - clicked
    scenario.immediate = await cdp.call(readPicker)
    await screenshot(scenario, 'pending')
    await check(scenario, 'record first-open menu and image state', async () => ({
      menuVisibleMs: scenario.menuVisibleMs, state: scenario.immediate,
      outstanding: scenario.immediate.options.filter(option => !option.imageReady).map(option => option.name),
    }))
    await check(scenario, 'first opening immediately shows every icon fallback', async () => {
      assert(scenario.menuVisibleMs < 300, 'The picker itself did not open promptly')
      assert(scenario.immediate.options.every(option => option.visibleContent), 'An option icon is blank while its image loads')
      return { menuVisibleMs: scenario.menuVisibleMs, visibleOptions: scenario.immediate.options.map(option => option.visibleContent) }
    })
    await waitForServiceWorkerControl()
    await waitFor(function searchEngineIconCacheReady() {
      return document.querySelector('.hero-search')?.getAttribute('data-search-engine-icon-cache-ready') === 'true'
    })
    await check(scenario, 'slow image eventually renders', async () => {
      await waitFor(function slowImageReady() {
        const frame = document.querySelector('.engine-menu-item .engine-menu-icon')
        const image = frame?.querySelector('img')
        return image?.complete && image.naturalWidth > 0
      })
      scenario.firstImageReadyMs = Date.now() - clicked
      return { firstImageReadyMs: scenario.firstImageReadyMs, state: await cdp.call(readPicker) }
    })
    await screenshot(scenario, 'loaded')
    const slowOptionUrl = (await cdp.call(readPicker)).options.find(option => option.name === 'Slow')?.imageSource
    assert(slowOptionUrl?.startsWith(`${scenario.origin}/api/search-engine-icon?url=`), 'The slow option did not switch to the proxy URL')
    scenario.beforeRefreshCache = await waitFor(function slowImageStoredInCache(url) {
      return caches.open('cf-navs-search-engine-icons-v1').then(async cache =>
        (await cache.keys()).some(request => request.url === url))
    }, slowOptionUrl)
    await check(scenario, 'picker fits the viewport and keyboard commits selection', async () => {
      const initial = await cdp.call(readPicker)
      assert(initial.noOverflow && initial.menuWithinViewport, 'Picker overflows the viewport')
      await key('Home')
      assert((await cdp.call(readPicker)).options[0]?.focused, 'Home did not focus the first option')
      await key('Enter')
      await sleep(50)
      const selected = await cdp.call(readPicker)
      assert.equal(selected.selected, 'Slow')
      assert(!selected.expanded && selected.triggerFocused, 'Selection did not return focus to the trigger')
      return { state: selected }
    })
    const reopened = Date.now()
    await activate('.engine-icon-button', config.mobile)
    await sleep(100)
    scenario.reopened = { state: await cdp.call(readPicker), elapsedMs: Date.now() - reopened,
      additionalRequests: proxyRequestCount(scenario, reopened) }
    await check(scenario, 'repeat opening immediately reuses the successful slow icon', async () => {
      await waitFor(function reopenedSlowImageSettled(source) {
        const image = document.querySelector('.engine-menu-item .engine-menu-icon img')
        return image?.getAttribute('src')?.includes(source) && image.complete
      }, '/api/search-engine-icon')
      scenario.reopened.state = await cdp.call(readPicker)
      scenario.reopened.settledMs = Date.now() - reopened
      assert.equal(scenario.reopened.additionalRequests, 0, 'Reopening re-requested a menu icon')
      return scenario.reopened
    })
    await check(scenario, 'Escape closes without changing selection and restores trigger focus', async () => {
      await key('ArrowDown')
      await key('Escape')
      await sleep(25)
      const state = await cdp.call(readPicker)
      assert.equal(state.selected, 'Slow')
      assert(!state.expanded && state.triggerFocused)
      return { state }
    })
    await check(scenario, 'failed icon stays on fallback until its URL changes', async () => {
      const failedBefore = iconRequestCount(scenario, '/flaky.svg')
      await activate('.engine-icon-button', config.mobile)
      await sleep(100)
      assert.equal(iconRequestCount(scenario, '/flaky.svg'), failedBefore, 'Reopening retried a known failed image')
      const state = await cdp.call(readPicker)
      assert.equal(state.options[2]?.visibleContent, true, 'Failed image has no fallback content')
      assert.equal(state.options[2]?.imageReady, false, 'Flaky image unexpectedly succeeded before its URL changes')
      const cache = await searchEngineCacheState()
      assert(!cache.failedCached, 'Failed image was stored in the Service Worker Cache Storage')
      return { state, flakyRequests: iconRequestCount(scenario, '/flaky.svg'), cache }
    })
    await key('Escape')
    await waitForServiceWorkerControl()
    const beforeRefreshRequestIndex = report.interceptedIcons.length
    await reloadReady()
    scenario.reloadRequests = report.interceptedIcons.slice(beforeRefreshRequestIndex)
    const refreshOpened = Date.now()
    const beforeRefreshClickRequestIndex = report.interceptedIcons.length
    await activate('.engine-icon-button', config.mobile)
    scenario.afterRefresh = { elapsedMs: Date.now() - refreshOpened }
    await check(scenario, 'record post-refresh image and request state', async () => {
      await waitFor(function refreshedSlowImageSettled(source) {
        const image = document.querySelector('.engine-menu-item .engine-menu-icon img')
        return image?.getAttribute('src')?.includes(source) && image.complete
      }, 'slow-1.svg')
      scenario.afterRefresh.state = await cdp.call(readPicker)
      scenario.afterRefresh.settledMs = Date.now() - refreshOpened
      scenario.afterRefresh.cache = await searchEngineCacheState()
      scenario.afterRefresh.cacheResponses = cdp.responses.filter(item => item.url === slowOptionUrl)
      scenario.afterRefresh.clickRequests = report.interceptedIcons.slice(beforeRefreshClickRequestIndex)
      assert(scenario.afterRefresh.cache.urls.includes(slowOptionUrl), 'Cache Storage lost the slow image after refresh')
      assert.equal(scenario.afterRefresh.clickRequests.filter(request => request.iconUrl === `${scenario.iconOrigin}/slow-1.svg`).length, 0,
        'The slow menu icon was fetched again after refresh')
      assert(scenario.afterRefresh.cacheResponses.some(item => item.fromServiceWorker), 'The refreshed slow icon was not served by the Service Worker')
      assert(scenario.afterRefresh.cache.expectedHits.length > 0 && scenario.afterRefresh.cache.expectedHits.every(Boolean), 'Cache Storage did not contain the visible configured icons after refresh')
      return scenario.afterRefresh
    })
    await screenshot(scenario, 'refresh')
    await key('Escape')
    scenario.proxyDelayUntil = 0
    scenario.fixture = makeFixture(scenario.origin, scenario.iconOrigin, 2)
    await reloadReady()
    await activate('.engine-icon-button', config.mobile)
    await check(scenario, 'changing the configured URL loads the new image', async () => {
      const expected = 'slow-2.svg'
      await waitFor(function updatedImageSettled(url) {
        const image = document.querySelector('.engine-menu-item .engine-menu-icon img')
        return image?.getAttribute('src')?.includes(url) && image.complete
      }, expected)
      const newUrlRequests = proxyRequestCount(scenario, 0, `/${expected}`)
      assert.equal(newUrlRequests, 1, 'Changing the configured URL should request its new same-origin proxy URL')
      return { state: await cdp.call(readPicker), newUrlRequests, source: expected }
    })
    await screenshot(scenario, 'updated-url')
  } catch (error) { scenario.error = error.stack }
  scenario.serviceWorker = await cdp.call(async () => ({ secure: isSecureContext, readyState: document.readyState,
    registerCalled: window.__cfNavsRegisterCalled ?? 0, loadEvent: window.__cfNavsLoadEvent ?? false,
    workerStates: window.__cfNavsWorkerStates ?? [],
    registrations: (await navigator.serviceWorker?.getRegistrations?.() ?? []).map(registration => ({
      scope: registration.scope, active: registration.active?.state ?? null,
      installing: registration.installing?.state ?? null, waiting: registration.waiting?.state ?? null,
    })), registrationError: window.__cfNavsRegistrationError ?? null,
  })).catch(error => ({ error: error.message }))
  scenario.passed = !scenario.error && scenario.checks.every(result => result.passed)
  console.log(`${scenario.passed ? 'PASS' : 'FAIL'} ${scenario.name}: ${scenario.checks.filter(result => result.passed).length}/${scenario.checks.length}`)
}

// Keep the shared helper's original outcome. An independent -File query avoids
// misreporting an unparseable PowerShell -Command result as zero processes.
async function independentlyVerifyCleanup() {
  const result = { remainingProcesses: null, profileRemoved: false, portClosed: false, errors: [] }
  if (process.platform !== 'win32' || !cdp?.startedByTest || !cdp.profileIsSafeToDelete) return result
  const profile = path.resolve(cdp.userDataDir)
  assert(path.dirname(profile).toLowerCase() === path.resolve(tmpdir()).toLowerCase(), 'Cleanup target must remain directly inside the OS temp directory')
  assert(path.basename(profile).startsWith('cf-navs-chrome-profile-engine-icons-'), 'Cleanup target must use this run dedicated profile name')
  const scriptPath = path.join(output, 'verify-owned-cleanup.ps1')
  const script = `$ErrorActionPreference = 'Stop'\n` +
    `$taskProfile = '${profile.replaceAll("'", "''")}'\n` +
    `$resolvedTarget = [IO.Path]::GetFullPath($taskProfile)\n` +
    `if (-not [IO.Path]::GetDirectoryName($resolvedTarget).Equals([IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFileName($resolvedTarget) -notlike 'cf-navs-chrome-profile-engine-icons-*') { throw 'Target outside this run dedicated temp profile namespace' }\n` +
    `$profileArgument = '(^|\\s)("--user-data-dir=' + [regex]::Escape($resolvedTarget) + '"|--user-data-dir="' + [regex]::Escape($resolvedTarget) + '"|--user-data-dir=' + [regex]::Escape($resolvedTarget) + ')(\\s|$)'\n` +
    `$matched = @(Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match $profileArgument })\n` +
    `$before = $matched.Count\n` +
    `$matched | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction Stop }\n` +
    `$remaining = @()\n` +
    `for ($attempt = 0; $attempt -lt 20; $attempt++) {\n` +
    `  $remaining = @(Get-CimInstance Win32_Process -Filter "Name = 'chrome.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match $profileArgument })\n` +
    `  if ($remaining.Count -eq 0) { break }\n` +
    `  Start-Sleep -Milliseconds 250\n` +
    `}\n` +
    `if ($remaining.Count -eq 0 -and (Test-Path -LiteralPath $resolvedTarget)) { Remove-Item -LiteralPath $resolvedTarget -Recurse -Force }\n` +
    `[pscustomobject]@{ before = $before; remainingProcesses = $remaining.Count; profileRemoved = -not (Test-Path -LiteralPath $resolvedTarget) } | ConvertTo-Json -Compress\n`
  await writeFile(scriptPath, script)
  const verification = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', scriptPath],
    { encoding: 'utf8', timeout: 20000, windowsHide: true })
  if (verification.error || verification.status !== 0) result.errors.push('Independent exact-profile cleanup failed; profile may remain')
  else {
    try { Object.assign(result, JSON.parse(verification.stdout.trim())) }
    catch { result.errors.push('Independent cleanup returned invalid JSON; process count remains unknown') }
  }
  result.portClosed = !await cdp.isDebugPortReady()
  if (result.remainingProcesses !== 0 || !result.profileRemoved || !result.portClosed) result.errors.push('Independent ownership cleanup did not confirm complete removal')
  return result
}

const configurations = [
  { width: 1440, mobile: false },
  { width: 390, mobile: true },
]

try {
  await collectAssets(dist)
  assert(assets.has('/index.html'), 'Run npm run build first')
  const bundled = await build({ entryPoints: [path.join(root, 'src/lib/settingsForm.ts')], bundle: true, platform: 'node', format: 'esm', write: false })
  ;({ emptySettingsForm: settings } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`))
  settings = { ...settings, search_engine: { current: 'Fast', engines: [] }, public_mode: true }
  fixturePort = await startFixtureServer()
  const reservation = createServer()
  await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve) })
  const debugPort = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const chromeExe = process.env.CHROME_EXE || (process.platform === 'win32'
    ? path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe')
    : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')
  await access(chromeExe)
  cdp = new CdpSession({ chromeExe, debugPort, userDataDir: path.join(tmpdir(), `cf-navs-chrome-profile-engine-icons-${process.pid}-${Date.now()}`),
    headless: true, noSandbox: process.env.CHROME_NO_SANDBOX === '1' })
  await cdp.start()
  const ownership = { browserStartedByTest: cdp.startedByTest, pid: cdp.chromeProcess?.pid, profile: cdp.userDataDir,
    browserDebugPort: debugPort, fixturePort }
  await writeFile(path.join(output, 'ownership.json'), JSON.stringify(ownership, null, 2))
  await cdp.attach()
  cdp.on('Fetch.requestPaused', params => { void fulfillInterceptedIcon(params) })
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://icon-*.localhost:*/*', requestStage: 'Request' }],
  })
  await writeFile(path.join(output, 'ownership.json'), JSON.stringify({ ...ownership, targetId: cdp.targetId, sessionId: cdp.sessionId }, null, 2))
  report.browser = await cdp.send('Browser.getVersion')
  cdp.on('Network.requestWillBeSent', event => requests.set(event.requestId, { url: event.request.url, type: event.type }))
  cdp.on('Log.entryAdded', event => {
    if (event.entry?.level === 'error') report.browserLogErrors.push({ text: event.entry.text, url: event.entry.url })
  })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('cf-navs:guide-seen','1');
    window.__cfNavsRegisterCalled = 0;
    window.__cfNavsLoadEvent = false;
    window.addEventListener('load', () => { window.__cfNavsLoadEvent = true }, { once: true });
    if ('serviceWorker' in navigator) {
      const watch = worker => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          (window.__cfNavsWorkerStates ||= []).push({ state: worker.state, scriptURL: worker.scriptURL });
        });
        worker.addEventListener('error', event => {
          window.__cfNavsRegistrationError = String(event?.message || event?.type || event);
        });
      };
      const originalRegister = ServiceWorkerContainer.prototype.register;
      ServiceWorkerContainer.prototype.register = function(...args) {
        window.__cfNavsRegisterCalled++;
        return originalRegister.apply(this, args).then(registration => {
          watch(registration.installing);
          watch(registration.waiting);
          watch(registration.active);
          return registration;
        }).catch(error => {
          window.__cfNavsRegistrationError = String(error?.stack ?? error);
          throw error;
        });
      };
    }
  ` })
  for (const config of configurations) await runScenario(config)
} catch (error) { report.error = error.stack }
finally {
  report.consoleErrors = cdp?.consoleErrors ?? []
  report.pageExceptions = cdp?.pageExceptions ?? []
  report.failedRequests = (cdp?.failedRequests ?? []).map(request => ({ ...request, ...requests.get(request.requestId) }))
  report.httpErrors = (cdp?.responses ?? []).filter(response => response.status >= 400)
  const expected = value => {
    const raw = value?.url || value?.text || ''
    try {
      return /\/flaky\.svg/.test(new URL(raw).searchParams.get('url') ?? raw)
    } catch {
      return /\/flaky\.svg/.test(raw)
    }
  }
  report.unexpectedHttpErrors = report.httpErrors.filter(item => !expected(item))
  report.unexpectedFailedRequests = report.failedRequests.filter(item => !expected(item) && !item.canceled)
  report.unexpectedBrowserLogErrors = report.browserLogErrors.filter(item => !expected(item))
  report.cleanup = cdp ? await cdp.cleanup() : null
  report.independentCleanup = await independentlyVerifyCleanup()
  report.cleanupRecovered = Boolean(report.cleanup?.errors.length && report.independentCleanup.remainingProcesses === 0 &&
    report.independentCleanup.profileRemoved && report.independentCleanup.portClosed && !report.independentCleanup.errors.length)
  if (fixtureServer) await new Promise(resolve => fixtureServer.close(resolve))
  const cleanupConfirmed = report.cleanup && (report.cleanup.remainingProcesses === 0 && report.cleanup.profileRemoved && !report.cleanup.errors.length || report.cleanupRecovered)
  report.passed = !report.error && report.scenarios.length === configurations.length && report.scenarios.every(scenario => scenario.passed) &&
    [report.consoleErrors, report.pageExceptions, report.unexpectedHttpErrors,
      report.unexpectedFailedRequests, report.unexpectedBrowserLogErrors].every(items => items.length === 0) && cleanupConfirmed
  await writeFile(reportPath, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ passed: report.passed, label: report.label,
    checks: report.scenarios.flatMap(scenario => scenario.checks).filter(check => check.passed).length,
    total: report.scenarios.flatMap(scenario => scenario.checks).length, report: reportPath,
    cleanup: report.cleanup, independentCleanup: report.independentCleanup, cleanupRecovered: report.cleanupRecovered }))
  if (!report.passed) process.exitCode = 1
}
