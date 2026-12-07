<svelte:options runes />

<script lang="ts">
  import type { AdminBookmarkSummary, AdminCategorySummary } from '../../lib/appData'
  import type { CategorySortHandler } from '../../lib/adminTypes'
  import {
    clampAdminListPage,
    createAdminListPage,
    createAdminSortDraft,
    getAdminCategoryBookmarkCount,
    getAdminListTotalPages,
    buildAdminCategoryGroups,
    filterAdminCategoryGroups,
    flattenAdminCategoryGroups,
    getAdminSortIds,
    getHiddenCategoryIds,
    reorderAdminSortDraft,
  } from '../../lib/adminListState'
  import CategoryIcon from '../CategoryIcon.svelte'
  import { iconAccessKey } from '../../lib/iconAccessKey'
  import { sortableList } from '../../lib/sortableList'
  import './adminListPanels.css'
  import { untrack } from 'svelte'

  type AsyncVoid<T = void> = T | Promise<T>
  type AdminCategory = AdminCategorySummary
  type AdminBookmark = AdminBookmarkSummary

  interface Props {
    isAuthenticated?: boolean
    authLoading?: boolean
    categories?: AdminCategory[]
    bookmarks?: AdminBookmark[]
    categoriesLoading?: boolean
    deletingCategoryId?: string | number | null
    onOpenCreateCategory?: (trigger?: HTMLElement) => AsyncVoid
    onEditCategory?: (category: AdminCategory, trigger?: HTMLElement) => AsyncVoid
    onDeleteCategory?: (category: AdminCategory) => AsyncVoid
    onBatchDeleteCategories?: (ids: number[]) => AsyncVoid
    onOpenCreateBookmark?: (categoryId?: string | number) => AsyncVoid
    onSortCategories?: CategorySortHandler
  }

  let {
    isAuthenticated = false,
    authLoading = false,
    categories = [],
    bookmarks = [],
    categoriesLoading = false,
    deletingCategoryId = null,
    onOpenCreateCategory,
    onEditCategory,
    onDeleteCategory,
    onBatchDeleteCategories,
    onOpenCreateBookmark,
    onSortCategories,
  }: Props = $props()

  let sortMode = $state(false)
  // 排序草稿与各集合都整体替换；不做深层代理（行对象来自父组件）。
  let localCategories: AdminCategory[] = $state.raw([])
  let sortParentId: number | null = $state(null)
  let sortScopeTitle = $state('一级分类')
  let savingSort = $state(false)
  let page = $state(1)
  let selectedIds = $state.raw(new Set<number>())
  let search = $state('')
  let expandedRootIds = $state.raw(new Set<string>())
  let collapsedSearchRootIds = $state.raw(new Set<string>())
  // 只在下面的副作用里比较，不进模板。
  let trackedCategorySearch = ''

  // 以下按原 `$:` 的拓扑顺序声明；写回自身的三条语句（页码夹回、选择剔除、换关键词重置手动收起）
  // 改为 $effect.pre，与原语句一样先于 DOM 更新执行，只在值确实变化时写回。
  const categoryGroups = $derived(buildAdminCategoryGroups(categories))
  const hiddenCategoryIds = $derived(getHiddenCategoryIds(categories))
  const filteredGroups = $derived(filterAdminCategoryGroups(categoryGroups, search))
  const totalPages = $derived(getAdminListTotalPages(filteredGroups.length))
  $effect.pre(() => {
    const next = clampAdminListPage(page, totalPages)
    if (next !== page) page = next
  })
  const categoryPage = $derived(createAdminListPage(filteredGroups, page))
  const pagedGroups = $derived(categoryPage.items)
  const pagedCategories = $derived(flattenAdminCategoryGroups(pagedGroups))
  const rootCategories = $derived(categoryGroups.map((group) => group.root))
  const displayCategories = $derived(sortMode ? localCategories : [])
  // 分类列表变化时剔除已不存在的选择；选择本身的变化只来自当前列表里的行，无需再剔除。
  $effect.pre(() => {
    const list = categories
    untrack(() => {
      const next = new Set([...selectedIds].filter((id) => list.some((category) => Number(category.id) === id)))
      if (next.size !== selectedIds.size) selectedIds = next
    })
  })
  const pageIds = $derived(pagedCategories.map((category) => Number(category.id)))
  const pageSelectedCount = $derived(pageIds.filter((id) => selectedIds.has(id)).length)
  const normalizedCategorySearch = $derived(search.trim().toLowerCase())
  $effect.pre(() => {
    const normalized = normalizedCategorySearch
    untrack(() => {
      if (normalized !== trackedCategorySearch) {
        trackedCategorySearch = normalized
        collapsedSearchRootIds = new Set()
      }
    })
  })
  const displayedExpandedRootIds = $derived(normalizedCategorySearch
    ? new Set(filteredGroups
        .map((group) => String(group.root.id))
        .filter((id) => !collapsedSearchRootIds.has(id)))
    : expandedRootIds)

  function enterSort(parentId: number | null, scopeTitle: string) {
    const siblings = parentId == null
      ? rootCategories
      : categoryGroups.find((group) => Number(group.root.id) === parentId)?.children ?? []
    localCategories = createAdminSortDraft(siblings)
    sortParentId = parentId
    sortScopeTitle = scopeTitle
    search = ''
    page = 1
    expandedRootIds = new Set()
    sortMode = true
  }

  function toggleCategoryGroup(id: string | number) {
    const normalizedId = String(id)
    if (normalizedCategorySearch) {
      const next = new Set(collapsedSearchRootIds)
      if (next.has(normalizedId)) next.delete(normalizedId)
      else next.add(normalizedId)
      collapsedSearchRootIds = next
      return
    }

    const next = new Set(expandedRootIds)
    if (next.has(normalizedId)) next.delete(normalizedId)
    else next.add(normalizedId)
    expandedRootIds = next
  }

  function togglePageSelection(event: Event) {
    const checked = (event.currentTarget as HTMLInputElement).checked
    const next = new Set(selectedIds)
    pageIds.forEach((id) => checked ? next.add(id) : next.delete(id))
    selectedIds = next
  }

  function toggleCategorySelection(event: Event, id: number) {
    const next = new Set(selectedIds)
    if ((event.currentTarget as HTMLInputElement).checked) next.add(id)
    else next.delete(id)
    selectedIds = next
  }
  function handleSearchInput(event: Event) {
    search = (event.currentTarget as HTMLInputElement).value
    page = 1
    expandedRootIds = new Set()
  }

  function changePage(delta: number) {
    page += delta
    expandedRootIds = new Set()
  }
  function indeterminate(node: HTMLInputElement, value: boolean) { node.indeterminate = value; return { update(next: boolean) { node.indeterminate = next } } }

  function cancelSort() {
    sortMode = false
    localCategories = []
    sortParentId = null
    sortScopeTitle = '一级分类'
  }

  function handleReorder(orderedIds: Array<string | number>) {
    localCategories = reorderAdminSortDraft(localCategories, orderedIds)
  }

  async function saveSort() {
    if (!onSortCategories) {
      cancelSort()
      return
    }

    savingSort = true
    try {
      await onSortCategories(sortParentId, getAdminSortIds(localCategories))
      cancelSort()
    } finally {
      savingSort = false
    }
  }

  function toCategoryIconValue(category: AdminCategory) {
    return {
      id: Number(category.id),
      title: category.title,
      icon: category.icon ?? '',
      icon_display: category.icon_display,
      icon_revision: category.icon_revision,
      icon_write_epoch: category.icon_write_epoch,
    }
  }

  function hasCategoryIconVisual(category: AdminCategory): boolean {
    return Boolean(category.icon?.trim()) || category.icon_display === 'image'
  }
