# t32 实施计划：Agent 看到的作品地址不用项目 id；中文目录的短名（初稿）

## Context

开发者 2026-12-03 指出 Agent 看到的 `projects://<短名>/` 常是一串 hash（Task README）。查到的原因有两层：

1. **id 进了工具结果。** 会话的资源视图把 `project://<路径>` 改写成 `projects://<主项目 id>/<路径>`（`packages/neuro-book/src/plugins/agent/backend/resources.ts:35-37`），内置工具拿改写结果当显示地址（`nb-harness/src/kit/tools/read.ts:258-260` 的 `globalAddress`、`search.ts:78-82`、`write.ts:36-49`），合同也这样要求（`docs/specs/agent/builtin-tools.md:58` 输出 1“地址都是全局的”、`docs/specs/agent/resources.md:132`“交给模型与工具结果里的地址是全局形式”）。
2. **中文目录的短名没有意义。** 短名是目录名转小写、非 `[a-z0-9-]` 换 `-`，为空用 `project`（`packages/neuro-book/src/server/projects/registry.ts:49-52`，`docs/specs/runtime/projects.md:59` 输出 1），中文目录一律 `project`、`project-2`。`projects://` 的根本身已按短名列出（`files/backend/projects-scheme.ts:93`），只是对中文书没用。

开发状态的会话日志（`packages/neuro-book/.dev-state/agent/sessions/`，2026-12-03 用脚本逐事件分类）：含 `projects://<UUID>` 的事件 37 条，其中工具结果 24 条（`read` 21、`glob` 2、`eval` 1）、`eval` 里的嵌套工具结果 11 条、助手回复 2 条（回复正文里十几个 `[第一卷_第07章_雨夜酒馆.md](projects://c7a8e412-…/正文/…)` 链接）；工具参数里没有一次用 UUID，参数用的都是 `project://`（51 次）。所以实际的害处是：每个地址多 38 个字符的 token（列 100 个文件多约 3800 字符），回复里给用户的链接是 UUID 且（推断，见切片 3 的探针）在浏览器里点不开；README 说的“Agent 之后照着它读写”在这批日志里没有出现。

期望：Agent 看到、写进回复的本书地址是 `project://…`；别的书是 `projects://<有意义的短名>/…`；内部比对、权限判定仍以 id 为准；旧日志里的 `projects://<id>/…` 照旧能读。

