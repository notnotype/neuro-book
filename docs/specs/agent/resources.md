---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.resources
owners:
  - nbook.agent
---

# Agent 的资源地址

## 目标与非目标

给 Agent 会话一套按资源地址读写的视图：会话自己的工作区、Profile 的笔记、临时目录、其它会话、其它书、产品文档。地址经文件服务（[`workspace.resources`](../workspace/resources.md)）分派，`nbook.agent` 注册其中五个方案，并把“当前这一个”的单数地址改写成全局地址。Agent 的文件工具与内核的资源接口都经这里读写。有归属的会话另有归属插件登记的单数地址与自有根（输出 22），例如 bot 的主对话里的 `bot://`。

不承诺：

- `history://`（文件的旧版本）与 `mcp://`（MCP 资源）；
- 插件声明自己的文档目录；
- 审批：这里只判能不能写（输出 4），不给地址分类；写哪里要问、哪里不问由审批决定（[`agent/permissions.md`](permissions.md) 输出 7、26）；
- 已知限制：授权只在文件服务入口按路径做，Agent 的 shell 直接操作真实目录（可以换符号链接、读写任何地方），不受这里的规则约束；临时目录只在服务端启动时清理；浏览器打开旧消息里没有记下全局地址的单数地址时按会话此刻的 Profile 改写（输出 21）。`ask` 下写一个展开不了的单数地址（得 `no-owner-root`）同写不存在的方案（`unknown-scheme`）一样先问，批准之后才交回失败。
- 已知限制：登记表卡住时打开会话同样不等短名表的读，但没有测试断言这一半（`sample.test.ts` 只覆盖激活）；
- 已知限制：别的会话读到这个会话日志里的 `project://`，指的是日志所属会话的作品，不是读它的会话的作品；失败结果里夹带的文件片段若恰好含本书的全局地址，也会写成 `project://`。

## 术语与参与者

- **全局地址**：文件服务认得的地址，例如 `sessions://<会话 id>/home/plan.md`。
- **单数地址**：指“当前这一个”的地址：`project://`、`session://`、`profile://`、`tmp://`，只在 Agent 会话里有意义，使用前改写成全局地址。另有归属插件登记的单数地址（输出 22），只在归属那个插件的会话里有意义。
- **归属插件**：会话头 `owner.plugin` 写的插件（[`agent/sessions.md`](sessions.md) 输出 23）；fork 出来的会话与子会话没有归属。
- **主项目**：会话建立时所属的项目（会话头的 `project`）；没有时 `project://` 不可用。
- **会话的资源视图**（`SessionResources`）：按一个会话构造、交给这个会话的工具与内核的读写入口；是写入接口的会话绑定版（输出 10）。

## 输入与前置条件

单数地址的改写：

| 单数地址 | 全局地址 |
|---|---|
| `project://<路径>` | `projects://<主项目 id>/<路径>` |
| `session://<路径>` | `sessions://<当前会话 id>/home/<路径>` |
| `profile://<路径>` | `profiles://<当前 Profile>/<路径>` |
| `tmp://<路径>` | `temps://<当前会话 id>/<路径>` |
| `<登记的名字>://<路径>` | `<登记的方案>://<owner.id>/<路径>`，只在归属插件登记了这个名字的会话里（输出 22），例如 bot 主对话里的 `bot://<路径>` 是 `bots://<bot id>/<路径>` |

归属插件的单数地址与自有根经贡献点 `agent.ownerRoots` 登记：声明写在插件描述的顶层（只有声明，没有实现），贡献 id 以插件 id 加 `.` 开头（例如 `nbook.bots.bot`），单数地址的名字在声明里：

```ts
interface AgentOwnerRootDeclaration {
    name: string;                    // 单数地址的名字，例如 "bot"
    scheme: string;                  // 改写到的方案，例如 "bots"
    own?: {except?: string[]};       // 给了就是自有根；except 是根下不算自有目录的路径（相对根，不以 / 开头、结尾）
    shared?: true;                   // 同一个 owner.id 的几个会话都写这个根：write 覆盖已有文件前先核对
}
```

`nbook.agent` 注册的方案（每个方案的根是虚拟目录，根下第一段是挂载点，挂载点是一个真实目录）：

