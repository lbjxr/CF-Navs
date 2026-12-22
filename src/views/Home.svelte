<svelte:options runes />

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import { observeSortToolbar } from '../lib/homeSortToolbar'
  import { observeSearchBoxVisibility } from '../lib/searchBoxVisibility'
  import { getHomeScrollSteps } from '../lib/homeScroll'
  import { getBookmarkQuickAddUrl } from '../lib/bookmarkQuickAdd'
  import Sidebar from '../components/Sidebar.svelte'
  import CategorySection from '../components/CategorySection.svelte'
  import CategoryIcon from '../components/CategoryIcon.svelte'
  import HomeCategoryScope from '../components/HomeCategoryScope.svelte'
  import HomeContentSummary from '../components/HomeContentSummary.svelte'
  import HomeEmptyPanel from '../components/HomeEmptyPanel.svelte'
  import HomeFloatingActions from '../components/HomeFloatingActions.svelte'
  import HomeHeroSearch from '../components/HomeHeroSearch.svelte'
  import GuideOverlay from '../components/GuideOverlay.svelte'
  import type { BookmarkReorganizeReq, NavigationSetting, PublicBookmark, PublicCategory, PublicSettings, ThemeMode } from '../../shared/types'
  import {
    bookmarkMatchesSearch,
    clampTitleFontSize,
    createHomeDataMemo,
    getCategoryTreeBookmarkCount,
    getCategoryHotBookmarks,
    CATEGORY_HOT_LIMIT,
    getHomeCategoryGroups,
    getHomeScrollTarget,
    getHomeSections,
    getMostVisitedBookmarks,
    getVisibleCategoryIds,
    getVisibleCategoryForest,
    groupBookmarksByCategory,
    normalizeSearchQuery,
    resolveActiveHomeRootId,
    resolveHomeCategoryForRoot,
    resolveHomeActiveSectionId,
    resolveHomeCategorySelection,
  } from '../lib/homeData'
  import { resolveThemeAccentColor } from '../lib/appData'
  import { CARD_SIZE_DEFAULTS, CATEGORY_DISPLAY_DEFAULTS } from '../../shared/settings'
  import { buildCategoryTreeOptions } from '../lib/categorySelect'
  import { getPublicCategoryIds } from '../lib/adminListState'
  import { configStore } from '../lib/stores'
  import { iconAccessKey } from '../lib/iconAccessKey'
  import { getErrorMessage } from '../lib/api'
  import { reorderByIds } from '../lib/reorder'
  import { buildHomeSortCategoryOrders, moveBookmarkToCategory } from '../lib/homeSort'
  import type { SortTransfer } from '../lib/sortableList'

  type AsyncVoid<T = void> = T | Promise<T>
  const SEARCH_FILTER_DEBOUNCE_MS = 120
  const LEFT_NAV_SCROLL_TOP_OFFSET = 80
  const TOP_NAV_SCROLL_TOP_OFFSET = 88
  const MOST_VISITED_CATEGORY: PublicCategory = {
    id: -1,
    parent_id: null,
    title: '经常访问',
    icon: '🔥',
    sort: -1,
  }
  const homeData = createHomeDataMemo()

  interface Props {
    categories?: PublicCategory[]
    bookmarks?: PublicBookmark[]
    settings?: PublicSettings | null
    cacheSearchEngineIcons?: boolean
    title?: string
    isAuthenticated?: boolean
    authLoading?: boolean
    onOpenCreateBookmark?: (categoryId?: string | number, initialUrl?: string) => AsyncVoid
    onEditBookmark?: (bookmark: PublicBookmark) => AsyncVoid
    onReorganizeBookmarks?: (categoryOrders: BookmarkReorganizeReq['category_orders']) => AsyncVoid
    onOpenCreateCategory?: (parentId?: string | number | null) => AsyncVoid
    focusCategoryId?: number | null
    onSwitchToAdmin?: () => AsyncVoid
    onLogout?: () => AsyncVoid
    onOpenLogin?: () => AsyncVoid
    activeTheme?: 'light' | 'dark'
    activeThemeMode?: ThemeMode
    onToggleTheme?: () => AsyncVoid
    onOpenSearch?: () => AsyncVoid
    onGuideOpenChange?: (open: boolean) => void
  }

  let {
    categories = [],
    bookmarks = [],
    settings = null,
    cacheSearchEngineIcons = false,
    title = '',
    isAuthenticated = false,
    authLoading = false,
    onOpenCreateBookmark = undefined,
    onEditBookmark = undefined,
    onReorganizeBookmarks = undefined,
    onOpenCreateCategory = undefined,
    focusCategoryId = null,
    onSwitchToAdmin = undefined,
    onLogout = undefined,
    onOpenLogin = undefined,
    activeTheme = 'light',
    activeThemeMode = 'auto',
    onToggleTheme = undefined,
    onOpenSearch = undefined,
    onGuideOpenChange = undefined,
  }: Props = $props()

  // HomeHeroSearch 以 `bind:query` 写回。
  let searchQuery = $state('')
  let deferredSearchQuery = $state('')
  let searchComposing = $state(false)
  let searchFilterTimer: ReturnType<typeof setTimeout> | null = null
  let searchBoxVisible = $state(true)
  let stopSearchBoxObserver: (() => void) | null = null
  const searchBoxShow = $derived(settings?.search_box_show ?? true)
  const canSearchWeb = $derived(searchBoxShow && (settings?.search_engine?.engines?.length ?? 0) > 0)
  let activeId = $state('')
  // 每次整体替换（setSelectedCategory）；不做深层代理。
  let selectedCategoryIds = $state.raw(new Map<number, number>())
  let persistentLeftExpanded = $state(true)
  let contentAnchor: HTMLElement | null = $state(null)
  let rootSectionNodes = new Map<number, HTMLElement>()
  let scrollFrame: number | null = null
  let scrollSpySuppressedUntil = 0
  let homeSortMode = $state(false)
  let homeSortCategoryId: number | null = null
  let homeSortSaving = $state(false)
  // 每次整体替换；不做深层代理。
  let homeSortDraft: PublicBookmark[] = $state.raw([])
  let homeSortError = $state('')
  let homeSortBottomInset = $state(0)
  let guideOpen = $state(false)
  function setSortToolbarInset(inset: number): void { homeSortBottomInset = inset }
  // 只在下面的副作用里比较，不进模板。
  let lastFocusedCategoryId: number | null = null

  const sortedCategories = $derived(homeData.getSortedCategories(categories))
  const categoryForest = $derived(homeData.getCategoryForest(categories))
  const sortedBookmarks = $derived(homeData.getSortedBookmarks(bookmarks))
  const allCategoryBookmarks = $derived(groupBookmarksByCategory(sortedBookmarks))
  const displayCategoryBookmarks = $derived(homeSortMode ? groupBookmarksByCategory(homeSortDraft) : allCategoryBookmarks)
  const navigationSections = $derived(getHomeSections(categoryForest, allCategoryBookmarks))
  const categoryGroups = $derived(getHomeCategoryGroups(categoryForest, selectedCategoryIds))
  // 原 `$:` 以 navigationSections 与 activeId 自身为依赖；只在解析结果不同时写回。
  $effect.pre(() => {
    const next = resolveHomeActiveSectionId(navigationSections, activeId)
    if (next !== activeId) untrack(() => { activeId = next })
  })
  // 原语句的依赖：focusCategoryId 与 sortedCategories（lastFocusedCategoryId 是比较用的普通变量）。
  $effect.pre(() => {
    const id = focusCategoryId
    const categoriesNow = sortedCategories
    untrack(() => {
      if (
        id != null &&
        id !== lastFocusedCategoryId &&
        categoriesNow.some((category) => category.id === id)
      ) {
        lastFocusedCategoryId = id
        void focusCategory(id)
      }
    })
  })

  $effect.pre(() => {
    const query = searchQuery
    const filteredQuery = deferredSearchQuery
    untrack(() => {
      if (query !== filteredQuery) scheduleSearchFilterUpdate(query)
      else cancelSearchFilterUpdate()
    })
  })
  const normalizedSearchQuery = $derived(normalizeSearchQuery(deferredSearchQuery))
  const hasSearchQuery = $derived(normalizedSearchQuery.length > 0)
  const categoryTitleById = $derived(homeData.getCategoryTitleMap(sortedCategories))
  const categoryLeafTitleById = $derived(new Map(sortedCategories.map((category) => [category.id, category.title])))
  const searchTextByBookmarkId = $derived(homeData.getSearchIndex(sortedBookmarks, sortedCategories, categoryTitleById))
  const visibleBookmarks = $derived(hasSearchQuery
    ? sortedBookmarks.filter((bookmark) => bookmarkMatchesSearch(bookmark, normalizedSearchQuery, searchTextByBookmarkId))
    : sortedBookmarks)
  const visibleCategoryIds = $derived(hasSearchQuery ? getVisibleCategoryIds(visibleBookmarks) : null)
  const visibleCategoryForest = $derived(getVisibleCategoryForest(categoryForest, visibleCategoryIds))
  const visibleCategories = $derived(visibleCategoryForest.flatMap((category) => [category, ...category.children]))
  const visibleCategoryBookmarks = $derived(groupBookmarksByCategory(visibleBookmarks))
  const categoryTreeOptions = $derived(buildCategoryTreeOptions(sortedCategories))
  // 登录态下首页会渲染私密书签，其图标必须带授权 key 才拿得到真实图片（Issue #28）。
  // 用「对匿名可见的分类集合」判定：不在其中的分类（私密树，或已被删除）都需要授权 key；
  // 公开分类下的公开书签留空以保留共享缓存。
  // 站点整体不公开时（public_mode=false），服务端对匿名请求一律返回无身份兜底，
  // 因此所有对象都要带授权 key——包括公开对象，否则管理员自己看到的也是兜底图。
  const siteVisibleToAnonymous = $derived($configStore.data?.public_mode !== false)
  const publicCategoryIds = $derived(getPublicCategoryIds(sortedCategories, siteVisibleToAnonymous))
  const visibleIconAccessKey = $derived(isAuthenticated ? $iconAccessKey : '')
  const mostVisitedBookmarks = $derived(hasSearchQuery
    ? []
    : getMostVisitedBookmarks(sortedBookmarks, settings?.most_visited_count ?? 8))

  const totalBookmarks = $derived(sortedBookmarks.length)
  const visibleBookmarkCount = $derived(visibleBookmarks.length)
  const quickAddUrl = $derived(isAuthenticated && onOpenCreateBookmark
    && searchQuery === deferredSearchQuery && visibleBookmarkCount === 0
    ? getBookmarkQuickAddUrl(deferredSearchQuery)
    : null)

  function createBookmarkFromSearch(): void {
    if (quickAddUrl) void onOpenCreateBookmark?.(undefined, quickAddUrl)
  }

  const pageTitle = $derived(title || settings?.site_title || '导航首页')
  const siteTitleColor = $derived(settings?.site_title_color?.trim() || 'inherit')
  const siteTitleFontSize = $derived(clampTitleFontSize(settings?.site_title_font_size))
  const contentLayout = $derived(settings?.content_layout ?? {
    max_width: 1200,
    max_width_unit: 'px',
    margin_x: 0,
    margin_top: 0,
    margin_bottom: 0,
  })
  const contentMaxWidth = $derived(`${contentLayout.max_width}${contentLayout.max_width_unit}`)
  const navigation = $derived(settings?.navigation ?? { position: 'left', always_expanded: false, top_layout: 'scroll' } satisfies NavigationSetting)
  const isTopNavigation = $derived(navigation.position === 'top')
  const navigationScrollOffset = $derived(isTopNavigation ? TOP_NAV_SCROLL_TOP_OFFSET : LEFT_NAV_SCROLL_TOP_OFFSET)
  const categoryDisplay = $derived(settings?.category_display ?? CATEGORY_DISPLAY_DEFAULTS)
  const cardTextColor = $derived(settings?.card_text_color?.trim() ?? '')
  let topNavHeight = $state(0)
  let topNavBottom = $state(0)
  // 顶部分行导航高度增长时，用实测高度驱动首页顶部留白（+ 12px 顶距 + 12px 余量）。
  const topNavPadding = $derived(isTopNavigation && topNavHeight > 0 ? `${Math.round(topNavHeight + 24)}px` : '')
  const homeShellStyle = $derived([
    `--content-max-width: ${contentMaxWidth}`,
    `--content-margin-x: ${contentLayout.margin_x}px`,
    `--content-margin-top: ${contentLayout.margin_top}%`,
    `--content-margin-bottom: ${contentLayout.margin_bottom}%`,
    `--home-sort-bottom-inset: ${homeSortBottomInset}px`,
    `--home-top-inset: ${isTopNavigation ? topNavBottom : 0}px`,
    `--category-root-font-size-base: ${categoryDisplay.root_font_size}px`,
    `--category-root-icon-size-base: ${categoryDisplay.root_icon_size}px`,
    `--category-child-font-size-base: ${categoryDisplay.child_font_size}px`,
    `--category-child-icon-size-base: ${categoryDisplay.child_icon_size}px`,
    categoryDisplay.root_title_color ? `--category-root-title-color: ${categoryDisplay.root_title_color}` : '',
    categoryDisplay.child_title_color ? `--category-child-title-color: ${categoryDisplay.child_title_color}` : '',
    cardTextColor ? `--card-text-color: ${cardTextColor}` : '',
    topNavPadding ? `--top-nav-padding: ${topNavPadding}` : '',
  ].filter(Boolean).join('; '))
  const pageDescription = $derived(totalBookmarks > 0
    ? `已整理 ${sortedCategories.length} 个分类，收录 ${totalBookmarks} 个站点。`
    : '一个简洁的公开导航首页。')

  function replaceCategoryOrder(
    draft: PublicBookmark[],
    categoryId: number,
    orderedIds: Array<string | number>,
  ): PublicBookmark[] {
    const categoryItems = draft.filter((bookmark) => bookmark.category_id === categoryId)
    const orderedItems = reorderByIds(categoryItems, orderedIds)
    let index = 0
    return draft.map((bookmark) => (
      bookmark.category_id === categoryId ? orderedItems[index++] : bookmark
    ))
  }

  async function startHomeSort(categoryId: number): Promise<void> {
    if (homeSortMode) return
    homeSortError = ''
    homeSortDraft = [...sortedBookmarks]
    homeSortCategoryId = categoryId
    homeSortMode = true
    const targetId = normalizeSectionId(categoryId)
    activeId = targetId

    // 排序会展开前面的分类，等展开后的目标节点就位再读取位置。
    await tick()
    if (!homeSortMode) return
    const target = document.getElementById(targetId)
    if (target) scrollToHomeSortTarget(target)
  }

  function cancelHomeSort(): void {
    homeSortMode = false
    homeSortCategoryId = null
    homeSortDraft = []
    homeSortError = ''
  }

  function handleHomeSortDraft(categoryId: number, orderedIds: number[]): void {
    if (!homeSortMode) return
    homeSortDraft = replaceCategoryOrder(homeSortDraft, categoryId, orderedIds)
  }

  function handleHomeSortTransfer(transfer: SortTransfer): void {
    if (!homeSortMode || transfer.fromCategoryId == null || transfer.toCategoryId == null) return

    const bookmarkId = Number(transfer.itemId)
    const fromCategoryId = Number(transfer.fromCategoryId)
    const toCategoryId = Number(transfer.toCategoryId)
    let nextDraft = homeSortDraft.map((bookmark) => (
      bookmark.id === bookmarkId
        ? { ...bookmark, category_id: toCategoryId }
        : bookmark
    ))

    nextDraft = replaceCategoryOrder(nextDraft, fromCategoryId, transfer.sourceIds)
    nextDraft = replaceCategoryOrder(nextDraft, toCategoryId, transfer.targetIds)
    homeSortDraft = nextDraft
  }
  function handleMoveBookmark(bookmark: PublicBookmark, targetCategoryId: number): void {
    if (!isAuthenticated || homeSortSaving || !sortedCategories.some((category) => category.id === targetCategoryId)) return

    const sourceDraft = homeSortMode ? homeSortDraft : sortedBookmarks
    const nextDraft = moveBookmarkToCategory(sourceDraft, bookmark.id, targetCategoryId)
    if (!nextDraft) return

    homeSortError = ''
    homeSortMode = true
    homeSortDraft = nextDraft
  }

  async function saveHomeSort(): Promise<void> {
    if (!onReorganizeBookmarks || !homeSortMode) {
      cancelHomeSort()
      return
    }

    const categoryId = homeSortCategoryId
    homeSortSaving = true
    homeSortError = ''
    try {
      const categoryOrders = buildHomeSortCategoryOrders(sortedCategories, homeSortDraft)
      await onReorganizeBookmarks(categoryOrders)
    } catch (error) {
      // 整理接口是全量提交，失败说明草稿与服务端集合已不一致：
      // 丢弃草稿退出排序会话，但保留工具条用于展示错误，否则错误没有落点。
      cancelHomeSort()
      homeSortError = getErrorMessage(error)
      return
    } finally {
      homeSortSaving = false
    }

    cancelHomeSort()
    if (categoryId === null) return
    const { root, child } = resolveHomeCategorySelection(categoryForest, categoryId)
    if (!root || (child?.id ?? root.id) !== categoryId) return

    setSelectedCategory(root.id, categoryId)
    activeId = normalizeSectionId(categoryId)
    // 普通视图的子分类内容在父分类分组内，等收起后再定位整个分组。
    await tick()
    const target = rootSectionNodes.get(root.id)
    if (target) scrollToHomeSortTarget(target)
  }

  function scheduleSearchFilterUpdate(value: string): void {
    if (typeof window === 'undefined') {
      deferredSearchQuery = value
      return
    }

    if (searchFilterTimer) window.clearTimeout(searchFilterTimer)
    searchFilterTimer = window.setTimeout(() => {
      searchFilterTimer = null
      deferredSearchQuery = value
    }, SEARCH_FILTER_DEBOUNCE_MS)
  }

  function cancelSearchFilterUpdate(): void {
    if (typeof window !== 'undefined' && searchFilterTimer) window.clearTimeout(searchFilterTimer)
    searchFilterTimer = null
  }

  function clearSearchImmediately(): void {
    cancelSearchFilterUpdate()
    searchQuery = ''
    deferredSearchQuery = ''
  }

  function normalizeSectionId(id: string | number): string {
    const value = String(id)
    return value.startsWith('category-') ? value : `category-${value}`
  }

  function setSelectedCategory(rootId: number, categoryId: string | number): void {
    const next = new Map(selectedCategoryIds)
    next.set(rootId, Number(String(categoryId).replace(/^category-/, '')))
    selectedCategoryIds = next
  }

  function registerRootSection(node: HTMLElement, rootId: number) {
    rootSectionNodes.set(rootId, node)
    scheduleActiveRootUpdate()

    return {
      update(nextRootId: number) {
        if (nextRootId === rootId) return
        rootSectionNodes.delete(rootId)
        rootId = nextRootId
        rootSectionNodes.set(rootId, node)
      },
      destroy() {
        rootSectionNodes.delete(rootId)
      },
    }
  }

  function scheduleActiveRootUpdate(): void {
    if (typeof window === 'undefined' || scrollFrame != null) return
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null
      updateActiveRootFromScroll()
    })
  }

  function updateActiveRootFromScroll(): void {
    if (hasSearchQuery || performance.now() < scrollSpySuppressedUntil || rootSectionNodes.size === 0) return

    const threshold = getHomeNavigationScrollOffset() + 36
    const sectionTops = new Map(
      [...rootSectionNodes].map(([rootId, node]) => [rootId, node.getBoundingClientRect().top]),
    )
    const nextRootId = resolveActiveHomeRootId(sectionTops, threshold)
    if (nextRootId == null) return
    const root = categoryForest.find((category) => category.id === nextRootId)
    if (!root) return
    const selected = resolveHomeCategoryForRoot(root, selectedCategoryIds.get(root.id))
    const nextId = `category-${selected.id}`
    if (nextId !== activeId) activeId = nextId
  }

  function interruptHomeScroll(event: Event): void {
    if (event.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes((event as KeyboardEvent).key)) return
    if (performance.now() >= scrollSpySuppressedUntil) return
    scrollSpySuppressedUntil = 0
    // Native programmatic smooth scroll is not consistently interrupted by user input.
    // Stop at the current position before letting the wheel, touch, or key scroll normally.
    window.scrollTo({ top: window.scrollY, behavior: 'instant' })
    scheduleActiveRootUpdate()
  }

  function scrollHomeTo(target: HTMLElement, behavior: ScrollBehavior = 'smooth', desiredTopDistance = navigationScrollOffset): void {
    const currentScroll = window.scrollY
    const targetRect = target.getBoundingClientRect()
    const finalScroll = getHomeScrollTarget({
      currentScroll,
      targetTop: targetRect.top,
      windowHeight: window.innerHeight,
      documentHeight: document.documentElement.scrollHeight,
      desiredTopDistance,
    })
    const steps = getHomeScrollSteps({
      currentScroll,
      targetScroll: finalScroll,
      windowHeight: window.innerHeight,
      animate: behavior === 'smooth' && window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches === true,
    })
    for (const step of steps) window.scrollTo(step)
  }

  function getHomeNavigationScrollOffset(): number {
    return isTopNavigation ? Math.max(navigationScrollOffset, topNavBottom + 12) : navigationScrollOffset
  }

  function scrollToHomeSortTarget(target: HTMLElement): void {
    scrollSpySuppressedUntil = performance.now() + 900
    scrollHomeTo(target, 'instant', getHomeNavigationScrollOffset())
  }

  async function scrollContentIntoView(): Promise<void> {
    await tick()
    if (!contentAnchor || typeof window === 'undefined') return
    scrollHomeTo(contentAnchor)
  }

  async function handleNavigate(id: string | number): Promise<void> {
    clearSearchImmediately()
    const selection = resolveHomeCategorySelection(categoryForest, normalizeSectionId(id))
    if (!selection.root) return

    const selectedId = selection.child?.id ?? selection.root.id
    setSelectedCategory(selection.root.id, selectedId)
    activeId = `category-${selectedId}`
    scrollSpySuppressedUntil = performance.now() + 900
    await tick()

    const targetNode = rootSectionNodes.get(selection.root.id)
    if (!targetNode || typeof window === 'undefined') {
      await scrollContentIntoView()
      return
    }

    scrollHomeTo(targetNode, 'smooth', getHomeNavigationScrollOffset())
  }
  async function focusCategory(categoryId: number): Promise<void> {
    // focus 请求由响应式语句触发；等当前更新结束后再改选择，让分类分组重新派生。
    await tick()
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const currentForest = homeData.getCategoryForest(categories)
      const selection = resolveHomeCategorySelection(currentForest, categoryId)
      const isRoot = selection.root?.id === categoryId
      const isChild = selection.child?.id === categoryId
      if (selection.root && (isRoot || isChild)) {
        const selected = resolveHomeCategoryForRoot(selection.root, categoryId)
        setSelectedCategory(selection.root.id, selected.id)
        activeId = `category-${selected.id}`
        scrollSpySuppressedUntil = performance.now() + 900
        await tick()
        const tab = document.getElementById(`home-category-tab-${selected.id}`)
        const target = tab ?? document.querySelector(`[data-home-category-scope="${selection.root.id}"]`)
        target?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  function handleScopeSelect(rootId: number, categoryId: string | number): void {
    setSelectedCategory(rootId, categoryId)
    activeId = normalizeSectionId(categoryId)
    scrollSpySuppressedUntil = performance.now() + 600
  }

  function openGuide(): void {
    if (guideOpen) return
    guideOpen = true
    onGuideOpenChange?.(true)
  }

  function handleGuideClose(): void {
    guideOpen = false
    onGuideOpenChange?.(false)
    void tick().then(() => document.querySelector<HTMLButtonElement>('[data-testid="home-actions-menu-trigger"]')?.focus())
  }

  onMount(() => {
    try {
      if (localStorage.getItem('cf-navs:guide-seen') !== '1') openGuide()
    } catch {
      openGuide()
    }

    window.addEventListener('scroll', scheduleActiveRootUpdate, { passive: true })
    window.addEventListener('wheel', interruptHomeScroll, { passive: true })
    window.addEventListener('touchstart', interruptHomeScroll, { passive: true })
    window.addEventListener('keydown', interruptHomeScroll)
    scheduleActiveRootUpdate()

    // 观察首页搜索框离屏状态，驱动浮动搜索按钮（REQ-01 / FR-1.1）。排除设置页的 .preview 实例。
    const heroSearch = document.querySelector('.hero-search:not(.preview)')
    if (heroSearch) {
      stopSearchBoxObserver = observeSearchBoxVisibility(heroSearch, (visible) => {
        searchBoxVisible = visible
      })
    }
  })

  onDestroy(() => {
    if (guideOpen) onGuideOpenChange?.(false)
    stopSearchBoxObserver?.()
    stopSearchBoxObserver = null
    cancelSearchFilterUpdate()
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', scheduleActiveRootUpdate)
      window.removeEventListener('wheel', interruptHomeScroll)
      window.removeEventListener('touchstart', interruptHomeScroll)
      window.removeEventListener('keydown', interruptHomeScroll)
      if (scrollFrame != null) window.cancelAnimationFrame(scrollFrame)
    }
  })
</script>

<svelte:head>
  <title>{pageTitle}</title>
  <meta name="description" content={pageDescription} />
</svelte:head>

<div
  class="home-shell"
  inert={guideOpen}
  class:top-navigation-layout={isTopNavigation}
  class:persistent-left-navigation={navigation.position === 'left' && navigation.always_expanded && persistentLeftExpanded}
  style={homeShellStyle}
>
  <HomeFloatingActions
    {isAuthenticated}
    {authLoading}
    {activeTheme}
    {activeThemeMode}
    {onToggleTheme}
    {onOpenCreateBookmark}
    {onSwitchToAdmin}
    {onLogout}
    {onOpenLogin}
    topNavigation={isTopNavigation}
    sortActive={homeSortMode || Boolean(homeSortError)}
    {searchBoxVisible}
    {searchBoxShow}
    {onOpenSearch}
    onOpenGuide={openGuide}
  />

  <HomeHeroSearch
    {pageTitle}
    {siteTitleColor}
    {siteTitleFontSize}
    {settings}
    {cacheSearchEngineIcons}
    topNavigation={isTopNavigation}
    bind:query={searchQuery}
    onCompositionChange={(active) => { searchComposing = active }}
  />

  <Sidebar
    items={navigationSections}
    {activeId}
    {navigation}
    onNavigate={handleNavigate}
    onPersistentExpansionChange={(expanded) => (persistentLeftExpanded = expanded)}
    onTopNavHeightChange={(height) => (topNavHeight = height)}
    onTopNavBottomChange={(bottom) => (topNavBottom = bottom)}
    {publicCategoryIds}
    iconAccessKey={visibleIconAccessKey}
  />

  <div class="content-layout" bind:this={contentAnchor}>
    <main class="content-panel">
      <HomeContentSummary
        {hasSearchQuery}
        query={normalizeSearchQuery(searchQuery)}
        settled={searchQuery === deferredSearchQuery && !searchComposing}
        active={!guideOpen}
        showVisual={hasSearchQuery}
        visibleCategoriesCount={visibleCategories.length}
        {visibleBookmarkCount}
        totalCategories={sortedCategories.length}
        {totalBookmarks}
      />

      {#if hasSearchQuery}
        {#if visibleCategoryForest.length > 0}
          <div class="search-results" aria-label="搜索结果">
            {#each visibleCategoryForest as category (category.id)}
              <section class="search-category-group" aria-labelledby={`search-category-${category.id}`}>
                <header class="search-group-header">
                  <div class="search-group-title">
                    {#if category.icon || category.icon_display === 'image'}
                      <CategoryIcon category={category} size="var(--category-root-icon-size, 38px)" className="search-category-icon" iconAccessKey={publicCategoryIds.has(Number(category.id)) ? '' : visibleIconAccessKey} />
                    {/if}
                    <h2 id={`search-category-${category.id}`} style="font-size: var(--category-root-font-size, 1.28rem)">{category.title}</h2>
                  </div>
                  <span>{getCategoryTreeBookmarkCount(category, visibleCategoryBookmarks)} 个匹配站点</span>
                </header>

                <div class="search-section-list">
                  {#if (visibleCategoryBookmarks.get(category.id)?.length ?? 0) > 0}
                    <CategorySection
                      category={category}
                      bookmarks={visibleCategoryBookmarks.get(category.id) ?? []}
                      level={2}
                      displayTitle="本分类"
                      showCategoryIcon={false}
                      showEmpty={false}
                      canAddBookmark={isAuthenticated}
                      cardWidth={settings?.card_size?.width ?? CARD_SIZE_DEFAULTS.width}
                      cardHeight={settings?.card_size?.height ?? 60}
                      cardStyle={settings?.card_style ?? 'info'}
                      cardIconSize={settings?.card_icon_size ?? 60}
                      cardShowDescription={settings?.card_show_description ?? true}
                      cardDescriptionMode={settings?.card_description_mode ?? (settings?.card_show_description === false ? 'hidden' : 'always')}
                      cardIconShowTitle={settings?.card_icon_show_title ?? true}
                      canSort={false}
                      onAddBookmark={onOpenCreateBookmark}
                      onEditBookmark={onEditBookmark}
                      publicCategoryIds={publicCategoryIds}
                      iconAccessKey={visibleIconAccessKey}
                      reuseSharedIcon={true}
                    />
                  {/if}

                  {#each category.children as child (child.id)}
                    <CategorySection
                      category={child}
                      bookmarks={visibleCategoryBookmarks.get(child.id) ?? []}
                      level={2}
                      showEmpty={false}
                      canAddBookmark={isAuthenticated}
                      cardWidth={settings?.card_size?.width ?? CARD_SIZE_DEFAULTS.width}
                      cardHeight={settings?.card_size?.height ?? 60}
                      cardStyle={settings?.card_style ?? 'info'}
                      cardIconSize={settings?.card_icon_size ?? 60}
                      cardShowDescription={settings?.card_show_description ?? true}
                      cardDescriptionMode={settings?.card_description_mode ?? (settings?.card_show_description === false ? 'hidden' : 'always')}
                      cardIconShowTitle={settings?.card_icon_show_title ?? true}
                      canSort={false}
                      onAddBookmark={onOpenCreateBookmark}
                      onEditBookmark={onEditBookmark}
                      publicCategoryIds={publicCategoryIds}
                      iconAccessKey={visibleIconAccessKey}
                      reuseSharedIcon={true}
                    />
                  {/each}
                </div>
              </section>
            {/each}
          </div>
        {:else}
          <HomeEmptyPanel
            {hasSearchQuery}
            {canSearchWeb}
            onCreateBookmark={quickAddUrl ? createBookmarkFromSearch : undefined}
          />
        {/if}
      {:else if mostVisitedBookmarks.length > 0 || categoryGroups.length > 0}
        {#if mostVisitedBookmarks.length > 0}
          <CategorySection
            category={MOST_VISITED_CATEGORY}
            bookmarks={mostVisitedBookmarks}
            {publicCategoryIds}
            showEmpty={false}
            cardWidth={settings?.card_size?.width ?? CARD_SIZE_DEFAULTS.width}
            cardHeight={settings?.card_size?.height ?? 60}
            cardStyle={settings?.card_style ?? 'info'}
            cardIconSize={settings?.card_icon_size ?? 60}
            cardShowDescription={settings?.card_show_description ?? true}
            cardDescriptionMode={settings?.card_description_mode ?? (settings?.card_show_description === false ? 'hidden' : 'always')}
            cardIconShowTitle={settings?.card_icon_show_title ?? true}
            canSort={false}
            onEditBookmark={onEditBookmark}
            iconAccessKey={visibleIconAccessKey}
            reuseSharedIcon={true}
          />
        {/if}
        {#if categoryGroups.length > 0}
          <div class="root-category-list" aria-label="书签分类">
          {#each categoryGroups as group (group.root.id)}
            {@const category = group.root}
            {@const selectedCategory = group.selected}
            {@const selectedBookmarks = displayCategoryBookmarks.get(selectedCategory.id) ?? []}
            {@const rootDirectEmpty = (allCategoryBookmarks.get(category.id)?.length ?? 0) === 0 && category.children.length > 0}
            {@const showHot = rootDirectEmpty && selectedCategory.id === category.id}
            {@const hotBookmarks = showHot ? getCategoryHotBookmarks(category, allCategoryBookmarks, CATEGORY_HOT_LIMIT) : []}
            {@const hotSourceCount = showHot ? new Set(hotBookmarks.map((bookmark) => bookmark.category_id)).size : 0}
            {@const panelId = `home-category-panel-${category.id}`}
            <section
              class="root-category-group"
              class:has-inline-actions={isAuthenticated}
              data-home-root-id={category.id}
              use:registerRootSection={category.id}
              aria-labelledby={`home-category-heading-${category.id}`}
            >
              <HomeCategoryScope
                rootId={category.id}
                title={category.title}
                icon={category.icon}
                icon_display={category.icon_display}
                icon_revision={category.icon_revision}
                icon_write_epoch={category.icon_write_epoch}
                totalCount={getCategoryTreeBookmarkCount(category, allCategoryBookmarks)}
                children={category.children.map((child) => ({
                  id: child.id,
                  title: child.title,
                  icon: child.icon,
                  icon_display: child.icon_display,
                  icon_revision: child.icon_revision,
                  icon_write_epoch: child.icon_write_epoch,
                  count: allCategoryBookmarks.get(child.id)?.length ?? 0,
                }))}
                activeId={selectedCategory.id}
                highlightedId={focusCategoryId}
                {panelId}
                reserveActions={isAuthenticated}
                onCreateSubcategory={isAuthenticated && onOpenCreateCategory ? () => onOpenCreateCategory?.(category.id) : undefined}
                onAddBookmark={isAuthenticated && !homeSortMode && onOpenCreateBookmark ? () => onOpenCreateBookmark?.(selectedCategory.id) : undefined}
                onRequestSort={isAuthenticated && !homeSortMode ? () => startHomeSort(selectedCategory.id) : undefined}
                onSelect={(id) => handleScopeSelect(category.id, id)}
                {publicCategoryIds}
                iconAccessKey={visibleIconAccessKey}
              />

              <div
                id={panelId}
                class="scope-section-list"
                role={category.children.length > 0 ? 'tabpanel' : undefined}
                aria-labelledby={category.children.length > 0
                  ? selectedCategory.id === category.id
                    ? `home-category-heading-${category.id}`
                    : `home-category-tab-${selectedCategory.id}`
                  : undefined}
              >
                {#if homeSortMode}
                  {#each [category, ...category.children] as sortableCategory (sortableCategory.id)}
                    <CategorySection
                      category={sortableCategory}
                      bookmarks={displayCategoryBookmarks.get(sortableCategory.id) ?? []}
                      level={sortableCategory.parent_id == null ? 1 : 2}
                      showHeading={true}
                      showEmpty={true}
                      canAddBookmark={isAuthenticated}
                      cardWidth={settings?.card_size?.width ?? CARD_SIZE_DEFAULTS.width}
                      cardHeight={settings?.card_size?.height ?? 60}
                      cardStyle={settings?.card_style ?? 'info'}
                      cardIconSize={settings?.card_icon_size ?? 60}
                      cardShowDescription={settings?.card_show_description ?? true}
                      cardDescriptionMode={settings?.card_description_mode ?? (settings?.card_show_description === false ? 'hidden' : 'always')}
                      cardIconShowTitle={settings?.card_icon_show_title ?? true}
                      canSort={isAuthenticated}
                      controlledSortMode={homeSortMode}
                      sortGroup="home-bookmark-categories"
                      sortCategoryId={sortableCategory.id}
                      showSortActions={false}
                      moveCategories={categoryTreeOptions}
                      onMoveBookmark={handleMoveBookmark}
                      onSortDraft={handleHomeSortDraft}
                      onSortTransfer={handleHomeSortTransfer}
                      publicCategoryIds={publicCategoryIds}
                      iconAccessKey={visibleIconAccessKey}
                      reuseSharedIcon={true}
                    />
                  {/each}
                {:else}
                  {#if showHot && hotBookmarks.length > 0}
                    <p class="scope-hot-caption">常用（来自 {hotSourceCount} 个子分类）</p>
                  {/if}
                  <CategorySection
                    category={selectedCategory}
                    bookmarks={showHot ? hotBookmarks : selectedBookmarks}
                    sourceCategoryTitles={showHot ? categoryLeafTitleById : undefined}
                    level={2}
                    showHeading={false}
                    inlineActions={true}
                    showEmpty={true}
                    canAddBookmark={isAuthenticated}
                    cardWidth={settings?.card_size?.width ?? CARD_SIZE_DEFAULTS.width}
                    cardHeight={settings?.card_size?.height ?? 60}
                    cardStyle={settings?.card_style ?? 'info'}
                    cardIconSize={settings?.card_icon_size ?? 60}
                    cardShowDescription={settings?.card_show_description ?? true}
                    cardDescriptionMode={settings?.card_description_mode ?? (settings?.card_show_description === false ? 'hidden' : 'always')}
                    cardIconShowTitle={settings?.card_icon_show_title ?? true}
                    canSort={isAuthenticated}
                    controlledSortMode={homeSortMode}
                    sortGroup="home-bookmark-categories"
                    sortCategoryId={selectedCategory.id}
                    showSortActions={false}
                    moveCategories={categoryTreeOptions}
                    onMoveBookmark={handleMoveBookmark}
                    onCreateSubcategory={isAuthenticated && onOpenCreateCategory ? () => onOpenCreateCategory?.(category.id) : undefined}
                    onAddBookmark={onOpenCreateBookmark}
                    onEditBookmark={onEditBookmark}
                    onRequestSort={() => startHomeSort(selectedCategory.id)}
                    onCancelSortSession={cancelHomeSort}
                    onSaveSortSession={saveHomeSort}
                    onSortDraft={handleHomeSortDraft}
                    onSortTransfer={handleHomeSortTransfer}
                    publicCategoryIds={publicCategoryIds}
                    iconAccessKey={visibleIconAccessKey}
                    reuseSharedIcon={true}
                  />
                {/if}
              </div>
            </section>
            {/each}
          </div>
        {/if}
      {:else}
        <HomeEmptyPanel />
      {/if}
    </main>
  </div>

  {#if homeSortMode || homeSortError}
    <div class="home-sort-bar" use:observeSortToolbar={setSortToolbarInset} class:error-state={Boolean(homeSortError)} role="toolbar" aria-label="跨分类排序操作" inert={guideOpen}>
      {#if homeSortError}
        <span class="home-sort-message home-sort-error" role="alert">保存排序失败：{homeSortError}</span>
        <button type="button" class="home-sort-cancel" onclick={cancelHomeSort}>关闭</button>
      {:else}
        <span class="home-sort-message">正在排序：可将书签拖到其他分类，完成后保存。</span>
        <button type="button" class="home-sort-cancel" onclick={cancelHomeSort} disabled={homeSortSaving}>取消</button>
        <button type="button" class="home-sort-save" onclick={saveHomeSort} disabled={homeSortSaving}>
          {homeSortSaving ? '保存中…' : '保存排序'}
        </button>
      {/if}
    </div>
  {/if}

  {#if settings?.footer_html}
    <footer class="home-footer" inert={guideOpen}>
      <!-- 页脚 HTML 由管理员在后台设置中填写，按设计原样渲染（可信输入）。 -->
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html settings.footer_html}
    </footer>
  {/if}
</div>

<GuideOverlay
  open={guideOpen}
  activeTheme={activeTheme}
  accentColor={resolveThemeAccentColor(settings, activeTheme)}
  cardStyle={settings?.card_style ?? 'info'}
  onClose={handleGuideClose}
/>

<style>
  .home-shell {
    position: relative;
    min-height: 100dvh;
    padding: 1.5rem calc(1.5rem + var(--content-margin-x, 0px)) calc(var(--content-margin-bottom, 0%) + var(--home-sort-bottom-inset, 0px));
    --home-text-color: var(--card-text-color, #0f172a);
    --home-muted-opacity: 0.72;
    --home-stat-bg: rgba(255, 255, 255, 0.5);
    --home-stat-chip-bg: rgba(255, 255, 255, 0.34);
    --home-stat-border: rgba(148, 163, 184, 0.24);
    --home-stat-shadow: 0 3px 10px rgba(15, 23, 42, 0.06);
    --home-accent-color: var(--theme-accent-color, var(--custom-accent-color, #2563eb));
    --home-accent-text-color: var(--theme-accent-text-color, var(--home-accent-color));
    --category-root-font-size: var(--category-root-font-size-base, 16px);
    --category-root-icon-size: var(--category-root-icon-size-base, 20px);
    --category-child-font-size: min(var(--category-child-font-size-base, 14px), calc(var(--category-root-font-size) - 1px));
    --category-child-icon-size: var(--category-child-icon-size-base, 18px);
    --toc-expanded-width: 232px;
    color: var(--home-text-color);
    isolation: isolate;
  }

  .home-shell.top-navigation-layout {
    padding-top: var(--top-nav-padding, 5.25rem);
  }

  @media (max-width: 1650px) {
    .home-shell.top-navigation-layout {
      /* 操作按钮在导航栏下方使用 rem 尺寸；仅文字放大时，实测导航高度仍需配合相同尺度的留白。 */
      padding-top: max(var(--top-nav-padding, 5.25rem), 4.25rem);
    }
  }

  @media (min-width: 800px) {
    .home-shell.persistent-left-navigation {
      padding-left: calc(var(--toc-expanded-width) + 12px + var(--content-margin-x, 0px));
    }
  }

  .home-shell::before {
    content: '';
    position: fixed;
    inset: 0;
    z-index: -2;
    background: var(--home-background, transparent);
    filter: var(--home-background-filter, none);
    transform: var(--home-background-transform, none);
  }

  .home-shell::after {
    content: '';
    position: fixed;
    inset: 0;
    z-index: -1;
    background: var(--home-background-mask-color, #000000);
    opacity: var(--home-background-mask, 0.3);
  }

  :global([data-theme='dark']) .home-shell {
    --home-text-color: var(--card-text-color, #e5eefb);
    --home-muted-opacity: 0.76;
    --home-stat-bg: rgba(15, 23, 42, 0.38);
    --home-stat-chip-bg: rgba(15, 23, 42, 0.32);
    --home-stat-border: rgba(148, 163, 184, 0.22);
    --home-stat-shadow: 0 6px 16px rgba(0, 0, 0, 0.16);
    --home-accent-color: var(--theme-accent-color, var(--custom-accent-color, #7dd3fc));
    color: var(--home-text-color);
  }

  .content-layout {
    position: relative;
    max-width: var(--content-max-width, 1200px);
    margin: 0 auto;
    scroll-margin-top: 6rem;
  }

  .content-panel {
    display: flex;
    flex-direction: column;
    gap: 0.95rem;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
  }

  .scope-section-list,
  .search-results,
  .search-section-list {
    display: flex;
    flex-direction: column;
  }

  .root-category-list {
    display: flex;
    flex-direction: column;
    gap: 2.1rem;
  }

  .root-category-group {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    scroll-margin-top: 6rem;
  }

  .scope-section-list {
    gap: 0.95rem;
    outline: none;
  }

  .scope-hot-caption {
    margin: 0 0 0.1rem;
    color: var(--home-text-color, currentColor);
    font-size: 0.78rem;
    font-weight: 600;
    opacity: var(--home-muted-opacity, 0.72);
  }

  .scope-section-list:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--home-accent-color) 46%, transparent);
    outline-offset: 6px;
    border-radius: 4px;
  }

  .search-results {
    gap: 1.9rem;
  }

  .search-category-group {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    content-visibility: auto;
    contain-intrinsic-size: auto 420px;
  }

  .search-category-group:hover,
  .search-category-group:focus-within {
    content-visibility: visible;
    contain-intrinsic-size: none;
  }

  .search-group-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid color-mix(in srgb, var(--home-text-color) 14%, transparent);
  }

  .search-group-header span {
    margin: 0;
    color: var(--home-text-color);
  }

  .search-group-header h2 {
    margin: 0;
    min-width: 0;
    color: var(--category-root-title-color, var(--home-text-color));
    font-size: 1.28rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .search-group-title {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.7rem;
  }

  .search-group-title :global(.search-category-icon) {
    width: var(--category-root-icon-size, 38px);
    height: var(--category-root-icon-size, 38px);
    min-width: var(--category-root-icon-size, 38px);
    border-radius: 9px;
  }

  .search-group-header span {
    flex: 0 0 auto;
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
    opacity: var(--home-muted-opacity);
  }

  .search-section-list {
    gap: 1.2rem;
  }

  /* scrollIntoView / keyboard navigation must also stop above the fixed bar. */
  .home-shell :global(.bookmark-card-shell.sort-mode) {
    scroll-margin-bottom: var(--home-sort-bottom-inset, 0px);
  }

  .home-sort-bar {
    position: fixed;
    z-index: 20;
    left: 50%;
    bottom: 1.1rem;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 0.55rem;
    max-width: calc(100vw - 2rem);
    padding: 0.55rem 0.65rem 0.55rem 0.85rem;
    border: 1px solid rgba(255, 255, 255, 0.62);
    border-radius: 0.85rem;
    background: rgba(255, 255, 255, 0.72);
    color: var(--home-text-color, #0f172a);
    box-shadow: 0 10px 30px rgba(15, 23, 42, 0.16);
    backdrop-filter: blur(14px);
    font-size: 0.84rem;
    font-weight: 650;
  }
  .home-sort-message {
    min-width: 0;
  }

  .home-sort-bar button {
    min-height: 2rem;
    padding: 0.3rem 0.72rem;
    border: 1px solid rgba(148, 163, 184, 0.38);
    border-radius: 0.6rem;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .home-sort-cancel {
    background: rgba(255, 255, 255, 0.5);
  }

  .home-sort-error {
    color: #b42318;
  }

  :global([data-theme='dark']) .home-sort-error {
    color: #fca5a5;
  }

  .home-sort-save {
    border-color: rgba(14, 165, 233, 0.38) !important;
    background: #0ea5e9;
    color: white !important;
  }

  .home-sort-bar button:disabled {
    cursor: not-allowed;
    opacity: 0.58;
  }

  :global([data-theme='dark']) .home-sort-bar {
    border-color: rgba(148, 163, 184, 0.28);
    background: rgba(15, 23, 42, 0.86);
  }

  .home-footer {
    max-width: var(--content-max-width, 1200px);
    margin: 2rem auto 0;
    color: inherit;
  }

  @media (forced-colors: active) {
    .home-shell :global(.bookmark-card:focus-visible) {
      outline: 2px solid Highlight !important;
      outline-offset: 2px;
    }
  }

  @media (max-width: 799px) {
    .home-shell {
      padding: 1rem 1rem calc(var(--content-margin-bottom, 0%) + var(--home-sort-bottom-inset, 0px));
    }

    .home-shell {
      --category-root-font-size: calc(var(--category-root-font-size-base, 16px) * 0.88);
      --category-root-icon-size: calc(var(--category-root-icon-size-base, 20px) * 0.88);
      --category-child-font-size: min(calc(var(--category-child-font-size-base, 14px) * 0.88), calc(var(--category-root-font-size) - 1px));
      --category-child-icon-size: calc(var(--category-child-icon-size-base, 18px) * 0.88);
    }

    .scope-section-list {
      gap: 0.86rem;
    }

    .root-category-list {
      gap: 1.8rem;
    }

    .search-results {
      gap: 1.5rem;
    }

    .search-group-header {
      align-items: flex-start;
      flex-direction: column;
      gap: 0.3rem;
    }
    .home-sort-bar {
      right: max(12px, env(safe-area-inset-right));
      bottom: max(12px, env(safe-area-inset-bottom));
      left: max(12px, env(safe-area-inset-left));
      transform: none;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: 'message message' 'cancel save';
      width: auto;
      max-width: none;
      box-sizing: border-box;
      gap: 0.55rem 0.7rem;
      padding: 0.7rem 0.75rem;
    }

    .home-sort-message {
      grid-area: message;
      width: 100%;
      white-space: normal;
      line-height: 1.35;
    }

    .home-sort-cancel {
      grid-area: cancel;
      justify-self: start;
    }

    .home-sort-save {
      grid-area: save;
      justify-self: end;
    }

    .home-sort-bar.error-state .home-sort-cancel {
      grid-column: 1 / -1;
      justify-self: end;
    }
  }
</style>
