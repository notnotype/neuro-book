---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: harness.host-kit
owners:
  - nb-harness
---

# Harness 宿主套件：宿主给的文件访问

## 目标与非目标

nb-harness 的宿主套件（工具、审批、压缩、守卫、会话句柄表、请求记录器这些宿主把内核装成产品时用的通用件）不认识任何应用的地址方案与文件服务。宿主给它一份按会话的文件访问：地址怎么改写、写哪里要另外问（由布局的 `confirmWrites` 给）、本机读路径、读写、列出、哪些写属于哪次工具调用，以及以宿主身份保存大结果的全文。本 Spec 是这份接口的合同；NeuroBook 与 NeuroBot 各给一个实现，套件只经它读写。

不承诺：

- 套件其余各块（工具、审批、压缩、守卫、句柄表、请求记录器）的宿主无关行为：现在由 [`agent/builtin-tools.md`](../agent/builtin-tools.md)、[`agent/permissions.md`](../agent/permissions.md)、[`agent/compaction.md`](../agent/compaction.md)、[`agent/run-guards.md`](../agent/run-guards.md)、[`agent/sessions.md`](../agent/sessions.md)、[`agent/request-trace.md`](../agent/request-trace.md) 规定，第二个宿主接入时再从中抽出写进本 Spec。（planned）审批模型的材料按发出者分类（输出 13）例外，现在就写在这里：它定的是内核的发出者怎样用作授权依据，与宿主无关。
- 地址的完整语法、方案注册、读授权与写授权的规则：属于宿主的文件服务（NeuroBook 见 [`workspace/resources.md`](../workspace/resources.md) 与 [`agent/resources.md`](../agent/resources.md)）。
- 写锁、改动记录、来源与操作分组的落点：由实现记，本 Spec 只要求写入能按调用区分（输出 8）。
- 监视与订阅、文件操作（移动、复制、删除）、glob 与 grep：不在这份接口里，工具在 `readPath` 交回的本机路径上自己做。
- 本机参考实现不是任何应用的正式实现：它不加写锁、不记来源、不按调用分组（输出 8 对它只是把调用的 `signal` 合进读写）。

## 术语与参与者

- **宿主**：把内核装成产品的应用（NeuroBook、NeuroBot），实现本接口。
- **套件**：nb-harness 的宿主套件，只经本接口读写。
- **单数地址**、**全局地址**：宿主自己的两种写法（例如 NeuroBook 的 `session://x` 与 `sessions://<id>/home/x`）；套件只认 `<方案>://<路径>` 的形状，不解析方案的含义。
- **虚拟根**：一个方案的根本身不对应真实目录，列出时得到说明与条目。
- **基线**：读到的内容的指纹，只用来交回给写的 `expect`。

## 输入与前置条件

宿主按内核给的会话上下文（`ToolSessionContext`）建文件访问；上下文变了（换 Profile、换主项目）就重新建，不跨上下文复用。接口（`@notnotype/nb-harness/kit/files` 交出，类型与浏览器可用的纯函数在同一入口）：

