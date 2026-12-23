import { describe, expect, it, vi } from 'vitest'
import { mergeImportData } from '../../worker/lib/db/importMerge'

const bookmark = (id: number, categoryId: number, title: string) => ({
  id,
  category_id: categoryId,
  title,
  url: `https://${title.toLowerCase()}.test`,
  icon: null,
  icon_source: null,
  icon_background_color: null,
  icon_blob: null,
  description: null,
  description_mode: null,
  open_method: 1 as const,
  sort: 0,
  created_at: 1,
})

describe('merge import data', () => {
  it('matches normalized full paths and remaps parents and bookmarks', () => {
    const result = mergeImportData({
      categories: [
        { id: 4, parent_id: null, title: ' Work ', icon: 'x', sort: 0, created_at: 1 },
        { id: 5, parent_id: null, title: 'Personal', icon: null, sort: 1, created_at: 1 },
        { id: 6, parent_id: 4, title: 'Frontend', icon: null, sort: 0, created_at: 1 },
        { id: 7, parent_id: 5, title: 'Frontend', icon: null, sort: 0, created_at: 1 },
      ],
      bookmarkMaxId: 0,
      bookmarkMaxSortByCategory: [{ category_id: 6, max_sort: 0 }],
    }, {
      categories: [
        { id: 1, parent_id: null, title: 'work', icon: null, sort: 0, created_at: 1 },
        { id: 2, parent_id: null, title: 'New Root', icon: null, sort: 1, created_at: 1 },
        { id: 3, parent_id: 1, title: 'Frontend', icon: null, sort: 0, created_at: 1 },
        { id: 8, parent_id: 2, title: 'Frontend', icon: null, sort: 0, created_at: 1 },
      ],
      bookmarks: [bookmark(1, 3, 'ExistingPath'), bookmark(2, 8, 'NewPath')],
      settings: { site_title: 'Imported' },
    })

    expect(result.reusedCategories).toBe(2)
    expect(result.createdCategories).toBe(2)
    expect(result.payload.categories).toEqual([
      { id: 8, parent_id: null, title: 'New Root', icon: null, sort: 2, created_at: 1 },
      { id: 9, parent_id: 8, title: 'Frontend', icon: null, sort: 0, created_at: 1 },
    ])
    expect(result.payload.bookmarks.map((item) => [item.id, item.category_id, item.title])).toEqual([
      [1, 6, 'ExistingPath'],
      [2, 9, 'NewPath'],
    ])
  })

  it('processes sorted roots before sorted children and keeps incoming bookmark order', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(123456)
    try {
      const current = {
        categories: [
          { id: 10, parent_id: null, title: ' Root ', icon: 'original', sort: 3, created_at: 1 },
          { id: 11, parent_id: 10, title: 'Existing Child', icon: null, sort: 6, created_at: 1 },
        ],
        bookmarkMaxId: 20,
        bookmarkMaxSortByCategory: [{ category_id: 10, max_sort: 0 }],
      }
      const incoming = {
        categories: [
          { id: 4, parent_id: 9, title: 'existing child', icon: 'ignored', sort: 0, created_at: 1 },
          { id: 3, parent_id: 2, title: 'Later Child', icon: null, sort: 2, created_at: 0 },
          { id: 2, parent_id: null, title: 'Another Root', icon: null, sort: 1, created_at: 0 },
          { id: 5, parent_id: 2, title: 'First Child', icon: null, sort: 0, created_at: 1 },
          { id: 1, parent_id: null, title: 'New Root', icon: null, sort: 2, created_at: 1 },
          { id: 9, parent_id: null, title: 'root', icon: 'ignored', sort: 3, created_at: 1 },
          { id: 6, parent_id: 99, title: 'Missing Parent', icon: null, sort: 0, created_at: 1 },
        ],
        bookmarks: [bookmark(1, 3, 'ChildFirst'), bookmark(2, 2, 'RootSecond'), bookmark(3, 6, 'Missing')],
      }
      for (const rows of [current.categories, incoming.categories, incoming.bookmarks]) {
        rows.forEach(Object.freeze)
        Object.freeze(rows)
      }

      const result = mergeImportData(current, incoming)
      expect(result.createdCategories).toBe(4)
      expect(result.reusedCategories).toBe(2)
      expect(result.skippedBookmarks).toBe(1)
      expect(result.payload.categories).toEqual([
        { ...incoming.categories[2], id: 12, sort: 4, created_at: 123456 },
        { ...incoming.categories[4], id: 13, sort: 5 },
        { ...incoming.categories[3], id: 14, parent_id: 12 },
        { ...incoming.categories[1], id: 15, parent_id: 12, sort: 1, created_at: 123456 },
      ])
      expect(result.payload.bookmarks).toMatchObject([
        { id: 21, category_id: 15, title: 'ChildFirst', sort: 0 },
        { id: 22, category_id: 12, title: 'RootSecond', sort: 0 },
      ])
    } finally {
      clock.mockRestore()
    }
  })

  it.each([
    { sorts: [-5, -2], next: 0 },
    { sorts: [8, 3], next: 9 },
    { sorts: [Number.NaN, 3], next: Number.NaN },
    { sorts: [Number.POSITIVE_INFINITY, 3], next: Number.POSITIVE_INFINITY },
    { sorts: [Number.NEGATIVE_INFINITY, -5], next: 0 },
  ])('retains Math.max sort behavior for $sorts', ({ sorts, next }) => {
    const current = {
      categories: [{ id: 1, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 1 }],
      bookmarkMaxId: 99,
      bookmarkMaxSortByCategory: [{ category_id: 1, max_sort: Math.max(...sorts) }],
    }
    const result = mergeImportData(current, {
      categories: [{ id: 8, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 1 }],
      bookmarks: [bookmark(1, 8, 'First'), bookmark(2, 8, 'Second')],
    })
    expect(result.payload.bookmarks.map((item) => item.sort)).toEqual([next, next + 1])
    expect(result.payload.bookmarks.map((item) => item.id)).toEqual([100, 101])
  })

  it('merges existing bookmark sets beyond the function argument limit', () => {
    const count = 150_000
    const categories = [{ id: 1, parent_id: null, title: 'Root', icon: null, sort: 0, created_at: 1 }]
    const result = mergeImportData({
      categories,
      bookmarkMaxId: count,
      bookmarkMaxSortByCategory: [{ category_id: 1, max_sort: count - 1 }],
    }, { categories, bookmarks: [bookmark(1, 1, 'New')] })
    expect(result.payload.bookmarks).toHaveLength(1)
    expect(result.payload.bookmarks[0]).toMatchObject({ id: count + 1, category_id: 1, sort: count })
  })
})
