# CF-Navs 技术细节

本文档收纳 README 中不适合放在首页的实现细节，方便需要维护或调优项目时查阅。

## 图标处理

CF-Navs 支持多种图标来源：

- Favicon.im
- Google favicon
- Iconify
- 自定义 HTTP(S) 图标 URL
- 自定义文字或表情
- 基于完整书签标题生成的本地 SVG 文字图标，长标题按字符宽度自动换行到最多 4 行

新增或编辑书签时，普通 HTTP(S) 图标会通过刷新接口写入书签图标正文；失败时保留最近一次成功正文。聚合响应不返回二进制 `icon_blob`，只给出轻量 `icon_cached` 与版本描述。首页卡片、经常访问、搜索、Spotlight、分类图标和后台列表统一经 `src/lib/localIconView.ts` 本地优先读取：本机 IndexedDB 有同版本图片即直接显示，否则请求一次普通代理并在成功后落盘（匿名访客同样落盘，规则见 `PERFORMANCE_CONTRACT.md` 的 Local-First Icon Cache）。普通代理 HTTP 响应仍为 `no-store`，Service Worker、聚合快照和 localStorage 不保存图片正文。

相关接口：

- `POST /api/bookmarks/:id/icon-cache/refresh`
- `GET /api/icon/:id`
- `GET /api/category-icon/:id`
- `GET /api/iconify/:set/:name.svg`

- `/api/icon/:id` 与 `/api/category-icon/:id` 主要保留为后台预览、兼容和兜底代理。匿名请求用一次 D1 往返同时读当前可见性 gate 与站点公开模式（同一语句里的标量子查询），然后才尝试读取 Cloudflare Worker Cache API；公开模式关闭时匿名请求与「对象不可见」返回完全相同的无身份兜底，私有站点不泄露图标、标题前缀与 id 存在性。Worker 在受支持的自定义域名/route 入口上将可缓存公开响应写入 `caches.default`，但返回浏览器前统一改成 `Cache-Control: no-store`，避免共享域名的 Zone Browser Cache TTL 覆盖 `max-age=0` 后在客户端保存可撤回图标。`workers.dev` 上这些 Cache API 操作不生效；其他入口也是按数据中心隔离且不保证命中。分类图标与 Iconify 预览同样区分失败类型：永久缺失可短时尝试 edge fallback，超时/网络错误/429/5xx 等瞬时失败返回 `no-store`，避免浏览器、edge 或 Service Worker 把临时文字图标钉住。
- 本地图标库：每个对象一条，版本为去掉 `key` 的代理 URL；无总量上限 / LRU，单图 > 512 KiB 不落盘，配额满退回内存；全局 `icon_epoch` 变化时清理已不存在的对象，登出只删私密条目。

图标相关 worker 逻辑按职责拆分：

- `worker/routes/icon.ts`：Hono 路由和请求编排。
- `worker/lib/iconResponses.ts`：通用图标响应、fallback SVG 和 edge cache 写入。
- `worker/lib/iconifySearch.ts`：Iconify 查询归一化、搜索 API、候选检查、排序和代理缓存预热。
- `worker/lib/svgColor.ts`：SVG 文本提取和颜色识别。

## Iconify 规范化

Iconify 图标会统一保存为：

```text
https://api.iconify.design/{set}/{name}.svg
```

前端展示和预览时会规范化为同源代理：

```text
/api/iconify/{set}/{name}.svg
```

新增、编辑和 Sun-Panel 导入会识别以下形式：

- `mdi:home`
- `simple-icons:github`
- `iconify:...`
- `@iconify-json/*`
- `@iconify-icons/*`
- `https://icon-sets.iconify.design/...`

