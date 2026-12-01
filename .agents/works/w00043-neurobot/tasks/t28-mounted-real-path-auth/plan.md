# t28 实施计划：挂载方案按真实落点重新授权

行号按 `090e5d60c`（master）。路径省略 `packages/neuro-book/src/plugins/` 前缀时指这个目录下。

## 1. Context

**问题。** `nbook.files` 的挂载方案在服务入口授权两次：按地址里的路径一次，借到挂载点后按真实路径一次（`files/backend/mounted.ts:462-486`、`:565-577`）。第二次只在目标此刻已能解析时有效：`realPathFor`（`mounted.ts:982-994`）对 `write` 用 `root.resolve`，目标还不存在时得 `not-found`、交回 null，`#authorizeReal` 直接放行（`:568-569`）。之后执行层自己再解析、选定落点并动磁盘，不再授权：

- 写入接口的提交：`root.commit` 对不存在的目标走 `resolveSlot`，经父路径上的链接落盘（`files/backend/rooted.ts:350-368`）。
- 建上级目录：`ensureParents` 逐段 `resolveSlot` 后 `mkdir`；`mkdir` 遇 `EEXIST` 时重新解析，是目录（含目录链接）就接着用（`files/backend/staging.ts:155-185`，`EEXIST` 分支 `:174-179`）。
- 浏览器的整批移动、复制：预检时目标父路径不存在则跳过真实路径授权（`mounted.ts:263-272` 经 `#authorizeAt`）；执行时在锁内重新解析目标（`files/backend/commit.ts:100`，复制 `:149`），同批前一项可能已把一条链接放到后项目标的父路径上。

**影响。** 所有可写挂载方案。真正有路径内区分的是 `sessions://`（只露出 `session.jsonl` 与 `home/`，Agent 不写宿主写的子目录，`agent/backend/schemes.ts:255-264`）与 t09 要加的 `bots://`；`profiles://`、`temps://` 的授权只看挂载点（`schemes.ts:134`、`:184`），挂载点内链接到哪里结果都一样，指到挂载点外的被 `resolve` 拒为 `outside-root`（`rooted.ts:193`），它们只需回归。Agent 的写工具总是带 `createParents: true`（`packages/nb-harness/src/kit/tools/write.ts:38`），经 `workspace-files.ts:180-184,203` 进 `MountedScheme.commit`（`mounted.ts:326-334`）。这违反已实现的 [`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 4（“经符号链接落到不可写或受保护的位置，与直接访问那个位置同样处理”），也让 [`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) “边界与兼容”的已知限制（第 232 行，“操作内部等锁之后的重新解析不再授权；其间能替换链接的只有 Agent 的 shell”）不成立：批量里替换链接的是文件服务自己。

**探针（`/tmp/w00043-t28/probe/`，真实 `nbook.files`、真实 `sessions://` 声明与真实链接，输出在同名 `.out.txt`）。** 三种情形在 master 上都能复现，授权回调只被按字面调用：

| 情形 | 做法 | 实际落点 |
|---|---|---|
| 写不存在的文件 | `home/up` 指向会话目录根，会话 `s1` 写 `home/up/x.md`、`home/up/new/x.md`（建上级）、`home/up/home/attachments/y.txt` | 都 `ok`：`x.md` 与 `new/x.md` 在会话目录根（应为 `protected-path`），`y.txt` 在宿主写的 `home/attachments/`（应为 `permission-denied`）；`bots://lyra/memory/up/…` 落在 bot 目录根 |
| `createParents` 遇 `EEXIST` | 建 `home/new` 的 `mkdir` 前一刻把 `home/new` 放成指向会话目录根的链接（探针用 `mock.module` 包 `mkdir` 造时序） | `ok`，`x.md` 在会话目录根；`bots://` 同样 |
| 整批移动、复制 | 浏览器一批 `[home/L → home/N, home/f.md → home/N/f.md]`，`home/L` 指向会话目录根；复制同形 | 两项都 `done`，`f.md`、`h-copy.md` 在会话目录根；对照：父路径预检时已是这条链接时整批 `protected-path` |

