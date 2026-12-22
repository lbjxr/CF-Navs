import type { AdminBookmarkSummary, AdminCategorySummary } from './appData'
import { buildCategoryTreeOptions, type CategoryTreeOption } from './categorySelect'
import { DEFAULT_PAGE_SIZE, clampPage, pageCount, pageEnd, pageStart, slicePage } from './pagination'
import { reorderByIds } from './reorder'

type AdminSortableItem = {
  id: string | number
}

export type AdminListPage<T> = {
  page: number
  totalPages: number
  items: T[]
  start: number
  end: number
  total: number
}

export function getAdminCategoryTitle(
  categories: AdminCategorySummary[],
  categoryId: string | number,
  fallback = '未分类',
): string {
  return getAdminCategoryPathMap(categories).get(categoryId) ?? fallback
}

export function getAdminCategoryPathMap(categories: AdminCategorySummary[]): Map<string | number, string> {
  const byId = new Map(categories.map((category) => [Number(category.id), category]))
  return new Map(categories.map((category) => {
    const parent = category.parent_id == null ? null : byId.get(Number(category.parent_id))
    return [category.id, parent ? `${parent.title} / ${category.title}` : category.title]
  }))
}

export function getAdminCategoryBookmarkCount(
  category: AdminCategorySummary,
  bookmarks: AdminBookmarkSummary[],
): number {
  return category.bookmarkCount ?? bookmarks.filter((bookmark) => bookmark.category_id === category.id).length
}

export function filterAdminBookmarks(
  bookmarks: AdminBookmarkSummary[],
  categories: AdminCategorySummary[],
  search: string,
): AdminBookmarkSummary[] {
  const normalizedSearch = search.trim().toLowerCase()
  if (!normalizedSearch) return bookmarks

  const categoryTitleById = new Map(
    [...getAdminCategoryPathMap(categories)].map(([id, path]) => [id, path.toLowerCase()]),
  )

  return bookmarks.filter((bookmark) => {
    const categoryTitle = categoryTitleById.get(bookmark.category_id) ?? ''
    return (
      bookmark.title.toLowerCase().includes(normalizedSearch) ||
      bookmark.url.toLowerCase().includes(normalizedSearch) ||
      categoryTitle.includes(normalizedSearch)
    )
  })
}

export function filterAdminCategories(
  categories: AdminCategorySummary[],
  search: string,
): AdminCategorySummary[] {
  const normalizedSearch = search.trim().toLowerCase()
  if (!normalizedSearch) return categories
  return categories.filter((category) => category.title.toLowerCase().includes(normalizedSearch))
}

export type AdminCategoryGroup = {
  root: AdminCategorySummary
  children: AdminCategorySummary[]
}

function compareAdminCategories(a: AdminCategorySummary, b: AdminCategorySummary): number {
  return Number(a.sort ?? 0) - Number(b.sort ?? 0) || Number(a.id) - Number(b.id)
}

export function buildAdminCategoryGroups(categories: AdminCategorySummary[]): AdminCategoryGroup[] {
  const roots = categories
    .filter((category) => category.parent_id == null)
    .sort(compareAdminCategories)
  const childrenByParent = new Map<number, AdminCategorySummary[]>()

  for (const category of categories) {
    if (category.parent_id == null) continue
    const parentId = Number(category.parent_id)
    const children = childrenByParent.get(parentId) ?? []
    children.push(category)
    childrenByParent.set(parentId, children)
  }

  return roots.map((root) => ({
    root,
    children: (childrenByParent.get(Number(root.id)) ?? []).sort(compareAdminCategories),
  }))
}

export function filterAdminCategoryGroups(
  groups: AdminCategoryGroup[],
  search: string,
): AdminCategoryGroup[] {
  const normalizedSearch = search.trim().toLowerCase()
  if (!normalizedSearch) return groups

  return groups.flatMap((group) => {
    if (group.root.title.toLowerCase().includes(normalizedSearch)) return [group]
    const children = group.children.filter((child) => child.title.toLowerCase().includes(normalizedSearch))
    return children.length > 0 ? [{ root: group.root, children }] : []
  })
}