| 方案 | 根的说明与条目 | 挂载点 | Agent 可写的 |
|---|---|---|---|
| `sessions://` | 最近使用的会话，至多 200 个：id、标题、Profile、更新时间；不列后台会话，按 id 仍可读 | `<会话 id>` → 会话目录，只露出 `session.jsonl`（所有调用方只读）与 `home/` | 自己的 `home/`，但 `home/attachments/`、`home/artifacts/` 除外 |
| `profiles://` | Profile 目录：key、名称、来源、可不可用 | `<key>` → 这个 Profile 的笔记目录 | 当前 Profile 的 |
| `temps://` | 已经有临时目录的会话（会话目录也还在的）：id，会话列表里有的另带标题、Profile 与更新时间；按最近使用排，列表里没有的（例如已归档的）排在后面 | `<会话 id>` → 这个会话的临时目录 | 自己的 |
| `docs://` | 说明与 `builtin`、`agent` 两个条目 | `builtin` → 产品文档（插件 SDK 的作者文档在 `builtin/sdk/`）；`agent` → Agent 插件的文档 | 无 |
| `skills://` | Skill 目录：id、名字、说明、状态，对读它的会话标出能不能 `$` | `<Skill id>` → 那个 Skill 的目录 | 无 |

`projects://` 与 `user://` 由文件服务自己提供（[`workspace.resources`](../workspace/resources.md)）；Agent 对两者都可读写。

前置条件：会话的资源视图只由 `nbook.agent` 按内核给的会话上下文（会话 id、当前 Profile、主项目；归属）构造，不经共享服务交给别的插件。

## 输出与可观察行为

1. **改写**：单数地址按上表改写；全局地址原样通过；本机绝对路径按输出 25。路径先按资源地址的规则校验（含 `.`、`..`、空段等为 `invalid-address`），校验之后才拼接，不做去点段。没有主项目时 `project://` 为 `no-project`。有主项目时，`projects://<主项目的短名>`（与短名精确相等，不转小写、不解码）与它下面的地址改写成 `projects://<主项目 id>` 的写法，同 `project://` 的改写结果。短名取自 Agent 入口按登记表维护的一张表，每次改写时现查、不假定短名不变（作品移出书架再加回会得到新短名，[`runtime/projects.md`](../runtime/projects.md) 输出 15）；工具、审批、内核资源接口与审批预览查同一张表，所以审批与执行判到同一本书。表在激活时与打开会话时发起读，都不等它完成；登记表卡住不挡住激活。别的作品的短名写法原样通过。查不到主项目的短名时不改写，并写诊断 `agent.project-name-unknown`（同一项目不重复写）；登记表读不了写 `agent.project-names-unavailable`。
2. （已删除）
3. **读写**：资源视图的方法见输出 10，改写后经文件服务调用，并注明代表这个会话；写入的来源记为该会话（[`workspace.resources`](../workspace/resources.md) 的写入来源）。每个方法收调用方的 `signal`。
4. **权限**：按上表判断，Agent 写不可写的位置为 `permission-denied`；会话目录里 `session.jsonl` 与 `home/` 之外的文件为 `protected-path`，列出时也不出现。经符号链接落到不可写或受保护的位置，与直接访问那个位置同样处理。宿主写的子目录（`home/` 下的 `attachments/`、`artifacts/`、`jobs/`）按名字比较不分大小写：`session://Attachments/a.txt` 与 `session://ATTACHMENTS/a.txt` 同 `session://attachments/a.txt`，Agent 写为 `permission-denied`，浏览器调用方照常可写（输出 18）。第一段在 Windows 上可能是别名的（判法同 [`permissions.md`](permissions.md) 输出 26：结尾的点或空格、像短名的、含 `:` 的）同样按宿主写的子目录处理。这份名单与判断只有一份，方案登记的授权与审批的自有目录（宿主布局 `own.except`，[`harness/host-kit.md`](../harness/host-kit.md) 输出 10）都用它。
5. **虚拟根**：列出 `sessions://`、`profiles://`、`temps://`、`docs://`、`skills://` 的根，得到说明与条目，每个条目带全局地址；读根得到同一份内容的文字（说明，加每个条目一行）；写根为 `permission-denied`；取根的真实路径为 `unsupported-capability`。
6. **按需建目录**：挂载点的真实目录还不存在时，读为 `not-found`、列出为空；第一次写、新建或取真实路径时建好（Profile 的笔记目录、会话的临时目录、会话的 `home/`）。被拒的请求不建任何目录。
7. **临时目录**：每个会话一个，在系统临时目录下按状态根分区（同一用户的两个状态根互不影响）。服务端启动时删除本状态根分区里已不存在或已归档的会话的目录；归档当下不删。
8. **产品文档**：`docs://builtin/sdk/README.md` 是插件 SDK 的作者文档，`docs://builtin/sdk/GUIDELINES.md` 是插件规范（命名、版本、发布物、README 与许可、安全与隐私），其中链接的附表与 Spec 都在 `docs://builtin/sdk/` 下可读；开发时与安装后读到的是同一份生成产物。
9. **内核的资源接口**：内核的 `resolve` 返回改写后的全局地址（校验不过的原样返回）；`read` 读文本，`not-found` 时为空，其它失败抛出。抛出的错误带失败码（`ResourceReadError.code`，例如 `no-project`、`permission-denied`、`not-text`），调用方按码判断。
10. **写入接口的会话绑定版**：资源视图是写入接口（[`workspace.resources`](../workspace/resources.md) 的“写入接口”）按会话绑定的版本：方法、参数、结果与失败码都同写入接口，改写照第 1 条；只有写与文件操作按第 4 条判权限，读与列出按方案的读授权（读别的会话的 `session.jsonl`、`docs://` 与虚拟根照旧可以）；来源记为该会话；不另有一套方法。作品以外的本机绝对路径只支持其中的读、列出与写（输出 25）。`call(ctx, {title?, note?})` 交回绑定一次工具调用的门面：来源另带这次调用的条目 id（planned：改为这次调用的 `invocation`，跨回复唯一；`callId` 只在同一条回复里不重复），工具调用的 `signal` 合进每次调用，这次调用里的写入与文件操作自动成一个操作分组，标题缺省为工具 id，工具可以给。
11. **宿主写全文**：`artifacts/` 只有宿主能写。工具工厂的 `services.artifacts.save(label, write)` 以宿主身份（来源是 `nbook.agent`，不代表会话）在这个会话的 `artifacts/` 下新建一份全文：文件名由它生成（`<label>-<uuid>.log`），写入函数正常结束即提交，交回全局地址；`label` 只收单段、不含路径分隔符，否则 `invalid-address`。它不收工具调用的取消信号，入口停止时才丢弃。

