---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.projects
owners:
  - application-runtime
  - nbook.projects
---

# 项目与项目实例

## 目标与非目标

服务端宿主管理“项目”：用户登记的作品目录，带不随路径变化的项目身份。每个打开的项目在一个子进程里运行一个 `project` 位置的内核实例（项目实例）；浏览器窗口按地址栏绑定一个项目实例的代次；服务端插件经宿主能力 `projectsKey` 列出、登记项目并取得项目租约；最后一个使用者离开后项目在宽限期满时关闭、子进程真实退出。内置插件 `nbook.projects` 提供“打开项目”的界面与给客户端的远程入口。

内核只提供通用的子实例与租约机制（[`runtime.application`](application.md)）、远程服务的绑定与路由（[远程服务与 RPC 协议](plugin-channel.md)）；“项目”的目录、身份、登记表、子进程与访问规则由本能力定义。

明确不承诺：

- 不防止用不同状态根的两个服务端进程同时打开同一个项目目录（不加目录锁，见“边界与兼容”）；同一状态根同一时间只跑一个服务端（[`runtime.server-host`](server-host.md) 的“实例认领”）。
- 项目子进程崩溃后不自动重启；绑定它的窗口由用户刷新后重新打开。
- 重命名短名属于 `nbook.projects` 的后续范围。书架页本身由 [`workbench.bookshelf`](../workbench/bookshelf.md) 定义，本合同提供它的数据与操作：作品信息、新建、移出书架与统计（输出第 13–18 条）。
- 项目实例里的诊断先写各自的日志文件，不汇到服务端的诊断出口。
- Agent 跨项目访问的租约随 `projects://` 的每次调用取得与释放（[`workspace.resources`](../workspace/resources.md) 的“跨项目访问”）；项目内的 Storage 分区随 K4；`project://` 的文件提供者随 Files。
- 不兼容旧应用的项目目录与数据，不做迁移。

## 术语与参与者

- **项目**：用户登记的一个目录。项目身份是项目 id（UUID），写在项目目录的 `.nbook/project.json`；目录移动后再登记，按 id 认出是同一项目。
- **登记表**：状态根下的 `projects.json`，列出已登记项目的 id、短名与当前路径。
- **短名**：登记时由目录名生成、之后不变的名字，用在地址栏 `/?project=<短名>` 与日志位置；界面上显示显示名，不显示短名。
- **项目引用**：短名或项目 id；按引用解析时先比 id、再比短名。
- **项目实例**：某个项目的一次运行，即内核子实例的一个代次（键是项目 id）。同一项目的代次单调递增、不复用。
- **项目子进程与项目宿主**：服务端为每个项目实例起一个 Bun 子进程，里面的项目宿主入口建立 `project` 位置的运行实例，经进程间链路连到服务端的路由。
- **项目管理器**：服务端宿主里管理项目的部分：登记表、子实例、租约、访问核对与停止。
- **租约**：使用者对某个项目代次的使用登记；持有期间该代次不会因宽限期满而停止。租约的持有者是“实例 + 插件 + 入口 + 入口激活代次”（远程服务的调用方身份去掉委托代理，见“输出与可观察行为”第 8 条）。
- **绑定**：客户端实例一生绑定的那个项目代次（或不绑定），由握手取得（[远程服务与 RPC 协议](plugin-channel.md)）；绑定持有该代次的一份租约。
- **宽限期**：最后一个租约释放后到开始停止项目实例的等待时间，缺省 5 分钟。
- **`projectsKey`**：服务端宿主以本地能力提供给服务端插件的项目管理服务，按调用方门面提供。
- **`currentProjectKey`**：项目宿主以本地能力提供给项目实例里的插件的当前项目信息（键在 `src/shared/projects.ts`）。项目里的插件要项目目录时依赖它，不经插件工厂传入（[ADR 0026](../../adr/0026-plugin-definitions-as-constants.md)）。
- **`nbook.projects`**：内置插件，服务端入口把列出与登记包成远程服务，浏览器入口提供“打开项目”命令与当前项目的显示；随书架页增加项目实例里的统计入口与书架页。
- **作品信息**：身份文件里的可选字段：书名 `title`、简介 `description`、主题色 `color`。显示名取书名，没有时取目录原名（项目目录路径的最后一段）。
- **统计**：项目实例算出的字数、篇数、今天净增与最近编辑，存在 user 分区的记录 `projects.stats` 里；书架只读这份缓存与运行中项目的实时状态，不为显示统计打开项目。
- **作品目录**：新建作品的缺省父目录。设置 `nbook.projects/library`（user 层字符串，缺省空）里有就用它；没有就是系统文档目录下的 `NeuroBook`（第 19 条）。用户在书架页更改时写入设置。
- **用户目录**：服务端宿主提供能力 `userDirectoriesKey`（`nbook/user-directories`，`{home, documents}`）：进程用户的主目录与系统文档目录（Windows `%USERPROFILE%\Documents`，macOS `~/Documents`，Linux 先 `~/.config/user-dirs.dirs` 的 `XDG_DOCUMENTS_DIR` 再 `~/Documents`；都不存在为 null）。

## 输入与前置条件

- **登记的目录**：绝对路径；开头的 `~` 或 `~/` 按服务端进程用户的主目录展开（`~user` 不认）；相对路径按服务端进程的工作目录解析后再校验。目录必须存在、是目录、当前用户可读写，且不在状态根之内。登记的是解析符号链接后的真实路径。
- **项目身份文件**：`.nbook/project.json`，内容 `{schema: 1, id: "<UUID>"}`，可带作品信息 `title`、`description`、`color`（第 13 条）。登记时没有就创建（含 `.nbook/` 目录）；已有则读取并校验，不改写；只有修改作品信息会改写它。
- **登记表**：`<状态根>/projects.json`，内容 `{schema: 1, projects: [{id, name, path}]}`。文件不存在视为空表。
- **打开项目的入口**只有两个：客户端握手的 `bind`（[远程服务与 RPC 协议](plugin-channel.md)）与服务端插件经 `projectsKey` 的 `acquire`。Storage 读取、外部 HTTP 请求、`{project}` 目标的远程调用都不打开项目。
- **启动参数**（[`runtime.server-host`](server-host.md)）：`NBOOK_PROJECT_GRACE_MS`（宽限期，缺省 300000）、`NBOOK_PROJECT_START_MS`（项目子进程报告启动结果的截止，缺省 30000）、`NBOOK_PROJECT_STOP_MS`（每个项目子进程的停止截止，缺省 20000）。

## 输出与可观察行为

1. **登记。** `register(路径)` 校验目录、读取或创建身份文件，写入登记表，返回 `{id, name, path}`。
   - 短名保留汉字：取目录名，先做 NFKC 规范化再转小写；字母、组合符号、数字（含十进制数字、字母数字与其它数字）与 `-` 留下，其余字符（空格、标点、`_`、`#`、`%`、emoji 等）换成 `-`，合并连续的 `-` 并去掉首尾的 `-`；至多 40 个码点，截断时不把一个字符与它的组合符号分开，截完再去掉尾部的 `-`；结果为空时用 `project`。例如 `二〇二四年稿` 与 `สวัสดี` 原样，`我的小说 (终稿)` 得 `我的小说-终稿`，`ＣＯＮ` 得 `con`，`②部曲` 得 `2部曲`，`📚` 得 `project`。短名只含字母、组合符号、数字与 `-`，没有空白、`/`、`\`、`#`。
   - 与已登记的其它项目重名时依次加 `-2`、`-3`；Windows 保留名（`con`、`prn`、`aux`、`nul`、`com1` 到 `com9`、`lpt1` 到 `lpt9`）按已占用算，目录 `con` 得 `con-2`（短名是日志目录名）。短名登记后不变，项目移动也不变。新规则只用于它生效之后的登记；登记表里已有的短名不重算，要换新短名就把作品移出书架（输出 15）再加回。
   - 登记即把目录交给 Agent 的文件工具：已登记作品的目录可经 `projects://<短名>/…` 被 Agent 读写（[`agent.resources`](../agent/resources.md)），所以 Agent 登记目录的工具 `project_add` 不是缺省工具（输出 24）。
   - 身份文件里的 id 已在登记表中：原登记路径下已没有这个 id（项目移动了）时更新路径，返回原短名；原路径下仍是同一个 id（这是一份副本）时拒绝，原因 `identity-conflict`，说明删除副本里的 `.nbook/project.json` 后可作为新项目登记。
   - 同一真实路径重复登记：返回已有登记，不改动。这个路径已登记为另一个 id（身份文件被换过）时同样拒绝为 `identity-conflict`。
   - 已登记的目录丢了身份文件：按登记表里的 id 重建身份文件，仍是同一个项目。
   - 登记更新不影响正在运行的项目代次；新路径从下一个代次起生效。
