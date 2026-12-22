-- CF-Navs D1 schema（单用户，无 user_id）

-- 分类（栏目）
CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id   INTEGER,                    -- NULL=一级分类，非空=所属一级分类
  title       TEXT NOT NULL,
  icon        TEXT,                       -- 图标 URL（可填 cftc 直链）
  icon_blob   TEXT,
  icon_revision TEXT,
  icon_write_epoch INTEGER NOT NULL DEFAULT 0,
  is_private  INTEGER NOT NULL DEFAULT 0,-- 0=访客可见 1=仅登录可见
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

-- 书签
CREATE TABLE IF NOT EXISTS bookmarks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id  INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  url          TEXT NOT NULL,             -- 站点地址
  icon         TEXT,                      -- 图标 URL（cftc 直链 / 自动获取结果）
  icon_source  TEXT,                      -- 图标获取方式：direct/favicon_im/logo_surf/google/iconify/custom
  icon_background_color TEXT,             -- 单个图标背景色
  icon_revision TEXT,                      -- verified content revision, independent of app releases
  icon_write_epoch INTEGER NOT NULL DEFAULT 0, -- delayed-write fence
  icon_blob    TEXT,                      -- 图标 base64 缓存（本地回退方案）
  description  TEXT,
  description_mode TEXT,
  open_method  INTEGER NOT NULL DEFAULT 1,-- 1=新窗口 2=当前页 3=当前页弹层
  is_private   INTEGER NOT NULL DEFAULT 0,-- 0=公开 1=仅登录可见
  sort         INTEGER NOT NULL DEFAULT 0,
  click_count  INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

