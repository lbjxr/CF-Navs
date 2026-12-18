<svelte:options runes />

<script lang="ts">
  import { createSettingsFormSync, type SettingsSectionProps as Props } from './settingsSection'
  import Slider from '../ui/Slider.svelte'
  import ColorAlphaInput from '../ColorAlphaInput.svelte'
  import { assessTextContrast } from '../../lib/colorContrast'

  let { form = $bindable(), saving = false }: Props = $props()
  const hintId = $props.id()
  const levels = [
    { id: 'root', label: '一级分类', font: 'root_font_size', icon: 'root_icon_size', color: 'root_title_color', fontMin: 12, fontMax: 28, iconMin: 14, iconMax: 36 },
    { id: 'child', label: '二级分类', font: 'child_font_size', icon: 'child_icon_size', color: 'child_title_color', fontMin: 11, fontMax: 24, iconMin: 12, iconMax: 32 },
  ] as const

  function contrastHint(color: string): string {
    if (!color.trim()) return ''
    if (form.custom_css.trim()) return '已配置自定义 CSS，可能改变文字与背景；无法自动确认实际对比，请在首页检查。可留空跟随主题。'
    let low = false
    const readings = (['light', 'dark'] as const).map((theme) => {
      const label = theme === 'light' ? '浅色' : '深色'
      const reading = assessTextContrast(color, form.backgrounds[theme])
      if (reading.ratio === null) {
        const background = reading.reason === 'image' ? '图片背景' : reading.reason === 'gradient' ? '渐变背景' : '当前颜色或透明背景'
        return `${label}：${background}无法自动确认，请在实际首页检查`
      }
      low ||= reading.ratio < 4.5
      return `${label}首页背景（含遮罩）：${reading.ratio.toFixed(2)}:1`
    })
    return `${readings.join('；')}。${low ? '对比度不足（目标 4.5:1），可留空跟随主题，或调整文字颜色后复查。' : '普通文字目标为 4.5:1；比值仅适用于已知的背景与遮罩。'}自定义 CSS 可能改变实际背景，请在首页复查。`
  }

  const rootHint = $derived(contrastHint(form.category_display.root_title_color))
  const childHint = $derived(contrastHint(form.category_display.child_title_color))

  const syncForm = createSettingsFormSync(() => form, (next) => { form = next })
</script>

<fieldset class="group group-wide category-display-settings" disabled={saving} oninput={() => void syncForm()}>
  <legend>分类标题字体与图标</legend>
  <p class="group-desc">按分类层级统一调整首页、导航和搜索分组的标题字号与图标尺寸。移动端自动使用 0.88 缩放，不额外增加一套设置。</p>

  <div class="category-display-grid">
    {#each levels as level (level.id)}
      {@const contrast = level.id === 'root' ? rootHint : childHint}
      <section class="category-display-level" aria-labelledby={`category-display-${level.id}-title`}>
        <h3 id={`category-display-${level.id}-title`}>{level.label}</h3>
        <Slider
          label="标题字号"
          ariaLabel={`${level.label}标题字号`}
          inputId={`settings-category-${level.id}-font-size`}
          min={level.fontMin}
          max={level.fontMax}
          step={1}
          format="px"
          bind:value={form.category_display[level.font]}
        />
        <Slider
          label="图标尺寸"
          ariaLabel={`${level.label}图标尺寸`}
          inputId={`settings-category-${level.id}-icon-size`}
          min={level.iconMin}
          max={level.iconMax}
          step={1}
          format="px"
          bind:value={form.category_display[level.icon]}
        />
        <div class="category-color-field">
          <span>标题颜色</span>
          <ColorAlphaInput
            bind:value={form.category_display[level.color]}
            onchange={() => void syncForm()}
            placeholder="留空跟随主题色"
            inputLabel={`${level.label}标题颜色值`}
            ariaDescribedby={contrast ? `${hintId}-${level.id}` : undefined}
          />
          {#if contrast}<p id={`${hintId}-${level.id}`} class="contrast-hint" data-testid={`category-${level.id}-contrast`}>{contrast}</p>{/if}
        </div>
      </section>
    {/each}
  </div>
</fieldset>

<style>
  .category-display-settings {
    display: grid;
    gap: 12px;
    margin: 0;
    padding: 18px;
    border: 1px solid var(--sp-group-border);
    border-radius: 16px;
    background: var(--sp-group-bg);
  }

  .category-display-settings legend {
    padding: 0 6px;
    color: var(--sp-strong);
    font-size: 15px;
    font-weight: 700;
  }

  .category-display-settings .group-desc {
    margin: 0;
  }

  .category-display-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 18px;
  }

  .category-display-level {
    display: grid;
    gap: 12px;
    min-width: 0;
    padding: 14px;
    border: 1px solid var(--sp-subsection-border);
    border-radius: 12px;
    background: var(--sp-group-bg-strong);
  }

  .category-display-level h3 {
    margin: 0;
    color: var(--sp-strong);
    font-size: 13px;
  }

  .category-color-field {
    display: grid;
    gap: 6px;
  }

  .category-color-field span {
    color: var(--sp-strong);
    font-size: 12px;
    font-weight: 600;
  }

  .contrast-hint {
    margin: 0;
    color: var(--sp-muted);
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }

  @media (max-width: 620px) {
    .category-display-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