```ts
type FileFailure = {readonly ok: false; readonly code: string; readonly detail: string};
type FileResult<T> = {readonly ok: true; readonly value: T} | FileFailure;
interface Baseline { readonly hash: string }
type WriteExpect = Baseline | "absent" | "any";

interface FileCalls {
    read(address: string, options?: {signal?: AbortSignal}): Promise<FileResult<{bytes: Uint8Array; baseline: Baseline}>>;
    write(address: string, content: Uint8Array | string, options: {expect: WriteExpect; createParents?: boolean; signal?: AbortSignal}): Promise<FileResult<{baseline: Baseline}>>;
}
interface SessionFiles extends FileCalls {
    readonly layout: SessionLayout;
    expand(address: string): {readonly ok: true; readonly address: string} | FileFailure;
    readPath(address: string, options?: {signal?: AbortSignal}): Promise<FileResult<{path: string; kind: "file" | "directory" | "other"}>>;
    list(address: string, options?: {signal?: AbortSignal}): Promise<FileResult<DirectoryListing | VirtualListing>>;
    call(call: {callId: string; signal: AbortSignal}, info?: {title?: string}): FileCalls;
    readonly present?: {readonly global: string; readonly local: string};   // 输出 14
}
interface SessionLayout {
    readonly working: string;
    readonly own: {readonly roots: readonly string[]; readonly except: readonly string[]};
    readonly autoWrites: readonly string[];
    readonly confirmWrites: readonly string[];
    readonly sharedWrites?: readonly string[];
    readonly shellEnv: Readonly<Record<string, string>>;
    searchExcludes(root: string): readonly string[];
}
interface ArtifactStore {
    save(label: string, write: (sink: {write(chunk: Uint8Array): Promise<void>}) => Promise<void>): Promise<FileResult<{address: string}>>;
}
type SessionFilesFactory = (context: ToolSessionContext, owner: string | null) => SessionFiles;
```

`DirectoryListing` 是一层目录项（名字与种类），不带 `kind`，靠这一点与虚拟根区分；`VirtualListing` 是 `{kind: "virtual", description, entries}`，每个条目带全局地址，可带标题与几项元数据。`SessionFilesFactory` 的 `owner` 是用它的工具 id，作写入分组的缺省标题；不属于哪个工具时为 null。宿主的实现可以多带字段与选项（例如 NeuroBook 的 `call` 的 `info` 多收 `note`），套件不依赖它们。`present` 可选，缺省没有；它定的是给模型与界面看的写法，见输出 14。

## 输出与可观察行为

1. **改写**：`expand` 把单数地址改写成全局地址，全局地址原样通过；对改写结果再调一次得到同一个地址（幂等）。同步完成，不碰磁盘。收本机绝对路径的宿主改写成输出 15 的全局写法。地址不合法为 `invalid-address`；宿主自己的前提不满足时交宿主自己的码（例如 NeuroBook 没有主项目时 `project://` 为 `no-project`）。
2. **其余方法都先改写**：`readPath`、`read`、`write`、`list` 收单数或全局地址，结果只取决于改写后的全局地址；改写失败时交回改写的失败，不做别的事。
3. （已删除）
4. **本机读路径**：`readPath` 交回本机路径与种类（`file`、`directory`、`other`），按宿主的读授权核对。路径只用来读，往里写不经本接口、不算这次会话的写。方案没有登记为 `unknown-scheme`（`<方案>://` 只写方案名时同样如此，调用方可以用它探测方案在不在）；虚拟根为 `unsupported-capability`；不存在为 `not-found`。
5. **读**：`read` 交回字节与基线。不存在为 `not-found`，超过宿主的上限为 `too-large`，是目录为 `not-a-file`。宿主有虚拟根时，读虚拟根交回它的文字的字节（与输出 7 的列出是同一份内容）。
6. **写**：`write` 写整份内容，字符串按 UTF-8 编码，成功交回新基线，之后 `read` 读到的就是写入的内容：
   - `expect` 为基线时，当前内容的基线不同为 `conflict`、不写；
   - `expect` 为 `absent` 时，目标已存在为 `conflict`、不写；
   - `expect` 为 `any` 时不核对，覆盖；
   - 父目录不存在时，`createParents` 为真先建好，否则失败；
   - `signal` 在提交之前触发为 `cancelled`，目标保持原样；
   - 宿主不许写的位置为 `permission-denied`，不露出的位置为 `protected-path`，解析后落在根外为 `outside-root`；写虚拟根为 `permission-denied`；方案本身不支持写时（只读的方案）为 `unsupported-capability`，在授权之前就拒绝。
