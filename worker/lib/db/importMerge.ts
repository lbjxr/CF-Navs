import type { Bookmark, Category, ImportReq } from '../../../shared/types'

export interface MergeResult {
  payload: Pick<ImportReq, 'categories' | 'bookmarks'>
  createdCategories: number
  reusedCategories: number
  skippedBookmarks: number
}

function normalizedTitle(value: string): string {
  return value.trim().toLowerCase()
}

function categoryPathKey(parentId: number | null, title: string): string {
  return `${parentId == null ? 'root' : `child:${parentId}`}:${normalizedTitle(title)}`
}

export function mergeImportData(
  current: {
    categories: Category[]
    bookmarkMaxId: number
    categoryMaxId?: number
    bookmarkMaxSortByCategory: Array<{ category_id: number; max_sort: number }>
  },
  incoming: Pick<ImportReq, 'categories' | 'bookmarks' | 'settings'>,
): MergeResult {
  const categories: Category[] = []
  const bookmarks: Bookmark[] = []
  const byPath = new Map(current.categories.map((category) => [categoryPathKey(category.parent_id, category.title), category]))
  const categoryMap = new Map<number, Category>()
  const nextSortByParent = new Map<string, number>()
  let nextCategoryId = current.categoryMaxId ?? 0
  let nextBookmarkId = current.bookmarkMaxId + 1
  let createdCategories = 0
  let reusedCategories = 0
  let skippedBookmarks = 0
  const now = Date.now()

  for (const category of current.categories) {
    nextCategoryId = Math.max(nextCategoryId, category.id)
    const scope = String(category.parent_id ?? 'root')
    nextSortByParent.set(scope, Math.max(nextSortByParent.get(scope) ?? -1, category.sort))
  }
  nextCategoryId += 1

  const incomingRoots = incoming.categories
    .filter((category) => category.parent_id == null)
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
  const incomingChildren = incoming.categories
    .filter((category) => category.parent_id != null)
    .sort((a, b) => (a.parent_id ?? 0) - (b.parent_id ?? 0) || a.sort - b.sort || a.id - b.id)

  for (const incomingCategory of [...incomingRoots, ...incomingChildren]) {
    const parent = incomingCategory.parent_id == null ? null : categoryMap.get(incomingCategory.parent_id)
    if (incomingCategory.parent_id != null && !parent) continue
    const parentId = parent?.id ?? null
    const key = categoryPathKey(parentId, incomingCategory.title)
    const existing = byPath.get(key)
    if (existing) {
      categoryMap.set(incomingCategory.id, existing)
      reusedCategories += 1
      continue
    }

    const scope = String(parentId ?? 'root')
    const sort = (nextSortByParent.get(scope) ?? -1) + 1
    nextSortByParent.set(scope, sort)
    const category: Category = {
      ...incomingCategory,
      id: nextCategoryId++,
      parent_id: parentId,
      sort,
      created_at: incomingCategory.created_at || now,
    }
    categories.push(category)
    byPath.set(key, category)
    categoryMap.set(incomingCategory.id, category)
    createdCategories += 1
  }

  // Existing bookmark metadata is aggregated in D1; no existing icon blobs enter Worker memory.
  const nextSortByCategory = new Map(current.categories.map((category) => [category.id, -1]))
  for (const bookmark of current.bookmarkMaxSortByCategory) {
    if (!Number.isNaN(bookmark.category_id) && nextSortByCategory.has(bookmark.category_id)) {
      nextSortByCategory.set(bookmark.category_id, Math.max(nextSortByCategory.get(bookmark.category_id)!, bookmark.max_sort))
    }
  }

  for (const incomingBookmark of incoming.bookmarks) {
    const category = categoryMap.get(incomingBookmark.category_id)
    if (!category) {
      skippedBookmarks += 1
      continue
    }
    const sort = (nextSortByCategory.get(category.id) ?? -1) + 1
    nextSortByCategory.set(category.id, sort)
    const bookmark: Bookmark = {
      ...incomingBookmark,
      id: nextBookmarkId++,
      category_id: category.id,
      sort,
      created_at: incomingBookmark.created_at || now,
    }
    bookmarks.push(bookmark)
  }

  return {
    payload: { categories, bookmarks },
    createdCategories,
    reusedCategories,
    skippedBookmarks,
  }
}
