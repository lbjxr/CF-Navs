// 共享 SQL 常量与查询片段：列清单在多个数据模块间复用，集中维护避免漂移

import { PUBLIC_DATA_SETTINGS_KEYS } from '../../../shared/settings'

export const CATEGORY_LIST_SQL =
  "SELECT id, parent_id, title, icon, NULL AS icon_blob, CASE WHEN icon_blob IS NULL OR icon_blob = '' THEN 0 ELSE 1 END AS icon_cached, CASE WHEN icon_blob IS NOT NULL OR icon LIKE 'data:image/%' THEN 'image' END AS icon_display, icon_revision, icon_write_epoch, is_private, sort, created_at FROM categories ORDER BY parent_id IS NOT NULL, parent_id ASC, sort ASC, id ASC"
export const BOOKMARK_LIST_SQL =
  'SELECT id, category_id, title, url, icon, icon_source, icon_background_color, icon_blob, icon_revision, icon_write_epoch, description, description_mode, open_method, is_private, sort, click_count, created_at FROM bookmarks ORDER BY sort ASC, id ASC'
export const BOOKMARK_AGGREGATE_LIST_SQL =
  'SELECT id, category_id, title, url, icon, icon_source, icon_background_color, NULL AS icon_blob, CASE WHEN icon_blob IS NULL OR icon_blob = \'\' THEN 0 ELSE 1 END AS icon_cached, icon_revision, icon_write_epoch, description, description_mode, open_method, is_private, sort, click_count, created_at FROM bookmarks ORDER BY sort ASC, id ASC'
export const PUBLIC_CATEGORY_LIST_SQL =
  "SELECT id, parent_id, title, CASE WHEN icon LIKE 'data:image/%' THEN NULL ELSE icon END AS icon, NULL AS icon_blob, CASE WHEN icon_blob IS NULL OR icon_blob = '' THEN 0 ELSE 1 END AS icon_cached, CASE WHEN icon_blob IS NOT NULL OR icon LIKE 'data:image/%' THEN 'image' END AS icon_display, icon_revision, icon_write_epoch, is_private, sort FROM categories ORDER BY parent_id IS NOT NULL, parent_id ASC, sort ASC, id ASC"
export const PUBLIC_BOOKMARK_LIST_SQL =
  'SELECT id, category_id, title, url, icon, icon_source, icon_background_color, NULL AS icon_blob, CASE WHEN icon_blob IS NULL OR icon_blob = \'\' THEN 0 ELSE 1 END AS icon_cached, icon_revision, icon_write_epoch, description, description_mode, open_method, is_private, sort, click_count FROM bookmarks WHERE is_private = 0 ORDER BY click_count DESC, sort ASC, id ASC'
export const PRIVATE_BOOKMARK_LIST_SQL =
  'SELECT id, category_id, title, url, icon, icon_source, icon_background_color, NULL AS icon_blob, CASE WHEN icon_blob IS NULL OR icon_blob = \'\' THEN 0 ELSE 1 END AS icon_cached, icon_revision, icon_write_epoch, description, description_mode, open_method, is_private, sort, click_count FROM bookmarks ORDER BY click_count DESC, sort ASC, id ASC'
export const SETTINGS_LIST_SQL = 'SELECT key, value FROM settings'
export const PUBLIC_DATA_SETTINGS_LIST_SQL = `SELECT key, value FROM settings WHERE key IN (${[...PUBLIC_DATA_SETTINGS_KEYS, 'data_version', 'icon_dataset_epoch', 'icon_epoch']
  .map((key) => `'${key}'`)
  .join(',')})`

export const DATA_VERSION_KEY = 'data_version'

/**
 * 公开模式闸门的 SQL 片段：settings.public_mode 存的是 JSON 文本（"true" / "false"）。
 * 只有合法 JSON true 才算公开；缺行、非 JSON 或其它值一律按不可见处理（fail-closed）。
 * 用于把公开模式检查折进已有的可见性查询，避免每个匿名图标请求多一次 D1 往返。
 */
export const PUBLIC_MODE_IS_ENABLED_SQL = `COALESCE((
  SELECT CASE WHEN json_valid(value) THEN json_type(value) = 'true' ELSE 0 END
  FROM settings WHERE key = 'public_mode'
), 0) = 1`