12. `home/jobs/` 只有宿主能写：后台命令的输出（[`jobs.md`](jobs.md) 输出 7）写在这里，Agent 经资源视图写 `jobs/` 下得 `permission-denied`，读照常。
13. `sessions://` 的根是平铺的一层，子会话与别的会话并列，地址不带层级（会话视图按主会话分组是界面自己的画法，[workbench.files-explorer](../workbench/files-explorer.md) 的“会话视图”）。它先列有关的会话：读它的会话的父会话、子会话、兄弟会话排在前面，各带状态（运行中、等用户、空闲），子会话另列派它的调用 id（子会话的标题是 `name` 或 `prompt` 的开头）；状态不靠打开会话取得；之后按最近使用，合计仍至多 200 个，不重复，不列后台会话。
14. `profiles://` 的根每项多一列“可派”或“不可派”：按读它的会话的 Profile 的白名单（[`subagents.md`](subagents.md)）。
15. `skills://` 的根列出 Skill 目录，挂载点 `<Skill id>` 是那个 Skill 的目录：能读、能列、能取真实路径，Agent 不可写；根与挂载点的细则见 [`skills.md`](skills.md) 输出 23、24。
16. 全局对象的文档：`docs://` 的根多一个条目 `eval`；`docs://eval/<对象名>.md` 读到这个对象的说明：一行摘要、插件写的说明、每个方法由参数与 `returns` 生成的 TypeScript 签名加方法的说明（[`eval.md`](eval.md)）。列出 `docs://eval` 得到已登记的对象。只读；对象没登记为 `not-found`。
17. 代码里调用的写入：工具在嵌套调用里（[`harness/runtime.md`](../harness/runtime.md) 输出 90）经 `call(ctx)` 写入时，来源另带的条目 id 是嵌套调用的 id；同一个父调用里的嵌套调用写入的文件成一个操作分组，标题缺省为父调用的工具 id。
18. **浏览器调用方**：浏览器经 `nbook.files/schemes`（[`workspace.resources`](../workspace/resources.md) 的“浏览器访问已注册的方案”）访问这几个方案时不代表任何会话，不受 Agent 的写入限制：能写每个会话的 `home/`（含宿主写的 `attachments/`、`artifacts/`、`jobs/`）、每个 Profile 的笔记与每个会话的临时目录；`session.jsonl` 与虚拟根对它也只读，会话目录里 `home/` 之外的位置同样为 `protected-path`（会话的挂载点那一层不能新建），挂载点本身不能改名、移动、删除（结构性保护）；`docs://`、`skills://` 对它只读。删除、改名、移动按写判，复制的源按读判。
19. **浏览器的呈现与订阅**：`sessions://`、`profiles://`、`temps://` 在 `agent` 组，组内依次排；`skills://`、`docs://` 在 `reference` 组（与 `stickers://` 一起，依次为 `skills://`、`stickers://`、`docs://`）。`sessions://` 的重点子目录是 `home/`，订阅一个会话只跟踪 `home/` 下的变化，日志的追加不触发事件；`sessions://`、`temps://` 的挂载点对应会话，`profiles://` 的对应 Profile。会话的 `home/` 是随建子目录：浏览器不能改名、移动、删除它。
20. **根的变化**：有人订阅根时，这些情况推根的 `changed`：`sessions://` 有新会话（含 fork 出的；订阅之后已有会话第一次有活动时也推一次，新会话靠这个出现）、会话改标题或归档；`profiles://` 的 Profile 目录增删或改名；`temps://` 的容器里新建或删除了临时目录（含 shell 与外部程序在运行期做的）、会话改标题或归档，以及经文件服务第一次建出某个会话的临时目录；`skills://` 的 Skill 目录变了（新增、删除、改了 `SKILL.md`）。会话里每次运行的活动不推。
21. **工具结果里的地址**：内置的 `write` 与 `edit` 在结果的 `details.files` 里记下 `[{address, status}]`（`status` 为 `written` 或失败），界面按它打开改到的文件（[`agent.conversation`](conversation.md) 输出 58）。`details.files` 的 `address` 记会话写法：主项目的文件是 `project://<路径>`，其余是全局地址（[`agent.builtin-tools`](builtin-tools.md) 输出 1）；拿这些地址去比对的消费者，主项目的文件要先经输出 1 的改写，不能直接与全局地址比。没有这份记录的旧消息与回复正文里的单数地址，由浏览器按消息所属的会话与这个会话此刻的 Profile 改写（规则同输出 1，`project://` 除外）；会话换过 Profile 或经 fork 后，旧消息里的 `profile://` 可能指到别处，这是已知限制。归属插件登记的单数地址（输出 22）同样由浏览器按消息所属会话的会话头 `owner` 与同一份登记改写；会话头的快照还没到、不知道归属时原样交给编辑器。
22. **归属插件的单数地址与自有根。** 贡献点 `agent.ownerRoots`（“输入与前置条件”）由 `nbook.agent` 在服务端与浏览器两端都定义；声明在插件描述的顶层，两端看到同一批：
    - 只收内置插件的声明（插件 id 以 `nbook.` 开头）。`name` 要是合法的方案名，不能是 `project`、`session`、`profile`、`tmp`、`user`、`projects`；`except` 的每一项要是合法的相对路径。不合的这一条不生效，服务端写诊断 `agent.owner-root-invalid`；两个插件登记同一个 `name` 时两条都不生效，服务端写诊断 `agent.owner-root-conflict`（结果不随加载顺序变）。`name` 也不能与任何方案同名（否则会遮住那个方案的全局地址）：方案与单数地址都只收内置插件，这一条由内置插件集合的测试守住，运行时不另查（浏览器看不到方案的声明，两端查不出同一个结果）。
    - 登记在进程生命期内不变：两端各在 `nbook.agent` 的入口激活时按已接受的声明算一次（同 `agent.evalObjects`），诊断只在服务端写一次。
    - 改写：名字有生效的登记、会话的 `owner.plugin` 是登记它的插件时，`<名字>://<路径>` 改写成 `<scheme>://<owner.id>/<路径>`，路径照输出 1 先校验再拼接；名字有生效的登记、会话没有归属或归属的是别的插件时为 `no-owner-root`。名字没有生效的登记时它不是单数地址，地址原样交给文件服务（通常得 `unknown-scheme`）。改写只给出地址，不给写的权限，也不看方案此刻在不在：登记的插件的服务端入口没有激活或已停止、方案不在时，改写照旧，请求得 `unknown-scheme`；能不能写由方案的授权判（例如 [`bots/memory.md`](../bots/memory.md) 输出 2）。
    - 一个会话的工具、内核的资源接口、审批钩子、审批向导的预览、内置工具与 `eval` 的工作目录与布局变量用同一份登记：同一个地址在这几处改写成同一个全局地址，自有目录相同。
    - 自有根：声明带 `own` 时，这个会话的自有目录（[`agent/permissions.md`](permissions.md) 输出 26，宿主布局的 `own`）多一个根 `<名字>://`，`except` 的每一项作为 `<名字>://<项>` 加进例外，判法与宿主写的子目录相同（等于它或在它下面都不算，名字不分大小写）。不满足改写条件的会话不加这个根，所以它的自有目录照旧可用。
    - 共用的根：声明带 `shared: true` 时，`<名字>://` 进这个会话布局的 `sharedWrites`（[`harness/host-kit.md`](../harness/host-kit.md) 输出 10），`write` 覆盖其中已有的文件前先核对（[`builtin-tools.md`](builtin-tools.md) 输出 9）。不满足改写条件的会话没有它。
    - `fork` 出的会话与子会话没有归属，用不了这些单数地址，要读就写全局地址。
