# 标签右键菜单加上“用其它编辑器重新打开”实施计划

## 1. Context

- **起因**：w00056 t06 第 13 轮评审板答复（`reopen-r13 = tabmenu`，2026-11-27）：开发者决定先给产品的编辑器标签右键菜单加上“用其它编辑器重新打开”，之后官网首页原型第二幕第 5 拍“还是原文”照脚本演右键切换。
- **依据**：[`docs/specs/workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 命令表 `nbook.editor.reopen-with`、输出 39（用其它编辑器重新打开）、输出 57（标签的右键菜单）、验收场景 31。
- **目标**：文件标签的右键菜单新增“用其它编辑器重新打开”（页面标签不出现），直接作用于被右击的标签、不先激活它，与标签条右侧“⋯”里的那一项执行同一条命令（`nbook.editor.reopen-with`）。

## 2. 技术选型

无新增依赖，沿用现有 `EditorArea`、命令系统 `REOPEN_WITH_COMMAND`、`QuickPick` 与 `createEditorTabMenu`。

## 3. 关键设计

### `packages/neuro-book/src/plugins/editor/web/area.ts`

- 扩展 `EditorArea.reopenWith(editor: string, tabId?: string): ActionResult`：
  - `tabId === undefined` 时沿用当前逻辑（取 `groups.activeGroup.value` 与 `groups.activeTab()`）。
  - 给了 `tabId` 时经 `groups.find(tabId)` 定位所在 `group` 与 `tab`；不存在报 `refusal.tabClosed`，是页面标签报 `refusal.pageEditor`。
  - 守住离开/结算不变量（复用现有 `leave` 与 `changeEditor`）：
    - 若被换标签是它所在组的活动标签（`group.active === tab.id`），照旧调用 `leave(group.id, {leaving: false})`（同文件换编辑器不算离开，不触发失焦自动保存挡住文本→字节切换）。
    - 若被换标签不是它所在组的活动标签，检查本组是否已有同地址且同目标编辑器的 `twin`：`groups.setEditor` 会在有 `twin` 时激活 `twin` 并关掉当前标签；仅当 `twin !== undefined && group.active !== twin.id` 时才调用 `leave(group.id)` 结算原活动视图（防强行切走有未裁决输入或写不出的活动标签）。没有 `twin` 或 `twin` 本身就是活动标签时，不扰动活动标签。
  - 最后交 `changeEditor(tab, editor)`（其内部已处理文本/字节引用切换、最后一份文本未保存拒绝、固定态保留）。

### `packages/neuro-book/src/plugins/editor/web/commands.ts`

- `REOPEN_ARGS` 增加可选 `tabId: Type.Optional(Type.String({minLength: 1}))`（与 `TAB_ARGS` 同形），命令描述补充 `tabId` 语义。
- `[REOPEN_WITH_COMMAND]` 改为按 `tabId` 解析目标标签（复用 `targetOf(current, args)`）：
  - `tab === null`：缺省 `tabId` 时报 `refusal.noActiveFileTab`，给了 `tabId` 时报 `refusal.tabClosed`；`tab.kind === "page"` 报 `refusal.noActiveFileTab`（或 `refusal.pageEditor`，统一走文件标签检查）。
  - 带 `editor` 参数直接调 `current.reopenWith(given, tab.id)`。
  - 不带 `editor` 参数经 `sources.pick.pick(...)` 弹出候选列表（当前标签的编辑器标“当前”）。选择返回后按是否给了 `tabId` 核对目标仍在：未给 `tabId` 沿用 `current.groups.activeTab()` 检查；给了 `tabId` 经 `current.groups.find(tab.id)?.tab` 核对仍是同一个文件标签且 `editor` 未变（不要求它必须是活动标签），否则返回 `stale-target`。随后调用 `current.reopenWith(picked.id, tab.id)`。

### `packages/neuro-book/src/plugins/editor/web/tab-menu.ts`

- 新增常量 `REOPEN_WITH_KEY = "own:reopen-with"`，引入 `REOPEN_WITH_COMMAND`（`./commands`）。
- 仅对文件标签（`file(tab)`）显示，使用 `editorText("tabMenu.reopenWith")`；排在“拆分”一节与“浮动”之间（或并入“固定/拆分”之后的独立动作位——推荐紧接“固定/取消固定”一节末尾，或放在“向右拆分/向下拆分”之后、与“浮动”并列之前，保持分组清晰；本计划定为**放在“向下拆分”之后的同一组 / 或独立一节紧跟拆分**——具体放拆分之后独立一节：`关闭* | 固定 | 拆分* | 用其它编辑器重新打开 | 浮动 | 复制路径*、显示`；单测 `tab-menu.test.ts` 同步断言）。
- 点击执行 `execute(REOPEN_WITH_COMMAND, {tabId: found.tab.id})`：与 `FLOAT_KEY` 一致走命令服务，不先激活目标标签；不经命令的 `when`（按被右击的文件标签判断，符合输出 57）。

### `packages/neuro-book/src/plugins/editor/locales/` 与测试

- `zh-CN.json` / `en-US.json` 增加 `tabMenu.reopenWith`（`"用其它编辑器重新打开"` / `"Reopen Editor With"`）；同步更新 `locales.test.ts`。

## 4. Spec 与文档改动

- `docs/specs/workbench/editor.md`（在主工作区 `master` 更新）：
  - 命令表 `nbook.editor.reopen-with` 参数改为 `{editor?, tabId?}`。
  - 输出 39：补充支持作用于指定 `tabId`（缺省活动标签）；选择期间目标标签变化为 `stale-target`。
  - 输出 57：文件标签内置项补充“用其它编辑器重新打开”（与带 `tabId` 的 `nbook.editor.reopen-with` 同一个动作）。
  - 验收场景 31：补充右击非活动文件标签选“用其它编辑器重新打开”切编辑器且不激活它的断言（或新补对应项）。

## 5. 切片

1. **片 1（模型、命令、菜单与本地化）**：改 `area.ts`、`commands.ts`、`tab-menu.ts`、locales；补 `area.test.ts`（非活动标签换编辑器、跨组换编辑器、合并到 `twin` 时结算本组活动标签未裁决输入）、`tab-menu.test.ts`（菜单项排序、页面标签不含、对非活动标签执行 `reopen-with` 携带 `tabId`）、`locales.test.ts`。
   - 自跑：`bun run typecheck`、`bun test packages/neuro-book/src/plugins/editor/area.test.ts packages/neuro-book/src/plugins/editor/tab-menu.test.ts packages/neuro-book/src/plugins/editor/locales.test.ts`。
2. **片 2（e2e 与收口）**：在 `packages/neuro-book/e2e/editor-area.e2e.ts` 场景 31 补充右击非活动标签选“用其它编辑器重新打开”后弹出选择、换成源码编辑器且活动组/活动标签未被切走的用例。
   - 自跑：`bun run --cwd packages/neuro-book test:e2e -- e2e/editor-area.e2e.ts`、`bun run governance:check`、`bun run docs:check`。

## 6. 验收映射

- `workbench.editor` 输出 39（含 `tabId`）：`area.test.ts`、`commands` 行为测试、`e2e/editor-area.e2e.ts`。
- `workbench.editor` 输出 57（新增项与非活动标签作用）：`tab-menu.test.ts`、`e2e/editor-area.e2e.ts` 场景 31。

## 7. 验证

- 实施后单测：`area.test.ts`、`tab-menu.test.ts`、`locales.test.ts`、`title-actions.test.ts`。
- 合入前 e2e：仅跑 `e2e/editor-area.e2e.ts` 与 `e2e/editor-types.e2e.ts`（开工前先在起点跑一次记基线）。
- 留下的未验证边界：无（纯桌面/Web 编辑器区行为，单测与真实浏览器 e2e 全覆盖）。

## 8. 不做与风险

- **不做**：不改标签右键为二级子菜单（照输出 39 复用 QuickPick，与标题“⋯”里的动作一致）；本 Task 不改首页草稿 `drafts/w00056-t06/`（t07 合入后再在 t06 里把第二幕第 5 拍接上标签右键与选择交互）。
- **风险**：`tab-menu.test.ts` 的 `world()` 目前只注册了 `REVEAL` 与 `ACME` 两个命令；测试中执行 `own:reopen-with` 需要注册或 stub `REOPEN_WITH_COMMAND` 验证传参 `{tabId}`，并用 `editorCommands` 真实组合测试覆盖端到端选择流程。
