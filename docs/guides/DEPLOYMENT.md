# Cloudflare 部署检查清单

在部署到 Cloudflare Workers 之前，请按照此清单逐项检查。你可以选择 Wrangler CLI 部署、在 Cloudflare 控制台导入 GitHub fork 在线部署，或在 Workers Builds 不可用时使用 GitHub Actions 备选部署。

## 部署方式

### 方式一：Wrangler CLI

适合本地命令行部署。需要创建 D1/KV、生成 `wrangler.local.toml`，先运行 `npm run deploy` 创建 Worker，再设置加密 `SETUP_TOKEN` 并重新部署，最后访问 `/install` 初始化 schema 和管理员。

### 方式二：Cloudflare 控制台导入 GitHub

适合 Fork 项目后在线部署。

1. 在 GitHub 上 Fork 仓库。
2. 进入 **Workers & Pages → Create application → Import a repository**，关联 GitHub 并选择 fork。不要使用通用 Deploy Button：它会新建 GitHub 仓库，不能指定已有 Fork。
3. 生产分支选择 `main`，Build command 填写 `npm run build`，Deploy command 填写 `npx wrangler deploy`。
4. 保存并完成首轮生产部署。Cloudflare 的 Git 引导流程会根据 `wrangler.toml` 中不带 ID 的声明创建并绑定 `DB` D1 数据库与 `SESSION` KV 命名空间。


5. 首轮部署完成后，进入该 Worker 的 **设置 → 变量和密钥**，选择**生产环境**，添加一个类型为**密钥**的变量，变量名填写 `SETUP_TOKEN`，值填写一段足够长且随机的字符串。
6. 保存 Secret 后重新触发生产分支部署。打开部署后的 Workers URL，并访问 `/install`。输入 `SETUP_TOKEN`，再设置管理员用户名和密码；安装器会初始化数据库 schema 和管理员账号。
7. 进入该 Worker 的 **域和路由** 页面，关闭两个 Workers URL，然后添加并启用你的自定义域名。

> `package.json` 的 Cloudflare Git 元数据只声明 D1/KV 资源，不声明 `SETUP_TOKEN` 或旧版恢复 Secret，因此 GitHub 导入不会自动生成或填充 Secret 参数。默认在线安装路径不需要 Cloudflare API Token、GitHub Actions 或手动 SQL；只有选用方式三时才需要前两者。只有 `/install` 报 schema 初始化错误时，才在 D1 SQL Console 执行一次 [schema.sql](../../schema.sql) 作为恢复步骤。

> 在线部署命令不要使用 `npm run deploy`：该命令读取本地生成的 `wrangler.local.toml`，适用于 Wrangler CLI 部署。Git 自动部署请使用 Build command `npm run build` 和 Deploy command `npx wrangler deploy`，然后通过 `/install` 完成初始化。

首次资源创建请从生产分支 `main` 触发。资源创建完成前，建议关闭预览分支自动部署；预览分支可能使用 `wrangler versions upload`，不适合作为首次资源初始化流程。

### 方式三：GitHub Actions（备选）

仅当你的 Cloudflare 账号无法使用 **Workers Builds / Git 导入** 时使用。默认部署方式仍是 Cloudflare 账号关联的 Git 构建；不设置下面的仓库变量时，该 workflow 会被跳过，也不会请求任何 Cloudflare 凭据。

