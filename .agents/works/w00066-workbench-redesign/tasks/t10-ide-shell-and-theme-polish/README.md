---
schema: nbook.task/v2
taskId: t10-ide-shell-and-theme-polish
status: done
updated: 2026-12-18
---

# IDE 模式外壳与主题外观整体重构（去四层顶栏 + 纸墨主题质感 + 面板/剧情视觉统一）

## 目标与范围

在合入新版主工作台（t05）与剧情系统二版（w00039+t64）的真实 `master` 基线上，整体重构 NeuroBook IDE 模式外壳、四套内置纸墨主题质感、顶栏/侧栏层级与剧情面板视觉，消除后台表单/白盒子列表感与 AI 模板装饰特征。设计蓝图见 [blueprint.md](blueprint.md)。

合同：沿用既有工作台、编辑器、主题皮肤与剧情载体 Spec，不破坏公开契约，同步更新受影响组件伴生 `.md` 与 E2E 断言。

## 交付内容

1. **Slice 1（四套纸墨主题、暗色 Tab 槽修正、去左粗条与中文斜体）**：`579f40a61`
   - 落地宣纸白（`nbook` light）、纸墨夜（`nbook` dark）、素笺暖（`eye-sepia`）、月影灰（`moon-gray`）四套内置纸墨主题三阶明度配色（案台 `--bg-main` → 侧栏器物 `--bg-sidebar` → 稿纸 `--panel-surface`）与启动缩略图。
   - 修正 `--editor-tabs-surface` 暗色槽位方向反转；清除 `nb-markdown` 引文左侧粗边框与中文 `italic`（强调与引文改用楷体 `--font-emphasis`）。
2. **Slice 2（三阶纸墨材质分层、2 层 70px 极简顶栏与 `Aa` 融合工具栏开关）**：`36ea5e5b6`
   - 工作台工具侧栏消费 `--shell-tool-surface`，编辑区稿纸独享 `--panel-surface` 与 `--shell-editor-shadow`；Markdown 默认收起固定格式工具栏与面包屑维持 2 层 70px 极简顶栏，由 Tab 栏右端 `Aa` 按钮按需展开单行融合条。
3. **Slice 3（剧情大画布单层 44px 融合顶栏、幽灵变量修复与拍卡去左粗条）**：`fc9fa91ea`
   - `PlotCanvasOverlay` 单视图浮层融合为 44px 单层顶栏，双视图对照启用 34px 透明轻条；因果网与章节编排拍卡去除左缘 3px 粗色条，改用标题行左侧 6px 轻色点。
4. **Slice 4（本章小抄无框纸墨重构并接入 W-3 此刻舞台态势）**：`01f0e34c4`
   - `ChapterCheatView` 改为无白盒发丝分层，新增「此刻舞台态势」真实拉取 `secrets` 呈现误信原句（楷体 `--font-emphasis`）与保密红线。
5. **终审去 AI 味修复与 ff-only 收口**：`53f6d99d7`、`20928c7de`、`22f53e34a`、合并 `master`（`ee109104e`、`d97dde3a4` 及同步 `22df35a59`）
   - 彻底去除 `EditorTabBar.vue` 活动 Tab 顶部彩色 `box-shadow` 装饰条，纯靠稿纸底色与正文区自然衔接；同步补齐 `editor-area.e2e.ts` 无顶部装饰条回归断言与 `editor.title` 剧情按钮断言。
   - 修净 `ChapterCheatView` 动词按钮文案（`查看谁知道什么`）、24px 可点高、灰度可辨状态形变（实心圆/空心圈/菱形+文字）与焦点环；`PlotCanvasOverlay` 退场改消费 `--ease-dialog-leave`、减弱动效保留 `--motion-fast` 淡入淡出、减弱透明/高对比关模糊及 390px 窄屏回退；`StoryBeatArrangeCard` 对称行选中框；清零 `plot` 拍卡组件 10 处未声明 CSS 变量；下调 `WorkbenchSurface` 右栏下角场景透明度至 `0.36` 守住书房亮色 4.5:1 对比度。
   - 与最新 `master`（含 `w00061` 退役 `Banner`、`w00047/t01`、`w00070/t01+t04+t05`）干净合入，`EditorGroup.vue` 同时保留 `w00061` 底部零位移状态条与 `t10` 2 层 70px 极简顶栏及 `Aa` 开关。

## `ui-development` 10 项固定检查结论

1. 说明文字：**过**（删除 `ChapterCheatView` 冗余副标题 `stageSubtitle`，界面仅保留动作与状态）
2. 文案：**过**（按钮写动作，如 `查看谁知道什么`，与既有目录一致）
3. 动效清单：**过**（同步更新伴生 `.md`，退场消费 `--ease-dialog-leave`，零硬编码时长、零 `transition-all`）
4. 动效行为：**过**（可折返 `transition`、过渡期不停用控件、高频操作无位移、首次挂载无入场位移）
5. 反馈：**过**（点击即时反馈、无抢焦点、异步进度保留 `role="status"` 与 `aria-busy`）
6. 确认与通知：**不适用**（未新增确认框或成功通知）
7. 分组：**过**（组内近/组间远、标题贴本组、单区域最多一个主按钮、行选中框对称）
8. 可点区域：**过**（`Aa` 与 `查看谁知道什么` 实测高度均为 24px）
9. 可达性：**过**（全内置主题与书房明暗对比度 ≥ 4.5:1、状态不只靠颜色、焦点环完整、减弱动效与减弱透明降级生效、390px 窄屏实测 `scrollWidth = 390` 无水平溢出）
10. 四态：**过**（四态齐备，空态含动作入口，计数与序号均使用 `tabular-nums`）

## 验证门禁记录

- `packages/nb-ui`：`typecheck` 过；`vitest` 59/59 文件、741/741 用例过
- `packages/neuro-book` 三段 `typecheck`（`tsconfig.json` / `tsconfig.web.json` / `tsconfig.browser-test.json`）：合入最新 `master` 后复验全过
- `bun run governance:check --since master`：0 failure / 0 warning；`bun run docs:check`：本分支改动 0 failure / 0 warning（全仓仅有 1 条来自 `master` 基线 `w00070/t01` 的 `docs/specs/runtime/account-login.md` Smoke 链接失败，不在本任务范围）
- `bun run --cwd packages/neuro-book build`、`build:e2e`、`check:dist`：合入最新 `master` 后复验全过
- `nb-markdown` 全量测试、受影响 Bun 测试及 DOM 测试（含 `EditorTabBar.dom.test.ts`、`EditorGroup.dom.test.ts`、`style-tokens.dom.test.ts`、`builtin-colorways-contrast.dom.test.ts` 9/9、`ide-carriers.dom.test.ts` 4/4）：合入最新 `master` 后复验全过
- 单进程串行 E2E：`editor-area.e2e.ts` 55/55（合入最新 `master` 后复验全绿）、`themes.e2e.ts` 30/30、`workbench-shell.e2e.ts` 18/18、`plot-ide-carriers.e2e.ts` 1/1
- 真机 1280×800 2× DPR 目检：宣纸白与纸墨夜下活动 Tab `boxShadow: "none"`、`borderTopWidth: "0px"`，顶部无任何彩色横条且明暗层次自然清晰。