23. **Agent 读 `projects://` 的根**：经会话的资源视图列出或读 `projects://` 的根时，主项目那一项的地址写 `project://`，其余各项照旧写 `projects://<短名>`；所有条目都不带项目 id（条目的元数据里也没有）。读根得到的文字与列出得到的条目一致。文件服务自己的虚拟根与浏览器看到的根不变。
25. **本机绝对路径。** 会话的资源视图收本机绝对路径（写法与规范化见 [`harness/host-kit.md`](../harness/host-kit.md) 输出 15），能读写这台电脑上本用户权限够得着的任何文件：
    - 路径按字面落在一部已登记的作品目录里时，改写成 `projects://<作品 id>/…`（嵌套登记时取最里面的一部），之后与资源地址完全一样：写锁、来源、权限、规则与 `project://` 的呈现都相同。作品的目录取自输出 1 的同一张表。相对部分不合资源地址的规则时不改写，按本机路径处理。
    - 其余的绝对路径不经文件服务：读、列出、取真实路径与写（`write`、`stage`、`update`）照做，不加写锁、不记来源、不成操作分组。改名、移动、复制、删除与建目录为 `unsupported-capability`。
    - **作品的控制目录仍然受保护**：真实路径（解析过链接）在任何一部已登记作品的 `.nbook/` 里时，读写都是 `protected-path`，什么都不改。名字不分大小写；写之前重读登记表，并另按目录的身份比对，所以经链接、绑定挂载、不分大小写的文件系统换个写法也绕不过去。
    - `readPath` 收绝对路径时原样解析，不改写成作品地址，所以在作品的上级目录里搜索不会把每部作品都打开。
    - 浏览器调用方不收绝对路径（输出 18 只列登记的方案）。

