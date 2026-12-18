<svelte:options runes />

<script lang="ts">
  import { createSearchEngineIconRequestUrl, isCacheableSearchEngineIconUrl } from '../lib/searchEngineIconCache'
  import { untrack } from 'svelte'

  interface Props {
    name: string
    icon: string | null | undefined
    loading?: 'eager' | 'lazy'
    useCache?: boolean
  }

  let { name, icon, loading = 'lazy', useCache = true }: Props = $props()
  let loadedSource = $state('')
  let failedIcon = $state('')
  const iconValue = $derived(icon?.trim() ?? '')
  const externalSource = $derived(/^(https?:\/\/|data:image\/)/i.test(iconValue) ? iconValue : '')
  const cacheEligible = $derived(useCache && isCacheableSearchEngineIconUrl(externalSource))
  const transportSource = $derived(externalSource && cacheEligible
    ? createSearchEngineIconRequestUrl(externalSource, typeof location === 'undefined' ? '' : location.origin)
    : externalSource)
  const source = $derived(failedIcon === externalSource ? '' : transportSource)
  const fallback = $derived(name.trim().slice(0, 1).toUpperCase() || '?')

  $effect.pre(() => {
    const currentSource = source
    const alreadyLoaded = untrack(() => loadedSource)
    if (currentSource !== alreadyLoaded) loadedSource = ''
  })
  $effect.pre(() => {
    const currentIcon = externalSource
    if (currentIcon !== untrack(() => failedIcon)) failedIcon = ''
  })

  function markLoaded(event: Event): void {
    const image = event.currentTarget
    if (image instanceof HTMLImageElement && image.naturalWidth > 0 && image.getAttribute('src') === source) {
      loadedSource = source
    }
  }

  function markFailed(event: Event): void {
    const image = event.currentTarget
    if (image instanceof HTMLImageElement && image.getAttribute('src') === source) {
      failedIcon = externalSource
    }
  }
</script>

{#if source}
  {#key source}
    <img
      class="search-engine-icon-image"
      class:is-loaded={loadedSource === source}
      src={source}
      alt=""
      {loading}
      fetchpriority="low"
      decoding="async"
      onload={markLoaded}
      onerror={markFailed}
    />
  {/key}
{/if}

{#if !source || loadedSource !== source}
  <span class="search-engine-icon-fallback" aria-hidden="true">{fallback}</span>
{/if}

<style>
  .search-engine-icon-image {
    position: absolute;
    inset: 50% auto auto 50%;
    width: 1.25rem;
    height: 1.25rem;
    object-fit: contain;
    opacity: 0;
    transform: translate(-50%, -50%);
  }

  .search-engine-icon-image.is-loaded {
    opacity: 1;
  }

  .search-engine-icon-fallback {
    position: relative;
    z-index: 1;
    font-size: 0.86rem;
    font-weight: 700;
    line-height: 1;
  }
</style>
