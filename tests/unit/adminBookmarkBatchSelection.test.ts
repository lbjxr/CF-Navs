// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import BookmarkListPanel from '../../src/components/admin/BookmarkListPanel.svelte'
import { getAdminSelectedPageCount } from '../../src/lib/adminListState'
import type { AdminBookmarkSummary, AdminCategorySummary } from '../../src/lib/appData'

afterEach(cleanup)

describe('selected bookmark page count', () => {
  it('counts visible pages once and keeps selections outside the current filter', () => {
    const items = Array.from({ length: 25 }, (_, index) => ({ id: index % 2 ? String(index + 1) : index + 1 }))
    const selected = new Set([1, 2, 11, 25, 99])
    expect(getAdminSelectedPageCount(items, selected)).toBe(3)
    expect(getAdminSelectedPageCount(items.slice(10, 20), selected)).toBe(1)
    expect(getAdminSelectedPageCount(items, new Set())).toBe(0)
    expect(getAdminSelectedPageCount([], selected)).toBe(0)
    expect([...selected]).toEqual([1, 2, 11, 25, 99])
  })

  it('uses the first numeric id occurrence, matching the previous selection semantics', () => {
    const items = [{ id: '1' }, { id: 2 }, { id: 3 }, { id: 1 }, { id: 'invalid' }]
    expect(getAdminSelectedPageCount(items, new Set([1]), 2)).toBe(1)
    expect(getAdminSelectedPageCount(items, new Set([1, 3]), 2)).toBe(2)
    expect(getAdminSelectedPageCount(items, new Set([Number.NaN]), 2)).toBe(0)
  })
})

describe('bookmark panel selection after filtering and data replacement', () => {
  const categories: AdminCategorySummary[] = [{ id: 1, parent_id: null, title: 'Tools' }]
  const bookmarks: AdminBookmarkSummary[] = Array.from({ length: 23 }, (_, index) => ({
    id: index % 2 ? String(index + 1) : index + 1, category_id: 1, title: `Entry ${index + 1}`,
    url: `https://entry${index + 1}.example.test`, sort: index,
  }))

  it('keeps cross-page selections through search and removes only deleted ids', async () => {
    const view = render(BookmarkListPanel, { props: { isAuthenticated: true, categories, bookmarks } })
    await fireEvent.click(screen.getByRole('checkbox', { name: '选择书签 Entry 1' }))
    await fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await fireEvent.click(screen.getByRole('checkbox', { name: '选择书签 Entry 11' }))
    expect(screen.getByRole('toolbar', { name: '批量书签操作' }).textContent).toContain('已选 2 项（跨 2 页）')

    await fireEvent.input(screen.getByRole('textbox', { name: '搜索书签' }), { target: { value: 'entry23.example.test' } })
    expect(screen.getByRole('toolbar', { name: '批量书签操作' }).textContent).toContain('已选 2 项（当前筛选外仍保留）')
    await fireEvent.input(screen.getByRole('textbox', { name: '搜索书签' }), { target: { value: 'entry11.example.test' } })
    expect(screen.getByRole('toolbar', { name: '批量书签操作' }).textContent).toContain('已选 2 项（跨 1 页）')
    await fireEvent.click(screen.getByRole('checkbox', { name: '全选当前页' }))
    expect(screen.getByRole('toolbar', { name: '批量书签操作' }).textContent).toContain('已选 1 项（当前筛选外仍保留）')

    await fireEvent.input(screen.getByRole('textbox', { name: '搜索书签' }), { target: { value: '' } })
    expect((screen.getByRole('checkbox', { name: '选择书签 Entry 1' }) as HTMLInputElement).checked).toBe(true)
    await view.rerender({ bookmarks: bookmarks.filter(bookmark => Number(bookmark.id) !== 1) })
    expect(screen.queryByRole('toolbar', { name: '批量书签操作' })).toBeNull()
  })

  it('updates category path labels when categories change without changing bookmark rows', async () => {
    const tree: AdminCategorySummary[] = [...categories, { id: '2', parent_id: 1, title: 'Child' }]
    const rows = [{ ...bookmarks[0], category_id: '2' }]
    const view = render(BookmarkListPanel, { props: { categories: tree, bookmarks: rows } })
    expect(document.querySelector('.admin-cat-cell')?.textContent).toBe('Tools / Child')
    await view.rerender({ categories: [{ ...tree[0], title: 'Renamed' }, tree[1]] })
    expect(document.querySelector('.admin-cat-cell')?.textContent).toBe('Renamed / Child')
  })
})
