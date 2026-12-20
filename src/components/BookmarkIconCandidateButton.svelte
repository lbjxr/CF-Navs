<svelte:options runes />

<script lang="ts">
  type AsyncVoid<T = void> = T | Promise<T>

  interface Props {
    selected?: boolean
    loading?: boolean
    title?: string
    imageUrl?: string
    imageAlt?: string
    label?: string
    onSelect?: () => AsyncVoid
  }

  let { selected = false, loading = false, title = '', imageUrl = '', imageAlt = '', label = '', onSelect }: Props = $props()
</script>

<button
  type="button"
  class="candidate-card"
  class:selected
  class:loading
  onclick={() => !loading && onSelect?.()}
  {title}
  aria-busy={loading}
>
  {#if loading}
    <span class="spinner" aria-hidden="true"></span>
  {:else if imageUrl}
    <img src={imageUrl} alt={imageAlt || label} loading="lazy" />
  {:else}
    <span class="icon-fail" aria-hidden="true">—</span>
  {/if}
  <span class="candidate-label">{label}</span>
</button>

<style>
  .candidate-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-height: 42px;
    padding: 3px 2px;
    border: 2px solid #e2e8f0;
    border-radius: 9px;
    background: #ffffff;
    cursor: pointer;
    transition:
      border-color var(--transition-fast),
      background var(--transition-fast),
      color var(--transition-fast),
      box-shadow var(--transition-fast),
      transform var(--transition-fast);
  }

  .candidate-card:hover {
    border-color: #93c5fd;
    background: #f0f5ff;
  }

  .candidate-card.selected {
    border-color: #2563eb;
    background: #eff6ff;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
  }

  .candidate-card.loading {
    cursor: default;
    opacity: 0.7;
  }

  .candidate-card img {
    width: 20px;
    height: 20px;
    object-fit: contain;
    border-radius: 5px;
  }

  .candidate-label {
    font-size: 9px;
    color: #475569;
    text-align: center;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .candidate-card.selected .candidate-label {
    color: #1e40af;
    font-weight: 600;
  }

  .spinner {
    display: block;
    width: 16px;
    height: 16px;
    border: 2px solid #e2e8f0;
    border-top-color: #2563eb;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    margin: 2px 0;
  }

  .icon-fail {
    display: block;
    width: 16px;
    height: 16px;
    line-height: 16px;
    text-align: center;
    font-size: 12px;
    color: #94a3b8;
    margin: 2px 0;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
