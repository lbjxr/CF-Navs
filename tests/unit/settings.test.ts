import { describe, expect, it } from 'vitest'
import type { Settings } from '../../shared/types'
import { PUBLIC_DATA_SETTINGS_KEYS, PUBLIC_SETTINGS_KEYS, SETTINGS_KEYS, toPublicSettings } from '../../shared/settings'

const settings: Settings = {
  site_title: 'CF-Navs',
  site_title_color: '#ffffff',
  site_title_font_size: 32,
  public_mode: true,
  browser_sync_enabled: false,
  theme: 'auto',
  background_preset_id: 'custom',
  custom_accent_color: '',
  custom_dark_accent_color: '',
  background: { type: 'color', value: '#0f172a', blur: 0, mask: 0.3, maskColor: '#000000' },
  backgrounds: {
    light: { type: 'color', value: '#ffffff', blur: 0, mask: 0.1, maskColor: '#ffffff' },
    dark: { type: 'color', value: '#0f172a', blur: 0, mask: 0.3, maskColor: '#000000' },
  },
  custom_css: 'body{}',
  custom_js: 'alert(1)',
  image_host_url: '',
  search_engine: {
    current: 'Google',
    engines: [{ name: 'Google', icon: '', url_template: 'https://www.google.com/search?q={q}' }],
  },
  card_size: { width: 80, height: 60 },
  card_style: 'info',
  card_icon_size: 60,
  category_display: { root_font_size: 16, root_icon_size: 20, child_font_size: 14, child_icon_size: 18, root_title_color: '#ff0000', child_title_color: '#00ff00' },
  card_show_description: true,
  card_description_mode: 'always',
  card_background_color: '#ffffff',
  card_background_opacity: 0.9,
  card_icon_show_title: true,
  card_text_color: '',
  search_box_show: true,
  search_engine_selector_show: true,
  content_layout: { max_width: 1200, max_width_unit: 'px', margin_x: 0, margin_top: 0, margin_bottom: 0 },
  navigation: { position: 'left', always_expanded: false, top_layout: 'scroll' },
  footer_html: '<p>Footer</p>',
  most_visited_count: 8,
  site_title_show: true,
}

describe('shared settings metadata', () => {
  it('keeps the settings key registry aligned with Settings shape', () => {
    expect(SETTINGS_KEYS).toEqual(Object.keys(settings))
  })

  it('publishes only the intended public settings subset', () => {
    const publicSettings = toPublicSettings(settings)

    expect(Object.keys(publicSettings)).toEqual([...PUBLIC_SETTINGS_KEYS])
    expect(publicSettings.site_title).toBe('CF-Navs')
    expect('public_mode' in publicSettings).toBe(false)
    expect('custom_css' in publicSettings).toBe(true)
    expect('custom_js' in publicSettings).toBe(true)
    expect(publicSettings.category_display.root_title_color).toBe('#ff0000')
    expect(publicSettings.category_display.child_title_color).toBe('#00ff00')
  })

  it('does not read or publish enumerable private settings', () => {
    const source = Object.defineProperties({ ...settings }, {
      admin_username: { enumerable: true, get() { throw new Error('private username read') } },
      admin_password: { enumerable: true, get() { throw new Error('private password read') } },
    })
    const publicSettings = toPublicSettings(source)

    expect(Object.keys(publicSettings)).toEqual([...PUBLIC_SETTINGS_KEYS])
    for (const key of ['public_mode', 'browser_sync_enabled', 'admin_username', 'admin_password']) {
      expect(Object.hasOwn(publicSettings, key), key).toBe(false)
    }
  })

  it('preserves ordinary own properties, undefined values and nested references without changing the source', () => {
    const source = Object.freeze(Object.defineProperty({ ...settings }, 'custom_css', { value: undefined }))
    const publicSettings = toPublicSettings(source)

    expect(publicSettings).not.toBe(source)
    expect(Object.getPrototypeOf(publicSettings)).toBe(Object.prototype)
    expect(Object.keys(publicSettings)).toEqual([...PUBLIC_SETTINGS_KEYS])
    expect(Object.getOwnPropertyDescriptor(publicSettings, 'custom_css')).toEqual({
      value: undefined, enumerable: true, writable: true, configurable: true,
    })
    for (const key of ['background', 'backgrounds', 'search_engine', 'card_size', 'category_display', 'content_layout', 'navigation'] as const) {
      expect(publicSettings[key], key).toBe(source[key])
    }
    expect(source.custom_css).toBeUndefined()
    expect(source.public_mode).toBe(true)
  })

  it('uses the public data key registry to fetch public mode plus public fields', () => {
    expect(PUBLIC_DATA_SETTINGS_KEYS).toEqual(['public_mode', ...PUBLIC_SETTINGS_KEYS])
  })
})