此方式由仓库内的 [`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) 在推送后执行 `npm ci`、`npm run build`、`npm run setup:wrangler` 和 `wrangler deploy`，效果等价于在 CI 中运行 Wrangler CLI。它不替代 CI 的 lint、类型检查和单元测试，推送前仍需通过 L0。

1. 在 GitHub 上 Fork 本仓库，并以 `main` 作为正式生产部署分支；`develop` 仅用于维护者自己的测试/开发生产环境。
2. 在目标 Cloudflare 账号创建资源（从已有 Workers Builds 部署迁移时可跳过，资源会被复用）：

   ```bash
   npx wrangler d1 create cf-navs-db
   npx wrangler kv namespace create SESSION
   ```

3. 创建一个 Cloudflare API Token，至少具备 **Workers Scripts:Edit**、**D1:Edit**、**Workers KV Storage:Edit**，并记录 Account ID。不要使用 Global API Key。
4. 在 fork 的 **Settings → Secrets and variables → Actions** 中配置：
   - Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
   - Variables：`CF_NAVS_DEPLOY_PROVIDER` = `github-actions`
   - `CF_NAVS_DEPLOY_BRANCH`：正式 fork 部署必须设置为 `main`；只有维护者自己的测试 Worker 才设置为 `develop`。workflow 未设置该变量时默认 `develop`，不要把这个默认值用于正式 fork。
5. 在 Cloudflare 后台断开该 Worker 的 Workers Builds / Git 集成。两种方式同时开启会对同一次推送重复部署。
6. 推送到 `CF_NAVS_DEPLOY_BRANCH`，或在 **Actions → Deploy Worker (GitHub Actions fallback) → Run workflow** 手动触发。
7. 首轮部署完成后，按「方式二」第 5–7 步设置生产环境 `SETUP_TOKEN`，再访问 `/install` 完成初始化。Secret 更新后需要重新触发一次部署。

同步上游更新时，先把上游提交合入部署分支再推送；如果同步方式没有触发 workflow（例如使用 GitHub 网页的 **Sync fork**），到 Actions 页手动执行一次。

> workflow 通过 `setup:wrangler` 按名称查找 `cf-navs-db` D1 与标题包含 `SESSION` 的 KV 命名空间；资源名不一致时会在部署前失败。真实资源 ID 只写入 runner 的临时 `wrangler.local.toml`，不进入仓库。Worker 名称由 `wrangler.toml` 的 `name` 决定（当前为 `cf-navs`）；如果你在 Cloudflare 后台改过 Worker 名称，请同步修改 fork 中的 `name`，否则会部署到另一个 Worker。

## 📋 Wrangler CLI 部署前准备

### 1. Cloudflare 账号
- [ ] 已注册 Cloudflare 账号
- [ ] 已登录 Wrangler CLI：`npx wrangler login`

### 2. 创建 D1 数据库

```bash
npx wrangler d1 create cf-navs-db
```

预期输出：
```
✅ Successfully created DB 'cf-navs-db'!

[[d1_databases]]
binding = "DB"
database_name = "cf-navs-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

- [ ] 已创建 D1 数据库
- [ ] 稍后使用 `npm run setup:wrangler` 写入本地 `wrangler.local.toml`

### 3. 创建 KV 命名空间

```bash
npx wrangler kv namespace create SESSION
```

预期输出：
```
🌀 Creating namespace with title "cf-navs-SESSION"
✨ Success!
Add the following to your wrangler.toml:

[[kv_namespaces]]
binding = "SESSION"
id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

- [ ] 已创建 KV 命名空间
- [ ] 稍后使用 `npm run setup:wrangler` 写入本地 `wrangler.local.toml`

### 4. 生成本地 Wrangler 配置

```bash
npm run setup:wrangler
```

- [ ] 已生成 `wrangler.local.toml`
- [ ] 确认 `wrangler.local.toml` 未被 Git 跟踪

### 5. 构建前端

```bash
npm run build
```

- [ ] 构建成功
- [ ] `dist/` 目录已生成
- [ ] 如需检查 TypeScript/Svelte 类型，另运行 `npm run type-check`；`npm run build` 本身只执行 Vite 构建（`package.json:7-8`）。

## 🚀 开始部署

### 首轮部署

```bash
npm run deploy
```

部署命令成功退出并显示部署 URL。具体 Wrangler 输出格式和耗时由当前 Wrangler 版本及 Cloudflare 环境决定，不把固定日志样例当作验收证据。

- [ ] 部署成功
- [ ] 获得访问 URL

### 6. 设置一次性安装令牌

首轮部署完成后再设置 Secret；Worker 尚未创建时，不能用 `wrangler secret put` 提前写入。

```bash
npx wrangler secret put SETUP_TOKEN
```

- [ ] 已设置足够长的随机安装令牌
- [ ] 令牌已安全保存到完成 `/install`

### 7. Secret 生效后重新部署

```bash
npm run deploy
```

## ✅ 部署后验证

### 1. 访问站点

访问你的 Workers URL（如 `https://cf-navs.xxx.workers.dev`）

- [ ] 页面正常加载
- [ ] 无 JavaScript 错误
- [ ] 样式显示正常

### 2. 测试安装与登录

Cloudflare Git 和 Wrangler CLI 全新安装都先访问 `/install`，输入 `SETUP_TOKEN` 并创建管理员账号。确认安装和登录成功后，建议删除或轮换 `SETUP_TOKEN`；公开状态检查不需要它，已安装状态也会永久阻止再次初始化。`INIT_ADMIN_USER`、`INIT_ADMIN_PASSWORD` 和 `RESET_ADMIN_CREDENTIALS` 仅用于旧数据库升级或凭据恢复。安装完成后：

- [ ] 登录成功
- [ ] 登录成功后回到前台首页，再次点击管理入口能够进入管理界面

### 3. 测试基本功能

- [ ] 创建分类成功
- [ ] 创建书签成功
- [ ] 创建书签时能看到 Favicon.im / 完整标题文字图标 / Google / Iconify 候选；打开方式与链接地址同行，图标背景色与图标候选同行；文字图标配色和 Iconify 输入区默认收起，选中对应类型后展开；Iconify 候选和手动预览请求都走 `/api/iconify/*`
- [ ] 选择"文字图标"后能看到内置配色方案，并可切换保存 logo.surf 风格 SVG 图标；长标题保存后会在图标内最多自动换行 4 行显示
- [ ] 手动输入纯文字或表情图标后保存，首页显示该自定义图标，而不是回退为书签标题首字
- [ ] 新增/编辑书签弹窗内容过高时可在弹窗内滚动，保存按钮始终可见
- [ ] 选中一种图标后保存，图标显示正常；选择 Favicon.im、Google favicon 或自定义 HTTP(S) 图标时，即使 `/api/bookmarks/:id/icon-cache/refresh` 没有生成 `icon_blob`，首页也会回退到已保存图标 URL，而不是显示标题首字
- [ ] 分类列表每页显示 10 个一级分类，子分类默认折叠且可由父级箭头展开；展开后左侧导航可继续滚动但不显示突兀的原生白色滚动条。书签列表每页显示 10 条。普通模式下面板高度贴合当前页内容且底部无明显空白；排序模式显示对应作用域的全量列表并可在面板内滚动
- [ ] 首页同时展示所有一级分类的直属书签；每个一级标题下的二级分类横向标签只切换该分组内容，左侧/移动导航和分类树选择器默认隐藏子分类，当前选中或搜索路径按需展开
- [ ] 首页一级标题、二级标签、搜索分组和折叠导航均显示分类自定义图片、Iconify、data URI、文字或表情图标；图片失败时保留稳定的文字回退
- [ ] 首页顶部内容统计和分类下站点数量文字在浅色/深色主题、渐变背景和自定义卡片文字色下对比度正常
- [ ] 首页分类快速选择栏在 PC 端折叠/展开、移动端按钮/抽屉下都呈现与书签卡片一致的玻璃背景，并能随亮色/暗色主题切换
- [ ] 后台「站点设置 → 布局与导航」可切换左侧/顶部；桌面左侧常显可手动收缩并跨刷新保留，移动端左侧仍为抽屉
- [ ] 顶部导航固定悬浮且不遮挡标题、搜索框和分类内容；分类溢出时桌面箭头/鼠标拖动与移动端触摸滑动正常
- [ ] 拖拽排序成功；进入排序模式后显示全量列表，保存/取消后恢复分页
- [ ] 刷新后数据保持
- [ ] 首页打开书签后点击次数正常累计；进入后台“访问分析”会刷新数据，并显示总点击、已访问/零访问统计、Top 20 排行和零访问书签分页
- [ ] 在“站点设置”修改未保存配置时，首页实时预览会同步浅色/深色主题、标题、经常访问区域、卡片和布局；预览不会执行自定义脚本或写入真实数据
- [ ] 退出登录成功
- [ ] 登录后可在首页右键书签，编辑按钮浮在当前卡片上且不挤动右侧卡片；右键另一个书签时，前一个书签的右键菜单会自动关闭
- [ ] 通过右键编辑进入编辑弹窗，删除需二次确认
- [ ] 部署新版后强制刷新一次页面，确认新版 Service Worker 已激活
- [ ] 首页搜索框输入关键词时，书签区域直接筛选，不出现本地书签下拉列表
- [ ] 打开浏览器 Network 面板，刷新首页、上下滚动、搜索筛选、后台切回首页时，普通对象图标响应应为 `Cache-Control: no-store`，不应从浏览器磁盘缓存直接返回。CF-Navs 的 `caches.default` 公开图标复用仅适用于 Cloudflare 文档支持 Cache API 的自定义域名/route 部署；`workers.dev` 上的 Cache API 操作不生效。即使在支持的入口，也只是当前数据中心的显式缓存，不能保证每次请求命中或跨数据中心共享。分类图标可请求 `/api/category-icon/*`，后台预览和新增/编辑弹窗中的 Iconify 图标走 `/api/iconify/*`（见 [Cloudflare Cache API 限制](https://developers.cloudflare.com/workers/runtime-apis/cache/)）
- [ ] 打开 Application -> Storage，清理站点数据后完整浏览首页并翻页查看后台书签列表，缓存空间应保持在小体量范围内，不应因跨域 Iconify `opaque` 响应或后台 `icon_blob` 预览重复写入而持续增长
- [ ] 编辑弹窗应立即打开；随后可在后台调用 `/api/bookmarks/:id/icon-cache/refresh` 刷新普通书签图标缓存。保存书签后也会显式刷新；该请求遇到慢速 favicon 服务时不应长时间卡住保存流程；新增/编辑弹窗、后台预览和首页已保存的 Iconify 图标均应通过同源 `/api/iconify/*` 代理。Worker `caches.default` 仅在受支持的自定义域名/route 入口上可能复用公开正文；`workers.dev` 不生效，且缓存按数据中心隔离、命中不作保证
- [ ] 登录后首次进入后台可请求 `/api/admin/data`；之后刷新页面、前后台切换优先读取浏览器本地快照，除新增、后台修改、导入、排序保存失败回滚或认证失败外不重复拉取；直接刷新 `/admin` 时保持加载界面并直接进入后台，不短暂显示首页
- [ ] Iconify 失败时显示文字 fallback；普通 HTTP(S) 书签图标代理失败时可回退原始 URL，若原始 URL 也失败则显示书签文字 fallback

### 4. 测试公开模式

1. 在设置中开启"公开模式"
2. 退出登录
3. 刷新页面

- [ ] 未登录可以查看书签
- [ ] 搜索框正常工作

## 🎨 可选配置

### 1. 自定义域名

完成 `/install` 后，进入该 Worker 的 **域和路由** 页面：

1. 关闭页面中显示的两个 Workers URL。
2. 添加你的自定义域名并按 Cloudflare 提示完成启用。

- [ ] 两个 Workers URL 已关闭
- [ ] 自定义域名已添加并启用
- [ ] 自定义域名可以正常访问

### 2. 站点个性化

登录后台，在"站点设置"中配置：

- [ ] 在“站点信息”中修改站点标题、标题显示开关、首页标题颜色和字号
- [ ] 在“站点信息”中选择公开模式和默认主题；如需上传入口，在“外部资源”配置图床服务地址
- [ ] 在“站点信息”中调整搜索框、搜索引擎选择器和“经常访问”展示数量（设为 0 时关闭）
- [ ] 站点设置右侧首页预览能反映未保存的浅色/深色配置，且自定义 CSS 与页脚 HTML 只在隔离预览中检查
- [ ] 可选择 22 套内置方案：13 套毛玻璃渐变（清透蓝绿、晨雾石青、珊瑚晴空、鼠尾草石墨、琥珀晨光、余烬夜航、紫晶破晓、深海蔚蓝、极光苔原、柑橘日落、玫瑰星轨、靛蓝秘境、陶土沙丘）和 9 套护眼纯色（纸页鼠尾草、温暖陶土、澄澈秋麦、静谧海岩、森林深处、樱落粉黛、静谧薰衣、深海墨蓝、晨光琥珀）
- [ ] 保存内置方案后，从前台切回后台仍显示已选择的内置方案，而不是自定义背景
- [ ] 毛玻璃方案的书签卡片保持半透明并透出渐变背景；护眼纯色方案使用同色系浅卡片，调整卡片透明度后书签卡片、搜索框和分类导航的通透程度会同步变化
- [ ] 护眼纯色方案在浅色与深色模式下，书签标题和备注均保持清晰可读；手动设置卡片文字颜色后仍优先使用用户颜色
- [ ] 在“高级与视觉”中自定义浅色/深色模式背景（纯色/渐变/图片），切换主题后背景随主题变化
- [ ] 配置遮罩颜色与透明度
- [ ] 在“搜索设置”中配置搜索框范围和搜索引擎
- [ ] 在“布局与导航”中选择左侧或顶部导航布局；左侧模式可按需开启桌面常显
- [ ] 在“外观与卡片”中调整卡片风格和描述策略
- [ ] 在“高级与视觉”中调整卡片尺寸、背景颜色、透明度和文字颜色

### 3. 数据导入

如果你有现有书签数据：

- [ ] 准备 JSON 格式数据
- [ ] 在“数据备份与导入”中导入
- [ ] 验证数据正确导入

## 🔧 故障排查

### 部署失败

**错误：Authentication error**
```bash
npx wrangler login
```

**错误：Missing binding**
- 检查是否已运行 `npm run setup:wrangler` 生成 `wrangler.local.toml`
- 确认资源已创建

**错误：Database not found**

`npm run db:init:remote` 仅用于 `/install` 无法应用 schema 时的恢复。确认 `wrangler.local.toml` 指向正确 D1 后再执行：

```bash
npm run db:init:remote
```

### 登录失败

**第一层：仍能登录**

- 进入 **站点设置 → 账号安全**，输入当前密码更新管理员密码。成功后现有会话会失效，需要使用新密码重新登录。

**第二层：无法登录，但能操作 Cloudflare Secret**

- 打开站点 `/recover`，输入当前生产环境的 `SETUP_TOKEN` 和新密码。恢复端点只修改密码，不修改管理员用户名；新密码须为 8–12 位，且至少包含两类字符。
- 忘记了原 `SETUP_TOKEN`：在 Worker **设置 → 变量和密钥 → 生产环境** 新增或编辑类型为**密钥**的 `SETUP_TOKEN`，保存后重新触发生产分支部署，再使用新值访问 `/recover`。令牌不存 D1，修改后的环境值会成为下一次请求的校验值。
- `/recover` 成功后会轮换 JWT secret，所有旧会话失效，并直接返回登录态。

**第三层：无法登录，也不方便使用浏览器恢复页**

- 以下 `INIT_ADMIN_*` 流程仅用于已完成初始化的旧数据库升级或凭据恢复，不适用于全新部署。修改 `INIT_ADMIN_USER` 和 `INIT_ADMIN_PASSWORD` 后重新部署，下一次登录会自动用新值覆盖 D1 中的管理员凭据。确认当前 Wrangler 指向正确的 Worker、D1 和账号后再执行：

```bash
npx wrangler secret put INIT_ADMIN_PASSWORD
npx wrangler deploy
```

- 已经存在但升级前创建的旧数据库可能还没有初始化标记。此时再增加一个新的 `RESET_ADMIN_CREDENTIALS` 变量值，例如 `reset-2026-07-12`，重新部署并用新凭据登录一次。成功后可以移除该变量；同一个标记不会重复重置，以后再次强制重置时请使用新的标记值。

若完全没有 Cloudflare 后台权限，也无法重新部署，则没有可用的应用层恢复路径；这是部署者权限的固有边界。

**KV 错误**
- 检查 KV 命名空间是否正确绑定
- 查看 Worker 日志：`npx wrangler tail`

### 数据无法保存

**D1 连接失败**
- 确认 D1 数据库已创建
- 检查 `wrangler.local.toml` 中的 `database_id`
- 正常新安装由 `/install` 应用 schema；只有安装器初始化失败时才执行 `npm run db:init:remote` 恢复

### 页面无法加载

**静态资源 404**
- 确认已执行 `npm run build`
- 检查 `dist/` 目录是否存在
- 重新部署

## 📊 监控和维护

### 查看 Worker 日志

```bash
npx wrangler tail
```

### 查看数据库内容

```bash
npx wrangler d1 execute cf-navs-db --command "SELECT * FROM settings"
```

### 备份数据

定期在后台管理中导出数据备份：

1. 进入“数据备份与导入”
2. 点击"导出备份"
3. 保存 JSON 文件

## 🔐 安全建议

- 使用强密码，并定期从后台导出 JSON 备份。
- 不要提交 `.dev.vars`、`wrangler.local.toml`、资源 ID、密码或 Token。
- 安装完成后删除或轮换 `SETUP_TOKEN`；旧数据库恢复变量只在实际恢复期间启用。
- 自定义页脚 HTML 仅用于可信管理员内容，不要粘贴第三方提供的未知脚本或事件属性。
- 如需在应用认证之外增加访问边界，可自行评估 Cloudflare Access；它不是项目正常运行的必需依赖。

## 📈 资源建议

- 背景图片应先压缩并通过稳定的 HTTPS CDN 或图床提供，避免直接使用超大原图。
- 需要背景、分类图标或书签自定义图标上传入口时，在“站点信息 → 外部资源”配置图床服务地址。
- 图标代理、浏览器图标缓存和聚合数据快照由应用自动管理，不需要手工转换全部图标格式或清理内部缓存。
- 只有在真实数据规模出现加载或交互问题时再进行性能审计，使用 `npm run perf:audit` 和生产浏览器指标比较改动前后结果。

## 🎉 部署成功！

如果所有检查项都已完成，恭喜你成功部署了 CF-Navs！

**首次登录提醒：**
- Cloudflare Git 和 Wrangler CLI 新安装：访问 `/install`，使用 `SETUP_TOKEN` 授权后创建管理员用户名和密码。
- `INIT_ADMIN_USER`、`INIT_ADMIN_PASSWORD` 和 `RESET_ADMIN_CREDENTIALS`：仅用于旧数据库升级或凭据恢复。

**下一步建议：**
1. 修改站点标题
2. 添加常用网站书签
3. 自定义背景和主题
4. 配置搜索引擎
5. 按需配置图床服务和公开模式

---

有问题？查看 [README.md](../../README.md) 或提交 Issue。
