<svelte:options runes />
<script lang="ts">
  // Admin 设置页懒加载组件的替身：把收到的 props 写进 data-* 供断言。
  interface Props {
    value?: { site_title?: string } | null
    loading?: boolean
    saving?: boolean
    error?: string
    sessionActive?: boolean
    onSubmit?: (payload: unknown) => void
  }
  let { value = null, loading = false, saving = false, error = '', sessionActive = true, onSubmit }: Props = $props()
</script>

<button
  type="button"
  data-testid="settings-probe"
  data-loading={String(loading)}
  data-saving={String(saving)}
  data-error={error}
  data-title={value?.site_title ?? ''}
  data-session-active={String(sessionActive)}
  onclick={() => onSubmit?.({ ok: true })}
>probe</button>
