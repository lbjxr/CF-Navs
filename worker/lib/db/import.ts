// 数据导入：覆盖式重建，或原子追加合并。

import { type Bookmark, type Category, type Settings } from '../../../shared/types'
import { SETTINGS_KEYS } from '../../../shared/settings'
import { ensureSchema, withSchemaRetry } from './schema'
import { REPLACE_ICON_DATASET_SQL } from './iconSchema'
import { settingsPatchStatement } from './settings'
import { chunkImportRows, normalizeImportBookmark, normalizeImportCategory, remapImportRecords } from './importHelpers'
import { Mutation, type MutationReceipt } from './mutation'

export const CATEGORY_IMPORT_CHUNK_SIZE = 14
export const BOOKMARK_IMPORT_CHUNK_SIZE = 6
export class ImportConflictError extends Error {}

export async function getMergeImportState(db: D1Database): Promise<{
  categories: Category[]
  bookmarkMaxId: number
  bookmarkMaxSortByCategory: Array<{ category_id: number; max_sort: number }>
  versionRaw: string | null
}> {
  return await withSchemaRetry(db, async () => {
    const [categories, maxId, sorts, version] = await db.batch([
      db.prepare('SELECT id, parent_id, title, icon, is_private, sort, created_at FROM categories ORDER BY parent_id IS NOT NULL, parent_id ASC, sort ASC, id ASC'),
      db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM bookmarks'),
      db.prepare('SELECT category_id, MAX(sort) AS max_sort FROM bookmarks GROUP BY category_id'),
      db.prepare("SELECT value FROM settings WHERE key = 'data_version'"),
    ])
    return { categories: categories.results as Category[], bookmarkMaxId: Number((maxId.results?.[0] as { max_id?: number } | undefined)?.max_id ?? 0), bookmarkMaxSortByCategory: sorts.results as Array<{ category_id: number; max_sort: number }>, versionRaw: (version.results?.[0] as { value: string | null } | undefined)?.value ?? null }
  })
}

export async function importData(
  db: D1Database,
  data: { categories: Category[]; bookmarks: Bookmark[]; settings?: Partial<Settings> },
  receipt?: MutationReceipt,
  mergeVersionRaw?: string | null,
): Promise<{ categories: number; bookmarks: number; importedCategories: Category[]; importedBookmarks: Bookmark[] }> {
  await ensureSchema(db)
  const merging = arguments.length >= 4
  const now = Date.now()
  const remapped = merging ? null : remapImportRecords(data.categories, data.bookmarks, now)
  const categories = remapped?.categories ?? data.categories.map((category) => normalizeImportCategory(category, now))
  const bookmarks = remapped?.bookmarks ?? data.bookmarks.map((bookmark) => normalizeImportBookmark(bookmark, now))
  const mutation = new Mutation(db)
  const guard = merging ? crypto.randomUUID() : null

  if (merging) {
    if (mergeVersionRaw === undefined) throw new ImportConflictError('data changed during import; refresh and retry')
    mutation.add(db.prepare(`INSERT INTO settings (key, value)
      SELECT 'import_merge_guard', json_quote(?)
      WHERE (SELECT value FROM settings WHERE key = 'data_version') IS ?`).bind(guard, mergeVersionRaw))
  } else {
    mutation.add(db.prepare(REPLACE_ICON_DATASET_SQL), db.prepare('DELETE FROM bookmarks'), db.prepare('DELETE FROM categories'))
  }

  for (const chunk of chunkImportRows(categories, CATEGORY_IMPORT_CHUNK_SIZE)) {
    const rows = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')
    const values = chunk.flatMap((row) => [row.id, row.parent_id, row.title, row.icon, row.is_private === true || row.is_private === 1 ? 1 : 0, row.sort, row.created_at])
    mutation.add(guard
      ? db.prepare(`INSERT INTO categories (id, parent_id, title, icon, is_private, sort, created_at)
        SELECT column1, column2, column3, column4, column5, column6, column7 FROM (VALUES ${rows})
        WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'import_merge_guard' AND json_extract(value, '$') = ?)`).bind(...values, guard)
      : db.prepare(`INSERT INTO categories (id, parent_id, title, icon, is_private, sort, created_at) VALUES ${rows}`).bind(...values))
  }
  for (const chunk of chunkImportRows(bookmarks, BOOKMARK_IMPORT_CHUNK_SIZE)) {
    const rows = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
    const values = chunk.flatMap((row) => [row.id, row.category_id, row.title, row.url, row.icon, row.icon_source, row.icon_background_color, row.icon_blob, row.description, row.description_mode ?? null, row.open_method, row.is_private === true || row.is_private === 1 ? 1 : 0, row.sort, row.created_at, row.click_count ?? 0])
    mutation.add(guard
      ? db.prepare(`INSERT INTO bookmarks (id, category_id, title, url, icon, icon_source, icon_background_color, icon_blob, description, description_mode, open_method, is_private, sort, created_at, click_count)
        SELECT column1, column2, column3, column4, column5, column6, column7, column8, column9, column10, column11, column12, column13, column14, column15 FROM (VALUES ${rows})
        WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'import_merge_guard' AND json_extract(value, '$') = ?)`).bind(...values, guard)
      : db.prepare(`INSERT INTO bookmarks (id, category_id, title, url, icon, icon_source, icon_background_color, icon_blob, description, description_mode, open_method, is_private, sort, created_at, click_count) VALUES ${rows}`).bind(...values))
  }

  if (data.settings) {
    if (!guard) {
      const statement = settingsPatchStatement(db, data.settings)
      if (statement) mutation.add(statement)
    } else {
      const entries = SETTINGS_KEYS.filter((key) => key in data.settings!).map((key) => [key, data.settings![key]] as const)
      for (const chunk of chunkImportRows(entries, 50)) {
        const rows = chunk.map(() => '(?, ?)').join(', ')
        mutation.add(db.prepare(`INSERT INTO settings (key, value)
          SELECT column1, column2 FROM (VALUES ${rows})
          WHERE EXISTS (SELECT 1 FROM settings WHERE key = 'import_merge_guard' AND json_extract(value, '$') = ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
          .bind(...chunk.flatMap(([key, value]) => [key, JSON.stringify(value)]), guard))
      }
    }
  }

  if (guard) {
    mutation.bump({ sql: "EXISTS (SELECT 1 FROM settings WHERE key = 'import_merge_guard' AND json_extract(value, '$') = ?)", params: [guard] })
    mutation.add(db.prepare("DELETE FROM settings WHERE key = 'import_merge_guard' AND json_extract(value, '$') = ?").bind(guard))
  }
  const results = await mutation.commit(receipt)
  if (guard && (results[0]?.meta?.changes ?? 0) === 0) throw new ImportConflictError('data changed during import; refresh and retry')
  categories.sort((a, b) => Number(a.parent_id != null) - Number(b.parent_id != null) || (a.parent_id ?? 0) - (b.parent_id ?? 0) || a.sort - b.sort || a.id - b.id)
  bookmarks.sort((a, b) => a.sort - b.sort || a.id - b.id)
  return { categories: categories.length, bookmarks: bookmarks.length, importedCategories: categories, importedBookmarks: bookmarks }
}
