---
schema: nbook.task/v2
taskId: t01-deprecate-and-migrate-banner
status: done
updated: 2026-12-18
---

# 退役流内插拔 Banner 并迁移全仓调用方

## 目标与范围

退役随状态条件插拔文档流的 `@notnotype/nb-ui` `Banner` 组件（`packages/nb-ui/src/components/feedback/Banner.vue`），将全仓现有调用方按语义迁移到不引起周围内容位移的呈现方式，再移除组件导出、样式、文档与 Lab 场景。

- **来源与授权**：2026-12-07 开发者在 `w00059-site-novels` / `t05-novels-web-design-review` 第 2 轮评审中指出条件插拔 `Banner` 违反 `ui-development-spec.md` 第 3 节第 4 条（状态变化不推动周围内容），并在会话中批准单建本 `planned` Task 退役替换。
- **合同**：遵守 `packages/nb-ui/docs/ui-development-spec.md` 第 3 节第 4 条（状态变化不推动周围内容）与第 5 节第 7、9 条（校验结果不改变表单排版、播报区提前挂载）。
- **替代落位原则（按语义）**：
  - 表单/对话框瞬时校验或提交错误 → `Dialog` 页脚 `status` 行或预留固定高状态槽；
  - 持续性环境/连接/只读/下架状态 → 顶栏/页头常驻固定高状态轨（无异常时留空或显示正常态）+ 点击展开浮层/弹窗看详情；
  - 一次性的操作反馈或可关闭提醒 → `NotificationStack` 或边缘绝对定位叠加层；
  - 整块区域读失败且无内容可展示 → 原地失败态（替换内容槽本身，不挤推下方表单/列表）。
- **已知调用方清单（2026-12-07 扫描，开工时复核）**：
  - 产品代码 8 个文件共 19 处：
    - `packages/dev-panel/src/web/App.vue`（1 处）
    - `packages/nb-story/src/web/pages/QaPage.vue`（7 处）
    - `packages/nb-story/src/web/shell/SettingsPage.vue`（5 处）
    - `packages/neuro-book/src/plugins/canon/web/components/entries/EntryTree.vue`（1 处）
    - `packages/neuro-book/src/plugins/canon/web/components/entry-page/WorldBanners.vue`（2 处）
    - `packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue`（1 处）
    - `packages/neuro-book/src/plugins/plot/web/components/ReadFailure.vue`（1 处）
    - `packages/neuro-book/src/plugins/stickers/web/components/StickerPackNameDialog.vue`（1 处）
  - Lab 历史草稿 3 个文件共 9 处（`packages/neuro-book/src/plugins/lab/web/drafts/w00059-t05/` 下的 `NovelsChapterEditorR2.vue`、`NovelsImportWizardR2.vue`、`NovelsStudioHomeR2.vue`；待删除 `Banner` 时同步修好或清理）。
  - `packages/nb-ui` 自身导出、测试、Lab 夹具与文档（`Banner.md` 已先标注计划退役并修正 `error` → `danger`）。
- **非目标**：不借机重做上述页面的整体布局，只替换 `Banner` 落位并核对“有/无提示”零位移。

## 当前状态

2026-12-18 已完成合入前收口并标记 `done`（分支 `refactor/w00061-deprecate-banner`，worktree `.worktree/w00061-banner`，已完成 `git merge --no-ff master` 至最新 `master` `9f82c0236`，待由总管 fast-forward 回本地 `master`）。

**迁移与合入冲突消解**：
- 开工复核后全仓共 19 处产品调用方（8 个文件）与 9 处 Lab 草稿全部迁走；合入最新 `master`（`9f82c0236`，含 `w00039` 剧情二版、`w00066/t05`、`w00068`）后已解净全部 5 处冲突（按 `master` 删除 `StoryWorkshopPage.vue`，合并保留 `EntryPage.md`、`PageHead.md`、`PageHead.vue` 的“算上还没发生的情节”与 `WorldStatus` 描述，合并保留 `writable.ts` 的 `conversionText` 与 `readOnlyNotice`）。
- 全仓扫描 `packages/`（排除旧应用 `neuro-book-legacy`）：`@notnotype/nb-ui` 的 `Banner`、`BannerTone`、`WorldBanners`、`readOnlyBanner` 除 `packages/nb-ui/docs/migration-0.4.md` 与 `CHANGELOG.md` 变更说明外**零残留**。另注：`w00039` 剧情二版在 `plot/web/components/beats/` 新增了 4 处手写条件提示条（未引用 `nb-ui Banner`），保留原实现不越界改动，后续可按需另立小任务统一。
- Spec 同步补丁 `.local/w00061/specs.patch`（8 个 Spec 文件：`canon/author-ui.md`、`plot/author-ui.md`、`plot/causal-net.md`、`plot/chapter-arrange.md`、`story/viewer.md`、`ui/workbench-layout.md`、`workbench/editor.md`、`workbench/notifications.md`）已精准套用落盘；`packages/neuro-book/CHANGELOG.md` `[Unreleased]` 已包含无重复的 `nb-ui Banner` 退役与零位移改动条目。

