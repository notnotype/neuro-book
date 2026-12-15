# 分文件：作品管理工具与检查（主计划第 3 节）

切片 S4、S5 用。事实编号同主计划。

## 放在哪个插件、怎样接上 `agent.tools`

- 声明与实现都在 `nbook.projects`：`agent.tools` 的 `idPrefix` 是 `plugin`，工具 id 必须以贡献它的插件 id 开头（F1）。
- 新文件 `src/plugins/projects/backend/agent-tools.ts`：照 canon 的写法（F2），从 `@notnotype/nb-plugin-sdk/agent` 取 `agentTool`、`TOOLS_POINT`，导出声明表 `PROJECTS_AGENT_TOOL_CONTRIBUTIONS` 与 `projectsAgentTools(services)`。
- 接进已有的服务端入口 `projects/backend/plugin.ts`（F4）：`contributions` 加六项声明，`activate` 交回 `[TOOLS_POINT]: projectsAgentTools(...)`。不新增入口与插件间的运行时依赖；`agent` 不在时声明只是待定。只引 agent 的 `shared/contracts.ts`（经 SDK 路径，F3）。
- 工具实现与远程服务 `nbook.projects/projects` 的 `list`、`shelf`、`create`、`register` 共用入口内的同一批函数，不复制规则（`create` 的规则仍是 `runtime.projects` 输出 14）。

## 六个工具

| id（服务商名） | effect | 参数 | 进哪些 Profile | 判定对象（`subjects`） |
|---|---|---|---|---|
| `nbook.projects.list`（`project_list`） | read | 无 | `defaultForAll` | 无 |
| `nbook.projects.info`（`project_info`） | read | `{project}` | `defaultForAll` | `{kind: "project"}` |
| `nbook.projects.check`（`project_check`） | read | `{project?}` | `defaultForAll` | `{kind: "project"}` |
| `nbook.projects.create`（`project_create`） | write | `{name, parent?, description?, color?}` | 主创的 `optional` | 无（新建，没有既有对象） |
| `nbook.projects.add`（`project_add`） | write | `{path}` 绝对路径 | 主创的 `optional` | 写的 `path` 对象（磁盘路径原样比对，G17） |
| `nbook.projects.fix`（`project_fix`） | write | `{project?}` | 主创的 `optional` | `{kind: "project"}` |

- **为什么写工具不 `defaultForAll`**（处理 6）：`defaultForAll` 会把工具放进每个 Profile 的会话（F6），含用户自建的 Profile、子代理与 bot；`add` 把任意目录登记成书，等于把它交给 Agent 的文件工具，后果是权限范围扩张，`write` 一档表达不出。所以只读的给所有 Profile，写入的三个只加进 `MAIN_PROFILE_TOOLS.optional`（G17）；别的 Profile 要用自己在工具表里写。`external: true` 六个都写，对外开放与 `defaultForAll` 无关。
- **判定对象**：`project` 参数照 canon 的 `bookSubjects` 交 `{kind: "project", value}`（G17），用户写的“拒绝改某本书”规则因此挡得住 `fix`；`add` 的 `path` 交写的 `path` 对象，“拒绝某目录”的规则挡得住。
- 不用 `book` 标记：作品管理工具要能在不绑书的会话里用（`list`、`create`、`add` 本来就不针对一本书）。目标的取法：给了 `project` 用它；没给时用会话所属的书，会话没有书时报 `project-required`。工具不接未登记的目录（处理 7）：没登记的目录没有项目 id、项目实例与方案地址。命令行按主计划第 5 节的顺序补 `project`。
- `check` 与 `fix` 分开：声明的 `effect` 是固定值（F20），审批、`tool list` 的读写标记与以后 MCP 的 `readOnlyHint` 直接读声明。
- 失败码沿用远程服务的（`register-failed`、`invalid-parent` 等）加 `project-not-found`、`project-required`、`check-failed`，`errors` 写进声明（`agent.contributions` 输出 24）。

## 别名：`nbook project …`