7. **列出**：`list` 对目录交回一层目录项，不读文件内容；对虚拟根交回 `VirtualListing`。不存在为 `not-found`，是文件为 `not-a-directory`。
8. **按调用绑定**：`call({invocation, signal}, info?)`（直接传工具的上下文；`invocation` 是这次调用跨回复唯一的身份）交回绑定一次工具调用的 `read` 与 `write`：经它的写入在宿主的记录里属于这次调用（同一次调用的写入可以与别的调用区分开），`info.title` 给了时作这次调用的标题，否则用工厂的 `owner`，两者都没有时用宿主自己的缺省标题；调用的 `signal` 合进每次读写，触发后在途与之后的写都以 `cancelled` 结束。工具每次执行只调一次 `call`，复用交回的对象。
9. **失败经结果交回**：所有方法的预期失败都经 `{ok: false, code, detail}` 交回，不抛错；`detail` 用调用方给的地址描述，不另外露出服务端的绝对路径。失败码是开放字符串：下面“失败与恢复”表里的码含义固定，套件只按这些码分支；其余码（宿主自己的）由套件原样交给模型。
10. **布局**：`layout` 给套件用到的几处地址，都可以写单数地址：
    - `working`：`shell` 不写 `cwd` 时的工作目录，`grep`、`glob` 不给根时的缺省根；
    - `own`：会话的自有目录，`{roots, except}`；写只落在 `roots` 下、又不在 `except` 里时算“只写自有目录”，在任何模式与审批模式下免问（[`agent/permissions.md`](../agent/permissions.md) 输出 26）。`except` 是 `roots` 下不算自有目录的子目录，写成不带结尾 `/` 的地址（NeuroBook 是 `session://attachments`、`session://artifacts`、`session://jobs`）；套件把根与例外都经 `expand` 展开后按路径段比较，地址等于例外或在它下面都不算，段名不分大小写（大写与小写两个方向都比）；根或例外展开不了时这个会话没有自有目录（偏紧，写诊断），不跳过那一条。判定还按 `readPath` 的真实位置再核一次（[`agent/permissions.md`](../agent/permissions.md) 输出 26），宿主的 `readPath` 要解析符号链接；
    - `autoWrites`：自有目录之外、`auto` 审批模式下写入工具免问的根；
    - `confirmWrites`：写入总要问的根，规则与放行写入都不免，`yolo` 下放行（[`agent/permissions.md`](../agent/permissions.md) 输出 7）；NeuroBook 没有这样的根；
    - `sharedWrites`：几个会话都会写的根，缺省没有。`write` 覆盖真实位置在它下面的已有文件时先核对这个会话见过的内容（[`agent/builtin-tools.md`](../agent/builtin-tools.md) 输出 9）；真实位置按 `readPath` 判，经链接写的同样核对；
    - `shellEnv`：给 `shell` 的环境变量名与它指向的地址，定位不到本机路径的变量不设；
    - `searchExcludes(root)`：以这个全局地址为根搜索时不进的子目录（以 `/` 开头）；只省下无谓的读，搜到的每个结果的授权仍以 `readPath` 为准。