2. **列出与解析。** `list()` 按登记顺序返回全部项目：`{id, name, path, state}`，`state` 为 `stopped`（没在运行）、`starting`、`running`、`idle-grace`、`stopping` 之一，后四种带代次。`resolve(引用)` 返回登记项或 `null`。
3. **打开。** 取得某项目的租约时：
   - 该项目没在运行：以新代次创建项目实例，先起子进程，等它报告启动结果；同一时刻到达的其它请求等同一个创建结果。
   - 处于 `running`：立即取得。处于 `idle-grace`：取消关闭计时，回到 `running` 并取得。
   - 处于 `stopping`：不复活这一代，等它退出后以新代次创建。
   - 创建失败：请求方得到 `create-failed`，附原因（启动超时、启动中退出带退出码、实例启动失败带失败入口）；子进程不残留。
4. **项目子进程。** 服务端用自己的 Bun 可执行文件运行项目宿主入口（打包产物的 `project.js`；开发模式与测试使用各自的源码入口），经 Bun 的进程间通信建立链路，帧与客户端链路使用同一 JSON 编码（[远程服务与 RPC 协议](plugin-channel.md) 的“进程间链路”）。项目宿主：
   - 建立远程节点，实例描述 `{id: "project:<项目 id>#<代次>", kind: "project", role: "project", project: {id, generation}, client: null}`；服务端路由只接受与此完全一致的描述。
   - 建立 `project` 位置的运行实例，装配清单中有 `project` 运行位置的入口，本地能力 `currentProjectKey` 提供 `{id, name, generation, root}`（`root` 是项目目录的真实路径），`clockKey` 与服务端相同。
   - 运行实例可用之后才报告“已启动”；启动失败报告“启动失败”与失败原因，然后按停止序列收口并退出。
   - 诊断写入每个项目自己的日志位置 `<状态根>/logs/projects/<短名>/`（诊断文件出口按位置持有授予，与服务端的 `<状态根>/logs/` 各自持有）；标准输出与标准错误由服务端逐行转发到自己的输出，每行加前缀 `[project <短名>#<代次>]`。
   - 收到服务端的停止请求，或与服务端的进程间链路断开（服务端已不在），即按停止序列停止：依赖逆序关闭插件，正常以 0 退出，停止中有步骤失败以 1 退出。
5. **关闭。** 最后一个租约释放后进入 `idle-grace`，宽限期满进入 `stopping`：服务端请求子进程停止并等它真实退出；到 `NBOOK_PROJECT_STOP_MS` 仍未退出则强制结束，记为外部观察到的终止并写诊断。子进程以非 0 退出码结束时照常进入 `terminated`，同时写诊断 `project.stop.incomplete`（带退出码）。之后再打开得到新代次。
6. **崩溃。** 子进程在没有被要求停止时退出或进程间链路断开：这一代立即 `terminated`，全部租约失效（租约的 `revoked` 触发），路由关闭绑定这一代的客户端链路；退出码或信号在子进程真正结束后写进诊断 `project.exited`。不自动重启。
7. **客户端绑定。** 窗口以 `/?project=<引用>` 打开时握手带上绑定请求，项目管理器按第 3 条为它取得租约，握手结果带回 `{id, name, generation}`；窗口的链路关闭时释放这份租约。同一项目的多个窗口共用一个项目代次。重连时只在原代次仍是 `running` 或 `idle-grace` 时恢复原绑定（取得新租约、取消宽限期），原代次正在停止或已结束则拒绝（`project-gone`），绝不改投新代次。绑定过程中服务端开始停止：已取得的租约立即释放，握手以 `project-unavailable` 拒绝。客户端一侧的呈现见 [`runtime.browser-host`](browser-host.md)。
8. **`projectsKey`。** 服务端插件在入口依赖里声明 `projectsKey` 即可使用；每个调用方入口的每次激活得到自己的门面：
   - `list()`、`register(路径)`、`resolve(引用)`：同第 1、2 条。`register` 失败返回 `{ok: false, reason, detail}`。随书架页增加 `readMetadata(id)`、`create`、`updateMetadata`、`unregister`（第 13–15 条）；`readMetadata` 读不出身份文件时的原因为 `unknown-project`、`registry-invalid`、`identity-invalid`、`identity-conflict` 或 `read-failed`（读盘出错）。
   - `acquire(引用)`：返回 `{status: "acquired", lease: {id, name, generation, revoked, release()}}` 或 `{status: "rejected", reason, detail}`，`reason` 为 `unknown-project`、`admission-closed`、`create-failed`。租约的持有者是门面所属的调用方（实例、插件、入口与激活代次）；调用方入口停止时门面释放，未释放的租约一并释放。经委托代理取得的租约同样记在原调用方名下，原调用方直接调用与经代理调用都按它核对；别的入口持有不到它。
9. **`{project}` 目标的访问。** 发往 `{project: id}` 的远程请求与订阅，只能到达这个项目当前运行的代次，访问本身不打开项目、不取得租约。路由按帧上的调用方身份询问项目管理器：
   - 调用方持有这一代的租约：放行；
   - 调用方没有租约，但它是服务端实例上的插件，且这一代处于 `running`：放行；
   - 其余（含这一代处于 `idle-grace`）：`denied`。因此 `idle-grace` 中到达的外部回调不会唤醒项目、不会取消宽限期。
   浏览器窗口只持有握手时为它取得的那份租约，平时用 `project` 目标；项目实例之间第一版不能互相取得租约。
10. **`nbook.projects`。**
    - 服务端入口依赖 `projectsKey`，提供远程服务 `nbook.projects/projects`（提供方位置 `server`，调用方 `browser`、`tui`）：`list` 返回短名、项目目录路径与运行状态；`register(路径)` 登记目录。
    - 浏览器入口提供命令 `nbook.project.open`（“打开项目”）：经命令面板的选择模式（[`workbench.quick-open`](../workbench/quick-open.md)）列出已登记项目（短名、路径、是否运行），选中即整页导航到 `/?project=<短名>`；输入一个目录路径并确认，先登记，成功后导航；登记失败时带着原因（标题里）重新打开选择，用户可以改了再试或取消；原因按失败码（`invalid-path`、`not-directory` 等）以当前显示语言给出，服务端返回的说明原文只进诊断。窗口绑定了项目时，工作台显示当前项目的短名（取自窗口的绑定结果，不另外调用服务）。
11. **服务端停止。** 服务端停止序列一开始就同步关闭项目管理器的接纳：之后的 `acquire` 与客户端绑定都以 `admission-closed`（客户端看到 `project-unavailable`，说明服务端正在停止）拒绝；内核停止时先停全部项目子进程并等真实退出，再关闭服务端插件（[`runtime.server-host`](server-host.md)）。
12. **资源占用。** 每个打开的项目常驻一个 Bun 子进程。本条的数字以 `packages/neuro-book/scripts/measure-project.ts` 的最新结果为准：`bun run build:server && bun scripts/measure-project.ts [次数，缺省 10] [--sample 3000] [--world <项目目录>]`（只支持 Linux；`--sample` 先在项目目录放约 3000 个 Markdown 的 Files 样本，另记首次统计的耗时；`--world` 复制一个项目的世界日志与活页夹进来，另记世界打开的耗时，常驻内存在世界打开后读）。项目实例里的插件入口增减时必须重测并更新本条，不另起一段保留旧数字。最近一次 2026-11-06（加入 plot 插件的项目入口），本机 Linux、Bun 1.4.4、生产打包产物、冷启动、负载约 3.5 到 4：空项目 10 次，从请求打开到取得租约约 323 ms、就绪后常驻约 114 MB；canon 与 plot 两个插件的份额在同一负载（约 7.5）下对照：带它们约 515 ms、112 MB，去掉约 450 ms、103 MB。带三百万字的世界（1000 章、520 个条目，由 `CANON_SCALE_KEEP=1 bun scripts/perf/canon-scale.ts` 生成）5 次：取得租约约 404 ms（世界在后台打开，不推迟就绪），世界打开约 2.3 s，打开后常驻约 520 MB（去掉 plot 插件约 489 MB）。3000 个 `.md` 的样本与首扫是 2026-10-10 量的（Bun 1.4.2）：打开 117 ms（不等首扫），首扫 p50 约 1.2 s、峰值约 97 MB、5 秒后回落到约 80 MB，首扫耗时主要在共享的字数算法。下限参照：只带 IPC 的空子进程约 26 ms 就绪、常驻约 30 MB。