-- Logout tombstones store token digests, never bearer tokens.
CREATE TABLE IF NOT EXISTS session_revocations (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_revocations_expiry ON session_revocations(expires_at);

CREATE TABLE IF NOT EXISTS install_rate_limits (
  client_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_install_rate_limits_reset ON install_rate_limits(reset_at);

CREATE TABLE IF NOT EXISTS error_report_rate_limits (
  client_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_error_report_rate_limits_reset ON error_report_rate_limits(reset_at);

-- 公开点击计数限流（每 IP + 书签 10 分钟最多 3 次）；与 worker/lib/clickRateLimit.ts 保持一致。
CREATE TABLE IF NOT EXISTS click_rate_limits (
  client_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_click_rate_limits_reset ON click_rate_limits(reset_at);

CREATE INDEX IF NOT EXISTS idx_bookmarks_category ON bookmarks(category_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_sort ON bookmarks(category_id, sort);
CREATE INDEX IF NOT EXISTS idx_bookmarks_sort_global ON bookmarks(sort, id);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(sort);
CREATE INDEX IF NOT EXISTS idx_categories_sort_id ON categories(sort, id);
CREATE INDEX IF NOT EXISTS idx_categories_parent_sort_id ON categories(parent_id, sort, id);

-- 全局设置（key-value，避免频繁改表结构）
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT                             -- JSON 字符串
);

-- 默认设置（仅当不存在时插入）
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('site_title', '"CF-Navs"'),
  ('site_title_color', '""'),
  ('site_title_font_size', '32'),
  ('public_mode', 'true'),
  ('browser_sync_enabled', 'false'),
  ('theme', '"light"'),
  ('background_preset_id', '"ocean-depths"'),
  ('custom_accent_color', '""'),
  ('custom_dark_accent_color', '""'),
  ('background', '{"type":"gradient","value":"radial-gradient(circle at 16% 12%, rgba(56, 189, 248, 0.5), transparent 44%), radial-gradient(circle at 84% 18%, rgba(45, 212, 191, 0.42), transparent 46%), radial-gradient(circle at 52% 96%, rgba(147, 197, 253, 0.46), transparent 50%), linear-gradient(145deg, #eff9ff 0%, #e7f5fe 46%, #e9f9f8 100%)","blur":0,"mask":0.06,"maskColor":"#ffffff"}'),
  ('backgrounds', '{"light":{"type":"gradient","value":"radial-gradient(circle at 16% 12%, rgba(56, 189, 248, 0.5), transparent 44%), radial-gradient(circle at 84% 18%, rgba(45, 212, 191, 0.42), transparent 46%), radial-gradient(circle at 52% 96%, rgba(147, 197, 253, 0.46), transparent 50%), linear-gradient(145deg, #eff9ff 0%, #e7f5fe 46%, #e9f9f8 100%)","blur":0,"mask":0.06,"maskColor":"#ffffff"},"dark":{"type":"gradient","value":"radial-gradient(circle at 16% 12%, rgba(14, 165, 233, 0.44), transparent 48%), radial-gradient(circle at 84% 20%, rgba(20, 184, 166, 0.32), transparent 48%), radial-gradient(circle at 52% 96%, rgba(59, 130, 246, 0.3), transparent 54%), linear-gradient(145deg, #041828 0%, #06304a 50%, #0a2038 100%)","blur":0,"mask":0.12,"maskColor":"#000000"}}'),
  ('custom_css', '""'),
  ('custom_js', '""'),
  ('image_host_url', '""'),
  ('site_title_show', 'true'),
  ('most_visited_count', '8'),
  ('search_engine', '{"current":"Google","engines":[{"name":"Google","icon":"","url_template":"https://www.google.com/search?q={q}"},{"name":"Bing","icon":"","url_template":"https://www.bing.com/search?q={q}"}]}'),
  ('card_size', '{"width":160,"height":60}'),
  ('card_style', '"info"'),
  ('card_icon_size', '60'),
  ('category_display', '{"root_font_size":16,"root_icon_size":20,"child_font_size":14,"child_icon_size":18,"root_title_color":"","child_title_color":""}'),
  ('card_show_description', 'true'),
  ('card_description_mode', '"always"'),
  ('card_background_color', '"#ffffff"'),
  ('card_background_opacity', '0.42'),
  ('card_icon_show_title', 'true'),
  ('card_text_color', '""'),
  ('search_box_show', 'true'),
  ('search_engine_selector_show', 'true'),
  ('content_layout', '{"max_width":1200,"max_width_unit":"px","margin_x":0,"margin_top":0,"margin_bottom":0}'),
  ('navigation', '{"position":"left","always_expanded":false,"top_layout":"scroll"}'),
  ('footer_html', '""');

-- Versioned bookmark images: installation DDL mirrors worker/lib/db/iconSchema.ts.
INSERT OR IGNORE INTO settings (key, value)
  VALUES ('icon_dataset_epoch', json_quote(lower(hex(randomblob(16)))));

CREATE TRIGGER IF NOT EXISTS bookmark_icon_legacy_body
  AFTER UPDATE OF icon_blob ON bookmarks
  WHEN NEW.icon_blob IS NOT OLD.icon_blob
    AND NEW.icon_revision IS OLD.icon_revision
    AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE bookmarks SET icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1
      WHERE id = NEW.id;
  END;

CREATE TRIGGER IF NOT EXISTS bookmark_icon_legacy_source
  AFTER UPDATE OF icon, icon_source ON bookmarks
  WHEN (NEW.icon IS NOT OLD.icon OR NEW.icon_source IS NOT OLD.icon_source)
    AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE bookmarks SET icon_blob = NULL, icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1
      WHERE id = NEW.id;
  END;

CREATE TRIGGER IF NOT EXISTS bookmark_icon_publish
  AFTER UPDATE OF icon_revision, icon, icon_source ON bookmarks
  WHEN (OLD.icon_revision IS NOT NULL AND NEW.icon_revision IS NOT OLD.icon_revision)
    OR NEW.icon IS NOT OLD.icon OR NEW.icon_source IS NOT OLD.icon_source
  BEGIN
    INSERT OR REPLACE INTO settings (key, value)
      VALUES ('data_version', json_quote(lower(hex(randomblob(16)))));
  END;

CREATE TRIGGER IF NOT EXISTS category_icon_legacy_body
  AFTER UPDATE OF icon_blob ON categories
  WHEN NEW.icon_blob IS NOT OLD.icon_blob AND NEW.icon_revision IS OLD.icon_revision
    AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE categories SET icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1 WHERE id = NEW.id;
  END;

CREATE TRIGGER IF NOT EXISTS category_icon_legacy_source
  AFTER UPDATE OF icon ON categories
  WHEN NEW.icon IS NOT OLD.icon AND NEW.icon_write_epoch = OLD.icon_write_epoch
  BEGIN
    UPDATE categories SET icon_blob = NULL, icon_revision = NULL, icon_write_epoch = OLD.icon_write_epoch + 1 WHERE id = NEW.id;
  END;

CREATE TRIGGER IF NOT EXISTS category_icon_publish
  AFTER UPDATE OF icon_revision, icon ON categories
  WHEN (OLD.icon_revision IS NOT NULL AND NEW.icon_revision IS NOT OLD.icon_revision) OR NEW.icon IS NOT OLD.icon
  BEGIN
    INSERT OR REPLACE INTO settings (key, value) VALUES ('data_version', json_quote(lower(hex(randomblob(16)))));
  END;

-- Global icon epoch (local-first icon cache v2): mirrors ICON_EPOCH_TRIGGERS in worker/lib/db/iconSchema.ts.
INSERT OR IGNORE INTO settings (key, value) VALUES ('icon_epoch', '0');

CREATE TRIGGER IF NOT EXISTS bookmark_icon_epoch_insert AFTER INSERT ON bookmarks
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;

CREATE TRIGGER IF NOT EXISTS bookmark_icon_epoch_delete AFTER DELETE ON bookmarks
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;

CREATE TRIGGER IF NOT EXISTS bookmark_icon_epoch_update
  AFTER UPDATE OF icon, icon_source, icon_blob, icon_revision, is_private, category_id, title, url ON bookmarks
  WHEN NEW.icon IS NOT OLD.icon OR NEW.icon_source IS NOT OLD.icon_source OR NEW.icon_blob IS NOT OLD.icon_blob
    OR NEW.icon_revision IS NOT OLD.icon_revision OR NEW.is_private IS NOT OLD.is_private
    OR NEW.category_id IS NOT OLD.category_id OR NEW.title IS NOT OLD.title OR NEW.url IS NOT OLD.url
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;

CREATE TRIGGER IF NOT EXISTS category_icon_epoch_insert AFTER INSERT ON categories
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;

CREATE TRIGGER IF NOT EXISTS category_icon_epoch_delete AFTER DELETE ON categories
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;

CREATE TRIGGER IF NOT EXISTS category_icon_epoch_update
  AFTER UPDATE OF icon, icon_blob, icon_revision, is_private, parent_id, title ON categories
  WHEN NEW.icon IS NOT OLD.icon OR NEW.icon_blob IS NOT OLD.icon_blob OR NEW.icon_revision IS NOT OLD.icon_revision
    OR NEW.is_private IS NOT OLD.is_private OR NEW.parent_id IS NOT OLD.parent_id OR NEW.title IS NOT OLD.title
  BEGIN UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'icon_epoch'; END;
