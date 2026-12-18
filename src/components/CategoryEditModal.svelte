<svelte:options runes />

<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import type { IconifyCandidate as IconifySearchCandidate } from '../../shared/types'
  import { iconifyApi } from '../lib/api'
  import type { CategoryFormValue } from '../lib/adminTypes'
  import { createIconifyEditSession } from '../lib/iconifyEditSession'
  import { iconifyIcon, iconifyNameFromUrl } from '../lib/icons'
  import { buildParentCategoryOptions } from '../lib/categorySelect'
  import { mountNativeModal } from '../lib/nativeDialog'
  import CategoryTreeSelect from './CategoryTreeSelect.svelte'
  import IconifySelector from './IconifySelector.svelte'
  import CategoryIcon from './CategoryIcon.svelte'

  const emptyForm: CategoryFormValue = {
    parent_id: null,
    title: '',
    icon: '',
  }

  interface Props {
    open?: boolean
    loading?: boolean
    error?: string
    mode?: 'create' | 'edit'
    value?: Partial<CategoryFormValue> | null
    returnFocusTo?: HTMLElement | null
    onSubmit?: (payload: CategoryFormValue) => void | Promise<void>
    onCancel?: () => void
    imageHostUrl?: string
    categories?: Array<{ id: string | number; parent_id: string | number | null; title: string }>
  }

  let {
    open = false,
    loading = false,
    error = '',
    mode = 'create',
    value = null,
    returnFocusTo = null,
    onSubmit = undefined,
    onCancel = undefined,
    imageHostUrl = '',
    categories = [],
  }: Props = $props()

  // 输入框与 CategoryTreeSelect 经 `bind:` 写回字段，需要深层响应。
  let form: CategoryFormValue = $state({ ...emptyForm })
  // 只在下面的副作用里比较，不进模板。
  let formKey = ''
  const iconifySession = createIconifyEditSession({
    search: iconifyApi.search,
    onChange: (next) => { iconifyView = next },
  })
  let iconifyView = $state.raw(iconifySession.getSnapshot())
  const iconifyName = $derived(iconifyView.iconifyName)
  let iconifyError = $state('')

  const nextKey = $derived(JSON.stringify({ open, mode, value }))
  // 键变化时整体重置表单；原语句其余引用都受键比较守卫，只以键为依赖。
  $effect.pre(() => {
    const key = nextKey
    untrack(() => {
      if (key === formKey) return
      formKey = key
      iconifyError = ''
      form = {
        ...emptyForm,
        ...(value ?? {}),
        parent_id: value?.parent_id ?? null,
        title: value?.title ?? '',
        icon: value?.icon ?? '',
      }
      iconifySession.reset({ mode, iconSource: iconifyNameFromUrl(form.icon) ? 'iconify' : '', icon: form.icon })
      iconifySession.cancelSearch()
    })
  })

  const categoryHasChildren = $derived(form.id != null && categories.some((category) => Number(category.parent_id) === Number(form.id)))
  const parentCategoryOptions = $derived(categoryHasChildren ? [] : buildParentCategoryOptions(categories, form.id))
  const iconifySelected = $derived(iconifyView.props.iconifySelected)
  $effect.pre(() => {
    const enabled = open
    const name = iconifyName
    untrack(() => iconifySession.schedule(enabled, name))
  })

  function openImageHost() {
    if (!imageHostUrl) return
    const base = imageHostUrl.endsWith('/') ? imageHostUrl.slice(0, -1) : imageHostUrl
    window.open(`${base}/upload`, '_blank', 'noopener,noreferrer')
  }

  function openIconifyLibrary() {
    window.open('https://icon-sets.iconify.design/', '_blank', 'noopener,noreferrer')
  }

  function syncManualIconInput() {
    const nextIconifyName = iconifyNameFromUrl(form.icon)
    iconifySession.setSelection({ name: nextIconifyName ?? '', confirmed: Boolean(nextIconifyName) })
    iconifyError = ''
    if (!nextIconifyName) iconifySession.resetSearch()
  }

  function selectIconify(candidate?: IconifySearchCandidate) {
    const result = iconifySession.select(candidate)
    if (!result.ok) {
      iconifyError = result.error
      return
    }
    form.icon = result.icon
    iconifyError = ''
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault()
    await onSubmit?.({
      ...form,
      title: form.title.trim(),
      icon: (iconifySelected ? iconifyIcon(iconifyName) : form.icon).trim(),
    })
  }

  function handleCancel() {
    if (loading) {
      return
    }

    onCancel?.()
  }

  function handleNativeCancel(event: Event) {
    event.preventDefault()
    handleCancel()
  }

  onDestroy(iconifySession.dispose)
</script>

