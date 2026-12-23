# CF-Navs 项目概览

## 📊 项目定位

- **项目类型**：个人导航面板
- **技术栈**：Cloudflare Workers + Svelte + D1 + KV
- **运行边界**：单 Worker 承载 API 与静态资源，D1 保存业务数据，KV 保存限流状态和会话撤销名单；登录会话本身是无状态 JWT
- **管理模型**：单管理员、可选公开首页、前后台共享设置与书签数据

代码量、组件数、接口数和测试数会随版本持续变化，不在本说明中维护容易失效的静态统计；以当前源码、`package.json` 脚本和测试输出为准。

## 🎯 核心功能

### 用户功能
- ✅ 响应式导航界面：后台可选择左侧或顶部布局
- ✅ 两层分类和书签浏览；首页一级标题后用括号显示总站点数，二级分类标签紧随其后横向切换；登录管理员可从首页新建子分类或新增主分类
- ✅ 分类自定义图片、data URI、文字和表情图标统一显示在一级标题、二级标签、搜索分组和分类导航中；一级/二级字号与图标尺寸可按层级全局设置，移动端自动 0.88 派生
- ✅ 左侧导航支持桌面悬停展开或常显、手动收缩偏好记忆；移动端始终使用按钮和抽屉
- ✅ 顶部导航固定悬浮，受内容区域最大宽度约束；桌面支持箭头和鼠标拖动，移动端支持触摸横向滑动
- ✅ 首页标题独立展示，支持显示开关、颜色和文字大小配置
- ✅ 首页设置实时预览：未保存的主题、布局、卡片、经常访问区域、页脚 HTML 与自定义 CSS 可在隔离预览中检查
- ✅ 多搜索引擎快速切换
- ✅ 首页搜索框按完整分类路径筛选，搜索父级名称可命中后代并保留祖先结构
- ✅ 首页经常访问区域按点击次数排序，可配置展示数量或关闭
- ✅ 两种卡片风格（详情/极简）
- ✅ 详情卡片描述支持始终显示、悬停提示和隐藏，单个书签可覆盖全局策略
- ✅ 自定义背景（浅色/深色主题分别配置纯色/渐变/图片），并内置 13 组毛玻璃渐变与 9 组护眼纯色方案；护眼方案使用综合色相更明确的浅色前台背景、同色系卡片和可调透明度
- ✅ 遮罩颜色与透明度后台可调
- ✅ 卡片背景颜色与透明度后台可调
- ✅ 主题切换（亮色/暗色/自动 + 前台本地快速切换）
- ✅ 公开模式（可选）
- ✅ PWA app shell（生产环境 Service Worker）
- ✅ 刷新时优先恢复本地聚合快照，后台校验数据版本；弱网时保留已有内容。直接刷新 `/admin` 时保持启动加载态，认证和后台分包就绪后直接进入后台，不先渲染首页

