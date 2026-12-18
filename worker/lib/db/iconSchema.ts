// Keep the installation DDL in schema.sql in sync. No image backfill during migration.
export const ICON_DATASET_KEY = 'icon_dataset_epoch'
export const INITIALIZE_ICON_DATASET_SQL = `INSERT OR IGNORE INTO settings (key, value)
  VALUES ('icon_dataset_epoch', json_quote(lower(hex(randomblob(16)))))`
export const REPLACE_ICON_DATASET_SQL = `INSERT OR REPLACE INTO settings (key, value)
  VALUES ('icon_dataset_epoch', json_quote(lower(hex(randomblob(16)))))`

// 全局图标标志位（图标本地优先缓存 v2）。任何可能改变客户端图标显示的变化都递增它：
// 对象增删、图标来源 / 正文 / 版本变化、可见性（is_private、所属分类）变化、参与图标 URL
// 版本的标题与链接变化。客户端只用它判断是否需要对照数据清理本地条目；逐个图标是否重下
// 由 URL 版本决定，所以多递增几次只是多一次本地扫描，不会多请求图片。
export const ICON_EPOCH_KEY = 'icon_epoch'
export const INITIALIZE_ICON_EPOCH_SQL = `INSERT OR IGNORE INTO settings (key, value) VALUES ('icon_epoch', '0')`
const BUMP_ICON_EPOCH = `UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch';`

type IconTable = 'bookmarks' | 'categories'
type IconObject = 'bookmark' | 'category'

function changedFields(fields: readonly string[]): string {
  return fields.map(field => `NEW.${field} IS NOT OLD.${field}`).join(' OR ')
}

// Installer and migration retain the same trigger names and rules for both object types.
function epochTriggers(object: IconObject, table: IconTable, fields: readonly string[]): string[] {
  const groups = object === 'bookmark' ? [fields.slice(0, 3), fields.slice(3, 5), fields.slice(5)] : [fields.slice(0, 3), fields.slice(3)]
  return [
    ...['insert', 'delete'].map(event => `CREATE TRIGGER IF NOT EXISTS ${object}_icon_epoch_${event} AFTER ${event.toUpperCase()} ON ${table}
  BEGIN ${BUMP_ICON_EPOCH} END`),
    `CREATE TRIGGER IF NOT EXISTS ${object}_icon_epoch_update
  AFTER UPDATE OF ${fields.join(', ')} ON ${table}
  WHEN ${groups.map(changedFields).join('\n    OR ')}
  BEGIN ${BUMP_ICON_EPOCH} END`,
  ]
}

function versionTriggers(object: IconObject, table: IconTable, sources: readonly string[]): string[] {
  const sourceChange = changedFields(sources)
  const sourceGuard = sources.length > 1 ? `(${sourceChange})` : sourceChange
  // Preserve the installation DDL byte for byte, including its wrapped bookmark SQL.
  const conditionBreak = sources.length > 1 ? '\n    ' : ' '
  const statementBreak = sources.length > 1 ? '\n      ' : ' '
  return [
    `CREATE TRIGGER IF NOT EXISTS ${object}_icon_legacy_body
  AFTER UPDATE OF icon_blob ON ${table}
  WHEN NEW.icon_blob IS NOT OLD.icon_blob
    AND NEW.icon_revision IS OLD.icon_revision
    AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE ${table} SET icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1${statementBreak}WHERE id = NEW.id;
  END`,
    `CREATE TRIGGER IF NOT EXISTS ${object}_icon_legacy_source
  AFTER UPDATE OF ${sources.join(', ')} ON ${table}
  WHEN ${sourceGuard}${conditionBreak}AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE ${table} SET icon_blob = NULL, icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1${statementBreak}WHERE id = NEW.id;
  END`,
    `CREATE TRIGGER IF NOT EXISTS ${object}_icon_publish
  AFTER UPDATE OF icon_revision, ${sources.join(', ')} ON ${table}
  WHEN (OLD.icon_revision IS NOT NULL AND NEW.icon_revision IS NOT OLD.icon_revision)${conditionBreak}OR ${sourceChange}
  BEGIN
    INSERT OR REPLACE INTO settings (key, value)${statementBreak}VALUES ('data_version', json_quote(lower(hex(randomblob(16)))));
  END`,
  ]
}

export const ICON_EPOCH_TRIGGERS = [
  ...epochTriggers('bookmark', 'bookmarks', ['icon', 'icon_source', 'icon_blob', 'icon_revision', 'is_private', 'category_id', 'title', 'url']),
  ...epochTriggers('category', 'categories', ['icon', 'icon_blob', 'icon_revision', 'is_private', 'parent_id', 'title']),
]
export const BOOKMARK_ICON_TRIGGERS = versionTriggers('bookmark', 'bookmarks', ['icon', 'icon_source'])
export const CATEGORY_ICON_TRIGGERS = versionTriggers('category', 'categories', ['icon'])