新增/编辑弹窗、后台预览和首页展示都会使用同源 `/api/iconify/*` 代理。Worker Cache API 仅在受支持的自定义域名/route 入口可能复用正文，按数据中心隔离且不保证命中，`workers.dev` 上不生效；标准 `https://api.iconify.design/*.svg` 仍作为规范化存储值和兼容外部资源路径保留。Service Worker 只对直接请求的、可读且不超过 512KB 的跨域 Iconify 资源按既有策略缓存，不持久化 `opaque` 响应。代理路径里的图标名做百分号解码，解码失败（畸形编码）按无效输入返回 HTTP 400 的纯文本兜底，不再以服务端错误的形式暴露。

## 首页设置预览与访问分析

`SettingsHomePreview.svelte` 接收设置表单归一化后的当前值，使用固定的示例分类和书签复用首页标题、搜索、卡片和背景渲染逻辑。预览支持浅色/深色切换，并将自定义 CSS 与页脚 HTML 放入带严格 CSP 的隔离文档；预览容器使用 `inert`，不读取真实数据、不执行脚本，也不触发保存或公开访问副作用，因此只能作为未保存配置的视觉检查。

首页打开书签时通过 `POST /api/public/bookmarks/:id/click` 累计点击次数。Worker 以 IP 与书签 ID 为粒度在 10 分钟内最多计数 3 次，点击计数不更新 `data_version`，避免让公开首页缓存整体失效。站点公开模式关闭时该接口对任何请求都返回 HTTP 404（与「书签不存在」同一体），私有站点不再暴露点击计数入口。后台切换到“访问分析”标签时由外层强制刷新 `/api/admin/data`，分析面板在客户端计算总点击、已访问书签、Top 20 和零访问书签分页。

## 描述显示策略

全局设置 `card_description_mode` 是描述展示的权威值（`always`、`hover`、`hidden`）；`card_show_description` 仅作为旧客户端兼容字段派生输出。书签的 `description_mode` 为可空覆盖值，`NULL` 表示跟随全局。描述模式解析位于 `src/lib/descriptionMode.ts`。

详情卡片的悬停模式不渲染内联描述，因此标题布局与隐藏模式一致；悬停或键盘聚焦时通过卡片的 `data-tooltip` 和 `::after` 在卡片上方显示提示。详情与极简卡片共用 `src/components/bookmarkCardTooltip.css`，统一定位、层级、动画、触屏隐藏和减少动态效果行为。

## 管理批量操作与字段排序

批量删除接口限制 500 个正整数 ID。书签批量删除直接使用 D1 batch；分类批量删除先统一检查选中分类是否仍有子分类，只要存在一个受保护父级就拒绝整批操作，检查通过后再批量删除分类及直属书签。后台书签字段排序只作用于前端展示：先按完整分类路径过滤，再对完整搜索结果排序，最后分页，不写入书签 `sort` 字段，也不使用浏览器持久化存储。

## 浏览器书签导入

标准 Netscape Bookmark HTML 在浏览器内转换为共享 `ImportReq`。只导入 HTTP(S) 链接，普通第一层文件夹保留为一级分类，第二层映射为二级分类，更深路径用 `›` 压平。replace 模式重建并重映射分类；merge 模式按规范化完整路径复用分类，只追加新分类及书签，不读取旧图标正文，也不重新编号已有记录。轻量合并状态与原始 data_version 同批读取；写入在同一 D1 batch 中核对版本并追加，过期则返回冲突且无部分写入。旧图片、点击数、dataset_epoch 保留，新增图标由既有触发器更新 icon_epoch。

`POST /api/import` 的请求体上限独立于其它 JSON 接口：32 MB（`MAX_IMPORT_BODY_BYTES`），其它接口 4 MB（`MAX_JSON_BODY_BYTES`）。导入的 `settings` 走与 `PUT /api/settings` 同一套类型与长度校验（`findSettingsPayloadError` / `findSettingsLengthError`），非法时返回 `code=1002` 并在 msg 中点名出问题的字段。导入保留书签 `click_count`，但不导入 `icon_revision` / `icon_write_epoch`：内容版本只认证本服务识别过的图片字节，备份方无法凭它伪造一份已认证的正文版本。

