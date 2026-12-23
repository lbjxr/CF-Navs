import { Hono } from 'hono'
import { ErrCode, type ImportReq, type ImportResp } from '../../shared/types'
import { getAdminData } from '../lib/db'
import { getMergeImportState, importData, ImportConflictError } from '../lib/db/import'
import { mergeImportData } from '../lib/db/importMerge'
import { validateImportPayload } from '../lib/importValidation'
import { MAX_IMPORT_BODY_BYTES, badRequest, readJson, serverError } from '../lib/routeHelpers'
import { fail } from '../lib/response'
import { createMutationReceipt } from '../lib/db/mutation'
import { mutationJson } from '../lib/mutationResponse'
import type { HonoEnv } from '../types'

export const dataRoutes = new Hono<HonoEnv>()

dataRoutes.post('/import', async (c) => {
  const body = await readJson<ImportReq>(c, MAX_IMPORT_BODY_BYTES)
  const validation = validateImportPayload(body)
  if (!validation.ok) return badRequest(c, validation.message)
  const payload = validation.payload

  try {
    const current = payload.mode === 'merge' ? await getMergeImportState(c.env.DB) : null
    const merged = current ? mergeImportData(current, payload) : null
    const receipt = createMutationReceipt()
    const result = current
      ? await importData(c.env.DB, { ...merged!.payload, settings: payload.settings }, receipt, current.versionRaw)
      : await importData(c.env.DB, {
        categories: payload.categories,
        bookmarks: payload.bookmarks,
        settings: payload.settings,
      }, receipt)
    // Import reconstructs IDs (including current merge mode); return its new dataset and versions.
    const data = await getAdminData(c.env.DB)
    return mutationJson<ImportResp>(c, {
      categories: payload.mode === 'merge' ? payload.categories.length : result.categories,
      bookmarks: payload.mode === 'merge' ? payload.bookmarks.length - (merged?.skippedBookmarks ?? 0) : result.bookmarks,
      data,
      mode: payload.mode ?? 'replace',
      created_categories: merged?.createdCategories ?? result.categories,
      reused_categories: merged?.reusedCategories ?? 0,
      // 合并模式跳过的重复链接，加上校验阶段因协议不合规被丢弃的条数。
      skipped_bookmarks: (merged?.skippedBookmarks ?? 0) + validation.droppedBookmarks,
    }, receipt, { siteConfig: true })
  } catch (error) {
    if (error instanceof ImportConflictError) return c.json(fail(ErrCode.CONFLICT, error.message))
    return serverError(c, 'failed to import data', error)
  }
})

export default dataRoutes