11. **宿主写全文**：`ArtifactStore.save(label, write)` 以宿主身份（不代表会话）为当前会话新建一份全文：写入函数正常结束即提交，交回它的全局地址；写入函数抛错时不留下文件、交回失败。`label` 只收单段、不含路径分隔符，否则为 `invalid-address`。会话经 `SessionFiles.write` 写不了全文所在的位置（`permission-denied`），读照常。
12. **自动转后台。** `shellTool(dialects, background?, auto?)` 的第三个参数 `ShellAutoBackground` 可选，不给时和现在一样：`threshold({args, call, context}, signal)` 交回门槛（宿主时钟上到点完成的 Promise）或 null；`prepare(...)` 异步占任务 id 与名额、建输出目录，交回 `BackgroundTarget` 或 null；门槛到了之后一个同步步骤里，（planned）命令已结束或调用已中止就 `discard()`、照前台交回，否则 `take({prepared, output, done, abort})` 交回此后接收输出的出口与给模型的结果，命令断开这次调用的信号、照原时限跑完。`output` 是到此刻的输出（`OutputSoFar`）：还没超出窗口时是内存里的全部文字（`text`），超出之后是系统临时目录里的暂存（`spool` 的描述符与路径），连同字节数、换行数、结尾与是否到了 64 MiB；`take` 交回之后暂存归接手的一方。`prepare` 失败时留在前台，`take` 抛错时 `discard()`、留在前台，暂存（出过错、交不出时也一样）仍归套件、命令结束时照常删掉，失败的原因写进前台的结果。代码里调的不转。
13. （planned）**审批模型的材料按发出者分四类。** 审批模型（审批模式 `auto`，[`agent/permissions.md`](../agent/permissions.md) 输出 19–21）从当前路径读对话里的话，按发出者（[`runtime.md`](runtime.md) 输出 85、121）分成四类，每段标明类别交给它：

    | 类 | 哪些话 | 算不算用户的授权 |
    |---|---|---|
    | 用户亲手打的字 | 不带 `by` 的 `input`、`steer`（含 `settlePending` 的那一句、用户应答异步提问的回答） | 算 |
    | 用户写下的条目 | 宿主发的、来源带 `userAuthored: true` 的 `input`、`steer`（例如用户确认过的日程，[`bots/schedule.md`](../bots/schedule.md) 输出 3） | 算 |
    | 派你的 Agent 写的 | `by` 是会话的（子会话的任务说明、父会话的插话与回答） | 不算 |
    | 其余宿主发的 | 宿主发的、不带 `userAuthored` 的 | 不算 |

    提醒（`hostNotice`）、助手文字、工具结果与附件内容照旧不进材料。给审批模型的说明写明只有前两类是用户的授权，后两类只说明来由；材料里没有前两类时，按没有用户授权判。分类只看日志里的 `by`，不看正文写了什么，正文里自称“用户说”的不改变类别。
14. **给模型与界面看的写法。** `SessionFiles` 可带 `present: {global, local}`：全局地址等于 `global` 时，写成 `local`；以 `global` 加 `/` 开头时，这一段（连同 `/`）写成 `local`，余下的路径照旧。`local` 自带结尾的 `/`（例如 `{global: "projects://<主项目 id>", local: "project://"}`，`projects://<主项目 id>/a.md` 写成 `project://a.md`）；没有主项目时宿主不给 `present`。它只用在格式化出口（工具结果、失败文字、审批预览、压缩后放回），读写、比对与授权一律用 `expand` 的结果。`@notnotype/nb-harness/kit/files` 交出两个纯函数：
    - `shown(files, address): string`：按上面的规则换一个全局地址；没有 `present`、或地址不在 `global` 下时原样。
    - `shownText(files, text): string`：把文字里的 `global` 换成 `local`：`global/` 整体换成 `local`；`global` 后接不是 `[A-Za-z0-9._~-]` 的字符或在结尾时，`global` 换成 `local`；只用于失败文字与文件头行，不用于文件正文。失败文字里夹带的文件片段（例如 `edit` 没匹配上时给的相近片段）会被一起换写，模型照抄片段里的这种地址再去匹配时对不上原文（已知限制）。没有 `present` 时原样。
    - 不变量：对 `global` 下的每个地址 `g`，`files.expand(shown(files, g))` 等于 `g`；不在 `global` 下的地址 `shown` 原样。本机参考实现的选项带同名 `present`，原样放进交回的对象。
