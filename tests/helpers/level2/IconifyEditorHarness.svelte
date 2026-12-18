<svelte:options runes />

<script lang="ts">
  import BookmarkEditModal from '../../../src/components/BookmarkEditModal.svelte'
  import CategoryEditModal from '../../../src/components/CategoryEditModal.svelte'

  interface Props { kind: 'bookmark' | 'category' }
  let { kind }: Props = $props()
  let open = $state(true)
  let title = $state('Editor')
  const icon = 'https://api.iconify.design/mdi/home.svg'
  const bookmark = $derived({ id: 7, title, url: 'https://example.test', category_id: 1, icon, icon_source: 'iconify' })
  const category = $derived({ id: 7, title, parent_id: null, icon })
</script>

{#if kind === 'bookmark'}
  <BookmarkEditModal {open} mode="edit" value={bookmark} categories={[{ id: 1, title: 'Group', children: [] }]} />
{:else}
  <CategoryEditModal {open} mode="edit" value={category} />
{/if}

<!-- Parent state changes independently, as authoritative data and visibility do in App. -->
<button type="button" data-testid="fixture-retitle" onclick={() => { title = 'Retitled' }}>Retitle</button>
<button type="button" data-testid="fixture-close" onclick={() => { open = false }}>Close</button>
<button type="button" data-testid="fixture-open" onclick={() => { open = true }}>Open</button>