### 管理功能
- ✅ 单管理员登录系统
- ✅ 两层分类 CRUD、编辑移动、含子分类删除保护
- ✅ 书签 CRUD 操作
- ✅ 新增书签时网址失焦自动解析站点名称填入标题：根地址取 `og:site_name`，深层链接取 `og:title`/`<title>`，兼容 GBK 等非 UTF-8 页面；仅在标题为空时写入，占位和反爬标题会跳过并回退域名
- ✅ 前台右键编辑书签，编辑入口以卡片浮层显示
- ✅ 新增/编辑书签弹窗内部滚动，保存按钮保持可见
- ✅ 同级拖拽排序；分类排序请求必须提交指定父级下的完整兄弟集合
- ✅ 首页跨分类书签拖拽排序，支持一级→二级和空分类目标；移动端通过“移动到分类”菜单完成，统一保存分类归属和全局顺序，过期状态返回冲突并恢复服务端数据
- ✅ 多种方式获取图标（Favicon.im / 完整标题文字图标 / Google / Iconify / 自定义 URL、文字或表情）
- ✅ 浏览器书签单向同步扩展；同步书签默认保存 favicon.im 图标候选，不执行同步时外部页面抓取
- ✅ 文字图标读取完整标题，长标题最多自动换行 4 行，并支持新增/编辑书签时选择 logo.surf 风格配色
- ✅ 图标代理缓存与本地缓存优先读取（Worker + D1 + Cloudflare edge cache + 浏览器本地缓存）
- ✅ 书签列表搜索筛选
- ✅ 分类和书签跨分页批量选择、批量删除；书签支持批量移动到分类，可追加到末尾或插入顶部，冲突时整体失败
- ✅ 后台书签列表按标题、分类、链接域名和打开方式进行不落盘排序
- ✅ 访问分析：记录书签点击次数，提供已访问/零访问统计、Top 20 排行和零访问书签分页
- ✅ 站点设置管理（站点信息、外观与卡片、布局与导航、搜索设置、页脚内容、账号安全六个二级子菜单）；分类层级视觉设置位于外观与卡片，卡片详情宽度支持 44–400 px，极简风格宽度控件随图标尺寸联动置灰
- ✅ 数据导入导出，支持 CF-Navs、SunPanel JSON 和浏览器书签 HTML 的合并或覆盖
- ✅ 备份恢复功能

## 🏗️ 技术架构

### 前端
```
src/
├── views/              # 页面视图
│   ├── Home.svelte     # 首页搜索、多分组选择、滚动导航和内容渲染编排
│   └── Admin.svelte    # 管理界面 tab、弹窗和设置/备份编排
├── components/         # 可复用组件
│   ├── Sidebar.svelte  # 左侧/顶部分类导航及临时交互状态
│   ├── BookmarkCard.svelte  # 书签卡片状态编排
│   ├── BookmarkIcon.svelte  # 书签图标展示
│   ├── BookmarkContextMenu.svelte # 前台右键编辑菜单
│   ├── BookmarkLinkModal.svelte # 当前页弹层打开链接
│   ├── BookmarkEditModal.svelte # 书签编辑弹窗
│   ├── BookmarkIconCandidatePicker.svelte # 书签图标候选列表
│   ├── BookmarkCustomIconField.svelte # 自定义图标输入和预览
│   ├── CategorySection.svelte   # 分类区块
│   ├── CategoryIcon.svelte      # 分类图片、文字和表情图标展示
│   ├── HomeFloatingActions.svelte # 首页右上角浮动操作
│   ├── HomeCategoryScope.svelte # 一级分类标题和分组内二级分类筛选
│   ├── HomeHeroSearch.svelte # 首页标题和搜索框
│   ├── SettingsPanel.svelte # 设置面板
│   ├── settings/            # 设置区块与首页预览
│   │   └── SettingsHomePreview.svelte # 站点设置的隔离首页预览
│   ├── admin/          # 后台列表面板与样式
│   ├── ...
├── lib/
│   ├── api.ts          # API 客户端（按模块提供前台、后台与图标接口）
│   ├── stores.ts       # Svelte stores（纯状态容器；取数在 dataService.ts）
│   ├── dataService.ts  # 公开/后台聚合数据获取、版本确认与本地快照编排
│   ├── customScript.ts # 自定义 JS 的 blob 注入与生命周期
│   ├── serviceWorkerClient.ts # SW 注册、构建产物预热清单、新版本提示
│   ├── guards.ts       # 跨模块共用的类型守卫
│   ├── icons.ts        # 图标候选辅助（多源候选 + 文字图标配色）
│   ├── adminDataCache.ts # 登录态后台聚合数据浏览器本地快照
│   ├── localBookmarkIconCache.ts # 书签图标浏览器本地缓存
│   ├── categoryIconDisplay.ts # 分类图片、文字与失败回退解析
│   ├── homeData.ts     # 首页分类分组、选择、搜索与滚动纯逻辑
│   ├── appNavigation.ts # 首页访问/启动落点判定
│   ├── appImportExport.ts # 备份导出/导入 controller
│   ├── appSortQueue.ts # 排序保存队列 + 乐观排序编排
│   ├── errorMonitor.ts # 生产错误分类、全局捕获和批量上报
│   ├── sortableList.ts  # 通用拖拽排序 action
│   ├── navigationLayout.ts # 导航收缩偏好与顶部溢出计算
│   ├── themePresets.ts  # 站点背景渐变与外观预设
│   └── importData.ts   # CF-Navs / SunPanel 导入转换
└── App.svelte          # 主应用
```

