// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import Home from '../../src/views/Home.svelte'
import Sidebar from '../../src/components/Sidebar.svelte'

const categories = [
  { id: 1, parent_id: null, title: 'First group', icon: null, sort: 0 },
  { id: 2, parent_id: null, title: 'Last group', icon: null, sort: 1 },
]

beforeEach(() => {
  localStorage.setItem('cf-navs:guide-seen', '1')
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(900)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([true, false])('uses the bounded scroll path for a real navigation click with animation=%s', async (animate) => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: animate })))
  const { container } = render(Home, { props: { categories } })
  const root = container.querySelector<HTMLElement>('[data-home-root-id="1"]')!
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -17800, 600, 300))
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(18000)
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(22000)

  await fireEvent.click(container.querySelector('aside button[title="First group"]')!)

  await waitFor(() => expect(window.scrollTo).toHaveBeenCalled())
  expect(vi.mocked(window.scrollTo).mock.calls).toEqual(animate
    ? [[{ top: 720, behavior: 'instant' }], [{ top: 120, behavior: 'smooth' }]]
    : [[{ top: 120, behavior: 'instant' }]])
  expect(container.querySelector('aside [aria-current="location"]')?.getAttribute('title')).toBe('First group')
})

it('uses one native smooth scroll when the selected group is nearby', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  const { container } = render(Home, { props: { categories } })
  const root = container.querySelector<HTMLElement>('[data-home-root-id="2"]')!
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 400, 600, 300))
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)

  await fireEvent.click(container.querySelector('aside button[title="Last group"]')!)

  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 320, behavior: 'smooth' })
})

it('offsets category jumps below the measured wrapped top navigation', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)
  const originalRect = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('.top-navigation')) return new DOMRect(0, 12, 920, 294)
    if (this.matches('[data-home-root-id="1"]')) return new DOMRect(0, 600, 600, 300)
    return originalRect.call(this)
  })
  const { container } = render(Home, {
    props: {
      categories,
      settings: { navigation: { position: 'top', always_expanded: false, top_layout: 'wrap' } } as never,
    },
  })

  await fireEvent.click(container.querySelector('.top-item')!)

  // The category top lands 12px below the measured 306px navigation bottom.
  await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 282, behavior: 'instant' }))
  expect(container.querySelector('.top-item[aria-current="location"]')?.textContent).toContain('First group')
})

it('reports guide open and close transitions to App', async () => {
  const onGuideOpenChange = vi.fn()
  const { container } = render(Home, { props: { categories, onGuideOpenChange } })

  await fireEvent.click(container.querySelector('[data-testid="home-guide-button"]')!)
  expect(onGuideOpenChange).toHaveBeenLastCalledWith(true)

  await waitFor(() => expect(container.querySelector('[aria-label="关闭指南"]')).not.toBeNull())
  await fireEvent.click(container.querySelector('[aria-label="关闭指南"]')!)
  expect(onGuideOpenChange).toHaveBeenLastCalledWith(false)
})

it.each(['wheel', 'touchstart', 'keydown'])('lets %s interrupt a running navigation scroll', async (type) => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  const { container, unmount } = render(Home, { props: { categories } })
  const root = container.querySelector<HTMLElement>('[data-home-root-id="2"]')!
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 400, 600, 300))
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)
  await fireEvent.click(container.querySelector('aside button[title="Last group"]')!)
  const scrollTo = vi.mocked(window.scrollTo)
  scrollTo.mockClear()
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(175)
  const input = () => type === 'keydown' ? new KeyboardEvent(type, { key: 'PageDown' }) : new Event(type)

  await fireEvent.keyDown(window, { key: 'Shift' })
  expect(scrollTo).not.toHaveBeenCalled()
  const event = input()
  window.dispatchEvent(event)
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 175, behavior: 'instant' })
  expect(event.defaultPrevented).toBe(false)
  scrollTo.mockClear()
  window.dispatchEvent(input())
  expect(scrollTo).not.toHaveBeenCalled()

  await unmount()
  window.dispatchEvent(input())
  expect(scrollTo).not.toHaveBeenCalled()
})

it.each([true, false])('reveals a top-navigation item by scrolling only its track with animation=%s', async (animate) => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: animate })))
  const items = categories.map(category => ({ ...category, id: `category-${category.id}`, categoryId: category.id }))
  const { container, rerender } = render(Sidebar, {
    props: { items, activeId: null, navigation: { position: 'top', always_expanded: false, top_layout: 'scroll' } },
  })
  const track = container.querySelector<HTMLElement>('.top-track')!
  const item = container.querySelector<HTMLElement>('[data-navigation-id="category-2"]')!
  const scrollTo = vi.fn()
  Object.defineProperty(track, 'scrollTo', { configurable: true, value: scrollTo })
  Object.defineProperty(track, 'clientWidth', { configurable: true, value: 400 })
  track.scrollLeft = 100
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 12, 400, 56))
  vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(600, 12, 100, 56))

  await rerender({ activeId: 'category-2' })

  await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ left: 450, behavior: animate ? 'smooth' : 'instant' }))
  expect(window.scrollTo).not.toHaveBeenCalled()
})
