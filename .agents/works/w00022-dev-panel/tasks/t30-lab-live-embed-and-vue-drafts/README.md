---
schema: nbook.task/v2
taskId: t30-lab-live-embed-and-vue-drafts
status: active
updated: 2026-12-28
---

# nbdev 评审板直嵌真实 Lab 画布与 Vue 自由设计多版本体系

## 目标与范围

落地「活跃评审期淘汰静态截图、在 `nbdev` 评审板直嵌真实 Component Lab 画布、以 `Lab drafts/` 承载 Vue 自由设计与多版本协同」的统一视觉研发闭环。

合同：涉及 [`docs/specs/ui/component-lab.md`](../../../../../docs/specs/ui/component-lab.md)（`/lab?embed=1` 裸舞台与草稿区减负）、[`packages/dev-panel/docs/panel.md`](../../../../../packages/dev-panel/docs/panel.md)、[`packages/dev-panel/docs/file-formats.md`](../../../../../packages/dev-panel/docs/file-formats.md) 与 `.agents/skills/design-review/`。

## 架构审查结论与修订计划（2026-12-28 Gemini Carbon 全局审查通过）

审查报告：`.local/agent/works/w00022-dev-panel/tasks/t30-lab-live-embed-and-vue-drafts/reports/carbon-holistic-review.md`

### 四项关键架构修正（已采纳）
1. **破除 4401 沙箱 `Origin: null` 继承死锁**：保持 `4400` / `4401` / `4217` 三端口跨源隔离，为 `4401` 补 `allow-same-origin` 并收紧 CSP 仅允许本机回环出站；唤醒接口由 `4400` 经 `postMessage` 代调同源 `POST /api/lab/ensure`。
2. **否决 `/dev-proxy` 路径反代，改「控制面动态寻址 + 回环直连 + `/lab?embed=1` 轻量短路挂载」**：在 `neuro-book` `main.ts` 的 DEV 分支加 `embed=1` 短路入口（跳过 `bootWindowUi` 与 `4218` RPC，单帧模块请求从 1200+ 降至约 80，生产 `check:dist` 零泄漏）。
3. **15 GiB 宿主机 `PanelDevPool` 单活护栏**：默认单活（同板双 checkout 对比上限 2），切板先停旧再起新，10 分钟空闲休眠，`/proc/meminfo` 低内存熔断（`< 1.5 GiB` 暂缓自动拉起），绝不误杀活跃 Agent CLI 进程。
4. **唯一版本真相源 + Vue 自由设计减负 + 归档海报防腐烂**：`nbdev` 独占 `v1..vN` 版本与题表，Lab 仅无状态 `(component, scene)` 渲染；`drafts/` 升级 `./**/fixtures.ts` 支撑三代理分目录盲写、单草稿分支零冲突合并、单 dev 同屏并排点击；废除草稿未审先合入 `master`，收口由 `artifact freeze` 冻结 `_posters/` 归档海报并清草稿。

### 三期实施计划
- **Phase 1（最小真机直嵌闭环，已开工）**：`neuro-book` DEV `embed=1` 短路与 `LabEmbedStage.vue`（含 Reka Popper / Modal 防裁切托底、无刷新主题同步）+ `dev-panel` 4401 CSP 升级、`PanelDevPool`、`data-nbdev-lab` SDK 与标注透明护罩。做完即用于 `w00076` 现有三批真机验收。
- **Phase 2（Vue 自由设计体系与工作流切轨）**：`drafts/index.ts` 二级子目录扫描、`defineDraftFixture` 免 `.md` 轻量登记、更新 `component-lab.md` 与 `design-review/*` 技能簇。
- **Phase 3（历史归档海报与存量旧草稿清理）**：`nbdev artifact freeze` 自动留 `_posters/` 兜底历史回看、面板顶栏受管服务状态与一键休眠、清退 `master` 积压的 21 个已结项旧草稿目录。

## 当前状态

- 2026-12-28：Carbon 拉远整体审查通过并完成计划修订；Phase 1（`notnotype/w22-t30-phase1-lab-embed`）经独立只读安全与代码复查修复全部 10 项并终审 PASS，已按主人批准合入本地 `master`（`b8e65b800b`），重启 `nbdev-panel-neuro-book.service` 生效。
- 2026-12-28：已同步派出 Phase 2（分支 `notnotype/w22-t30-phase2-vue-drafts`），并将 `w00076` 待验三批（`t14` / `t15` / `t07`）全部搬上真机直嵌 Lab 评审板。

## 下一步

1. 跟进 Phase 2 落地、独立复查与合入；
2. 跟进 Phase 3（归档海报 `_posters/`、顶栏受管状态条与清退 `master` 积压的 21 个旧草稿）。
