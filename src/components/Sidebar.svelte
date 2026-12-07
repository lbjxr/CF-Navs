<svelte:options runes />

<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte'
  import type { NavigationSetting } from '../../shared/types'
  import CategoryIcon from './CategoryIcon.svelte'
  import {
    getAnchoredOverlayPosition,
    getHorizontalNavigationMetrics,
    readLeftNavigationCollapsed,
    writeLeftNavigationCollapsed,
  } from '../lib/navigationLayout'
  import { isKeyboardEventFromOpenDialog } from '../lib/nativeDialog'

  type NavigationItem = {
    id: string | number
    categoryId: number
    title: string
    icon: string | null
    icon_display?: 'image' | 'text' | 'empty'
    icon_revision?: string | null
    icon_write_epoch?: number
    count?: number
    children?: NavigationItem[]
  }

  interface Props {
    items?: NavigationItem[]
    activeId?: string | number | null
    navigation?: NavigationSetting
    onNavigate?: (id: string | number) => void
    onPersistentExpansionChange?: (expanded: boolean) => void
    onTopNavHeightChange?: (height: number) => void
    onTopNavBottomChange?: (bottom: number) => void
    /**
     * 对匿名访客可见的分类 id 集合。登录态下导航会列出私密分类，不在该集合里的分类图标
     * 需带授权 key 才能取到真实图片（Issue #28）。
     */
    publicCategoryIds?: Set<number>
    iconAccessKey?: string
  }

  let {
    items = [],
    activeId = null,
    navigation = { position: 'left', always_expanded: false, top_layout: 'scroll' },
    onNavigate,
    onPersistentExpansionChange,
    onTopNavHeightChange,
    onTopNavBottomChange,
    publicCategoryIds = new Set(),
    iconAccessKey = '',
  }: Props = $props()

  const MOBILE_WIDTH = 800
  const DRAG_THRESHOLD_PX = 6
  const RESIZE_DEBOUNCE_MS = 120
  const TOP_SUBMENU_WIDTH = 220

  let isMobileView = $state(false)
  let mobileSidebarOpen = $state(false)
  let mobileSidebarToggle: HTMLButtonElement | null = $state(null)
  let hoverExpanded = $state(false)
  let manuallyCollapsed = $state(false)
  let mounted = $state(false)
  // 以下普通变量只在副作用与处理器里比较 / 读写，不进模板。
  let leftPreferenceLoaded = false
  // 元素引用：副作用依赖它们出现（与原 `$:` 的语法依赖一致），且位于 {#if} 内，用 $state（DOM 节点不被代理）。
  let topTrack: HTMLElement | null = $state(null)
  let navigationRoot: HTMLElement | null = $state(null)
  let topMenuElement: HTMLElement | null = $state(null)
  // onMount 赋值后需让观察器重绑副作用重跑一次（同原 `$:`）；观察器对象不做深层代理。
  let resizeObserver: ResizeObserver | null = $state.raw(null)
  let resizeTimer: ReturnType<typeof setTimeout> | null = null
  let overflowFrame: number | null = null
  let overflow = $state(false)
  let canScrollLeft = $state(false)
  let canScrollRight = $state(false)
  let dragging = $state(false)
  let suppressNextClick = false
  let clickSuppressionTimer: ReturnType<typeof setTimeout> | null = null
  let dragPointerId: number | null = null
  let dragStartX = 0
  let dragStartScrollLeft = 0
  let reportedPersistentExpansion: boolean | null = null
  // 展开集合整体替换；不做深层代理。
  let expandedParentIds = $state.raw(new Set<string>())
  let revealedActiveParentId = ''
  let openTopMenuId = $state('')
  let topMenuStyle = $state('')
  let topMenuAnchor: HTMLElement | null = null
  let topMenuToggle: HTMLButtonElement | null = null

  // 以下派生值与副作用按原 `$:` 的拓扑顺序声明；副作用与原语句一样先于 DOM 更新执行（$effect.pre），
  // 只读取原语句语法上出现的响应式变量，写回自身所读变量或调用函数的部分放在 untrack 中。
  const isTop = $derived(navigation.position === 'top')
  // 分行仅在桌面/宽屏生效；移动端强制横向滚动（FR-B7）。
  const isWrap = $derived(isTop && navigation.top_layout === 'wrap' && !isMobileView)
  const isPersistentLeft = $derived(!isTop && !isMobileView && navigation.always_expanded)

  // 挂载后首次进入常驻展开时读取本地收起偏好（原拓扑序在 isExpanded 之前）。
  $effect.pre(() => {
    if (mounted && isPersistentLeft && !leftPreferenceLoaded) {
      untrack(() => {
        manuallyCollapsed = readLeftNavigationCollapsed(window.localStorage)
        leftPreferenceLoaded = true
      })
    }
  })

  const isExpanded = $derived(isMobileView
    ? mobileSidebarOpen
    : isPersistentLeft
      ? !manuallyCollapsed
      : hoverExpanded)

  // 常驻展开状态变化时上报（比较变量为普通变量，同值不重复上报）。
  $effect.pre(() => {
    const nextPersistentExpansion = isPersistentLeft && isExpanded
    const report = onPersistentExpansionChange
    untrack(() => {
      if (nextPersistentExpansion !== reportedPersistentExpansion) {
        reportedPersistentExpansion = nextPersistentExpansion
        report?.(nextPersistentExpansion)
      }
    })
  })

  $effect.pre(() => {
    if (isTop && mobileSidebarOpen) {
      mobileSidebarOpen = false
    }
  })

  const activeParentId = $derived(items.find((item) => (
    item.children?.some((child) => String(child.id) === String(activeId))
  ))?.id)

  // 原语句依赖 isTop / topTrack / items（读 items.length 只为建立依赖）。
  $effect.pre(() => {
    if (isTop && topTrack) {
      void items.length
      untrack(() => {
        void tick().then(() => {
          updateOverflowState()
          scrollActiveItemIntoView('auto')
        })
      })
    }
  })

  $effect.pre(() => {
    if (isTop && activeId != null && topTrack) {
      void activeId
      untrack(() => {
        void tick().then(() => scrollActiveItemIntoView('smooth'))
      })
    }
  })

  // revealedActiveParentId 为普通变量：本段把它清空时，下面「展开当前父级」那段必然因 isTop / activeParentId
  // 同时变化而重跑且条件为假，与原先两条 `$:` 同序执行的结果一致。
  $effect.pre(() => {
    if (isTop || activeParentId == null) revealedActiveParentId = ''
  })

  $effect.pre(() => {
    if (openTopMenuId && (!isTop || !items.some((item) => (
      String(item.id) === openTopMenuId && Boolean(item.children?.length)
    )))) {
      untrack(() => closeTopMenu())
    }
  })

  $effect.pre(() => {
    const parentId = activeParentId
    if (!isTop && parentId != null) {
      untrack(() => {
        if (String(parentId) === revealedActiveParentId) return
        revealedActiveParentId = String(parentId)
        expandedParentIds = new Set([...expandedParentIds, revealedActiveParentId])
      })
    }
  })

  function checkIsMobile(): void {
    isMobileView = window.innerWidth < MOBILE_WIDTH
  }

  function handleResize(): void {
    const wasMobile = isMobileView
    checkIsMobile()
    if (!isMobileView) {
      mobileSidebarOpen = false
    } else if (!wasMobile) {
      hoverExpanded = false
    }
    updateOverflowState()
    updateTopMenuPosition()
  }

  function scheduleResize(): void {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      resizeTimer = null
      handleResize()
    }, RESIZE_DEBOUNCE_MS)
  }

  function handleMobileBtnClick(): void {
    if (isMobileView && !isTop) {
      mobileSidebarOpen = !mobileSidebarOpen
      if (mobileSidebarOpen) {
        void tick().then(() => navigationRoot?.querySelector<HTMLButtonElement>('.toc-item:not(:disabled)')?.focus())
      } else {
        void tick().then(() => mobileSidebarToggle?.focus())
      }
    }
  }

  function closeMobileSidebar(event?: Event): void {
    event?.preventDefault()
    event?.stopPropagation()
    if (!mobileSidebarOpen) return
    mobileSidebarOpen = false
    void tick().then(() => mobileSidebarToggle?.focus())
  }

  function handleMouseEnter(): void {
    if (!isMobileView && !isPersistentLeft) hoverExpanded = true
  }

  function handleMouseLeave(): void {
    if (!isMobileView && !isPersistentLeft) hoverExpanded = false
  }

  function togglePersistentLeft(): void {
    if (!isPersistentLeft) return
    manuallyCollapsed = !manuallyCollapsed
    writeLeftNavigationCollapsed(window.localStorage, manuallyCollapsed)
  }

  function clearClickSuppression(): void {
    suppressNextClick = false
    if (clickSuppressionTimer) {
      clearTimeout(clickSuppressionTimer)
      clickSuppressionTimer = null
    }
  }

  function handleItemClick(id: string | number): void {
    if (suppressNextClick) {
      clearClickSuppression()
      return
    }

    onNavigate?.(id)
    closeTopMenu()
    if (isMobileView && !isTop) closeMobileSidebar()
  }

  function getCategoryIconValue(item: NavigationItem) {
    return {
      id: item.categoryId,
      title: item.title,
      icon: item.icon ?? null,
      icon_display: item.icon_display,
      icon_revision: item.icon_revision,
      icon_write_epoch: item.icon_write_epoch,
    }
  }

  function toggleParent(item: NavigationItem, event?: MouseEvent): void {
    if (!item.children?.length) return
    const id = String(item.id)
    if (isTop) {
      if (openTopMenuId === id) {
        closeTopMenu()
        return
      }
      const button = event?.currentTarget as HTMLButtonElement | null
      topMenuAnchor = button?.closest<HTMLElement>('.top-item-group') ?? button
      topMenuToggle = button
      updateTopMenuPosition()
      openTopMenuId = id
      if (event?.detail === 0) {
        void tick().then(() => getTopMenuItems()[0]?.focus())
      }
      return
    }

    const next = new Set(expandedParentIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedParentIds = next
  }

  function closeTopMenu(restoreFocus = false): void {
    const toggle = topMenuToggle
    openTopMenuId = ''
    topMenuAnchor = null
    topMenuToggle = null
    topMenuElement = null
    topMenuStyle = ''
    if (restoreFocus) void tick().then(() => toggle?.focus())
  }

  function getTopMenuItems(): HTMLButtonElement[] {
    if (!topMenuElement) return []
    return Array.from(topMenuElement.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
  }

  function handleTopMenuKeyDown(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const menuItems = getTopMenuItems()
    if (menuItems.length === 0) return
    event.preventDefault()
    const currentIndex = menuItems.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? menuItems.length - 1
        : event.key === 'ArrowUp'
          ? (currentIndex - 1 + menuItems.length) % menuItems.length
          : (currentIndex + 1) % menuItems.length
    menuItems[nextIndex]?.focus()
  }

  function updateTopMenuPosition(): void {
    if (!topMenuAnchor || !navigationRoot || !isTop) return
    const anchorRect = topMenuAnchor.getBoundingClientRect()
    const navigationRect = navigationRoot.getBoundingClientRect()
    const position = getAnchoredOverlayPosition({
      anchorLeft: anchorRect.left,
      anchorRight: anchorRect.right,
      anchorBottom: anchorRect.bottom,
      overlayWidth: TOP_SUBMENU_WIDTH,
      viewportWidth: window.innerWidth,
    })
    topMenuStyle = `top: ${position.top - navigationRect.top - navigationRoot.clientTop}px; left: ${position.left - navigationRect.left - navigationRoot.clientLeft}px;`
  }

  function handleTopTrackScroll(): void {
    updateOverflowState()
    updateTopMenuPosition()
  }

  function handleTopTrackWheel(event: WheelEvent): void {
    if (isWrap || !topTrack) return

    const track = topTrack
    if (track.scrollWidth <= track.clientWidth) return

    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (delta === 0) return

    const maxScrollLeft = track.scrollWidth - track.clientWidth
    const nextScrollLeft = Math.min(maxScrollLeft, Math.max(0, track.scrollLeft + delta))
    if (nextScrollLeft === track.scrollLeft) return

    event.preventDefault()
    track.scrollLeft = nextScrollLeft
  }

  function handleDocumentPointerDown(event: PointerEvent): void {
    if (openTopMenuId && navigationRoot && !navigationRoot.contains(event.target as Node)) {
      closeTopMenu()
    }
  }

  function handleDocumentKeyDown(event: KeyboardEvent): void {
    if (isKeyboardEventFromOpenDialog(event)) return
    const target = event.target instanceof Node ? event.target : document.activeElement
    if (event.key === 'Escape' && openTopMenuId) {
      closeTopMenu(true)
      return
    }
    if (!mobileSidebarOpen || !isMobileView || isTop) return

    if (event.key === 'Escape') {
      closeMobileSidebar(event)
      return
    }

    if (event.key !== 'Tab') return
    if (!navigationRoot || !(target instanceof Node) || !navigationRoot.contains(target)) return
    const focusable = Array.from(navigationRoot.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.tabIndex >= 0)
    if (focusable.length === 0) return

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const activeElement = document.activeElement
    if (!navigationRoot.contains(activeElement)) {
      event.preventDefault()
      first.focus()
    } else if (event.shiftKey && activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function updateOverflowState(): void {
    if (!topTrack) {
      overflow = false
      canScrollLeft = false
      canScrollRight = false
      return
    }

    const metrics = getHorizontalNavigationMetrics(topTrack)
    overflow = metrics.overflow
    canScrollLeft = metrics.canScrollLeft
    canScrollRight = metrics.canScrollRight
  }
  function reportTopNavHeight(): void {
    if (!isTop || !navigationRoot) return
    const rect = navigationRoot.getBoundingClientRect()
    onTopNavHeightChange?.(rect.height)
    onTopNavBottomChange?.(rect.height > 0 ? Math.max(0, rect.bottom) : 0)
  }

  function scheduleOverflowUpdate(): void {
    if (overflowFrame != null) cancelAnimationFrame(overflowFrame)
    overflowFrame = requestAnimationFrame(() => {
      overflowFrame = null
      updateOverflowState()
      reportTopNavHeight()
    })
  }

  function scrollTopTrack(direction: -1 | 1): void {
    if (!topTrack) return
    const metrics = getHorizontalNavigationMetrics(topTrack)
    topTrack.scrollBy({ left: direction * metrics.scrollStep, behavior: 'smooth' })
  }

  function scrollActiveItemIntoView(behavior: ScrollBehavior): void {
    if (!topTrack || activeId == null) return
    const navigationId = activeParentId ?? activeId
    const activeItem = Array.from(topTrack.querySelectorAll<HTMLElement>('[data-navigation-id]'))
      .find((element) => element.dataset.navigationId === String(navigationId))
    if (!activeItem) return

    const trackRect = topTrack.getBoundingClientRect()
    const itemRect = activeItem.getBoundingClientRect()
    if (itemRect.left < trackRect.left || itemRect.right > trackRect.right) {
      // Move only this horizontal track, so revealing a tab cannot scroll the page.
      topTrack.scrollTo({
        left: topTrack.scrollLeft + itemRect.left - trackRect.left - (topTrack.clientWidth - itemRect.width) / 2,
        behavior: window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ? behavior : 'instant',
      })
    }
  }

  function handlePointerDown(event: PointerEvent): void {
    if (isWrap || !topTrack || event.pointerType !== 'mouse' || event.button !== 0) return
    clearClickSuppression()
    dragging = false
    dragPointerId = event.pointerId
    dragStartX = event.clientX
    dragStartScrollLeft = topTrack.scrollLeft
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!topTrack || dragPointerId !== event.pointerId) return
    // Mutate through a local DOM reference (historically so Svelte would not invalidate
    // the bound element variable and rerun active-item auto-scrolling mid-drag).
    const track = topTrack
    const delta = event.clientX - dragStartX
    if (!dragging && Math.abs(delta) >= DRAG_THRESHOLD_PX) {
      dragging = true
      suppressNextClick = true
      // Capture only after a real drag starts so ordinary item clicks keep
      // their original button target and still produce a click event.
      if (!track.hasPointerCapture(event.pointerId)) {
        track.setPointerCapture(event.pointerId)
      }
      track.style.scrollBehavior = 'auto'
    }
    if (!dragging) return
    event.preventDefault()
    track.scrollLeft = dragStartScrollLeft - delta
  }

  function finishPointerDrag(event: PointerEvent): void {
    if (!topTrack || dragPointerId !== event.pointerId) return
    const track = topTrack
    const didDrag = dragging
    if (track.hasPointerCapture(event.pointerId)) {
      track.releasePointerCapture(event.pointerId)
    }
    dragPointerId = null
    dragging = false
    track.style.removeProperty('scroll-behavior')
    updateOverflowState()
    if (didDrag) {
      clickSuppressionTimer = setTimeout(() => {
        suppressNextClick = false
        clickSuppressionTimer = null
      }, 0)
    }
  }

  onMount(() => {
    checkIsMobile()
    mounted = true
    window.addEventListener('resize', scheduleResize)
    document.addEventListener('pointerdown', handleDocumentPointerDown)
    document.addEventListener('keydown', handleDocumentKeyDown)

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleOverflowUpdate)
      if (topTrack) resizeObserver.observe(topTrack)
      if (navigationRoot) resizeObserver.observe(navigationRoot)
    }
    updateOverflowState()
    reportTopNavHeight()
  })

  // 原语句依赖 resizeObserver / topTrack / navigationRoot：onMount 建好观察器后、顶部轨道或导航根节点
  // 换新后都重新绑定观察目标（观察器的回调只排一帧测量，重复触发会被合并）。
  $effect.pre(() => {
    const observer = resizeObserver
    const track = topTrack
    const root = navigationRoot
    if (observer && track) {
      untrack(() => {
        observer.disconnect()
        observer.observe(track)
        if (root) observer.observe(root)
      })
    }
  })

  // 分行开关/项数变化后，等布局稳定再上报顶部导航高度，供首页调整留白。
  $effect.pre(() => {
    if (isTop) {
      void isWrap
      void items.length
      untrack(() => {
        void tick().then(reportTopNavHeight)
      })
    }
  })

  onDestroy(() => {
    mounted = false
    window.removeEventListener('resize', scheduleResize)
    document.removeEventListener('pointerdown', handleDocumentPointerDown)
    document.removeEventListener('keydown', handleDocumentKeyDown)
    resizeObserver?.disconnect()
    if (resizeTimer) clearTimeout(resizeTimer)
    if (overflowFrame != null) cancelAnimationFrame(overflowFrame)
    if (clickSuppressionTimer) clearTimeout(clickSuppressionTimer)
  })
</script>

{#if isTop}
  <aside class="top-navigation" class:wrap={isWrap} bind:this={navigationRoot} data-testid="top-navigation" aria-label="分类导航">
    <button
      type="button"
      class="scroll-arrow scroll-arrow-left"
      class:hidden={!overflow || isWrap}
      disabled={!canScrollLeft}
      onclick={() => scrollTopTrack(-1)}
      aria-label="向左滚动分类"
      title="向左滚动分类"
    >
      ‹
    </button>

    <nav
      class="top-track"
      class:wrap={isWrap}
      class:dragging
      bind:this={topTrack}
      onscroll={handleTopTrackScroll}
      onwheel={handleTopTrackWheel}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={finishPointerDrag}
      onpointercancel={finishPointerDrag}
    >
      {#each items as item (item.id)}
        <div class="top-item-group" data-navigation-id={item.id}>
          <button
            type="button"
            class="top-item"
            title={item.title}
            class:active={String(activeId) === String(item.id) || String(activeParentId) === String(item.id)}
            aria-current={String(activeId) === String(item.id) ? 'location' : undefined}
            onclick={() => handleItemClick(item.id)}
          >
            {#if item.icon || item.icon_display === 'image'}
              <CategoryIcon category={getCategoryIconValue(item)} size="var(--category-root-icon-size, 22px)" className="top-category-icon" iconAccessKey={publicCategoryIds.has(Number(item.categoryId)) ? '' : iconAccessKey} />
            {/if}
            <span>{item.title}</span>
            {#if item.count != null}<small>{item.count}</small>{/if}
          </button>
          {#if item.children?.length}
            <button
              type="button"
              class="top-submenu-toggle"
              aria-label={`${openTopMenuId === String(item.id) ? '收起' : '展开'} ${item.title} 的子分类`}
              aria-expanded={openTopMenuId === String(item.id)}
              onclick={(event) => toggleParent(item, event)}
            >
              ▾
            </button>
          {/if}
        </div>
      {/each}
    </nav>

    <button
      type="button"
      class="scroll-arrow scroll-arrow-right"
      class:hidden={!overflow || isWrap}
      disabled={!canScrollRight}
      onclick={() => scrollTopTrack(1)}
      aria-label="向右滚动分类"
      title="向右滚动分类"
    >
      ›
    </button>

    {#if openTopMenuId}
      {@const parent = items.find((item) => String(item.id) === openTopMenuId)}
      {#if parent?.children?.length}
        <div
          class="top-submenu"
          style={topMenuStyle}
          role="menu"
          tabindex="-1"
          aria-label={`${parent.title} 子分类`}
          bind:this={topMenuElement}
          onkeydown={handleTopMenuKeyDown}
        >
          {#each parent.children as child (child.id)}
            <button
              type="button"
              role="menuitem"
              title={child.title}
              class:active={String(activeId) === String(child.id)}
              onclick={() => handleItemClick(child.id)}
            >
              <span class="top-submenu-title">
                {#if child.icon || child.icon_display === 'image'}
                  <CategoryIcon category={getCategoryIconValue(child)} size="var(--category-child-icon-size, 22px)" className="top-submenu-icon" iconAccessKey={publicCategoryIds.has(Number(child.categoryId)) ? '' : iconAccessKey} />
                {/if}
                <span>{child.title}</span>
              </span>
              {#if child.count != null}<small>{child.count}</small>{/if}
            </button>
          {/each}
        </div>
      {/if}
    {/if}
  </aside>
{:else}
  <button
    type="button"
    class="toc-mobile-btn"
    class:hidden={!isMobileView}
    onclick={handleMobileBtnClick}
    bind:this={mobileSidebarToggle}
    aria-label="目录导航"
    aria-expanded={mobileSidebarOpen}
  >
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 5.5h16v2H4zm0 5.5h16v2H4zm0 5.5h16v2H4z" />
    </svg>
  </button>

  {#if isMobileView && mobileSidebarOpen}
    <button type="button" class="sidebar-overlay" tabindex="-1" onclick={closeMobileSidebar} aria-label="关闭目录导航"></button>
  {/if}

  <aside
    class="toc-sidebar"
    class:expanded={isExpanded}
    class:persistent={isPersistentLeft}
    class:mobile-hidden={isMobileView && !mobileSidebarOpen}
    inert={isMobileView && !mobileSidebarOpen}
    aria-label="分类导航"
    onmouseenter={handleMouseEnter}
    onmouseleave={handleMouseLeave}
    bind:this={navigationRoot}
  >
    {#if isMobileView}
      <button type="button" class="toc-close-btn" onclick={closeMobileSidebar} aria-label="收起目录">‹</button>
    {:else if isPersistentLeft}
      <button
        type="button"
        class="toc-collapse-btn"
        onclick={togglePersistentLeft}
        aria-label={isExpanded ? '收缩分类导航' : '展开分类导航'}
        aria-expanded={isExpanded}
        title={isExpanded ? '收缩分类导航' : '展开分类导航'}
      >
        {isExpanded ? '‹' : '›'}
      </button>
    {/if}

    <nav class="toc-nav">
      {#each items as item (item.id)}
        <div class="toc-group">
          <div class="toc-parent-row">
            <button
              type="button"
              class="toc-item"
              title={item.title}
              class:active={String(activeId) === String(item.id)}
              aria-current={String(activeId) === String(item.id) ? 'location' : undefined}
              onclick={() => handleItemClick(item.id)}
            >
              {#if item.icon || item.icon_display === 'image'}
                <span class="toc-icon-slot">
                  <CategoryIcon category={getCategoryIconValue(item)} size="var(--category-root-icon-size, 26px)" className="toc-category-icon" iconAccessKey={publicCategoryIds.has(Number(item.categoryId)) ? '' : iconAccessKey} />
                </span>
              {:else}
                <span class="toc-slip"></span>
              {/if}
              <span class="toc-title">{item.title}</span>
              {#if item.count != null}<small>{item.count}</small>{/if}
            </button>
            {#if item.children?.length}
              <button
                type="button"
                class="toc-expand-button"
                aria-label={`${expandedParentIds.has(String(item.id)) ? '收起' : '展开'} ${item.title} 的子分类`}
                aria-expanded={expandedParentIds.has(String(item.id))}
                onclick={() => toggleParent(item)}
              >
                {expandedParentIds.has(String(item.id)) ? '▾' : '▸'}
              </button>
            {/if}
          </div>
          {#if item.children?.length && expandedParentIds.has(String(item.id)) && isExpanded}
            <div class="toc-children">
              {#each item.children as child (child.id)}
                <button
                  type="button"
                  class="toc-child-item"
                  title={child.title}
                  class:active={String(activeId) === String(child.id)}
                  aria-current={String(activeId) === String(child.id) ? 'location' : undefined}
                  onclick={() => handleItemClick(child.id)}
                >
                  <span class="toc-child-title">
                    {#if child.icon || child.icon_display === 'image'}
                      <CategoryIcon category={getCategoryIconValue(child)} size="var(--category-child-icon-size, 21px)" className="toc-child-icon" iconAccessKey={publicCategoryIds.has(Number(child.categoryId)) ? '' : iconAccessKey} />
                    {/if}
                    <span>{child.title}</span>
                  </span>
                  {#if child.count != null}<small>{child.count}</small>{/if}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </nav>
  </aside>
{/if}

<style>
  .toc-mobile-btn,
  .toc-sidebar,
  .top-navigation {
    --toc-surface: rgb(var(--card-bg-rgb, 255 255 255) / calc(var(--card-bg-opacity, 0.9) * 0.82));
    --toc-surface-strong: rgb(var(--card-bg-rgb, 255 255 255) / calc(var(--card-bg-opacity, 0.9) * 0.94));
    --toc-item-bg: rgba(255, 255, 255, 0.58);
    --toc-item-hover-bg: rgba(239, 246, 255, 0.82);
    --toc-item-border: rgba(148, 163, 184, 0.24);
    --toc-border: rgba(255, 255, 255, 0.48);
    --toc-text: var(--home-text-color, #0f172a);
    --toc-accent: var(--home-accent-color, #2563eb);
    --toc-accent-text: var(--home-accent-text-color, var(--toc-text));
    --toc-shadow: 0 6px 18px rgba(15, 23, 42, 0.12);
    --toc-slip: rgba(248, 250, 252, 0.9);
  }

  :global([data-theme='dark']) .toc-mobile-btn,
  :global([data-theme='dark']) .toc-sidebar,
  :global([data-theme='dark']) .top-navigation {
    --toc-surface: rgba(15, 23, 42, 0.82);
    --toc-surface-strong: rgba(15, 23, 42, 0.94);
    --toc-item-bg: rgba(30, 41, 59, 0.58);
    --toc-item-hover-bg: rgba(51, 65, 85, 0.78);
    --toc-item-border: rgba(148, 163, 184, 0.18);
    --toc-border: rgba(148, 163, 184, 0.2);
    --toc-text: var(--home-text-color, #e5eefb);
    --toc-accent: var(--home-accent-color, #7dd3fc);
    --toc-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
    --toc-slip: rgba(226, 232, 240, 0.82);
  }

  :global(html[data-background-preset^='paper-']) :is(.toc-mobile-btn, .toc-sidebar, .top-navigation) {
    --toc-surface: rgb(var(--card-bg-rgb) / calc(var(--card-bg-opacity, 0.9) * 0.88));
    --toc-surface-strong: rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9));
    --toc-item-bg: color-mix(in srgb, var(--home-accent-color) 8%, rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9)));
    --toc-item-hover-bg: color-mix(in srgb, var(--home-accent-color) 14%, rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9)));
    --toc-item-border: color-mix(in srgb, var(--home-accent-color) 20%, transparent);
    --toc-border: color-mix(in srgb, var(--home-accent-color) 24%, transparent);
    --toc-accent: var(--home-accent-color);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  :global(html[data-theme='dark'][data-background-preset^='paper-']) :is(.toc-mobile-btn, .toc-sidebar, .top-navigation) {
    --toc-surface: rgb(var(--card-bg-rgb) / calc(var(--card-bg-opacity, 0.9) * 0.88));
    --toc-surface-strong: rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9));
    --toc-item-bg: color-mix(in srgb, var(--home-accent-color) 8%, rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9)));
    --toc-item-hover-bg: color-mix(in srgb, var(--home-accent-color) 14%, rgb(var(--card-bg-rgb) / var(--card-bg-opacity, 0.9)));
    --toc-item-border: color-mix(in srgb, var(--home-accent-color) 18%, transparent);
    --toc-border: color-mix(in srgb, var(--home-accent-color) 22%, transparent);
    --toc-accent: var(--home-accent-color);
  }

  .top-navigation {
    position: fixed;
    top: 12px;
    left: 50%;
    z-index: 60;
    transform: translateX(-50%);
    box-sizing: border-box;
    width: calc(100% - 32px);
    max-width: var(--content-max-width, 1200px);
    height: 52px;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--toc-border);
    border-radius: 12px;
    padding: 5px;
    background: var(--toc-surface);
    box-shadow: var(--toc-shadow);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
  }

  /* 分行显示（桌面/宽屏）：高度自适应、允许换行、去掉横向滚动交互 */
  .top-navigation.wrap {
    height: auto;
    min-height: 52px;
    grid-template-columns: minmax(0, 1fr);
  }

  .top-track.wrap {
    flex-wrap: wrap;
    overflow-x: visible;
    overflow-y: visible;
    cursor: default;
    touch-action: auto;
    user-select: auto;
    row-gap: 6px;
  }

  .top-track {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
    scroll-behavior: smooth;
    cursor: grab;
    touch-action: pan-x;
    user-select: none;
  }

  .top-track::-webkit-scrollbar {
    display: none;
  }

  .top-track.dragging {
    cursor: grabbing;
    scroll-behavior: auto;
  }

  .top-item-group {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    min-height: 38px;
    border: 1px solid transparent;
    border-radius: 8px;
  }

  .top-item-group:focus-within,
  .top-item-group:hover {
    border-color: var(--toc-item-border);
    background: var(--toc-item-bg);
  }

  .top-item {
    min-height: 38px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border: 0;
    border-radius: 8px;
    padding: 0 12px;
    background: transparent;
    color: var(--toc-text);
    font: inherit;
    font-size: var(--category-root-font-size, 14px);
    white-space: nowrap;
    cursor: pointer;
  }

  .top-item:hover,
  .top-item:focus-visible {
    background: transparent;
    outline: none;
  }

  .top-item.active {
    background: var(--toc-item-hover-bg);
    color: var(--toc-accent-text);
  }

  .top-item small {
    color: var(--card-description-color, var(--toc-text));
    opacity: 1;
    font-size: 11px;
  }

  .top-item :global(.top-category-icon),
  .top-submenu-title :global(.top-submenu-icon) {
    width: var(--category-root-icon-size, 22px);
    height: var(--category-root-icon-size, 22px);
    min-width: var(--category-root-icon-size, 22px);
    border-radius: 6px;
  }
  .top-submenu-title :global(.top-submenu-icon) {
    width: var(--category-child-icon-size, 22px);
    height: var(--category-child-icon-size, 22px);
    min-width: var(--category-child-icon-size, 22px);
  }

  .top-submenu-toggle {
    width: 30px;
    min-height: 32px;
    margin-right: 3px;
    border: 0;
    border-left: 1px solid var(--toc-item-border);
    border-radius: 0 6px 6px 0;
    background: transparent;
    color: var(--toc-text);
    cursor: pointer;
  }

  .top-submenu-toggle:hover,
  .top-submenu-toggle:focus-visible,
  .top-submenu-toggle[aria-expanded='true'] {
    background: var(--toc-item-hover-bg);
    color: var(--toc-accent-text);
    outline: none;
  }

  .top-submenu {
    position: absolute;
    z-index: 80;
    box-sizing: border-box;
    width: 220px;
    max-height: min(360px, calc(100vh - 80px));
    display: grid;
    gap: 4px;
    overflow-y: auto;
    padding: 6px;
    border: 1px solid var(--toc-border);
    border-radius: 8px;
    background: var(--toc-surface-strong);
    box-shadow: var(--toc-shadow);
    backdrop-filter: blur(16px);
  }

  .top-submenu button {
    min-height: 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 0 10px;
    background: transparent;
    color: var(--toc-text);
    font-size: var(--category-child-font-size, 14px);
    cursor: pointer;
  }

  .top-submenu button:hover,
  .top-submenu button:focus-visible,
  .top-submenu button.active {
    border-color: var(--toc-item-border);
    background: var(--toc-item-hover-bg);
    color: var(--toc-accent-text);
    outline: none;
  }

  .top-submenu small {
    color: var(--card-description-color, var(--toc-text));
    opacity: 1;
  }

  .top-submenu-title {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .top-submenu-title > span:last-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .scroll-arrow {
    width: 36px;
    height: 36px;
    border: 1px solid var(--toc-item-border);
    border-radius: 8px;
    background: var(--toc-item-bg);
    color: var(--toc-text);
    font: inherit;
    font-size: 24px;
    line-height: 1;
    cursor: pointer;
  }

  .scroll-arrow:hover:not(:disabled),
  .scroll-arrow:focus-visible {
    border-color: var(--toc-accent);
    background: var(--toc-item-hover-bg);
    outline: none;
  }

  .scroll-arrow:disabled {
    opacity: 0.32;
    cursor: default;
  }

  .scroll-arrow.hidden {
    display: none;
  }

  .toc-mobile-btn {
    position: fixed;
    top: 20px;
    left: 20px;
    z-index: 40;
    width: 46px;
    height: 46px;
    border: 1px solid var(--toc-border);
    border-radius: 12px;
    background: var(--toc-surface);
    color: var(--toc-text);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: var(--toc-shadow);
  }

  .toc-mobile-btn svg {
    width: 21px;
    height: 21px;
  }

  .toc-mobile-btn.hidden {
    display: none;
  }

  .sidebar-overlay {
    position: fixed;
    inset: 0;
    z-index: 30;
    border: 0;
    padding: 0;
    background: rgba(0, 0, 0, 0.5);
    cursor: pointer;
  }

  .toc-sidebar {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 50;
    box-sizing: border-box;
    width: 40px;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 10px 0;
    overflow: hidden;
    border: 1px solid transparent;
    border-left: 0;
    border-radius: 0 16px 16px 0;
    background: transparent;
    transition: width var(--transition-base), background var(--transition-base), border-color var(--transition-base), box-shadow var(--transition-base);
  }

  .toc-sidebar.expanded {
    width: var(--toc-expanded-width, 232px);
    border-color: var(--toc-border);
    background: var(--toc-surface);
    box-shadow: var(--toc-shadow);
    backdrop-filter: blur(16px);
  }

  .toc-sidebar.mobile-hidden {
    display: none;
  }

  .toc-close-btn,
  .toc-collapse-btn {
    position: absolute;
    top: 12px;
    right: 8px;
    width: 32px;
    height: 32px;
    border: 1px solid var(--toc-item-border);
    border-radius: 8px;
    background: var(--toc-item-bg);
    color: var(--toc-text);
    font: inherit;
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
  }

  .toc-sidebar.persistent:not(.expanded) .toc-collapse-btn {
    right: 4px;
  }

  .toc-nav {
    width: var(--toc-expanded-width, 232px);
    max-height: calc(100dvh - 96px);
    display: grid;
    gap: 6px;
    overflow-y: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  .toc-nav::-webkit-scrollbar {
    display: none;
  }

  .toc-group {
    display: grid;
    gap: 3px;
  }

  .toc-parent-row {
    width: calc(var(--toc-expanded-width, 232px) - 10px);
    display: flex;
    align-items: center;
  }

  .toc-item {
    width: calc(var(--toc-expanded-width, 232px) - 42px);
    min-height: 34px;
    display: flex;
    align-items: center;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 0 8px 0 0;
    background: transparent;
    color: var(--toc-text);
    cursor: pointer;
  }

  .toc-item small {
    margin-left: auto;
    opacity: 0;
    font-size: 11px;
  }

  .toc-sidebar.expanded .toc-item small {
    color: var(--card-description-color, var(--toc-text));
    opacity: 1;
  }

  .toc-expand-button {
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--toc-text);
    opacity: 0;
    cursor: pointer;
  }

  .toc-sidebar.expanded .toc-expand-button {
    opacity: 0.78;
  }

  .toc-expand-button:hover,
  .toc-expand-button:focus-visible {
    background: var(--toc-item-hover-bg);
    color: var(--toc-accent-text);
    outline: none;
  }

  .toc-children {
    display: grid;
    gap: 3px;
    margin-left: 40px;
    padding-left: 10px;
    border-left: 1px solid var(--toc-item-border);
  }

  .toc-child-item {
    width: calc(var(--toc-expanded-width, 232px) - 60px);
    min-height: 32px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 0 8px;
    background: transparent;
    color: var(--toc-text);
    font-size: var(--category-child-font-size, 14px);
    text-align: left;
    cursor: pointer;
  }

  .toc-child-item:hover,
  .toc-child-item:focus-visible,
  .toc-child-item.active {
    border-color: var(--toc-item-border);
    background: var(--toc-item-hover-bg);
    color: var(--toc-accent-text);
    outline: none;
  }

  .toc-child-title {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .toc-child-title > span:last-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .toc-child-title :global(.toc-child-icon) {
    width: var(--category-child-icon-size, 21px);
    height: var(--category-child-icon-size, 21px);
    min-width: var(--category-child-icon-size, 21px);
    border-radius: 6px;
  }

  .toc-child-item small {
    color: var(--card-description-color, var(--toc-text));
    opacity: 1;
  }

  .toc-sidebar.expanded .toc-item:hover,
  .toc-sidebar.expanded .toc-item:focus-visible,
  .toc-sidebar.expanded .toc-item.active {
    border-color: var(--toc-item-border);
    background: var(--toc-item-hover-bg);
    outline: none;
  }

  .toc-slip {
    width: 40px;
    height: 6px;
    flex: 0 0 40px;
    margin: 12px 0;
    border-radius: 4px;
    background: var(--toc-slip);
    transform: scaleX(0.5);
    transform-origin: left center;
    transition: transform var(--transition-base), background var(--transition-base);
  }

  .toc-item:hover .toc-slip,
  .toc-item:focus-visible .toc-slip {
    transform: scaleX(1);
  }

  .toc-sidebar.expanded .toc-item:not(.active) .toc-slip {
    background: transparent;
  }

  .toc-item.active .toc-slip {
    background: var(--toc-accent);
    transform: scaleX(1);
  }

  .toc-icon-slot {
    width: 40px;
    height: 34px;
    flex: 0 0 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .toc-icon-slot :global(.toc-category-icon) {
    width: var(--category-root-icon-size, 26px);
    height: var(--category-root-icon-size, 26px);
    min-width: var(--category-root-icon-size, 26px);
    border-radius: 7px;
    transition: border-color var(--transition-base), transform var(--transition-base);
  }

  .toc-item:hover .toc-icon-slot :global(.toc-category-icon),
  .toc-item:focus-visible .toc-icon-slot :global(.toc-category-icon) {
    transform: scale(1.04);
  }

  .toc-item.active .toc-icon-slot :global(.toc-category-icon) {
    border-color: color-mix(in srgb, var(--toc-accent) 58%, transparent);
  }

  .toc-title {
    min-width: 0;
    overflow: hidden;
    opacity: 0;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 14px;
    transition: opacity var(--transition-base);
  }

  .toc-sidebar.expanded .toc-title {
    opacity: 1;
  }

  .toc-item.active .toc-title {
    color: var(--toc-accent-text);
  }

  @media (forced-colors: active) {
    :is(.toc-mobile-btn, .toc-sidebar, .top-navigation) {
      --toc-text: CanvasText;
      --toc-accent-text: LinkText;
      --toc-surface: Canvas;
      --toc-surface-strong: Canvas;
    }
    button:focus-visible, .top-item-group:focus-within {
      /* Override the more specific normal-state outline:none rules. */
      outline: 2px solid Highlight !important;
      outline-offset: 2px;
    }
  }

  @media (max-width: 799px) {
    .top-navigation {
      top: 8px;
      width: calc(100% - 16px);
      height: 48px;
      grid-template-columns: minmax(0, 1fr);
      padding: 4px;
    }

    .top-track {
      width: 100%;
      justify-self: start;
      box-sizing: border-box;
      gap: 4px;
      cursor: auto;
      scroll-snap-type: x proximity;
      -webkit-overflow-scrolling: touch;
      flex-wrap: nowrap;
      overflow-x: auto;
      overflow-y: hidden;
    }

    .top-item {
      min-height: 38px;
      padding: 0 11px;
      scroll-snap-align: center;
    }

    .scroll-arrow {
      display: none;
    }

    .toc-sidebar {
      --toc-expanded-width: min(78vw, 280px);
      width: var(--toc-expanded-width);
      padding-top: 54px;
      border-color: var(--toc-border);
      background: var(--toc-surface);
      box-shadow: var(--toc-shadow);
    }

    .toc-nav {
      max-height: calc(100dvh - 72px);
    }

    .toc-title {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .top-track,
    .toc-sidebar,
    .toc-slip,
    .toc-title {
      scroll-behavior: auto;
      transition: none;
    }
  }
</style>
