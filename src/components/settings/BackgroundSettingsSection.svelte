<svelte:options runes />

<script lang="ts">
  import {
    applyBackgroundPreset,
    cloneSettingsForm,
    getActiveGradientPresetId,
    markBackgroundPresetCustom,
  } from '../../lib/settingsForm'
  import type { ThemeGradientPreset } from '../../lib/themePresets'
  import type { SettingsSectionProps as Props } from './settingsSection'
  import ColorAlphaInput from '../ColorAlphaInput.svelte'
  import GradientPresetSelector from './GradientPresetSelector.svelte'

  let { form = $bindable(), saving = false }: Props = $props()

  const activeGradientPresetId = $derived(getActiveGradientPresetId(form))

  function selectCustomPreset(): void {
    form = markBackgroundPresetCustom(form)
  }

  function selectPreset(preset: ThemeGradientPreset): void {
    form = applyBackgroundPreset(form, preset)
  }
</script>

<fieldset id="settings-section-appearance" class="group group-wide group-background" disabled={saving} onchange={() => form = cloneSettingsForm(form)}>
  <legend>配色方案</legend>
  <GradientPresetSelector
    {activeGradientPresetId}
    oncustom={selectCustomPreset}
    onselect={selectPreset}
  />
  {#if activeGradientPresetId === 'custom'}
    <div class="custom-accent-fields settings-grid">
      <div class="field field-color">
        <span>自定义浅色强调色</span>
        <ColorAlphaInput
          bind:value={form.custom_accent_color}
          placeholder="#2563eb"
          inputLabel="自定义浅色强调色值"
          swatchTitle="选择自定义浅色强调色"
          alphaText="自定义浅色强调色透明度"
        />
      </div>
      <div class="field field-color">
        <span>自定义深色强调色</span>
        <ColorAlphaInput
          bind:value={form.custom_dark_accent_color}
          placeholder="#7dd3fc"
          inputLabel="自定义深色强调色值"
          swatchTitle="选择自定义深色强调色"
          alphaText="自定义深色强调色透明度"
        />
      </div>
    </div>
  {/if}
</fieldset>

<style>
  .custom-accent-fields {
    margin-top: 10px;
  }

  .field-color {
    grid-column: span 6;
    min-width: 0;
  }

  @media (max-width: 960px) {
    .field-color {
      grid-column: 1 / -1;
    }
  }

  @container settings-editor (max-width: 620px) {
    .field-color {
      grid-column: 1 / -1;
    }
  }
</style>
