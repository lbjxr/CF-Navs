import { describe, expect, it } from 'vitest'
import { BUILTIN_BACKGROUND_PRESET_IDS } from '../../shared/types'
import { findSettingsPayloadError } from '../../worker/lib/settingsPayload'

describe('settings patch validation', () => {
  it('rejects non-object requests and accepts an empty patch', () => {
    for (const value of [null, undefined, [], 'settings', 1, false]) {
      expect(findSettingsPayloadError(value)).toBe('settings payload')
    }
    expect(findSettingsPayloadError({})).toBeNull()
  })

  it.each([
    ['custom_accent_color', 'string'], ['custom_dark_accent_color', 'string'],
    ['site_title', 'string'], ['site_title_color', 'string'], ['custom_css', 'string'],
    ['custom_js', 'string'], ['image_host_url', 'string'], ['card_background_color', 'string'],
    ['card_text_color', 'string'], ['footer_html', 'string'],
    ['public_mode', 'boolean'], ['browser_sync_enabled', 'boolean'],
    ['card_show_description', 'boolean'], ['card_icon_show_title', 'boolean'],
    ['search_box_show', 'boolean'], ['search_engine_selector_show', 'boolean'],
    ['site_title_font_size', 'number'], ['card_background_opacity', 'number'],
  ])('keeps the primitive type check for %s', (field, type) => {
    const valid = type === 'string' ? '' : type === 'boolean' ? false : 0
    expect(findSettingsPayloadError({ [field]: valid })).toBeNull()
    expect(findSettingsPayloadError({ [field]: undefined })).toBeNull()
    for (const value of [null, [], {}, ...(type === 'string' ? [1, false] : type === 'boolean' ? [1, 'false'] : ['1', false])]) {
      expect(findSettingsPayloadError({ [field]: value })).toBe(field)
    }
  })

  it('preserves enum values and rejects unexpected values', () => {
    const enums = {
      theme: ['light', 'dark', 'auto'],
      background_preset_id: ['custom', ...BUILTIN_BACKGROUND_PRESET_IDS],
      card_description_mode: ['always', 'hover', 'hidden'],
      card_style: ['info', 'icon'],
    }
    for (const [field, values] of Object.entries(enums)) {
      for (const value of values) expect(findSettingsPayloadError({ [field]: value })).toBeNull()
      for (const value of [null, '', 1, [], 'unexpected']) expect(findSettingsPayloadError({ [field]: value })).toBe(field)
    }
  })

  it('reports the original first invalid field when several fields are bad', () => {
    expect(findSettingsPayloadError({ footer_html: 1, site_title: 2, theme: 'wrong' })).toBe('theme')
    expect(findSettingsPayloadError({ card_background_color: false, backgrounds: { light: {} } })).toBe('backgrounds.dark')
    expect(findSettingsPayloadError({ footer_html: false, navigation: { position: 'wrong' }, content_layout: { max_width: 'wide' } }))
      .toBe('content_layout.max_width')
  })

  it('accepts partial legacy backgrounds but requires both theme objects', () => {
    expect(findSettingsPayloadError({ background: {} })).toBeNull()
    expect(findSettingsPayloadError({ background: { blur: 0, value: '' }, backgrounds: { light: {}, dark: {} } })).toBeNull()
    for (const value of [null, [], { blur: '0' }, { type: 'wrong' }, { maskColor: 1 }]) {
      expect(findSettingsPayloadError({ background: value })).toBe('background')
      expect(findSettingsPayloadError({ backgrounds: { light: value, dark: {} } })).toBe('backgrounds.light')
    }
    expect(findSettingsPayloadError({ backgrounds: {} })).toBe('backgrounds.light')
    expect(findSettingsPayloadError({ backgrounds: { light: {} } })).toBe('backgrounds.dark')
  })

  it('keeps layout optional fields, including explicit invalid undefined values', () => {
    expect(findSettingsPayloadError({ content_layout: {} })).toBeNull()
    for (const field of ['max_width', 'max_width_unit', 'margin_x', 'margin_top', 'margin_bottom']) {
      expect(findSettingsPayloadError({ content_layout: { [field]: undefined } })).toBe(`content_layout.${field}`)
    }
    expect(findSettingsPayloadError({ content_layout: { max_width: 0, max_width_unit: '%', margin_x: 0 } })).toBeNull()
  })

  it('requires the existing navigation fields while tolerating legacy top_layout data', () => {
    expect(findSettingsPayloadError({ navigation: {} })).toBe('navigation.position')
    expect(findSettingsPayloadError({ navigation: { position: 'left' } })).toBe('navigation.always_expanded')
    for (const top_layout of [undefined, 'wrap', 'scroll', 'legacy']) {
      expect(findSettingsPayloadError({ navigation: { position: 'top', always_expanded: false, top_layout } })).toBeNull()
    }
    expect(findSettingsPayloadError({ search_engine: { current: '', engines: [] } })).toBeNull()
    expect(findSettingsPayloadError({ search_engine: {} })).toBe('search_engine.current')
    expect(findSettingsPayloadError({ search_engine: [] })).toBe('search_engine')
  })

  it('validates search engine structure, non-empty names, and query templates', () => {
    const valid = { current: 'Google', engines: [{ name: 'Google', icon: '', url_template: 'https://google.test/?q={q}' }] }
    expect(findSettingsPayloadError({ search_engine: valid })).toBeNull()

    const invalidCases: Array<[unknown, string]> = [
      [{ current: 1, engines: [] }, 'search_engine.current'],
      [{ current: 'Google', engines: {} }, 'search_engine.engines'],
      [{ current: 'Google', engines: [null] }, 'search_engine.engines.0'],
      [{ current: 'Google', engines: [{ name: '  ', icon: '', url_template: 'https://google.test/?q={q}' }] }, 'search_engine.engines.0.name'],
      [{ current: 'Google', engines: [{ name: 'Google', icon: 1, url_template: 'https://google.test/?q={q}' }] }, 'search_engine.engines.0.icon'],
      [{ current: 'Google', engines: [{ name: 'Google', icon: '', url_template: 'https://google.test/' }] }, 'search_engine.engines.0.url_template'],
    ]
    for (const [search_engine, error] of invalidCases) {
      expect(findSettingsPayloadError({ search_engine })).toBe(error)
    }
  })

  it('leaves normalization-owned and unknown fields under the existing contract', () => {
    expect(findSettingsPayloadError({ card_size: null, card_icon_size: '60', category_display: [], most_visited_count: '8', site_title_show: 0, extra: true }))
      .toBeNull()
  })
})