### 后端
```
worker/
├── routes/             # API 路由
│   ├── auth.ts         # 认证相关
│   ├── admin.ts        # 后台初始化聚合数据
│   ├── categories.ts   # 分类管理
│   ├── bookmarks.ts    # 书签管理
│   ├── icon.ts         # 缓存图标服务（公开）
│   ├── settings.ts     # 设置管理
│   ├── errorReport.ts  # 前端运行时错误上报
│   └── favicon.ts      # 图标自动获取（服务端解析）
├── middleware/
│   └── auth.ts         # 认证中间件
├── lib/
│   ├── db.ts           # 数据库操作（版本化幂等迁移见 db/schema.ts）
│   ├── routeHelpers.ts # 路由层共用校验与响应 helper（含批量/排序上限）
│   ├── bookmarkPayload.ts # 书签写入 payload 的统一校验与归一化
│   ├── sessionRevocation.ts # 退出登录的会话撤销名单
│   ├── settingsLimits.ts # 设置项长度上限
│   ├── settingsData.ts # settings 默认值、旧数据兼容和归一化
│   ├── iconResponses.ts # 图标响应、fallback 与 edge cache 写入
│   ├── iconifySearch.ts # Iconify 搜索、候选排序和代理缓存预热
│   ├── svgColor.ts     # SVG 色彩识别
│   ├── bookmarkIconCache.ts # 书签图标 blob 缓存刷新
│   └── ...
└── index.ts            # Worker 入口
```

`shared/` 中除类型与设置定义外，还有 `categoryHierarchy.ts`（分类层级校验）和 `urlPolicy.ts`（书签地址协议白名单，前后端共用）。

### 数据模型
```sql
-- 设置表
settings (key TEXT PRIMARY KEY, value TEXT)

-- 分类表
categories (id, parent_id, title, icon, sort, created_at)

-- 书签表
bookmarks (id, category_id, title, url, icon, icon_source, icon_blob,
           description, description_mode, open_method, sort, click_count, created_at)
```

## 📦 主要依赖

### 前端
- `svelte`: ^4.2.19
- `vite`: ^5.4.6
- `typescript`: ^5.5.4
- `sortablejs`: ^1.15.3

### 后端
- `hono`: ^4.13.0
- `@cloudflare/workers-types`: ^5.20260804.1
- `vitest`: ^3.2.6
- `wrangler`: ^4.119.0

## 🔧 配置说明

### wrangler.toml
```toml
name = "cf-navs"                    # Worker 名称
main = "worker/index.ts"            # Worker 入口
compatibility_date = "2025-06-01"   # 兼容性日期
compatibility_flags = ["nodejs_compat"]
keep_vars = true

[[rules]]                           # 将安装 schema 作为文本模块打包
type = "Text"
globs = ["**/schema.sql"]
fallthrough = true

[assets]                            # 静态资源配置；文档导航由 Worker 回退到应用壳
directory = "./dist"
binding = "ASSETS"
not_found_handling = "none"          # 缺失构建分包保持 404，避免返回 index.html

[[d1_databases]]                    # D1 数据库
binding = "DB"
database_name = "cf-navs-db"
# database_id omitted for Cloudflare Git automatic provisioning

[[kv_namespaces]]                   # KV 命名空间
binding = "SESSION"
# id omitted for Cloudflare Git automatic provisioning

[vars]
INIT_ADMIN_USER = "admin"          # 仅用于旧数据库升级/凭据恢复
SESSION_TTL = "2592000"             # wrangler.toml 默认会话有效期（30天）
```