## 首页数据读取

公开首页优先请求：

```text
GET /api/public/data
```

该接口返回首页实际需要的轻量 settings、分类和书签字段。未携带 no-cache 指令的匿名访问可以命中 Cloudflare edge cache；公开模式关闭时，匿名响应会携带轻量站点配置，供登录页展示使用。

如果浏览器里已有公开或后台聚合数据快照，启动时会先请求轻量版本接口：

```text
GET /api/data/version
```

版本相同则继续使用本地快照，不再拉完整聚合数据；版本不同或本地没有可用快照时，才请求 `/api/public/data` 或 `/api/admin/data`。这样手动刷新和首次打开都会做一次远端确认，但常见的“数据未变化”路径只消耗一次轻量请求。

后台进入或首页管理操作需要完整数据时，再请求：

```text
GET /api/admin/data
```

后台聚合接口一次返回分类、书签和完整设置。前端会按当前登录态写入浏览器本地快照，刷新页面时可以先用快照恢复界面，但不会因此短路版本确认。普通首页路径可以在有效快照恢复后提前解除启动遮罩；直接访问或刷新 `/admin` 时必须保持启动加载态，直到认证结果、后台数据和后台懒加载组件均已准备完成，禁止先挂载首页再切换后台。当前不做 focus、visibility 或定时轮询；只有启动/手动刷新这类重新初始化路径会做远端确认。

完整数据返回后，前端会按 `id` 对分类和书签做引用级合并：字段未变化的对象继续复用原引用，只替换新增、删除、排序变化或字段变化的项。settings 内容相同也复用原引用，避免完整拉取后造成无意义的页面抖动。

## 设置与数据写入

### settings 数据归一化

`worker/lib/settingsData.ts` 集中维护 settings 默认值、旧数据兼容和 JSON 行解析。`worker/lib/db.ts` 继续作为路由层使用的数据库入口，避免所有 route 直接依赖 settings 内部细节。

该模块负责：

- 补齐缺失 settings 字段，保证 API 返回完整 `Settings`。
- 规范化 `background_preset_id`，非法值回退到 `custom`。
- 兼容旧版单一 `background` 字段，并生成浅色/深色 `backgrounds`。
- 容错处理无法 JSON.parse 的旧 settings 值。

对应测试：`tests/unit/settingsData.test.ts`。

### 站点外观与主题

后台站点设置中的背景使用 `backgrounds.light` / `backgrounds.dark` 保存浅色和深色配置，并用 `background_preset_id` 记录当前背景方案。22 套内置方案（见 `src/lib/themePresets.ts`）分为 13 套 `glass` 毛玻璃渐变和 9 套 `flat` 护眼纯色，均会持久化为预设 ID。保存方案时会同步写入浅色/深色背景、遮罩参数、推荐的卡片背景透明度，并把首页标题色与卡片文字色留空以跟随当前主题；护眼纯色的浅色页底使用比近白色更明确的低饱和综合色相，例如「深海墨蓝」为 `#dbeaff`，卡片使用更浅的同色系 `#edf4ff`，强调色不随页底加深。用户继续手动修改浅色/深色背景后，界面会切换为 `custom`；缺少预设字段的数据只有在背景类型、值、模糊度和遮罩均完整匹配时才会识别为内置方案，显式保存的 `custom` 会保持自定义状态。

公开首页渲染背景时，`App.svelte` 会把当前 `buildHomeBackground` 生成的背景、遮罩透明度和遮罩颜色同步到 `document.documentElement`。`app.css` 的根画布使用这些变量并固定绘制，首页自身继续消费同一组变量。这个根画布是移动端滚动和回弹时的兜底层，避免视口在页面顶部或底部露出未着色的白色画布；修改首页背景层时必须同时保留根节点同步和移动端边界验证。

