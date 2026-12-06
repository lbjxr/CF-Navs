// Real built homepage, synthetic requests only, and a test-owned headless Chrome.
// Run after npm run build. An optional dist directory supports a pre-fix control.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { CdpSession, sleep } from './lib/cdpSession.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.resolve(process.argv[2] || path.join(root, 'dist'))
const output = await mkdtemp(path.join(tmpdir(), 'cf-navs-home-scroll-'))
const reportPath = path.join(output, 'report.json')
const report = { dist, fixture: { groups: 24, bookmarksPerGroup: 20 }, scenarios: [], requestErrors: [] }
const assets = new Map()
const requests = new Map()
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="#0e7490"/><path d="M16 20h32v24H16z" fill="#e0f2fe"/></svg>')
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' }
const ok = data => Buffer.from(JSON.stringify({ code: 0, msg: 'ok', data }))
let origin
let fixture
let cdp

async function collectAssets(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const key = `${prefix}/${entry.name}`
    if (entry.isDirectory()) await collectAssets(path.join(directory, entry.name), key)
    else assets.set(key, await readFile(path.join(directory, entry.name)))
  }
}

function makeFixture(settings, config) {
  const categories = Array.from({ length: 24 }, (_, index) => ({
    id: index + 1, parent_id: null, title: `Group ${String(index + 1).padStart(2, '0')}`,
    icon: '/fixture.svg', icon_display: 'image', sort: index,
  }))
  return {
    version: `scroll-${report.scenarios.length}`, dataset_epoch: 'b'.repeat(32), icon_epoch: 0,
    settings: { ...structuredClone(settings), site_title: 'Synthetic scrolling regression', site_title_show: false,
      theme: 'light', most_visited_count: 0, card_style: 'info', card_size: { width: 280, height: 110 },
      navigation: { position: config.position, always_expanded: true, top_layout: 'scroll' } },
    categories,
    bookmarks: categories.flatMap(category => Array.from({ length: 20 }, (_, index) => {
      const id = category.id * 100 + index
      return { id, category_id: category.id, title: `Bookmark ${id}`, url: `${origin}/destination/${id}`,
        icon: '/fixture.svg', icon_display: 'image', icon_source: 'custom', icon_blob: null, icon_background_color: null,
        description: 'Synthetic scrolling fixture', description_mode: null, open_method: 1, sort: index,
        click_count: 0, is_private: false }
    })),
  }
}

async function fulfill(event) {
  const url = new URL(event.request.url)
  assert.equal(url.origin, origin, 'No request may leave the synthetic origin')
  assert.equal(event.request.method, 'GET', 'Unexpected mutation')
  let body
  let contentType = 'application/json'
  if (url.pathname === '/api/install/status') body = ok({ state: 'installed', schema_version: 4 })
  else if (url.pathname === '/api/data/version') body = ok({ version: fixture.version, dataset_epoch: fixture.dataset_epoch, icon_epoch: 0, site_title: fixture.settings.site_title, public_mode: true })
  else if (url.pathname === '/api/public/data') body = ok(fixture)
  else if (url.pathname === '/fixture.svg' || /^\/api\/(icon\/|category-icon\/|iconify\/)/.test(url.pathname)) {
    body = svg
    contentType = 'image/svg+xml'
  } else {
    const file = url.pathname === '/' ? '/index.html' : url.pathname
    body = assets.get(file)
    assert(body, `Unexpected asset or API: ${url.pathname}`)
    contentType = mime[path.extname(file)] || 'application/octet-stream'
  }
  await cdp.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: contentType }, { name: 'Cache-Control', value: 'no-store' }],
    body: body.toString('base64') })
}

async function waitFor(fn, ...args) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await cdp.call(fn, ...args)) return
    await sleep(50)
  }
  throw new Error(`Timed out: ${fn.name}`)
}