### package.json 脚本
```json
{
  "dev:web": "vite",
  "build": "vite build",
  "type-check": "tsc --noEmit && svelte-check",
  "test": "vitest run",
  "perf:audit": "node scripts/perf-audit.mjs",
  "regression:chrome": "node scripts/chrome-regression.mjs",
  "setup:wrangler": "node scripts/create-wrangler-local.mjs",
  "wrangler": "node scripts/wrangler-config.mjs",
  "dev": "node scripts/wrangler-config.mjs dev",
  "deploy": "npm run build && node scripts/wrangler-config.mjs deploy",
  "db:init": "node scripts/wrangler-config.mjs d1 execute DB --local --file=./schema.sql",
  "db:init:remote": "node scripts/wrangler-config.mjs d1 execute DB --remote --file=./schema.sql"
}
```

## 🎨 设计特点

### UI 设计
- 现代化圆角设计
- 首页标题置于搜索框上方，管理操作以右上角悬浮图标呈现
- 首页内容统计与分类站点统计跟随当前主题和自定义文字色自动适配
- 首页同时展示所有一级分类分组，每组默认只呈现直属书签；一级标题、括号总站点数、二级分类标签和管理员操作保持在同一标题行，标签只替换当前分组内容；主内容不使用折叠和重复分类标题
- 前台分类快速选择栏复用书签卡片的 `--card-bg-rgb` / `--card-bg-opacity` 玻璃背景变量，PC 折叠栏、展开栏和移动端触发按钮/抽屉保持同一视觉层级
- 后台管理侧边栏使用独立的 admin surface 变量，随 `data-theme` 切换浅色/深色表面、边框、阴影和 active 状态
- 毛玻璃方案的书签卡片使用 `backdrop-filter` 透出渐变背景；护眼纯色方案使用同色系浅卡片、主题化阴影和直接受 `card_background_opacity` 控制的透明度，亮暗模式分别提供高对比标题与备注颜色
- 柔和的阴影和过渡动画
- 响应式网格布局
- 移动端优化

### 交互设计
- 拖拽排序
- 后台分类列表按每页 10 个一级分类分页并默认折叠子分类，书签列表按每页 10 条分页；普通模式下面板高度跟随当前页内容收紧，排序模式显示对应作用域的全量列表并保留面板内滚动，避免跨页排序错乱
- 平滑过渡动画
- 加载状态反馈
- 错误提示
- 确认对话框
- 前台书签右键菜单复用后台编辑弹窗和 API 流程，菜单浮在当前卡片内，不参与书签网格排版；同一时间只保留一个右键菜单，右键另一张卡片时会关闭前一个菜单
- 新增/编辑书签弹窗锁定主页面滚动，长表单在弹窗表单区内部滚动，底部操作栏粘住可点

### 可访问性
- 语义化 HTML
- 键盘导航支持
- ARIA 标签
- 响应式字体大小

## 📈 性能优化

