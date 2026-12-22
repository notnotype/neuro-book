---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: workspace.resources
owners:
  - workspace-files
---

# 资源寻址与文件服务

## 目标与非目标

用 `方案://路径` 统一寻址项目、用户资产、临时目录、Agent 会话工作目录与参考文档等资源。文件服务按方案把请求分派给提供者，提供者声明自己的能力；写入只有文件服务一个入口，写入记录来源并发出变更事件；列出与监视也经文件服务。服务端与项目实例里的使用方经写入接口取得字节与基线或本机读路径后自己读，读不记账；浏览器的读经文件服务。资源管理器、编辑器、Agent 文件工具与 History 等插件都是它的使用方。

实现顺序：Files 竖切（[v2 重建](../../proposals/neuro-book-v2-rebuild.md)推进顺序第 6 条）已实现 `project://` 与 `user://` 两个真实目录型提供者的读、条件保存、列出与监视（见“实现合同”“证据”）。方案注册、`projects://`、Agent 的五个方案随 Agent 的资源地址（[`agent.resources`](../agent/resources.md)）实现；写入接口（暂存与提交、操作分组、记账槽）依据 [文件访问与改动记账](../../proposals/file-access-and-history.md) 的第 1 阶段实现，取代了服务端文件服务的读写方法，第一个使用方是 Agent 的内置工具（[`agent.builtin-tools`](../agent/builtin-tools.md)）。浏览器访问已注册的方案随资源管理器与编辑器打开 Agent 的文件实现（见输出“浏览器访问已注册的方案”与“证据”）。第三方插件注册方案仍是 `(planned)`，随第一个插件方案实现（见下文各处 `(planned)` 标注）。监视常驻与对账兜底、记账（History）、shell 的推断归属是该提案的后续阶段，不在本 Spec 的 planned 范围内。

非目标：远程文件系统提供者；全文索引与搜索服务；回收站与文件操作撤销；普通文件的稳定身份与引用维护（只有活页夹章节有稳定身份，见 [workspace.folder-kinds](folder-kinds.md)）；`chapter://`、`plot://` 的具体提供者（随剧情改造另定）。

## 术语与参与者

- **资源地址**：`方案://路径`，路径用 `/` 分隔，相对该方案的根；不包含服务端绝对路径。
- **项目绑定**：客户端窗口一生绑定的项目代次（[`runtime.projects`](../runtime/projects.md)）；`project://` 按它解析。
- **提供者**：实现某个方案的读写、列出、监视等操作的对象，由内置插件或插件注册。
- **真实目录型提供者**：方案根对应一个真实目录，可以给出资源的真实路径。
- **虚拟提供者**：数据不在真实目录中（例如数据库），没有真实路径。
- **能力声明**：提供者对读、写、列出、glob、grep、监视、真实路径（bash 可用）的逐项声明。
- **文件服务**：按方案分派请求、记录写入来源、汇总变更事件的唯一入口。
- **来源**：一次写入的发起方，取值为写作者（人）、Agent 会话（带会话 id）、系统、外部。
- **挂载方案**：根是虚拟目录、根下第一段（挂载点）各对应一个真实目录的方案，由注册方声明根的说明与条目、挂载点与授权规则，真实目录的读写由文件服务完成。
- **服务端文件服务**：服务端插件在进程内使用的文件服务入口，按全局地址分派到 `user://`、`projects://` 与已注册的方案。已被写入接口取代（旧代码已删除）；下文凡说“服务端文件服务”处，现在指写入接口的同一入口。
- **使用方**：资源管理器、编辑器、Agent 文件工具、插件等经文件服务访问资源的调用者。
- **写入接口**：文件服务交给服务端与项目实例里插件的按调用方服务，提供读、暂存与提交、文件操作与操作分组；取代服务端文件服务的读写方法。
- **拥有根的进程**：执行一个根的全部写入的进程：`project://` 是项目子进程，`user://` 与挂载方案是服务端进程。
- **暂存文件**：文件服务交给写入方、用来写新内容的文件；写完由拥有根的进程提交，没提交就丢弃。
- **期望**：提交的条件：一个基线（目标当前必须是这一版）、`absent`（目标必须不存在）或 `any`（不论现状）。
- **操作分组**：一次逻辑操作里的多次写入与文件操作，带标题与可选的说明；不保证原子。
- **记账槽**：文件服务定义的贡献点，提交与文件操作成功后把改前改后与来源交给贡献的记账者（History）。

## 输入与前置条件

- 请求携带资源地址与操作，不携带来源。来源由提供者按内核签发的调用方身份确定（见“输出与可观察行为”的写入来源），调用方不能自称为其它来源；业务输入里出现来源字段按输入不合法拒绝。
- 资源地址的路径用 `/` 分隔、相对方案根；不得含空段、`.`、`..`、反斜杠、NUL，第一段不得是盘符形式（`C:`、`C:notes.md`），编码后不超过 4096 字节；根本身是空路径。名字里的 `:` 在 Linux 与 macOS 上是合法文件名；Windows 宿主另拒绝含 `:` 的段（备用数据流）、UNC 与设备名。
- 本能力首批方案：

  | 方案 | 根 | 类型 | 说明 |
  |---|---|---|---|
  | `project://` | 调用方绑定的项目的目录 | 真实目录型 | 由项目实例提供；客户端经 `project` 目标访问自己绑定的项目代次，不依赖“当前项目”状态 |
  | `projects://` | 已登记项目的列表，`projects://<引用>/路径` 指向该项目目录下的资源（引用是项目 id 或短名） | 虚拟列表，项目内为真实目录型 | 由 `nbook.files` 在服务端文件服务里提供，只供服务端插件使用；见输出“跨项目访问” |
  | `user://` | 状态根下的 `user/`（不存在时创建） | 真实目录型 | 跨项目共享；由服务端实例提供 |
  | `sessions://`、`profiles://`、`temps://`、`docs://`、`skills://` | 见 [`agent.resources`](../agent/resources.md) | 挂载方案 | 由 `nbook.agent` 注册（`stickers://` 由 `nbook.stickers` 注册）；服务端插件经写入接口使用，浏览器与 TUI 经 `nbook.files/schemes` 合同使用（见输出“浏览器访问已注册的方案”） |
  | `bots://` | 见 [`bots.memory`](../bots/memory.md) | 挂载方案 | 由 `nbook.bots` 注册：每个 bot 一个挂载点，人设与记忆；使用方式同上一行 |

  Agent 会话里的单数地址 `project://`、`session://`、`profile://`、`tmp://` 由 Agent 改写成上表的全局地址（[`agent.resources`](../agent/resources.md)），文件服务不认它们（浏览器的 `project://` 除外）。归属插件登记的单数地址（例如 bot 主对话里的 `bot://`）同样由 Agent 按会话的归属改写（[`agent.resources`](../agent/resources.md) 输出 22），文件服务不认。