第 13–18 条随书架页实现：

13. **作品信息。** 身份文件可带可选字段 `title`（去掉首尾空白后 1 到 80 个字符）、`description`（至多 500 个字符）、`color`（`#rrggbb` 小写）、`cover`（封面文件相对作品目录的路径：不指向 `.nbook`、`.git`、绝对路径、上级目录或 URL，扩展名 png、jpg、jpeg、webp；第 21 条）。
    - 读取仍只认 `schema` 与 `id`；可选字段不合规时当作没有并记诊断 `project.metadata.invalid`，身份照常可用。
    - `updateMetadata(id, patch)` 只改给出的字段：`null` 清除，省略不动；保留 `id` 与不认识的字段。写入经跨进程写入锁 `.nbook/locks/project.json.lock`（父目录先建）加原子替换：锁内按当前字节解析，核对文件里的 `id` 与登记表一致；改名前核对文件身份，变了从新字节重做；临时文件沿用权限位。身份文件是符号链接时解析到最终目标再替换（链接保留），悬空链接为 `identity-invalid`。两个进程分别改不同字段，两个字段都保留。
    - 失败码：`unknown-project`、`registry-invalid`、`identity-invalid`（含身份文件不存在：不重建）、`identity-conflict`（文件里的 id 与登记表不一致）、`invalid-metadata`（带字段名）、`read-only`、`write-failed`。
14. **新建。** `create({title, description?, color?, parent?})`（`color` 同第 13 条，写进身份文件）：
    - `parent` 省略时用作品目录（设置里的，或第 19 条的缺省；由 `nbook.projects` 的服务端入口算，宿主能力的 `create` 要求给出父目录）。父目录里的 `~` 按主目录展开；不存在就建出来（含中间目录），再按第 1 条的目录校验，不过为 `invalid-parent`（带原因，`detail` 带解析后的路径；建不出来按 `not-accessible`）。先按字面路径排除状态根，不在状态根里建目录。
    - 目录名由书名生成：`/ \ : * ? " < > |` 与控制字符换成 `-`，去掉首尾空白与句点，至多 80 个字符；结果为空，或是 `.`、`..`、Windows 保留名时用“作品”。同名目录已存在为 `exists`（带路径），不自动加后缀。
    - 分阶段执行：排他新建目录；写身份文件（含书名、简介与主题色），失败时只装着本次写的东西的目录删掉，结果 `write-failed`；带模板时在此之后、登记之前初始化（第 30 到 34 条），失败时整个目录删掉，结果 `template-failed`；按第 1 条登记，失败保留目录与身份文件，结果 `register-failed`（带路径），再登记该目录按幂等规则接着完成。成功返回 `{id, name, path}`。
    - 不带模板时没有初始化阶段，行为同旧版。
15. **移出书架。** `unregister(id)` 只改登记表，不动目录与身份文件。项目管理器按项目 id 把它与打开（第 3 条）串行：写表完成前不接纳同一 id 的打开。还有使用者的项目（`starting`、`running`）拒绝为 `project-running`（带状态）；没有使用者的（`idle-grace`）不等宽限期满，立即停止它，与已在 `stopping` 的一样等子进程真实退出后移出；只限本服务端进程管理的代次，不声称全局停止。移出后再登记该目录，按身份文件里的 id 得到同一 id 与新的短名登记。
16. **统计。** `nbook.projects` 的 `project` 位置入口 `stats`（`onStartup`，项目一打开就开始）在项目实例里统计本项目：
    - **口径**：只计入 `manuscripts.binder/binder.xml` 列出的正文章节（`manuscripts.binder/` 内非隐藏普通 `.md` 文件，按 `<五位编号>-<章名>.md` 与清单里的 `<chapter id>` 配对，平铺优先于子目录；符号链接、FIFO 等不计；`reference/`、`lorebook.content/`、大纲、笔记、未列入清单的草稿与其它目录一律不计入）。活页夹目录或清单不存在时为 0 字 0 篇；清单存在但损坏或读不出时记诊断 `projects.stats.binder-invalid` 并保留上一次有效统计直到修好。字数用 [workbench.editor](../workbench/editor.md) 输出 27 的算法，frontmatter 不计；“篇”是读得出并计入的章节文件数。读不出的章节文件（权限、编码、超过文件服务的正文上限）计入 `unreadable`，不按 0 字计。
    - **顺序**：先读完记录（`projects.stats`，读不出就从空开始）作初值，首扫完成前状态为 `counting`；再订阅 `nbook.files/project` 的变更并缓冲事件，然后扫描；扫完按顺序结算缓冲的事件。扫描并发读至多 4 个文件、每批让出一次执行权，只留字数与最后一段，不留全文；排队的事件超过 2000 条折成一次重扫。
    - **事件**：`manuscripts.binder` 目录本身、`binder.xml` 清单、已计入章节的上级目录或活页夹内新增子目录的变化与 `resync` 标记重扫（同一时间至多一次扫描在跑，另外至多排一次）；已计入的正文章节或刚落盘的清单内章节按文件重读；活页夹之外的路径与未列入清单的文件忽略，不计字数也不更新最近编辑。订阅 `ended` 后不再扫描（结束前已收到的单文件事件仍结算），状态为 `ended`。
    - **今天**：按服务端所在机器的本地日期。运行中跨午夜时先把基线换成当时的总字数，再计入之后的变化；打开时记录里的日期是今天就沿用基线，不是今天就以记录的总字数作基线（离线期间的外部修改算进打开当天）；从没统计过的作品，第一次扫完的总字数就是基线。
    - **口径换了**：记录里存统计范围与方言声明表的指纹（`binder:<方言指纹>`，见 [workspace.markdown-syntaxes](../workspace/markdown-syntaxes.md) 输出 10）。打开时记录的指纹与当前不同（例如从旧版全目录统计升级到活页夹正文口径，或升级后多了一种内置方言），不沿用旧基线、也不把旧范围口径的跨日记录补交到本机统计，整轮重扫后以新的总字数作今天的基线，口径带来的差额不算今天写的字；旧记录里不再计入的最近编辑随之清空。
    - **最近编辑**：只由观察到的文件修改（`changed`：经文件服务保存或外部修改）更新：地址、片段名（文件名去掉扩展名）、时间与该文件最后一个非空段落的前 120 个码点（去掉 Markdown 标记前缀，frontmatter 不算段落）；新建与复制产生的 `created` 只计数。改名跟到新地址，删除清空；重开后沿用记录，首扫核对该文件还在。扫描不设最近编辑：文件合同不给修改时间，不猜。
    - **持久化**：user 分区记录 `projects.stats`（owner `nbook.projects`，按资源 id 寻址，资源 id 是项目 id，`locality: shared`，版本 1），值为快照 `{computedAt, words, files, unreadable, today: {date, baseline}, last}`。变化后最多每 30 秒写一次，按 revision 条件保存：冲突时重读，存着的 `computedAt` 更晚就放弃，否则以新 revision 重写；`unknown-outcome` 重读后同样核对；`busy`、`io-error` 保留旧记录、记诊断、下一轮再写；`corrupt`、`unsupported-version` 以条件 `reset` 覆盖（它是可重算的缓存），原件进原件区并记诊断，原件区满时放弃并记诊断。记录在状态根的 user 分区里，一个状态根只有一个服务端、同一作品的新代次要等上一代结束才创建，正常只有一个写者；写者冲突时后算完的胜出。
    - **停止**：在入口登记的资源释放里写最后一次（Storage 门面此时还在）：有整轮扫描在跑或排着就不写、保留旧记录（记诊断 `projects.stats.final-skipped`）；否则在途的单文件重读至多再等 1 秒，然后写一次。
17. **书架与新鲜度。** 远程服务 `nbook.projects/stats`（提供方 `project`，调用方 `server`）的 `current()` 返回 `{status: "counting" | "complete" | "ended", snapshot}`。服务端的 `shelf()` 对每部作品返回登记项、作品信息与统计摘要（`ShelfItem`，schema 在共享合同里）：
    - 处于 `running`：经 `{project}` 目标调用 `current`（服务端插件对运行中的项目无租约访问，不打开项目、不续宽限期；至多等 2 秒，一个卡住的项目实例不拖住整张书架）：`complete` 为 `fresh`，`counting` 为 `counting`（带上次的快照），`ended`、超时或调用失败退回记录、为 `stale`；
    - 处于 `idle-grace`、`starting`、`stopping` 或没在运行：读记录，为 `stale`（宽限期里最多比实际旧 30 秒）；没有记录为 `none`；
    - 有活页夹（`manuscripts.binder/binder.xml`）的作品另带 `outline`：`{volumes, chapters}`，每次现读这一份文件、不进统计记录，所以作品没开着也有。卷是最外层有名字的分组；没有活页夹或读不出时不带；
    - 今天的字数只在快照的 `today.date` 是今天时给出（`words - baseline`，可为负），否则为 null；
    - 一部作品的身份文件或记录读不出只影响它自己：作品信息为 null、统计按 `stale` 或 `none`，并记诊断。