### 前端
- Vite 快速构建
- 首页主包、后台管理和书签编辑弹窗代码分割，后台功能按需加载
- 浏览器本地存在「已安装」标记时，启动不再探测 `/api/install/status`。该探测过去无条件串行阻塞在所有数据加载之前，每次打开页面都多一个完整网络往返和两次 D1 查询。访问 `/install` 或没有本地标记时仍然探测；数据加载因服务端错误失败时会回头复核一次，覆盖数据库被重置导致本地标记过期的情况
- 匿名首页启动优先使用本地公开快照加 `/api/data/version` 做远端确认；本地无快照或版本变化时才请求 `/api/public/data` 派生站点配置。公开关闭时复用 1005 响应中的轻量配置进入登录页，匿名 1005 会短时走 edge cache
- 登录弹窗、后台管理和书签编辑弹窗独立分包；未登录访问管理入口或私有站点登录页时只下载轻量登录弹窗，登录成功后回到前台首页，进入后台时才下载后台管理分包
- 加载提示使用轻量 CSS 动画和进度条，不依赖重型脚本或图片资源
- Worker 为非 HTML 的 `/assets/*` hash 构建产物设置一年 immutable 缓存，为 HTML 和 `sw.js` 设置 no-cache 重验证；Service Worker 预缓存 `/index.html` 做离线回退，避免安装阶段重复预缓存根路径，并且运行时只缓存成功静态资源和成功 HTML 导航响应，避免失败响应污染本地缓存
- Service Worker 导航请求使用 stale-while-revalidate：先返回缓存的 `/index.html` 再后台更新，二访首屏不等网络；检测到 HTML 内容变化时通知页面弹出「已检测到新版本」提示，把版本滞后窗口从「下次打开」缩短到「现在刷新」
- 页面在 `load` 后把本次实际加载的 `/assets/*` 清单 `postMessage` 给 Service Worker 预热。`/assets/*` 文件名带 hash 无法写进静态 `APP_SHELL`，而首次访问时 SW 尚未接管、拦不到当次的 JS/CSS 请求，不主动送清单的话第一次访问结束时 Cache Storage 里一个构建产物都没有
- CSS 压缩
- 首页普通书签图标通过聚合数据的 `icon_cached` 轻量标志判断是否存在持久化缓存；聚合响应不携带 `icon_blob` 二进制。前端再按本地缓存、兼容代理或已保存的普通 HTTP(S) 图标 URL 取图；编辑弹窗先打开，再后台调用短超时刷新接口更新完整实体缓存，保存书签后也会显式刷新。首页图标接近视口后才设置 `src`，并继续使用原生懒加载与异步解码，降低首屏图标解码和请求压力。
- 前台右上角主题按钮使用浏览器本地偏好快速切换亮暗模式，不触发 Worker 请求；新增/编辑书签弹窗默认收起文字图标配色和 Iconify 输入区，选中对应图标类型后才展开
- SunPanel 导入会识别 Iconify 图标名和 icon-sets 页面链接，导入后保存为标准 Iconify URL 并标记 `icon_source: iconify`；当前首页、后台预览和编辑候选走同源 `/api/iconify/*` 代理，Worker Cache API 仅在受支持的自定义域名/route 入口可能复用公开正文，按数据中心隔离且不保证命中，`workers.dev` 上不生效。标准 `https://api.iconify.design/*.svg` 仍作为规范化存储值和兼容外部资源路径保留，Service Worker 对直接请求的可读跨域 Iconify 资源继续执行既有大小限制缓存。
- 首页搜索预计算书签索引；普通浏览只挂载各一级分组的直属书签，二级内容按标签切换挂载；搜索结果分组使用 `content-visibility: auto` 降低离屏渲染成本
- 顶部导航使用 `ResizeObserver` 合并更新溢出状态，箭头按约 70% 可视宽度滚动；左侧常显的手动收缩偏好仅保存在浏览器版本化 `localStorage` 键中
- 登录态启动会先读取后台聚合本地快照，再用 `/api/data/version` 做远端确认；版本相同时不拉完整数据，版本变化、无快照、后台入口需要完整数据或首页管理操作需要回滚时，才使用 `/api/admin/data` 一次拉取分类、书签和完整设置，并从完整设置派生站点配置。后台直达路径恢复快照时不会提前解除启动遮罩
- 登录响应携带用户名；登录成功和已有登录态启动都无需先请求 `/api/me`
- Worker 认证中间件在单个 isolate 内短时（15 秒）复用已验证的 JWT 校验结果，后台连续操作不必每个请求都重复验签和读取 KV 撤销名单；登录成功和退出登录会同步更新该内存缓存
- 前端 API 客户端在内存中复用已解析的有效登录态，认证请求不再反复读取和解析 localStorage，并监听跨标签页 storage 变更
- 登录 bootstrap 与密码校验使用一次 settings 查询同时读取管理员账号和密码
- 登录失败记录复用限流中间件已读取的 KV 状态，避免失败路径重复读取同一个限流 key
- 登录成功时只有当前 IP 确实存在失败状态才删除限流 key，正常首次登录不再产生多余 KV delete
- 导入恢复接口直接返回导入后的后台聚合数据，前端无需导入后再请求 `/api/admin/data`；Worker 复用本次导入时已经规范化的分类和书签结果，只额外读取完整 settings，避免写入后再从 D1 重读刚导入的两张表
- 后台 CRUD、排序和设置保存后使用接口返回值增量更新本地 store，避免额外拉取全量 `/api/public/data`
- 完整聚合数据拉回后，前端按 `id` 合并分类和书签，未变化对象复用原引用，只动态替换变化项，降低手动刷新后的 UI 抖动
- 书签新增、编辑弹窗打开后和保存后通过显式刷新接口更新普通外站图标 blob；编辑打开时刷新在后台执行，不阻塞弹窗显示；刷新接口使用短超时，失败时保留已有 blob，首页可用保存的 HTTP(S) 图标 URL 兜底；普通渲染、搜索筛选和前后台切换不再重复请求外站图标并写 D1
- 后台保存设置和导入恢复的 settings 写入合并为单条多 VALUES upsert，减少完整配置保存时的 D1 statement 数
- 分类和书签排序使用分块 `UPDATE ... CASE id ... WHERE id IN (...)`，大列表拖拽排序时不再为每个 id 生成一条 D1 statement

