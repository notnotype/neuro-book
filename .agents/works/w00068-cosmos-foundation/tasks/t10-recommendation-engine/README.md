---
schema: nbook.task/v2
taskId: t10-recommendation-engine
status: active
updated: 2026-12-18
---

# Phase 2 智能推荐流引擎（语义精排、跨源聚类与行为反馈闭环）

## 目标与范围

一次性落地 Cosmos Phase 2A（混合语义精排与行为反馈闭环）与 Phase 2B（跨源事件聚类与多视角精读）：
- **SQLite v4 幂等迁移（`cosmos.storage`）**：新增 `item_enrichments`、`user_events`（预留 `producer_id` 给 Phase 3 Bot 积分核算）、`interest_weights`、`story_clusters`、`story_members` 并在老库升级时按 12 步安全重建 `stories` 放宽 `kind` 以容纳 `cross_source_cluster`（与原有 QQ `topic_pulse` 零破坏）；
- **后台异步增量语义富化（`cosmos.digest` + `cosmos.agent` + `cosmos.models` + `cosmos.workflows`）**：首页与切换排序 0ms 零 LLM 阻塞，按 `content_fingerprint + profile_hash` 缓存，优先 `fast` / `tiny` / `main` 角色每批 12 条异步打标，无模型/缺 Key/超时或畸形响应时无损降级为确定性启发式引擎（`model_id = 'heuristic'`）；
- **跨源事件聚类（Phase 2B）**：对近 72h 多平台条目执行去参规范化 URL 匹配 + 标题/实体/主题重叠 + 可选轻量模型边界二次确认，按密度与完整度选主卡并折叠同簇视角，精读浮岛顶部提供「跨源多视角（N 篇）」平滑切换器；
- **全链路显隐式行为闭环与双周期衰减**：覆盖 `impression` / `open` / `read_progress` / `quick_bounce` / `bookmark` / `excerpt` / 多维度 `more` & `less`（含精确撤销与一键写入 `PROFILE.md`），按长期 30 天 / 短期 3 天半衰期实时衰减更新 `interest_weights`；
- **毫秒级多路召回 + 六因子可解释融合精排 + MMR 多样性打散与探索护栏**：支持 `recommended` / `latest` / `deep` / `hot` 四视图、`hideRead` 与 `refreshSeed`，同源/同作者不连出、Top 10 同源不超过 2 条、按 `explorationRatio` 精准穿插「视野探索」卡，全 DTO 与 `workbench-shell/shared/dto.ts` TypeBox 契约双向对齐；
- **纸墨双浮岛前端与设置页**：居中次级推荐控制胶囊（四排序视图 + 隐藏已读 + 换一批）、`Teleport` 纸墨推荐依据与调教 Popover、跨源多视角胶囊与精读切换器、已读柔化标记，以及设置中心新增「推荐与兴趣权重」子页（双周期 Top 兴趣标签与一键删除、屏蔽恢复、探索滑块、角色选择与立即重算），合入本地 `master` 并刷新 `4600` 试玩服务。

合同：扩展 `cosmos.storage` v4 schema、`cosmos.agent` 模型角色解析能力、`cosmos.digest` 推荐/事件/画像/聚类 HTTP 接口与 `workbench-shell` TypeBox DTO，完全兼容现有接口与 QQ 话题聚合行为。

## 当前状态

2026-12-18 已完成 Phase 2A + 2B 全栈实现、门禁与 Playwright 实机读图验收，快进合入本地 `master`（功能提交 `7490cc1d5`），清理特性 worktree 与分支，并构建刷新 `4600` 实时预览服务（保留 `~/.local/share/cosmos-preview` 既有数据与 7 条 RSS 源，实机老库无损升级至 schema v4）。