后台设置面板拆分为「站点信息、外观与卡片、布局与导航、搜索设置、页脚内容、账号安全」六个二级子菜单。左侧子菜单只负责切换当前展示区，表单状态、规范化、脏状态和保存流程仍由 `SettingsPanel` 统一持有；提交 payload 与子菜单顺序无关。「站点信息」集中管理站点标题、首页标题颜色与字号、访问范围和默认主题，并在底部的「外部资源」子区块配置供背景图片、分类图标和书签图标共用的图床服务。「外观与卡片」依次展示配色方案、卡片展示和无外层卡片的高级设置入口，默认只显示配色方案、卡片风格和描述策略；自定义方案会自动展开高级设置中的背景、尺寸和卡片表面参数。背景类型、值、模糊度或遮罩发生变化时，纯表单转换函数会把方案标记为 `custom`，标题字号与卡片尺寸等独立参数不会改写预设 ID。

设置工作区在宽屏中分为参数编辑和首页预览两列，窄屏时预览移动到参数之后。预览只接收规范化后的当前表单，使用固定的示例分类和书签，并复用 `HomeHeroSearch` 与 `BookmarkCard`；导航由无监听、无存储的预览表现层渲染。预览容器使用局部 `data-theme`、`data-background-preset` 和 `buildHomeBackground` 生成的 CSS 变量，浅色/深色切换不会修改文档根节点。预览内容通过 `inert` 禁止操作，不加载真实分类或书签数据，也不执行页脚 HTML、公开访问控制或保存副作用。

毛玻璃方案的书签卡片在背景之上使用 `blur(20px) saturate(160%)` 的半透明表面。亮色模式由用户卡片色按 `0.72 → 0.28` 的对角渐变叠加约 `0.4` 倍基底组成；深色模式不再用白色半透明底，而是以 `rgb(15 23 42)` 深色玻璃为基底（约 `0.55` 倍透明度）、叠加低透明度的用户色高光，让深色背景的彩色光斑透过模糊层可见。护眼纯色方案默认卡片透明度为 `0.9`，浅色模式使用与页底同色相但更浅的卡片色，深色模式由当前预设的 `darkCardBackgroundColor` 提供深色卡片表面；书签卡片、搜索框和分类导航都直接消费用户保存的 `card_background_opacity`。每套护眼预设分别定义亮暗标题与备注颜色，并用单元测试保证标题至少达到 `7:1`、备注至少达到 `4.5:1`；自定义 `card_text_color` 仍优先覆盖这些默认值。旧版护眼配置保存的白色卡片会在运行时映射到当前预设的新卡片色，用户手动设置的非白卡片色保持不变。

首页内容统计条、分类下的站点数量徽标、排序提示和空分类占位卡片使用首页级 CSS 变量继承当前主题与 `card_text_color`，避免固定灰色在渐变背景或深色模式下对比度不足。

前台分类导航支持 `navigation.position = left | top`，分类关系由 `shared/categoryHierarchy.ts` 的纯树派生统一提供。首页同时渲染一级分类分组，页面状态统一持有每个一级分组当前选中的分类；默认只挂载直属书签，一级标题后用括号显示总站点数，二级书签由紧随其后的横向标签按需挂载，主内容不再重复渲染选中分类标题。管理员的新增书签和排序操作复用 `CategorySection` 的状态与副作用，但在无标题模式下定位到同一一级标题行；移动端仅隐藏操作文字，不改变可访问名称。左侧和移动导航、后台分类列表及分类树选择器默认折叠子级，当前选中或搜索命中的路径按需展开。顶部模式由父级旁的独立按钮打开锚定子菜单，并支持键盘焦点、Escape、外部点击和导航后关闭。左侧模式在桌面保留悬停展开，可通过 `navigation.always_expanded` 开启固定占位；用户手动收缩偏好由浏览器版本化 `localStorage` 键持有。顶部模式固定悬浮，最大宽度复用 `content_layout.max_width`，桌面溢出时提供箭头和鼠标拖动，移动端使用原生触摸横向滑动。一级标题、二级标签、搜索分组和导航统一使用 `CategoryIcon` 的图片/文字/表情回退规则，各模式复用书签卡片的玻璃背景变量。

