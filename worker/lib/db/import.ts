// 数据导入：覆盖式重建，或带版本守卫的原子追加合并。
import { type Bookmark, type Category, type Settings } from '../../../shared/types'
import { ensureSchema, withSchemaRetry } from './schema'
import { REPLACE_ICON_DATASET_SQL } from './iconSchema'
import { settingsPatchStatement } from './settings'
import { chunkImportRows, normalizeImportBookmark, normalizeImportCategory, remapImportRecords } from './importHelpers'
import { Mutation, type MutationReceipt } from './mutation'

export const CATEGORY_IMPORT_CHUNK_SIZE = 14
export const BOOKMARK_IMPORT_CHUNK_SIZE = 6
export class ImportConflictError extends Error {}

export function getMergeImportState(db: D1Database) {
  return withSchemaRetry(db, async () => {
    const [categories, maxId, sorts, version, categorySequence] = await db.batch([
      db.prepare('SELECT id, parent_id, title, icon, is_private, sort, created_at FROM categories ORDER BY parent_id IS NOT NULL, parent_id ASC, sort ASC, id ASC'),
      db.prepare("SELECT MAX(COALESCE(MAX(id), 0), COALESCE((SELECT seq FROM sqlite_sequence WHERE name='bookmarks'), 0)) AS max_id FROM bookmarks"),
      db.prepare('SELECT category_id, MAX(sort) AS max_sort FROM bookmarks GROUP BY category_id'),
      db.prepare("SELECT value FROM settings WHERE key = 'data_version'"),
      db.prepare("SELECT seq FROM sqlite_sequence WHERE name='categories'"),
    ])
    return {
      categories: (categories.results ?? []) as Category[],
      bookmarkMaxId: Number((maxId.results?.[0] as { max_id: number } | undefined)?.max_id ?? 0),
      categoryMaxId: Number((categorySequence.results?.[0] as { seq: number } | undefined)?.seq ?? 0),
      bookmarkMaxSortByCategory: (sorts.results ?? []) as Array<{ category_id: number; max_sort: number }>,
      versionRaw: (version.results?.[0] as { value: string | null } | undefined)?.value ?? null,
    }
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
  if (merging && mergeVersionRaw === undefined) throw new ImportConflictError('missing import version')
  const now = Date.now()
  const normalized = merging ? {
    categories: data.categories.map((row) => normalizeImportCategory(row, now)),
    bookmarks: data.bookmarks.map((row) => normalizeImportBookmark(row, now)),
  } : remapImportRecords(data.categories, data.bookmarks, now)
  const { categories, bookmarks } = normalized
  const mutation = new Mutation(db)
  const guard = merging ? crypto.randomUUID() : null
  const guardSql = "EXISTS (SELECT 1 FROM settings WHERE key = 'import_merge_guard' AND value = json_quote(?))"
  if (guard) {
    mutation.add(db.prepare("INSERT INTO settings (key, value) SELECT 'import_merge_guard', json_quote(?) WHERE (SELECT value FROM settings WHERE key = 'data_version') IS ?").bind(guard, mergeVersionRaw))
  } else {
    mutation.add(db.prepare(REPLACE_ICON_DATASET_SQL), db.prepare('DELETE FROM bookmarks'), db.prepare('DELETE FROM categories'))
  }
  function addRows(table: 'categories' | 'bookmarks', columns: string, values: unknown[][], size: number): void {
    for (const chunk of chunkImportRows(values, size)) {
      const tuples = chunk.map((row) => `(${row.map(() => '?').join(', ')})`).join(', ')
      // Column order comes only from the fixed call sites; image revisions are never imported.
      const select = chunk[0].map((_, index) => `column${index + 1}`).join(', ')
      const sql = `INSERT INTO ${table} (${columns}) ` + (guard
        ? `SELECT ${select} FROM (VALUES ${tuples}) WHERE ${guardSql}` : `VALUES ${tuples}`)
      mutation.add(db.prepare(sql).bind(...chunk.flat(), ...(guard ? [guard] : [])))
    }
  }
  addRows('categories', 'id, parent_id, title, icon, is_private, sort, created_at', categories.map((row) => [row.id, row.parent_id, row.title, row.icon, row.is_private ? 1 : 0, row.sort, row.created_at]), CATEGORY_IMPORT_CHUNK_SIZE)
  addRows('bookmarks', 'id, category_id, title, url, icon, icon_source, icon_background_color, icon_blob, description, description_mode, open_method, is_private, sort, created_at, click_count', bookmarks.map((row) => [row.id, row.category_id, row.title, row.url, row.icon, row.icon_source, row.icon_background_color, row.icon_blob, row.description, row.description_mode ?? null, row.open_method, row.is_private ? 1 : 0, row.sort, row.created_at, row.click_count ?? 0]), BOOKMARK_IMPORT_CHUNK_SIZE)
  if (data.settings && !merging) {
    const statement = settingsPatchStatement(db, data.settings)
    if (statement) mutation.add(statement)
  }
  if (guard) {
    mutation.bump({ sql: categories.length || bookmarks.length ? guardSql : '0', params: categories.length || bookmarks.length ? [guard] : [] })
    mutation.add(db.prepare("DELETE FROM settings WHERE key = 'import_merge_guard' AND value = json_quote(?)").bind(guard))
  }
  const results = await mutation.commit(receipt)
  if (guard && !results[0]?.meta?.changes) throw new ImportConflictError('data changed during import; refresh and retry')
  categories.sort((a, b) => Number(a.parent_id != null) - Number(b.parent_id != null) || (a.parent_id ?? 0) - (b.parent_id ?? 0) || a.sort - b.sort || a.id - b.id)
  bookmarks.sort((a, b) => a.sort - b.sort || a.id - b.id)
  return { categories: categories.length, bookmarks: bookmarks.length, importedCategories: categories, importedBookmarks: bookmarks }
}