async function navigationPoint(categoryId) {
  const title = `Group ${String(categoryId).padStart(2, '0')}`
  // Reveal the control inside its own scroller. scrollIntoView would also move the page.
  let state
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await cdp.call(title => {
      const button = document.querySelector(`aside button[title="${title}"]`)
      if (!button) throw new Error(`Navigation button missing: ${title}`)
      const track = button.closest('.top-track, .toc-nav')
      if (!track) throw new Error('Navigation scroller missing')
      const control = button.getBoundingClientRect()
      const viewport = track.getBoundingClientRect()
      track.scrollTo({ left: track.scrollLeft + control.left - viewport.left - (viewport.width - control.width) / 2,
        top: track.scrollTop + control.top - viewport.top - (viewport.height - control.height) / 2, behavior: 'instant' })
    }, title)
    await sleep(50)
    state = await cdp.call(title => {
      const button = document.querySelector(`aside button[title="${title}"]`)
      const icon = button?.querySelector('img')
      const target = icon && icon.getBoundingClientRect().width ? icon : button
      if (!target) throw new Error(`Navigation control missing: ${title}`)
      const rect = target.getBoundingClientRect()
      const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      const hit = document.elementFromPoint(point.x, point.y)
      return { point, visible: button.contains(hit), hit: hit ? `${hit.tagName}.${hit.className}` : null,
        bounds: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } }
    }, title)
    if (state.visible) return state.point
  }
  throw new Error(`Navigation control obscured: ${title} ${JSON.stringify(state)}`)
}

async function clickNavigation(categoryId) {
  const point = await navigationPoint(categoryId)
  await cdp.mouse(point.x, point.y)
}

function installMeasurement(categoryId, offset) {
  window.__homeScrollMeasurement?.teardown?.()
  const measurement = { categoryId, offset, started: null, firstArrivalMs: null, finished: false,
    intervals: [], samples: [], commands: [], stableFrames: 0, wrapperRestored: false, listenerRemoved: false }
  window.__homeScrollMeasurement = measurement
  const nativeScrollTo = window.scrollTo
  let scrollWrapper = null
  let frame = null
  const title = `Group ${String(categoryId).padStart(2, '0')}`
  const capture = event => {
    if (event.target.closest('aside button')?.title !== title) return
    document.removeEventListener('click', capture, true)
    measurement.started = performance.now()
    scrollWrapper = function (...args) {
      const beforeY = scrollY
      nativeScrollTo.apply(window, args)
      const command = typeof args[0] === 'object' ? args[0] : { left: args[0], top: args[1] }
      measurement.commands.push({ elapsed: performance.now() - measurement.started, ...command, beforeY, afterY: scrollY })
    }
    window.scrollTo = scrollWrapper
    let previousFrameTimestamp = null
    let previousY = scrollY
    const sample = frameTimestamp => {
      if (window.__homeScrollMeasurement !== measurement) return
      // A rAF timestamp can precede a click from the same frame. Only compare
      // consecutive rAF timestamps, and use a fresh clock read for elapsed time.
      const elapsed = performance.now() - measurement.started
      if (previousFrameTimestamp != null) measurement.intervals.push(frameTimestamp - previousFrameTimestamp)
      previousFrameTimestamp = frameTimestamp
      const target = document.querySelector(`[data-home-root-id="${categoryId}"]`)
      const targetY = target ? Math.max(0, Math.min(scrollY + target.getBoundingClientRect().top - offset, document.documentElement.scrollHeight - innerHeight)) : null
      const error = targetY == null ? null : Math.abs(scrollY - targetY)
      measurement.samples.push({ elapsed, y: scrollY, error })
      if (measurement.firstArrivalMs == null && error != null && error <= 2) measurement.firstArrivalMs = elapsed
      measurement.stableFrames = error != null && error <= 2 && Math.abs(scrollY - previousY) <= 0.5 ? measurement.stableFrames + 1 : 0
      previousY = scrollY
      if (measurement.stableFrames >= 3 || elapsed >= 3500) {
        measurement.finished = true
        measurement.elapsedMs = elapsed
        measurement.reached = measurement.stableFrames >= 3
        measurement.teardown()
        return
      }
      frame = requestAnimationFrame(sample)
    }
    frame = requestAnimationFrame(sample)
  }
  measurement.teardown = () => {
    document.removeEventListener('click', capture, true)
    measurement.listenerRemoved = true
    if (frame != null) cancelAnimationFrame(frame)
    if (scrollWrapper && window.scrollTo === scrollWrapper) window.scrollTo = nativeScrollTo
    measurement.wrapperRestored = !scrollWrapper || window.scrollTo !== scrollWrapper
  }
  document.addEventListener('click', capture, true)
}

