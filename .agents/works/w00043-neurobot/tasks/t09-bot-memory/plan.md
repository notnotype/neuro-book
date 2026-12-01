# t09 计划：bot 的人设与记忆

起草基于 master `1672b0933`，2026-12-01 按开发者的三条决定修订、以 master `b10436139` 为底重合（`agent/conversation.md` 带上了 t22 的改动）；同日第二次修订：开发者改定 bot 目录不在本 Task 搬（统一迁移另建 t27），去掉 S0，`bots/bots.md` 以 master `a737938d9` 为底重合（带上 t21 后来的合同版本 4、名字规则与已知限制）。Spec 草稿在 `/tmp/w00043-t09/spec/`（相对路径同仓库），落到 master 前先 diff。

## 1. Context

- **要解决的问题**：bot 建出来时目录里已有 `persona.md` 与 `memory/`（t06，[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 5），但人设从没进过提示词（`bots/backend/profile.ts:1-3` 的注释与 [`bots/view.md`](../../../../../docs/specs/bots/view.md) 的“人设不进提示词（另做）”），bot 也没有地方可写的记忆：`bots://` 没登记、`bot://` 不存在，主对话写记忆只能写 `session://`。
- **依据**：[提案](../../../../../docs/proposals/neurobot.md)第四节第 9、10、13 小节与 2026-11-30 的决策记录；本 Task README 的决定（资源管理器加编辑器取代只读查看；`/reload`、`/clear` 归 t22；目录已由 t06 建好；2026-12-01 的决定，见下）。新建 [`bots/memory.md`](../../../../../docs/specs/bots/memory.md)（planned），并改 `agent/resources.md`（输出 22）、`agent/permissions.md`（输出 26 的表、验收 19）、`workspace/resources.md`、`workbench/files-explorer.md`（验收 38）、`agent/conversation.md`（输出 58）、`bots/bots.md`（不承诺一行、输出 3）、`bots/view.md`。
- **开发者 2026-12-01 的决定**：
  1. bot 目录不在本 Task 搬，照旧在 `<状态根>/user/bots/`。起草时三问的第 1 条先按推荐定为“搬到 `<状态根>/bots/`、启动时迁移一次”；看设计要点时开发者定下兼容旧设计的搬迁代码不进业务代码（要么不兼容，要么统一做迁移脚本），选了统一的迁移脚本，另建 [t27](../t27-state-migrations/README.md)，bot 目录搬迁作为它的第一个迁移。所以在 t27 之前 `user://bots/<bot id>/…` 与 `bots://<bot id>/…` 是同一批文件的两个地址，写进 `bots/memory.md` 的已知限制并链到 t27（后果见“不做与风险”）。本 Task 的其余设计（`bots://` 与 `bot://`、写授权、常驻注入与 32 KiB、星璃不带种子）不变。
  2. 星璃的预设 t09 不带记忆种子（`bots.md` 输出 2 不变），等 w00050 定稿人设时一起定；开发者本机已有的 `lyra` 手工把实验记忆拷进 `memory/`（`profile://` 改 `bot://`），写进交付说明。测试用自己的 fixture。
  3. 常驻部分上限 32 KiB（同规则文件 `user://AGENTS.md` 的开场上限）。
- **已合入的依赖**：w00058 t01（挂载方案进浏览器：`nbook.files/schemes`、资源管理器的挂载方案根、编辑器打开挂载方案地址）；t13（自有目录 `layout.own`，实现已在 `agent/backend/resources.ts:149-163`，Spec 待晋升）；t06（bot 目录、主对话 id `bot-<bot id>` 在 `bots/shared/contracts.ts:24`）。
- **进行中的相邻工作**：t22（`opening()` 加 `reloaded`、`contextCleared` 两个处理函数，[`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 输出 30、runtime 输出 131–134）；t21（“Bot”页，改 `bots/backend/plugin.ts` 的激活与返回值、`create.ts` 的启动收拾；“人设与记忆”一组依赖本 Task 的 `bots://`）。
- **w00050 t04 的三项怎样覆盖**：记忆初始化 = 预设的 `memorySeed`（t06 已有机制；星璃这次不带种子，决定 2）；写记忆不问 = `bot://` 进自有目录（本计划 S1、S2）；frontmatter 常驻 = 本计划 S3。t04 的“重置/恢复初始记忆”属提案路线第 2 条，不做。
- **约束**：只用 `opening()` 进开场（t22 给本 Task 的约束），这样 `/reload`、`/clear` 不用另接；碰权限与资源登记的切片按高风险后端审查（快速审查：Opus 先审、omp `@review` 后台）。

### 依赖的机制（读实现核实过）

| 方案依赖的事 | 依据 |
|---|---|
| 会话上下文里一直有会话头的 `owner`（含建会话那一刻） | `nb-harness/src/kernel/session/session.ts:143-149` |
| 内核资源接口 `resolve` 交回改写后的全局地址，改写走宿主的 `expand` | `agent/backend/agent.ts:275`、`agent/backend/resources.ts:26-35`；agent/resources 输出 9 |
| `opening()` 在 `sessionCreated`、`compaction` 调 `load`，存 path 片，`load` 只拿到 `{initial, resources, read, signal}`（没有会话） | `nb-harness/src/kernel/helpers/opening.ts:9-24`、`kernel/api/helpers.ts:33-38` |
| 建会话、压缩之后的反应在下一次请求之前写完 | extensions 输出 14 |
| 工具拦截能改结果：`intercept.tool(call, next, ctx)`，`ctx.resources` 可用 | `nb-harness/src/kernel/api/extension.ts:79-85`、`api/ctx.ts:79-87` |
| 挂载方案对地址与真实路径各授权一次；经链接出挂载点时 `resolve` 失败，读不到 | `files/backend/mounted.ts:472-484`、`:566-577`、`:982-994` |
| 方案登记只收内置插件（id 以 `nbook.` 开头） | `files/backend/registry.ts:18`、`:84` |
| `write` 的结果带 `details.files: [{address, status}]`（全局地址） | `nb-harness/src/kit/tools/write.ts:41-49` |
| 自有目录：根或例外展开不了时整个会话没有自有目录 | host-kit 输出 10（Spec 第 93 行） |
| 浏览器的对话侧知道当前会话的归属（`current.owner`） | `agent/web/session-host.ts:1139`、`:2202` |
| 声明式贡献点的读法（两个插件同名都不生效） | `agent/backend/eval/objects.ts:43-61` |
| bot 目录的容器 `<状态根>/user/bots` 在激活里算一次，传给 `BotService` 与头像路由；S2 的方案用同一个 | `bots/backend/plugin.ts:81-82`、`:94` |
| 挂载方案每次打开都核对容器是真实目录，链接得 `root-gone` | `files/backend/mounted.ts:664-666` |

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| frontmatter 切分 | `@notnotype/nb-markdown/language` 导出现成的 `splitFrontmatter`（`nb-markdown/src/language/codec/source.ts:22`，BOM、CRLF、未闭合都处理过；现在只导出了 `isWholeFrontmatter`，`language/index.ts:19`） | 再手写一份（`agent/backend/skills/package.ts:39` 已经有一份私有的，不再加第三份）；`gray-matter`（多一个依赖） |
| YAML 解析 | 仓库已有的 `yaml`（`packages/neuro-book/package.json:67`） | 无 |
| 单数地址与自有根的登记 | `nbook.agent` 新的声明式贡献点 `agent.ownerRoots`（同 `agent.evalObjects` 的 `implementation: "none"`） | 塞进 `files.schemes` 的声明：让 `nbook.files` 带上 Agent 的概念；写死 `nbook.bots`：提案第 1 小节要求不写死 |
| 读 `memory/` | `nbook.bots` 经写入接口 `workspaceFilesKey` 以服务端插件身份 `list`/`read` 全局地址（授权与链接规则都在文件服务里） | 直接读磁盘：绕过挂载点的链接检查，`memory/` 里指到 `~/.ssh` 的链接会被读进提示词；给内核 `Resources` 加 `list`：改内核与 SDK，没有别的用处 |
| 拿到“这个会话的 bot 目录” | 在 `load` 里 `resources.resolve("bot://")`：归属对时交回 `bots://<id>`，否则原样（输出 22 的改写规则） | 给 `opening()` 的 `load` 加 `session`：改内核公开 API；自己写一个处理四个事件的扩展：重复 `opening()`，以后开场的时机再变要跟两处 |

## 3. 关键设计

### `packages/neuro-book/src/plugins/agent/shared/points.ts`、新文件 `shared/owner-roots.ts`

- `points.ts`：`OWNER_ROOTS_POINT = "agent.ownerRoots"`、`AgentOwnerRootDeclaration`（agent/resources“输入与前置条件”的形状）、TypeBox schema（`scheme` 用方案名的写法，`except` 至多 32 项）、`ownerRootsPoint = {id, implementation: "none", schema}`，不设 `idPrefix`（贡献 id 就是单数名）。`backend/plugin.ts:77` 的 `contributionPoints` 加上它。
- `owner-roots.ts`（前后端共用，只依赖 TypeBox 与 files 的 `parseAddress`/`pathProblem`）：
  - `validOwnerRoots(declarations, report): ReadonlyMap<string, OwnerRoot>`：照 `validEvalObjects`（`eval/objects.ts:43-61`）的写法：插件 id 不以 `nbook.` 开头、名字是保留名、名字与 `declarations.list(SCHEMES_POINT)` 里任何方案同名、`except` 不是合法相对路径 → `agent.owner-root-invalid`；同名两条都丢 → `agent.owner-root-conflict`。`OwnerRoot = {name, plugin, scheme, own: {except} | null}`。
  - `ownerRootAddress(name, path, owner, roots): string | "no-owner-root" | null`：`null` 表示不是登记的名字（交给别的规则）；路径照输出 1 先 `parseAddress` 校验再拼。
  - `ownLayoutOf(owner, roots): {roots: string[]; except: string[]}`：归属对、声明带 `own` 时给 `[<名>://]` 与 `[<名>://<项>]`，否则空。
- 开工第一步先核实：`nbook.agent` 的 `context.declarations.list("files.schemes")` 读得到别的插件给 `nbook.files` 的声明（`ContributionDeclarations` 注释说“该贡献点的全部已接受声明”，`nb-runtime/src/plugins/contracts.ts:40-45`）。读不到时改为：保留名之外，再拒绝与 `nbook.agent` 自己知道的方案名（五个加 `bots` 之外不写死）同名的——这时把“与任何方案同名”降成已知限制并改 Spec 一句，告诉开发者。

### `packages/neuro-book/src/plugins/agent/backend/resources.ts`、`backend/agent.ts`

- `sessionResources(files, context, toolId, roots: () => ReadonlyMap<…>)`：`expand`（`:26-35`）在 `project` 之后先查 `ownerRootAddress`，`"no-owner-root"` 交回 `{ok: false, code: "no-owner-root", detail: …}`；其余照旧。
- `sessionLayout(context, roots)`（`:149-163`）：`own.roots` 与 `own.except` 拼上 `ownLayoutOf(context.owner, roots())`。不满足条件时不加，保证普通会话的自有目录不因展开不了而整个失效（host-kit 输出 10 的“展开不了就没有自有目录”）。
- `filesFor(files, roots)`（`:174`）与 `agent.ts:197`、`:275` 两处传同一个 `roots` 取值函数：每次取都从 `options.declarations` 现算（声明随插件启停变，表很小），不缓存。
- 不变量：改写只给地址，权限由 `bots://` 的 `authorize` 判（`resources.ts:3` 的文件头已写明“权限由文件服务按调用方判定”）；`AgentOnBehalf` 不加 `owner`（Files 不看归属，写授权认会话 id，提案第 13 小节）。

### `packages/neuro-book/src/plugins/agent/web/session-host.ts`

- `globalOf`（`:1735-1743`）：先按 `current.owner` 与 `validOwnerRoots(context.declarations)` 走 `ownerRootAddress`，命中就交改写结果，`"no-owner-root"` 与归属未知（`undefined`）时原样交给编辑器（conversation 输出 58）。`roots` 从 web 入口的 `context.declarations` 经 deps 传进来（`explorer/web/plugin.ts:144` 有同样的读法）。

### `packages/neuro-book/src/plugins/bots/backend/scheme.ts`（新）

- `botsScheme({container, bots: () => readonly BotItem[], has, onChanged}): MountedSchemeSpec`，形状照 `agent/backend/schemes.ts` 的 `profiles`（`:168-187`）：
  - `capabilities: ["read", "write", "list", "realPath"]`；`root()` 条目 `{name: id, title: name}` 与说明；`mount(name)`：`has(name)` 时 `{create: false}`，否则 null；`presentation: {group: "agent", order: 4}`（不给 `focus`、`mounts`）；`watchRoot(notify)` 接 `BotService.onChanged`（`bots/backend/bots.ts:77`）。
  - `authorize(caller, mount, operation, path)` 按 memory 输出 2 的表：先 `.created.json`（`RECEIPT_FILE`，`create.ts:25`，`toLowerCase` 比）→ `protected-path`；`path === ""` 的写 → `permission-denied`；`caller.agent === null` 或不是写（`writesTo`）→ `true`；`caller.agent.session !== mainSessionId(mount)` → `permission-denied`；`path === "persona.md"` 或 `path === "memory"` 或以 `memory/` 开头 → `true`；其余 `permission-denied`。同步、不读会话头。
- 不变量：写授权只看会话 id 与记录（提案第 13 小节）；`.created.json` 对浏览器也藏（它是 t06 的恢复凭据，改坏了下次启动会把目录当未知）。

### `packages/neuro-book/src/plugins/bots/backend/plugin.ts`

- `dependencies`（`:47`）加 `workspaceFilesKey`；`contributions`（`:50`）加 `{capability: SCHEMES_POINT, id: "bots", declaration: {}}` 与 `{capability: OWNER_ROOTS_POINT, id: "bot", declaration: {scheme: "bots", own: {except: ["persona.md"]}}}`。
- 激活里先 `mkdir -p` 容器（`:81` 算出的 `root`，同一个值传给 `BotService`、头像路由与 `botsScheme`；方案每次打开都要求容器是真实目录，`mounted.ts:664-666`），返回值的 `contributions` 加 `[SCHEMES_POINT]: {bots: botsScheme(…)}`；`[PROFILES_POINT]` 改成 `companionProfile({files, report})`（`:93`）。
- 激活里不读写会话（bots.md 的“时序与寿命”）：方案与扩展都只是声明，读文件发生在会话的反应里。

### `packages/neuro-book/src/plugins/bots/backend/memory.ts`（新）、`backend/profile.ts`

- `loadMemory(files, root, signal, report): Promise<string[]>`：`root` 是 `resources.resolve("bot://")` 的结果，不以 `bots://` 开头就交 `[]`。读 `persona.md`（`not-found` 不记诊断）；广度不限、按码元序递归列 `memory/`（跳过 `.` 开头，计目录项到 1,000 停并记 `memory-scan-truncated`）；对 `.md` 读全文、`splitFrontmatter` + `yaml.parse`，`alwaysLoad === true` 的收正文；读失败记 `memory-unreadable`、frontmatter 不是映射记 `memory-frontmatter-invalid`。之后按 memory 输出 5、7 拼：说明一段、`<persona source="bot://persona.md">`、每个 `<memory source="bot://memory/…">`，按 UTF-8 字节累计到 32 KiB 截断（截断函数照 `agent/backend/builtin/profiles/rules.ts:20-26` 的 `truncateUtf8`，复制成 bots 自己的一份或抽到共用的小模块，看实现时哪边干净），超出时末行列出只放了开头与没放进来的地址。
- `memoryOpening(deps) = opening({id: "nbook.bots.memory", load: ({resources, signal}) => loadMemory(deps.files, resources.resolve("bot://"), signal, deps.report)})`：时机全交给 `opening()`，t22 合入后 `/reload`、`/clear` 自动带上。
- `memoryLimit(deps)`：扩展 `nbook.bots.memory-limit`，只有 `intercept.tool`：`next(call)` 之后，结果 `details.files` 里有 `status: "written"`、地址是 `<root>/persona.md` 或在 `<root>/memory/` 下的，按此刻磁盘重算常驻部分（同一个 `collect` 函数，不拼文字）；超了就在 `text` 末尾加提示段，返回新结果对象；重算失败不改结果。
- `profile.ts`：`companionProfile(deps)` 的 `defineProfile` 加 `extensions: [memoryOpening(deps), memoryLimit(deps)]`（同 `agent/backend/builtin/profiles/main.ts:76` 的写法），`version` 升到 `"3"`；文件头注释（`:1-3`）去掉“归 t09”。
- `nb-markdown/src/language/index.ts:19` 加导出 `splitFrontmatter` 与 `SourceSplit`（纯函数，前后端都能用）。

### `packages/neuro-book/src/plugins/files/shared/contracts.ts`

- `SCHEME_TITLES`（`:600-605`）加 `bots: {"zh-CN": "Bot", "en-US": "Bots"}`：资源管理器根名、编辑器面包屑与 Markdown 把 `bots://` 当文件（`markdown/shared/targets.ts:75`）都从这一处来。

### 低风险决定（按现有模式定，不问）

- frontmatter 键用 `alwaysLoad: true`：w00050 的实验记忆（`.local/system_prompt/lyra/memory/*.md`）已在用，搬过来不用改；提案的 `load: always` 只是举例。提案决策记录追加一行写明。
- Agent 在 bot 目录里只能写 `persona.md` 与 `memory/`：提案第 9 小节只列了这两项；头像经头像路由写（版本号才跟得上，bots.md 输出 11），创建凭据是恢复用的。同一行决策记录写明。
- `memory/` 不做随建子目录（不加 `ensure`）：加了资源管理器的菜单仍会显示改名、删除（菜单只按 `focus` 判，`explorer/web/tree/rows.ts:220-255`），点了才被服务端拒；不加时用户删了它，下一次写记忆随写入建出。
- `bots://` 排在 Agent 组末尾（`order: 4`），不标当前对话：第一版只有一个 bot。
- 旧主对话不在打开时补取快照：开发者现有的 `bot-lyra` 打一次 `/reload` 即可（写进交付说明与 memory 的已知限制）。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/bots/memory.md` | 新建，planned；已知限制写 `user://bots/<bot id>/…` 与 `bots://<bot id>/…` 是同一批文件（经 `user://` 写不经写授权、照 `user://` 总要问，资源管理器里出现两次），t27 的迁移搬走后消失并链到 t27；术语与信任边界按同一事实写 |
| `docs/specs/agent/resources.md` | 目标、术语、改写表与贡献点形状、输出 21 补一句、输出 22、失败码 `no-owner-root`、验收 12、实现合同与证据各一句（都标 planned） |
| `docs/specs/agent/permissions.md` | 自有目录的术语、输出 26 表末三行与一段、验收 19、证据 |
| `docs/specs/workspace/resources.md` | 首批方案表加 `bots://` 行、单数地址补一句、证据 |
| `docs/specs/workbench/files-explorer.md` | 根名加“Bot”、验收 38、证据 |
| `docs/specs/agent/conversation.md` | 输出 58 第二条补 `bot://`、证据一行（以含 t22 改动的 master 为底） |
| `docs/specs/bots/bots.md` | 不承诺一行链到 memory、输出 3 补一句、证据（以含 t21 改动的 master `a737938d9` 为底）；bot 目录的位置不改 |
| `docs/specs/bots/view.md` | “人设不进提示词（另做）”改成链到 memory |
| `docs/specs/README.md` | 待实现规范表加 `bots/memory.md` |
| `docs/proposals/neurobot.md` | 决策记录追加一行（只读查看的远程方法不做、登记落在 `agent.ownerRoots`、`alwaysLoad`、Agent 只写两项） |
| 代码注释 | `bots/backend/profile.ts` 文件头；`agent/backend/resources.ts` 文件头补“归属插件的单数地址” |

提案的“用户怎么看”偏离已在 2026-11-30 的决策记录第 (1) 条里，不重复写。

## 5. 切片

| 片 | 内容（关键设计） | 风险与审查 | 提交边界与自跑验证 |
|---|---|---|---|
| S1 | `agent.ownerRoots`、改写、布局的自有根、浏览器 `globalOf` | 高：资源地址与审批的自有目录；快速审查 | `bun test packages/neuro-book/src/plugins/agent/resources.test.ts packages/neuro-book/src/plugins/agent/permissions.test.ts packages/neuro-book/src/plugins/agent/session-host.test.ts`；typecheck |
| S2 | `bots://` 方案与授权、`bot` 的登记、插件接线 | 高：写授权（安全边界）；与 S1 合成一个提交范围交一次 omp | `bun test packages/neuro-book/src/plugins/bots/ packages/neuro-book/src/plugins/files/schemes.test.ts`；typecheck |
| S3 | 常驻注入与超出提示、岗位 Profile、`splitFrontmatter` 导出 | 中：Sonnet 后端审查 | `bun test packages/neuro-book/src/plugins/bots/`；`bun run --cwd packages/nb-markdown typecheck`；typecheck |
| S4 | `SCHEME_TITLES`、资源管理器与对话侧的界面验收、e2e | 低到中：Sonnet 前端审查；e2e 交 Sonnet coder（见“测试分工”） | `bun run test:affected --since master`；e2e 见“验证” |

- 顺序：S1 → S2 → S3 → S4。S1 不碰 `bots/`、随时可开；S2 依赖 S1 的贡献点；S3 依赖 S2 的方案（读 `bots://`）与 S1 的改写（`resolve("bot://")`）。
- 开工条件：**S2 在 t21 合入 master（或 Work 分支）之后开**：t21 改 `bots/backend/plugin.ts` 的激活与返回值（`AvatarWrites`、头像路由的参数），S2 改同一处的依赖、贡献与返回值，先开会在同几行上冲突。t22 不阻塞（S3 只用 `opening()`），t22 合入之前 S3 的 `/reload` 用例先不写，合入后补上并跑。
- 每片提交后跑本片的验证，审查意见处理完再进下一片；S1+S2 的 omp 在后台审时可以开 S3（不改 S1、S2 的文件）。

## 6. 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| agent.resources 输出 22、验收 12；失败码 `no-owner-root` | S1 `agent/resources.test.ts` 新 describe（真实插件宿主，测试插件 `nbook.test-boxes` 登记 `box`）；`owner-roots.test.ts` 纯函数（保留名、同名冲突、第三方、非法 `except`） |
| agent.resources 输出 21 的 planned 句；agent.conversation 输出 58 的 planned 句 | S1 `agent/session-host.test.ts`（真实内核与本机端点）：归属会话里点 `box://a.md` 打开全局地址，归属未知时原样 |
| agent.permissions 输出 26 的表末三行、验收 19 | S1+S2 `agent/permissions.test.ts`（真实内核、真实 `shell`）：用 `nbook.bots` 的真实方案，或 S1 先用测试方案、S2 补一条真实的 |
| bots.memory 输出 1、2、3 | S2 `bots/backend/scheme.test.ts`（授权表逐行，含大小写、`.created.json`、链接经真实 Files）；`bots.test.ts` 验收 1 的授权部分 |
| bots.memory 输出 4 | `bots.test.ts` 验收 1（`toolStarted.approval` 的来源） |
| bots.memory 输出 5、6、7、9 | S3 `bots/backend/memory.test.ts`（真实 Files 场景 `files/testing/scene.ts`：顺序、跳过 `.`、`.md` 大小写、1,000 项上限、截断与末行、读不到与 frontmatter 坏）；`bots.test.ts` 验收 1、3、4（请求里的开场） |
| bots.memory 输出 8 | S3 `bots.test.ts` 验收 3（真实内置 `edit`，不是替身） |
| bots.memory 输出 10；files-explorer 验收 38 | S4 `explorer/mounted.test.ts` 加一例（真实服务端与 `bots://`）；`e2e/files-explorer.e2e.ts` |
| bots.memory 验收 2（快照时刻） | S3 `bots.test.ts`：手动 `compact`、重开、`fork`；t22 合入后加 `/reload` |
| bots.memory 验收 5 | S4 `e2e/bots-chat.e2e.ts` |
| bots.bots 输出 3 的 planned 句 | `bots.test.ts` 验收 1（岗位 Profile 的开场） |

## 7. 验证

- 每片：本片列出的单测与 typecheck；S3 起加 `bun run --cwd packages/nb-markdown typecheck`。
- 合入前：`bun run test:affected --since master`（含 `server.test.ts` 的插件名单，加了依赖与贡献要看它，参见记忆“新内置插件要跑宿主测试”）；`bun run docs:check`；`cat /proc/loadavg` 之后跑 e2e。
- e2e，开工前在起点上各跑一遍记作基线：
  - 合入前跑一次：`e2e/files-explorer.e2e.ts`、`e2e/bots-chat.e2e.ts`、`e2e/agent-conversation.e2e.ts`（3 个文件，不需 `NB_E2E_WIDE`）。
  - 实施中只重跑改动覆盖的：S4 改了根就跑 `files-explorer.e2e.ts`；改 `globalOf` 就跑 `agent-conversation.e2e.ts`。
  - 加根之前先搜 e2e 里写死根顺序、组首（`data-explorer-group-start`）与按文字定位“星璃”“Bot”的地方一起改（`files-explorer.e2e.ts` 的验收 30 一例按根的顺序断言）。
- 变异检查（提交后做）：授权表去掉“只看会话 id”的一支、`.created.json` 改成区分大小写、`ownLayoutOf` 不判 `owner.plugin`、截断去掉“人设在最前”、拦截不判 `status: "written"`、`loadMemory` 不跳过 `.` 开头，各应有用例失败。
- 真实页面：交付前在开发服务（`nbdev dev start`）上：资源管理器打开“Bot”→“星璃”→`persona.md` 改一句保存；在 bot 的对话里 `/reload`（t22 合入后）再问一句，确认开场带上；让 bot 写一条记忆，点改动标签在编辑器里打开。
- 未验证边界：Windows 上的短名与大小写不敏感文件系统（授权按字面拒绝其它写法，从代码推断是收紧的）；`shell` 写记忆后的快照（已知限制，不测）。

## 8. 测试分工

S4 的 e2e 交 Sonnet coder，在自己的 worktree（从 Work 分支开）只改 `e2e/` 与辅助函数。约定（都是现有属性，不新增）：

- 资源管理器：根行 `data-explorer-row="bots://"`、挂载点 `data-explorer-row="bots://lyra"`、`data-explorer-label` 写“Bot”“星璃”；组首 `data-explorer-group-start` 仍在会话根上；“Bot”根没有 `data-explorer-readonly`。
- 编辑器：标签与保存沿用 `files-explorer.e2e.ts` 现有的辅助函数。
- 对话：改动标签沿用 `agent-conversation.e2e.ts` 里打开改动标签的辅助函数；开场内容经 e2e 的本机假端点读请求体（`bots-chat.e2e.ts` 已有的取法）。

分一段派：S3 合入 Work 分支后派，写 files-explorer 验收 38 与 memory 验收 5，跑这两个文件并按“产品缺陷、用例写错、环境”归类交回。

## 9. 不做与风险

- 不做：日记、记忆评测、从预设重置记忆、新的检索工具、换 Profile 后重取开场（t26）、按会话标出当前 bot。
- **`user://bots/…` 的别名**（到 t27 的迁移搬走 bot 目录为止一直在）：bot 目录在用户资产根下，同一批文件经 `user://` 也能读写，不经 `bots://` 的写授权（memory.md 的已知限制）。后果与兜底：
  - 任何 Agent 会话都能经 `user://bots/<bot id>/` 写别的 bot 的人设、记忆与 `.created.json`，但 `user://` 的写一律按询问算，只有 `yolo` 下不问（agent/permissions 输出 7）；t09 之前 bot 目录就只有这个地址，别名不是本 Task 引入的，`bots://` 的授权只是没能盖住它。
  - 模型在开场与 `bots://` 根的说明里只看到 `bot://`、`bots://`，不会被引到 `user://bots`；主对话自己写成 `user://bots/<id>/memory/…` 时按地址不算自有目录（agent/permissions 输出 26），照 `user://` 问，用户看得到。
  - 资源管理器里出现两次：用户资产根下的 `bots` 与 Agent 组的“Bot”。不另处理（不在 `user://` 里藏 `bots`：那是给 t27 之前的过渡加机制）。
  - 搬走的时机与代价归 t27：v0.15.0 到 v0.18.0 都带着旧位置发出（`git show v0.18.0:packages/neuro-book/src/plugins/bots/backend/plugin.ts` 第 81 行），搬迁要处理已发版本的用户目录、t21 的用户头像与 `.upload-*`。本 Task 守住一条让 t27 好搬的不变量：容器路径只在 `plugin.ts:81` 拼一次，`BotService`、头像路由与 S2 的 `botsScheme` 都用这个 `root`，不在别处再拼 `user/bots`。
- **t22 尚未合入**：`opening()` 的 `reloaded`、`contextCleared` 处理函数在 t22 的 S1（`0062106ca`，Work 分支）。本 Task 不碰 `opening.ts`；验收 2、5 里的 `/reload` 等 t22 合入后补跑。
- **t21 并行**：两边都改 `bots/backend/plugin.ts`；S2 在 t21 合入后开。t21 的“人设与记忆”一组（bots.md 输出 18）依赖本 Task 的 `bots://`，它先合入时那组按钮打开会得 `unknown-scheme`，由 t21 的计划决定先隐藏还是等本 Task。
- **声明可见性**（S1 第一步核实）：`nbook.agent` 读不到 `files.schemes` 的声明时，“与方案同名”的检查降级，见关键设计。
- **审批模型看到的路径**：`auto` 下写 `bot://persona.md` 交审批模型，模型看到的是展开前的 `bot://`，与 `session://` 一样，不另处理。
- **外部内容进常驻记忆**：提案第 13 小节的已知风险，第一版只靠可见性；这里不加来源检查。
- **观察（范围外）**：岗位 Profile 没有装规则文件的开场（`user://AGENTS.md`，主创有，`agent/backend/builtin/profiles/index.ts:27`）；t22 已把 bot 档的分隔线与命令说明改成“已重新读取人设与记忆”（master `b10436139`），与这里一致。要不要让 bot 也读 `user://AGENTS.md` 另议。
- 回滚：`nbook.bots` 撤掉方案、登记与两个扩展即回到现状；bot 目录里的文件不动。