{#if open}
  <dialog
    use:mountNativeModal={returnFocusTo}
    class="modal-backdrop"
    aria-labelledby="category-modal-title"
    oncancel={handleNativeCancel}
  >
    <div class="modal-card">
      <div class="modal-header">
        <div>
          <p class="modal-eyebrow">分类管理</p>
          <h2 id="category-modal-title">{mode === 'create' ? '新增分类' : '编辑分类'}</h2>
        </div>
        <button type="button" class="ghost-button" onclick={handleCancel} disabled={loading}>取消</button>
      </div>

      <form class="modal-form" onsubmit={handleSubmit}>
        <label>
          <span>分类名称</span>
          <!-- svelte-ignore a11y_autofocus (the category name is the first field in this modal form) -->
          <input bind:value={form.title} type="text" placeholder="例如：常用工具" required autofocus />
        </label>

        <div class="field-label">
          <span>上级分类</span>
          <CategoryTreeSelect
            bind:value={form.parent_id}
            items={parentCategoryOptions}
            rootOptionLabel="无上级分类"
            disabled={loading || categoryHasChildren}
            ariaLabel="选择上级分类"
            testId="category-parent-tree-select"
          />
          {#if categoryHasChildren}<small>该分类包含子分类，需先移动或删除子分类后才能设置上级分类。</small>{/if}
        </div>

        <label>
          <span>图标</span>
          <div class="icon-row">
            <input bind:value={form.icon} type="text" placeholder="例如：🧰 或 icon-tools" oninput={syncManualIconInput} />
            {#if form.icon.trim() && !iconifySelected}
              <CategoryIcon category={{ id: Number(form.id) || 0, title: form.title, icon: form.icon }} preview size={32} />
            {/if}
            {#if imageHostUrl}
              <button
                type="button"
                class="ghost-button upload-button"
                onclick={openImageHost}
                disabled={loading}
                title="打开图床上传图标"
              >
                打开图床 ↗
              </button>
            {/if}
          </div>
        </label>

        <label class="visibility-toggle">
          <input bind:checked={form.is_private} type="checkbox" />
          <span>
            <strong>访客不可见（仅登录可见）</strong>
            <small>开启后，未登录访客看不到此分类、子分类及其中的书签。</small>
          </span>
        </label>

        <IconifySelector
          bind:iconifyName={() => iconifyName, iconifySession.setName}
          iconifyPreviewUrl={iconifyView.props.iconifyPreviewUrl}
          iconifySelected={iconifyView.props.iconifySelected}
          iconifyUseConfirmed={iconifyView.props.iconifyUseConfirmed}
          confirmedIconifyName={iconifyView.props.confirmedIconifyName}
          iconifySearchCandidates={iconifyView.props.iconifySearchCandidates}
          iconifySearchLoading={iconifyView.props.iconifySearchLoading}
          iconifySearchError={iconifyView.props.iconifySearchError}
          candidateError={iconifyError}
          {loading}
          onOpenLibrary={openIconifyLibrary}
          onSelectIcon={selectIconify}
          onSelectCandidate={selectIconify}
        />

        {#if error}
          <p class="error-text">{error}</p>
        {/if}

        <div class="modal-actions">
          <button type="button" class="ghost-button" onclick={handleCancel} disabled={loading}>取消</button>
          <button type="submit" class="primary-button" disabled={loading || !form.title.trim()}>
            {#if loading}保存中...{:else}保存{/if}
          </button>
        </div>
      </form>
    </div>
  </dialog>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    border: 0;
    padding: 20px;
    color: inherit;
    background: transparent;
    overflow: hidden;
  }

  .modal-backdrop[open] {
    display: grid;
    place-items: center;
  }

  .modal-backdrop::backdrop {
    background: rgba(15, 23, 42, 0.56);
    overflow: hidden;
    overscroll-behavior: contain;
  }

  .modal-backdrop:modal {
    overscroll-behavior: contain;
  }

  .modal-card {
    position: relative;
    width: min(100%, 480px);
    max-height: calc(100vh - 40px);
    max-height: calc(100dvh - 40px);
    overflow-y: auto;
    overscroll-behavior: contain;
    border-radius: var(--radius-xl);
    background: #ffffff;
    box-shadow: 0 24px 60px rgba(15, 23, 42, 0.24);
    padding: 20px;
  }

  .modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
  }

  .modal-eyebrow {
    margin: 0 0 6px;
    font-size: 12px;
    color: #64748b;
  }

  h2 {
    margin: 0;
    font-size: 20px;
    color: #0f172a;
  }

  .modal-form {
    display: grid;
    gap: 14px;
  }

  label {
    display: grid;
    gap: 8px;
    color: #334155;
    font-size: 14px;
  }

  .field-label {
    display: grid;
    gap: 8px;
    color: #334155;
    font-size: 14px;
  }

  input {
    width: 100%;
    min-height: 42px;
    box-sizing: border-box;
    border: 1px solid #cbd5e1;
    border-radius: var(--radius-lg);
    padding: var(--control-padding-input);
    font-size: var(--font-size-base);
    color: #0f172a;
    background: #ffffff;
  }

  input:focus-visible {
    outline: none;
    border-color: #2563eb;
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .error-text {
    margin: 0;
    color: #dc2626;
    font-size: 13px;
  }

  .visibility-toggle {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px;
    border: 1px solid #dbe4ef;
    border-radius: var(--radius-lg);
    background: #f8fafc;
  }

  .visibility-toggle input {
    width: 18px;
    min-height: 18px;
    margin: 2px 0 0;
    accent-color: #2563eb;
  }

  .visibility-toggle span {
    display: grid;
    gap: 4px;
  }

  .visibility-toggle strong {
    color: #0f172a;
    font-size: 14px;
  }

  .visibility-toggle small {
    color: #64748b;
    font-size: 12px;
    line-height: 1.45;
  }

  .icon-row {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .icon-row input {
    flex: 1 1 auto;
  }

  .upload-button {
    flex: 0 0 auto;
    white-space: nowrap;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 4px;
  }

  .primary-button,
  .ghost-button {
    border-radius: var(--radius-lg);
    padding: var(--control-padding-md);
    font-size: var(--font-size-base);
    cursor: pointer;
    transition: var(--transition-base);
  }

  .primary-button {
    border: none;
    background: #2563eb;
    color: #ffffff;
  }

  .ghost-button {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #0f172a;
  }

  .primary-button:disabled,
  .ghost-button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
</style>
