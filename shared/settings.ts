import type { CardSizeSetting, CategoryDisplaySetting, PublicSettings, Settings } from './types'

export const CATEGORY_DISPLAY_DEFAULTS: CategoryDisplaySetting = {
 root_font_size: 16,
 root_icon_size: 20,
 child_font_size: 14,
 child_icon_size: 18,
 root_title_color: '',
 child_title_color: '',
}

export const CATEGORY_DISPLAY_LIMITS = {
 root_font_size: { min: 12, max: 28 },
 root_icon_size: { min: 14, max: 36 },
 child_font_size: { min: 11, max: 24 },
 child_icon_size: { min: 12, max: 32 },
} as const

export const CATEGORY_TITLE_COLOR_MAX = 32

function normalizeInteger(value: unknown, fallback: number, min: number, max: number): number {
 if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
 return Math.min(max, Math.max(min, Math.round(value)))
}

export function normalizeCategoryDisplaySetting(value: unknown): CategoryDisplaySetting {
 const source = value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Partial<Record<keyof CategoryDisplaySetting, unknown>>
  : {}
 return {
  root_font_size: normalizeInteger(source.root_font_size, CATEGORY_DISPLAY_DEFAULTS.root_font_size, CATEGORY_DISPLAY_LIMITS.root_font_size.min, CATEGORY_DISPLAY_LIMITS.root_font_size.max),
  root_icon_size: normalizeInteger(source.root_icon_size, CATEGORY_DISPLAY_DEFAULTS.root_icon_size, CATEGORY_DISPLAY_LIMITS.root_icon_size.min, CATEGORY_DISPLAY_LIMITS.root_icon_size.max),
  child_font_size: normalizeInteger(source.child_font_size, CATEGORY_DISPLAY_DEFAULTS.child_font_size, CATEGORY_DISPLAY_LIMITS.child_font_size.min, CATEGORY_DISPLAY_LIMITS.child_font_size.max),
  child_icon_size: normalizeInteger(source.child_icon_size, CATEGORY_DISPLAY_DEFAULTS.child_icon_size, CATEGORY_DISPLAY_LIMITS.child_icon_size.min, CATEGORY_DISPLAY_LIMITS.child_icon_size.max),
  root_title_color: typeof source.root_title_color === 'string' ? source.root_title_color.trim().slice(0, CATEGORY_TITLE_COLOR_MAX) : '',
  child_title_color: typeof source.child_title_color === 'string' ? source.child_title_color.trim().slice(0, CATEGORY_TITLE_COLOR_MAX) : '',
 }
}
export const CARD_SIZE_DEFAULTS: CardSizeSetting = {
 width: 160,
 height: 60,
}

export const CARD_SIZE_LIMITS = {
 // 40 px 是用户在 2026-09-04 裁定的下限（PROB-28 / #13）。它低于 44 px 触控目标建议值，
 // 属于已知取舍：换来更密的列数，代价是点击区域小于无障碍推荐尺寸。
 width: { min: 40, max: 400 },
 height: { min: 0, max: 300 },
} as const

export const CARD_ICON_SIZE_LIMITS = { min: 40, max: 100 } as const

export function normalizeCardSizeSetting(value: unknown): CardSizeSetting {
 const source = value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Partial<Record<keyof CardSizeSetting, unknown>>
  : {}
 return {
  width: normalizeInteger(source.width, CARD_SIZE_DEFAULTS.width, CARD_SIZE_LIMITS.width.min, CARD_SIZE_LIMITS.width.max),
  height: normalizeInteger(source.height, CARD_SIZE_DEFAULTS.height, CARD_SIZE_LIMITS.height.min, CARD_SIZE_LIMITS.height.max),
 }
}

export function normalizeCardIconSize(value: unknown): number {
 return normalizeInteger(value, 60, CARD_ICON_SIZE_LIMITS.min, CARD_ICON_SIZE_LIMITS.max)
}


export const SETTINGS_KEYS = [
 'site_title',
 'site_title_color',
 'site_title_font_size',
 'public_mode',
 'browser_sync_enabled',
 'theme',
 'background_preset_id',
 'custom_accent_color',
 'custom_dark_accent_color',
 'background',
 'backgrounds',
 'custom_css',
 'custom_js',
 'image_host_url',
 'search_engine',
 'card_size',
 'card_style',
 'card_icon_size',
 'category_display',
 'card_show_description',
 'card_description_mode',
 'card_background_color',
 'card_background_opacity',
 'card_icon_show_title',
 'card_text_color',
 'search_box_show',
 'search_engine_selector_show',
 'content_layout',
 'navigation',
 'footer_html',
 'most_visited_count',
 'site_title_show',
] as const satisfies readonly (keyof Settings)[]

export const PUBLIC_SETTINGS_KEYS = [
 'site_title',
 'site_title_color',
 'site_title_font_size',
 'theme',
 'background_preset_id',
 'custom_accent_color',
 'custom_dark_accent_color',
 'background',
 'backgrounds',
 'search_engine',
 'image_host_url',
 'card_size',
 'card_style',
 'card_icon_size',
 'category_display',
 'card_show_description',
 'card_description_mode',
 'card_background_color',
 'card_background_opacity',
 'card_icon_show_title',
 'card_text_color',
 'search_box_show',
 'search_engine_selector_show',
 'content_layout',
 'navigation',
 'footer_html',
 'custom_css',
 'custom_js',
 'most_visited_count',
 'site_title_show',
] as const satisfies readonly (keyof PublicSettings)[]

export const PUBLIC_DATA_SETTINGS_KEYS = [
 'public_mode',
 ...PUBLIC_SETTINGS_KEYS,
] as const satisfies readonly (keyof Settings)[]

type PublicSettingKey = typeof PUBLIC_SETTINGS_KEYS[number]

export function toPublicSettings(settings: Settings): PublicSettings {
 // The fixed tuple bounds the partial construction; the return type checks its completeness.
 const out = {} as Pick<Settings, PublicSettingKey>
 const copy = <K extends PublicSettingKey>(key: K) => {
  out[key] = settings[key]
 }
 for (const key of PUBLIC_SETTINGS_KEYS) copy(key)
 return out
}