分类表使用可空 `parent_id` 表达最多两层结构，`sort` 只在同一父级作用域内有意义。迁移先读取 `PRAGMA table_info(categories)`，缺列时才执行 `ALTER TABLE`，并维护 `(parent_id, sort, id)` 索引。数据访问层负责父级合法性、完整兄弟排序和删除保护；共享纯逻辑层负责建树、路径、搜索祖先保留和根级分页。旧浏览器聚合快照在读取边界把缺失的 `parent_id` 规范化为 `null`。

顶部拖动有两个必须保留的实现约束：DOM 的 `scrollLeft` 和拖动期样式通过局部元素引用修改，避免 Svelte 将绑定节点误判为引用变化并重新触发激活项自动滚动；`setPointerCapture` 只在超过拖动阈值后执行，普通分类点击不得提前捕获指针。顶部溢出状态由 `ResizeObserver` 在下一动画帧合并更新，组件销毁时同时释放 observer、animation frame、resize 定时器和点击抑制定时器。

设置保存、导入恢复和排序接口尽量减少 D1 statement 数：

- 后台完整 settings 保存使用批量 upsert。
- 导入恢复复用本次导入时已经规范化的分类和书签结果。
- 分类和书签排序使用分块 `UPDATE ... CASE id ... WHERE id IN (...)`。
- 新增和更新接口尽量用 `RETURNING` 返回写入后的行，减少写后再读。

写入成功后，前端优先使用接口返回值增量更新本地 store，而不是立即重新拉取全量公开数据。

## 缓存策略

Worker 和前端共同承担缓存：

- `/api/config` 和 `/api/public/data` 使用短 TTL Worker Cache API 条目；显式 Cache API 是数据中心本地，`workers.dev` 不生效，且不能保证跨中心或每次命中。
- `/api/data/version` 始终 `no-store`，只读取轻量版本号和公开模式信息。
- 前端已有本地快照时优先请求 `/api/data/version`；版本不同才发送完整聚合请求。匿名公开聚合请求带上刚确认的版本（`/api/public/data?v=<version>`），服务端按版本键尝试命中 Worker Cache API、忽略匿名请求的 no-cache 指令，跨设备可见性由版本换键保证；缓存仅为数据中心本地优化；后台聚合 `/api/admin/data` 每次直读 D1。
- 设置保存、数据导入和管理端写入会主动失效相关缓存。
- `/assets/*` 构建产物设置一年 immutable 缓存。
- HTML 和 `sw.js` 使用 no-cache 重验证。
- Service Worker 预缓存 `/index.html` 作为离线导航回退。
- Service Worker 只对构建资源采用 cache-first；`/api/category-icon/*` network-only，由 Worker 的可见性闸门与 Worker Cache API 处理（受支持入口上按数据中心局部尝试）；跨域 Iconify SVG 可按现有策略缓存；同源 `/api/icon/*` 与 `/api/iconify/*` 不写入 Cache Storage，跨域 `opaque` 响应也不缓存。

- 对象图标响应现在统一 `no-store`，因此首页 `fetchAndCacheBookmarkIconUrl()` 不会把 `/api/icon/*` 真实正文持久化到浏览器对象图标缓存；Worker Cache API 仅在受支持的自定义域名/route 入口尝试复用，`workers.dev` 不生效且缓存按数据中心隔离。当前本地优化缓存名为 `cf-navs-bookmark-icons-v2`，旧 `v1` 只在迁移时清理。Iconify 直连资源和原始外站图标仍可按各自策略使用浏览器/Service Worker 或本地优化缓存。

