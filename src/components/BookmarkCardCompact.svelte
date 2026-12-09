<svelte:options runes />

<script lang="ts">
  import type { PublicBookmark } from '../../shared/types'
  import BookmarkIcon from './BookmarkIcon.svelte'
  import './bookmarkCardSurface.css'
  import './bookmarkCardTooltip.css'

  type AsyncVoid<T = void> = T | Promise<T>

  interface Props {
    bookmark: PublicBookmark
    openInNewTab?: boolean
    sortMode?: boolean
    tooltipText?: string
    compactIconSize?: number
    compactIconStyle?: string
    showIconTitle?: boolean
    iconUrl?: string
    iconText?: string
    hasCustomIconBackground?: boolean
    preview?: boolean
    themeOverride?: 'light' | 'dark' | null
    onLinkClick?: (event: MouseEvent) => AsyncVoid
    onContextMenu?: (event: MouseEvent) => AsyncVoid
    onIconError?: () => AsyncVoid
    onIconLoad?: () => AsyncVoid
  }

  let {
    bookmark,
    openInNewTab = true,
    sortMode = false,
    tooltipText = '',
    compactIconSize = 80,
    compactIconStyle = '',
    showIconTitle = true,
    iconUrl = '',
    iconText = '',
    hasCustomIconBackground = false,
    preview = false,
    themeOverride = null,
    onLinkClick,
    onContextMenu,
    onIconError,
    onIconLoad,
  }: Props = $props()

  function handleLinkClick(event: MouseEvent) {
    void onLinkClick?.(event)
  }

  function handleContextMenu(event: MouseEvent) {
    void onContextMenu?.(event)
  }
</script>

<a
  class="bookmark-card bookmark-card-icon bookmark-tooltip-anchor"
  data-card-surface
  class:sort-mode={sortMode}
  class:preview-light={preview && themeOverride === 'light'}
  href={preview ? undefined : bookmark.url}
  target={!preview && openInNewTab ? '_blank' : undefined}
  rel={!preview && openInNewTab ? 'noopener noreferrer' : undefined}
  tabindex={preview ? -1 : undefined}
  aria-disabled={preview ? 'true' : undefined}
  style="width: {compactIconSize}px; height: {compactIconSize}px;"
  title={tooltipText}
  aria-label={tooltipText}
  data-tooltip={tooltipText}
  onclick={handleLinkClick}
  oncontextmenu={handleContextMenu}
>
  <BookmarkIcon
    title={bookmark.title}
    {iconUrl}
    {iconText}
    size={compactIconSize}
    iconStyle={compactIconStyle}
    hasCustomBackground={hasCustomIconBackground}
    variant="compact"
    {themeOverride}
    onError={onIconError}
    onLoad={onIconLoad}
  />
</a>
{#if showIconTitle}
  <a
    class="bookmark-icon-title"
    class:preview-light={preview && themeOverride === 'light'}
    href={preview ? undefined : bookmark.url}
    target={!preview && openInNewTab ? '_blank' : undefined}
    rel={!preview && openInNewTab ? 'noopener noreferrer' : undefined}
    tabindex={preview ? -1 : undefined}
    aria-disabled={preview ? 'true' : undefined}
    onclick={handleLinkClick}
    oncontextmenu={handleContextMenu}
  >
    {bookmark.title}
  </a>
{/if}

<style>
  .bookmark-card-icon {
    position: relative;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    aspect-ratio: 1 / 1;
    padding: 0;
    border-radius: 1.2rem;
    overflow: visible;
  }

  .bookmark-icon-title {
    display: block;
    width: 100%;
    margin-top: 0.45rem;
    color: var(--card-title-color, var(--card-text-color, #0f172a));
    font-size: 0.82rem;
    font-weight: 600;
    line-height: 1.25;
    text-align: center;
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global([data-theme='dark']) .bookmark-icon-title {
    color: var(--card-title-color, var(--card-text-color, #e5eefb));
  }

  .bookmark-icon-title.preview-light {
    color: var(--card-title-color, var(--card-text-color, #0f172a));
  }
</style>
