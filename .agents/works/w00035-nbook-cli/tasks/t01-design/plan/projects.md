# 分文件：作品管理工具与检查（主计划第 3 节）

切片 S4、S5 用。事实编号同主计划。

## 放在哪个插件、怎样接上 `agent.tools`

- 声明与实现都在 `nbook.projects`：`agent.tools` 的 `idPrefix` 是 `plugin`，工具 id 必须以贡献它的插件 id 开头（F1）。
- 新文件 `src/plugins/projects/backend/agent-tools.ts`：照 canon 的写法（F2），从 `@notnotype/nb-plugin-sdk/agent` 取 `agentTool`、`TOOLS_POINT`，导出声明表 `PROJECTS_AGENT_TOOL_CONTRIBUTIONS` 与 `projectsAgentTools(services)`。
- 接进已有的服务端入口 `projects/backend/plugin.ts`（F4）：`contributions` 加六项声明，`activate` 交回 `[TOOLS_POINT]: projectsAgentTools(...)`。不新增入口与插件间的运行时依赖；只引 agent 的 `shared/contracts.ts`（经 SDK 路径，F3）。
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

- **为什么写工具不 `defaultForAll`**：`defaultForAll` 会把工具放进每个 Profile 的会话（F6），含用户自建的 Profile、子代理与 bot；`add` 把任意目录登记成书，等于把它交给 Agent 的文件工具。所以只读的给所有 Profile，写入的三个只加进 `MAIN_PROFILE_TOOLS.optional`（G17）。`external: true` 六个都写。外部会话的 Profile 声明了 `defaultTools: false`（分文件 external），拿不到这三个 `defaultForAll` 的只读工具，外部只经 `call` 用它们。
- **并发**：三个写工具不写 `concurrency`，按 `exclusive`（H6）；外部会话上由会话锁排队（分文件 external 第 8 步）。
- **重发**：`add` 按真实路径幂等，`create` 重发得 `exists`，`fix` 修完再跑只剩修不了的项（H8）；`exists` 的结果文字写“目录已存在，可能是上一次同样的调用已经建好，先 `project list` 核对”。这三个满足 `external` 的声明义务（分文件 external）。
- **判定对象**：`project` 参数照 canon 的 `bookSubjects` 交 `{kind: "project", value}`（G17），内部会话里用户写的“拒绝改某本书”规则挡得住 `fix`；`add` 的 `path` 交写的 `path` 对象。外部调用不经规则链（决定 9），这两条对 `nbook project fix`、`add` 不起作用，记已知缺口（审查第 2 轮第 8 条）。
- 不用 `book` 标记：作品管理工具要能在不绑书的会话里用。目标的取法：给了 `project` 用它；没给时用会话所属的书；会话没有书时报 `project-required`。
- `check` 与 `fix` 分开：声明的 `effect` 是固定值（F20）。
- 失败码沿用远程服务的（`register-failed`、`invalid-parent`、`exists` 等）加 `project-not-found`、`project-required`、`check-failed`，`errors` 写进声明（`agent.contributions` 输出 24）。

## `project` 参数的解析：服务端判（审查第 2 轮第 8 条）

- `project` 接项目引用（id、短名，`runtime.projects` 的“项目引用”）或绝对路径。解析是一个纯函数 `findProject(records, ref)`，放 `src/server/projects/find.ts`（与登记表同目录，命令行离线也导入它，F3）：先按引用比（同 `resolve`，H10）；不是引用而是路径时，用登记时的同一个函数（`checkProjectDirectory`）取真实路径，再与登记路径逐字比，找相等或按路径段包含它的那一项（登记也是逐字比，H17）。**作品里的子目录就是这本作品**：`info`、`check`、`fix` 的范围总是整本书，在线、离线一样。
- 工具在服务端解析，命令行不自己判“已登记”：符号链接、末尾分隔符、8.3 短名都先经真实路径展开，与登记时同一套（Windows 上的大小写是否由真实路径统一，S4 在 Windows 验收核对）。
- 都找不到得 `project-not-found`。

## 别名：`nbook project …`