## 状态与转换

本能力不引入持久状态。

时序与寿命：

- 资源视图跟着内核的会话上下文：会话换 Profile 后，内核按新上下文重建工具与资源视图，`profile://` 随之指向新的 Profile。
- 挂载点按需打开、空闲回收，寿命由文件服务管理（[`workspace.resources`](../workspace/resources.md)）；资源视图不持有它们。
- 临时目录在服务端运行期间不被清理；归档的会话的临时文件留到下次启动。

## 副作用与数据

- Profile 的笔记目录：`<状态根>/agent/profiles/<key>/`，跨项目，不随书走。
- 会话的工作区：`<状态根>/agent/sessions/<会话 id>/home/`；`attachments/` 由宿主写入用户上传的附件，`artifacts/` 由宿主写入工具大结果的全文。
- 临时目录：`<系统临时目录>/nbook/<状态根标记>/sessions/<会话 id>/`；`nbook` 已被别的用户占用时用 `nbook-<用户 id>`。三层容器建时权限只给本用户，使用与删除前逐层核对是本用户的真实目录（不是链接、文件或别人的目录），不符合时 `temps://` 不可用并写诊断。
- 产品文档：开发时在包的 `dist/docs/`，安装后在应用包的同名目录，只读。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `invalid-address` | 地址或路径不合法 | 修正地址 |
| `no-project` | 会话没有主项目，用了 `project://` | 改用全局地址或别的方案 |
| `no-owner-root` | 这个单数地址有生效的登记，会话却没有对应的归属（输出 22） | 改用全局地址 |
| `permission-denied` | Agent 不能写这个位置，或写虚拟根 | 不重试 |
| `protected-path` | 会话目录里不露出的文件 | 不重试 |
| `unsupported-capability` | 方案或位置不支持这个操作（例如虚拟根的真实路径） | 不重试 |

其余失败码沿 [`workspace.resources`](../workspace/resources.md)。

## 边界与兼容

- 公开面：`agent.tools` 工具工厂的 `services.resources`（[`agent.contributions`](contributions.md)）与内核的资源接口；`AgentService` 不交出资源视图。`services.resources` 没有 `classify`、共用合同没有 `ResourceClass`：两者已删，是插件 API 的不兼容改动，记在“不兼容的改动”。
- 单数地址只在 Agent 一侧有意义；交给模型与工具结果里的地址，主项目的文件是 `project://<路径>`，其余是全局形式；内核的资源接口的 `resolve`（输出 9）与文件服务看到的仍是全局地址。
- 信任边界：同进程的插件受信任（ADR 0027）；文件服务只接受 `nbook.agent` 注明代表哪个会话，资源视图不经共享服务交出，别的插件无法替会话读写。

## 验收与 Smoke