**期望结果。** 文件服务每次选定真实落点之后、建目录或提交目录项之前，按落点的真实位置调用同一个授权；落点是重新解析得出的，就按这次解析判。三种情形分别得 `protected-path` / `permission-denied`，磁盘上不留文件与目录；正常的写与搬运不变。

**依据。** Task README；t09 审查 `design-review-opus.txt` 第 1 条、`design-review-omp.txt` 第 3 条、r2 omp 报告第 2 条（`/tmp/review-w00043-t09-design-r2/report-omp.txt:9-15`，仓库里没有 `design-review-r2-omp.txt`）。Spec：`workspace/resources.md` 输出“挂载方案”第二条（第 136 行，t09 第二稿加的 planned 句）、验收 24、“边界与兼容”第 232 行；`agent/resources.md` 输出 4。

**开发者已定。** 2026-12-01 另建本 Task 修，t09 等它合入；状态根归用户，并发替换目录可以不防，但要写明。

**并发替换（写进 Spec 与代码注释）。** 授权与真正的系统调用（`mkdir`、`rename`）之间，目录被别的进程或同一时刻的另一个请求换成链接，不在保证之内：状态根归用户、本机进程可信；Agent 的 shell 本就不受文件工具的规则约束（`agent/resources.md` 已知限制）；要关上这个窗口得用相对目录句柄的系统调用（`openat`、`mkdirat`、`renameat`），Node 与 Bun 的 `fs` 没有。本 Task 保证的是：**落点在预检时没按真实位置判过（还不存在），或者被同一请求自己的前几步改变了，选定时一定再判一次**。`EEXIST` 情形本身来自并发方，但不靠特判：采用目录之后，之后建的每一层与最终落点都按真实位置再判，结果与“链接一开始就在”相同。

**工作方式。** 在 `.worktree/w00043-t28` 从 master 开分支实现；Spec 与 Task 记录在主工作区改。碰安全边界，计划与实现都按高风险后端审查（见“验证”）。

## 2. 技术选型

无。没有通用问题；授权、解析与提交都沿用 `nbook.files` 自己的受根约束原语。

## 3. 关键设计

### 落点授权的形状：`files/backend/rooted.ts`

新增类型（与 `RootCommitOptions` 放在一起）：

```ts
/**
 * 选定落点之后、动磁盘之前的授权（docs/specs/workspace/resources.md 的“挂载方案”）：`path` 是相对根的真实路径，
 * 交回失败就不做。挂载方案按这次请求的调用方给（mounted.ts 的 #admit）；项目与 user:// 不给。
 */
export type Admit = (operation: "create" | "write", path: string) => RootedFailure | null;
```

- `RootCommitOptions` 加 `admit?: Admit`。`Root.commit`（`:350-387`）在两条分支都定下 `file`、`realPath` 之后（`:368` 之后）、算锁路径之前调 `admit?.("write", realPath)`，失败原样交回。已存在的目标也判：这一行不分新旧，最终落点只有这一个出口。
- 必须同步（`MountedSchemeSpec.authorize` 本就同步，`files/shared/schemes.ts:110`），判与系统调用之间不让出事件循环。

### 建上级目录与提交：`files/backend/staging.ts`

- `StagingCommitterOptions`（`:138-146`）加 `admit?: Admit`。
- `ensureParents`：`resolveSlot(prefix)` 之后、`mkdir` 之前（`:166-169` 之间）调 `admit?.("create", slot.path)`。`EEXIST` 分支（`:175-179`）采用目录时不另判：它没建任何东西，之后每一层的 `mkdir` 与最终落点各按自己的真实位置判。注释写清这一点与并发窗口。
- 调 `root.commit` 时把 `admit` 传下去（`:199`）。
- 被拒时已建的上级目录不撤：每一层建之前都判过，最终落点在已判可建的目录里却被拒，只有“目录可建、其中的名字不可写”的规则才会发生（现有方案没有）。

### 浏览器的搬运与改名：`files/backend/manifests.ts`、`commit.ts`