- 部署新版后，如果浏览器仍使用旧逻辑，可以强制刷新一次页面，让新版 Service Worker 接管。


## 安装与部署边界

- `wrangler.toml` 保留不带真实 ID 的 `DB` D1 和 `SESSION` KV 声明，供 Cloudflare Git 引导流程自动创建并绑定资源；本地 CLI 的真实 ID 写入 Git 忽略的 `wrangler.local.toml`。
- `schema.sql` 通过 Wrangler `Text` 模块规则打包，供 `/install` 首次安装时执行。
- Cloudflare Git 和 Wrangler CLI 全新安装都只要求一个加密 `SETUP_TOKEN`。用户部署后访问 `/install`，`POST /api/install` 校验令牌后由安装器初始化 schema 并创建管理员；公开的 `GET /api/install/status` 不要求令牌。
- 确认安装成功后建议删除或轮换 `SETUP_TOKEN`。已安装判定来自 D1 中的管理员凭据和完成标记，删除 Secret 不影响运行；即使保留，后续安装请求也会被永久拒绝。
- `INIT_ADMIN_USER`、`INIT_ADMIN_PASSWORD` 与 `RESET_ADMIN_CREDENTIALS` 仅保留给旧数据库升级和凭据恢复，不是任何全新部署的正常入口。
- 默认部署流程不要求 Cloudflare API Token、GitHub Actions 或手动 SQL；D1 SQL Console 执行 `schema.sql` 只用于安装器失败后的恢复。GitHub Actions 是需显式启用的备选方式：仓库变量 `CF_NAVS_DEPLOY_PROVIDER=github-actions` 时，`deploy.yml` 使用 API Token 在推送后运行 `wrangler deploy`。

## 登录与会话

- 管理员密码使用 WebCrypto PBKDF2 哈希存储。
- Session token 以 HS256 无状态 JWT 形式签发，包含过期时间和唯一 `jti`；D1 保存登录/点击/错误上报限流状态与撤销摘要；KV 只读取升级前的撤销墓碑。
- 登录限流与安装、恢复失败计数共用 D1 `install_rate_limits` 表。
- Worker 认证中间件在单个 isolate 内最多 15 秒复用已验证 session，减少连续操作时的 D1 撤销查询及旧 KV 墓碑兼容读取。
- 前端 API 客户端会在内存中复用已解析的有效登录态，并监听跨标签页 storage 变更。

## 安全响应头与自定义 HTML

Worker 对 HTML 响应设置基础安全头：