18. **合同版本与书架页。** `nbook.projects/projects` 现为 `version: 9`：在第 10 条的 `list`、`register` 之外有 `templates`（第 31 条）、`shelf`、`create`（可带 `template`，第 32 条；可带 `sections`，第 35 条）、`update`、`unregister`（对应第 13–15、17 条；作品信息的校验在服务端做，失败码带字段名）、`library`、`browse`（第 19、20 条）、`revealLibrary`（[`runtime.desktop-shell`](desktop-shell.md) 输出 34）与 `opened`（第 22 条）；旧页面调用得到 `version-changed`，按浏览器宿主的规则提示刷新。浏览器入口向工作台的 `workbench.home` 贡献书架页（[workbench.bookshelf](../workbench/bookshelf.md)）；“打开项目”的列表改用 `shelf` 的数据：显示名（书名优先，没有时短名）、路径、是否打开。
19. **作品目录。** `library()` 返回 `{path, source}`：设置 `nbook.projects/library` 非空时 `source` 为 `setting`，`path` 是展开 `~` 后的设置值；否则 `source` 为 `default`，`path` 是 `<文档目录>/NeuroBook`（文档目录解析不到时 `<主目录>/NeuroBook`）。只算路径，不建目录、不校验；新建作品时按第 14 条建出来。这个目录在应用的状态根里（或就是它）时另带 `insideStateRoot: true`：那里放不了作品（第 1 条）。
20. **列目录。** `browse({path?})` 列一个目录的子目录：`{path, parent, entries: [{name, path, kind, title}]}`，`path` 与每个条目的 `path` 都是解析符号链接后的真实路径，`parent` 已是根目录时为 null；`entries` 按名字排序（数字按数值），隐藏目录（名字以 `.` 开头）不列，指向目录的符号链接按目录列（`name` 是链接名，`path` 是它指向的目录），悬空的不列；`kind` 为 `registered`（真实路径已在登记表）、`project`（有可解析的身份文件，`title` 取身份文件里的书名）或 `directory`；所列的目录与条目在应用的状态根里（或就是它）的带 `insideStateRoot: true`。`path` 省略为第 19 条的作品目录，它不存在时为它的上一级。`~` 按主目录展开。目录不存在、不是目录、不可读为 `invalid-parent`（`reason` 同第 1 条）。只读，不改登记表与身份文件。
21. **封面。** 服务端入口向 `http.routes` 贡献路由，挂在 `/api/nbook.projects/`：
    - `GET /cover/<id>`：有封面且文件在，返回文件（按扩展名给 `Content-Type`，`ETag` 取文件修改时间，`If-None-Match` 命中为 304，`Cache-Control: private, max-age=0, must-revalidate`）；没有封面或文件不在为 404 `no-cover`；id 未登记为 404 `unknown-project`。
    - `PUT /cover/<id>`：`multipart/form-data` 的 `file` 字段，至多 5 MB（超出 413 `too-large`；请求体在接收过程中就按上限截住，不先读完），格式按文件开头的字节判定、只收 PNG、JPEG、WebP（否则 415 `unsupported-type`）；写到作品目录根下的 `cover.<png|jpg|webp>`（先落 `.nbook/` 里的临时文件再改名），再按第 13 条把 `cover` 写进身份文件；身份文件写不进去时删掉刚写的文件、还原被它顶掉的同名文件，按第 13 条的失败码回（`read-only` 为 409，其余 500）；换了格式时旧文件删掉。返回 `{cover: {version}}`。
    - `DELETE /cover/<id>`：清字段并删文件（文件已不在不算失败）；返回 `{cover: null}`。
    - `shelf()` 的每部作品带 `cover: {version} | null`：身份文件记了封面且文件在才有（`version` 取修改时间，变了浏览器才重新取）；记了但文件不在按没有并记诊断 `projects.shelf.cover-missing`。
    - 路径里的 id 不在登记表或身份文件读不出时不碰文件系统。
22. **最近打开。** 窗口绑定了作品（浏览器入口的引导给了 `project`）时，浏览器入口调一次 `opened({id})`，不等结果，失败只写诊断。服务端先用登记表核对 id（不在为 `unknown-project`，登记表读不出为 `registry-invalid`），再把 `{id}` 写进 user 分区的记录 `projects.last-opened`（同一用户的全部客户端共用一份）；记录坏了（`corrupt`、`unsupported-version`）就条件 `reset` 覆盖，写不进去为 `write-failed`。它是“最近一次有窗口绑定的作品”：多个窗口时后绑定的覆盖先绑定的，刷新再记一遍同一个值。
23. **启动时打开。** 设置 `nbook.projects/startupOpen`（只在用户层）：`last-work`（缺省，“上次的作品”）或 `shelf`（“书架”），在设置窗口的“作品”分区（[`workbench.bookshelf`](../workbench/bookshelf.md) 输出 21）。路由 `GET /api/nbook.projects/resume`（同第 21 条挂在 `http.routes` 下）是启动类入口打开的地址：桌面壳没有窗口时开的第一个窗口（[`runtime.desktop-shell`](desktop-shell.md) 输出 9）与 `nbook start` 打开的浏览器（[`runtime.cli`](cli.md) 输出 9）。它 302 到：
    - 设置为 `shelf`、没有记录、记录的作品已不在登记表里：`/`（书架）；
    - 否则 `/?project=<登记表当前的短名>`（改过短名也对）。
    - 读设置、读记录、读登记表任何一步失败（含记录损坏、`registry-invalid`）都写诊断 `projects.resume-failed` 并 302 到 `/`，不交出错误页。查询串一律丢弃。
    - 路由只读：不打开项目，也不检查项目能不能打开。打不开时窗口停在“无法打开项目”页（[`runtime.browser-host`](browser-host.md) 的失败呈现），那里的“不打开项目”、书架的“回到书架”都直接去 `/`，不经过这里，所以不会来回跳。
    - 服务端入口在启动时激活（`onStartup`）：启动类入口的第一个请求就是这条路由，等远程调用触发激活的话这时路由还不在。

24. **作品管理工具。** `nbook.projects` 向 Agent 贡献六个工具，都开放给外部调用（`external: true`，[`agent.external`](../agent/external.md)）：

    | 工具（提供方名） | 效果 | 参数 | 进哪些 Profile |
    |---|---|---|---|
    | `project_list` | 读 | 无 | 缺省工具（所有 Profile，除非 Profile 声明不取缺省工具） |
    | `project_info` | 读 | `project` | 同上 |
    | `project_check` | 读 | `project?` | 同上 |
    | `project_create` | 写 | `name`、`parent?`（放新作品目录的父目录，绝对路径）、`description?`、`color?` | 只在主创的可选工具里 |
    | `project_add` | 写 | `path`（绝对路径） | 只在主创的可选工具里 |
    | `project_fix` | 写 | `project?` | 只在主创的可选工具里 |

    写工具不是缺省工具，因为 `project_add` 把任意目录登记成作品，等于交给 Agent 的文件工具（见输出 1：登记即把目录交给 Agent 经 `projects://<短名>/…` 读写）。三个写工具照常经审批；外部调用不经审批规则（见 [`agent.external`](../agent/external.md)）。三个写工具互斥执行（不并发），审批的判定对象：`project_info`、`project_check`、`project_fix` 在调用写了 `project` 参数时是这本作品（没写时没有判定对象，见“边界与兼容”的已知限制），`project_add` 是写入的目录路径，`project_create` 没有既有对象。