export function flattenAdminCategoryGroups(groups: AdminCategoryGroup[]): AdminCategorySummary[] {
  return groups.flatMap((group) => [group.root, ...group.children])
}

/** 判定所需的最小形状：后台面板传 `AdminCategorySummary`，首页/Spotlight 传 `PublicCategory`。 */
type CategoryPrivacyLike = {
  id: string | number
  parent_id: string | number | null
  is_private?: boolean | number
}

/**
 * 分类对匿名访客的可见性，与服务端 worker/lib/db/aggregates.ts 的 getPublicCategoryIds 口径一致。
 * 私密分类本身、任何私密分类的后代、缺失父级或循环分类都不可见。
 */
function collectCategoryVisibility(categories: CategoryPrivacyLike[]): { visible: Set<number>; hidden: Set<number> } {
  const byId = new Map(categories.map((category) => [Number(category.id), category]))
  const visible = new Set<number>()
  const hidden = new Set<number>()

  for (const category of categories) {
    const visited = new Set<number>()
    let current: CategoryPrivacyLike | undefined = category
    let isHidden = false
    let reachedRoot = false

    while (current) {
      const currentId = Number(current.id)
      if (visited.has(currentId)) {
        isHidden = true
        break
      }
      visited.add(currentId)
      if (current.is_private === true || current.is_private === 1) {
        isHidden = true
        break
      }
      if (current.parent_id == null) {
        reachedRoot = true
        break
      }
      current = byId.get(Number(current.parent_id))
    }

    if (!reachedRoot) isHidden = true
    if (isHidden) hidden.add(Number(category.id))
    else visible.add(Number(category.id))
  }

  return { visible, hidden }
}

/**
 * 后台列表用：对匿名访客隐藏的分类 id。
 *
 * 站点整体不公开（public_mode=false）时全部分类都要带授权 key：服务端此时对匿名
 * 请求一律返回无身份兜底，管理员若拿不到真实图标，前后台会看到一片兜底图。
 */
export function getHiddenCategoryIds(categories: CategoryPrivacyLike[], siteVisibleToAnonymous = true): Set<number> {
  if (!siteVisibleToAnonymous) {
    return new Set(categories.map((category) => Number(category.id)))
  }
  return collectCategoryVisibility(categories).hidden
}

/**
 * 首页/Spotlight 用：对匿名访客可见的分类 id。
 *
 * 站点整体不公开时返回空集：没有任何对象对匿名访客可见，调用方据此一律带上授权 key。
 */
export function getPublicCategoryIds(categories: CategoryPrivacyLike[], siteVisibleToAnonymous = true): Set<number> {
  if (!siteVisibleToAnonymous) return new Set()
  return collectCategoryVisibility(categories).visible
}

/**
 * 书签自身私密，或所属分类对匿名访客不可见时，图标必须使用授权 key。
 *
 * 站点整体不公开（public_mode=false）时同样需要 key：服务端此时对匿名请求一律
 * 返回无身份兜底，前端若只按「对象是否可见」判定，公开对象的图标就会在管理员
 * 自己的页面上退化成兜底图。两处口径必须一致。
 */
export function isBookmarkIconAccessRequired(
  bookmark: { is_private?: boolean | number },
  categoryVisibleToAnonymous: boolean,
): boolean {
  if (bookmark.is_private === true || bookmark.is_private === 1) return true
  return !categoryVisibleToAnonymous
}

/**
 * 构造批量移动的目标分类树。
 *
 * 服务端只校验「目标分类存在」（`worker/lib/db/bookmarks.ts`），因此不存在需要禁用的非法目标。
 * 唯一需要提前告知的后果是：把公开书签移进私密（或私密祖先下的）分类，会让它从公开首页消失。
 * 这类目标仍然可选，只逐项附上 `notice`。
 */