15. **本机绝对路径。** 宿主可以让 `SessionFiles` 另收本机绝对路径；不开放时是 `invalid-address`。形状有三种：POSIX 的 `/a/b`、Windows 的盘符（`C:\a`、`C:/a`）与 UNC（`\\主机\共享`）；相对路径与 `~` 不收，不是这台机器的写法（在 Linux 上写 `C:\a`）为 `invalid-address`。
    - 全局写法就是规范化后的绝对路径：去掉 `.`、`..`、重复与结尾的分隔符，Windows 上分隔符统一成 `/`；规则、结果与审批预览都用它。
    - `@notnotype/nb-harness/kit/files/absolute` 交出 `localPaths({guard?})`：对绝对路径做 `readPath`、`read`、`list`、`write`，合同同输出 4 到 7，没有根，所以没有 `outside-root`；写到链接时改链接指向的文件、链接保留，断开的链接为 `not-found`；写入先写同目录的临时文件再改名，保留权限位；设备、管道等为 `not-a-file`。不加写锁、不记来源。
    - `guard(real, address, access)` 在每次读写之前调，`real` 是解析过链接的真实路径（要新建的文件是最近的已存在祖先的真实路径接上余下的段）；交回失败就不读不写，结果是那个失败。要保护哪些位置由宿主定。
    - 本机参考实现的选项带 `localPaths` 时同样收绝对路径。

## 状态与转换

本接口不引入持久状态。

时序与寿命：

- 一份 `SessionFiles` 属于建它时的会话上下文。会话换 Profile 或主项目后，旧对象交回的结果仍按旧上下文；调用方按新上下文向工厂重新取，不保留旧对象。
- `call` 交回的对象在这次工具调用结束后不再使用；调用的 `signal` 触发之后，经它的写一律为 `cancelled`。
- `read` 交回的基线在下一次写入成功之前一直可用作 `expect`。
- 并发写同一目标时谁赢由宿主的写锁定（NeuroBook 见 [`workspace/resources.md`](../workspace/resources.md) 的暂存与提交）；本机参考实现不加锁，不承诺并发写的结果。

## 副作用与数据

- 写入、文件与全文的落点由宿主定；本接口只要求写入可按调用区分（输出 8），全文与会话的写分开（输出 11）。
- `readPath` 交回的路径只读；套件在它上面做的搜索不改磁盘。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `not-found` | 资源不存在 | 改地址或先建 |
| `unknown-scheme` | 没有这个方案 | 不重试 |
| `unsupported-capability` | 这个位置不支持该操作（例如虚拟根的本机路径、只读方案的写） | 不重试 |
| `invalid-address` | 地址或路径不合法，或 `save` 的 `label` 不是单段 | 修正地址 |
| `protected-path` | 不露出的位置 | 不重试 |
| `outside-root` | 解析后落在根外 | 不重试 |
| `not-a-file`、`not-a-directory` | 种类不符 | 换方法或地址 |
| `permission-denied` | 不许写这个位置，或写虚拟根 | 不重试 |
| `conflict` | 写的 `expect` 与当前内容不符 | 重读再写 |
| `too-large` | 超过宿主的读上限 | 不整份读 |
| `cancelled` | 调用的 `signal` 在提交之前触发 | 不重试 |

其余码由宿主定，套件原样交给模型。

## 边界与兼容

- 公开入口：`@notnotype/nb-harness/kit/files`（接口类型与几个纯函数，浏览器可用，不引 node）；`@notnotype/nb-harness/kit/files/local`（本机参考实现，给套件自己的测试与没有文件服务的宿主参考）；`@notnotype/nb-harness/kit/testing`（参数化的合同测试，宿主用它核对自己的实现）。
- 宿主的实现只在宿主的进程里用，不交给别的插件：能代表会话读写的对象不出宿主。
- 新增失败码只追加；已有码的含义不变。

## 验收与 Smoke

