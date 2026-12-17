---
schema: nbook.task/v2
taskId: t07-r11b-paper-islands-ui
status: planned
updated: 2026-12-17
---

# 前端升级：落地 R11-B 悬浮画框双岛 × 居中灵动岛真实 Vue 3 界面

## 目标与范围

按主人 R11 定案将 packages/cosmos 真实 Vue 3 前端升级为悬浮画框双岛（20/22px 全圆角）+ 居中灵动药丸控制岛 + 原地锚定侧栏展开收起 + 岛间胶囊拖拽，保留全部后端真数据联动并刷新 4600

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-17 已完成 `packages/cosmos` 真实 Vue 3 前端升级（`16771739b`），按主人 R11 拍板落地 **R11-B「悬浮画框双岛 × 居中灵动岛」** 并吸收 R11-A 卡片独立柔浮呼吸感与 R11-C 右侧轻盈伴读抽屉：

- **外框呼吸缝隙与四角真圆角双浮岛**：`#EBE8E1`（昼）/ `#0D0E11`（夜）`10px` 外框包裹左侧 `20px` 全圆角导航浮岛（`#F6F4EE` / `#14171E`）与右侧 `22px` 全圆角主画廊浮岛（`#FDFCFA` / `#171B24`，`overflow: hidden`），两岛间留 `10px` 呼吸缝隙与居中柔和胶囊拖拽把手。
- **居中悬浮灵动药丸控制岛**：移除满宽顶栏，改为主画廊内部粘性居中的磨砂灵动药丸（频道切换胶囊、`/` 快捷即时搜索与清空、Watchdog 活体信号胶囊、一键滑出的右侧伴读浮岛、研究 Bot 抽屉按钮、昼夜切换）。
- **原地锚定侧栏展开/收起与拖拽锁**：收起态锁死 `56px` 不可拖拽或键盘拉开；展开态默认 `228px` 并支持 `196–320px` 顺滑拖拽且记住宽度；展开/收起切换按钮视口坐标差实测 `topDiff = 0px, leftDiff = 0px`。
- **92vw 大圆角精读浮岛**：`min(92vw, 1280px)`、`24px` 全圆角、源卡片 FLIP 展开/收回、阅读进度卡片内嵌左侧独立纸墨目录顶部（零顶边圆角进度线）、零硬横线、零评论区、底部居中磨砂胶囊，完整保留 `cosmos.media` 真图及全部后端插件路由与组件同名 `.md` 契约。

### 验收证据

- **随机端口 Playwright 全检（`1440×900` 与 `1180×800`，读图核验 7 张实拍截图）**：
  - 左岛圆角 `20px` / 右岛圆角 `22px`（`overflow: hidden`，左上角 0 直角穿帮）；精读浮岛 `1280px`、`24px` 圆角、0 `<hr>`、0 评论区；
  - 切换按钮锚定：`collapsed (20, 67)` → `expanded (20, 67)`，`topDiff = 0px, leftDiff = 0px`；
  - 收起态拖拽维持 `56px`（`aria-disabled="true"`）；展开态 `228px` 拖拽至 `276px`；
  - 灵动岛对称居中（`1440px` 左右边距各 `333.4px`、`1180px` 展开侧栏下 `687px / 874px` 不溢出），0px 水平溢出、0 处非对称左/上装饰边框、0 console/page/网络错误。
- **门禁**：`bun run governance:check`（0/0）、`bun run docs:check`（0/0）、`cosmos typecheck` / `test`（含 34/34 Vitest DOM 与全量 Bun 测试）/ `build`、`bun run test:affected --package cosmos --with-consumers --package scripts` 全部通过。

## 下一步

已合入本地 `master` 并重建重启 `cosmos-live-preview-1`（`http://127.0.0.1:4600/`）。