- `ManifestContext`（`manifests.ts:58-64`）加 `admit?: Admit`；`createBatch`（`BatchOptions extends ManifestContext`）与 `createOperations` 原样收下，不改签名。
- `createCommitter` 的 `target`（`commit.ts:76`）是锁内重新解析目标的唯一出口：解析成功后调 `context.admit?.("create", slot.path)`。`move`（`:100`）、`copy`（`:149`）、改名（`operations.ts:151` 经 `commit.move`）都经它，一处改全覆盖。被拒的项按这项的失败结算（`status: "failed"`、授权给的码），已完成的前项不回滚，后面的项照常按自己的落点判：与批量里别的单项失败同一规则（`batch.ts:88-110`）。
- 源不再判。理由（写进 `source` 的注释）：同一批里前项改变不了后项源的真实位置——位置变只能是它或它的祖先被移走，而在别的源目录下的源在预处理时已按真实路径标成 `covered` 跳过（`batch.ts:78-84`），锁内又按身份令牌核对是同一个目录项（`commit.ts:67-74`）；剩下的只有并发替换。

### 挂载方案一侧：`files/backend/mounted.ts`

- 新增私有方法 `#admit(target: Target, caller: SchemeCaller): Admit`：`create` 先过 `#structural(declaration, [path])`（`STRUCTURAL` 含 `create`，`:60`；与预检同样挡住经链接占用挂载点与声明的子目录），再调 `target.spec.authorize(caller, target.mount, operation, path)`；失败码照搬，说明写 `${address(mount)}/${path}：${code}`（相对路径，不含本机路径，`rooted.ts:12`）。`#authorizeReal`（`:566-577`）改为取到 `realPathFor` 的结果后调同一套判断（把结构性保护与 `authorize` 抽成一个内部函数，`#authorizeReal` 与 `#admit` 共用），授权规则只有一份。
- `commit`（`:326-334`）：本来就每次调用新建提交器（`:331`），加 `admit: this.#admit(target, caller)`；`body` 的参数改为取整个 `target`。
- `Opened`（`:77-84`）不再持有建好的 `operations` 与 `batch`，改持 `context`（`{root, changes, diagnose, folderKinds: false}`，`:688`）与批量的 `stopped` 回调；`rename`（`:252`）、`transfer`（`:274`）、`remove`（`:287`）每次调用用 `createOperations({...opened.context, admit})`、`createBatch({...opened.context, admit, stopped})` 现建（只是闭包，没有跨调用的状态：`commit.ts:48-91`、`batch.ts:54-58`、`operations.ts:38-41`）。`remove` 不需要 `admit` 也照同样写法，免得两种建法并存。
- 预检保留不动（`#run`、`#runBatch`、`#authorizeAt`）：整批在任何副作用之前拒绝（`:258` 注释所说的合同、验收 18）靠它；落点授权是执行时的第二道。
- `create`（`createPlain`，`execute.ts:63-75`）与浏览器的 `write`（`saveText` 经 `root.replace`）不加：两者的落点在预检时已按真实位置判过（`realPathFor` 对 `create` 用 `resolveSlot`，对已存在的文件用 `resolve`），执行时的再解析只会因并发替换而不同，属于上面的不保证范围；加了也关不上判与系统调用之间的窗口，却要改 `RootedRoot.replace` 与 `FilesService.write` 这两个项目根共用的签名。
- 改注释：文件头补一句“选定落点时再授权”；`#authorizeReal` 的 JSDoc（`:565`）与 `realPathFor` 的注释（`:977-981`）现在说“写一个还不存在的文件看父目录”，与代码不符，改成“目标还不存在时这里判不了，交给执行层在选定落点时判（`admit`）”；`transfer` 的 JSDoc（`:256-259`）补“执行时按落点再判，不过的那一项失败”。

### 不变量

- 动磁盘的每个落点（`mkdir` 的目录、提交的文件、搬运与改名的目标）在动之前都按它的真实位置判过一次；判用的就是动手用的那次解析结果（同一个 `slot.path` / `realPath`）。
- 项目根与 `user://` 不给 `admit`，行为不变。
- 授权规则只有一份（`spec.authorize` 加结构性保护），预检与落点共用。

## 4. Spec 与文档改动

逐句原文与新文见 `spec-changes.txt`。在主工作区 master 上先改（标 planned），实现合入后晋升。