function readMeasurement() {
  const measurement = window.__homeScrollMeasurement
  const intervals = [...measurement.intervals].sort((a, b) => a - b)
  const target = document.querySelector(`[data-home-root-id="${measurement.categoryId}"]`)
  const targetY = Math.max(0, Math.min(scrollY + target.getBoundingClientRect().top - measurement.offset, document.documentElement.scrollHeight - innerHeight))
  const afterArrival = measurement.samples.filter(sample => measurement.firstArrivalMs != null && sample.elapsed >= measurement.firstArrivalMs)
  return { reached: measurement.reached, clickToStableMs: measurement.elapsedMs, firstArrivalMs: measurement.firstArrivalMs,
    frameIntervalP95Ms: intervals[Math.max(0, Math.ceil(intervals.length * 0.95) - 1)] ?? 0,
    frameIntervalMaxMs: Math.max(0, ...intervals), framesOver32Ms: intervals.filter(interval => interval > 32).length,
    frameCount: intervals.length, firstFrameRemainingPx: measurement.samples[0]?.error ?? null,
    alignmentErrorPx: Math.abs(scrollY - targetY), finalScrollY: scrollY,
    maxErrorAfterArrivalPx: afterArrival.length ? Math.max(...afterArrival.map(sample => sample.error ?? Number.POSITIVE_INFINITY)) : null,
    wrapperRestored: measurement.wrapperRestored, listenerRemoved: measurement.listenerRemoved,
    finalHighlight: [...document.querySelectorAll('aside [aria-current="location"]')].map(node => node.title),
    commands: measurement.commands, samples: measurement.samples }
}

async function check(scenario, name, action) {
  try {
    const metrics = await action()
    scenario.checks.push({ name, passed: true, ...metrics })
  } catch (error) {
    scenario.checks.push({ name, passed: false, error: error.message })
  }
}

function assertLanding(metrics, categoryId, timeLimitMs, motion) {
  assert(metrics.reached, 'Did not stabilize on the target')
  if (motion === 'reduce') {
    assert(metrics.firstArrivalMs != null && metrics.firstArrivalMs <= timeLimitMs,
      `First target frame appeared after ${metrics.firstArrivalMs?.toFixed(1) ?? '?'}ms, limit ${timeLimitMs}ms`)
    assert(metrics.commands.length > 0 && metrics.commands.every(command => command.behavior === 'instant'), 'Reduced motion must issue only instant scroll commands')
    assert(metrics.maxErrorAfterArrivalPx != null && metrics.maxErrorAfterArrivalPx <= 2, 'Position moved away after its first arrival with reduced motion')
  } else {
    assert(metrics.clickToStableMs <= timeLimitMs, `Scroll took ${metrics.clickToStableMs.toFixed(1)}ms, limit ${timeLimitMs}ms`)
  }
  assert(metrics.alignmentErrorPx <= 2, 'Target alignment drifted after scrolling')
  assert.deepEqual(metrics.finalHighlight, [`Group ${String(categoryId).padStart(2, '0')}`], 'Wrong final navigation highlight')
  assert(metrics.wrapperRestored && metrics.listenerRemoved, 'Measurement hooks were not removed')
}