</script>

<div class="admin-list-view">
  <section class="admin-status-panel">
    <div class="admin-status-item">
      <span class="admin-status-label">登录状态</span>
      <strong>{isAuthenticated ? '已登录' : '未登录'}</strong>
    </div>
    <div class="admin-status-item">
      <span class="admin-status-label">分类数量</span>
      <strong>{categories.length}</strong>
    </div>
    <div class="admin-status-item">
      <span class="admin-status-label">书签数量</span>
      <strong>{bookmarks.length}</strong>
    </div>
  </section>

  <section class="admin-list-panel admin-category-list-panel">
    <div class="admin-list-panel-header">
      <div>
        <p class="admin-panel-eyebrow">分类</p>
        <div class="admin-title-row"><h2>分类列表</h2><div class="admin-bookmark-search-bar"><input type="text" data-testid="admin-category-search" aria-label="搜索分类" placeholder="搜索分类…" value={search} oninput={handleSearchInput} /></div></div>
      </div>
      <div class="admin-header-actions-row">
        {#if !sortMode}
          <button
            type="button"
            class="admin-ghost-button"
            data-testid="admin-category-sort-button"
            onclick={() => enterSort(null, '一级分类')}
            disabled={!isAuthenticated || categoriesLoading || authLoading || rootCategories.length < 2 || selectedIds.size > 0}
          >
            排序
          </button>
          <button type="button" class="admin-primary-button" data-testid="admin-create-category-button" onclick={(event) => onOpenCreateCategory?.(event.currentTarget)} disabled={!isAuthenticated}>
            新增分类
          </button>
          <button type="button" class="admin-danger-button" onclick={() => onBatchDeleteCategories?.([...selectedIds])} disabled={!isAuthenticated || selectedIds.size === 0}>删除已选 ({selectedIds.size})</button>
          {#if selectedIds.size > 0}<button type="button" class="admin-ghost-button" onclick={() => selectedIds = new Set()}>清除选择</button>{/if}
        {/if}
      </div>
    </div>

    <div class="admin-panel-scroll-body">
      {#if categoriesLoading}
        <div class="admin-empty-state">
          <span class="admin-empty-state-icon">📁</span>
          <h3>正在加载分类…</h3>
        </div>
      {:else if categories.length === 0}
        <div class="admin-empty-state">
          <span class="admin-empty-state-icon">📁</span>
          <h3>暂无分类</h3>
          <p>点击右上角「新增分类」创建第一个分类，然后就可以往里添加书签了。</p>
          <div class="admin-empty-action">
            <button type="button" class="admin-primary-button" onclick={(event) => onOpenCreateCategory?.(event.currentTarget)} disabled={!isAuthenticated}>
              新增分类
            </button>
          </div>
        </div>
      {:else if filteredGroups.length === 0}
        <div class="admin-empty-state">
          <span class="admin-empty-state-icon">🔎</span>
          <h3>没有匹配的分类</h3>
          <p>请尝试其他搜索关键词。</p>
        </div>
      {:else}
        <label class="batch-select-all"><input type="checkbox" checked={pageSelectedCount === pageIds.length && pageIds.length > 0} use:indeterminate={pageSelectedCount > 0 && pageSelectedCount < pageIds.length} onchange={togglePageSelection} />全选当前页</label>
        <div
          class="admin-list-stack"
          class:is-sorting={sortMode}
          use:sortableList={{
            enabled: sortMode,
            onSort: handleReorder,
          }}
        >
          {#if sortMode}
            {#each displayCategories as category (category.id)}
              <article class="admin-compact-card sortable" data-sortable-item data-sort-id={category.id}>
                <span class="admin-drag-handle" aria-hidden="true">⋮⋮</span>
                {#if hasCategoryIconVisual(category)}
                  <CategoryIcon category={toCategoryIconValue(category)} size={28} className="admin-icon-badge" iconAccessKey={hiddenCategoryIds.has(Number(category.id)) ? $iconAccessKey : ''} imageLoading="eager" />
                {:else}
                  <span class="admin-icon-badge">📁</span>
                {/if}
                <div class="admin-compact-info">
                  <h3>{category.title}</h3>
                  <span class="admin-count-badge">{getAdminCategoryBookmarkCount(category, bookmarks)} 个直属书签</span>
                </div>
              </article>
            {/each}
          {:else}
            {#each pagedGroups as group (group.root.id)}
              {@const rootId = String(group.root.id)}
              <article class="admin-compact-card admin-root-category-card" data-category-id={group.root.id}>
                <input type="checkbox" aria-label={`选择分类 ${group.root.title}`} checked={selectedIds.has(Number(group.root.id))} onchange={(event) => toggleCategorySelection(event, Number(group.root.id))} />
                {#if group.children.length > 0}
                  <button
                    type="button"
                    class="admin-tree-toggle"
                    aria-label={`${displayedExpandedRootIds.has(rootId) ? '收起' : '展开'} ${group.root.title} 的子分类`}
                    aria-expanded={displayedExpandedRootIds.has(rootId)}
                    aria-controls={`admin-category-children-${rootId}`}
                    title={`${displayedExpandedRootIds.has(rootId) ? '收起' : '展开'} ${group.root.title} 的子分类`}
                    data-testid={`admin-category-expand-${rootId}`}
                    onclick={() => toggleCategoryGroup(rootId)}
                  >
                    <span class="admin-tree-chevron" class:open={displayedExpandedRootIds.has(rootId)} aria-hidden="true"></span>
                  </button>
                {:else}
                  <span class="admin-tree-toggle-spacer" aria-hidden="true"></span>
                {/if}
                {#if hasCategoryIconVisual(group.root)}
                  <CategoryIcon category={toCategoryIconValue(group.root)} size={28} className="admin-icon-badge" iconAccessKey={hiddenCategoryIds.has(Number(group.root.id)) ? $iconAccessKey : ''} imageLoading="eager" />
                {:else}
                  <span class="admin-icon-badge">📁</span>
                {/if}
                <div class="admin-compact-info">
                  <h3>{group.root.title}</h3>
                  <span class="admin-count-badge">{getAdminCategoryBookmarkCount(group.root, bookmarks)} 个直属书签</span>
                  <span class="admin-count-badge">{group.children.length} 个子分类</span>
                  {#if group.root.is_private}<span class="admin-private-badge">仅登录可见</span>{/if}
                </div>
                <div class="admin-inline-actions">
                  {#if group.children.length > 1}
                    <button type="button" class="admin-sm-button" onclick={() => enterSort(Number(group.root.id), group.root.title)} disabled={!isAuthenticated || selectedIds.size > 0}>
                      子分类排序
                    </button>
                  {/if}
                  <button type="button" class="admin-sm-button" onclick={(event) => onEditCategory?.(group.root, event.currentTarget)} disabled={!isAuthenticated}>编辑</button>
                  <button type="button" class="admin-sm-button" onclick={() => onOpenCreateBookmark?.(group.root.id)} disabled={!isAuthenticated}>加书签</button>
                  <button type="button" class="admin-sm-button danger" onclick={() => onDeleteCategory?.(group.root)} disabled={!isAuthenticated || deletingCategoryId === group.root.id}>
                    {#if deletingCategoryId === group.root.id}删除中...{:else}删除{/if}
                  </button>
                </div>
              </article>

              {#if displayedExpandedRootIds.has(rootId)}
                <div class="admin-child-category-list" id={`admin-category-children-${rootId}`}>
                  {#each group.children as category (category.id)}
                    <article class="admin-compact-card admin-child-category-card" data-category-id={category.id}>
                      <input type="checkbox" aria-label={`选择分类 ${category.title}`} checked={selectedIds.has(Number(category.id))} onchange={(event) => toggleCategorySelection(event, Number(category.id))} />
                      <span class="admin-hierarchy-connector" aria-hidden="true">↳</span>
                      {#if hasCategoryIconVisual(category)}
                        <CategoryIcon category={toCategoryIconValue(category)} size={28} className="admin-icon-badge" iconAccessKey={hiddenCategoryIds.has(Number(category.id)) ? $iconAccessKey : ''} imageLoading="eager" />
                      {:else}
                        <span class="admin-icon-badge">📁</span>
                      {/if}
                      <div class="admin-compact-info">
                        <h3>{category.title}</h3>
                        <span class="admin-parent-path">{group.root.title} / {category.title}</span>
                        <span class="admin-count-badge">{getAdminCategoryBookmarkCount(category, bookmarks)} 个直属书签</span>
                        {#if category.is_private}<span class="admin-private-badge">仅登录可见</span>{/if}
                      </div>
                      <div class="admin-inline-actions">
                        <button type="button" class="admin-sm-button" onclick={(event) => onEditCategory?.(category, event.currentTarget)} disabled={!isAuthenticated}>编辑</button>
                        <button type="button" class="admin-sm-button" onclick={() => onOpenCreateBookmark?.(category.id)} disabled={!isAuthenticated}>加书签</button>
                        <button type="button" class="admin-sm-button danger" onclick={() => onDeleteCategory?.(category)} disabled={!isAuthenticated || deletingCategoryId === category.id}>
                          {#if deletingCategoryId === category.id}删除中...{:else}删除{/if}
                        </button>
                      </div>
                    </article>
                  {/each}
                </div>
              {/if}
            {/each}
          {/if}
        </div>
      {/if}
    </div>

    {#if categories.length > 0}
      <div class="admin-panel-footer">
        {#if sortMode}
          <div class="admin-sort-hint">拖动卡片调整顺序，完成后点击「保存排序」。</div>
        {:else}
          <div class="admin-pagination">
            <span>第 {categoryPage.start}-{categoryPage.end} 个 / 共 {categoryPage.total} 个一级分类</span>
            <div class="admin-pager-actions">
              <button type="button" class="admin-ghost-button compact" onclick={() => changePage(-1)} disabled={page <= 1}>上一页</button>
              <span>{page} / {totalPages}</span>
              <button type="button" class="admin-ghost-button compact" onclick={() => changePage(1)} disabled={page >= totalPages}>下一页</button>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </section>
</div>

{#if sortMode}
  <div class="admin-sort-bar" role="toolbar" aria-label="排序操作">
    <span class="admin-sort-hint-inline">正在排序「{sortScopeTitle}」中的同级分类，拖动调整顺序后保存。</span>
    <button type="button" class="admin-ghost-button" onclick={cancelSort} disabled={savingSort}>取消</button>
    <button type="button" class="admin-primary-button" onclick={saveSort} disabled={savingSort}>
      {#if savingSort}保存中...{:else}保存排序{/if}
    </button>
  </div>
{/if}

<style>
  .admin-category-list-panel {
    grid-template-rows: auto minmax(0, auto) auto;
  }

  .admin-title-row { display: flex; align-items: center; gap: 14px; }

  .admin-bookmark-search-bar {
    width: min(280px, 32vw);
  }

  .admin-bookmark-search-bar input {
    width: 100%;
    box-sizing: border-box;
    padding: 8px 12px;
    border: 1px solid var(--admin-input-border);
    border-radius: 9px;
    background: var(--admin-input-bg);
    color: var(--admin-text);
    font: inherit;
  }

  .admin-bookmark-search-bar input:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--admin-accent) 32%, transparent);
    outline-offset: 1px;
  }

  @media (max-width: 760px) {
    .admin-title-row { align-items: flex-start; flex-direction: column; gap: 8px; }
    .admin-bookmark-search-bar { width: min(100%, 360px); }
  }

  .admin-list-stack {
    display: grid;
    gap: 8px;
  }

  .admin-compact-card {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border: 1px solid var(--admin-card-border);
    border-radius: 12px;
    background: var(--admin-card-bg);
    transition: border-color var(--transition-fast);
  }

  .admin-compact-card:hover {
    border-color: var(--admin-card-hover-border);
  }

  .admin-root-category-card {
    border-left: 3px solid color-mix(in srgb, var(--admin-accent) 44%, var(--admin-card-border));
  }

  .admin-tree-toggle,
  .admin-tree-toggle-spacer {
    width: 28px;
    height: 28px;
    flex: 0 0 auto;
  }

  .admin-tree-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--admin-input-border);
    border-radius: 8px;
    padding: 0;
    background: var(--admin-control-bg);
    color: var(--admin-subtle);
    cursor: pointer;
  }

  .admin-tree-toggle:hover,
  .admin-tree-toggle:focus-visible {
    outline: none;
    border-color: var(--admin-accent);
    background: var(--admin-nav-hover-bg);
    color: var(--admin-accent);
  }

  .admin-tree-chevron {
    position: relative;
    width: 10px;
    height: 8px;
  }

  .admin-tree-chevron::before,
  .admin-tree-chevron::after {
    content: '';
    position: absolute;
    top: 3px;
    width: 6px;
    height: 1.5px;
    border-radius: 999px;
    background: currentColor;
    transition: transform var(--transition-fast);
  }

  .admin-tree-chevron::before {
    left: 0;
    transform: rotate(40deg);
  }

  .admin-tree-chevron::after {
    right: 0;
    transform: rotate(-40deg);
  }

  .admin-tree-chevron.open::before {
    transform: rotate(-40deg);
  }

  .admin-tree-chevron.open::after {
    transform: rotate(40deg);
  }

  .admin-child-category-list {
    display: grid;
    gap: 8px;
  }

  .admin-child-category-card {
    width: calc(100% - 32px);
    box-sizing: border-box;
    margin-left: 32px;
    background: color-mix(in srgb, var(--admin-card-bg) 92%, var(--admin-nav-hover-bg));
  }

  .admin-hierarchy-connector {
    flex: 0 0 auto;
    color: var(--admin-badge-text);
    font-size: 16px;
  }

  .admin-parent-path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--admin-badge-text);
    font-size: 11px;
  }

  .admin-compact-card.sortable {
    cursor: grab;
    user-select: none;
    border-color: var(--admin-sort-highlight-border);
    background: var(--admin-sort-highlight-bg);
  }

  .admin-compact-card.sortable:active {
    cursor: grabbing;
  }

  .admin-list-stack.is-sorting .admin-compact-card {
    transition: none;
  }

  .admin-compact-info {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .admin-compact-info h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--admin-text);
  }

  .admin-count-badge {
    flex-shrink: 0;
    padding: 1px 8px;
    border-radius: 10px;
    background: var(--admin-badge-bg);
    color: var(--admin-badge-text);
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
  }

  .admin-private-badge {
    flex-shrink: 0;
    padding: 1px 8px;
    border-radius: 10px;
    background: color-mix(in srgb, #f59e0b 16%, var(--admin-card-bg));
    color: #b45309;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }

  .admin-sm-button {
    border-radius: 8px;
    padding: 3px 10px;
    font-size: 12px;
    cursor: pointer;
    transition: var(--transition-fast);
    border: 1px solid var(--admin-input-border);
    background: var(--admin-card-bg);
    color: var(--admin-text);
    white-space: nowrap;
  }

  .admin-sm-button:hover:not(:disabled) {
    border-color: var(--admin-input-hover-border);
    background: var(--admin-nav-hover-bg);
  }

  .admin-sm-button.danger {
    border-color: var(--admin-danger-border);
    background: var(--admin-danger-bg);
    color: var(--admin-danger);
  }

  .admin-sm-button.danger:hover:not(:disabled) {
    background: var(--admin-danger-hover-bg);
  }

  .admin-sm-button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }


  @media (max-width: 960px) {
    .admin-compact-card {
      flex-wrap: wrap;
      gap: 6px;
      padding: 6px 10px;
    }

    .admin-compact-info {
      min-width: 0;
      flex: 1 1 auto;
    }

    .admin-child-category-card {
      width: calc(100% - 18px);
      margin-left: 18px;
    }
  }
</style>