- `Content-Security-Policy`：脚本仅允许同源构建产物，禁止内联脚本、事件处理器、插件对象和被第三方页面嵌入。
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` 关闭摄像头、麦克风和地理位置权限。

后台的自定义页脚通过 `footer_html` 渲染到首页底部。该字段用于可信管理员自定义少量展示 HTML；CSP 会保留必要的内联样式能力（`style-src` 含 `'unsafe-inline'`），但**不允许** `<script>` 或 `onerror` / `onclick` 等内联事件处理器执行——`script-src` 是 `'self' blob:`，没有 `'unsafe-inline'`。不要把不可信用户提交的内容写入 `footer_html`。

后台的「自定义 JS」（`custom_js`）通过 **blob URL** 注入，而不是内联 `<script>`：`URL.createObjectURL(new Blob([js]))` 之后赋给 `script.src`，因此 `script-src 'self' blob:` 就够用，不需要 `'unsafe-inline'`。这样做的意义是 `footer_html` 里的内联事件处理器和 `javascript:` 链接仍然被 CSP 拦住——要拿到 blob URL 必须先能执行脚本，只能注入 HTML 的攻击者用不上它。实现见 `src/lib/customScript.ts`，其中还用 `lastSource` 做幂等，避免切换主题时把用户脚本重复执行。

`custom_js` 和 `footer_html` 都在 `SETTINGS_KEYS` 里，所以 `POST /api/import` 的覆盖模式可以写入它们。前端在覆盖导入的确认弹窗中会检测并明示备份携带的这两项内容及其大小，由管理员决定是否继续；服务端不拦截，因为管理员给自己的站点加脚本是合法需求。

## 前端性能策略

- 首页主包、登录弹窗、后台管理和书签编辑弹窗按需分包。
- 首页展示层进一步拆为 `HomeFloatingActions.svelte` 与 `HomeHeroSearch.svelte`，Home 视图只保留搜索过滤、滚动高亮和分类渲染编排。
- 后台分类/书签列表拆为独立面板组件，Admin 视图只保留 tab、弹窗和设置/备份编排。
- 书签卡片的图标、右键菜单和当前页弹层拆为独立组件，父组件集中维护图标状态和打开方式。
- 书签编辑弹窗的图标候选区、自定义图标输入和预览拆为独立组件，父组件集中维护表单和 Iconify 搜索状态。
- 未登录用户点击管理入口时只加载轻量登录弹窗。
- 首页搜索会预计算书签索引，数据变化时才重建。
- 滚动高亮使用缓存的一级分组 DOM，并在 `requestAnimationFrame` 中合并布局读取；切换二级标签只更新对应分组的活动内容。
- 全站搜索结果分区使用 `content-visibility: auto` 降低离屏渲染成本；普通首页一级分组保持正常绘制和命中测试，性能通过只挂载直属书签及当前选中二级书签控制。
- 首页图标使用共享 `IntersectionObserver` 接近视口后才设置图片 `src`，并继续启用浏览器原生懒加载和异步解码。
- 前台主题快速切换只写浏览器本地偏好，不触发 Worker 请求。

## Sun-Panel 导入相关

Sun-Panel 导入会转换分类、书签、打开方式和图标字段。Iconify 图标会尽量规范化为 CF-Navs 的标准保存格式；后台预览使用 `/api/iconify/*` 代理，首页展示优先复用浏览器本地缓存的 Iconify SVG。

更完整的迁移步骤见 [SUNPANEL_IMPORT.md](../guides/SUNPANEL_IMPORT.md)。

## 图标服务端版本边界

- `worker/lib/db/iconSchema.ts` 与 `schema.sql` 的安装 DDL 对齐；新增 icon_revision、icon_write_epoch 和内部数据集代次，迁移不读取/散列全库图片。首次按需取得成功图片时补版本。
- `worker/lib/iconRevision.ts` 只认证识别的图片字节，浏览器持久化前还必须实际解码。`boundedBody.ts` 限制请求/外源响应的累积缓冲，失败与 fallback 不成为成功副本。
- `worker/lib/bookmarkIconDescriptor.ts` 生成刷新接口回传的图标描述；`worker/lib/iconMetadata.ts` 解析 `dataset_epoch` / `icon_epoch`。全局 `icon_epoch` 触发器见 `ICON_EPOCH_TRIGGERS`。普通 `/api/icon/*` 权限及 no-store 保持原样。
- 显式刷新先取得写入代次；后台抓取、惰性补全和旧源响应通过条件 SQL 提交。旧 SQL 写入由触发器作废摘要/旧源正文，已发布图片的版本变化同步发布 data_version。聚合本身返回同批版本，不再另查一个较新的版本拼到旧数据上。
- 原生 SQLite 测试验证实际事务/触发器与竞态；L1 仍用隔离 Wrangler/D1 验证平台契约，不能只用 SQLite 通过推断 Cloudflare 行为。

## 本地图标与会话

本地图标库不保存认证状态，也不依赖会话回执。`authStore` 登出开始时（`appServices` 接线）与会话消失时（`dataService` 会话订阅）删除私密条目（以 `key=` 取得的图标）；公开条目保留，匿名访客继续复用。启动时一次性删除旧版可信设备库 `cf-navs-object-icons-v1` 与 `cf-navs.icon-device-v1` 记录。
