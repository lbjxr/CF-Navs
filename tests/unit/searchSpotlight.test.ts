// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { tick } from 'svelte'
import SearchSpotlight from '../../src/components/SearchSpotlight.svelte'
import { api } from '../../src/lib/api'
import { authStore, publicStore } from '../../src/lib/stores'
import type { PublicBookmark, PublicCategory } from '../../shared/types'
import { installNativeDialogStub } from '../helpers/nativeDialog'

const bookmark = (over: Record<string, unknown>): PublicBookmark => ({
  id: 0,
  category_id: 1,
  title: '',
  url: 'https://example.com',
  icon: '',
  icon_source: null,
  icon_blob: '',
  icon_cached: false,
  description: '',
  open_method: 1,
  sort: 0,
  click_count: 0,
  is_private: false,
  ...over,
}) as unknown as PublicBookmark

const categories = [
  { id: 1, parent_id: null, title: '工具', icon: '', sort: 1 },
] as unknown as PublicCategory[]
const session = { token: 'unit-test-session', username: 'fixture', expires_at: Date.now() + 60_000 }
let nativeDialog: ReturnType<typeof installNativeDialogStub>

beforeEach(() => {
  nativeDialog = installNativeDialogStub()
  authStore.setSession(null)
  vi.spyOn(api.public, 'registerClick').mockResolvedValue(null as never)
  vi.spyOn(publicStore, 'incrementClick').mockImplementation(() => undefined)
  // jsdom 不实现 scrollIntoView；键盘导航把高亮项滚入可视区时会调用它。
  Element.prototype.scrollIntoView = () => { }
})