### 后端
- D1 索引优化
- KV 限流与会话撤销状态
- Worker 边缘计算
- `/api/config` 使用短 TTL Cloudflare edge cache，设置保存和导入后主动失效
- `/api/data/version` 使用一次 `settings` 查询同时读取 `site_title`、`public_mode` 和内部 `data_version` 做轻量变更确认；分类、书签、排序、设置、导入和实际变化的显式图标缓存刷新都会更新版本
- 匿名 `/api/public/data` 忽略客户端 no-cache 指令、按 `?v=<data_version>` 版本键使用 Cloudflare edge cache，命中时不读取 D1；cache miss 时优先复用 `/api/config` edge cache，没有命中才轻量读取 `site_title/public_mode` 并预热配置缓存，私有模式下的匿名 1005 响应也短时缓存到 edge，写入接口负责失效缓存
- `/api/admin/data` 合并后台进入时的数据读取，分类、书签和 settings 使用 D1 batch 读取，并随响应携带当前数据版本；每次直读 D1，不再有 Worker isolate 内的运行时聚合缓存
- `/api/public/data` 确认公开后用一次 D1 batch 合并公开 settings、分类和书签读取，并只读取首页公开字段；书签公开字段保留 `icon_cached` 轻量标志，不返回 `icon_blob` 二进制或 `created_at` 等管理字段；同请求内刚从 D1 读取过的 `site_title/public_mode` 会合并进公开 settings，避免第二次 settings 查询重复读取这两行。
- 后台设置面板提交完整 `Settings` 字段时，`PUT /api/settings` 写入 D1 后直接由提交 payload 合成响应；只有兼容性部分更新请求才写后回读完整 settings
- 分类新增用 `INSERT ... SELECT ... RETURNING` 在目标父级作用域计算末尾排序；分类更新先读取当前父级和子分类状态，再用 `UPDATE ... RETURNING` 完成合法移动。书签新增仍在单条语句中判断分类是否存在；书签更新在 SQL 内只于图标变化时清空 `icon_blob`
- 分类删除先查询子分类数量执行保护，无子分类时再按删除语句 `changes` 判断目标是否存在，并显式删除直属书签
- schema 迁移版本化（`settings.schema_version` + 有序幂等步骤，每 isolate 一次、版本最新时只读一行不跑 DDL）；公开聚合、后台聚合、书签列表和图标详情等读取路径不做预检，仅在旧库缺列错误时修复式迁移并重试一次
- `/api/icon/:id`、`/api/category-icon/:id` 与 `/api/iconify/:set/:name.svg` 统一提供图标代理能力，普通书签图标 cache miss 时一次 D1 查询同时读取地址和 `icon_blob`；外站抓取成功后直接返回图片字节。首页普通书签卡片不从聚合响应读取 `icon_blob`，而根据 `icon_cached` 选择本地缓存、已保存的 HTTP(S) 图标 URL 或兼容路径；Iconify 图标和 icon-sets 页面链接不写 `icon_blob`，后台预览通过稳定 `/api/iconify/*` Worker Cache API 路径尝试复用正文；该 Worker Cache API 仅在受支持的自定义域名/route 入口生效且按数据中心隔离，不适用于 `workers.dev`，不保证命中。首页展示复用浏览器 HTTP 缓存的 Iconify SVG；Service Worker 不缓存跨域 `opaque` 图标响应，普通 HTTP(S) 书签图标代理抓取失败时按现有临时 SVG fallback 规则处理。
- 静态资源 CDN