1. 会话 A 经工具写 `session://plan.md`、读 `sessions://<A>/home/plan.md` 得到同样内容，来源为 A；A 写 `sessions://<B>/home/x` 为 `permission-denied`；A 读 `sessions://<B>/session.jsonl` 成功、写它被拒；A 在自己的 `home/` 里建指向 `session.jsonl` 的链接后经链接写被拒。
2. 没有主项目的会话用 `project://` 为 `no-project`；有主项目的会话经 `project://` 写书，项目实例里记下的来源为该会话。
3. 会话换 Profile 后，`profile://` 指向新 Profile，旧 Profile 的笔记变为只读。
4. 两个状态根并存，各有会话的临时文件；其中一个重启后只清掉自己分区里已归档的会话目录，另一个的文件不变。
5. 从应用包解出的安装布局中读 `docs://builtin/sdk/README.md`，并跟进其中一条附表与一条 Spec 链接。
6. `services.artifacts` 用同一个 `label` 存两份都成功、互不覆盖；Agent 经资源视图写 `artifacts/` 仍被拒。一个测试工具在一次调用里经 `call(ctx)` 写两个文件、删一个文件：浏览器订阅收到的三条事件来源都是该会话、带这次调用的条目 id 与同一个组；经 `session://` 写与经 `sessions://<自己>/home/` 写结果相同；写别的会话的 `home/` 仍为 `permission-denied`，写 `docs://` 为 `unsupported-capability`。
7. 浏览器访问 Agent 的方案：`sessions://` 的根带标题与 Profile；浏览器能写宿主写的附件目录；`session.jsonl` 与 `home/` 本身删不掉；新会话、改标题与 fork 时根推 `changed`。
8. 临时文件的根列出已有临时目录的会话；会话第一次写 `tmp://` 后根推 `changed`、出现这个会话；外部在容器里新建、删除临时目录时根也推 `changed`。
9. 放进一个 Skill 后，订阅着的 `skills://` 的根推 `changed`。
10. `write` 新建一个文件，结果的 `details.files` 是 `[{address: <地址>, status: "written"}]`；界面按结果里记下的地址列出改到的文件，`edit` 写失败的那一项不算。写的是主项目里的文件时，`address` 是 `project://<路径>`。
11. Agent 经资源视图写 `session://Attachments/a.txt`、`session://ARTIFACTS/x`、`session://Jobs/y` 都为 `permission-denied`，不在磁盘上留下文件；浏览器调用方写 `sessions://<会话>/home/Attachments/a.txt` 成功。
12. 一个内置测试插件在描述顶层登记 `agent.ownerRoots`（`name: "box"`，方案 `boxes`，自有根、`except: ["lock.md"]`），在服务端入口登记方案 `boxes`，并建一个归属自己、`id` 为 `b1` 的会话：这个会话里 `box://a.md` 改写成 `boxes://b1/a.md`，布局的自有目录多了 `box://`、例外多了 `box://lock.md`；`ask` 下经真实 `write` 写 `box://a.md`，`toolStarted.approval` 的来源是 `own`，审批向导的预览算得出写 `box://lock.md` 的改动；同一插件派的子会话与普通会话用 `box://a.md` 得 `no-owner-root`，自有目录与原来相同；测试插件不登记方案 `boxes` 时（方案不在）`box://a.md` 照样改写、读得 `unknown-scheme`；另一个内置插件也登记 `name: "box"` 时两条都不生效、有 `agent.owner-root-conflict`，`box://a.md` 原样交给文件服务；登记 `name: "session"` 的与第三方插件的登记不生效、有 `agent.owner-root-invalid`。浏览器按真实的声明（不用替身）打开这个会话的消息里的 `box://a.md` 时打开 `boxes://b1/a.md`。启动全部内置插件，`agent.ownerRoots` 的名字与 `files.schemes` 的方案名不相交。

Smoke：浏览器一侧见 [`workbench.files-explorer`](../workbench/files-explorer.md) 与 [`agent.conversation`](conversation.md)；服务端由 `plugins/agent/resources.test.ts` 经真实插件宿主覆盖，工具读写由 `plugins/agent/builtin-tools.llm.test.ts` 接真实模型覆盖。

## 实现合同