`src/cli/project.ts`：每个子命令只做参数换算（相对路径转成绝对路径），然后走 `tool call` 的同一段代码。`project check [<引用或目录>]`：

- 应用在运行：把参数原样交 `project_check`。得 `project-not-found` 而参数是一个存在的目录时，改走进程内检查这个目录（未登记，插件检查 `skipped`，原因“目录没有登记”）。
- 应用没在运行：只读打开登记表（H10：整体替换写入，读不加锁），用同一个 `findProject` 解析：找到就进程内检查整本书，找不到而参数是目录就检查这个目录；插件检查都是 `skipped`（原因“应用没有运行”）。
- `--fix` 调 `fix`；参数是未登记的目录时以 1 退出、码 `project-not-found`，说明“只能修已登记的作品，先 `nbook project add`”；应用没在运行时得 `no-instance`。
- `--json` 的结果对象同 `tool call`，另加 `issues`（取自 `details`）。

## 检查：一份实现，在线与离线两条入口

- **问题的形状**（`projects/shared/check.ts`，纯数据与纯函数）：`{code, path, severity: "error" | "warning" | "info", message, fixable}`；`checkReport(results) -> {text, details}` 生成结果文字，有 `error` 时工具状态为 error、码 `check-failed`，命令行以 1 退出。
- **贡献点 `projects.checks`**（`nbook.projects` 拥有）：声明 `{title, description?}`，实现 `{run(ctx) -> issues; fix?(ctx, issues) -> {fixed, left}}`。`run` 的 `ctx` 给根目录的磁盘路径与一个只读文件接口（读、列目录、`stat`，不给写）。`fix` 的 `ctx` 另给 `files`：就是作品管理工具实现收到的 `services.resources.call(callCtx)`，按会话绑定、盖 `{agent: {session, entry}}`（G14），地址写成 `projects://<作品 id>/…`。检查的贡献者不自己去拿文件服务，只用交进来的这个。
- **检查只读、不经文件服务**：`check` 在线与离线都按磁盘读。在线（工具，已登记的作品）时取租约、汇总全部贡献（两项内置与以后剧情插件的活页夹检查）。离线路径（命令行进程内）直接导入两项内置检查（先例 F5），登记那一条读登记表（H10）。
- **修复只在线、只对已登记的作品**：`fix` 取作品的租约，在服务端先跑一遍检查，再按贡献逐个调 `fix`，写入经会话绑定的资源接口交给这本书的项目实例。来源因此是调用它的会话（内部会话或外部会话）。
- **两项内置检查**：`projects/backend/check/identity.ts`（身份文件与登记）、`files/backend/check/manifests.ts`（文件夹清单：不合法、条目名、未列入、缺失，事实 44；可修的是“加入未列入项”“移除缺失条目”，复用 `files/backend/manifest-edit.ts` 的编辑，写入换成交进来的 `files`）。`nbook.files` 经贡献点交它那一项。
- “一份实现”指每项检查的判定与修复各只有一个函数、结果文字只有一个 `checkReport`；在线与离线的差别只在“汇总哪些检查”。同一静止目录上两边结果相同。

## 测试

- S4：projects 插件测试起真实服务端内核：主创会话调 `create`（审批询问出现）；用户自建、未写工具表的 Profile 的会话里没有 `create`、有 `list`；外部调用调 `create`（不询问，来源为外部会话），同一调用号再发得 `exists`、只有一本；`add` 同一目录两次得同一项；`findProject` 的单测：id、短名、登记路径、子目录、符号链接与末尾分隔符、未登记；`cli.test.ts` 起真实服务端进程跑四个别名。
- S5：真实作品目录造出清单不合法、未列入、缺失三种问题：在线 `check` 与离线命令输出一致；参数是作品子目录时在线、离线都查整本；应用在运行时对未登记目录 `nbook project check <目录>` 走进程内检查、插件检查 `skipped`；`fix` 修掉两种可修的、剩下的照报，写入的来源是调用的会话，再跑一次 `fix` 没有新写入；内部会话里用户规则拒绝这本书时 `fix` 被拒；离线 `--fix` 得 `no-instance`；对未登记目录 `--fix` 得 `project-not-found`；测试插件贡献的检查离线时是 `skipped`。
