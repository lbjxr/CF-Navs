// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import Home from '../../src/views/Home.svelte'
import type { PublicBookmark, PublicCategory } from '../../shared/types'

const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
const sortCategories: PublicCategory[] = [
  { id: 1, parent_id: null, title: 'Earlier root', icon: null, sort: 0 },
  { id: 2, parent_id: null, title: 'Target root', icon: null, sort: 1 },
  { id: 3, parent_id: 2, title: 'Earlier child', icon: null, sort: 0 },
  { id: 4, parent_id: 2, title: 'Target child', icon: null, sort: 1 },
]

beforeEach(() => {
  localStorage.setItem('cf-navs:guide-seen', '1')
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, writable: true, value: vi.fn() })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => { })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

it('selects a newly created empty child instead of leaving the parent bookmarks visible', async () => {
  const root: PublicCategory = { id: 1, parent_id: null, title: 'Parent', icon: null, sort: 0 }
  const existing: PublicCategory = { id: 2, parent_id: 1, title: 'Existing child', icon: null, sort: 0 }
  const created: PublicCategory = { id: 3, parent_id: 1, title: 'Created child', icon: null, sort: 1 }
  const bookmarks: PublicBookmark[] = [{
    id: 1,
    category_id: 1,
    title: 'Root bookmark',
    url: 'https://example.com/root',
    icon: null,
    icon_source: 'custom',
    icon_background_color: null,
    icon_blob: null,
    description: null,
    description_mode: null,
    open_method: 1,
    sort: 0,
  }]
  const { rerender } = render(Home, { props: { categories: [root, existing], bookmarks } })
  expect(screen.getByText('Root bookmark')).toBeTruthy()

  await rerender({ categories: [root, existing, created], focusCategoryId: created.id })

  await waitFor(() => {
    expect(screen.getByRole('tab', { name: 'Created child 0' }).getAttribute('aria-selected')).toBe('true')
  })
  expect(screen.queryByText('Root bookmark')).toBeNull()
})

it.each([
  { entry: 'desktop', categoryId: 2 },
  { entry: 'desktop', categoryId: 4 },
  { entry: 'mobile', categoryId: 4 },
])('scrolls to category $categoryId after expanding the sort lists via $entry', async ({ entry, categoryId }) => {
  const { container } = render(Home, { props: { categories: sortCategories, isAuthenticated: true } })
  const scope = container.querySelector<HTMLElement>('[data-home-category-scope="2"]')!
  if (categoryId === 4) await fireEvent.click(within(scope).getByRole('button', { name: 'Target child 0' }))

  const target = () => document.getElementById(`category-${categoryId}`)!
  const measure = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.id === `category-${categoryId}` && this.querySelector('h3')
      ? new DOMRect(0, 640, 500, 200)
      : measure.call(this)
  })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)
  expect(target().querySelector('h3')).toBeNull()

  if (entry === 'mobile') {
    await fireEvent.click(within(scope).getByRole('button', { name: 'Target root 更多操作' }))
    await fireEvent.click(within(scope).getByRole('menuitem', { name: '排序' }))
  } else {
    await fireEvent.click(within(target()).getByRole('button', { name: '排序' }))
  }

  expect(screen.getByRole('toolbar', { name: '跨分类排序操作' })).toBeTruthy()
  expect(target().querySelector('h3')?.textContent).toBe(categoryId === 2 ? 'Target root' : 'Target child')
  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 560, behavior: 'instant' })

  await fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(screen.queryByRole('toolbar', { name: '跨分类排序操作' })).toBeNull()
  expect(target().querySelector('h3')).toBeNull()
})

it.each([2, 4])('returns to category %i after saving and collapsing the sort lists', async (categoryId) => {
  let finishSave!: () => void
  const onReorganizeBookmarks = vi.fn(() => new Promise<void>((resolve) => { finishSave = resolve }))
  const { container } = render(Home, {
    props: { categories: sortCategories, isAuthenticated: true, onReorganizeBookmarks },
  })
  const root = container.querySelector<HTMLElement>('[data-home-root-id="2"]')!
  if (categoryId === 4) await fireEvent.click(within(root).getByRole('button', { name: 'Target child 0' }))
  await fireEvent.click(within(root).getByRole('button', { name: '排序' }))

  const scrollTo = vi.mocked(window.scrollTo)
  scrollTo.mockClear()
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(3000)
  vi.spyOn(root, 'getBoundingClientRect').mockImplementation(() =>
    new DOMRect(0, root.querySelector('.is-sorting') ? 100 : 520, 500, 200),
  )

  await fireEvent.click(root.querySelector<HTMLButtonElement>('#home-category-tab-3')!)
  await fireEvent.click(screen.getByRole('button', { name: '保存排序' }))
  expect(onReorganizeBookmarks).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: '保存中…' })).toHaveProperty('disabled', true)
  expect(scrollTo).not.toHaveBeenCalled()

  finishSave()

  await waitFor(() => {
    expect(screen.queryByRole('toolbar', { name: '跨分类排序操作' })).toBeNull()
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 440, behavior: 'instant' })
  })
  expect(root.querySelector('.category-section')?.id).toBe(`category-${categoryId}`)
  if (categoryId === 4) {
    expect(within(root).getByRole('tab', { name: 'Target child 0' }).getAttribute('aria-selected')).toBe('true')
  } else {
    expect(root.querySelector('.scope-root-trigger')?.getAttribute('aria-pressed')).toBe('true')
  }
})
