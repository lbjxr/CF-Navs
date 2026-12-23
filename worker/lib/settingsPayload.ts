import { BUILTIN_BACKGROUND_PRESET_IDS, type Settings } from '../../shared/types'

type FieldValidator = (value: unknown) => string | null
type FieldRule = 'string' | 'number' | 'boolean' | readonly string[] | FieldValidator
type FieldRules = ReadonlyArray<readonly [field: string, rule: FieldRule]>
type Presence = 'optional' | 'present' | 'required'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// The order is part of the API: a request with several bad fields reports the first one.
function firstInvalidField(value: Record<string, unknown>, rules: FieldRules, presence: Presence = 'optional'): string | null {
  for (const [field, rule] of rules) {
    if (presence === 'optional' && value[field] === undefined) continue
    if (presence === 'present' && !(field in value)) continue
    const nestedError = typeof rule === 'function' ? rule(value[field])
      : typeof rule === 'string' ? typeof value[field] === rule ? null : ''
      : rule.includes(value[field] as string) ? null : ''
    if (nestedError !== null) return nestedError ? `${field}.${nestedError}` : field
  }
  return null
}

function recordFields(rules: FieldRules, presence: Presence = 'optional'): FieldValidator {
  return (value) => isRecord(value) ? firstInvalidField(value, rules, presence) : ''
}

const backgroundFields = recordFields([
  ['type', ['image', 'color', 'gradient']],
  ['value', 'string'],
  ['blur', 'number'],
  ['mask', 'number'],
  ['maskColor', 'string'],
])
// Invalid partial background fields historically report the object, not its leaf.
const backgroundRule: FieldValidator = (value) => backgroundFields(value) === null ? null : ''

export function findSearchEngineSettingError(value: unknown): string | null {
  if (!isRecord(value)) return ''
  if (typeof value.current !== 'string') return 'current'
  if (!Array.isArray(value.engines)) return 'engines'
  for (let index = 0; index < value.engines.length; index += 1) {
    const engine = value.engines[index]
    if (!isRecord(engine)) return `engines.${index}`
    if (typeof engine.name !== 'string' || !engine.name.trim()) return `engines.${index}.name`
    if (typeof engine.icon !== 'string') return `engines.${index}.icon`
    if (typeof engine.url_template !== 'string' || !engine.url_template.includes('{q}')) return `engines.${index}.url_template`
  }
  return null
}

const SETTINGS_PATCH_RULES = [
  ['theme', ['light', 'dark', 'auto']],
  ['background_preset_id', ['custom', ...BUILTIN_BACKGROUND_PRESET_IDS]],
  ['custom_accent_color', 'string'],
  ['custom_dark_accent_color', 'string'],
  ['public_mode', 'boolean'],
  ['browser_sync_enabled', 'boolean'],
  ['site_title', 'string'],
  ['site_title_color', 'string'],
  ['site_title_font_size', 'number'],
  ['custom_css', 'string'],
  ['custom_js', 'string'],
  ['image_host_url', 'string'],
  ['background', backgroundRule],
  ['backgrounds', recordFields([
    ['light', backgroundRule],
    ['dark', backgroundRule],
  ], 'required')],
  ['search_engine', findSearchEngineSettingError],
  ['card_background_color', 'string'],
  ['card_show_description', 'boolean'],
  ['card_description_mode', ['always', 'hover', 'hidden']],
  ['card_background_opacity', 'number'],
  ['card_icon_show_title', 'boolean'],
  ['card_style', ['info', 'icon']],
  ['card_text_color', 'string'],
  ['search_box_show', 'boolean'],
  ['search_engine_selector_show', 'boolean'],
  ['content_layout', recordFields([
    ['max_width', 'number'],
    ['max_width_unit', ['px', '%']],
    ['margin_x', 'number'],
    ['margin_top', 'number'],
    ['margin_bottom', 'number'],
  ], 'present')],
  ['navigation', recordFields([
    ['position', ['left', 'top']],
    ['always_expanded', 'boolean'],
  ], 'required')],
  ['footer_html', 'string'],
] as const satisfies ReadonlyArray<readonly [field: keyof Settings, rule: FieldRule]>

/** Payload shape validation; normalization and length errors retain their existing paths. */
export function findSettingsPayloadError(value: unknown): string | null {
  return isRecord(value) ? firstInvalidField(value, SETTINGS_PATCH_RULES) : 'settings payload'
}
