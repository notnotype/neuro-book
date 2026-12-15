# 分文件：作品管理工具与检查（主计划第 3 节）

切片 S4、S5 用。事实编号同主计划。

## 放在哪个插件、怎样接上 `agent.tools`

- 声明与实现都在 `nbook.projects`：`agent.tools` 的 `idPrefix` 是 `plugin`，工具 id 必须以贡献它的插件 id 开头（F1），所以 id 是 `nbook.projects.<名>`，不能由 `nbook.agent` 代为登记。
- 新文件 `src/plugins/projects/backend/agent-tools.ts`：照 canon 的写法（F2），从 `@notnotype/nb-plugin-sdk/agent` 取 `agentTool`、`TOOLS_POINT`，导出声明表 `PROJECTS_AGENT_TOOL_CONTRIBUTIONS` 与 `projectsAgentTools(services)`。
- 接进已有的服务端入口 `projects/backend/plugin.ts`：`contributions` 加这六项声明，`activate` 交回的 `contributions` 加 `[TOOLS_POINT]: projectsAgentTools(...)`。这个入口已是 `onStartup`、已依赖 `projectsKey`，并且已经向 `nbook.http` 的贡献点交实现（F4），不新增入口、不新增插件间的运行时依赖；`agent` 不在时声明只是待定。
- 依赖方向：只引 agent 的 `shared/contracts.ts`（经 SDK 路径），符合 `architecture.test.ts` 的跨插件规则（F3）；`agent` 也不需要引 projects。
- 工具实现直接用宿主能力 `projectsKey` 与入口里已有的那套包装（远程服务 `nbook.projects/projects` 的 `list`、`shelf`、`create`、`register` 背后是同一批调用），抽成入口内的共用函数，远程服务与工具各调一次，不复制规则（`create` 的规则仍是 `runtime.projects` 输出 14）。

## 六个工具

| id（服务商名） | effect | 参数 | 结果文字与 `details` |
|---|---|---|---|
| `nbook.projects.list`（`project_list`） | read | 无 | 每行一部：短名、书名、路径、是否打开；`details.items` 同书架条目 |
| `nbook.projects.info`（`project_info`） | read | `{project}` 短名或 id | 书架条目加统计快照 |
| `nbook.projects.create`（`project_create`） | write | `{name, parent?, description?, color?}` | 新作品的短名、id、路径 |
| `nbook.projects.add`（`project_add`） | write | `{path}` 绝对路径 | 登记结果；已登记的照样成功并说明 |
| `nbook.projects.check`（`project_check`） | read | `{project?, path?}` | 问题列表（下文） |
| `nbook.projects.fix`（`project_fix`） | write | `{project?, path?}` | 修掉的与剩下的 |

- 都写 `defaultForAll: true`、`external: true`、`group: "projects"`。内部 Agent 的会话工具集按 `defaultForAll` 自动带上（F6），写入的三个走内部审批；`defaultTools: false` 的 Profile（临时帮手、会话标题）不带。
- 不用 `book` 标记：`check`、`fix` 要能对没登记的目录跑（`path`），`book` 标记会让不绑书的会话必须写 `project`。目标的取法：给了 `project` 用它，给了 `path` 用它，两个都给是 `invalid-arguments`；都没给时用会话所属的书，会话没有书时报 `project-required`。命令行按主计划第 5 节的顺序补 `project`。
- `check --fix` 拆成 `fix`：声明的 `effect` 是固定值（F20），审批、`nbook tool list` 的读写标记与以后 MCP 的 `readOnlyHint` 都直接读声明。
- 失败码沿用远程服务的（`register-failed`、`invalid-parent` 等）加 `project-not-found`、`project-required`、`check-failed`，`errors` 写进声明（`agent.contributions` 输出 24）。

## 别名：`nbook project …`

`src/cli/project.ts`：每个子命令只做参数换算，然后走 `tool call` 的同一段代码（`open` 外部会话、`call`、按工具结果输出）。`project check [<引用或目录>]`：参数是已登记的短名或 id 时传 `project`，是存在的目录时传 `path`（绝对化）；`--fix` 调 `fix`。`--json` 的结果对象同 `tool call`，另加 `issues`（取自 `details`），让脚本不用解析文字。

## 检查：一份实现，在线与离线两条入口

- 问题的形状（`projects/shared/check.ts`，共用目录，纯数据与纯函数）：`{code, path, severity: "error" | "warning" | "info", message, fixable}`；`checkReport(results) -> {text, details}` 生成结果文字，有 `error` 时工具状态为 error、码 `check-failed`，命令行以 1 退出。
- 贡献点 `projects.checks`（`nbook.projects` 拥有）：声明 `{title, description?}`，实现 `{run(ctx) -> issues; fix?(ctx, issues) -> {fixed, left}}`，`ctx` 给作品根与只读文件接口；`fix` 经文件服务写。来源想记成调用它的会话（`{kind: "agent", session}`，内部、外部同一个），这要贡献者拿到会话绑定的资源视图；`ctx` 里能不能给出它没有核对（从代码推断：服务端插件直接调文件服务记为 `{kind: "system", plugin}`，事实 21），S5 开工先核对，给不出就记 system 并写进 Spec。
- 两项内置检查各自是一个后端函数：`projects/backend/check/identity.ts`（身份文件与登记）、`files/backend/check/manifests.ts`（文件夹清单：不合法、条目名、未列入、缺失，事实 44；可修的是“加入未列入项”“移除缺失条目”两种已有的清单编辑，复用 `files/backend/manifest-edit.ts`）。`nbook.files` 经贡献点交它的那一项（`files` 不引 projects 的后端，跨插件只经贡献点）。
- 在线：`check` 工具经 `projects.checks` 汇总全部贡献（含两项内置与以后剧情插件的活页夹检查），取租约后在服务端跑；`fix` 同。
- 离线（应用不在运行，`nbook project check` 收到 `no-instance` 时）：命令行在自己的进程里直接导入上面两个内置检查函数跑，用 node 的只读文件接口；插件贡献的检查不跑，逐项报 `skipped`（原因“应用没有运行”）；登记那一条要读登记表，实施时核对登记表能否在服务端不在时只读打开（插件登记表有这个先例，`runtime.cli` 输出 10），不能就这一条也报 `skipped`。命令行不在 `plugins/` 下，直接导入插件后端代码不受跨插件规则约束（F3），先例是 `skill init`（F5）。
- “只有一份实现”指每项检查的判定与修复各只有一个函数、结果文字只有一个 `checkReport`；在线与离线的差别只在“汇总哪些检查”和“文件接口是谁给的”。测试用同一个作品目录分别走在线工具与离线命令，断言两边的问题列表与文字相同。

## 测试

- S4：projects 插件测试起真实服务端内核，内部 Agent 会话调 `create`（审批询问出现）、外部调用调 `create`（不询问，来源为外部会话）；`cli.test.ts` 起真实服务端进程跑四个别名。
- S5：真实作品目录造出清单不合法、未列入、缺失三种问题：在线 `check` 与离线命令输出一致；`fix` 修掉两种可修的、剩下的照报；离线 `--fix` 得到 `no-instance`；注册一个测试插件贡献的检查，离线时它是 `skipped`。