25. **`project` 参数的解析。** 工具的 `project` 参数接项目引用（id 或短名）或绝对路径。引用先按登记表比；是路径时取它的真实路径，与登记的路径比，相等或在登记路径之下都算那一本，所以作品里的子目录就是这本作品，`project_info`、`project_check`、`project_fix` 的范围总是整本书。找不到得 `project-not-found`。没给 `project` 时用会话所属的作品；会话没有作品时 `project` 是必填参数，缺它在执行前被参数校验拒绝（`invalid-arguments`，同 [`agent.permissions`](../agent/permissions.md) 输出 29）。`project-not-found` 也是外部调用与命令行的码。
26. **列、查、建、登记。** `project_list` 列出已登记的作品（id、短名、名字、路径、是否运行）；`project_info` 返回一本作品的身份、描述、主题色、路径与短名，不打开它。`project_create` 与 `project_add` 与远程服务的 `create`、`register` 是同一套规则（输出 1、14），失败码相同（`register-failed`、`invalid-parent`、`exists` 等）。重发安全：`project_add` 按真实路径幂等，同一目录再登记返回同一项；`project_create` 在目录已被上一次同样的调用建好时得 `exists`（靠目录已存在判断，不按调用号去重），回话写明“目录已存在，可能是上一次同样的调用已经建好，先 `project_list` 核对”；`project_fix` 修完再跑只剩修不了的项。
27. **检查的合同。** `project_check` 检查整本作品，只读，不经文件服务，直接读磁盘，不取作品实例的租约（作品没有打开也能查）。结果的 `details.issues` 是问题列表，每项 `{code, path, severity, message, fixable}`：`severity` 是 `error`、`warning` 或 `info`，`path` 是作品内的相对路径（作品本身的问题用空串），`fixable` 表示 `project_fix` 能不能修。结果文字按严重度分组列出；有任何 `error` 级问题时工具状态为 `error`、码 `check-failed`（`details` 仍给出全部问题）；只有警告与提示时状态为 `ok`。内置两类检查：一是身份与登记（作品的身份文件是否合法、与登记表是否对得上）；二是内容文件夹的清单（见 [`workspace.folder-kinds`](../workspace/folder-kinds.md)：清单不合法、条目名不合法、目录里有文件但清单没列入、清单列了但文件不存在；活页夹不在这一类里，由剧情插件经输出 28 的贡献点登记自己的检查）。
28. **检查的贡献点 `projects.checks`。** 别的插件（例如剧情的活页夹）可以向这个贡献点登记自己的检查，声明名字与说明，实现里有“检查”与可选的“修复”。检查看到作品的根目录与只读的文件访问（读、列目录、取状态），没有写入能力；修复另得到一个按会话绑定的文件写入接口，写入的来源是调用它的会话。`project_check` 在作品已登记且应用在运行时汇总全部贡献；贡献的检查抛错时只那一项标为失败，其余照常。
29. **修复与离线路径。** `project_fix` 只对已登记的作品、只在应用运行时可用：先跑一遍检查，再逐项调各检查的修复，写入经会话绑定的文件接口交给作品，来源是调用它的会话（内部会话或外部会话）；返回修好的与没修好的列表。内置能修的是文件夹清单的“加入未列入的文件”与“移除缺失的条目”，其余 `fixable` 为假。内部会话里用户写的“拒绝改这本书”的规则挡得住 `project_fix`。应用没有运行时命令行直接读磁盘做同一份内置检查（命令行的 `project check`，[`runtime.cli`](cli.md) 输出 23）：登记表能读时按同样的引用解析找到整本作品，找不到而参数是目录时就检查这个目录；其它插件贡献的检查此时标 `skipped`，原因“应用没有运行”（应用连得上却不应答时是“应用没有应答”，目录没有登记时是“目录没有登记”），结果文字比在线多一行“其它插件的检查跳过”；同一份静止目录上，应用在线与离线的内置检查问题逐项相同。

第 30 到 34 条随作品模板实现（w00070 t04）：

30. **模板的两个贡献点。** `nbook.projects` 拥有两个贡献点：
    - `projects.templates`：只有声明（不接受实现），贡献 id 以提供者的插件 id 为前缀（`nbook.projects.blank`）。声明有书名与一句简介（中英两份）、分组（`novel` 长篇题材、`sample` 示例书、`extension` 扩展）、封面预设（`#rrggbb` 主题色与一句气质）、开箱预览（至多 8 条短句）、按顺序执行的初始化段（段 id 与这个模板固定给段的选项）、可选的起始场景（`writing`、`world`、`plot`，缺省由界面决定）与可选的用户选项（文字、开关、几选一，各带缺省值）。不合声明形状的贡献在登记期被拒，别的贡献照常。
    - `projects.template-sections`：命名的初始化段，必须带实现；声明只有一句说明，实现是 `run({root, title, options, signal})`，抛错即失败。段由拥有那类数据的插件提供（世界归 canon），模板只引用段 id。
    - 内置五个模板：`nbook.projects.blank`（空白手稿，无段）、`xianxia`、`fantasy`、`urban`（都用 canon 的 `nbook.canon.world` 段，固定选项 `preset` 区分题材）、`sample-xingxia`（用 `nbook.canon.sample-xingxia` 段，分组 `sample`）。
31. **可用性。** `templates()` 只列每一段都有实现的模板，按分组（`novel`、`sample`、`extension`）再按 id 排，不随插件登记顺序变；返回的每项是声明去掉“初始化段”，加上贡献 id。段的提供插件停用后，依赖它的模板立即不再列出，已经在跑的初始化不受影响。提供段的入口把激活事件 `onProjectTemplateSections:use` 写进自己的 `activationEvents`（前缀归 `nbook.projects`），`nbook.projects` 在列模板与带模板新建前触发它，入口因此不必随启动激活。
32. **新建时选模板。** `create` 的 `template` 是 `{id, options?}`：
    - 先核对再建任何东西：模板不存在为 `unknown-template`（带 `id`）；有段没有实现为 `template-unavailable`（带缺的段 id）；选项里有声明里没有的键、类型不对或不在候选里的值为 `invalid-template-options`（带逐项的键与原因 `unknown-option`、`invalid-value`）。三者都不建目录。
    - 通过后主题色取模板的封面预设写进身份文件；用户选项补上缺省值，各段的选项是模板固定的与用户的合并，用户的覆盖。
    - 不带 `template` 的新建与旧版一致（不写主题色）。Agent 工具 `project_create` 不接受模板。
33. **初始化的执行与内置段。** 在身份文件写完、登记之前，按声明顺序串行执行各段，某段失败即停止；同一次新建里各段共用同一个作品目录，段彼此不通信。canon 提供：
    - `nbook.canon.world`：按 `preset` 写一份世界底稿。`xianxia` 与 `fantasy` 把一份合法的历法写进作品的项目层设置文件 `.nbook/settings.json` 的 `nbook.canon/calendar`（键平铺，文件此前不存在），`urban` 用内置公历、不写设置；示例条目（人物、组织或地点等，每题材两到三条）经与项目实例里同一份世界宿主一次编辑写入，作者是 `system`。不认识的题材抛错。
    - `nbook.canon.sample-xingxia`：把官方示例书《星瑕》的三章正文、活页夹与世界日志写进作品目录；目录里除 `.nbook/` 外有别的东西时拒绝；身份文件（书名、id）沿用新建时写的，简介、主题色与封面没有时补上示例书的。世界里带一份立好的开书契约（[`writing.book-opening`](../writing/book-opening.md)）。
    两段都在服务端进程里跑，用完关闭世界（世界持锁、开监视）。
34. **失败与清理。** 初始化中任何一步失败（段抛错、段缺实现、取消）：整个作品目录递归删除，不登记，结果 `template-failed`（带 `detail` 与原目录路径；删不净时 `detail` 写明残留）；取消时清理后以取消原因 reject。这是对输出 14“只删空目录”的有意扩大：目录是本次排他新建的，里面只有身份文件与本次初始化写的东西；登记之后绝不再走这条删除。登记失败仍按输出 14 保留目录与身份文件。
35. **附加的初始化段。** `create` 可带 `sections`（至多 4 段，各为 `{id, options}`）：在模板自己的段之后按顺序跑，和模板的段是同一次初始化，失败与清理同第 34 条。没有选模板时也能带。某段没有实现时为 `template-unavailable`（带缺的段 id），不建目录。它给界面里收集到的内容用（例如 [`writing.book-opening`](../writing/book-opening.md) 的草稿），不出现在模板的声明里。
36. **canon 的条目段。** `nbook.canon.entries` 收一个选项 `entries`（JSON 文字）：一组条目（名字、种类、简介、模块字段、正文段落）与它们之间的关系，经与项目实例里同一份世界宿主写入，作者是 `system`。条目可以写明替换哪个占位条目：模板底稿里有同名同种类的条目时改名并写在它身上，没有时新建。JSON 不合形状或关系指向不存在的条目时这一段失败，按第 34 条清理。

## 状态与转换