### 网络
- Cloudflare CDN 全球加速
- HTTPS 强制
- Brotli/Gzip 压缩

## 🔒 安全特性

- 密码使用 WebCrypto PBKDF2 哈希存储
- 会话为 HS256 无状态 JWT，密钥保存在 `settings.jwt_secret`，payload 含 `jti` 保证每个会话 token 唯一
- 退出登录会尝试把 token 摘要写入 KV 撤销名单，并按 `max(60 秒, token 剩余寿命)` 设置 TTL；KV 写入成功后，同一 isolate 会在撤销检查生效后拒绝该 token，其它 Worker isolate 可能因 15 秒内存缓存延迟感知。仅当 logout 的 KV 写入失败时，退出流程仍完成但该 token 会继续有效到 `exp`；后续请求若 KV 读取也失败，鉴权可能返回错误。修改密码轮换签名密钥，一次性作废全部会话
- 书签地址在写入边界统一限制为 `http(s)`（`shared/urlPolicy.ts`，前后端共用），导入时缺协议的写法补成 https 保留，其余不合规条目跳过并计入 `skipped_bookmarks`
- 后台「自定义 JS」通过 blob URL 加载而不是内联 `<script>`，因此 CSP 只需 `script-src 'self' blob:`，不含 `'unsafe-inline'`：`footer_html` 里的内联事件处理器和 `javascript:` 链接仍然被阻断
- 覆盖导入的确认弹窗会明示备份携带的 `custom_js` / `footer_html` 及其大小，避免第三方备份静默注入可执行内容
- 设置项、批量删除、排序和导入数组均有长度上限，超限返回明确错误而不是 500
- Bearer Session Token 通过 `Authorization` 请求头发送，不使用 Cookie，因此没有基于 Cookie 的 CSRF 攻击面
- Session Token 保存在浏览器 `localStorage`；严格 CSP、同源脚本限制和输出转义共同降低 XSS 窃取风险
- 管理员操作鉴权
- Secret 管理（Wrangler secrets）

## 📝 开发规范

### 代码风格
- TypeScript 严格模式，并开启 `noUnusedLocals` / `noUnusedParameters`；刻意保留的形参用 `_` 前缀标注意图
- `tsc` 与 `svelte-check` 作为类型和组件诊断基线
- 排版、圆角、动效和控件内边距使用 `src/app.css` `:root` 中的设计 token；组件内不直接写死 `font-size` / `border-radius` / `transition` 时长，由契约测试保证
- 组件单一职责
- 类型安全