`src/cli/project.ts`：每个子命令只做参数换算，然后走 `tool call` 的同一段代码（`open` 外部会话、带调用号的 `call`、按工具结果输出）。`project check [<引用或目录>]`：参数是已登记的短名或 id、或已登记作品里的目录时传 `project` 走工具；是存在但未登记的目录时不经工具，走下文的离线路径（命令行进程内检查，应用在不在运行都一样）；`--fix` 调 `fix`，参数是未登记的目录时命令行直接以 2 退出、码 `usage`，说明“只能修已登记的作品，先 `nbook project add`”。`--json` 的结果对象同 `tool call`，另加 `issues`（取自 `details`）。

## 检查：一份实现，在线与离线两条入口

- **问题的形状**（`projects/shared/check.ts`，纯数据与纯函数）：`{code, path, severity: "error" | "warning" | "info", message, fixable}`；`checkReport(results) -> {text, details}` 生成结果文字，有 `error` 时工具状态为 error、码 `check-failed`，命令行以 1 退出。
- **贡献点 `projects.checks`**（`nbook.projects` 拥有）：声明 `{title, description?}`，实现 `{run(ctx) -> issues; fix?(ctx, issues) -> {fixed, left}}`。`run` 的 `ctx` 给根目录的磁盘路径与一个只读文件接口（node 的 `fs/promises` 读、列目录、`stat`，不给写）。`fix` 的 `ctx` 另给 `files`：就是作品管理工具实现收到的 `services.resources.call(callCtx)`，按会话绑定、盖 `{agent: {session, entry}}`（G14），地址写成 `projects://<作品 id>/…`。只有 `nbook.agent` 能注明代表哪个会话（G14），所以检查的贡献者不自己去拿文件服务，只用交进来的这个。
- **检查只读、不经文件服务**（处理 7）：`check` 在线与离线都用上面的只读接口按磁盘读，只读不需要项目实例的单写者。在线（工具，已登记的作品）时取租约、汇总全部贡献（两项内置与以后剧情插件的活页夹检查）。离线路径（命令行进程内）：应用没有运行时的 `project check`，以及目标是未登记目录时（应用在不在运行都走这里）；直接导入两项内置检查（先例 F5，`src/cli/` 不受跨插件规则约束，F3），插件贡献的逐项报 `skipped`（原因“应用没有运行”或“目录没有登记”）；登记那一条读登记表，实施时核对登记表能否在服务端不在时只读打开（插件登记表有先例，`runtime.cli` 输出 10），不能就这一条也报 `skipped`。
- **修复只在线、只对已登记的作品**：`fix` 取作品的租约，在服务端先跑一遍检查，再按贡献逐个调 `fix`，写入经会话绑定的资源接口交给这本书的项目实例（单写者与变更事件照旧）。来源因此是调用它的会话（内部会话或外部会话），与决定 5 一致。离线 `--fix` 得 `no-instance`。
- **两项内置检查**：`projects/backend/check/identity.ts`（身份文件与登记）、`files/backend/check/manifests.ts`（文件夹清单：不合法、条目名、未列入、缺失，事实 44；可修的是“加入未列入项”“移除缺失条目”，复用 `files/backend/manifest-edit.ts` 的编辑，写入换成交进来的 `files`）。`nbook.files` 经贡献点交它那一项。
- “一份实现”指每项检查的判定与修复各只有一个函数、结果文字只有一个 `checkReport`；在线与离线的差别只在“汇总哪些检查”。在线与离线读的都是磁盘，同一静止目录上结果相同；目录正被改着时两次读到的可以不同，不是缺陷。

## 测试

- S4：projects 插件测试起真实服务端内核：主创会话调 `create`（审批询问出现）；用户自建、未写工具表的 Profile 的会话里没有 `create`、有 `list`；外部调用调 `create`（不询问，来源为外部会话）；`cli.test.ts` 起真实服务端进程跑四个别名。
- S5：真实作品目录造出清单不合法、未列入、缺失三种问题：在线 `check` 与离线命令输出一致；应用在运行时对未登记目录 `nbook project check <目录>` 走进程内检查、插件检查 `skipped`；`fix` 修掉两种可修的、剩下的照报，写入的来源是调用的会话；用户规则拒绝这本书时 `fix` 被拒；离线 `--fix` 得 `no-instance`；对未登记目录 `--fix` 得 `usage`；测试插件贡献的检查离线时是 `skipped`。