1. 同一份合同测试由本机参考实现与 NeuroBook 的实现各跑一遍，覆盖输出 1、2、4 到 7、9、11 与两个宿主都有的失败码；虚拟根与不露出的位置只对有它们的宿主跑。按调用分组的记录（输出 8）、读上限与布局的取值（输出 10）合同测试看不到，由各宿主自己的测试核对。输出 14 由本机参考实现（带 `present`）与 NeuroBook 的实现（带作品的会话）各跑一遍。
2. 经 `call` 写入的两次调用，在宿主的记录里分属两次调用；同一次调用里的两次写属于同一次调用。
3. 调用的 `signal` 已经触发后经它写：结果为 `cancelled`，目标保持原样。
4. （planned）审批模型的材料：一次运行里依次有用户的话、带 `userAuthored` 的宿主话、不带的宿主话、会话身份的话，判一次 `auto` 的调用：交给审批模型的材料里四段各标对应的类别，提醒不在里面；只有后两类时说明写着没有用户授权。

Smoke：`@notnotype/nb-harness/kit/testing` 的合同测试对本机参考实现跑一遍。

## 实现合同

- **公开入口**：`@notnotype/nb-harness/kit/files`（本 Spec 的接口类型、`KNOWN_FILE_FAILURES`、内核读取端口的适配 `kernelResources` 与几个地址纯函数）、`@notnotype/nb-harness/kit/files/local` 的 `localFiles`、`@notnotype/nb-harness/kit/testing` 的 `sessionFilesContract(name, setup)`。
- **owner 与依赖方向**：nb-harness 定接口、本机参考实现与合同测试，不依赖任何宿主。NeuroBook 的实现在 `nbook.agent`，建在 `nbook.files` 的写入接口上（暂存、提交、改动记录与来源都在那一层，[ADR 0040](../../adr/0040-file-writes-staged-and-committed-by-root-owner.md)）；工厂只在 `nbook.agent` 内部传给套件，不经 `AgentService` 交给别的插件。
- **关键不变量**：
  - `kit/files` 入口没有运行时导入，浏览器可用（nb-harness 的 `kit/architecture.test.ts`）。
  - 合同测试按夹具参数化：宿主没给虚拟根或不露出的位置时，对应用例不跑；按调用分组的记录合同测试看不到，宿主要自己测（NeuroBook 的 `resources.test.ts`“验收 6”与“host-kit 输出 8、验收 2”）。
  - NeuroBook 的分组在一次调用第一次写时建一次，这次调用的写入共用，两次调用各一组（同上两条）。
  - NeuroBook 只有一份宿主写的子目录名单与判断（`backend/host-written.ts`），方案的写授权与布局的 `own.except` 都取它（[`agent/resources.md`](../agent/resources.md) 输出 4，`resources.test.ts` 的验收 11）。
  - 宿主写全文不带会话身份，落在会话 home 的 `artifacts/` 下，会话读得到、写不了；写入函数抛错时连写了一半的文件也不留（合同测试“输出 11”）。

## 证据