### Git 提交
- 功能分支开发
- 清晰的提交信息
- Pull Request 审查

### 测试
- `npm run type-check`：TypeScript 与 Svelte 诊断，要求 0 error / 0 warning
- `npm test`：Vitest 单元与源码回归测试，覆盖前端 helper、Worker 逻辑、settings 数据归一化、安全权限、缓存、错误监控和排序编排；具体数量以本次命令输出为准
- `npm run build`：生产构建验证
- `git diff --check`：提交前空白检查
- `npm run regression:chrome`：生产 Chrome 回归，覆盖 API smoke、首页、后台、设置/备份、右键编辑、登录退出和安全权限；检查数量以脚本当前实现为准，安全测试中预期的 401 会归入 `network.expectedFailed`

## 🚀 部署流程

### 开发环境
1. `npm install` - 安装依赖
2. `npm run dev` - 启动 Worker
3. `npm run dev:web` - 启动前端
4. 访问 `http://localhost:5173`
5. 本地验证或测试完成后，在对应终端按 `Ctrl+C` 停止 Worker 和 Vite 服务，避免端口被长期占用

### 生产环境

- **Cloudflare Git（推荐新安装）**：Fork 仓库后在 Dashboard 使用 **Import a repository** 选择现有 Fork；通用 Deploy Button 只能创建新仓库。保留无 ID 的 `DB`/`SESSION` 声明，让 Git 引导流程首轮创建绑定；首轮部署后添加加密 `SETUP_TOKEN` 并重新部署，再访问 `/install` 初始化 schema 和管理员。确认安装成功后建议删除或轮换该 Secret；公开状态检查不依赖它，安装锁由 D1 中的管理员凭据和完成标记判定。正常路径不需要 API Token、GitHub Actions 或手动 SQL；GitHub Actions 是需显式启用的备选部署方式，见部署指南「方式三」。
- **Wrangler CLI**：创建 D1/KV，运行 `npm run setup:wrangler`，先运行 `npm run deploy` 创建 Worker，再设置加密 Secret `SETUP_TOKEN` 并重新运行 `npm run deploy`，最后访问 `/install` 初始化 schema 和管理员。`db:init:remote` 仅用于安装器失败后的恢复。
- `/install` 自动初始化失败时，才在 D1 SQL Console 执行 `schema.sql` 作为恢复手段。

## 📚 文档结构

```
docs/
├── README.md           # 文档索引
├── guides/             # 部署、快速开始、故障排查和数据导入
├── reference/          # API、架构、性能契约和技术说明
└── screenshots/        # README 使用的当前界面截图
```

## 🎯 维护待办

这里只记录已经从当前实现中确认、且尚未完成的维护事项。多语言、多用户和团队协作等方向没有当前产品契约，不作为已承诺路线图。

- [ ] 后续修改认证、CRUD 或弹窗流程时，继续按 use case 缩小 `App.svelte` 的编排职责；每次拆分必须先接入真实调用链并保留现有缓存、路由和回滚行为。
- [ ] 只有在接近真实规模的数据证明 DOM 数量或交互耗时成为瓶颈后，才评估长列表虚拟化，并记录改动前后的指标。

## 🤝 贡献指南

1. Fork 项目
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 📄 License

Apache License 2.0 - 详见 [LICENSE](../../LICENSE) 和 [NOTICE](../../NOTICE) 文件。

发布基于 CF-Navs 的修改版本时，请保留许可证、归属和修改说明，并在项目文档中明确注明上游来源。

## 🙏 致谢

- [Cloudflare Workers](https://workers.cloudflare.com/) - 提供 Serverless 平台
- [Svelte](https://svelte.dev/) - 提供前端框架
- [Hono](https://hono.dev/) - 提供轻量级 Web 框架
- [Sun-Panel](https://github.com/hslr-s/sun-panel) - 提供设计灵感

---

**CF-Navs** - 让导航更简单 🎉
