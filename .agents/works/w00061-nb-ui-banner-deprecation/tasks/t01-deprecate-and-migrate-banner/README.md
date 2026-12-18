---
schema: nbook.task/v2
taskId: t01-deprecate-and-migrate-banner
status: active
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

2026-12-18 实现完成，等开发者批准合入；未 push、未合入 master。分支 `refactor/w00061-deprecate-banner`，worktree `.worktree/w00061-banner`，基于 master b6ccbf7cb，三个提交：`8cbea02be`（迁移与删除）、`a99f64d87`（草稿标签转义、EntryPage 用例改按文字找）、`6fce3f526`（nb-story 设置页连续保存用例改为等文件变化）。

**迁移**：开工复核后全仓共 19 处产品调用方（8 个文件）与 9 处 Lab 草稿全部迁走，`packages/` 下除 `nb-ui/docs/migration-0.4.md` 的历史迁移说明外零残留。
- dev-panel 顶栏：固定宽的状态槽 `ShellStatus`，全部提示进点开的气泡。
- nb-story 问答页：顶栏下 32px 常驻状态行 `QaNotices`；开始失败等一次性结果走 `NotificationStack`；读不出的记录在对话区原地换成失败态。设置页：配置文件状态行与模型提示行固定高度，保存结果走通知。
- canon：`WorldBanners` 改名 `WorldStatus`（固定 28px 状态槽，`readOnlyBanner` 改名 `readOnlyNotice`）；`EntryTree` 断开提示停在树下面。
- editor：`EditorGroup` 状态条停在内容下面，两个播报区常驻。plot：`ReadFailure` 放内容后面并吸底。stickers：改名警示从打开起就在。
- Lab 草稿 w00059-t05 的条件提示改成停靠在区块末尾的状态条；nb-ui 的组件、导出、文案键、测试、Lab 夹具、同名 `.md` 全部删除；插件 SDK 不再转出 `Banner`、`BannerTone`（neuro-book 的 CHANGELOG 记了不兼容改动）。

**验证（分支最终状态）**：
- typecheck：nb-ui、dev-panel、nb-story、neuro-book（含 browser-test 的 e2e 类型）全过。
- 单元与 dom 测试：只跑了受影响子集，全过（nb-ui 173、两个站点的设计守卫、dev-panel、nb-story qa、neuro-book 的 canon、editor、plot、stickers、sdk 共约 420 条）。未跑 `test:affected` 选中的 19 个包，cosmos、nb-site-*、nb-agent-ui 等依赖方里没有 Banner 引用。
- `governance:check`、`docs:check`（`--since master`，套上 Spec 补丁）失败数 0，剩余警告是没改过的存量行。
- e2e：`editor-area` 全文件（57 条，含新增的“状态条出现与消失正文不位移”断言与 EntryPage、EntryTree 的 Lab 零位移量测）、nb-story `qa` 全文件 14 条、`editor-autosave` 通过。
- 5 条失败，均不是本分支引入：`editor-code-menu` 选区色一条，master 上同一断言同样失败；`lab-editor` 三条与 `lab-scenes` 一条页面停在“正在打开”，负载 100 以上，master 基线在同样负载下同样失败。
- 迁移后 `qa.e2e` 设置页连续保存的用例曾失败：上一条“已保存”通知还在离场动画里，断言提前通过；已改为等配置文件内容变化（`6fce3f526`）。

**未做**：前端独立审查；开发服务上点一遍主路径；`QaNotices`、`ShellStatus`、设置页、`ReadFailure` 的有无提示零位移只靠代码推断，没有实测；`lab-editor`、`lab-scenes` 在低负载下的通过证据。

**docs/specs 的改动不在分支上**：9 个 Spec 文件（canon/author-ui、plot 三份、story/viewer、ui/workbench-layout、workbench/editor、workbench/notifications）里“横幅”改成“状态槽”等的补丁保存在 `.local/w00061/specs.patch`，合入时在 master 上 `git apply`（2026-12-18 对 master 2a539f650 核过能套上）。

## 下一步

开发者批准后把分支合入 master，同时 `git apply .local/w00061/specs.patch` 落 Spec；合入前补前端审查与开发服务上的点检，并在低负载下重跑 `lab-editor`、`lab-scenes`。合入后 `status` 改为 `done`。