- `docs/specs/workspace/resources.md`：输出“挂载方案”第二条的 planned 句改为“选定落点时按真实位置再判”的写法；“边界与兼容”第 232 行的已知限制改成只剩并发替换；新增验收 25（批量与 `EEXIST`）；验收 24 文字不变；晋升时改“实现合同”不变量第 4 条与“证据”的合同测试。
- `docs/specs/agent/resources.md`：不改（输出 4 已是要的行为）。
- `.agents/works/w00043-neurobot/tasks/t28-mounted-real-path-auth/README.md`：链接本计划、记进展。
- t09 的计划与 `bots/memory.md` 不在本 Task 改：t09 恢复时删掉它的 S1（改 `realPathFor` 的方案已被本 Task 取代），`bots://` 的同类回归随 t09 写。

## 5. 切片

| 片 | 内容 | 对应关键设计 | 提交边界与自跑验证 |
|---|---|---|---|
| S0 | Spec 改动（planned） | Spec 与文档改动 | 主工作区单独提交；`bun run docs:check`、`bun run governance:check` |
| S1 | `Admit` 类型；`Root.commit` 与 `ensureParents` 判落点；`mounted.ts` 的 `#admit`、`commit` 接上；注释 | rooted、staging、mounted 的 `commit` 部分 | 先写 S1 的用例（在 master 上失败），再实现；`bun test` 跑 `files/schemes.test.ts files/staging.test.ts files/workspace-files.test.ts files/backend/rooted.test.ts agent/resources.test.ts`；`typecheck` |
| S2 | `ManifestContext.admit`；`commit.ts` 的 `target` 判落点；`Opened` 改持 `context`，`rename`、`transfer`、`remove` 每次现建 | manifests/commit、mounted 的搬运部分 | 先写 S2 的用例；`bun test` 跑 `files/schemes-remote.test.ts files/batch.test.ts files/operations.test.ts files/files.test.ts agent/resources.test.ts`；`typecheck` |
| S3 | 变异检查、收口验证、实现审查与处理、Spec 晋升 | 全部 | 见“验证” |

S1 与 S2 各自一个提交，S2 依赖 S1 的 `Admit` 类型。

## 6. 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| `workspace.resources` 输出“挂载方案”第二条（落点授权句） | 下面验收 24、25 的用例合起来 |
| `workspace.resources` 验收 24 | S1：`agent/resources.test.ts` 新用例，真实 `nbook.agent` 的 `sessions://`、`profiles://`、`temps://`，经会话的资源视图 `write(…, {expect: "absent", createParents: true})`（与写工具同一调用，`kit/tools/write.ts:38`）：`session://up/x.md`、`session://up/new/x.md` 得 `protected-path`，会话目录根下没有 `x.md`、`new/`；`session://up/home/attachments/y` 得 `permission-denied`、`home/attachments/` 里没有 `y`；`session://a/x.md` 成功；指到挂载点外的链接仍 `outside-root`；`profile://up/x.md`、`tmp://up/x.md`（挂载点内的链接）照常成功、指到别的挂载点的链接 `outside-root` |
| `workspace.resources` 验收 25（新）：批量 | S2：`agent/resources.test.ts` 的“浏览器访问 Agent 的方案”新用例，真实 `sessions://` 经 `schemesFilesContract`：移动 `[home/L → home/N, home/f.md → home/N/f.md]` 得第一项 `done`、第二项 `failed`/`protected-path`，`home/f.md` 仍在、会话目录根下没有 `f.md`；复制同形；对照（预检时父路径已是链接）整批 `protected-path`；`profiles://` 同形的批量照常两项 `done` |
| `workspace.resources` 验收 25（新）：`EEXIST` | S1：`files/schemes.test.ts` 新用例，测试方案的规则仿 `sessions://`（`home/` 外写为 `protected-path`）；它的 `authorize` 收到 `create home/new` 时同步把 `home/new` 放成指向挂载点根的链接（故障点放在“判过、`mkdir` 之前”这个边界上，其余都是真的），写 `home/new/x.md`（`createParents`）得 `protected-path`，挂载点根下没有 `x.md` |
| `agent.resources` 输出 4 | 同验收 24、25 的 `sessions://` 用例 |