export function getAdminBookmarkCategoryOptions(
  categories: AdminCategorySummary[],
  selectedBookmarks: AdminBookmarkSummary[] = [],
): CategoryTreeOption[] {
  const options = buildCategoryTreeOptions(categories)
  if (selectedBookmarks.length === 0) return options

  const hidden = getHiddenCategoryIds(categories)
  if (hidden.size === 0) return options

  // 只统计「当前真的对匿名访客可见」的公开书签：已经躺在私密分类里的书签，
  // 换到另一个私密分类是「保持隐藏」，不是「移入后隐藏」，不能计入提示。
  const publicCount = selectedBookmarks.filter((bookmark) => (
    bookmark.is_private !== true && !hidden.has(Number(bookmark.category_id))
  )).length
  if (publicCount === 0) return options

  const notice = `移入后会从公开首页隐藏 ${publicCount} 个公开书签`
  const annotate = (option: CategoryTreeOption): CategoryTreeOption => ({
    ...option,
    ...(hidden.has(Number(option.id)) ? { notice } : {}),
    children: option.children.map(annotate),
  })

  return options.map(annotate)
}

/**
 * 批量移动的默认目标：选中书签里出现次数最多的分类（`GITHUB_ISSUES_REQUIREMENTS.md` R-05 的「多数书签所在分类」）。
 * 并列时取后台排序最靠前的分类，保证同一选择集每次都落在同一个默认值上。
 * 取值范围就是分类树里实际可选的分类：已删除、或挂在不存在父分类下的 `category_id` 不参与统计；
 * 没有任何有效候选（空选、目标已删除）时回落到排序最靠前的分类。
 */
export function pickMajorityCategoryId(
  selectedBookmarks: AdminBookmarkSummary[],
  categories: AdminCategorySummary[],
): number | null {
  const ordered = flattenAdminCategoryGroups(buildAdminCategoryGroups(categories))
  if (ordered.length === 0) return null

  const counts = new Map<number, number>()
  for (const bookmark of selectedBookmarks) {
    const categoryId = Number(bookmark.category_id)
    if (!Number.isFinite(categoryId)) continue
    counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1)
  }

  let majorityId = Number(ordered[0].id)
  let majorityCount = 0
  for (const category of ordered) {
    const count = counts.get(Number(category.id)) ?? 0
    if (count > majorityCount) {
      majorityId = Number(category.id)
      majorityCount = count
    }
  }

  return majorityId
}

export function createAdminListPage<T>(
  items: T[],
  requestedPage: number,
  pageSize = DEFAULT_PAGE_SIZE,
): AdminListPage<T> {
  const total = items.length
  const totalPages = pageCount(total, pageSize)
  const page = clampPage(requestedPage, totalPages)

  return {
    page,
    totalPages,
    items: slicePage(items, page, pageSize),
    start: pageStart(page, total, pageSize),
    end: pageEnd(page, total, pageSize),
    total,
  }
}

export function getAdminListTotalPages(total: number, pageSize = DEFAULT_PAGE_SIZE): number {
  return pageCount(total, pageSize)
}

export function clampAdminListPage(page: number, totalPages: number): number {
  return clampPage(page, totalPages)
}

export function createAdminSortDraft<T>(items: T[]): T[] {
  return [...items]
}

export function reorderAdminSortDraft<T extends AdminSortableItem>(
  items: T[],
  orderedIds: Array<string | number>,
): T[] {
  return reorderByIds(items, orderedIds)
}

export function getAdminSortIds<T extends AdminSortableItem>(items: T[]): Array<string | number> {
  return items.map((item) => item.id)
}

/** Count the first visible occurrence of each selected id; filtered-out selections remain selected. */
export function getAdminSelectedPageCount(
  items: AdminSortableItem[],
  selectedIds: ReadonlySet<number>,
  pageSize = DEFAULT_PAGE_SIZE,
): number {
  const pages = new Set<number>()
  const remaining = new Set(selectedIds)
  for (let index = 0; index < items.length && remaining.size > 0; index++) {
    const id = Number(items[index].id)
    if (!Number.isNaN(id) && remaining.delete(id)) pages.add(Math.floor(index / pageSize) + 1)
  }
  return pages.size
}

export type AdminBookmarkSortField = 'title' | 'category' | 'url' | 'open_method'
export type AdminBookmarkSortDirection = 'asc' | 'desc' | null