- 方案注册：插件经贡献点 `files.schemes` 注册挂载方案，贡献 id 就是方案名；`project`、`user`、`projects` 保留给 `nbook.files`；同一方案只能有一个提供者，重复注册被拒绝。这次只接受内置插件注册；第三方插件注册与 SDK 公开面随第一个插件方案（剧情插件的 `plot://`）。挂载方案声明：
  - 支持的操作（读、写、列出、真实路径）；
  - 根的说明与条目；
  - 挂载点所在的容器目录，每个挂载点能不能在第一次写入时建、要随之建好的单段子目录；
  - 某个挂载点可以另给自己的容器目录与在容器里的目录名（缺省是挂载点名），用于挂载点来自几个不同目录的方案（`skills://` 的内置与用户的 Skill）；文件服务照样核对这个容器与挂载点都不是链接。
  - 授权规则：按调用方、挂载点、操作与挂载点内的路径判断。操作除读、写、列出、新建、真实路径外还有浏览器的删除、改名、移动与复制的源；删除、改名、移动按写能力，复制的源按读能力。
  - 可选的监视子目录（单段）：订阅一个挂载点时只跟踪它下面的变化（`sessions://` 只看 `home/`）。
  - 可选的呈现：所在的组（`agent` 或 `reference`）、组内顺序、挂载点里的重点子目录、挂载点对应什么（会话、Profile 或都不是），原样交给浏览器的 `schemes()`。
  - 可选的根变化通知：根的条目可能变了时通知文件服务（例如新会话、改标题、归档），只在有人订阅这个根期间注册，交回撤销函数。
- 服务端文件服务（已被写入接口取代，见下一条；旧接口只有列出、读文本、按基线写、新建、真实路径）：服务端的 `nbook.agent` 可以注明代表哪个 Agent 会话（会话 id 与当前 Profile），别的调用方注明为 `invalid-input`——这一条规则沿用到写入接口。
- **写入接口：** 服务端与项目实例里的插件依赖服务键 `workspaceFilesKey` 取得按调用方的门面；项目实例里是进程内实现，服务端写项目文件经一次远程调用交给项目子进程。暂存与提交以同机共享文件系统为前提：暂存文件由文件服务建、管路径与清理。

  ```ts
  interface WorkspaceFiles {
      read(address: string, options?: CallOptions): Promise<FilesResult<{bytes: Uint8Array; baseline: Baseline}>>;
      readPath(address: string, options?: CallOptions): Promise<FilesResult<{path: string; kind: "file" | "directory" | "other"}>>;
      list(address: string, options?: CallOptions): Promise<FilesResult<Listing | VirtualListing>>;
      stage(address: string, write: (sink: StagedSink) => Promise<void>, options: CommitOptions): Promise<FilesResult<{baseline: Baseline}>>;
      write(address: string, content: Uint8Array | string, options: CommitOptions): Promise<FilesResult<{baseline: Baseline}>>;
      update(address: string, edit: (text: string) => string, options?: CallOptions): Promise<FilesResult<{baseline: Baseline}>>;
      // 文件操作：identify、create、createContent、rename、convert、reorder、display、include、drop、move、copy、delete，
      // 参数、结果与批量句柄同浏览器的 FilesService（workspace.files）
      group<T>(info: {title: string; note?: string}, run: (scoped: WorkspaceFiles) => Promise<T>): Promise<T>;
  }
  interface StagedSink { write(chunk: Uint8Array): Promise<void> }
  interface CommitOptions extends CallOptions { expect: Baseline | "absent" | "any"; createParents?: boolean }
  interface CallOptions { signal?: AbortSignal }
  ```

  方法对 `user://`、`projects://` 与已注册方案按各自的能力声明与授权生效；挂载方案只支持读、列出、写、新建（不维护清单），其余文件操作为 `unsupported-capability`：改名、移动、复制、删除只经浏览器的合同提供，不进写入接口。结果形状是现有的 `ServerFilesResult`。浏览器的 `project://`、`user://` 合同的方法不变，变更事件可带操作分组（见“操作分组”）。
- 访问 `project://` 需要有效的项目绑定（见 [workspace.files](files.md)）；绑定的项目代次结束时请求失败，不回退到其它根、不改投新代次。

## 输出与可观察行为

**能力矩阵：** 每个操作只在提供者声明了对应能力时可用，否则返回“能力不支持”，不静默降级。