- 批准依据：[w00032 t32](../../../.agents/works/w00032-agent-integration/tasks/t32-harness-backfill/README.md) 的“决定”（开发者 2026-11-09 同意补回 nb-harness，2026-11-10 定公开子路径）、[ADR 0035](../../adr/0035-harness-log-driven-kernel.md)、[ADR 0040](../../adr/0040-file-writes-staged-and-committed-by-root-owner.md)；审批材料的分类（输出 13，planned）见 [提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 6 小节与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。布局换成 `own`、`autoWrites`、`confirmWrites`，去掉 `classify`（输出 2、3、10，验收 1）依据 [提案：Agent 审批简化](../../proposals/agent-approval-simplification.md) 与 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md)，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。 `present` 与格式化出口的换法（输出 14）依据开发者 2026-12-03 在 [w00043 t32](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/README.md) 的决定；逐句核对见 w00043 t32 的 [`evidences/promotion-check.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-check.txt)，补测见同目录 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t32-project-address-names/evidences/promotion-tests.txt)。
- 批准依据：输出 15依据开发者 2026-12-25 的决定（解除 Agent 与 Bot 的多余限制，“全套放开”），经 Orca 协调者转达。
- 实现入口：[`kit/files/index.ts`](../../../packages/nb-harness/src/kit/files/index.ts)（接口与共用函数，输出 14 的 `shown`、`shownText`）、[`kit/files/local.ts`](../../../packages/nb-harness/src/kit/files/local.ts)（本机参考实现）、[`kit/testing/files-contract.ts`](../../../packages/nb-harness/src/kit/testing/files-contract.ts)（合同测试）；NeuroBook 的实现在 [`backend/resources.ts`](../../../packages/neuro-book/src/plugins/agent/backend/resources.ts)、[`backend/host-written.ts`](../../../packages/neuro-book/src/plugins/agent/backend/host-written.ts)（宿主写的子目录；会话有主项目时的 `present` 也在这个文件里给出）；输出 14 的格式化出口在 nb-harness 的 [`kit/tools/read.ts`](../../../packages/nb-harness/src/kit/tools/read.ts)、[`search.ts`](../../../packages/nb-harness/src/kit/tools/search.ts)、[`edit.ts`](../../../packages/nb-harness/src/kit/tools/edit.ts)、[`preview.ts`](../../../packages/nb-harness/src/kit/tools/preview.ts)、[`shell.ts`](../../../packages/nb-harness/src/kit/tools/shell.ts)、失败层 [`kit/tools/index.ts`](../../../packages/nb-harness/src/kit/tools/index.ts) 与压缩放回的 [`kit/compaction/restore.ts`](../../../packages/nb-harness/src/kit/compaction/restore.ts)；布局的判法在 nb-harness 的 [`kit/approval/hook.ts`](../../../packages/nb-harness/src/kit/approval/hook.ts)
- 合同测试：[`kit/files/local.test.ts`](../../../packages/nb-harness/src/kit/files/local.test.ts)（本机参考实现，含不给 `present` 时原样）、[`resources.test.ts`](../../../packages/neuro-book/src/plugins/agent/resources.test.ts)（NeuroBook 的实现，经真实插件宿主）、[`kit/files/kernel-resources.test.ts`](../../../packages/nb-harness/src/kit/files/kernel-resources.test.ts)；输出 14 的换法与格式化出口：[`kit/testing/files-contract.ts`](../../../packages/nb-harness/src/kit/testing/files-contract.ts)（`shown`、`shownText` 与不变量）、nb-harness 的 [`kit/tools/read.test.ts`](../../../packages/nb-harness/src/kit/tools/read.test.ts)（头行换写、正文不换）、[`search.test.ts`](../../../packages/nb-harness/src/kit/tools/search.test.ts)、[`edit.test.ts`](../../../packages/nb-harness/src/kit/tools/edit.test.ts)（读写比对用全局地址、失败文字换写）、[`kit/compaction/restore.test.ts`](../../../packages/nb-harness/src/kit/compaction/restore.test.ts)；布局的取值经真实工具核对：[`builtin-tools.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools.test.ts)、[`builtin-tools-project.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools-project.test.ts)（工作目录与环境变量）、[`modes.test.ts`](../../../packages/neuro-book/src/plugins/agent/modes.test.ts)（只写自有目录）、[`auto-review.test.ts`](../../../packages/neuro-book/src/plugins/agent/auto-review.test.ts)（`auto` 下不问的写）、[`permissions.test.ts`](../../../packages/neuro-book/src/plugins/agent/permissions.test.ts)（`confirmWrites`）；布局的判法：nb-harness 的 [`kit/approval/hook.test.ts`](../../../packages/nb-harness/src/kit/approval/hook.test.ts)（`own` 的展开、例外与真实位置，`autoWrites`、`confirmWrites`）、[`kit/tools/shared-writes.test.ts`](../../../packages/nb-harness/src/kit/tools/shared-writes.test.ts)（`sharedWrites`）
- Smoke：[`kit/files/local.test.ts`](../../../packages/nb-harness/src/kit/files/local.test.ts)（对本机参考实现跑整份合同测试）
