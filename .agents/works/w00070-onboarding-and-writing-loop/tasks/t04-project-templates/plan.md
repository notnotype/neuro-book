# t04 实施计划：作品模板系统（后端底座）

## Context

w00070 的开书引导要让用户在新建作品时选题材（空白、仙侠、奇幻、都市）或一键得到示例书《星瑕》，第三方插件也能贡献模板。前期设计会话已定：
两个贡献点拆分、初始化挂在登记之前、canon 供给 `world` 与 `sample-xingxia` 两段。本计划只做后端底座与远程合同，界面等 R2 视觉原型确认后另做。
依据：[`runtime.projects`](../../../../docs/specs/runtime/projects.md) 输出 14（新建分阶段）、26（`project_create` 与远程 `create` 同规则）。

## 技术选型

无新依赖。贡献点沿用 `projects.checks` 的写法（`shared/check.ts` 与 `backend/check/registry.ts`）；声明校验用 TypeBox；写世界用 nb-canon 的 `WorldService`（`world-host.ts`）。

## 关键设计

**宿主 `server/projects/{identity,registry}.ts`、`shared/projects.ts`**
- `ProjectCreateInput` 加可选 `initialize(path, signal)`：身份文件写完后、登记前调用，返回 `{ok:true}` 或 `{ok:false, detail}`（抛错按失败）。
- 失败或 abort：递归删除这次排他 `mkdir` 建出的作品目录（`rm -rf`），结果新增 `template-failed`（带 `detail`）；删不掉时 detail 里写明残留路径。
  这是对 `undoCreated` “只删空目录”的有意扩大：目录是本次排他新建的，初始化阶段写入的全是本次产物；登记之后绝不删除。
- 没有 `initialize` 的路径（`project_create` 以外的既有调用）行为不变。

**`plugins/projects/shared/templates.ts`**
- `projects.templates`（`implementation: "none"`，`idPrefix: "plugin"`）：声明 `{title, summary, group: novel|sample|extension, accent: {color, mood}, preview: string[], sections: [{id, options?}], initialScene?: "writing"|"world"|"plot", options?: {key: {title, kind: "text"|"boolean"|"choice", choices?, default?}}}`。文字用 `{zh-CN, en-US}` 本地化表。
- `projects.template-sections`（`implementation: "required"`）：声明 `{description}`；实现 `run(context: {root, projectId, title, options, signal}) => Promise<void>`，抛错即失败。
- `backend/templates/registry.ts`：`TemplateRegistry` 接收段实现，`available(templates)` 只列“每个 section 都有实现”的模板；`run(template, ...)` 按声明顺序串行执行各段。

**`plugins/projects/backend/plugin.ts` 与合同**
- 内置模板的声明放 `plugins/projects/shared/builtin-templates.ts`，随描述顶层登记：`blank`（无段）、`xianxia`、`fantasy`、`urban`（段 `world`，选项历法预设）、`sample-xingxia`（段 `sample-xingxia`）。
- `nbook.projects/projects` 版本 6：新方法 `templates()` 返回可用模板的展示声明；`create` 加 `template?: {id, options?}`。未知模板 `unknown-template`，选项不合 `invalid-template-options`，段未装 `template-unavailable`，初始化失败 `template-failed`。
- `project_create` 工具不接受模板（保持输出 26 的“同一套规则”：不带模板即空白）；Agent 以后要建带模板的作品另议。

**canon 的段（`plugins/canon/backend/template-sections.ts`，由服务端入口贡献）**
- `world`：临时 `createWorldHost(root)`，写项目层 settings 的历法（`<root>/.nbook/settings.json` 里 `nbook.canon/calendar`），再用 `service.editEntries` 一次编辑写入示例条目（Component 类型由内置声明登记）；`finally` 里 `stop()`。
- `sample-xingxia`：调 `server/dev/xingxia.ts` 的 `writeCanonSample`（新增 `adopt: true`：目标目录已有身份文件时不判空、不改写身份、沿用传入 `projectId`、书名不覆盖）。示例数据 JSON 改为静态导入（`nb-canon/sample`），否则打包后读不到文件。待确认：生成器放在 `server/dev` 被生产服务端入口导入，是否要搬进 canon 插件。

## Spec 与文档改动

`docs/specs/runtime/projects.md`：输出 14 追加模板阶段与 `template-failed`；新增输出 30 到 34（模板贡献点、段、可用性、选项、清理规则）；输出 18 版本 6；验收 25 到 29；失败与恢复补 `template-failed`。

## 切片

1. 宿主 `initialize` 阶段与回滚（registry 测试）。
2. 贡献点、内置声明、TemplateRegistry、远程合同 6（projects 测试）。
3. canon 两段（真实临时目录读回）。
4. Spec、CHANGELOG 不改（用户界面未交付）。
5. 块 2（主应用官方站登录底座）不在本计划：Spec 为 `runtime.account-login`，Task 记录见 t01。

## 验收映射

输出 30 到 34 → `registry.test.ts`（回滚）、`templates.test.ts`（注册表与可用性）、`projects.test.ts`（远程合同）、`canon/template-sections.test.ts`（两段读回）。

## 验证

单文件跑 `bun test`；`bun run typecheck` 与 `architecture.test`、locales 测试在负载低于 14 时跑。未验证：e2e 与界面（界面不在本片）。

## 不做与风险

不做模板选择界面、封面预设色的视觉、社区模板分发。风险：`world` 段写世界要求 canon 在服务端进程里开世界（持锁），新建期间项目未打开，锁无竞争。
