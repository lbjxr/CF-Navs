<svelte:options runes />

<script lang="ts">
  import { createSettingsFormSync, type SettingsSectionProps as Props } from './settingsSection'
  import Switch from '../ui/Switch.svelte'
  import Tooltip from '../ui/Tooltip.svelte'
  import Slider from '../ui/Slider.svelte'

  let { form = $bindable(), saving = false }: Props = $props()

  const toggles = [
    { key: 'site_title_show', label: '显示站点标题', hint: '' },
    { key: 'search_box_show', label: '显示搜索框', hint: '' },
    { key: 'search_engine_selector_show', label: '显示引擎选择器', hint: '关闭后固定使用默认搜索引擎，不展示切换下拉框。' },
  ] as const

  const syncForm = createSettingsFormSync(() => form, (next) => { form = next })

  function setField(key: 'site_title_show' | 'search_box_show' | 'search_engine_selector_show', value: boolean): void {
    form[key] = value
    void syncForm()
  }
</script>

<fieldset id="settings-section-search-display" class="group group-wide" disabled={saving}>
  <legend>首页显示</legend>
  <p class="group-desc">控制首页标题、搜索入口和「经常访问」区域的显示方式。</p>

  <div class="form-grid search-display-grid">
    <div class="field field-range">
      <Slider
        label="经常访问展示数量"
        format="count"
        zeroLabel="0 (隐藏)"
        countUnit="个"
        min={0}
        max={20}
        step={1}
        bind:value={form.most_visited_count}
        oninput={() => void syncForm()}
      />
    </div>

    {#each toggles as toggle (toggle.key)}
      {@const isSelector = toggle.key === 'search_engine_selector_show'}
      <div class="field-switch field-toggle" class:disabled={isSelector && !form.search_box_show}>
        <span class="switch-copy">{toggle.label}{#if toggle.hint} <Tooltip text={toggle.hint} />{/if}</span>
        <Switch
          checked={form[toggle.key]}
          disabled={isSelector && (saving || !form.search_box_show)}
          ariaLabel={toggle.label}
          onchange={(checked) => setField(toggle.key, checked)}
        />
      </div>
    {/each}
  </div>
</fieldset>

<style>
  .field-range {
    grid-column: 1 / -1;
  }

  .field-toggle {
    grid-column: span 4;
  }

  @media (max-width: 960px) {
    .field-toggle {
      grid-column: 1 / -1;
    }
  }
</style>