glob、grep 不是文件服务的方法：Agent 的工具取本机读路径后在真实目录上搜，逐个结果按读授权核对（[`agent.builtin-tools`](../agent/builtin-tools.md)）。虚拟提供者要不要支持搜索，随第一个有这个需求的提供者另定（见[设计稿的后续讨论](../../proposals/project-file-foundation.md#后续重构不在本次)）。

| 操作 | 真实目录型 | 虚拟提供者 |
|---|---|---|
| 读 | 返回内容与磁盘基线 | 返回实体的文本呈现 |
| 写 | 经文件服务写入并记录来源 | 只接受结构化写入（专用工具或命令），不接受改文本后解析回写 |
| 列出 | 返回一层目录项 | 由提供者枚举 |
| glob | 支持，由工具在真实路径上运行 | 不支持（`unsupported-capability`） |
| grep | 支持，由工具在真实路径上运行 | 不支持（`unsupported-capability`） |
| 监视 | 文件监视 | 提供者自行发出事件 |
| 真实路径 | 可解析为真实路径（给 shell 用） | 不可，见下 |

- **shell：** Agent 的 shell 工具只接受能解析为真实路径的方案，工作目录有主项目时为该项目，没有时为会话的 `home/`（[`agent.builtin-tools`](../agent/builtin-tools.md)）。对虚拟方案返回明确错误，提示改用读写工具。
- **写入来源：** 每次经文件服务成功写入都带来源；bash 等绕过文件服务的写入由文件监视发现，来源记为外部，能按会话工作目录确定会话时记为该会话。来源按调用方身份确定：

  | 调用方 | 来源 |
  |---|---|
  | 窗口（浏览器、TUI）里的插件 | `{kind: "user", plugin}`（写作者） |
  | 服务端、项目实例里的插件 | `{kind: "system", plugin}` |
  | 服务端的 `nbook.agent` 经服务端文件服务注明代表某个会话 | `{kind: "agent", session}`，经写入接口按一次工具调用绑定时另带 `entry`（这次调用的条目 id；planned：改为跨回复唯一的 `invocation`）；经 `projects://` 写书时，`nbook.files` 把这个来源随调用带给项目实例（项目合同的这个参数只接受服务端的 `nbook.files`） |
  | （planned）项目实例、服务端的 `nbook.history` 注明是还原（写方法的 `as: {restore: true}`，别的调用方带了按输入不合法拒绝） | `{kind: "user", plugin: "nbook.history", restore: true}`（作者经历史还原） |
  | 文件监视发现的变化 | `{kind: "external"}` |

  调用方身份证明的是哪个入口执行，不是谁发起：窗口里的插件替远程命令（例如 Agent 经命令系统触发的命令）执行的写入，在发起者沿命令调用链传到执行边界之前也记为写作者。
- **变更事件：** 文件服务对每个方案发出新建、修改、改名（带旧地址与新地址）、删除事件，附来源。精确的新建、改名只来自经文件服务的操作；文件监视发现的外部变化只分两类：路径现在存在为修改（可能是新建、替换或修改，订阅方按当前状态核对），不存在为删除；外部改名表现为旧地址删除、新地址修改。经文件服务的操作：新建与复制发新建（目录只发目录本身），移动、改名与文件夹类型转换发改名 `{type: "renamed", path, from}`，删除发删除，清单的更新是清单文件的修改。改名与删除对路径本身及按段边界的全部后代生效（`a/b` 覆盖 `a/b/c`，不覆盖 `a/bc`），订阅方按前缀替换或清除。目录删除只在目录实际移除时发目录的删除；部分删除（目录仍在）发实际已删除的最外层路径。事件用于刷新与记账，不保证逐条可靠投递，消费方断线后按当前状态重新核对。
- **订阅：** 订阅一个方案的变更，先收到“就绪”，之后收到成批的事件 `{type, path, source}`；文件服务自己写入与操作的回声（含它的临时文件）不再以外部来源重复发出；回声按真实路径的预期状态判定（保存比内容，新建、复制、移入比目录项身份，删除与移出比不存在），之后同一路径被外部换掉或修改仍以外部来源发出。以下情况推“失同步”，订阅方按当前状态重新核对：监视器报错；平台事件队列溢出或事件没有路径；一批待处理路径过多或装不进一条远程服务消息；同一项目代次内断线重连（断线期间的事件不补发）。订阅建立失败或结束（提供者停止、项目代次结束、根目录不在）时订阅方收到“结束”与原因，之后不再有事件。
- **按需读取：** 列出一层目录不读取文件内容，也不解析 frontmatter。
- **写入接口的读：**
  - `read` 交回字节与基线（基线与浏览器保存用的是同一算法），超过 32 MB 为 `too-large`；`projects://` 与挂载方案的虚拟根交回它的文字（同“挂载方案”的读根）的字节与基线；
  - `readPath` 交回本机路径与类型，按方案的读授权核对（挂载方案里不露出的取不到，项目与 `user://` 里用户自己建的链接按最终目标给路径，指向根外也给，指向控制目录的为 `protected-path`；挂载方案不跟到挂载点外，与取真实路径一样在挂载点不存在时建好它；`read` 不建）；路径只用来读，往里写等于外部改动。写入接口的写与浏览器一样，按 `outside-root` 拒绝解析后落在根外的目标，改成跟随链接另行定；
  - 虚拟根与目录用 `list`；读不记账、不发事件。
- **暂存与提交：**
  - `stage` 建暂存文件后调写入函数；函数正常结束即提交，抛错或 `signal` 触发即丢弃暂存文件、不提交，结果为 `io-failed` 或 `cancelled`；失败一律经结果交回，不抛出。`write` 是整份内容的 `stage`，字符串按 UTF-8 编码。
  - 拥有根的进程在目标文件的写入锁里：核对期望（不符为 `conflict`，带当前基线，暂存不动）、读出改前内容（分块算哈希，不整份留在内存）、原子替换（父目录不存在且 `createParents` 时先建；`absent` 不覆盖并发新建的同名文件，那时为 `conflict`）、交给记账槽（有贡献者时）、登记回声并以调用方的来源发出事件、放锁，交回新基线。新建的文件的权限位与“新建文件”相同，覆盖的沿用原文件的。
  - 锁沿用现有规则：提交与浏览器的保存取目标文件的写入锁（跨进程），同一个文件的写入互斥；文件操作按 [workspace.files](files.md) 与 [workspace.folder-kinds](folder-kinds.md) 的规则取根的操作锁。不整根串行：复制大目录期间别的文件照常保存。
  - 与浏览器保存一样以改名替换：目标的硬链接断开，符号链接保留、替换它的最终目标。目标与暂存目录不在同一文件系统时（改名得 `EXDEV`），拥有根的进程在锁里把内容拷进目标目录的临时文件再替换。
  - `projects://` 的写入从建暂存文件起就持着这个项目的租约，到提交结算才放：写入函数运行期间项目不会停止或换代（没在运行的项目会被打开）。
  - 远程调用的结果未知时交 `unknown-outcome`，不按内容相同判定成功（内容相同证明不了这次提交执行了）；暂存文件留给拥有根的进程消费或清理；以原期望重试是安全的：已经提交了的得 `conflict`。
  - `update` 读、改、按读到的基线写回，`conflict` 时重读重算，最多 3 次，仍冲突交 `conflict`；只用于 UTF-8 文本，不是文本为 `not-text`。
  - 提交新建的文件不改内容文件夹的清单：在内容文件夹里新建的文件列出时为未列入，要列入另调 `include`（文件操作的 `create` 照旧维护清单）。
- **文件操作：** 写入接口的文件操作与浏览器的 `FilesService` 同参数、同结果、同失败码（`identify` 令牌、`before`、清单问题、批量句柄与逐项结果），在拥有根的进程里同一把操作锁里执行。
- **操作分组：** `group` 里经 `scoped` 的每次写入与文件操作带同一个组 `{id, title, note?}`，事件与记账都带它；组内某一步失败不回滚已成功的（planned：`run` 的第二个参数是这个组 `{id, title, note?}`，写入方据此认出自己的组，[`workspace.history`](history.md) 的撤回用它登记要撤的条目）。
- **记账槽：** 贡献点由 `nbook.files` 定义，至多一个贡献者。文件写入（提交与浏览器的保存）成功后，在锁里把根、地址、改前与改后内容（各 32 MB 内带字节）、来源、组与这个根里单调递增的序号交给记账者；没有贡献者、贡献者撤回或抛错时提交照常完成、写一条诊断，不把记账失败报成写入失败；超过 2 秒不再等、放锁，迟到的完成被忽略。（planned）单个文件的删除也交记账槽：删前在锁里读出内容，删成功后交改前内容与空的改后；目录删除、改名、移动、复制、新建空文件不交（随审查收件箱再定）。项目根的记账者是 `nbook.history`（[`workspace.history`](history.md)）。
- **挂载方案：**
  - 列出根本身得到说明与条目（每个条目带全局地址）；读根本身得到同一份内容的文字；写根为 `permission-denied`；根的真实路径为 `unsupported-capability`。
  - 授权在服务入口做两次：按地址的路径一次、按解析链接之后的真实路径一次，都通过才执行；列出的子项逐项按读授权，不通过的不返回。删除、改名、移动作用于目录项本身，不跟随最后一段的链接。执行时文件服务选定真实落点之后、动磁盘之前，再按落点的真实位置判一次：提交的文件（含还不存在、经挂载点内指向别处的目录链接写下的新文件）按写判，每个要建的上级目录、搬运与改名的目标按新建判；移动与改名在执行时重新解析出的源也再判一次，分别按移动、改名判（同一个文件的两个硬链接名字按各自的位置判）；复制的源不再判：复制只做排他新建，后项的源在入口已经解析，同一批的前项改变不了它。结构性保护同样按落点判，写一个原本不存在的文件也算新增目录项、要过结构性保护；带建上级目录时在声明的子目录名上建出那个目录本身不算占名（直接新建、改名或移进这个名字仍按结构性保护拒绝）。建上级目录时同名位置已被占了、解析出来是目录（含目录链接）就接着用，之后的每一层与最终落点照样按真实位置判。一批移动或复制里前项改变了后项落点的上级时，后项按执行时的位置判，不通过的那一项以授权给出的码失败（算普通单项失败，不算授权失效，[`workspace/files.md`](files.md) 输出里“授权失效停止后续项”指调用方的绑定或授权本身失效），已完成的前项不回滚，其余项照常。被拒之前已建的上级目录不撤回。
  - 列出时，经链接指到挂载点外的子项不出现；悬空的链接照常列出（名字已按字面授权过，审批靠它认出这个名字被占着）；指向挂载点内的链接以链接的类型列出。
  - 挂载点的真实目录不存在时，读为 `not-found`、列出为空；第一次写、新建或取真实路径时，在授权通过后建挂载点的目录与声明的子目录，同名位置已是文件或链接时不覆盖；被拒的请求不建任何目录。
  - 挂载方案不做文件夹类型投影：`.content`、`.binder` 是普通目录，不维护清单。
  - 挂载点的真实目录被整个换掉（删掉后放进同名的新目录）时，下一次请求丢掉打开着的旧目录、按当前声明重新打开，不报 `root-gone`；在途的请求照旧按打开时的目录结算。随写入建的子目录先经打开着的目录解析，那个目录已被换成别处时照上面重新打开，不在被换走的位置上建。
  - 写入接口没有监视与订阅；浏览器按挂载点订阅，见下一节。
- **跨项目访问：** `projects://` 的根列出已登记的项目；`projects://<引用>/路径` 每次调用先取得这个项目的租约（没在运行的会被打开），再调用项目实例的文件服务，结算后释放租约；调用方的 `signal` 在取得租约之后、调用之前已触发时立即释放并以 `cancelled` 结束。项目实例返回的路由失败（例如写请求结果未知 `unknown-outcome`）原样交回调用方。

### 浏览器访问已注册的方案

浏览器与 TUI 经远程服务 `nbook.files/schemes`（版本 3，服务端提供）访问挂载方案。每个方法带方案名，路径相对方案根、第一段是挂载点。调用方是窗口里的插件：来源记为写作者 `{kind: "user", plugin}`，授权时不代表任何 Agent 会话（各方案对浏览器的规则见 [`agent.resources`](../agent/resources.md)）。

虚拟根的条目可以带 `origin`（`builtin`、`plugin` 或 `user`）：条目从哪来，给界面决定列不列（`skills://`、`stickers://` 填它）。给 Agent 的列出与读根的文字里不写它。版本 3 加了这个字段：结果按调用方自己那份合同核对、多出的字段不收，所以升版本，没刷新的窗口整个得 `version-changed`、提示刷新。

| 方法 | 行为 |
|---|---|
| `schemes()` | 已注册的挂载方案，每项 `{name, capabilities, readOnly, group, order, focus, mounts}`：`readOnly` 为没有声明写；`group` 为 `agent` 或 `reference`；`order` 是组内顺序；`focus` 是挂载点里的重点子目录名或 null；`mounts` 为 `session`、`profile` 或 null。先 `agent` 组后 `reference` 组，组内按 `order`、再按名字；没有声明呈现的归 `reference`、排在组末 |
| `list` | 一层目录。方案根交回虚拟根 `{kind: "virtual", description, entries}`，每个条目 `{name, title?, meta?, origin?, address}`；挂载点与它下面同 `user://` 的列出 |
| `read`、`write` | 读文本与按基线保存，同 `user://` 合同；第一次写在授权通过后建挂载点的目录 |
| `realPath` | 本机路径与类型；不建目录，挂载点或声明的子目录还没建时为 `not-found` |
| `find` | `{scheme, path, query, limit?}`：在一个目录下按名字或标题找文件，缺省 20 个、至多 100 个，交回 `{items: [{path, name, title?}], truncated}`。排序、跳过的名字与 5,000 项的上限同 `project://` 的 `find`（见“找文件”）；路径只算起点以下的那一截，查挂载点或 `home` 的名字不命中起点下的每个文件。一层层照 `list` 授权与过滤，读不到的不出现；起点读不了时交回与列它相同的失败，下层读不了的跳过；调用方中止、方案没了或挂载点所在的容器不可用时停下、交回那个失败；扫描中途挂载点被删时余下的目录按读不了跳过。起点是方案根时为 `unsupported`。不建目录 |
| `identify`、`create`、`rename`、`move`、`copy`、`delete`、`cancel` | 参数、批量句柄与逐项结果同 [workspace.files](files.md)；规则见下 |

- **没有的方法：** 内容文件夹与活页夹的方法（`createContent`、`convert`、`reorder`、`display`、`include`、`drop`）与上传不在这份合同里；浏览器的文件客户端对挂载方案调它们，或对方案根调只适用于目录的方法，得 `unsupported`。方案根没有字节地址。
- **失败码：** 同 `user://` 合同的业务失败码，另加 `unknown-scheme`（没有这个方案）。方案没有声明的操作为 `unsupported`；服务端的其它内部码按 `io-failed` 交回。
- **改名、移动、复制、删除：** 只在声明了写的方案里可用：改名的新名按新建授权；移动的源按移动授权，复制的源按读授权，两者的目标都按新建授权，复制进没有写能力的方案为 `unsupported`。移动与复制只在同一个挂载点里，目标在别的挂载点时整批为 `outside-root`；入口预检时一批里任一项被拒，整批不执行；预检通过之后执行时按落点被拒的那一项单独失败，见上面“挂载方案”第二条。`identify` 可以跨挂载点。
- **结构性保护：** 挂载点本身、声明的随建子目录与监视子目录不能改名、移动、删除，也不能被新建、改名或移入同名的项占用；名字不分大小写比对，经链接指到它们也算；都为 `permission-denied`。删除按目录项本身授权：指向受保护文件的链接可以删。
- **事件：**
  - `changes`（过滤 `{scheme, mount}`）：一个挂载点的变化，载荷与 `user://` 合同的订阅同形，路径相对方案根、带挂载点名。声明了监视子目录的只推它下面的；每条按订阅方的读授权核对事件里的字面路径，读不到的不推；改名的两端只有一端读得到时，只见新位置当作修改，只见旧位置当作删除。文件服务自己写入的回声不以外部来源重复发出。
  - `roots`（过滤 `{scheme}`）：先 `ready`；根的条目可能变了推 `changed`，只说变了、订阅方重列，200 毫秒内的多次合并成一次；方案撤回时 `ended`。来源是注册方的根变化通知，以及经文件服务第一次建出挂载点的目录。
  - `schemesChanged`（过滤为空）：方案集合变了（注册、撤回），订阅方重取 `schemes()`。
- **按挂载点订阅：** 订阅不建目录。挂载点或监视子目录还不在时订阅照样 `ready`、进入等待；之后经文件服务建出它（第一次写、新建）时推 `resync`、开始跟踪。监视子目录被删掉而挂载点还在时推 `resync`、回到等待。订阅期间挂载点不因空闲关闭，退订后按空闲规则关闭。已知限制：等待期间由 shell 或外部程序建出的目录不叫醒订阅，要等下一次经文件服务的写入或重新订阅。
- **订阅的结束：** 订阅方收到 `ended` 与原因，之后不再有事件：方案撤回或提供者停止为 `unknown-scheme`，撤回不被订阅卡住；挂载点的目录被整个换掉为 `root-gone`，重新订阅读到新目录；挂载点不存在（注册方不认这个名字）为 `not-found`；方案不支持读为 `unsupported`；挂载点名不合法为 `invalid-address`；监视子目录按订阅方的读授权被拒时为授权给出的码；注册方的挂载声明出错、监视目录在却查看或监视不了为 `io-failed`，这几种都不先推 `ready`。根订阅在注册方建立根变化通知时出错以 `io-failed` 结束；建立之后通知那一侧运行中出错（例如 `temps://` 的容器监视）只记诊断，根订阅不结束、之后不再更新，是已知限制。
- **字节地址：** `GET`、`HEAD /api/nbook.files/raw/scheme/<方案>/<路径…>`，路径相对方案根、各段按 URL 编码，按浏览器调用方的读授权读挂载点里的文件；只读，没有写入的路由。回应头与 `user://` 的字节地址相同（类型、`nosniff`、`Content-Security-Policy: sandbox`、ETag），别的网页来的请求为 403 `cross-site`；受保护的、不存在的、没建的挂载点与没有的方案都为 404。挂载点的目录被整个换掉后，下一次请求读新目录。浏览器的文件客户端 `rawUrl` 对挂载方案的地址给出这个 URL，对方案根给 null。

### 找文件

`find({query, limit?, extensions?})`（`project`、`user` 两份合同）按名字或标题找文件，给输入框的 `@` 这样的“按字找”用，缺省交回 20 个，至多 100 个。`extensions`（可选，小写、不带点的扩展名数组，至多 16 个）给了就只找名字带这些扩展名的文件（不分大小写），先过滤再排序与截断，所以按类型找不会被别的文件挤出 `limit`（插图卡片按图片找，[`workbench.markdown-editing`](../workbench/markdown-editing.md) 输出 54）。一层层列，和 `list` 看到的一样，内容文件夹里的条目带标题；名字以 `.` 开头的不进。开头命中排前，其次名字或标题里有，最后路径里有，同级按路径。查询为空时都算命中。看够 5,000 项就停；停了或命中比 `limit` 多时 `truncated` 为真。读不了的子目录跳过，根读不了时失败。不搜文件内容。

## 状态与转换

本能力不引入持久状态。提供者注册随所属插件的激活与关闭登记和撤销；方案在提供者撤销后不可用，进行中的请求按 [runtime.plugins](../runtime/plugins.md) 的关闭规则结算。

| 状态/事件 | 结果 |
|---|---|
| 方案未注册 | 请求返回“方案不存在” |
| 提供者注册 | 方案可用，按能力声明受理请求 |
| 提供者撤销 | 新请求被拒；订阅收到结束通知（挂载方案的挂载点订阅与根订阅为 `unknown-scheme`）；挂载方案等在途请求结算后关闭全部挂载点，之后不再重开 |
| 挂载点 | 第一次请求或订阅开始跟踪时打开；没有在途请求与跟踪中的订阅且空闲 5 分钟后关闭，下次请求重新打开；同时打开的超过 64 个时先关空闲的，都在用就照开并写诊断 |
| 挂载点的目录被整个换掉 | 下一次请求按当前目录重新打开；它上面的订阅以 `root-gone` 结束 |
| 绑定的项目代次结束 | `project://` 的请求失败、订阅结束；窗口重新加载后按新绑定解析（切换项目即整页重新加载，窗口内不切换） |

## 副作用与数据

- 写入、改名、删除改变提供者背后的数据；读取、列出、监视无业务写入副作用。
- 文件监视由文件服务按订阅持有，订阅释放后停止。
- 暂存文件由写入方在根的暂存目录里建：项目在 `.nbook/staging/`，`user://` 与挂载方案在状态根下的 `staging/`；暂存目录与它的上级必须是根内的真实目录，是链接时写入失败。写入方在写入与提交期间持着这个暂存文件的活性锁（跨进程）；拥有根的进程打开根时只删取得到活性锁的暂存文件（写入方已不在），别的实例正在写的不删。
- 变更事件交给订阅方（资源管理器、History 等）；事件本身不持久化，持久记账由订阅方负责（例如 History）。
- 资源地址不含服务端绝对路径；不向浏览器暴露状态根、安装目录等服务端内部路径、数据库对象或凭据。用户自己登记的项目目录路径可以显示给用户（[`runtime.projects`](../runtime/projects.md)）。

## 失败与恢复

- 方案不存在、能力不支持、地址越界、权限不足、资源不存在、写入冲突、提供者不可用各自可区分。真实目录型提供者的业务失败码：

  | 码 | 含义 | 调用方怎么办 |
  |---|---|---|
  | `invalid-address` | 地址不合法 | 修正地址 |
  | `unknown-scheme` | 没有这个方案 | 不重试 |
  | `root-gone` | 方案根被移走、删除或换成别的目录 | 提示用户；不改投其它根 |
  | `outside-root` | 解析（含符号链接）后落在方案根外 | 不重试 |
  | `protected-path` | 受保护的控制目录（见 [workspace.files](files.md)） | 不重试 |
  | `permission-denied` | 操作系统拒绝，或目标只读 | 提示用户 |
  | `not-found` | 资源不存在（含悬空链接） | 重新列出 |
  | `not-a-file`、`not-a-directory` | 类型不符 | 重新列出 |
  | `not-text` | 不是 UTF-8 文本 | 不在文本编辑器打开 |
  | `too-large` | 超过正文上限（见 [workspace.files](files.md)） | 不在文本编辑器打开 |
  | `conflict` | 保存：基线与磁盘不一致，结果带当前基线；文件操作：目标已存在 | 交冲突处理或换目标名，不覆盖 |
  | `into-itself` | 移动或复制到自身或后代 | 换目标 |
  | `source-changed` | 操作的源与冻结时的身份不符（被替换、移走） | 重新选择 |
  | `unsupported` | 文件系统不支持排他改名、跨设备移动、复制特殊文件 | 不重试 |
  | `invalid-order` | 清单编辑给的名字不在清单里或重复 | 重新列出 |
  | `busy` | 别的文件操作占着操作锁，等不到 | 稍后重试 |
  | `io-failed` | 其它读写失败 | 可重试 |
  | `unsupported-capability` | 方案或位置不支持这个操作（挂载方案没声明的操作、虚拟根的真实路径） | 不重试 |
  | `cancelled` | 写入接口：`signal` 在提交之前触发，暂存文件已丢弃 | 不重试 |
  | `project-unavailable` | `projects://`：取不到项目的租约，或项目登记表损坏（详情带原因） | 提示用户；登记表修好后照常 |

  失败详情用资源地址描述，不带服务端绝对路径。路由层的失败（不可达、项目代次结束、写请求结果未知等）按 [远程服务](../runtime/plugin-channel.md) 原样交给调用方，不转成空结果。
- 挂载方案按注册方的授权规则拒绝写入（`permission-denied`）、隐藏受保护的文件（`protected-path`），例如 `docs://` 只读；Agent 对各方案的权限见 [`agent.resources`](../agent/resources.md)。Agent 写 `user://` 总要先经审批（[`agent/permissions.md`](../agent/permissions.md) 输出 7），文件服务本身不拦。
- 提供者异常不影响其它方案；监视中断时通知订阅方失同步，恢复后由订阅方重新核对。

## 边界与兼容

- owner：workspace-files（文件服务与首批提供者，内置插件 `nbook.files`）。真实目录型提供者的根访问按 [platform.files](../platform/files.md) 的包含、链接与身份规则实现，由 `nbook.files` 自己的受根约束原语提供；独立的平台文件插件随第二个使用方出现。
- 文件操作的语义（批量、冲突、逐项结果）沿 [workspace.files](files.md)；文件夹类型与清单沿 [workspace.folder-kinds](folder-kinds.md)。
- 浏览器经 [远程服务](../runtime/plugin-channel.md) 调用 `project://`、`user://` 两份合同；Agent 来源的事件进入这两份合同的订阅，两份合同的版本随之各加 1（版本 6），开着的旧窗口得到 `version-changed` 后要刷新。浏览器经 `nbook.files/schemes`（版本 2，加了 `find`）访问已注册的方案，见输出“浏览器访问已注册的方案”。
- 方案注册与服务端文件服务只在服务端进程内使用；注册方声明的授权、呈现与根变化通知经 `nbook.files/schemes` 间接交给浏览器。第三方注册（planned）随 `plot://`。
- 写入接口经插件 SDK 的 `@notnotype/nb-plugin-sdk/files` 子路径交给第三方插件（服务键、类型与 `baselineOf`；`baselineOf` 用 WebCrypto 计算，是异步的），在服务端与项目实例入口可用；服务端经项目合同提交暂存文件，项目合同版本随之加 1。
- 已知限制：判过落点之后、真正建目录或放下目录项之前，路径上的目录被别的进程或同一时刻的另一个请求换成链接，不在保证之内：状态根归用户、本机进程可信；Agent 的 shell 本就不受文件工具的规则约束（[`agent.resources`](../agent/resources.md) 的已知限制）。新建与浏览器保存的执行时再解析不另判，它们的落点在入口已按真实位置判过，再解析只会因这种并发替换而不同。
- Agent 文件工具的入参是资源地址。

## 验收与 Smoke

1. 经服务端文件服务对 `user://`、`projects://`、`sessions://`、`profiles://`、`temps://`、`docs://` 分别读、列出、取真实路径；`docs://` 写入被拒；未注册的方案返回“方案不存在”；挂载方案没声明的操作返回 `unsupported-capability`。glob、grep 见 [`agent.builtin-tools`](../agent/builtin-tools.md)。
2. 写作者、Agent 会话、系统分别写入同一 Project，订阅方收到的变更事件带正确来源；调用方无法冒充其它来源。
3. （planned，shell 已有，这条组合场景还没有测试）Agent 用 shell 修改项目下的文件：文件监视发出事件，来源为外部。
4. 一个内置测试插件注册挂载方案，只声明读与列出：读、列出可用；写、真实路径返回 `unsupported-capability`。重复注册同一方案被拒；插件关闭时在途请求先结算，之后方案不可用。
5. 经文件服务改名产生带新旧地址的改名事件，目录改名覆盖其后代；外部改名产生旧地址删除、新地址修改。经文件服务的新建、移动、复制、删除各只产生自己的精确事件，没有外部来源的回声；之后外部替换同名目录或修改移入的文件仍以外部来源发出。
6. 绑定的项目代次结束后，`project://` 的请求失败、订阅结束，迟到结果不投递；窗口重新加载后 `project://` 指向新绑定的项目。
7. 列出 3000 个文件的项目根与任意一层目录，不读取文件内容（以读取计数或文件访问记录核对）。
8. 挂载点寿命：空闲 5 分钟后关闭、在途的不关；第 65 个照开；同一挂载点并发的第一次请求只打开一次；关闭途中到来的请求等它关完后重新打开。
9. 跨项目访问：没在运行的项目经 `projects://` 读写成功，写入来源透传到项目实例；在取得租约之前、调用已发出之后分别取消，租约都被释放；项目子进程在写请求发出后断开，调用方得到 `unknown-outcome`；登记表损坏时为 `project-unavailable`，修好后照常。
10. 代表会话写：服务端 `nbook.agent` 注明会话的写入，订阅方看到来源为该会话；别的服务端插件注明会话为 `invalid-input`；浏览器给项目合同带来源参数为 `permission-denied`（远程提供方不能交回路由层的 `invalid-input`）；不带的浏览器写入照常。
11. 写入接口：对真实项目子进程，服务端 `stage` 一个 8 MB 的二进制文件与 `write` 一个文本文件，内容逐字节一致、浏览器订阅收到带来源的事件且没有外部回声；`expect` 为旧基线、`absent`、`any` 各自成立与冲突，`absent` 与“新建文件”并发恰好一方成功；写入函数抛错或取消后目标不变、暂存目录里没有残留。
12. 提交与外部改动交错：外部编辑器在两次提交之间改了文件，下一次以旧基线提交得 `conflict`；浏览器保存与写入接口的提交同一文件并发，恰好一次成功。
13. 结果未知：提交发出后项目子进程断开，调用方得 `unknown-outcome`；以原期望重试得到确定的结果；项目再次打开后暂存目录里没有残留。
14. 记账槽：一个测试插件贡献记账者，收到的改前、改后、来源与组与实际一致；记账者抛错或超时时提交照常成功、有诊断；撤回贡献后提交照常。
15. `readPath` 与 `read`：挂载方案里不露出的文件取不到；项目里指向根外的用户链接按目标给路径、指向控制目录的被拒；浏览器调项目合同取根外路径或提交为 `permission-denied`；`read` 超过 32 MB 为 `too-large`，读虚拟根得到文字。
16. 浏览器访问挂载方案：`schemes()` 按组与组内顺序排、标出只读；列出虚拟根得到说明与带标题、元数据的条目；读写、新建落在挂载点的目录里，不碰同名的 `user://` 路径；没有的方案为 `unknown-scheme`，方案没有声明的操作为 `unsupported`。
17. 浏览器的 `realPath` 不建目录：没建过的挂载点为 `not-found`、目录仍不在；建过的给出真实路径。
18. 浏览器的改名、移动、复制、删除：都落在挂载方案的目录里；挂载点本身与随建子目录不能改名、移动、删除，也不能被占名（不分大小写、经链接也不行）；复制的源按读判；指向受保护文件的链接能删；跨挂载点为 `outside-root`；没有写能力的方案不能复制进去；一批跨方案的被拒。
19. 按挂载点订阅：只推监视子目录下的变化，路径带挂载点；自己的保存以写作者为来源、不另报外部变化；两个挂载点的订阅互不影响；受保护的路径只推给读得到的调用方。
20. 等待与叫醒：挂载点与监视子目录还不在时订阅照样就绪；第一次经文件服务写入后推 `resync`，之后的外部变化照常推；监视子目录被删掉、再经文件服务重建后同样恢复。
21. 订阅的结束与放手：订阅期间挂载点不因空闲关闭；挂载点的目录被整个换掉时订阅以 `root-gone` 结束；方案撤回时订阅以 `unknown-scheme` 结束、撤回不被订阅卡住；注册方的挂载声明或根变化通知的建立出错时以 `io-failed` 结束、不推 `ready`；退订之后（含建立途中退订、叫醒交错时退订）挂载点按空闲关闭，不留订阅方、不开第二次监视。
22. 根的变化：有人订阅根时才注册根变化通知、都退订后撤掉；注册方的多次通知合并后推一次 `changed`；第一次建出挂载点的目录也推 `changed`。
23. 字节地址：按方案地址读到原始字节与类型，带 `nosniff`、`sandbox` 与 ETag，`HEAD` 只回头；别的网页来的请求为 403；受保护、不存在、没建的挂载点与没有的方案都为 404；挂载点的目录被整个换掉后读到新目录里的内容。
24. 经目录链接新建：会话 `s1` 的 `home/up` 是指向挂载点根的链接，`s1` 写 `sessions://s1/home/up/x.md`（还不存在）与带建上级目录的 `sessions://s1/home/up/new/x.md` 都得 `protected-path`（落在会话目录里 `home/` 之外），挂载点根下没有新文件与新目录；经 `home/up/home/attachments/y`（指回 `home/attachments/`）写得 `permission-denied`；`s1` 写 `sessions://s1/home/a/x.md`（`a/` 不在、要建）照常成功；经指到挂载点外的链接写仍为 `outside-root`；`profiles://`、`temps://` 的同样两例结果与改前相同。
25. 执行时按落点判：浏览器对 `sessions://s1` 一批移动 `[home/L → home/N, home/f.md → home/N/f.md, home/g.md → home/h.md]`（`home/L` 指向挂载点根），第一项完成、第二项为 `protected-path`、第三项照常完成，`home/f.md` 仍在、挂载点根下没有 `f.md`；同形的复制结果相同；后项改成移到 `home/N/home`（经链接就是 `home` 本身）为 `permission-denied`；目标的父路径在预检时就已是这条链接时整批被拒、不动任何文件；`profiles://` 里同形的一批照常完成。带建上级目录写 `home/new/x.md`，建 `home/new` 的那一刻同名位置被换成指向挂载点根的目录链接：写得 `protected-path`，挂载点根下没有 `x.md`。
26. 执行时按落点判的另三种情形：同一批移动 `[home/L → home/X, home/M → home/L, home/L/f.md → home/y.md]`（`home/L` 是一条目录链接、`home/L/f.md` 在入口经它解析到会话里的文件；`home/M` 指向挂载点根下的受保护目录，第二项之后 `home/L/f.md` 经链接落在那里）第三项得 `protected-path`，即使那里的 `f.md` 与会话里的某个文件是同一个文件的两个硬链接；一个方案声明了监视子目录 `w`（不在随建的目录里）时，写还不存在的 `w`（文件）得结构性保护的码，失败说明写调用方地址与实际位置；带建上级目录写 `w/x.md` 照常建出 `w`；替换已有文件与新建别的文件照常；会话目录已打开着、请求之前被换成指向别处的目录链接时，写入不在链接指向的位置建 `home/`，重新打开后按新的根判。

## 实现合同

- 公开入口：`files/shared/resource.ts`（`parseResource`、`Resource`、`Scheme`、`SCHEMES`）；写入接口是服务键 `workspaceFilesKey` 与 SDK 子路径 `@notnotype/nb-plugin-sdk/files`；写入来源与变更事件经 `files/shared/contracts.ts` 的事件 schema。方案注册与服务端文件服务也经 `files/shared/contracts.ts` 交给别的插件：贡献点 `SCHEMES_POINT`、`MountedSchemeSpec`（含 `MountDeclaration.watch`、`presentation`、`watchRoot`）、服务键 `workspaceFilesKey`（写入接口，实现已合入、条目仍待晋升）、`parseAddress`。浏览器访问已注册的方案：远程合同 `schemesFilesContract`（`nbook.files/schemes`）、`SchemeInfo`、`parseFileAddress` 与 `FileAddress`（本地方案与挂载方案的地址）、`watchUnitOf`（地址所在的订阅单位）、`schemeRawUrlOf`、`schemeTitle`（挂载方案的显示名，资源管理器与编辑器共用）、`isBuiltinMountedScheme`；浏览器的 `FilesService` 另有 `listRoot`、`schemes`、`watchSchemes`、`watchRoot`，`watch` 收订阅单位。
- owner 与依赖方向：`workspace-files`（内置插件 `nbook.files`）；真实目录型提供者的根访问按 [`platform.files`](../platform/files.md) 的包含、链接与身份规则，由 `nbook.files` 自己的受根约束原语提供（尚无独立的平台文件插件，随第二个使用方出现）。
- 不变量：
  - 调用方不能自称来源，来源完全由提供者按内核签发的调用方身份确定（`changes.test.ts` 的“写入来源：按调用方身份”）；
  - 文件服务自己写入的回声按真实路径的预期状态判定、不重复以外部来源发出（`changes.test.ts` 的“自己写入的回声”）；
  - 监视器报错、事件队列溢出或断线重连都推“失同步”而不是静默丢事件（`changes.test.ts` 的“订阅：共享、释放与失同步”）；
  - 挂载方案按地址里的路径与解析链接后的真实路径各授权一次，列出的每一项按它实际所在的位置再授权，推给浏览器订阅方的每条事件按它的字面路径逐订阅方授权；每次打开挂载点都核对容器与挂载点是真实目录（`schemes.test.ts` 的“授权”“容器被换成链接”，`schemes-remote.test.ts` 的“只推 home 下的变化”）；执行时选定真实落点之后、动磁盘之前按落点的真实位置再判一次（写的落点、每层要建的上级目录、搬运与改名的目标、重新解析出的移动与改名的源），一批里执行时被拒的那一项单独失败（`agent/resources.test.ts` 的 workspace/resources 验收 24–26 用例，`schemes-remote.test.ts` 的“文件操作”）；
  - 挂载点只在借用为 0 时关闭，请求从开始到结算、浏览器的订阅从开始跟踪到结束一直借用；`projects://` 的租约跟着每次调用取得与释放，路由失败原样交回（`schemes.test.ts` 的“注册与寿命”、`projects-scheme.test.ts`）。

## 证据

- 批准依据：[项目文件底座与 Files 竖切](../../proposals/project-file-foundation.md)（`accepted`，2026-10-02）的“分项决定”与方案第 1、3、8 节；2026-10-09 [w00017 待确认清单](../../../.agents/works/w00017-application-runtime-architecture/pending-confirmations.md) 的 t68 条目（实现顺序、来源按调用方身份、外部事件只分修改与删除、根访问由 `nbook.files` 提供）与 t69 条目（文件操作的失败码与事件前缀规则）；[多实例运行时拓扑](../../proposals/multi-instance-runtime-topology.md) 第 3、9 节（2026-10-07 `accepted`）与开发者 2026-10-07 在 [t54 实施计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t54-project-child-process/plan.md) 中的确认（`project://` 按客户端绑定解析、`projects://` 与路径可见性）；2026-10-14 本次晋升复核：glob、grep、bash、`tmp://`/`local://`/`docs://`/`projects://`、插件注册新方案的接口标 `(planned)`；2026-11-02 开发者在 [w00032 t08](../../../.agents/works/w00032-agent-integration/tasks/t08-resources-home/README.md) 定的方案注册、服务端文件服务、Agent 的方案与 `local://` 的取消（改为 `session://`），见 [t08 计划](../../../.agents/works/w00032-agent-integration/tasks/t08-resources-home/plan.md)；开发者 2026-11-02 批准这部分晋升为 `implemented`。写入接口、暂存与提交、操作分组与记账槽（planned）依据 [文件访问与改动记账](../../proposals/file-access-and-history.md)（2026-11-02 `accepted`）的第 1 阶段与 [ADR 0040](../../adr/0040-file-writes-staged-and-committed-by-root-owner.md)。写入接口依据 [文件访问与改动记账](../../proposals/file-access-and-history.md) 的第 1 阶段，开发者 2026-11-04 批准晋升。`bots://` 与归属插件的单数地址（“输入与前置条件”首批方案表与其下一句）依据 [提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 9、10 小节与 2026-11-30 的决策记录，实现见 [w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md)，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。浏览器访问已注册的方案（输出“浏览器访问已注册的方案”、验收 16–23）依据开发者 2026-11-27 在 [w00058 t01](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/README.md) 的“决定”（资源管理器显示 `projects://` 以外的方案，挂载方案是真实目录、支持改名删除移动与监视）与 [t01 计划](../../../.agents/works/w00058-agent-resources-in-workbench/tasks/t01-resources-design/plan.md)的“关键设计”。挂载方案执行时按真实落点再判（“挂载方案”第二条、“改名、移动、复制、删除”里执行时单项失败的一句、对应的已知限制、验收 24–26）依据开发者 2026-12-01 在 [w00043 t28](../../../.agents/works/w00043-neurobot/tasks/t28-mounted-real-path-auth/README.md) 定的修法与 [t28 计划](../../../.agents/works/w00043-neurobot/tasks/t28-mounted-real-path-auth/plan.md)；开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。Agent 写 `user://` 的审批改指 [`agent/permissions.md`](../agent/permissions.md) 输出 7（“失败与恢复”里的一句）随 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md) 去掉地址分类，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 实现入口：[`plugins/files/shared/resource.ts`](../../../packages/neuro-book/src/plugins/files/shared/resource.ts)、[`plugins/files/backend/changes.ts`](../../../packages/neuro-book/src/plugins/files/backend/changes.ts)、[`plugins/files/backend/mounted.ts`](../../../packages/neuro-book/src/plugins/files/backend/mounted.ts)（挂载方案）、[`plugins/files/backend/registry.ts`](../../../packages/neuro-book/src/plugins/files/backend/registry.ts)（方案注册）、[`plugins/files/backend/workspace-files.ts`](../../../packages/neuro-book/src/plugins/files/backend/workspace-files.ts)（写入接口）、[`plugins/files/backend/staging.ts`](../../../packages/neuro-book/src/plugins/files/backend/staging.ts)（暂存与提交）、[`plugins/files/backend/rooted.ts`](../../../packages/neuro-book/src/plugins/files/backend/rooted.ts)、[`plugins/files/backend/commit.ts`](../../../packages/neuro-book/src/plugins/files/backend/commit.ts)（执行时按落点再判）、[`backend/staged-commit.ts`](../../../packages/neuro-book/src/backend/staged-commit.ts)、[`plugins/files/backend/projects-scheme.ts`](../../../packages/neuro-book/src/plugins/files/backend/projects-scheme.ts)、[`plugins/files/backend/schemes-remote.ts`](../../../packages/neuro-book/src/plugins/files/backend/schemes-remote.ts)（浏览器访问已注册的方案）
- 合同测试：[`files/shared/resource.test.ts`](../../../packages/neuro-book/src/plugins/files/shared/resource.test.ts)、[`files/changes.test.ts`](../../../packages/neuro-book/src/plugins/files/changes.test.ts)、[`files/project-child.test.ts`](../../../packages/neuro-book/src/plugins/files/project-child.test.ts)、[`files/schemes.test.ts`](../../../packages/neuro-book/src/plugins/files/schemes.test.ts)（验收 1、2、4、8、10，验收 26 的声明子目录）、[`files/projects-scheme.test.ts`](../../../packages/neuro-book/src/plugins/files/projects-scheme.test.ts)（验收 9，真实项目子进程）、[`files/workspace-files.test.ts`](../../../packages/neuro-book/src/plugins/files/workspace-files.test.ts)（验收 11–13、15）、[`files/ledger.test.ts`](../../../packages/neuro-book/src/plugins/files/ledger.test.ts)（验收 14）、[`backend/staged-commit.test.ts`](../../../packages/neuro-book/src/backend/staged-commit.test.ts)、[`files/files.test.ts`](../../../packages/neuro-book/src/plugins/files/files.test.ts)（`find` 的 `extensions`：先过滤再截断；浏览器门面访问挂载方案，验收 16、18、19）、[`files/schemes-remote.test.ts`](../../../packages/neuro-book/src/plugins/files/schemes-remote.test.ts)（浏览器访问已注册的方案，验收 16–23；`find` 的排序、授权、起点失败；改名与移动的源在执行时分别按改名、移动判）、[`agent/resources.test.ts`](../../../packages/neuro-book/src/plugins/agent/resources.test.ts)（执行时按落点判，验收 24–26，真实 `sessions://`、`profiles://`、`temps://` 与真实链接）、[`bots/backend/scheme.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.test.ts)（`bots://` 一行）、[`agent/owner-roots.test.ts`](../../../packages/neuro-book/src/plugins/agent/owner-roots.test.ts)（归属插件的单数地址改写后交给文件服务，不生效的原样得 `unknown-scheme`）
- Smoke：不适用——没有独立 e2e，经 [`workspace.files`](files.md)、[`workbench.files-explorer`](../workbench/files-explorer.md) 的 e2e 间接覆盖资源读写部分
