---
schema: nbook.task/v2
taskId: t01-deprecate-and-migrate-banner
status: planned
updated: 2026-12-07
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

2026-12-07 经 nbdev 新建（`planned`），尚未开工；`Banner.md` 退役标注与 `ui-development-spec.md` 第 8 节自检条已先行落库。

## 下一步

开工时复核最新 `<Banner>` 引用清单，按包制定迁移 `plan.md`（先迁调用方并跑通各包测试与 Lab 零位移对照，最后移除 `nb-ui` 的 `Banner` 组件与导出）。