项目实例沿用 [`runtime.application`](application.md) 的子实例状态表（`creating → available → idle-grace → stopping → terminated`），`list()` 的 `state` 依次称为 `starting`、`running`、`idle-grace`、`stopping`、`stopped`。项目一侧的事件：

| 当前 | 事件 | 结果 |
|---|---|---|
| 没在运行 | 首次取得租约（绑定或 `acquire`） | 新代次 `creating`：起子进程，等启动结果 |
| `creating` | 子进程报告已启动 | `available`；等待者取得租约 |
| `creating` | 报告启动失败 | 请求子进程停止，等它退出（到停止截止则强制结束）；`terminated`，等待者得到 `create-failed` |
| `creating` | 启动截止到达，或启动中退出 | 强制结束（已退出则不必）；`terminated`，等待者得到 `create-failed` |
| `available` | 最后一个租约释放（窗口关闭、插件释放或入口停止） | `idle-grace`，开始宽限计时 |
| `idle-grace` | 新租约（新窗口、重连恢复原绑定、`acquire`） | 取消计时，回到 `available` |
| `idle-grace` | `{project}` 目标的无租约访问 | 不变；请求为 `denied` |
| `idle-grace` | 宽限期满，或用户移出书架 | `stopping`：请求子进程停止 |
| `stopping` | 子进程退出 | `terminated`；非 0 退出码另写 `project.stop.incomplete` |
| `stopping` | 停止截止到达 | 强制结束；`terminated`，记为外部观察到的终止 |
| `stopping` | 新租约 | 等本代次结束后以新代次创建；按代次恢复绑定的重连得到 `project-gone` |
| `available`、`idle-grace` | 子进程意外退出 | `terminated`；租约失效，绑定的客户端链路被关闭 |
| 任意 | 服务端开始停止 | 接纳关闭；存活的项目实例依次停止 |

登记表：未登记 → 已登记 → 已移出（第 15 条），另有路径更新；不提供重命名短名。移出与打开按项目 id 串行，不出现“写表中被打开”的半状态。

## 副作用与数据

- **项目目录**：登记时可能创建 `.nbook/` 目录与 `.nbook/project.json`，这是用户能看到的改动；之后只有修改作品信息（第 13 条）改写身份文件，经 `.nbook/locks/project.json.lock` 与同目录的临时文件；新建作品（第 14 条）创建父目录（不存在时）、作品目录与身份文件；封面（第 21 条）写作品目录根下的 `cover.<扩展名>`。本能力不写项目目录里的其它文件。
- **user 分区**：统计记录 `projects.stats`（第 16 条）由项目实例写入；作品目录设置 `nbook.projects/library` 由书架页在新建成功后写入。
- **状态根**：`projects.json` 由服务端进程独占写入，进程内串行，写临时文件后改名替换；项目子进程的诊断日志写在 `logs/` 下。
- **进程**：项目子进程归服务端进程的项目管理器所有，随宽限期满、崩溃或服务端停止结束；服务端不结束自己没有创建的进程。
- **输出**：项目子进程的标准输出与标准错误逐行转发到服务端的输出。

## 失败与恢复

- **登记失败**，原因可区分：`invalid-path`（解析失败或不存在）、`not-directory`、`not-accessible`（不可读写）、`inside-state-root`、`identity-invalid`（身份文件存在但无法解析或结构不符，不改写它）、`identity-conflict`（见输出第 1 条）、`registry-invalid`、`write-failed`。失败时登记表不变。
- **登记表无法解析或结构不符**：不覆盖它；登记、列出、解析与按引用打开都以 `registry-invalid` 失败，服务端日志写出文件位置；用户修复或删除该文件后恢复。已在运行的项目代次不受影响。
- **按引用打开时项目未登记**：`unknown-project`；客户端握手得到 `project-unavailable`。
- **项目目录在运行中被移走或删除**：本合同不监视目录本身；项目实例里的插件按各自的合同处理文件错误。下次打开时目录校验不通过即 `create-failed`。
- **子进程创建失败、启动超时、启动中退出、实例启动失败**：都按 `create-failed` 收口，子进程不残留，诊断写明原因；同一项目可以再次尝试打开，得到新代次。
- **停止截止到达**：强制结束子进程，记为外部观察到的终止，不报为正常关闭。
- **服务端被强制结束**：项目子进程发现进程间链路断开后按停止序列自行退出；服务端不在时它不会继续运行。
- **作品信息修改失败**：按第 13 条的失败码；替换是原子的，身份文件不会被改坏。
- **新建失败**：按第 14 条分阶段的结果；结果未知时界面重新取书架，路径已在书架上就算成功。
- **移出被拒**：`project-running`，关掉打开它的窗口后再试，不用等宽限期。
- **作品管理工具与检查的失败**：`project-not-found`（`project` 参数找不到作品，输出 25）、`check-failed`（检查有 `error` 级问题，输出 27；问题列表在 `details`）、`exists`（`project_create` 重发，输出 26）；建与登记的码同输出 1、14。`project_fix` 对未登记的作品得 `project-not-found`，应用没有运行时命令行得 `no-instance`。
- **统计记录坏了**：写入方以条件 `reset` 覆盖，原件进原件区；记录读不出的作品按 `none` 显示，别的作品不受影响。

## 边界与兼容

- **owner**：application-runtime（服务端宿主的项目管理器与项目宿主）；`nbook.projects`（界面与远程入口）。子实例与租约的机制归 runtime（[`runtime.application`](application.md)），绑定、`project-gone` 与 `{project}` 访问的协议归 [远程服务与 RPC 协议](plugin-channel.md)。
- **不加目录锁**：旧应用与早期设计里“防止两个服务端进程同时打开同一项目”的锁，保护的是项目实例独占的项目级持久数据。第一份这样的数据是 Storage 的项目分区：条件保存靠 SQLite 自己的锁，两个服务端进程（各用自己的状态根）同时打开同一项目时写入仍然正确，只是互相收不到对方写入的变更通知（[`storage.persistence`](../storage/persistence.md)）。以后的项目级数据同样优先用数据本身的机制（SQLite 的锁、库里的拥有者记录），不另加目录锁文件。同一个服务端进程里，多个窗口本来就共用同一个项目实例。
- **路径可见性**：用户登记的项目目录路径会经 `nbook.projects` 显示给用户，用来区分同名目录；状态根、安装目录等服务端内部路径不发给浏览器。第三方浏览器插件接入时，随 [多实例运行时拓扑](../../proposals/multi-instance-runtime-topology.md) 待定项 3 收紧 `nbook.projects/projects` 的调用方。
- **兼容**：身份文件与登记表带 `schema`，结构变化时提升；`.nbook/` 目录以后可能放其它文件，本能力只读写 `project.json`。项目子进程与服务端必须来自同一次构建（同一 Bun 可执行文件、同一产物目录）。
- **平台**：Bun 的进程间通信在 Windows 上未实测；macOS 未实测。
- **已知限制**：用户写的“拒绝改某本书”的规则（[`agent.permissions`](../agent/permissions.md) 的 `project` 判定对象）只在调用写了 `project` 参数时有判定对象；会话绑了作品而调用不写 `project` 的 `project_fix`（与 `project_info`、`project_check`）规则挡不住，应用内的会话同样，沿用 `project` 参数在审批里的既有取法。检查里点开头的名字与别的名字同判（与资源管理器一致）：目录里点开头的未列入项照报，但 `project_fix` 不成批加入它们，要列入由用户在资源管理器里加；空目录也算未列入，`project_fix` 会把它加进清单。

## 验收与 Smoke