### 交付内容
- **数据层与 v4 迁移**：[`packages/cosmos/src/plugins/storage/backend/schema.ts`](packages/cosmos/src/plugins/storage/backend/schema.ts)、[`database.ts`](packages/cosmos/src/plugins/storage/backend/database.ts)、[`storage.test.ts`](packages/cosmos/src/plugins/storage/storage.test.ts)；新增 `onItemUpserted` 写入通知供后台防抖富化订阅；
- **模型角色解析扩展**：[`packages/cosmos/src/plugins/agent/shared/contracts.ts`](packages/cosmos/src/plugins/agent/shared/contracts.ts)、[`packages/cosmos/src/plugins/agent/backend/plugin.ts`](packages/cosmos/src/plugins/agent/backend/plugin.ts)；
- **推荐引擎后端核心**：[`enrichment.ts`](packages/cosmos/src/plugins/digest/backend/enrichment.ts)、[`clustering.ts`](packages/cosmos/src/plugins/digest/backend/clustering.ts)、[`feedback.ts`](packages/cosmos/src/plugins/digest/backend/feedback.ts)、[`ranking.ts`](packages/cosmos/src/plugins/digest/backend/ranking.ts)、[`service.ts`](packages/cosmos/src/plugins/digest/backend/service.ts)、[`plugin.ts`](packages/cosmos/src/plugins/digest/backend/plugin.ts)、[`shared/contracts.ts`](packages/cosmos/src/plugins/digest/shared/contracts.ts) 及完整单测 [`recommendation.test.ts`](packages/cosmos/src/plugins/digest/recommendation.test.ts)；
- **前端界面与设置中心**：新增 [`ReasonTuningPopover.vue`](packages/cosmos/src/plugins/workbench-shell/web/components/feed/ReasonTuningPopover.vue)（配同名 `.md`）与 [`SettingsRecommendationSection.vue`](packages/cosmos/src/plugins/workbench-shell/web/components/settings/SettingsRecommendationSection.vue)（配同名 `.md`），同步升级 `CosmosMasthead`、`HeroFeature`、`MagazineCard`、`MagazineFeedLayout`、`ReadingSheet`、`CosmosNavRail`、`SettingsWorkspace`、`CosmosWorkbenchShell`、`dto.ts`、`source.ts`、`workbench.ts`、`cosmos.css` 及中英文 `locales`。

### 验证证据
- `bun run governance:check`：0 failures / 0 warnings；
- `bun run docs:check`：0 failures / 0 warnings（41 files checked）；
- `bun run --cwd packages/cosmos typecheck`：3 份 tsconfig 全部 0 errors；`bun run --cwd packages/cosmos build`：server + web 生产构建成功；
- `bun run test:affected --package cosmos --with-consumers --package scripts --typecheck`：全绿（cosmos Bun 139 pass + cosmos Vitest 37 pass + scripts Vitest 264 pass，合计 440 pass / 0 fail）；
- Playwright 真实 Chrome（`1440×900` 与 `1180×800`）交互实测与逐张读图复核（6 张截图）：验证 4 种排序视图切换、隐藏已读、换一批、透明推荐依据与调教 Popover（六维得分条 + 少看主题与撤销）、跨源聚类卡进精读浮岛无缝切换多平台视角、精读滚动上报已读、以及设置中心「推荐与兴趣权重」页删除兴趣标签、调探索滑块与触发重算；确认 0 console/page/network 错误、0px 水平溢出、0 `<hr>` 与非对称边框、双浮岛 20px/22px 真圆角清晰；
- `4600` 实时试玩服务（`systemctl --user restart cosmos-live-preview-2`）：`~/.local/share/cosmos-preview/cosmos.sqlite` 无损升级至 schema v4（0 外键违规），保留既有 7 个 RSS 源，实机暖机重算完成 240 条目语义富化与 4 簇（9 篇）跨源事件聚类，`http://127.0.0.1:4600/`、`/api/runtime/health`、`/api/cosmos.digest/feed?limit=20&mode=recommended` 与 `/api/cosmos.digest/recommendation/overview` 均返回 HTTP 200，真实 Chrome 实测 0 报错。

## 下一步

无，任务结项。