- **公开入口**：`nbook/plugins/agent/shared/resources`（`SessionResources`、`SessionArtifacts`、`AgentToolServices`）；工具工厂的形状在 `nbook/plugins/agent/shared/points`（`AgentToolImplementation.create(context, services)`）。五个方案经 `nbook.files` 的贡献点 `files.schemes` 注册，读写都经写入接口（[`workspace.resources`](../workspace/resources.md)），浏览器经 `nbook.files/schemes`。单数地址改写成全局地址的规则（`project://` 除外）在 `nbook/plugins/agent/shared/addresses` 的 `agentGlobalAddress`，服务端的资源视图与浏览器的对话侧共用。贡献点 `agent.ownerRoots`、声明类型与挑出生效登记的函数在 `nbook/plugins/agent/shared/owner-roots`（两端共用），服务端的资源视图与浏览器的对话侧都按它改写。
- **owner 与依赖方向**：`nbook.agent` 的服务端入口注册方案、建临时目录的容器并在注册之前做启动清理，按内核给的会话上下文构造资源视图；它依赖 `nbook.files` 的写入接口，Files 不依赖它。资源视图就是交给 nb-harness 宿主套件的 `SessionFiles`（[`harness/host-kit.md`](../harness/host-kit.md)）的 NeuroBook 实现（`backend/resources.ts` 的 `sessionFiles`、`filesFor` 与会话布局）；内核的资源接口由套件的 `kernelResources` 在它上面建出。主项目的短名写法（`projects://<短名>/…`）由资源视图按 Agent 入口维护的短名表每次现查着改写（输出 1；`backend/resources.ts`、`backend/project-names.ts`）；工具、审批、内核资源接口与审批预览用 `backend/agent.ts` 里同一个表实例，表的读在激活与打开会话时发起、不等（`permissions.test.ts`、`builtin-tools-project.test.ts` 的短名用例）。
- **关键不变量**：
  - 资源视图只经工具工厂的 `services.resources` 与内核的 `SessionEnv.resources` 交出，`AgentService` 不交出：别的插件拿不到能代表会话的读写（`resources.test.ts`“各方案对 Agent 的权限”）。
  - 单数与全局写法的权限结果相同；单数地址先校验路径再拼接，不做去点段（输出 1、4，`resources.test.ts`“改写与分类”）。
  - 宿主写的子目录名单只有一份（`backend/host-written.ts`）、按名字不分大小写判，方案登记的授权与会话布局的 `own.except` 都取它（输出 4，`resources.test.ts`“各方案对 Agent 的权限”的验收 11）。
  - 归属插件的登记表在 `nbook.agent` 激活时建一次，资源视图、会话布局与审批的工厂都要它作参数（必填）：漏接一处就编译失败，不会有一处展开不了 `bot://`（输出 22）。
  - 会话目录只露出 `session.jsonl` 与 `home/`，经链接落到别处与直接访问同样判定；Agent 只能改动自己的位置；浏览器的删除、改名、移动按写判定（Agent 的写入接口没有这三种操作）（输出 4、18，`resources.test.ts`、`files/schemes.test.ts`“授权”）。
  - 启动清理只删能确定的：索引说已归档的，或会话目录已不在的；索引读不了的会话照样保留，容器逐层核对是本用户的真实目录（输出 7，`resources.test.ts`“验收 4”）。

## 证据