1. **登记。** 登记一个临时目录：生成身份文件与短名，登记表多一项；同一目录再登记返回同一项；移动目录后再登记，id 与短名不变、路径更新；复制目录后登记副本得到 `identity-conflict`；已登记目录的身份文件被删后再登记按原 id 重建；状态根内部、不存在、不是目录的路径与无法解析的身份文件各得到对应原因。两个目录名相同的目录得到 `name` 与 `name-2`。中文目录名得到保留汉字的短名（`雾港` 得 `雾港`，不是 `project`）；英文目录 `con` 得 `con-2`；目录名超过 40 个码点时截断；`二〇二四年稿` 与带空格标点的 `我的小说 (终稿)` 按输出 1 的例子；登记表里已有的 `project`、`project-2` 在升级后不变。
2. **打开。** 窗口以 `/?project=<短名>` 打开：项目子进程启动，窗口就绪后的绑定带项目代次，项目实例里的插件读到 `currentProjectKey`。
3. **共用。** 两个窗口打开同一项目：得到同一代次，各自的实例与订阅独立；关闭一个，另一个照常。
4. **宽限期内重连。** 掐断窗口的链路后在宽限期内恢复：同一代次，订阅重建并收到 `onResync`。
5. **超过宽限期。** 关闭全部窗口、宽限期满：子进程真实退出；之前断开的窗口重连得到 `project-gone`，窗口转入“项目已关闭”；再打开得到新代次。
6. **崩溃。** 子进程意外退出：这一代结束，租约的 `revoked` 触发，绑定的窗口转入“项目已关闭”；再打开得到新代次。
7. **无租约访问。** 服务端插件不取得租约调用 `running` 的项目：成功；项目处于 `idle-grace` 时同样的调用得到 `denied`，宽限期照常结束，项目没有被唤醒。
8. **租约归属。** 插件 A 经 `projectsKey` 取得的租约，只有 A 这次激活（直接或经代理）能用来访问 `{project}`；A 的入口停止后租约释放；别的插件持有不到它。
9. **启动失败收口。** 启动截止到达、启动中退出、实例启动失败三种情形都得到 `create-failed`，子进程不残留；停止时以非 0 退出码结束的子进程写 `project.stop.incomplete`。
10. **服务端停止。** 停止开始后新握手与新的打开都被拒；绑定进行中的窗口得到 `project-unavailable`、已取得的租约被释放；项目子进程先于服务端插件退出；超过停止截止的子进程被强制结束并记为外部终止。
11. **“打开项目”命令。** 命令列出已登记项目（短名、路径、是否运行）；选中后整页导航到 `/?project=<短名>`；输入新目录路径先登记再导航；工作台显示当前项目短名。
12. **打包产物。** 生产打包产物能起项目子进程：登记临时目录，经 RPC 绑定，项目实例报告自己的身份。
13. **作品信息。**修改书名、简介与主题色后读回；`null` 清除；不认识的字段与 `id` 保留；两个真实子进程分别改不同字段，两个字段都在；身份文件只读得到 `read-only`；符号链接的身份文件改的是目标、链接仍在；坏字段读取时被忽略并记诊断。
14. **新建。**不给父目录时放进作品目录（设置里的或缺省的），父目录不存在被建出来；父目录不是目录或在状态根里得到 `invalid-parent`；同名目录已存在得到 `exists`；身份文件写失败（父目录只读）时目录被删掉；登记失败时目录与身份文件保留，再登记该目录按幂等规则完成；成功后书架上有它。
15. **移出书架。**`running` 的项目被拒为 `project-running`；关掉最后一个窗口后不等宽限期满即可移出，子进程真实退出后登记表少一项、目录不动；移出与打开并发时，要么先打开（移出被拒）、要么先移出（打开得到 `unknown-project`），没有半状态。
16. **统计。**仅 `manuscripts.binder/binder.xml` 列出的正文章节计入，`reference/`、内容文件夹 `*.content/index.md`、根目录普通 `.md`、活页夹内未列入清单的文件、隐藏目录与非 `.md` 均不计，读不出的章节文件计入 `unreadable`；活页夹不存在时为 0 字 0 篇，清单损坏时保留上次有效数并记诊断，修好后自动恢复；扫描期间的修改、目录移入与删除、`resync` 与清单变更都反映到结果里；最近编辑只跟踪正文章节，随改名跟到新地址、随移出或删除清空、重开后沿用；23:59 写的字算当天，00:05 写的字算次日的首笔；当天重开沿用基线，离线跨日后以记录总数作基线；从旧版全目录口径升级后自动重算并重定基线，不产生负净增。
17. **写入与停止。**两个写者冲突时较新的 `computedAt` 胜出；结果未知后重读核对；坏记录被条件 `reset`、原件在原件区；扫描未完成就停止不写记录，完成后停止写成并能在书架上看到。
18. **书架。**运行中的作品为 `fresh` 或 `counting`，停止后为 `stale` 并带统计时间，没有记录为 `none`；`idle-grace` 里按 `stale`；一部作品的身份文件损坏不影响别的作品；打包产物里 `nbook.projects` 的 `project` 入口随项目子进程启动，打开耗时与常驻内存按第 12 条重测。
19. **启动时打开。**打开作品 A、再打开 B，关掉窗口：经 `resume` 路由进 B（短名改过也对）；把 B 移出书架后经路由进书架；设置改成书架后有记录也进书架；记录损坏或登记表坏了都进书架并记诊断；新状态根上（没有记录）进书架。

20. **作品管理工具。** 主创会话调 `project_create` 出现审批询问；用户自建的、没有写工具的 Profile 会话里有 `project_list` 而没有 `project_create`；外部调用调 `project_create` 不询问，再发同样的调用得 `exists`（靠目录已存在）、只有一本；`project_add` 同一目录两次得同一项。
21. **`project` 参数。** 引用（id、短名）、登记路径、作品里的子目录、符号链接与末尾分隔符都找到同一本作品；未登记的路径得 `project-not-found`；会话没有作品又不给 `project` 得 `invalid-arguments`。
22. **检查。** 真实作品目录里造出清单不合法、有文件未列入、清单列了的文件缺失三种问题：`project_check` 逐条列出，带 `error` 时状态为 `error`、码 `check-failed`；应用没运行时命令行的离线检查给出同样的内置问题；参数是作品子目录时在线与离线都查整本；测试插件贡献的检查离线时是 `skipped`。
23. **修复。** `project_fix` 修掉“未列入”与“缺失”两种可修的，剩下的照报；写入的来源是调用它的会话；再跑一次没有新写入；内部会话里用户规则拒绝这本书时 `project_fix` 被拒；对未登记的作品得 `project-not-found`；应用没运行时命令行的 `--fix` 得 `no-instance`。
24. **登记交出文件访问。** 登记一个目录后，Agent 的文件工具能经 `projects://<短名>/…` 读写它；未登记的目录没有这个地址。

25. **模板可用性。** 内置五个模板在装齐 canon 时都被列出，顺序是长篇题材、示例书；去掉提供某一段的插件后，依赖它的模板不再列出，空白手稿不受影响；贡献 id 不带提供者前缀或声明形状不对的模板在登记期被拒。
26. **新建选模板。** 选 `xianxia` 新建：目录里有身份文件（主题色取封面预设）、项目层设置里的历法与示例条目；选 `blank` 得到只有身份文件的作品；未知模板、缺段、选项不合各得到对应的码，且没有留下目录；不带模板的新建与旧版一致。
27. **初始化失败清理。** 某一段在写了一半文件后失败（返回失败、抛错各一次）：整个作品目录不在、登记表不变、同名作品可以再建；初始化期间取消，清理后以取消原因 reject。
28. **canon 两段。** `world` 段写出的历法通过 `nb-time` 校验、世界里读得到示例条目；`urban` 不写设置文件；示例书段写出三章正文与世界条目、身份文件不变，目录非空时拒绝且不覆盖已有文件。
29. **远程合同。** `nbook.projects/projects` 为版本 9，`templates` 返回可用模板的展示声明（不含“初始化段”）。
30. **附加段。** 带 `sections` 新建：模板的段先跑、附加的段后跑；没有实现的段得到 `template-unavailable` 且没有留下目录；附加的段失败时整个目录不在、登记表不变。

Smoke：场景 1 由登记表与身份的合同测试在真实临时目录上运行；场景 2–10 由服务端宿主的合同测试以真实子进程与真实 WebSocket 运行（宽限期与截止用注入时钟或短参数）；场景 2–6、11 另在本机 Chrome 上由 `e2e/projects.e2e.ts` 运行；场景 12 由 `bun run smoke:server` 运行。场景 13–18 由 `identity.test.ts`、`manager.test.ts`、`registry.test.ts`、`projects-capability.test.ts`、`stats-tracker.test.ts`、`stats-writer.test.ts` 与 `projects.test.ts` 以真实临时目录、真实项目子进程与真实 Storage 运行，另在本机 Chrome 上由 `e2e/bookshelf.e2e.ts`（新建、加入、修改信息、移出）与 `e2e/bookshelf-stats.e2e.ts`（统计与继续写作）运行。场景 25 到 29 由 `registry.test.ts`、`templates.test.ts`、`projects.test.ts` 与 `template-sections.test.ts` 以真实临时目录、真实的世界宿主与真实的远程路由运行；选模板的界面不在本能力内，没有 e2e。

## 实现合同