依据：[`agent/resources.md`](../../../../../docs/specs/agent/resources.md)、[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md)、[`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md)、[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md)、[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md)、[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 8、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 28、58。

已确认的决定：无（本稿待开发者确认，问题清单见本 Task 的待定问题 1–5）。

## 技术选型

- 短名的字符判定：用 JS 自带的 Unicode 属性正则（`\p{L}`、`\p{Nd}`）与 `String.prototype.normalize("NFKC")`，不引第三方库。否决拼音库（例如 pinyin-pro）：词典体积大、多音字会错，中文用户读拼音不如读原字（待定问题 2）。
- 其余无通用问题。

## 关键设计

### 出口清单：id 从哪里交给 Agent 或界面

| 出口 | 现状 | 本计划 |
|---|---|---|
| `read` 的文件头 `[地址#标记]`、目录列表、图片说明、失败文字 | 改写后的全局地址（`read.ts:72,201,217,243`） | 经 `present` |
| `grep`、`glob` 结果 | 根的全局地址拼路径（`search.ts:131,233-237`） | 经 `present` |
| `write` 的结果头与 `details.files` | 全局地址（`write.ts:42-49`） | 经 `present` |
| `edit` 的引擎文字、部分失败摘要与 `details.files` | 进引擎前换成全局地址（`edit.ts:93-97`，builtin-tools.md:160） | 进引擎前换成 `present(expand(x))` |
| 审批向导的预览（权限请求的显示） | 全局地址（`preview.ts:50-56`） | 经 `present` |
| `eval` 里 `read` 的结构化值 `address`、嵌套工具结果 | 同各工具 | 随各工具 |
| 压缩后放回的文件头（`compaction/restore.ts:58-66`） | 按记下的地址再读 | 随 `read`，地址可以是 `project://`（`expand` 幂等，可重读） |
| 助手回复里的链接 | 模型照抄工具结果 | 随工具结果变成 `project://`；旧消息见“浏览器打开” |
| `@` 引用、资源管理器拖入 | 已是 `project://路径`（conversation.md:92 输出 28） | 不变 |
| 审批判定、规则比对、自有目录 | 展开后的全局地址字符串比对（`nb-harness/src/kit/approval/hook.ts:75-80,159-176,284`） | 仍用 id 形式；短名别名见“权限比对” |
| 会话日志 `session.jsonl` | 存工具结果原文 | 新结果写 `project://`；旧日志不改 |
| 文件服务的失败说明文字（`detail`） | 服务端拼的，可能带全局地址 | 不改（见“不做”） |
| `projects://` 根的列表 | `projects://<短名>`（`projects-scheme.ts:93`） | 不变，短名换新规则后可读 |

### `packages/nb-harness/src/kit/files/index.ts`：`SessionFiles.present`

新增可选方法：

```ts
/** 全局地址写成给模型与界面看的形式；同步、不碰磁盘。缺省原样。结果再经 expand 得到原来的全局地址。 */
present?(address: string): string;
```

- 套件只在“格式化出口”调用（上表“本计划”列写“经 `present`”的几处），内部的读写、`searchExcludes`、审批比对仍用 `expand` 的结果，不改套件里任何比较逻辑。代表路径：`read.ts` 的 `renderSnapshot`、`listOne`；`search.ts` 结果行；`write.ts`；`preview.ts`。加一个 `shown(files, address)` 辅助（`present` 缺省为恒等）放在 `files/index.ts`，各处只调它。
- `edit`：进引擎前把目标换成 `shown(files, expand(path))`，`save` 收到的地址再交 `SessionFiles` 时由它自己 `expand`（host-kit.md 输出 2“其余方法都先改写”）；`urlSchemes` 随之按显示形式取方案。这样引擎文字与 `details.files` 不用事后改写（守住 builtin-tools.md:160“不去改引擎的文字”）。
- 不变量：`expand(present(g)) === g`（有测试锁定，`testing/files-contract.ts` 加一条）；本机参考实现 `local.ts` 不给 `present`。nb-harness 不认识 `project` 这个名字，注释不写应用名（app-neutral 测试）。

### `packages/neuro-book/src/plugins/agent/backend/resources.ts`：NeuroBook 的 `present`

- `sessionResources` 交出 `present`：地址是 `projects://<context.project>` 或以 `projects://<context.project>/` 开头时换成 `project://` 加余下路径；其余原样。只认主项目 id，不查登记表，所以同步。
- 为什么本书写单数地址也稳：主项目写在不可改的会话头（`nb-harness/src/kernel/session/session.ts:550-558` 深冻结），fork 继承（`session.ts:742`），子代理继承（`agent/backend/subagents/tools.ts:354`），换 Profile 不变；所以同一棵会话树里 `project://` 始终指同一本书，满足 builtin-tools.md 输出 1“fork 或换 Profile 后仍指向同一个文件”的本意。
- 别的书不改写（模型写 `projects://<短名>/…` 就照样显示短名；写 id 就显示 id）。把别的书的 id 换成短名要查登记表（异步），收益小，不做。
- `searchExcludes`（`resources.ts:166-169`）不用改：它收的仍是全局地址。

### 权限比对：同一本书的两种写法（待定问题 4，推荐本 Task 做）

现状（从代码推断，未跑探针）：审批把路径与规则都 `expand` 后按字符串前缀比（`hook.ts:60,75-80,284`），`expand` 对全局地址原样通过，不把 `projects://<短名>/` 换成 id。于是有主项目的会话写 `projects://<本书短名>/secret/x` 时：用户的拒绝规则 `project://secret/**`（展开成 `projects://<id>/secret/**`）不命中；`auto` 下不算 `autoWrites`（`project://`），会去问审批模型。permissions.md:78 输出 8 只把“没有作品的会话经全局地址写作品”记成已知限制。短名变得可读以后，模型用短名写书的机会变多。

推荐做法：

- `nbook.files` 的写入接口加 `canonical(address, options)`：`projects://<引用>/…` 换成 `projects://<id>/…`（复用 `projects-scheme.ts` 的 `locate`），引用不存在原样交回；其余方案原样。
- 套件的审批钩子在比对前对每个路径对象、自有目录与 `autoWrites`/`confirmWrites` 根调 `SessionFiles.canonical?`（可选，缺省恒等），规则里带方案且引用段不含通配符的 glob 也换；查不出来（登记表坏）按“算不出来”处理（permissions.md 输出 5 的现有路径，偏紧）。
- 这是安全边界的改动，设计与实现都走 Opus 审查加 omp `@review`。

### `packages/neuro-book/src/server/projects/registry.ts`：短名规则（待定问题 2）

`shortNameBase(directory)` 改为：

1. 取目录名，`normalize("NFKC")`，转小写；
2. 字母（`\p{L}`）、十进制数字（`\p{Nd}`）与 `-` 留下，其余（空格、标点、`_`、`#`、`%` 等）换成 `-`，合并连续的 `-`，去掉首尾 `-`；
3. 至多 40 个字符（按码点截，截完再去尾部 `-`）；
4. 为空用 `project`。

`uniqueName` 把 Windows 保留名（`con`、`prn`、`aux`、`nul`、`com1`–`com9`、`lpt1`–`lpt9`）当作已占用，得到 `con-2`：短名是日志目录名（`src/project/config.ts:51`，`<状态根>/logs/projects/<短名>/`），现规则对英文目录 `con` 就有这个问题。

约束核对：

- 地址：`projects://<短名>/` 的第一段要过 `pathProblem`（`files/shared/resource.ts:59-70`）：不含 `/`、`\`、NUL，不是 `.`/`..`，不像盘符；新规则只出字母数字与 `-`，都满足。不含空白，shell 的地址替换（builtin-tools.md 输出 19“到空白结束”）与 Markdown 链接都不用转义；不含 `#`，`[地址#标记]` 的文件头不歧义。
- 地址栏：`projectUrl` 已 `encodeURIComponent`（`plugins/projects/shared/project-url.ts:7`），`resume` 的 302 也走它（`backend/last-opened.ts:75`）。
- 日志：目录名与 `[project <短名>#<代次>]` 前缀（`server/projects/manager.ts:555`）可以是中文。
- 解析：`resolve` 先比 id 再比短名（`registry.ts:193`）；一个目录名恰好是别的项目的 UUID 时按 id 先命中，与现在相同。

### 已登记项目的短名（待定问题 3，推荐不重算）

登记表里已有的短名不动（projects.md 输出 1“短名登记后不变”照旧）。要换新短名的用户把作品移出书架再加回：输出 15 已规定“移出后再登记该目录，按身份文件里的 id 得到同一 id 与新的短名”，不写新代码。业务代码不写兼容迁移；需要批量重算时交 t27 的统一迁移脚本（t27 尚未开工）。

### 旧会话日志里的 `projects://<id>/…`

- 服务端：照旧能读写，`resolve` 按 id 先比（`registry.ts:193`），不改。
- 浏览器（待定问题 5，推荐做）：`session-host.ts:1809-1829` 的 `openFromMessage` 只认 `project://`；`projects://` 在浏览器没有合同，按挂载方案交给服务端，得 `unknown-scheme`（`files/shared/resource.ts:113`、`backend/schemes-remote.ts:45,59`，推断，切片 3 先用探针确认）。改为：`projects://<引用>/<路径>` 的引用等于窗口绑定作品的 id 或短名时按 `project://<路径>` 打开；窗口绑定了别的作品时不打开，提示“这个文件属于另一部作品……”（复用 `reference.otherProject` 文案）；窗口没有绑定作品时交给编辑器（同输出 58 现有的最后一句）。这也让 bot 回复里的 `projects://<短名>/…` 链接在那本书的窗口里打得开。

## Spec 与文档改动

- `agent/builtin-tools.md`：输出 1 改为“主项目的文件写 `project://`，其余是全局地址；同一棵会话树里都指同一个文件”（planned）；实现合同 160 行 `edit` 那条改成“换成会话写法”。
- `agent/resources.md`：输出 21 的 `details.files` 写法同上（planned）；“边界与兼容”132 行改；已知限制加一句：别的会话读到这个会话日志里的 `project://`，指的是日志所属会话的书。
- `harness/host-kit.md`：`SessionFiles` 加 `present?`、（问题 4 选 A 时）`canonical?`，输出末尾追加两条（planned）。
- `runtime/projects.md`：输出 1 的短名规则（planned）；术语“短名”去掉“中文目录名的短名是 `project`”；场景 1 加“中文目录名得到中文短名、Windows 保留名加后缀”。
- `agent/permissions.md`（问题 4 选 A）：输出 8 加“`projects://` 的引用先换成 id 再比”，已知限制那句改写；验收追加一条。
- `workspace/resources.md`（问题 4 选 A）：写入接口加 `canonical`。
- `agent/conversation.md`（问题 5 选 A）：输出 58 加 `projects://<引用>` 一条；验收 13 追加。
- `files/backend/projects-scheme.ts` 的根说明（`DESCRIPTION`）不改。

## 切片

1. **短名规则**：`registry.ts` 与 `registry.test.ts`；`e2e/projects.e2e.ts:168-170`（中文目录 `雾港` 现断言 `?project=project`）改成新短名的编码形式。提交边界：Spec projects.md 同提交。验证：`bun test src/server/projects/registry.test.ts`，e2e 只跑 `projects.e2e.ts`。
2. **`present`**：nb-harness `files/index.ts`、`testing/files-contract.ts`、`tools/{read,search,write,edit,preview}.ts`；neuro-book `agent/backend/resources.ts`；`builtin-tools-project.test.ts:159-185` 的断言改成 `[project://a.md#…]`、`project://a.md`，加 `details.files` 与审批预览的断言；`resources.test.ts:212` 加 `present` 的往返。验证：`bun run test:affected --since master`、nb-harness 的 `app-neutral.test`。
3. **浏览器打开 `projects://<引用>`**（问题 5）：先在开发服务上点一次旧消息里的 UUID 链接，确认现在是否打不开；`session-host.ts` 与 `session-host.test.ts`“打开消息里的文件”加用例。
4. **权限比对规范化**（问题 4）：`files/backend/workspace-files.ts` 加 `canonical`；`agent/backend/resources.ts` 接上；nb-harness `approval/hook.ts`。先写失败的用例：真实项目子进程下，拒绝规则 `project://secret/**` 拦住 `write projects://<短名>/secret/x`；`auto` 下写 `projects://<短名>/a.md` 来源是 `auto-writes`。验证：`permissions.test.ts`、`builtin-tools-project.test.ts`、`auto-review.test.ts`、nb-harness `approval/*.test.ts`。设计与实现交 Opus 加 omp `@review`。

## 验收映射

新条目编号在 Spec 末尾追加，实施时补实际编号。

- `runtime.projects` 输出 1（短名规则）→ `registry.test.ts`“短名”用例；场景 1、browser-host 场景 12 → `projects.e2e.ts` 中文目录用例。
- `agent.builtin-tools` 输出 1、14（搜索结果）、9（`write` 结果）、`edit` 结果 → `builtin-tools-project.test.ts`（真实项目子进程）。
- `agent.resources` 输出 21（`details.files`）→ 同上；`harness.host-kit` 新条目（`present` 往返）→ `testing/files-contract.ts`。
- `agent.permissions` 输出 8 新句与新验收（问题 4）→ `permissions.test.ts`、`builtin-tools-project.test.ts`。
- `agent.conversation` 输出 58 新句、验收 13 追加（问题 5）→ `session-host.test.ts`。

## 验证

- 单测与合同测试按切片列出的文件；收口 `bun run test:affected --since master`。
- e2e 合入前跑一次：`projects.e2e.ts`、`agent-conversation.e2e.ts`（审批向导的预览带地址）。实施中只重跑改到的那个。两份开工前先在起点上各跑一遍记基线。
- 真实页面：在开发服务上让 Agent 对一本中文目录的样本书 `glob`、`read`、`edit`，看工具卡片、回复链接与改动标签都是 `project://…` 且点得开；新登记一个中文目录，看书架打开后的地址栏。
- 未验证边界：文件服务失败说明里的全局地址；别的会话读到的 `project://`（已知限制）。

## 不做与风险

- 不把别的书的 `projects://<id>` 改写成短名（要查登记表；模型自己写的地址照样显示）。
- 不改文件服务失败说明（`detail`）里的地址文字。
- 不加“重命名短名”（projects.md 目标与非目标已写为后续范围）。
- 风险：`present` 只在格式化出口调用，漏一处就还会露出 id。兜底测试用真实内置工具与真实项目子进程（`builtin-tools-project.test.ts`），断言结果文字里不含主项目 id。
- 风险：模型在一个会话里读到另一个会话日志的 `project://`，会理解成自己的书。记已知限制。