async function moveToLastGroup() {
  await cdp.call(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await sleep(250)
}

async function finishMeasurement() {
  try {
    await waitFor(function scrollFinished() { return window.__homeScrollMeasurement?.finished })
    // Also observe the final state after the old 900ms scroll-spy suppression would expire.
    await sleep(1000)
    return await cdp.call(readMeasurement)
  } finally {
    await cdp.call(() => window.__homeScrollMeasurement?.teardown?.())
  }
}

const configurations = process.env.HOME_SCROLL_BASELINE === '1'
  ? [{ position: 'left', width: 1440, mobile: false, motion: 'no-preference' }]
  : ['no-preference', 'reduce'].flatMap(motion => [
    { position: 'left', width: 1440, mobile: false, motion },
    { position: 'top', width: 1440, mobile: false, motion },
    { position: 'top', width: 390, mobile: true, motion },
  ])

try {
  await collectAssets(dist)
  assert(assets.has('/index.html'), 'Run npm run build first')
  const bundled = await build({ entryPoints: [path.join(root, 'src/lib/settingsForm.ts')], bundle: true, platform: 'node', format: 'esm', write: false })
  const { emptySettingsForm } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`)
  const reservation = createServer()
  await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve) })
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const chromeExe = process.env.CHROME_EXE || (process.platform === 'win32'
    ? path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe')
    : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome')
  cdp = new CdpSession({ chromeExe, debugPort: port, userDataDir: path.join(output, 'cf-navs-chrome-profile-scroll'), headless: true, noSandbox: process.env.CHROME_NO_SANDBOX === '1' })
  await cdp.start()
  const ownership = { startedByTest: cdp.startedByTest, pid: cdp.chromeProcess?.pid, profile: cdp.userDataDir, port }
  await writeFile(path.join(output, 'ownership.json'), JSON.stringify(ownership, null, 2))
  await cdp.attach()
  await writeFile(path.join(output, 'ownership.json'), JSON.stringify({ ...ownership, targetId: cdp.targetId, sessionId: cdp.sessionId }, null, 2))
  report.browser = await cdp.send('Browser.getVersion')
  cdp.on('Network.requestWillBeSent', event => requests.set(event.requestId, { url: event.request.url, type: event.type }))
  cdp.on('Fetch.requestPaused', event => { void fulfill(event).catch(async error => {
    report.requestErrors.push(error.message)
    await cdp.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
  }) })
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('cf-navs:guide-seen','1');delete Navigator.prototype.serviceWorker;" })
  for (const config of configurations) {
    const scenario = { ...config, checks: [], passed: false }
    report.scenarios.push(scenario)
    origin = `https://home-scroll-${report.scenarios.length}.example`
    fixture = makeFixture(emptySettingsForm, config)
    try {
      await cdp.clearViewport()
      await cdp.setViewport({ width: config.width, height: config.mobile ? 844 : 1000, mobile: config.mobile, scale: config.mobile ? 2 : 1.25 })
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: config.motion }] })
      await cdp.navigate(`${origin}/`)
      await waitFor(function homepageReady() { return document.querySelectorAll('.root-category-group').length === 24 && document.querySelectorAll('.bookmark-card').length === 480 })
      scenario.documentHeight = await cdp.call(() => document.documentElement.scrollHeight)
      assert(scenario.documentHeight >= 12000, 'Fixture must provide a page at least 12000px high')
      await moveToLastGroup()
      scenario.startScrollY = await cdp.call(() => scrollY)
      const point = await navigationPoint(1)
      await cdp.call(installMeasurement, 1, config.position === 'top' ? 88 : 80)
      await cdp.mouse(point.x, point.y)
      Object.assign(scenario, await finishMeasurement())
      scenario.timeLimitMs = config.motion === 'reduce' ? 150 : 650
      await check(scenario, 'last group to first group time and alignment', async () => assertLanding(scenario, 1, scenario.timeLimitMs, config.motion))
      await check(scenario, 'first animated frame has bounded travel', async () => {
        const allowed = config.motion === 'reduce' ? 2 : Math.min(600, (config.mobile ? 844 : 1000) * 0.75) + 2
        assert(scenario.firstFrameRemainingPx != null && scenario.firstFrameRemainingPx <= allowed,
          `First frame has ${scenario.firstFrameRemainingPx?.toFixed(1)}px remaining, limit ${allowed}px`)
      })
      if (process.env.HOME_SCROLL_BASELINE !== '1') {
        await check(scenario, 'rapid clicks settle only on the latest group', async () => {
          await moveToLastGroup()
          await clickNavigation(1)
          await sleep(35)
          const latest = await navigationPoint(12)
          await cdp.call(installMeasurement, 12, config.position === 'top' ? 88 : 80)
          await cdp.mouse(latest.x, latest.y)
          const metrics = await finishMeasurement()
          scenario.rapidClick = metrics
          assertLanding(metrics, 12, scenario.timeLimitMs, config.motion)
          return { clickToStableMs: metrics.clickToStableMs, firstArrivalMs: metrics.firstArrivalMs, alignmentErrorPx: metrics.alignmentErrorPx }
        })
        if (config.motion === 'no-preference') {
          await check(scenario, 'wheel interrupts navigation without pulling back', async () => {
            await moveToLastGroup()
            await clickNavigation(1)
            await sleep(70)
            await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: config.width - 30,
              y: config.mobile ? 450 : 500, deltaX: 0, deltaY: 450 })
            await sleep(250)
            const interruptedY = await cdp.call(() => scrollY)
            await sleep(1000)
            const finalY = await cdp.call(() => scrollY)
            const targetY = await cdp.call(offset => scrollY + document.querySelector('[data-home-root-id="1"]').getBoundingClientRect().top - offset,
              config.position === 'top' ? 88 : 80)
            const metrics = { interruptedY, finalY, driftPx: Math.abs(finalY - interruptedY), targetDistancePx: Math.abs(finalY - targetY) }
            scenario.wheelInterruption = metrics
            assert(metrics.driftPx <= 2, `Position changed ${metrics.driftPx.toFixed(1)}px after wheel scrolling settled`)
            assert(metrics.targetDistancePx >= 100, 'Navigation resumed and pulled back toward its old target')
            return metrics
          })
        }
      }
      scenario.passed = scenario.checks.every(result => result.passed)
    } catch (error) { scenario.error = error.message }
    finally {
      await cdp.call(() => window.__homeScrollMeasurement?.teardown?.()).catch(error => {
        scenario.measurementCleanupError = error.message
        scenario.passed = false
      })
    }
    console.log(`${scenario.passed ? 'PASS' : 'FAIL'} ${config.position}/${config.width}/${config.motion}: ${scenario.clickToStableMs?.toFixed(1) ?? '?'}ms, p95=${scenario.frameIntervalP95Ms?.toFixed(1) ?? '?'}ms, error=${scenario.alignmentErrorPx ?? '?'}px${scenario.error ? `, ${scenario.error}` : ''}`)
  }
} catch (error) { report.error = error.stack }
finally {
  report.consoleErrors = cdp?.consoleErrors ?? []
  report.pageExceptions = cdp?.pageExceptions ?? []
  report.failedRequests = (cdp?.failedRequests ?? []).map(request => ({ ...request, ...requests.get(request.requestId) }))
  report.httpErrors = (cdp?.responses ?? []).filter(response => response.status >= 400)
  report.cleanup = cdp ? await cdp.cleanup() : null
  report.passed = report.scenarios.length === configurations.length && report.scenarios.every(scenario => scenario.passed) && !report.error &&
    [report.requestErrors, report.consoleErrors, report.pageExceptions, report.failedRequests, report.httpErrors, report.cleanup?.errors ?? []].every(items => items.length === 0) &&
    report.cleanup?.remainingProcesses === 0 && report.cleanup?.profileRemoved === true
  await writeFile(reportPath, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ passed: report.passed, scenarios: report.scenarios.filter(scenario => scenario.passed).length, total: configurations.length, report: reportPath, cleanup: report.cleanup }))
  if (!report.passed) process.exitCode = 1
}