- 批准依据：开发者 2026-10-28 定稿的第三版设计与 2026-10-30 的三条后续修改（[w00032 t08](../../../.agents/works/w00032-agent-integration/tasks/t08-resources-home/README.md) 的“决定”）；2026-11-02 的实施前决定与第三轮设计审查后的改判（同一 README 的“实施前的决定”、[计划](../../../.agents/works/w00032-agent-integration/tasks/t08-resources-home/plan.md)）；开发者 2026-11-02 批准晋升为 `implemented`。输出 10、11 与验收 6 依据 [文件访问与改动记账](../../proposals/file-access-and-history.md)（2026-11-02 `accepted`）的第 1 阶段与 [w00032 t12](../../../.agents/works/w00032-agent-integration/tasks/t12-builtin-tools/README.md) 的计划，开发者 2026-11-04 批准晋升。输出 18–21 与验收 7–10 依据开发者 2026-11-27 在 [w00058 t01](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/README.md) 的“决定”（浏览器可以改 `home/` 下的全部，挂载点那一层不能改名删除）与 [t01 计划](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/plan.md)的“关键设计”。归属插件的单数地址与自有根（输出 22、验收 12 与相关句）依据 [提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 1、10 小节与第六节对本 Spec 的预期改动，实现见 [w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md)，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。去掉分类（输出 2、10）与宿主写的子目录不分大小写（输出 4、验收 11）依据 [提案：Agent 审批简化](../../proposals/agent-approval-simplification.md) 与 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md)，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。 工具结果里主项目的文件写 `project://`、`projects://` 根的列表（输出 21、23，边界与兼容）依据开发者 2026-12-03 在 [w00043 t32](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/README.md) 的决定，逐句核对见 w00043 t32 的 [`evidences/promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-check.txt)，补测见同目录 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-tests.txt)。本书的短名写法改写成 `project://` 的全局地址（输出 1 的有主项目时一句）依据开发者 2026-12-03 在 [w00043 t33](../../../.agents/works/w00043-neurobot/tasks/t33-project-short-name-approval/README.md) 的决定，逐句核对见 w00043 t33 的 [`evidences/promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t33-project-short-name-approval/evidences/promotion-check.txt)，补测见同目录 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t33-project-short-name-approval/evidences/promotion-tests.txt)。
- 批准依据：输出 25依据开发者 2026-12-25 的决定（解除 Agent 与 Bot 的多余限制，“全套放开”），经 Orca 协调者转达。
- 实现入口：[`backend/resources.ts`](../../../packages/neuro-book/src/plugins/agent/backend/resources.ts)（改写、会话布局与 `SessionFiles` 的实现；`projects://` 根里主项目写 `project://` 的 `agentProjectsRoot` 与 `present`；主项目短名写法的改写）、[`backend/project-names.ts`](../../../packages/neuro-book/src/plugins/agent/backend/project-names.ts)（短名表与两条诊断）、[`backend/agent.ts`](../../../packages/neuro-book/src/plugins/agent/backend/agent.ts)（表实例的建立与读的发起，工具、审批与内核资源接口共用）、[`backend/host-written.ts`](../../../packages/neuro-book/src/plugins/agent/backend/host-written.ts)（宿主写的子目录，方案授权与自有目录共用）、[`shared/owner-roots.ts`](../../../packages/neuro-book/src/plugins/agent/shared/owner-roots.ts)（归属插件的登记、改写与自有根，两端共用）、[`web/session-host.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-host.ts)（浏览器按归属改写）、nb-harness 的 [`kit/files/index.ts`](../../../packages/nb-harness/src/kit/files/index.ts)（内核资源接口 `kernelResources`）、[`backend/schemes.ts`](../../../packages/neuro-book/src/plugins/agent/backend/schemes.ts)（五个方案、对浏览器的授权、呈现与根变化通知）、[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/agent/backend/plugin.ts)（根变化通知的来源）、nb-harness 的 [`kit/tools/write.ts`](../../../packages/nb-harness/src/kit/tools/write.ts)（结果记下会话写法的地址）、[`backend/temps.ts`](../../../packages/neuro-book/src/plugins/agent/backend/temps.ts)（临时目录）、[`backend/docs-root.ts`](../../../packages/neuro-book/src/plugins/agent/backend/docs-root.ts)、[`scripts/agent-docs.ts`](../../../packages/neuro-book/scripts/agent-docs.ts)（产品文档）、[`shared/addresses.ts`](../../../packages/neuro-book/src/plugins/agent/shared/addresses.ts)（单数地址改写成全局地址，前后端共用）
- 合同测试：[`permissions.test.ts`](../../../packages/neuro-book/src/plugins/agent/permissions.test.ts)（短名写法的改写、换短名、两条诊断；真实 `nbook.agent`）、[`src/server/dev/sample.test.ts`](../../../packages/neuro-book/src/server/dev/sample.test.ts)（登记表读一直挂着时服务端仍起得来）、[`resources.test.ts`](../../../packages/neuro-book/src/plugins/agent/resources.test.ts)（真实插件宿主、真实工具工厂；含对 NeuroBook 实现跑的 `SessionFiles` 合同测试；“浏览器访问 Agent 的方案”，验收 7–9）、[`builtin-tools.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools.test.ts)（宿主写全文）、[`builtin-tools-project.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools-project.test.ts)（真实项目子进程：`details.files` 写 `project://`，`projects://` 的根只有一行 `project://`、不带项目 id）、nb-harness 的 [`kit/tools/edit.test.ts`](../../../packages/nb-harness/src/kit/tools/edit.test.ts)（`write` 的结果记下会话写法的地址）、nb-agent-ui 的 [`builtin-tools.test.ts`](../../../packages/nb-agent-ui/src/builtin-tools.test.ts)（按结果里记下的地址列出改到的文件）、[`scripts/pack-app.test.ts`](../../../packages/neuro-book/scripts/pack-app.test.ts)（应用包里的文档布局与定位）；文件服务自己的 `projects://` 根仍带项目 id（输出 23）：[`files/projects-scheme.test.ts`](../../../packages/neuro-book/src/plugins/files/projects-scheme.test.ts)；输出 22 与验收 12：[`owner-roots.test.ts`](../../../packages/neuro-book/src/plugins/agent/owner-roots.test.ts)（测试插件 `box`）、[`session-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/session-host.test.ts)（浏览器按真实声明改写）、[`src/owner-root-names.test.ts`](../../../packages/neuro-book/src/owner-root-names.test.ts)（登记的名字不与方案同名）、[`bots/bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实的 `bot://`）
- Smoke：[`builtin-tools.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools.llm.test.ts)（`test:llm`，真实模型经内置工具读写）
