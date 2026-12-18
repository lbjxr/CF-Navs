<svelte:options runes />

<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { PublicSettings } from '../../shared/types'
  import SearchBox from './SearchBox.svelte'
  import { createSearchEngineIconRequestUrl, isCacheableSearchEngineIconUrl } from '../lib/searchEngineIconCache'
  import { updateSearchEngineIconCache } from '../lib/serviceWorkerClient'

  interface Props {
    pageTitle?: string
    siteTitleColor?: string
    siteTitleFontSize?: number
    settings?: PublicSettings | null
    cacheSearchEngineIcons?: boolean
    query?: string
    topNavigation?: boolean
    preview?: boolean
    themeOverride?: 'light' | 'dark' | null
    onCompositionChange?: (active: boolean) => void
  }

  let {
    pageTitle = '',
    siteTitleColor = 'inherit',
    siteTitleFontSize = 32,
    settings = null,
    cacheSearchEngineIcons = true,
    query = $bindable(''),
    topNavigation = false,
    preview = false,
    themeOverride = null,
    onCompositionChange,
  }: Props = $props()
  let iconCacheSignature = ''
  let searchEngineIconCacheUrls: string[] = []
  let searchEngineIconCacheReady = $state(false)
  let serviceWorkerContainer: ServiceWorkerContainer | null = null
  let iconCacheUpdateVersion = 0
  let listensForControllerChange = false
  const resendSearchEngineIconCache = () => {
    const version = ++iconCacheUpdateVersion
    searchEngineIconCacheReady = false
    if (!serviceWorkerContainer?.controller || cacheSearchEngineIcons && !preview && !settings) return
    void updateSearchEngineIconCache(serviceWorkerContainer, searchEngineIconCacheUrls, typeof location === 'undefined' ? '' : location.origin)
      .then((ready) => {
        if (version === iconCacheUpdateVersion && serviceWorkerContainer?.controller && ready) {
          searchEngineIconCacheReady = cacheSearchEngineIcons && searchEngineIconCacheUrls.length > 0
        }
      })
  }
  $effect(() => {
    if (preview || !settings) return
    const origin = typeof location === 'undefined' ? '' : location.origin
    const urls = cacheSearchEngineIcons && !preview && origin
      ? [...new Set((settings?.search_engine?.engines ?? [])
        .filter((engine) => isCacheableSearchEngineIconUrl(engine.icon))
        .map((engine) => createSearchEngineIconRequestUrl(engine.icon, origin)))].slice(0, 8)
      : []
    const signature = `${cacheSearchEngineIcons && !preview}\n${urls.join('\n')}`
    if (signature === iconCacheSignature) return
    iconCacheSignature = signature
    searchEngineIconCacheUrls = urls
    searchEngineIconCacheReady = false
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      serviceWorkerContainer = navigator.serviceWorker
      if (!listensForControllerChange) {
        serviceWorkerContainer.addEventListener('controllerchange', resendSearchEngineIconCache)
        listensForControllerChange = true
      }
      resendSearchEngineIconCache()
    }
  })
  onDestroy(() => {
    serviceWorkerContainer?.removeEventListener('controllerchange', resendSearchEngineIconCache)
    listensForControllerChange = false
  })
</script>

<section
  class="hero-search"
  data-search-engine-icon-cache-ready={cacheSearchEngineIcons && !preview && searchEngineIconCacheReady}
  class:top-navigation={topNavigation}
  class:preview
  class:preview-light={preview && themeOverride === 'light'}
  aria-label="站点搜索"
>
  {#if settings?.site_title_show ?? true}
    <div class="site-title-container">
      <h1 class="site-title" style="color: {siteTitleColor}; --site-title-font-size: {siteTitleFontSize}px; -webkit-text-fill-color: {siteTitleColor === 'inherit' ? 'initial' : siteTitleColor}; background: none; -webkit-background-clip: unset;">{pageTitle}</h1>
    </div>
  {/if}
  {#if settings?.search_box_show ?? true}
    <div class="search-card">
      <SearchBox
        searchEngine={settings?.search_engine ?? null}
        cacheSearchEngineIcons={cacheSearchEngineIcons && !preview && searchEngineIconCacheReady}
        bind:query
        showEngineSelector={settings?.search_engine_selector_show ?? true}
        {preview}
        {themeOverride}
        {onCompositionChange}
      />
    </div>
  {/if}
</section>

<style>
  .hero-search {
    display: grid;
    gap: 0.85rem;
    max-width: 680px;
    margin: calc(3rem + var(--content-margin-top, 0%)) auto 1.25rem;
    text-align: center;
  }

  .hero-search.top-navigation {
    margin-top: calc(3.5rem + var(--content-margin-top, 0%));
  }

  /* Keep size containment on the title so search menus retain their original stacking path. */
  .site-title-container {
    container-type: inline-size;
  }

  .site-title {
    margin: 0;
    font-size: var(--site-title-font-size);
    font-weight: 700;
    line-height: 1.1;
    overflow-wrap: anywhere;
    text-wrap: balance;
    text-shadow: 0 2px 12px rgba(15, 23, 42, 0.22);
  }

  @supports (font-size: 1cqi) {
    .site-title {
      font-size: clamp(
        min(var(--site-title-font-size), max(1.25rem, calc(var(--site-title-font-size) / 2.5))),
        calc(1rem + 10cqi),
        var(--site-title-font-size)
      );
    }
  }

  .search-card {
    max-width: 680px;
    margin: 0;
    padding: 0.75rem 1rem;
    border-radius: 1.5rem;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(255, 255, 255, 0.68);
  }

  :global([data-theme='dark']) .search-card {
    border-color: transparent;
    background: transparent;
  }

  .hero-search.preview {
    gap: 0.65rem;
    width: min(100%, 34rem);
    margin: calc(1.5rem + var(--content-margin-top, 0%)) auto 1rem;
    padding: 0 0.75rem;
    box-sizing: border-box;
  }

  .hero-search.preview.top-navigation {
    margin-top: calc(3.2rem + var(--content-margin-top, 0%));
  }

  .hero-search.preview .search-card {
    padding: 0.55rem;
    border-radius: 1rem;
  }

  .hero-search.preview-light .search-card {
    border-color: rgba(148, 163, 184, 0.18);
    background: rgba(255, 255, 255, 0.68);
  }

  @media (max-width: 720px) {
    /* 顶部边距（content_layout.margin_top）在这里必须保留：设置项标签是「顶部边距」，
       不像「桌面左右边距」那样限定桌面，而「底部边距」在 .home-shell 的移动端规则里也保留了。
       之前这两条写成裸 3.5rem / 3rem，等于把用户设的顶部边距在 ≤720px 全部丢掉。 */
    .hero-search {
      gap: 0.75rem;
      margin-top: calc(3.5rem + var(--content-margin-top, 0%));
      padding: 0 0.25rem;
    }

    .hero-search.top-navigation {
      margin-top: calc(3rem + var(--content-margin-top, 0%));
    }

    .search-card {
      margin-top: 0.75rem;
      padding: 0.6rem;
      border-radius: 1rem;
    }
  }

  @media (max-width: 420px) {
    .search-card {
      padding: 0.55rem;
      border-radius: 0.95rem;
    }
  }
</style>
