---
schema: nbook.task/v2
taskId: t05-templates-studio-ui
status: active
updated: 2026-12-18
---

# 模板建书台真实前端实装与书架空态等宽对齐

## 目标与范围

在真实 NeuroBook 书架页接入 nbook.projects v6 模板后端：落地与首次引导彻底解耦的 3 步固定尺寸模板建书台（题材/样书/插件扩展筛选、实时立体书封、模板选项、《星瑕》一键装入）并修齐真实书架空态等宽卡片。

合同：[`workbench.bookshelf`](../../../../../docs/specs/workbench/bookshelf.md) 输出 3、6、7、11 的改写与新增输出 23 到 28、验收 14 到 17；[`ui.workbench-shell`](../../../../../docs/specs/ui/workbench-shell.md) 新增输出 49 与验收 49（启动场景参数）。后端合同不变（[`runtime.projects`](../../../../../docs/specs/runtime/projects.md) 输出 30 到 34）。

执行位置：`.worktree/w00070-t05-templates-studio-ui`，分支 `feat/w00070-t05-templates-studio-ui`。

## 当前状态

2026-12-18 实装完成，待验收（未合入 master、未 push；Spec 的改动跟着分支走，同 t04）：分支 `feat/w00070-t05-templates-studio-ui`，提交 510b6eafe、8d91f523d、2f12ab925。
- 模板建书台 `TemplateStudioDialog`（三步、外框恒定 `min(1040px,…)` 乘 `min(640px,…)`）；书架所有“新建作品”入口都呼出它，页脚“快速新建空白作品…”进入原 `ProjectInfoDialog` 的新建模式；编辑信息不变。创建时服务端拒绝书名或位置：退回第二步、字段标红并聚焦。
- 空书架三张等宽卡（新建、体验样书、打开已有），模板服务列不出示例书时是两张；窄时单列。
- 示例书零表单一键装入（建书台步骤 1 的按钮与空书架的样书卡共用），书名取模板标题里括起来的部分。
- 启程方式落到工作台：新增地址参数 `scene=writing|world|agent`，工作台读一次、去掉、等场景记录读完再选场景（`workbench/web/launch-scene.ts`）。
- `shelf-page.create` 带 `template`，并处理 `unknown-template`、`template-unavailable`、`invalid-template-options`、`template-failed`。
- 验证：`bun run typecheck` 退出码 0；`bun test` 项目插件与启动场景 142 条过；vitest 项目与工作台插件 188 条过；e2e `bookshelf-templates`（4 条，新增）与 `bookshelf`、`bookshelf-stats`、`projects`、`workbench-scenes` 共 21 条过；`governance:check` 无失败；开发服务上（不减弱动效）点过一遍：三步来回、焦点、对勾淡入、外框尺寸不变、没有控制台报错。
- 已知与本 Task 无关：`src/plugins/lab/web/fixtures/index.dom.test.ts` 的“每个可挂载组件都登记了场景”在 master 上就因 canon 的 StoryBeat 一批组件报红，本 Task 的组件不在其中。Lab 新场景（`TemplateStudioDialog`、`ShelfCards` 的 `empty-*`）只过了类型检查，没在 Lab 里渲染过。
- 真机截图（`evidences/`，WebP）：浅色与暗色各一套的 `shelf-empty-*`（空书架三卡）、`studio-step1-*`、`studio-step2-*`、`studio-step2-location-*`、`studio-step3-*`；浅色另有窄屏的 `shelf-empty-narrow-light`、`studio-step2-narrow-light`、`studio-step3-narrow-light` 与一键装入成功后的 `sample-installed-light`。

## 本轮的取舍（按“待确认默认追认”处理，开发者有异议再改）

1. **不做横排与竖排书脊切换。** 身份文件与 `update` 都没有封面版式字段，只做预览会让开关建完即丢，是假入口；要做需扩 `runtime.projects`（身份文件加字段、`update` 与 `shelf` 带出、`BookCover` 读它）。已在 Spec 输出 26 与组件文档里写明不提供。
2. **色板六档**：模板预设色加作品色板前五档，外加“自定义…”；与输出 5 的八色保持“同一组颜色”（取自它），但建书台不是八档。缺省沿用预设色（提交 `color: null`，服务端已写），只有改成别的颜色才在建好后追加一次 `update`。
3. **内置模板没有声明选项**，原型里的“历法体系/境界体系”下拉在真实 schema 里不存在：选项区按 `text`、`boolean`、`choice` 三种通用渲染，Lab 与组件测试用一个扩展模板覆盖；内置模板没有选项区。
4. **plot 起始场景**：内置场景只有写作、设定、Agent 三个，`plot` 回落到写作景。
5. 示例书一键装入的书名取自模板标题（“示例书《星瑕》”取“星瑕”），不另写常量；已装过一次再装时发通知“同名目录已存在”。

## 下一步

1. 开发者验收截图；确认第 1 条是否要扩后端做书脊版式。
2. 应用首次引导与 OIDC 登录 UI 单独成 Task（本 Task 不含）。
