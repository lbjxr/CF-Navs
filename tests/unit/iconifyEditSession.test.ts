import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IconifyCandidate, IconifySearchResp } from '../../shared/types'
import { createIconifyEditSession } from '../../src/lib/iconifyEditSession'

type Snapshot = ReturnType<ReturnType<typeof createIconifyEditSession>['getSnapshot']>
type Search = (query: string, signal?: AbortSignal) => Promise<IconifySearchResp>

const home: IconifyCandidate = {
  name: 'mdi:home', prefix: 'mdi', icon: 'home', label: 'Home', collection: 'MDI',
  url: 'https://api.iconify.design/mdi/home.svg', preview_url: '/api/iconify/mdi/home.svg', colored: false,
}
const star: IconifyCandidate = { ...home, name: 'mdi:star', icon: 'star', url: 'https://api.iconify.design/mdi/star.svg' }
const controllers: ReturnType<typeof createIconifyEditSession>[] = []

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function response(query: string, candidates: IconifyCandidate[]): IconifySearchResp {
  return { query, candidates }
}

function harness(search = vi.fn<Search>()) {
  const onChange = vi.fn<(snapshot: Snapshot) => void>()
  const session = createIconifyEditSession({ search, onChange })
  controllers.push(session)
  return { session, search, onChange }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('Iconify edit session', () => {
  it('debounces requests, retains candidates while loading, and does not retry an unchanged name after completion or failure', async () => {
    const { session, search } = harness()
    search.mockResolvedValueOnce(response(home.name, [home])).mockRejectedValueOnce(new Error('search failed'))
    session.setName(home.name)
    session.schedule(true, home.name)
    expect(session.getSnapshot().props.iconifySearchLoading).toBe(true)
    await vi.advanceTimersByTimeAsync(279)
    expect(search).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(search).toHaveBeenCalledWith(home.name, expect.any(AbortSignal))
    expect(session.getSnapshot().props.iconifySearchCandidates).toEqual([home])
    session.schedule(true, home.name)
    await vi.advanceTimersByTimeAsync(1000)
    expect(search).toHaveBeenCalledTimes(1)

    session.setName(star.name)
    session.schedule(true, star.name)
    expect(session.getSnapshot().props.iconifySearchCandidates).toEqual([home])
    expect(session.getSnapshot().props.iconifySearchLoading).toBe(true)
    await vi.advanceTimersByTimeAsync(280)
    expect(session.getSnapshot().props).toMatchObject({
      iconifySearchCandidates: [], iconifySearchLoading: false, iconifySearchError: 'search failed',
    })
    session.schedule(true, star.name)
    await vi.advanceTimersByTimeAsync(1000)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('advances the request fence across a reset even when the next query is identical', async () => {
    const first = deferred<IconifySearchResp>()
    const second = deferred<IconifySearchResp>()
    const { session, search, onChange } = harness()
    search.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise)
    session.setName(home.name)
    session.schedule(true, home.name)
    await vi.advanceTimersByTimeAsync(280)
    const oldSignal = search.mock.calls[0][1]!
    session.reset({ mode: 'edit', iconSource: 'iconify', icon: home.url })
    session.schedule(true, home.name)
    expect(oldSignal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(280)
    second.resolve(response(home.name, [star]))
    await vi.advanceTimersByTimeAsync(0)
    expect(session.getSnapshot().props.iconifySearchCandidates).toEqual([star])
    const count = onChange.mock.calls.length
    first.resolve(response(home.name, [home]))
    await vi.advanceTimersByTimeAsync(0)
    expect(session.getSnapshot().props.iconifySearchCandidates).toEqual([star])
    expect(onChange).toHaveBeenCalledTimes(count)
  })

  it('aborts replaced queries and ignores a late non-cooperative response', async () => {
    const first = deferred<IconifySearchResp>()
    const second = deferred<IconifySearchResp>()
    const { session, search, onChange } = harness()
    search.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise)
    session.setName(home.name)
    session.schedule(true, home.name)
    await vi.advanceTimersByTimeAsync(280)
    session.setName(star.name)
    session.schedule(true, star.name)
    expect(search.mock.calls[0][1]!.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(280)
    second.resolve(response(star.name, [star]))
    await vi.advanceTimersByTimeAsync(0)
    const count = onChange.mock.calls.length
    first.resolve(response(home.name, [home]))
    await vi.advanceTimersByTimeAsync(0)
    expect(onChange).toHaveBeenCalledTimes(count)
    expect(session.getSnapshot().props.iconifySearchCandidates).toEqual([star])
  })

  it('gates disabled searches and clears candidates without accepting the previous response', async () => {
    const pending = deferred<IconifySearchResp>()
    const { session, search } = harness()
    search.mockReturnValue(pending.promise)
    session.setName(home.name)
    session.schedule(false, home.name)
    await vi.advanceTimersByTimeAsync(500)
    expect(search).not.toHaveBeenCalled()
    session.schedule(true, home.name)
    await vi.advanceTimersByTimeAsync(280)
    session.schedule(false, home.name)
    expect(search.mock.calls[0][1]!.aborted).toBe(true)
    pending.resolve(response(home.name, [home]))
    await vi.advanceTimersByTimeAsync(0)
    expect(session.getSnapshot().props).toMatchObject({ iconifySearchCandidates: [], iconifySearchLoading: false, iconifySearchError: '' })
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('keeps normalized confirmation semantics and returns form patches without owning form errors', () => {
    const { session } = harness()
    session.reset({ mode: 'edit', iconSource: 'iconify', icon: home.url })
    session.setName('mdi/home')
    expect(session.getSnapshot().props.iconifySelected).toBe(true)
    session.setName(star.name)
    expect(session.getSnapshot().props).toMatchObject({ iconifySelected: false, iconifyUseConfirmed: false, confirmedIconifyName: home.name })
    expect(session.select()).toMatchObject({ ok: true, icon: star.url, iconSource: 'iconify' })
    session.setName('invalid')
    expect(session.select()).toMatchObject({ ok: false })
    expect(session.getSnapshot().props.iconifySearchError).toBe('')
    expect(session.select(home)).toMatchObject({ ok: true, icon: home.url, iconifyName: home.name })
    expect(session.getSnapshot().props.iconifySelected).toBe(true)
  })

  it('resets noncanonical confirmations for both search candidates and manual selections', () => {
    const { session, onChange } = harness()
    const uppercase = { ...home, name: 'MDI:HOME' }
    session.select(uppercase)
    expect(session.getSnapshot().props).toMatchObject({
      iconifySelected: false, iconifyUseConfirmed: false, confirmedIconifyName: uppercase.name,
    })
    expect(onChange.mock.calls.at(-1)![0].props.iconifyUseConfirmed).toBe(false)
    session.setSelection({ name: 'mdi/home', confirmed: true })
    expect(session.getSnapshot().props).toMatchObject({
      iconifySelected: false, iconifyUseConfirmed: false, confirmedIconifyName: 'mdi/home',
    })
    session.setSelection({ name: home.name, confirmed: true })
    expect(session.getSnapshot().props.iconifySelected).toBe(true)
  })

  it('cancels a pending debounce when disposed', async () => {
    const { session, search, onChange } = harness()
    session.setName(home.name)
    session.schedule(true, home.name)
    const count = onChange.mock.calls.length
    session.dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(search).not.toHaveBeenCalled()
    expect(onChange).toHaveBeenCalledTimes(count)
  })

  it('does not publish after disposal when an aborted request nevertheless resolves', async () => {
    const pending = deferred<IconifySearchResp>()
    const { session, search, onChange } = harness()
    search.mockReturnValue(pending.promise)
    session.setName(home.name)
    session.schedule(true, home.name)
    await vi.advanceTimersByTimeAsync(280)
    const count = onChange.mock.calls.length
    session.dispose()
    expect(search.mock.calls[0][1]!.aborted).toBe(true)
    pending.resolve(response(home.name, [home]))
    await vi.advanceTimersByTimeAsync(0)
    expect(onChange).toHaveBeenCalledTimes(count)
  })

  it('keeps requests, cancellation and publication isolated between two modal sessions', async () => {
    const first = deferred<IconifySearchResp>()
    const second = deferred<IconifySearchResp>()
    const search = vi.fn<Search>().mockImplementation(query => query === home.name ? first.promise : second.promise)
    const a = harness(search)
    const b = harness(search)
    a.session.setName(home.name)
    b.session.setName(star.name)
    a.session.schedule(true, home.name)
    b.session.schedule(true, star.name)
    await vi.advanceTimersByTimeAsync(280)
    const firstSignal = search.mock.calls.find(([query]) => query === home.name)![1]!
    const secondSignal = search.mock.calls.find(([query]) => query === star.name)![1]!
    a.session.dispose()
    expect(firstSignal.aborted).toBe(true)
    expect(secondSignal.aborted).toBe(false)
    second.resolve(response(star.name, [star]))
    first.resolve(response(home.name, [home]))
    await vi.advanceTimersByTimeAsync(0)
    expect(b.session.getSnapshot().props.iconifySearchCandidates).toEqual([star])
  })
})