## 7. 验证

**基线。** 开工前在分支起点跑一遍 S1、S2 列的测试文件，记下结果。

**变异检查**（S3，先提交再改；恢复用 `git show HEAD:<文件> > <文件>`）：

1. 删 `Root.commit` 里的 `admit` → 验收 24 的 `home/up/x.md` 与 `EEXIST` 用例失败。
2. 删 `ensureParents` 里 `mkdir` 前的 `admit` → `home/up/new/x.md` 用例失败（`new/` 出现在根下）。
3. 删 `commit.ts` `target` 里的 `admit` → 验收 25 的批量用例失败。
4. `#admit` 里去掉 `#structural` → 验收 25 批量用例里加的一项失败：前项把指回根的链接移到 `home/N` 后，后项移到 `home/N/home`（真实位置是 `home` 本身）得 `permission-denied`（验收 18 的“经链接也不能占名”）；去掉后变成 `moveEntry` 的 `conflict`（`entry-ops.ts:61-71`）。

**收口。** `bun run test:affected --since master`（会带上贴着 `nbook.files` 的其它插件测试，例如表情编辑器的 `createParents` 写入）；`bun run --cwd packages/neuro-book typecheck`；S0 与晋升各跑 `docs:check`、`governance:check`。长验证前看 `cat /proc/loadavg`。

**e2e。** 不跑：改动只在服务端执行层，浏览器合同的形状与结果码不变（批量里多出的是已有的 `failed` 项）。资源管理器展示批量失败项的路径已有覆盖（`workbench.files-explorer` 验收 8）。

**审查（高风险后端，安全边界）。** 计划：Opus `reviewer` 先审，同时 omp `@review` 在后台审同一份说明。实现（S2 之后）：同样一份 Opus 加一份 omp。审查说明附探针目录与三种情形，要求审查者在真实挂载方案上复现结论再定级；omp 不开子审查、每核实一条就追加写报告。

**未验证边界。** 并发替换（判与系统调用之间换链接）不测，属于写明的不保证；Windows 上的链接（目录联接）不在本机测。

## 8. 测试分工

不分：后端小改动，测试由主会话写。

## 9. 不做与风险

**不做。**

- 不关并发替换的窗口（见 Context）。
- 不给 `create`、浏览器 `write`、搬运的源加执行时授权（理由见关键设计）。
- 不改 `realPathFor` 的预检算法（t09 第二稿的“最近的已在上级加其余各段”）：执行层判落点后它多余，`ensureParents` 每层都判，结论与之相同，还覆盖了它判不了的 `EEXIST` 与批量。
- 不碰项目根与 `user://`（没有授权回调）。

**风险。**

- *落点授权漏一个出口。* 挂载方案里动磁盘的落点：`Root.commit`、`ensureParents` 的 `mkdir`、`commit.ts` 的 `target`（搬运、复制、改名；复制目录时子项建在已判过的目标里，链接按链接复制，`entry-ops.ts:87-90`）——这三处加判；`createPlain` 与 `root.replace`（浏览器 `write`）不加，理由见关键设计；挂载点目录与 `ensure` 子目录（`mounted.ts:658-680`、`:962-975`）直接在容器或挂载点根下按名字建、逐层 `lstat` 核对是真实目录，字面就是真实位置，不用判。实现审查要专门核对这张清单是否全。兜底：变异检查 1–3 用真实 `nbook.agent` 的 `sessions://`（不是替身方案）与真实浏览器合同。
- *批量结果变化。* 以前整批成功、现在某一项失败；资源管理器按已有的逐项失败显示。只在“前项改变后项落点、且落到不可写处”时出现，正常搬运不变。
- *授权回调被多调用。* 每个落点多一次同步调用；现有方案的 `authorize` 都是字符串比较，t09 的 `bots://` 也写明同步、不读会话头。
- *回滚。* S1、S2 各一个提交，可单独回退；回退后回到 master 的行为（缺口重现）。t09 依赖两片都在，不能只留一片就开工 t09。