export interface AdminBookmarkSortState {
  field: AdminBookmarkSortField | null
  direction: AdminBookmarkSortDirection
}

export function cycleAdminBookmarkSort(state: AdminBookmarkSortState, field: AdminBookmarkSortField): AdminBookmarkSortState {
  if (state.field !== field) return { field, direction: 'asc' }
  if (state.direction === 'asc') return { field, direction: 'desc' }
  return { field: null, direction: null }
}

function hostKey(url: string): { valid: boolean; parts: string[]; port: number } {
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    if (!hostname) return { valid: false, parts: [], port: -1 }
    if (/^\d+(?:\.\d+){3}$/.test(hostname)) {
      return { valid: true, parts: hostname.split('.').map((part) => part.padStart(3, '0')), port: parsed.port ? Number(parsed.port) : -1 }
    }
    if (hostname.includes(':')) return { valid: true, parts: [hostname], port: parsed.port ? Number(parsed.port) : -1 }
    return { valid: true, parts: hostname.split('.').reverse(), port: parsed.port ? Number(parsed.port) : -1 }
  } catch {
    return { valid: false, parts: [], port: -1 }
  }
}

function compareHost(a: ReturnType<typeof hostKey>, b: ReturnType<typeof hostKey>): number {
  if (a.valid !== b.valid) return a.valid ? -1 : 1
  if (!a.valid) return 0
  if (a.parts.length !== b.parts.length) {
    const shared = Math.min(a.parts.length, b.parts.length)
    for (let i = 0; i < shared; i += 1) {
      const result = a.parts[i].localeCompare(b.parts[i])
      if (result) return result
    }
    return a.parts.length - b.parts.length
  }
  for (let i = 0; i < a.parts.length; i += 1) {
    const result = a.parts[i].localeCompare(b.parts[i])
    if (result) return result
  }
  return a.port - b.port
}

function createAdminBookmarkFieldComparator(
  field: AdminBookmarkSortField,
  categories: AdminCategorySummary[],
  direction = 1,
  bookmarks: AdminBookmarkSummary[] = [],
): (a: AdminBookmarkSummary, b: AdminBookmarkSummary) => number {
  if (field === 'url') {
    const keys = new Map(bookmarks.map((bookmark) => [bookmark, hostKey(bookmark.url)]))
    return (a, b) => {
      const left = keys.get(a) ?? hostKey(a.url)
      const right = keys.get(b) ?? hostKey(b.url)
      // Invalid URLs stay last in both directions, matching the existing table contract.
      if (left.valid !== right.valid) return left.valid ? -1 : 1
      return compareHost(left, right) * direction
    }
  }
  if (field === 'open_method') return (a, b) => (Number(a.open_method === 'same_tab' ? 2 : a.open_method === 'modal' ? 3 : 1) - Number(b.open_method === 'same_tab' ? 2 : b.open_method === 'modal' ? 3 : 1)) * direction
  const compareText = new Intl.Collator('zh-CN', field === 'title' ? { sensitivity: 'base' } : undefined).compare
  if (field === 'category') {
    const titles = getAdminCategoryPathMap(categories)
    return (a, b) => compareText(titles.get(a.category_id) ?? '未分类', titles.get(b.category_id) ?? '未分类') * direction
  }
  return (a, b) => compareText(a.title, b.title) * direction
}

export function compareAdminBookmarkField(
  a: AdminBookmarkSummary,
  b: AdminBookmarkSummary,
  field: AdminBookmarkSortField,
  categories: AdminCategorySummary[] = [],
): number {
  return createAdminBookmarkFieldComparator(field, categories)(a, b)
}

export function sortAdminBookmarks(
  bookmarks: AdminBookmarkSummary[],
  state: AdminBookmarkSortState,
  categories: AdminCategorySummary[] = [],
): AdminBookmarkSummary[] {
  if (!state.field || !state.direction) return bookmarks
  const compare = createAdminBookmarkFieldComparator(state.field, categories, state.direction === 'asc' ? 1 : -1, bookmarks)
  // Supported runtimes have stable Array.sort; only the copy is needed to protect the caller's order.
  return [...bookmarks].sort(compare)
}