afterEach(() => {
  cleanup()
  nativeDialog.restore()
  authStore.setSession(null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('SearchSpotlight', () => {
  it('打开时呈现 combobox + listbox 语义', () => {
    render(SearchSpotlight, { props: { open: true, bookmarks: [], categories } })
    const input = screen.getByRole('combobox')
    expect(input.getAttribute('aria-controls')).toBe('spotlight-listbox')
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('空查询展示常用书签（按点击数，纯内存零请求）', async () => {
    const items = [
      bookmark({ id: 1, title: '低频', click_count: 1 }),
      bookmark({ id: 2, title: '高频', click_count: 9 }),
      bookmark({ id: 3, title: '零访问', click_count: 0 }),
    ]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()
    expect(screen.getByText('常用书签')).toBeTruthy()
    const options = screen.getAllByRole('option')
    // click_count>0 的按降序，零访问不进常用列表
    expect(options[0].textContent).toContain('高频')
    expect(options.some((o) => o.textContent?.includes('低频'))).toBe(true)
    expect(options.some((o) => o.textContent?.includes('零访问'))).toBe(false)
  })

  it('结果行按书签真实图标显示，并保留文字图标回退', async () => {
    const items = [
      bookmark({
        id: 11,
        title: '图片书签',
        icon: 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E',
        icon_source: 'custom',
        click_count: 3,
      }),
      bookmark({ id: 12, title: 'Iconify 书签', icon: 'mdi:home', icon_source: 'iconify', click_count: 2 }),
      bookmark({ id: 13, title: '文字书签', icon: 'TXT', icon_source: 'custom', click_count: 1 }),
    ]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()

    const options = screen.getAllByRole('option')
    expect(options[0].querySelector('img')?.getAttribute('src')).toContain('data:image/svg+xml')
    expect(options[1].querySelector('img')?.getAttribute('src')).toBe('/api/iconify/mdi/home.svg')
    expect(options[2].querySelector('.icon-text')?.textContent).toBe('TXT')
    expect(options.every((option) => option.querySelector('[aria-hidden="true"]'))).toBe(true)
  })

  it('真实图标加载失败后回退到稳定文字图标', async () => {
    const items = [bookmark({ id: 14, title: '失败图标', icon: 'data:image/png;base64,broken', icon_source: 'custom', click_count: 1 })]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()

    const option = screen.getAllByRole('option')[0]
    const image = option.querySelector('img') as HTMLImageElement
    await fireEvent.error(image)
    await tick()

    expect(option.querySelector('img')).toBeNull()
    expect(option.querySelector('.icon-text')?.textContent).toBe('失')
  })

  it('icon_cached 书签走 /api/icon 代理路径', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }))
    vi.stubGlobal('fetch', fetch)
    const TestURL = class extends URL {}
    Object.assign(TestURL, { createObjectURL: () => 'blob:spotlight', revokeObjectURL: vi.fn() })
    vi.stubGlobal('URL', TestURL)
    const items = [bookmark({
      id: 15,
      title: '缓存图标',
      icon: 'https://example.com/icon.png',
      icon_cached: true,
      click_count: 1,
    })]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()

    await waitFor(() => {
      const option = screen.getAllByRole('option')[0]
      expect(option.querySelector('img')?.getAttribute('src')).toBe('blob:spotlight')
      expect(fetch.mock.calls[0]?.[0]).toMatch(/^\/api\/icon\/15\?v=/)
    })
  })

  it('输入即时过滤（无防抖延迟）', async () => {
    const items = [
      bookmark({ id: 1, title: 'GitHub', url: 'https://github.com' }),
      bookmark({ id: 2, title: 'Google', url: 'https://google.com' }),
    ]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await fireEvent.input(screen.getByRole('combobox'), { target: { value: 'git' } })
    await tick()
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0].textContent).toContain('GitHub')
  })

  it('结果上限 50 并显示「还有 N 条」', async () => {
    const items = Array.from({ length: 62 }, (_, i) => bookmark({ id: i + 1, title: `npm 包 ${i}`, url: `https://npm/${i}` }))
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await fireEvent.input(screen.getByRole('combobox'), { target: { value: 'npm' } })
    await tick()
    expect(screen.getAllByRole('option')).toHaveLength(50)
    expect(screen.getByText(/还有 12 条/)).toBeTruthy()
  })

  it('↑↓ 到端循环，aria-activedescendant 指向现存 option', async () => {
    const items = [
      bookmark({ id: 1, title: 'A', click_count: 3 }),
      bookmark({ id: 2, title: 'B', click_count: 2 }),
    ]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()
    const input = screen.getByRole('combobox')
    expect(input.getAttribute('aria-activedescendant')).toBe('spotlight-opt-0')

    await fireEvent.keyDown(input, { key: 'ArrowDown' })
    await tick()
    expect(input.getAttribute('aria-activedescendant')).toBe('spotlight-opt-1')

    await fireEvent.keyDown(input, { key: 'ArrowDown' }) // 到端循环回首项
    await tick()
    expect(input.getAttribute('aria-activedescendant')).toBe('spotlight-opt-0')

    await fireEvent.keyDown(input, { key: 'ArrowUp' }) // 首项再上循环到末项
    await tick()
    expect(input.getAttribute('aria-activedescendant')).toBe('spotlight-opt-1')
  })

  it('只有 combobox 可用时 Tab 与 Shift+Tab 不会离开 Spotlight', async () => {
    render(SearchSpotlight, { props: { open: true, categories } })
    const input = screen.getByRole('combobox')
    input.focus()

    const forwards = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    input.dispatchEvent(forwards)
    expect(forwards.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)

    const backwards = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    input.dispatchEvent(backwards)
    expect(backwards.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('新增书签按钮与 combobox 之间保留原生顺序并在 Spotlight 首尾循环焦点', async () => {
    authStore.setSession(session)
    render(SearchSpotlight, { props: { open: true, categories, onCreateBookmark: vi.fn() } })
    const input = screen.getByRole('combobox')
    await fireEvent.input(input, { target: { value: 'new.example' } })
    const addButton = screen.getByRole('button', { name: '新增书签' })

    input.focus()
    const forwardWithinDialog = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    input.dispatchEvent(forwardWithinDialog)
    expect(forwardWithinDialog.defaultPrevented).toBe(false)

    addButton.focus()
    const backwardWithinDialog = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    addButton.dispatchEvent(backwardWithinDialog)
    expect(backwardWithinDialog.defaultPrevented).toBe(false)

    input.focus()
    const wrapBackward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    input.dispatchEvent(wrapBackward)
    expect(wrapBackward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(addButton)

    const wrapForward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    addButton.dispatchEvent(wrapForward)
    expect(wrapForward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('方向键导航把当前高亮项滚入可视区', async () => {
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView')
    const items = [
      bookmark({ id: 1, title: 'A', click_count: 3 }),
      bookmark({ id: 2, title: 'B', click_count: 2 }),
    ]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories } })
    await tick()
    const input = screen.getByRole('combobox')

    await fireEvent.keyDown(input, { key: 'ArrowDown' })
    await tick()
    // 高亮已移到第 2 项，被滚入可视区的应是该项对应的 option 元素。
    const active = document.getElementById('spotlight-opt-1')
    expect(spy).toHaveBeenCalled()
    expect(spy.mock.instances).toContain(active)
  })

  it('Enter 打开高亮项：open_method=1 走新窗口并登记点击（只一次）', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const onClose = vi.fn()
    const items = [bookmark({ id: 7, title: 'Solo', url: 'https://solo.com', open_method: 1, click_count: 1 })]
    render(SearchSpotlight, { props: { open: true, bookmarks: items, categories, onClose } })
    await tick()

    await fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })

    expect(openSpy).toHaveBeenCalledTimes(1)
    expect(openSpy).toHaveBeenCalledWith('https://solo.com', '_blank', 'noopener,noreferrer')
    expect(publicStore.incrementClick).toHaveBeenCalledWith(7)
    expect(api.public.registerClick).toHaveBeenCalledWith(7)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('open_method=3 委托 onViewBookmark 并关闭，不新开窗口', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const onClose = vi.fn()
    const onViewBookmark = vi.fn()
    const returnFocusTo = document.createElement('button')
    document.body.appendChild(returnFocusTo)
    returnFocusTo.focus()
    const items = [bookmark({ id: 8, title: '弹层', url: 'https://modal.com', open_method: 3, click_count: 1 })]
    render(SearchSpotlight, { props: { open: true, returnFocusTo, bookmarks: items, categories, onClose, onViewBookmark } })
    await tick()

    await fireEvent.click(screen.getAllByRole('option')[0])
    await tick()

    expect(onViewBookmark).toHaveBeenCalledOnce()
    expect(onViewBookmark).toHaveBeenCalledWith(items[0], returnFocusTo)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(openSpy).not.toHaveBeenCalled()
    expect(publicStore.incrementClick).toHaveBeenCalledWith(8)
    returnFocusTo.remove()
  })

  it('原生 cancel 与遮罩点击都调用 onClose', async () => {
    const onClose = vi.fn()
    render(SearchSpotlight, { props: { open: true, bookmarks: [], categories, onClose } })
    const cancel = new Event('cancel', { cancelable: true })
    screen.getByRole('dialog', { name: '搜索书签' }).dispatchEvent(cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)

    await fireEvent.click(screen.getByLabelText('关闭搜索'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('登录后有效网址没有结果时显示新增书签，点击保留 URL 大小写', async () => {
    authStore.setSession(session)
    const onCreateBookmark = vi.fn()
    render(SearchSpotlight, { props: { open: true, categories, onCreateBookmark } })
    await fireEvent.input(screen.getByRole('combobox'), { target: { value: 'new.example/Case?q=Value' } })
    const add = screen.getByRole('button', { name: '新增书签' })
    expect(add.closest('[role="listbox"]')).toBeNull()
    await fireEvent.click(add)
    expect(onCreateBookmark).toHaveBeenCalledExactlyOnceWith('https://new.example/Case?q=Value')
    expect(api.public.registerClick).not.toHaveBeenCalled()
  })

  it('输入框 Enter 可新增，输入法确认和按钮 Enter 不会重复调用', async () => {
    authStore.setSession(session)
    const onCreateBookmark = vi.fn()
    render(SearchSpotlight, { props: { open: true, categories, onCreateBookmark } })
    const input = screen.getByRole('combobox')
    await fireEvent.input(input, { target: { value: 'https://new.example' } })
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(onCreateBookmark).not.toHaveBeenCalled()
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(onCreateBookmark).toHaveBeenCalledExactlyOnceWith('https://new.example')

    onCreateBookmark.mockClear()
    const button = screen.getByRole('button', { name: '新增书签' })
    await fireEvent.keyDown(button, { key: 'Enter' })
    expect(onCreateBookmark).not.toHaveBeenCalled()
    // jsdom 不合成原生按钮的 Enter click；真实浏览器回归覆盖键盘激活。
    await fireEvent.click(button)
    expect(onCreateBookmark).toHaveBeenCalledTimes(1)
  })

  it('Home 与 End 留给输入编辑，不移动结果高亮', async () => {
    authStore.setSession(session)
    const items = [
      bookmark({ id: 1, title: 'GitHub', url: 'https://github.com', click_count: 2 }),
      bookmark({ id: 2, title: 'GitLab', url: 'https://gitlab.com', click_count: 1 }),
    ]
    render(SearchSpotlight, { props: { open: true, categories, bookmarks: items, onCreateBookmark: vi.fn() } })
    const input = screen.getByRole('combobox')
    await fireEvent.input(input, { target: { value: 'git' } })
    await fireEvent.keyDown(input, { key: 'ArrowDown' })
    const activeOption = input.getAttribute('aria-activedescendant')

    expect(await fireEvent.keyDown(input, { key: 'Home' })).toBe(true)
    expect(input.getAttribute('aria-activedescendant')).toBe(activeOption)
    expect(await fireEvent.keyDown(input, { key: 'End', shiftKey: true })).toBe(true)
    expect(input.getAttribute('aria-activedescendant')).toBe(activeOption)
    expect(nativeDialog.showModal).toHaveBeenCalledOnce()
  })

  it('匿名、无回调、普通词和已有结果均不显示新增按钮，登出立即隐藏', async () => {
    const onCreateBookmark = vi.fn()
    const { rerender } = render(SearchSpotlight, {
      props: { open: true, categories, bookmarks: [bookmark({ id: 1, title: 'Saved', url: 'https://saved.example' })], onCreateBookmark },
    })
    const input = screen.getByRole('combobox')
    await fireEvent.input(input, { target: { value: 'new.example' } })
    expect(screen.queryByRole('button', { name: '新增书签' })).toBeNull()
    authStore.setSession(session)
    await tick()
    expect(screen.getByRole('button', { name: '新增书签' })).toBeTruthy()
    for (const value of ['普通关键词', 'javascript:alert(1)', 'saved.example']) {
      await fireEvent.input(input, { target: { value } })
      expect(screen.queryByRole('button', { name: '新增书签' })).toBeNull()
    }
    await fireEvent.input(input, { target: { value: 'new.example' } })
    authStore.setSession(null)
    await tick()
    expect(screen.queryByRole('button', { name: '新增书签' })).toBeNull()
    authStore.setSession(session)
    await rerender({ onCreateBookmark: undefined })
    expect(screen.queryByRole('button', { name: '新增书签' })).toBeNull()
  })
})
