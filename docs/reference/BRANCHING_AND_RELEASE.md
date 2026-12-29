# 分支与发版流程

本文是 `CONTRIBUTING.md` 第 1 节（分支模型）与第 6 节（发版流程）的展开
说明；规则冲突时以 `CONTRIBUTING.md` 为准。

## 两条分支，两种运行时同仓

```
topic 分支 ──▶ develop（个人测试/开发生产）──验证──▶ main（正式发布，fork 用户跟随）
（feat/fix，短命）                                      └──▶ GHCR 镜像（自托管用户）
```

| 对象 | 角色 | 说明 |
| --- | --- | --- |
| `develop` | 集成分支、个人测试/开发生产来源 | 所有开发在这里落地；推送后用于维护者自己的测试生产环境，不是面向 fork 用户的正式发布分支 |
| `main` | 正式发布分支 | 只接受来自 `develop` 的审阅合并；正式版本在这里打 tag，fork 用户同步并从这里部署 |
| GHCR 镜像 | 自托管发布产物 | 不是分支：由正式版本 tag 触发 CI 构建发布，见下文 |

Cloudflare 与自托管（Node + Docker）共用同一套应用代码：Worker 入口在
`worker/`，Node 运行时在 `server/`（经 `worker/app.ts` 的 createApp
工厂复用同一套应用装配），部署资产在 `docker/`。历史上自托管曾是独立
的 `docker` 分支，2026-10 已并入主仓、该分支冻结存档；此后不再有跨
分支同步，任何修复一次落地、两个运行时同时生效。

## 发版与镜像

发版按 `CONTRIBUTING.md` 第 6 节执行：先在 `develop` 完成个人测试生产环境验证，再把已验证版本合入 `main`；正式版本 tag `v0.x.y` 打在 `main` 的发布提交上。与镜像相关的只有两条自动行为：

- **版本 tag 推送**：触发镜像工作流，verify（lint、双类型检查、全量
  测试、双构建）通过后发布 `ghcr.io/lbjxr/cf-navs` 的 `0.x.y` 与
  `latest` 标签（amd64 / arm64 双架构），另带 `sha-<短哈希>` 标签。
- **`develop` 日常推送**：只产出 `sha-<短哈希>` 预览镜像，不动
  `latest`；自托管生产环境应锁定版本标签，不用预览镜像。

`develop` → `main` 的正式发布合并仍按维护者要求执行（第 6 节第 6 步）；
合并完成并验证 `main` 后，fork 用户同步正式版本，镜像发布互不依赖 fork 的同步方式。

## 日常规则

- **一切改动只落 `develop`**（或短命 topic 分支再合回）：应用功能、
  修复、Node 运行时（`server/`）、部署资产（`docker/`）、镜像工作流，
  无一例外。在自托管部署里发现的问题也在这里修，同仓同验证。
- **验证是一套**：提交前通过 L0；测试套件同时覆盖 Worker 与 Node
  两条运行时路径（`tests/unit/node*.test.ts` 等），接缝文件
  （`worker/app.ts`、`worker/types.ts`、IP 信任边界）改动时两边都要过。
- **热修复走主干道**：`develop` 修复 → 个人测试生产环境验证 → 补丁版合入
  `main` 正式发布 → fork 用户与镜像随之同步；不再有向任何分支单独打补丁的路径。
- **topic 分支短命**：合回 `develop` 后删除。

使用方视角：fork 用户跟随 `main`；自托管用户直接拉 GHCR 镜像（或用
`docker/` 里的 compose 从源码构建），见
[Docker 自托管部署](../guides/DOCKER_DEPLOY.md)。