**合入前全量复验（2026-12-18，合入 `master` `9f82c0236` 后）**：
- **Typecheck**（`NODE_OPTIONS="--max-old-space-size=8192"`）：`nb-ui`、`nb-agent-ui`、`nb-canon`、`dev-panel`、`nb-story`、`neuro-book`（三段 `tsc-native`、`vue-tsc-web`、`vue-tsc-browser-test`）全部 0 错误通过。
- **单元与 DOM 测试**：
  - `nb-ui`：59 文件 736/736 通过；
  - 两个站点设计守卫：`nb-site-market-web` 5/5、`nb-site-novels-web` 4/4 通过；
  - `neuro-book` 受影响模块（`canon`、`editor`、`plot`、`stickers`、`workbench`、`sdk`）：Bun 测试 170 文件 1866/1866 通过（另 2 条 llm skip；首次 `two-process.test.ts` 高负载超时，单跑通过）；Vitest DOM 测试 88 文件 683/683 通过（首次 4 个文件高负载超时，单跑全过）；
  - `nb-story`：69 文件首轮 712/716 通过，超时的 `ingest.test.ts` 与 `tools.test.ts` 复跑通过；`src/cli/config.test.ts` 2 条交互退格用例与 `master` 依赖基线相关（与前端无关）；
  - `dev-panel`：68 文件首轮 500/506 通过，`notify-core`、`panel-notify`、`panel-terminal` 复跑全过，`leases-cli.test.ts` 为高负载 5s 超时（与前端无关）。
- **治理与文档门禁**：`bun run governance:check --since master` 0 失败（警告仅为 `nb-ui/src/components/components.test.ts` 未改动的存量 `fake-timer` 行）；`bun run docs:check` 0 失败（1 条警告为 `docs/specs/story/viewer.md` 存量 Task 引用行）。
- **构建**：`packages/neuro-book` `build`、`build:e2e`，`packages/nb-story` `build:web`，`packages/dev-panel` `build:web` 全部退出码 0。
- **核心 E2E 与真实浏览器零位移实测**：
  - `packages/nb-story/e2e/qa.e2e.ts`：14/14 全部通过；
  - `packages/neuro-book` `editor-area.e2e.ts` + `editor-autosave.e2e.ts`：61/63 通过（`editor-autosave` 全部通过，`editor-area` 含本分支零位移断言全部通过；仅 2 条标题栏精确菜单数组断言因 `master` 上 `w00039` 新增剧情按钮预存偏移失败，与本分支无关）；
  - `lab-editor.e2e.ts`（3 条）与 `lab-scenes.e2e.ts`（1 条）仍因机器高负载（loadavg > 130）在 15s 内未就绪（与 `master` 基线一致）；已按测试规范用 `lab:shot`（同套 `measure` 引擎）对着真实开发服务逐个复验本分支触及组件 `WorldStatus`、`EntryPage`、`EntryTree`、`ReadFailure`、`StickerPackNameDialog` 全部场景：全部溢出 0px、越界 0、光晕与外扩环被裁 0、0 error；
  - 真实 Chrome 量化实测 `nb-story` 问答页 `QaNotices`（未配置 vs 正常：固定 32px，下方对话区 `deltaY = 0px`）与设置页 `SettingsPage`（缺配置 vs 有效配置：固定 40px，下方模型卡片 `deltaY = 0px`）；已将点检图保存至未追踪目录 `.w61-verify-shots/` 并经肉眼复核零错位、零左粗边框。

## 下一步

已满足合入 `master` 的全部前置条件，等待总管以 `git merge --ff-only` 落入本地 `master`。
