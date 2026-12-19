<svelte:options runes />

<script lang="ts">
  import type { DescriptionDisplayMode, PublicBookmark } from '../../shared/types'
  import BookmarkIcon from './BookmarkIcon.svelte'
  import './bookmarkCardSurface.css'
  import './bookmarkCardTooltip.css'

  type AsyncVoid<T = void> = T | Promise<T>

  interface Props {
    bookmark: PublicBookmark
    openInNewTab?: boolean
    sortMode?: boolean
    cardLinkStyle?: string
    showDescription?: boolean
    descriptionMode?: DescriptionDisplayMode
    tooltipText?: string
    iconUrl?: string
    iconText?: string
    infoIconSize?: number
    infoIconStyle?: string
    hasCustomIconBackground?: boolean
    preview?: boolean
    themeOverride?: 'light' | 'dark' | null
    onLinkClick?: (event: MouseEvent) => AsyncVoid
    onContextMenu?: (event: MouseEvent) => AsyncVoid
    onIconError?: () => AsyncVoid
    onIconLoad?: () => AsyncVoid
    sourceCategoryTitle?: string
  }

  let {
    bookmark,
    openInNewTab = true,
    sortMode = false,
    cardLinkStyle = '',
    showDescription = true,
    descriptionMode = showDescription ? 'always' : 'hidden',
    tooltipText = '',
    iconUrl = '',
    iconText = '',
    infoIconSize = 60,
    infoIconStyle = '',
    hasCustomIconBackground = false,
    preview = false,
    themeOverride = null,
    onLinkClick,
    onContextMenu,
    onIconError,
    onIconLoad,
    sourceCategoryTitle = '',
  }: Props = $props()

  function handleLinkClick(event: MouseEvent) {
    void onLinkClick?.(event)
  }

  function handleContextMenu(event: MouseEvent) {
    void onContextMenu?.(event)
  }
</script>

<a
  class="bookmark-card bookmark-card-info"
  data-card-surface
  class:bookmark-tooltip-anchor={showDescription && Boolean(bookmark.description) && (descriptionMode === 'hover' || descriptionMode === 'always')}
  class:sort-mode={sortMode}
  class:preview-light={preview && themeOverride === 'light'}
  href={preview ? undefined : bookmark.url}
  target={!preview && openInNewTab ? '_blank' : undefined}
  rel={!preview && openInNewTab ? 'noopener noreferrer' : undefined}
  tabindex={preview ? -1 : undefined}
  aria-disabled={preview ? 'true' : undefined}
  style={cardLinkStyle}
  title={showDescription && descriptionMode === 'hover' ? tooltipText : undefined}
  aria-label={showDescription && descriptionMode === 'hover' ? tooltipText : undefined}
  data-tooltip={
    showDescription && Boolean(bookmark.description)
      ? descriptionMode === 'hover'
        ? tooltipText
        : descriptionMode === 'always'
          ? bookmark.description
          : ''
      : ''
  }
  onclick={handleLinkClick}
  oncontextmenu={handleContextMenu}
>
  <BookmarkIcon
    title={bookmark.title}
    {iconUrl}
    {iconText}
    size={infoIconSize}
    iconStyle={infoIconStyle}
    hasCustomBackground={hasCustomIconBackground}
    variant="info"
    {themeOverride}
    onError={onIconError}
    onLoad={onIconLoad}
  />

  <div class="bookmark-text">
    <h3 class="bookmark-title">{bookmark.title}</h3>
    {#if sourceCategoryTitle}
      <span class="bookmark-source">{sourceCategoryTitle}</span>
    {/if}
      {#if showDescription && descriptionMode === 'always' && bookmark.description}
      <p class="bookmark-description">{bookmark.description}</p>
    {/if}
  </div>
</a>

<style>
  .bookmark-card-info {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.82rem;
    width: 100%;
    height: 70px;
    padding: 0 0.95rem 0 0.55rem;
    border-radius: 1.2rem;
    overflow: visible;
  }

  .bookmark-card-info .bookmark-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    padding: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .bookmark-card-info .bookmark-title {
    font-size: 0.9rem;
    font-weight: 600;
    margin: 0;
    line-height: 1.2;
    color: var(--card-title-color, var(--card-text-color, #0f172a));
    text-shadow: 2px 2px 5px rgba(0, 0, 0, 0.1);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bookmark-card-info .bookmark-description {
    font-size: 0.75rem;
    color: var(--card-description-color, var(--card-text-color, #475569));
    margin: 0.25rem 0 0 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.2;
    min-height: 0.9em;
    transition: opacity var(--transition-fast), transform var(--transition-fast);
  }

  :global([data-theme='dark']) .bookmark-card-info .bookmark-title {
    color: var(--card-title-color, var(--card-text-color, #e5eefb));
  }

  :global([data-theme='dark']) .bookmark-card-info .bookmark-description {
    color: var(--card-description-color, var(--card-text-color, #cbd5e1));
  }

  .bookmark-card-info.preview-light .bookmark-title {
    color: var(--card-title-color, var(--card-text-color, #0f172a));
  }

  .bookmark-card-info.preview-light .bookmark-description {
    color: var(--card-description-color, var(--card-text-color, #475569));
  }

  .bookmark-source {
    display: block;
    margin-top: 1px;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--card-description-color, currentColor);
    font-size: 11px;
    line-height: 1.2;
    font-weight: 600;
    opacity: 1;
  }

</style>
