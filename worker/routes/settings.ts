import { Hono } from 'hono'
import type { Settings, SettingsUpdateReq } from '../../shared/types'
import { SETTINGS_KEYS } from '../../shared/settings'
import { normalizeCardIconSize, normalizeCardSizeSetting, normalizeCategoryDisplaySetting } from '../../shared/settings'
import { ensureBrowserSyncCategoryStatement, ensureSchema, getSettings, settingsFromPatchDefaults, updateSettings, writeSettingsPatch } from '../lib/db'
import { createMutationReceipt } from '../lib/db/mutation'
import { mutationJson } from '../lib/mutationResponse'
import { ok } from '../lib/response'
import { badRequest, readJson, serverError } from '../lib/routeHelpers'
import { findSettingsLengthError } from '../lib/settingsLimits'
import { findSettingsPayloadError } from '../lib/settingsPayload'
import type { HonoEnv } from '../types'

const COMPLETE_PUBLIC_SETTINGS_KEYS: readonly (keyof Settings)[] = SETTINGS_KEYS

function isCompletePublicSettingsPatch(body: SettingsUpdateReq): body is Partial<Settings> {
  return COMPLETE_PUBLIC_SETTINGS_KEYS.every((key) => body[key] !== undefined)
}

export const settingsRoutes = new Hono<HonoEnv>()

settingsRoutes.get('/', async (c) => {
  try {
    return c.json(ok(await getSettings(c.env.DB)))
  } catch (error) {
    return serverError(c, 'failed to get settings', error)
  }
})

settingsRoutes.put('/', async (c) => {
  const body = await readJson<SettingsUpdateReq>(c)
  const payloadError = findSettingsPayloadError(body)
  if (!body || payloadError) return badRequest(c, `invalid ${payloadError ?? 'settings payload'}`)

  // 类型校验全过之后再统一查长度，错误消息里带上字段名和上限。
  const lengthError = findSettingsLengthError(body as Record<string, unknown>)
  if (lengthError) {
    return badRequest(c, `${lengthError.field} exceeds the ${lengthError.max} character limit`)
  }

  try {
    const settingsPatch: SettingsUpdateReq = { ...body }
    if (body.card_size !== undefined) settingsPatch.card_size = normalizeCardSizeSetting(body.card_size)
    if (body.card_icon_size !== undefined) settingsPatch.card_icon_size = normalizeCardIconSize(body.card_icon_size)
    if (body.category_display !== undefined) settingsPatch.category_display = normalizeCategoryDisplaySetting(body.category_display)
    if (body.card_description_mode !== undefined) {
      settingsPatch.card_show_description = body.card_description_mode === 'always'
    } else if (body.card_show_description !== undefined) {
      settingsPatch.card_description_mode = body.card_show_description ? 'always' : 'hidden'
    }
    const receipt = createMutationReceipt()
    // 同步分类语句依赖 categories.parent_id；与原 ensureBrowserSyncCategory 一样先确保旧库已迁移（isolate 内只查一次）。
    if (body.browser_sync_enabled === true) await ensureSchema(c.env.DB)
    // 开启浏览器同步时幂等创建同步根分类，与设置写入、data_version 提升同一 batch 提交。
    const writeOptions = {
      receipt,
      extraStatements: body.browser_sync_enabled === true ? [ensureBrowserSyncCategoryStatement(c.env.DB)] : [],
    }
    const hasCompletePublicSettings = isCompletePublicSettingsPatch(settingsPatch)
    let settings: Settings
    if (hasCompletePublicSettings) {
      await writeSettingsPatch(c.env.DB, settingsPatch, writeOptions)
      settings = settingsFromPatchDefaults(settingsPatch)
    } else {
      settings = await updateSettings(c.env.DB, settingsPatch, writeOptions)
    }
    return mutationJson(c, settings, receipt, { siteConfig: true })
  } catch (error) {
    return serverError(c, 'failed to update settings', error)
  }
})

export default settingsRoutes
