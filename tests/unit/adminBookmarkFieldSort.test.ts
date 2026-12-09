import { describe, expect, it } from 'vitest'
import { compareAdminBookmarkField, cycleAdminBookmarkSort, sortAdminBookmarks } from '../../src/lib/adminListState'
import type { AdminBookmarkSummary, AdminCategorySummary } from '../../src/lib/appData'

const bookmarks = [
  { id: 1, category_id: 1, title: 'B', url: 'https://www.example.com/z', open_method: 'new_tab' as const },
  { id: 2, category_id: 1, title: 'A', url: 'https://example.com/a', open_method: 'same_tab' as const },
  { id: 3, category_id: 1, title: 'C', url: 'https://api.example.com/a', open_method: 'modal' as const },
]

describe('admin bookmark field sort', () => {
  it('cycles asc, desc and none and switches fields from asc', () => {
    expect(cycleAdminBookmarkSort({ field: null, direction: null }, 'title')).toEqual({ field: 'title', direction: 'asc' })
    expect(cycleAdminBookmarkSort({ field: 'title', direction: 'asc' }, 'title')).toEqual({ field: 'title', direction: 'desc' })
    expect(cycleAdminBookmarkSort({ field: 'title', direction: 'desc' }, 'title')).toEqual({ field: null, direction: null })
    expect(cycleAdminBookmarkSort({ field: 'title', direction: 'desc' }, 'url')).toEqual({ field: 'url', direction: 'asc' })
  })

  it('sorts hosts from right to left and preserves same-host path order', () => {
    expect(sortAdminBookmarks(bookmarks, { field: 'url', direction: 'asc' }).map((item) => item.id)).toEqual([2, 3, 1])
    const sameHost = [
      { ...bookmarks[0], id: 10, url: 'https://example.com/z' },
      { ...bookmarks[0], id: 11, url: 'https://example.com/a' },
    ]
    expect(sortAdminBookmarks(sameHost, { field: 'url', direction: 'asc' }).map((item) => item.id)).toEqual([10, 11])
  })

  it('keeps invalid URLs last in both directions, including stable invalid and same-host rows', () => {
    const rows = [
      { ...bookmarks[0], id: 10, url: 'invalid' },
      { ...bookmarks[0], id: 11, url: 'https://192.0.2.2/z' },
      { ...bookmarks[0], id: 12, url: 'https://192.0.2.10/a' },
      { ...bookmarks[0], id: 13, url: 'https://192.0.2.2/a' },
      { ...bookmarks[0], id: 14, url: '' },
    ]
    expect(sortAdminBookmarks(rows, { field: 'url', direction: 'asc' }).map(row => row.id)).toEqual([11, 13, 12, 10, 14])
    expect(sortAdminBookmarks(rows, { field: 'url', direction: 'desc' }).map(row => row.id)).toEqual([12, 11, 13, 10, 14])
    expect(rows.map(row => row.id)).toEqual([10, 11, 12, 13, 14])
  })

  it('retains locale comparison, category paths, exact id keys and unknown-category fallback', () => {
    const categories: AdminCategorySummary[] = [
      { id: '1', parent_id: null, title: '工具' },
      { id: 2, parent_id: 1, title: '开发' },
      { id: 3, parent_id: null, title: '' },
    ]
    const rows: AdminBookmarkSummary[] = [
      { ...bookmarks[0], id: 10, category_id: 2, title: 'é' },
      { ...bookmarks[0], id: 11, category_id: '1', title: 'E' },
      { ...bookmarks[0], id: 12, category_id: 1, title: 'e' },
      { ...bookmarks[0], id: 13, category_id: 3, title: '' },
      { ...bookmarks[0], id: 14, category_id: 'missing', title: '中文' },
    ]
    const paths = new Map<string | number, string>([['1', '工具'], [2, '工具 / 开发'], [3, '']])
    for (const direction of ['asc', 'desc'] as const) {
      const sign = direction === 'asc' ? 1 : -1
      const expected = [...rows].sort((a, b) => (paths.get(a.category_id) ?? '未分类')
        .localeCompare(paths.get(b.category_id) ?? '未分类', 'zh-CN') * sign)
      expect(sortAdminBookmarks(rows, { field: 'category', direction }, categories)).toEqual(expected)
      const expectedTitles = [...rows].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN', { sensitivity: 'base' }) * sign)
      expect(sortAdminBookmarks(rows, { field: 'title', direction })).toEqual(expectedTitles)
    }
    expect(compareAdminBookmarkField(rows[0], rows[1], 'category', categories))
      .toBe('工具 / 开发'.localeCompare('工具', 'zh-CN'))
  })

  it('preserves unselected sort identity and the three open-method ranks', () => {
    expect(sortAdminBookmarks(bookmarks, { field: null, direction: 'asc' })).toBe(bookmarks)
    expect(sortAdminBookmarks(bookmarks, { field: 'title', direction: null })).toBe(bookmarks)
    const rows: AdminBookmarkSummary[] = [...bookmarks, { ...bookmarks[0], id: 4, open_method: undefined }]
    expect(sortAdminBookmarks(rows, { field: 'open_method', direction: 'asc' }).map(row => row.id)).toEqual([1, 4, 2, 3])
    expect(sortAdminBookmarks(rows, { field: 'open_method', direction: 'desc' }).map(row => row.id)).toEqual([3, 2, 1, 4])
  })

  it('builds category labels once per sort instead of once per comparison', () => {
    let titleReads = 0
    const categories = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1, parent_id: null,
      get title() { titleReads += 1; return `Category ${index}` },
    }))
    const rows = Array.from({ length: 240 }, (_, index) => ({ ...bookmarks[0], id: index + 1, category_id: (index * 7) % 12 + 1 }))
    expect(sortAdminBookmarks(rows, { field: 'category', direction: 'asc' }, categories)).toHaveLength(rows.length)
    expect(titleReads).toBe(categories.length)
  })

  it('reads each URL only once for the complete host sort', () => {
    let urlReads = 0
    const rows = Array.from({ length: 120 }, (_, index) => ({
      ...bookmarks[0], id: index + 1,
      get url() { urlReads += 1; return `https://s${(index * 17) % 29}.example.test/${index}` },
    }))
    expect(sortAdminBookmarks(rows, { field: 'url', direction: 'asc' })).toHaveLength(rows.length)
    expect(urlReads).toBe(rows.length)
  })
})
