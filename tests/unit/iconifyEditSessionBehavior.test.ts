// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { tick } from 'svelte'
import type { IconifyCandidate, IconifySearchResp } from '../../shared/types'
import IconifyEditorHarness from '../helpers/level2/IconifyEditorHarness.svelte'
import { installNativeDialogStub } from '../helpers/nativeDialog'

const search = vi.fn<(query: string, signal?: AbortSignal) => Promise<IconifySearchResp>>()
vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>()
  return { ...actual, iconifyApi: { ...actual.iconifyApi, search: (...args: Parameters<typeof search>) => search(...args) } }
})

const home: IconifyCandidate = {
  name: 'mdi:home', prefix: 'mdi', icon: 'home', label: 'Home', collection: 'MDI',
  url: 'https://api.iconify.design/mdi/home.svg', preview_url: '/api/iconify/mdi/home.svg', colored: false,
}
const star: IconifyCandidate = {
  ...home, name: 'mdi:star', icon: 'star', url: 'https://api.iconify.design/mdi/star.svg', preview_url: '/api/iconify/mdi/star.svg',
}
let nativeDialog: ReturnType<typeof installNativeDialogStub>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function mountEditor(kind: 'bookmark' | 'category') {
  const view = render(IconifyEditorHarness, { props: { kind } })
  return {
    unmount: view.unmount,
    rerender: (open: boolean, title = 'Editor') => fireEvent.click(view.getByTestId(
      title === 'Retitled' ? 'fixture-retitle' : open ? 'fixture-open' : 'fixture-close',
    )),
  }
}

async function flush() {
  await tick()
  await tick()
}

beforeEach(() => {
  vi.useFakeTimers()
  search.mockReset()
  nativeDialog = installNativeDialogStub()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  cleanup()
  nativeDialog.restore()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.style.overflow = ''
  document.documentElement.style.overflow = ''
})

describe.each(['bookmark', 'category'] as const)('%s Iconify modal session', (kind) => {
  // Completion also has the scheduler's lastQuery guard as defense-in-depth;
  // the retitle case below detects an effect that accidentally tracks the whole snapshot.
  it.each(['success', 'error'] as const)('does not repeat a same-name request when its %s snapshot is published', async (outcome) => {
    const pending = deferred<IconifySearchResp>()
    search.mockReturnValue(pending.promise)
    mountEditor(kind)
    await flush()
    await vi.advanceTimersByTimeAsync(280)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search.mock.calls[0][0]).toBe(home.name)
    if (outcome === 'success') pending.resolve({ query: home.name, candidates: [home] })
    else pending.reject(new Error('search failed'))
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    if (outcome === 'success') expect(screen.getByTitle('mdi:home - MDI')).toBeTruthy()
    else expect(screen.getByText('search failed')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(1000)
    expect(search).toHaveBeenCalledTimes(1)
    expect((screen.getByLabelText('Iconify 图标名') as HTMLInputElement).value).toBe(home.name)
  })

  it('preserves a same-name form reset without implicitly restarting the query, including each modal cancellation rule', async () => {
    const pending = deferred<IconifySearchResp>()
    search.mockReturnValue(pending.promise)
    const editor = mountEditor(kind)
    await flush()
    await vi.advanceTimersByTimeAsync(280)
    const signal = search.mock.calls[0][1]!
    await editor.rerender(true, 'Retitled')
    await flush()
    expect(signal.aborted).toBe(kind === 'category')
    pending.resolve({ query: home.name, candidates: [home] })
    await vi.advanceTimersByTimeAsync(1000)
    await flush()
    expect(search).toHaveBeenCalledTimes(1)
    expect(screen.queryByTitle('mdi:home - MDI')).toBeNull()
    expect((screen.getByLabelText('Iconify 图标名') as HTMLInputElement).value).toBe(home.name)
  })

  it('fences a late response across close/reopen and does not restart the completed new request', async () => {
    const old = deferred<IconifySearchResp>()
    const current = deferred<IconifySearchResp>()
    search.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => current.promise)
    const editor = mountEditor(kind)
    await flush()
    await vi.advanceTimersByTimeAsync(280)
    await editor.rerender(false)
    await flush()
    expect(screen.queryByLabelText('Iconify 图标名')).toBeNull()
    await editor.rerender(true)
    await flush()
    await vi.advanceTimersByTimeAsync(280)
    expect(search).toHaveBeenCalledTimes(2)
    expect(search.mock.calls[0][1]!.aborted).toBe(true)
    old.resolve({ query: home.name, candidates: [home] })
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    expect(screen.queryByTitle('mdi:home - MDI')).toBeNull()
    current.resolve({ query: home.name, candidates: [star] })
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    expect(screen.getByTitle('mdi:star - MDI')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(1000)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it.each(['pending', 'active'] as const)('disposes the %s query when the real modal unmounts', async (stage) => {
    const pending = deferred<IconifySearchResp>()
    search.mockReturnValue(pending.promise)
    const editor = mountEditor(kind)
    await flush()
    if (stage === 'active') await vi.advanceTimersByTimeAsync(280)
    editor.unmount()
    if (stage === 'active') {
      expect(search.mock.calls[0][1]!.aborted).toBe(true)
      pending.resolve({ query: home.name, candidates: [home] })
    }
    await vi.advanceTimersByTimeAsync(1000)
    await flush()
    expect(search).toHaveBeenCalledTimes(stage === 'active' ? 1 : 0)
    expect(screen.queryByLabelText('Iconify 图标名')).toBeNull()
  })
})

it('disables the bookmark Iconify query when another icon source is selected', async () => {
  const pending = deferred<IconifySearchResp>()
  search.mockReturnValue(pending.promise)
  mountEditor('bookmark')
  await flush()
  await vi.advanceTimersByTimeAsync(280)
  await fireEvent.click(screen.getByTitle('Favicon.im'))
  await flush()
  expect(search.mock.calls[0][1]!.aborted).toBe(true)
  expect(screen.queryByLabelText('Iconify 图标名')).toBeNull()
  pending.resolve({ query: home.name, candidates: [home] })
  await vi.advanceTimersByTimeAsync(1000)
  expect(search).toHaveBeenCalledTimes(1)
})