- **公开入口**：`nbook/shared/projects`（宿主能力 `projectsKey` 与 `ProjectsService`、`ProjectLease`、`ProjectState`，项目实例里的 `currentProjectKey`，窗口里的 `windowProjectKey`）；`nbook/plugins/projects/shared/contracts`（远程合同 `projectsRemoteContract` 版本 2、`projectStatsRemoteContract`、`ShelfItemSchema` 与作品信息、统计快照的 schema、作品目录设置 `librarySetting`、命令 `OPEN_PROJECT_COMMAND`）、`nbook/plugins/projects/shared/stats-record`（`PROJECT_STATS_RECORD`）、`nbook/plugins/projects/shared/shelf`（界面类型与 `projectDisplayName`）；插件定义 `projectsBackendPlugin`、`projectsBrowserPlugin`。项目管理器（`createProjectManager`）与项目宿主是宿主内部，插件只经 `projectsKey` 使用。
- **owner 与依赖方向**：服务端宿主的项目管理器建在内核的子实例与租约（[`runtime.application`](application.md)）与远程路由之上，经 Bun IPC 连项目子进程；项目宿主（`src/project/`）在子进程里装配 `project` 位置的插件并给出 `currentProjectKey`。`nbook.projects` 后端依赖 `projectsKey`、配置（作品目录）、Storage（统计记录）与时钟（今天的日期），浏览器入口依赖命令面板的 `quickPickKey`、整页导航的宿主能力、配置、Storage（书架偏好）与时钟（刷新间隔）；宿主的共用代码不引用插件，`ProjectMetadata` 在 `nbook/shared/projects` 与合同的 schema 各有一份、形状相同。
- **关键不变量**：
  - 身份在项目目录的 `.nbook/project.json`，登记表在状态根；移动目录后 id 与短名不变，复制出的目录得到 `identity-conflict`（场景 1）。
  - 短名只在新登记那一支生成（`registry.ts`），已在登记表里的短名不重算；移出书架再加回才按当前规则得新短名，id 不变（场景 1，`registry.test.ts`）。
  - 项目代次单调、不复用；`stopping` 中的项目不复活，等子进程真实退出后以新代次创建（场景 5、6）。
  - 无租约访问只对服务端插件与 `running` 的项目放行，`idle-grace` 时得到 `denied` 且不唤醒项目；租约只归取得它的那次激活，入口停止即释放（场景 7、8）。
  - 服务端停止时先封闭新握手与新的打开，项目子进程先于服务端插件退出，超过截止的强制结束并记为外部终止（场景 10）。

## 证据

- 批准依据：[多实例运行时拓扑](../../proposals/multi-instance-runtime-topology.md) 第 2、3、4、8 节与第 11 节 K3 行，[ADR 0024](../../adr/0024-multi-instance-runtime-topology.md)（2026-10-07 `accepted`）；开发者 2026-10-07 在 [t54 实施计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t54-project-child-process/plan.md) 中确认：进程间通信用 Bun IPC、宽限期缺省 5 分钟且崩溃不自动重启、身份写在项目目录 `.nbook/project.json` 而登记表在状态根、短名登记后不变、不加防双开的锁、项目管理由宿主实现并以能力 `projectsKey` 提供、无租约访问只对服务端插件与 `running` 的项目放行、“打开项目”列表带项目目录路径；项目里的插件经宿主能力取项目目录依据 [ADR 0026](../../adr/0026-plugin-definitions-as-constants.md)（2026-10-08）。书架页的数据与操作（第 13–18 条）依据 [书架页](../../proposals/bookshelf.md)（2026-10-10 `accepted`），取舍见 [w00017 待确认清单](../../../.agents/works/w00017-application-runtime-architecture/pending-confirmations.md) 2026-10-10 的 t75 条目（按推荐先做，开发者 2026-10-14 整体追认）。 短名保留汉字的规则（输出 1）依据开发者 2026-12-03 在 [w00043 t32](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/README.md) 的决定；逐句核对见 w00043 t32 的 [`evidences/promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-check.txt)，补测见同目录 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-tests.txt)。
- 实现入口：[`manager.ts`](../../../packages/neuro-book/src/server/projects/manager.ts)（另有同目录的 `registry.ts`、`identity.ts`、`ipc.ts`）、[`project/start.ts`](../../../packages/neuro-book/src/project/start.ts)、[`projects/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/projects/backend/plugin.ts)（书架 [`backend/shelf.ts`](../../../packages/neuro-book/src/plugins/projects/backend/shelf.ts)）、[`projects/project/plugin.ts`](../../../packages/neuro-book/src/plugins/projects/project/plugin.ts)（统计 [`stats-tracker.ts`](../../../packages/neuro-book/src/plugins/projects/project/stats-tracker.ts)、[`stats-writer.ts`](../../../packages/neuro-book/src/plugins/projects/project/stats-writer.ts)）、[`projects/web/plugin.ts`](../../../packages/neuro-book/src/plugins/projects/web/plugin.ts)（书架页 [`web/shelf-page.ts`](../../../packages/neuro-book/src/plugins/projects/web/shelf-page.ts)）、[`shared/projects.ts`](../../../packages/neuro-book/src/shared/projects.ts)；作品管理工具与检查（输出 24 到 29）：[`backend/agent-tools.ts`](../../../packages/neuro-book/src/plugins/projects/backend/agent-tools.ts)、[`backend/check/run.ts`](../../../packages/neuro-book/src/plugins/projects/backend/check/run.ts)、[`backend/check/identity.ts`](../../../packages/neuro-book/src/plugins/projects/backend/check/identity.ts)、[`backend/check/registry.ts`](../../../packages/neuro-book/src/plugins/projects/backend/check/registry.ts)、[`backend/check/disk.ts`](../../../packages/neuro-book/src/plugins/projects/backend/check/disk.ts)、[`shared/check.ts`](../../../packages/neuro-book/src/plugins/projects/shared/check.ts)、[`find.ts`](../../../packages/neuro-book/src/server/projects/find.ts)
- 合同测试：[`registry.test.ts`](../../../packages/neuro-book/src/server/projects/registry.test.ts)（场景 1、14、15）、[`identity.test.ts`](../../../packages/neuro-book/src/server/projects/identity.test.ts)（场景 13）、[`manager.test.ts`](../../../packages/neuro-book/src/server/projects/manager.test.ts)、[`projects-capability.test.ts`](../../../packages/neuro-book/src/server/projects/projects-capability.test.ts)、[`server-projects.test.ts`](../../../packages/neuro-book/src/server/server-projects.test.ts)、[`window.test.ts`](../../../packages/neuro-book/src/web/host/window.test.ts)（场景 2–10）、[`projects.test.ts`](../../../packages/neuro-book/src/plugins/projects/projects.test.ts)（场景 11、18）、[`stats-tracker.test.ts`](../../../packages/neuro-book/src/plugins/projects/stats-tracker.test.ts)（场景 16）、[`stats-writer.test.ts`](../../../packages/neuro-book/src/plugins/projects/stats-writer.test.ts)（场景 17）、[`shelf-page.test.ts`](../../../packages/neuro-book/src/plugins/projects/shelf-page.test.ts)（书架页的取数与动作）；作品管理工具与检查（输出 24 到 29、验收 20 到 24）：[`agent-tools.test.ts`](../../../packages/neuro-book/src/plugins/projects/agent-tools.test.ts)、[`shared/check.test.ts`](../../../packages/neuro-book/src/plugins/projects/shared/check.test.ts)、[`find.test.ts`](../../../packages/neuro-book/src/server/projects/find.test.ts)；作品模板（输出 30 到 34、验收 25 到 29）：[`shared/templates.test.ts`](../../../packages/neuro-book/src/plugins/projects/shared/templates.test.ts)（声明、可用性、选项）、`registry.test.ts` 的新建初始化三条（阶段先后、写到一半失败清理、取消）、`projects.test.ts` 的“作品模板”与“接真实的 canon 段”两组、[`template-sections.test.ts`](../../../packages/neuro-book/src/plugins/canon/template-sections.test.ts)（canon 两段读回）
- Smoke：[`projects.e2e.ts`](../../../packages/neuro-book/e2e/projects.e2e.ts)（场景 2–6、11）、[`bookshelf.e2e.ts`](../../../packages/neuro-book/e2e/bookshelf.e2e.ts) 与 [`bookshelf-stats.e2e.ts`](../../../packages/neuro-book/e2e/bookshelf-stats.e2e.ts)（场景 13–18 的用户路径）、[`smoke-server.ts`](../../../packages/neuro-book/scripts/smoke-server.ts)（场景 12，S7）；实测见输出第 12 条；作品管理工具与检查：[`agent-tools.test.ts`](../../../packages/neuro-book/src/plugins/projects/agent-tools.test.ts)（`bun test src/plugins/projects`）
