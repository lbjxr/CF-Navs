<svelte:options runes />

<script lang="ts">
  import { createLocalIconView, emptyLocalIcon } from '../lib/localIconView'
  import { applyIconDisplayOverride, bookmarkIconDisplay } from '../lib/iconDisplayStore'
  // 本地图标视图每次发布新对象；不做深层代理。
  let localImage = $state.raw(emptyLocalIcon)
  const localView = createLocalIconView(value => { localImage = value })
  import { onDestroy, untrack } from 'svelte'
  import type { PublicBookmark } from '../../shared/types'
  import {
    deriveBookmarkCardIconBase,
    deriveBookmarkCardIconUrl,
  } from '../lib/bookmarkCardIconState'
  import { createBookmarkImageController, emptyBookmarkImageState } from '../lib/bookmarkImageController'
  import { buildIconStyle } from '../lib/bookmarkIconDisplay'
  import {
    readCachedBookmarkIconDataUri,
  } from '../lib/localBookmarkIconCache'
  import BookmarkIcon from './BookmarkIcon.svelte'

  const ICON_SIZE = 30

  interface Props {
    bookmark: PublicBookmark
    /** 私密对象及其私密分类树下的书签需要授权 key；公开对象传空串以保留共享缓存。 */
    iconAccessKey?: string
    reuseCompletedObject?: boolean
  }

  let { bookmark, iconAccessKey = '', reuseCompletedObject = false }: Props = $props()

  let imageState = $state.raw(emptyBookmarkImageState)
  const imageController = createBookmarkImageController(
    () => ({ baseState: iconBaseState, localActive: localImage.active, reuseCompletedObject }),
    (value) => { imageState = value },
  )

  // watch 对同一 id 返回同一个 store，`$iconDisplayOverride` 不会反复重订阅。
  const iconDisplayOverride = $derived(bookmarkIconDisplay.watch(bookmark.id))
  const iconBookmark = $derived(applyIconDisplayOverride(bookmark, $iconDisplayOverride))
  // 原拓扑顺序：iconBaseState 先于依赖它的 localView.set 计算。
  const iconBaseState = $derived(deriveBookmarkCardIconBase({
    bookmark: iconBookmark,
    iconInView: true,
    shouldWaitForLocalIconCache: true,
    iconAccessKey,
  }))
  // 与原 `$:` 一样先于 DOM 更新、在状态键判断之前执行；set 内部按签名去重，只在入参依赖变化时调用。
  $effect.pre(() => {
    const input = { ...iconBookmark, visible: true, online_url: iconBaseState.proxiedHttpIconUrl }
    untrack(() => localView.set(input))
  })
  const iconText = $derived(iconBaseState.iconText)
  const localCacheKey = $derived(iconBaseState.localCacheKey)
  const syncLocalCachedIconUrl = $derived(readCachedBookmarkIconDataUri(localCacheKey) ?? '')
  const iconUrlState = $derived(deriveBookmarkCardIconUrl({
    bookmark: iconBookmark,
    baseState: iconBaseState,
    cachedIconFailed: imageState.cachedIconFailed,
    fallbackFailed: imageState.fallbackFailed,
    syncLocalCachedIconUrl,
    localCachedIconUrl: imageState.localCachedIconUrl,
    localCachePending: imageState.localCachePending,
  }))
  const iconUrl = $derived(localImage.active ? localImage.url : iconUrlState.hasRenderableIcon ? iconUrlState.iconUrl : '')
  const iconStyle = $derived(buildIconStyle(ICON_SIZE, {
    customBackground: bookmark.icon_background_color ?? '',
  }))
  const nextStateKey = $derived(iconBaseState.nextIconStateKey + ':' + localImage.active)
  // Cache mutations run untracked; identity changes own resets and cancellation.
  $effect.pre(() => {
    const key = nextStateKey
    untrack(() => imageController.set(key))
  })

  function handleIconError(): void {
    if (localImage.active) { localView.failed(); return }
    imageController.failed()
  }

  onDestroy(() => {
    localView.destroy()
    imageController.destroy()
  })
</script>

<span class="spotlight-option-icon" aria-hidden="true">
  <BookmarkIcon
    title={bookmark.title}
    {iconUrl}
    {iconText}
    size={ICON_SIZE}
    {iconStyle}
    hasCustomBackground={Boolean(bookmark.icon_background_color)}
    variant="compact"
    onError={handleIconError}
    onLoad={imageController.loaded}
  />
</span>

<style>
  .spotlight-option-icon {
    display: block;
    flex: 0 0 30px;
    width: 30px;
    height: 30px;
    overflow: hidden;
    border-radius: var(--radius-sm);
  }

  .spotlight-option-icon :global(.bookmark-icon) {
    border-radius: var(--radius-sm);
  }
</style>
