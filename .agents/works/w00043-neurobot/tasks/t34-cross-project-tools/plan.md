# t34 跨作品与绑作品的 Agent 都能用作品相关的工具：实施计划（第 2 稿）

状态：第 2 稿，已按[设计审查](evidences/design-review-sonnet.txt)的[处理表](evidences/design-review-disposition.txt)改过；待开发者确认，确认前不改产品代码、不提交实现。待定问题见 [`questions.txt`](questions.txt)，主会话按推荐定、开发者没有异议即算追认（Task README 决定 3）。凡从代码推断、没跑过的，标“推断”或“未验证”。末尾有“设计审查的处理”一节，逐条写落在哪里。

## Context

**为什么做。** 开发者 2026-12-07：bot 的主对话不绑作品（2026-11-18 提案点过“同意”；会话头里的作品建会话时定下、不可改），所以用不了设定（canon）这类“绑作品”的工具：它们按会话所属的作品找世界，没有作品回 `no-project`。定方向 A：这类工具多一个可选参数“哪本书”（短名），不写就按会话所属的作品；不动会话头，不推翻“主对话不绑作品”。其它绑作品的工具照改；务必让两类 Agent 都能用，两种 Agent 的提示词按需调整。

**两类 Agent。**

| 类 | 谁 | 有 `project://` | 凭据 | 有设定工具 |
|---|---|---|---|---|
| 绑作品 | 窗口绑着书时新建的会话（`agent/web/session-host.ts:1281` 把窗口的作品写进会话头）、绑了作品的定时任务（`bots/schedule.md:134`）、它们派出的子会话（`subagents/tools.ts:354` 照抄父会话的 `project`） | 是 | 会话头的 `project`（项目 id） | 主创等 `defaultForAll` 的工具都有；`defaultTools: false` 的岗位（临时帮手）没有 |
| 跨作品 | bot 主对话（`bots/main-conversation.md:20`，Profile `COMPANION`，`bots/backend/profile.ts:22`）、书架窗口（没绑书）里新建的会话、不带 `project` 的 `startTask`（`agent.ts:396`） | 否，`project://` 回 `no-project`（`agent/backend/resources.ts:36`），用 `projects://<短名>/…` | 无 | 有（工具表同主创，`MAIN_PROFILE_TOOLS`） |
| bot 派的子会话 | bot 主对话只能派临时帮手（`profile.ts:22` 的 `agents.allowed` 只有 `ADHOC_PROFILE`）；会话头的 `project` 照抄父会话，即没有 | 否 | 无 | 没有：临时帮手声明 `defaultTools: false`（`builtin/profiles/adhoc.ts:24`），不加 `defaultForAll` 的设定工具与 `canon` 对象的方法（`agent/contributions.md` 输出 4）；只有用户在绑定里 `added` 才有 |

**依据。** 项目引用规则（先比 id、再比短名、精确相等）：`docs/specs/runtime/projects.md` 术语“项目引用”，实现 `server/projects/registry.ts:213-217`；canon 工具的合同 `docs/specs/canon/agent-tools.md`；审批 `docs/specs/agent/permissions.md`；提示词规范 `docs/standards/prompts.md`。已确认的决定：开发者 2026-12-07 的方案 A。相关 Task：t31（星璃岗位，计划第 4 稿已定、未实现）、t32（地址写法，已合入）、t33（本书短名展开，分支 `w00043-t33/short-name-expand` 审查中）、w00039 t48（canon 对象与 plot 的新方法，主工作区未提交计划）。

### 盘点

查法：`grep` 搜 `session.project`、`context.project`、`project://`、`projects://`、`agentTool(`、`subjects`、`foreground`，再逐个读调用点。**事实来自读代码；没有对“没有作品的会话经 `projects://<短名>/…` 用每个文件工具”跑真实探针，这一格标“未验证”，切片 1 补。**

| 对象 | 怎么找作品 | 没有作品时 | 读写 | 审批认什么 | 加“哪本书”参数 |
|---|---|---|---|---|---|
| canon 四个工具（`canon/backend/agent-tools.ts`） | `withWorld(…, session.project, …)`：`:120`、`:153`、`:185`、`:281`；共用核心 `agent-core.ts:42-57`，`projects.acquire(project)` 取租约后经 `{project}` 目标调世界服务 | 码 `no-project`，文字“这个会话不属于任何作品，设定工具用不了。”（`agent-core.ts:43`）；没有项目登记 `project-unavailable`（`:44`）；租约被拒一律并成 `project-unavailable`“作品打不开：<reason>（<detail>）”（`:46`，含 `unknown-project`，文字里还带项目 id） | lookup、tree、read 读（`shared`），write 写（`exclusive`，`agent-tools.ts:38-110`） | 认工具名与参数：四个工具都没有 `subjects`（`agent/shared/points.ts:147` 缺省没有），没有路径对象；`auto` 下 `canon_write` 每次交审批模型（Spec 已知限制）；作品规则文件只读会话那本（`permissions/project-rules.ts:16-18`） | 是 |
| eval 的 `canon` 对象六个方法（`canon/backend/agent-object.ts:305` 的 `method()`） | 同上，同一个 `withWorld` | 同上；`READ_CODES`（`agent-object.ts:167`）列的码才把 `details` 交给代码 | query、get、schema、history 读；edit、revert 写 | 同上；嵌套调用各按读或写等级再问（Spec 已知限制） | 是 |
| 排在后面的 canon 同族 | Spec 输出 14 的 `canon_tags`（planned，代码里还没有）；t48 计划的 `canon.chapters`、`changes`、`writeChanges`、`decisions`、`writeDecisions`（`t48 plan.md` 3.3 节）与 plot 追加的六个方法（`t48 plan.md:132-140`，挂在 `canon` 对象上，经 `plotAuthorContract` 调项目实例） | 同上 | 读与写都有 | 同上 | 是：用同一个底层取书函数（见“关键设计”），各绑自己的合同 |
| 文件类内置工具 `read`、`write`、`edit`、`grep`、`glob`、`shell`（`nb-harness/src/kit/tools/`） | 只经会话的资源视图改写地址（`resources.ts:30-39`）：`project://` 换成 `projects://<主项目 id>/…`；`projects://<短名或 id>/…` 原样通过，文件服务按“先 id 后短名”解析并每次调用取租约（`files/backend/projects-scheme.ts:70-77`（`locate`）、`:98-110`（`call`，取租约再调用）） | `project://` 回 `no-project`“这个会话不属于任何作品，project:// 不可用”；`projects://<没登记的>` 回 `not-found`“没有登记项目 X”（`projects-scheme.ts:73-75`）；shell 的工作目录是 `session://`、没有 `$NBOOK_PROJECT`（`resources.ts:193-201`） | 都有 | 认路径：判定对象是展开后的全局地址，按字符串前缀比（`nb-harness/src/kit/approval/hook.ts` 的 `inside`）；没有作品时 `autoWrites` 为空（`resources.ts:199`），`auto` 下写 `projects://…` 问审批模型（`auto-review.test.ts:173` 已有用例，用脚本化审批端点）；作品规则文件只读会话那本（`project-rules.ts:17`，没有作品为 `[]`），permissions.md 输出 8 已把“没有作品的会话经全局地址写作品不受 `project://` 规则约束”记为已知限制 | 不需要：地址本身指明书。“没有作品的会话经 `projects://<短名>/…` 读写、搜索、列出”的真实运行时核对：未验证 |
| `nbook.agent.rules` 规则扩展（`builtin/profiles/rules.ts:15-17`、`:36`） | 开场读 `user://AGENTS.md` 与 `project://AGENTS.md` | `no-project` 时跳过本书规矩，不报错 | 读 | 不适用 | 不适用；跨书写设定时那本书的 `AGENTS.md` 不进开场，记为不做（见“不做与风险”） |
| page-agent 的工具与 `ui` 对象（`page-agent/backend/tools.ts:62`、`windows.ts:61-64`） | 按会话的作品选窗口：有作品选打开这部作品的窗口，没有作品选没打开作品的窗口 | `no-window`“没有书架窗口：这个会话不属于任何作品，只能用不打开作品的窗口” | 读（快照、截图）与高亮 | 工具声明里的等级与 `subjects`（`tools.ts:203`，`{kind: "screen"}`） | 不加：`toolBase` 带 `foreground: true`，没人在窗口前的会话（bot 归属与后台会话及其子会话）里去掉这类工具（`agent/backend/tools.ts:145`、`contributions.md` 输出 4）；剩下的是书架窗口里的前台会话，选的就是用户眼前的窗口，不是“哪本书”的问题 |
| plot（`plot/backend/`） | 没有 Agent 工具：`plugin.ts` 是项目实例入口，`server.ts` 只替项目入口调模型；`results.ts` 是远程合同的结果写法（grep `agentTool`、`TOOLS_POINT` 没命中） | 不适用 | 不适用 | 不适用 | 不适用；t48 的六个方法进来后走同一个取书函数 |
| tasks（`tasks/backend/core.ts:105`、`groups.ts`） | 任务面板的行按“作品、会话、应用”分组，不是 Agent 工具 | 不适用 | 不适用 | 不适用 | 不适用 |
| `nbook.agent.spawn`（`subagents/tools.ts:354`） | 子会话照抄父会话头的 `project`（可能没有） | 子会话同样没有作品 | 写会话 | 按 spawn 工具 | 不加参数；能不能用设定工具看子会话的 Profile：临时帮手没有（见上表第三行），主创等有的可以自己写 `project` |
| 临时帮手的提示词（`builtin/profiles/adhoc.ts:30`，`version: "3"` 在 `:37`） | `WORK` 写死“书的文件在 project:// 下，中间产物放 session://” | bot 派出的子会话没有作品，这句话在它那里恒为 `no-project`，没有无书时的写法（对比写作助手 ROLE“没有打开书时可以讨论”，`main.ts:39`） | 不适用 | 不适用 | 不是参数问题，是提示词：随提示词切片改（见“两类 Agent 的提示词”） |

**没有查到的。** 在 `packages/neuro-book/src` 与 `packages/nb-harness/src` 内没搜到别的工具按 `session.project` 取作品；`agent/backend/builtin/common.ts:6` 的 `workingAddress` 没有调用方（grep 只命中定义）。更广的范围（`neuro-agent-harness` 等冻结包、legacy）没有查。

**现有提示词里与“书”有关的句子。** 写作助手 ROLE“书的文件在 project:// 下。没有打开书时可以讨论，产物放 session://”（`builtin/profiles/main.ts:39`）、SHELL_NOTE（`:64`）；常驻助手“不绑定某一本书，没有 project://：用户提到哪本书时，按 projects://<短名>/… 去读写那本书”（`bots/backend/profile.ts:26`，t31 重写）；`docs://agent/addresses.md` 已写“`projects://` 已登记的书，`projects://<短名>/…` 读写别的书”；临时帮手见上表末行。

## 技术选型

无新依赖。解析引用复用 `ProjectsService.acquire(reference)`（`shared/projects.ts:147` 一带；`server/projects/manager.ts:242-262` 先解析再取租约），不另写按短名找 id 的代码；“列出已登记的短名与书名”用同一个服务的 `list()` 加 `readMetadata(id)`（`projects-scheme.ts` 的 `virtual()` 就是这样取书名的）。

## 关键设计

### src/shared/book-ref.ts（新增）：取书只在一处，与具体合同无关

取书拆成两层，解决“共用函数住在 canon/backend、plot 引不到”的问题：

- **为什么放 `src/shared/`。** `architecture.test.ts:151-154` 规定跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`import type` 例外；`*.test.ts` 不在扫描内，`architecture.test.ts:55`），所以 plot 插件的后端引不到 `canon/backend/agent-core.ts`（grep 现状：`plot/backend` 对 canon 的导入都落在 `canon/shared/contracts`）。`src/shared/` 不属于任何插件，两边都能引；它是 neutral 一侧，只能引共用代码与包（`architecture.test.ts:145-149`），这个文件只依赖 `nbook/shared/projects`（`ProjectsService`、`ProjectLease`）与 `typebox`（`src/shared/` 里已有多处用，如 `settings.ts`），符合。
- **依赖与方向。** `book-ref.ts` 不依赖 nb-harness，所以不交 `ToolResult`，只交 `{code, text}`；canon 的 `failed(code, text)` 与 plot 各自把它包成自己的结果。`canon/backend/agent-core.ts`、t48 的 `plot/backend/agent-plot.ts` 都导入 `nbook/shared/book-ref`；`book-ref.ts` 不导入任何插件。
- **导出。**
  - `BookRef`：`{id, name, explicit}`。`id` 是项目 id，`name` 是短名（`lease.id`、`lease.name`，`shared/projects.ts` 的 `ProjectLease`），`explicit` 是这次调用写了 `project`。
  - `BOOK_PARAMETER`：JSON Schema `{type: "string", minLength: 1, description}`；`BookParameter`：同一段描述的 TypeBox 版（`Type.Optional(Type.String({minLength: 1, description}))`），给 eval 方法的 `Type.Object` 用；描述只写在这一处：`哪本书：作品的短名（projects:// 列出的短名）。不写是这个会话所属的书；会话没有所属的书时必须写。`。对模型只讲短名，不提 id（代码仍认 id，因为会话头与程序间传的是 id）。
  - `withBook<R>(projects, sessionProject, given, signal, run, fail)`：`projects: ProjectsService | null`，`sessionProject: string | undefined`（会话头的作品），`given: unknown`（调用写的 `project`），`run(book: BookRef, lease: ProjectLease): Promise<R>`，`fail(code, text): R`。逻辑：`given === undefined` 用会话的作品；`given` 是非空字符串用它；其余（空串、非字符串、`null`）当“写了但写错”走 `unknown-project`，不回落本书。两者都没有 → `no-project`；`projects === null` → `project-unavailable`“这个实例没有项目登记，设定工具用不了。”；`projects.acquire(引用)` 被拒时 `unknown-project` 与别的拒绝分开（下节）；取到租约后先查 `signal.aborted`（`fail("cancelled", "调用已取消。")`），`run` 在 `try` 里，`finally` 释放租约。
  - `bookSubjects(args)`：给审批的判定对象（见“审批对象”一节）。
- **各用各的合同。** canon 的 `withWorld` 在 `withBook` 之上套 `canonWorldContract` 客户端；t48 的 plot 方法在同一个 `withBook` 之上套 `plotAuthorContract`（`plot/shared/author.ts`，扩 `callers: ["browser", "server"]`）。租约的获取、释放、取消检查与失败文字不再各写一份。
- **怎么保证 t48 不另写一份。** ① t34 先于 t48 的新方法合入（Task README 决定 3），t48 计划要补一句“取书用 `nbook/shared/book-ref`，参数用它的 `BookParameter`”（t34 合入时在 t48 计划里追加，不改它的设计）；② 架构测试加一条（`src/architecture.test.ts`，与现有的读源文件扫描同写法）：`plugins/canon/backend/agent-*.ts` 与 `plugins/plot/backend/agent-*.ts`（非测试）里不出现 `.acquire(` 与 `session.project`——取书只经 `book-ref`；这是文本扫描，拦得住照抄一份的写法，拦不住换个名字绕开，所以变异检查里手动加一次 `session.project` 看它红。

### 取书的失败码与文字（`withBook` 交出，只对模型讲短名，不露项目 id）

- **已登记清单** `registeredText`：来自 `projects.list()` 与每个项目的 `readMetadata(id)`，写成 `短名（书名）`，用顿号分开，至多 20 本，多的写“等共 N 本，读 projects:// 看全部”；没有书名的只写短名；登记表读不了（`registry-invalid`）时省略清单。读 `projects://` 根的行是 `- projects://xingxia 星夏（state: …）`（`projects-scheme.ts` 的 `virtual()`），用户说的是书名，所以清单带书名。
- `no-project`（码不变，文字改）：“这个会话没有所属的作品。要在 project 参数里写哪本书：作品的短名。已登记：xingxia（星夏）、…”。
- `unknown-project`（新码，从 `project-unavailable` 里拆出）：按来源分两种文字，来源由 `book.explicit` 区分：
  - 模型写的 `project`（含空串、非字符串）对不上：“没有叫“X”的作品。project 写作品的短名，不是书名。已登记：…”。`X` 是模型自己写的字符串，不是代码里的 id。
  - 写的是 `project://`（本书）或 `projects://…`（地址）：专门提示“project 只写短名，不带地址。要用本书时不写这个参数；别的书写它的短名。已登记：…”（没有所属的书时去掉“要用本书时不写”这半句，因为没有本书）。
  - 没写 `project`、会话头里的作品已不在书架（被移出了）：“这个会话所属的作品已经不在书架上，设定工具用不了；请告诉用户。”不叫模型改 `project`，不回显会话头里的 id（`agentProjectsRoot` 专门去掉 `meta.id`，`resources.ts:117-125`；`builtin-tools.md` 输出 1）。
- 其余租约被拒（`registry-invalid`、`admission-closed`、`create-failed`、`generation-gone`）与没有项目登记仍是 `project-unavailable`：“作品打不开：<reason>（<detail>）”（现状 `agent-core.ts:46`；这些 `detail` 里没有项目 id，推断：`manager.ts:242-262` 里只有 `unknown-project` 的 detail 带引用本身）。
- 工具与 eval 对象共用这套码与文字；eval 的码表（`READ_CODES`，`agent-object.ts:167`，`WRITE_CODES` 从它展开）加 `unknown-project`，否则 eval 里拿不到这条失败的 `details`（`eval.md` 输出 8）。

### canon/backend/agent-core.ts：`withWorld` 与标注

- `withWorld(services, session, args, signal, run)`，`run(call, book)`：在 `withBook` 之上建 `canonWorldContract` 的客户端（原 `agent-core.ts:48-50` 的写法）；`failed(code, text)` 把 `book-ref` 的失败包成工具结果。参数解析、租约只在这里与 `book-ref` 两处；工具与方法的 `execute` 不再读 `session.project`。
- `Context` 带上 `book`。作品标注（审查第 4 条）：
  - 读取结果：写了 `project` 的调用（`book.explicit`）第一行行首加 `作品：<短名>｜`，即 `作品：星夏｜位置：…｜版本：…`；版本串仍是最后一项，所以现有测试取版本的正则（`canon/agent-object.test.ts:147`、`:202` 的 `/版本：(\S+)/u`）不受影响；没写时第一行与现在一致。
  - 写入回话与还原回话（`writtenReply`，`agent-tools.ts:255`；还原 `agent-object.ts:568` 一带）：**无论写没写 `project` 一律标**“作品：<短名>”（行首）。理由：绑作品的会话里模型读别的书时写了 `project`，写的时候忘了写，写入会静默落到本书；写入回话总带作品名，漏写有一句线索，成本是回话多一小段。eval 的 `query`、`get` 文字同读取规则、`edit`、`revert` 的文字同写入规则；`details` 的结构不变（代码自己写了 `project`）。
  - 不露项目 id。
- 版本串不改：两本书世界版本号与读取摘要都相同时，拿 A 书的版本串写 B 书会通过检查；写进已知限制，用首行与回话的作品名缓解。

### canon/backend/agent-tools.ts 与 agent-object.ts：接上参数

- 四个工具的 `parameters.properties` 加 `project: BOOK_PARAMETER`；六个方法的 `QueryArgs`、`GetArgs`、`SchemaArgs`、`HistoryArgs`、`EditArgs`、`RevertArgs` 加 `project: BookParameter`；各个 `execute` 把 `session` 与 `args` 传给新的 `withWorld`（`agent-tools.ts:120`、`:153`、`:185`、`:281`，`agent-object.ts:305` 的 `method()`）。
- 内核在审批之前按声明的 `parameters` 校验参数（`nb-harness/src/kernel/run/tools.ts:427`，嵌套调用经同一个 `judge`，推断，用例核对）：空串与非字符串得 `invalid-arguments`，到不了 `execute`；`withBook` 里对它们的处理是兜底，不依赖它。
- 参数加了，工具声明的 `version` 升一位（Spec“边界与兼容”：改参数含义要升）：`canon_lookup` 1→2、`canon_tree` 1→2、`canon_read` 2→3、`canon_write` 3→4；六个方法 1→2。内核会在下一轮给打开着的会话（含 bot 的长期主对话）写“工具已变化”提醒（`nb-harness/src/kernel/run/loop.ts:123-136`），机制已有。
- 不变量：写入者仍由工具填 `{kind: "agent", session}`，模型改不了；请求 id 仍由会话 id 与 `invocation` 合成（不含作品；世界各有各的结局表，跨书不会撞）。

### 审批对象：设定工具声明 `subjects`

读过的路径：工具实现交 `subjects(args)`（`agent/shared/points.ts:147`，只拿参数，不拿会话），`nbook.agent` 的 `tools.ts:170` 的 `subjectsOf` 取它（`activate` 为真时先激活提供方），交给套件的审批钩子（`nb-harness/src/kit/approval/hook.ts:105-106`）。钩子把 `path` 与 `command` 以外的对象归进 `others`（`hook.ts:332`），之后有三处消费：

1. **用户与作品的规则**：`subject` 匹配器按 `kind` 与通配 `value` 比（`rules.ts:145-149`），所以用户能写“工具 `nbook.canon.write`、`subject` 种类 `project`、值是某本书”的规则；字面比对，短名与 id 不等价（同 permissions.md 输出 8 的已知限制）。`deny` 在一切模式下先于别的步骤生效（`judge.ts:53`）。
2. **`auto` 的审批模型**：判出“交给审批者”后，`request.subjects`（`hook.ts:134`）进审批模型的输入 `pending_action.subjects`（只在非空时带，`review.ts:142`）；`pending_action.args` 本来就含 `project` 原字符串，`subjects` 多出来的是“这是一本书”的种类标注。系统提示词要求“anything outside the current project”转人工（`review.ts:66`），而它收到的 `project` 字段是主项目的全局地址 `projects://<id>`（`permissions/index.ts:65-68`）。
3. 不触及“自有目录”与 `auto-writes`：这两处要写路径（`hook.ts` 的 `writesOnlyOwn`、`isAutoWrite`），设定工具没有路径；`others` 非空只会让它们更不成立。`allow-writes` 与 `yolo` 模式下写入照放行（`judge.ts:65-66`），与 `subjects` 无关。

设计：新增 `bookSubjects(args)`（`book-ref.ts`），写了 `project` 时交出 `[{kind: "project", value: <模型写的原字符串>}]`，没写交 `[]`。四个工具与六个方法的实现都加 `subjects: bookSubjects`（`agent-tools.ts` 各工具实现、`agent-object.ts` 的 `method()`，一处加）；读工具也加，这样用户的 `subject` 规则对读也生效。t48 的新方法同样用它。

说清它解决什么、解决不了什么（从代码推断，没跑审批模型）：
- 解决：审批模型的输入里多了一个标明“项目”的对象，用户的 `subject` 规则能按书匹配；不写 `project` 的调用没有这个对象，行为与现在一样。
- 解决不了：`subjects` 的值是模型写的短名，而审批模型输入的 `project` 字段是主项目的全局地址（带 id），两者写法不同。写了本书自己的短名时审批模型认不出是同一本，偏向转人工（审批提示词写明“拿不准就转人工，代价小”）；两种写法对不上是偏紧的方向，不会因此放过。要让它们对得上得改 `modelReviewer` 的 `projectOf`（给短名；套件是应用无关的，见 `app-neutral` 测试）或等 t33 合入后的短名展开，不在 t34 做。
- 用例里不跑审批模型：审批端点脚本化（`agent/testing/endpoint.ts` 的 `fakeEndpoint`），断言发给它的请求体（`auto-review.test.ts:87` 的 `reviewPrompts()` 写法）里 `pending_action.subjects`；用户规则的用例直接看 `rule-denied`。

### canon/shared/agent-object-docs.ts 与 agent/docs/addresses.md（模型按需读的材料）

- `docs://eval/canon.md`（`CANON_OBJECT_DOCS`）加一条：“哪本书：每个方法都可以写 `project`（短名）；不写是会话所属的书，会话没有所属的书时必须写。读写别的书时每次都写。”
- `agent/docs/addresses.md`“目录”一节的 `projects://` 一行之后加一小节“指明一本书”：文件类工具用地址（`projects://<短名>/…`），设定等作品工具用参数 `project`（同一个短名）；没有所属的书的会话（bot 主对话）都要写。

### 两类 Agent 的提示词

- **写作助手（绑作品）：不动、不升 `version`**。它在书里默认就是本书；要读别的书的设定时，参数描述与 `addresses.md` 够用。
- **常驻助手（跨作品，bot 主对话，t31 的星璃）：不加句子，不改 t31**。参数一句话在工具声明里，`addresses.md` 一小节讲两种写法，岗位提示词里的“按 projects://<短名>/… 去读写那本书”（`profile.ts:26`）对设定工具也能连起来；`prompts.md` 的规矩是不重复工具说明、伴生型角色不写“当 X 时 → 做 Y”（`docs/standards/prompts.md:22`、`:32`），所以“先看那本书的 AGENTS.md”这类条件流程也不写（跨书不读它是已知缺口，见“不做与风险”）。手测里模型不会用时，再在 t31 的 `role` 里把“读写那本书”改成包含设定的更宽说法（一处改词，不加句）。
- **临时帮手（bot 派的子会话）：改 `WORK` 里书的那句，升 `version` 3→4**。`builtin/profiles/adhoc.ts:30` 现在是“书的文件在 project:// 下，中间产物放 session://”，对没有作品的子会话恒为 `no-project`。改成：“书的文件在 project:// 下；会话没有书时，派你的 Agent 会给出 `projects://<短名>/…` 的地址，用它。中间产物放 session://。”（措辞实施时按 `prompts.md` 再磨，保留两个要点：有书是 `project://`，没有书用 `projects://<短名>/…`。）它仍不加设定工具（不扩范围）：bot 要子代理动设定时把任务拆成文件读写，设定读写由 bot 自己做。同时给 `builtin-profiles.md` 输出 14 补一句（planned）：临时帮手提示词里书的路径对没有作品的子会话也成立；`builtin-profiles.test.ts` 的“临时帮手”组（`:226` 起，已有读 `request.system` 的写法，`:244`）加一例：没有作品的会话派出的子会话，系统提示词含 `projects://<短名>`。
- **工具描述**里不另写“怎样指明一本书”的段落，只有参数的一句话（`BOOK_PARAMETER`）。
- 提示词文字都是“第一轮”，按提示词规范，行为变化的评测在评测建起来之前不做；手测清单见“验证”。

### 要改的现有测试

`canon/agent-tools.test.ts` 里依赖旧文字的断言：“看树、还原；会话不属于作品时回一句话”用例（`:522` 起，只断言码，文字不变也过）；“声明：四个工具都给所有会话…”用例（`:66`，只比 id、名字、等级，不受 `version` 影响）。读取结果在没写 `project` 时第一行与现在一致，现有读取结果的断言不动（改完跑一遍确认）；写入回话与还原回话现在总带行首“作品：…”，断言整句相等的要改（切片 4 里 grep `已写入：`、`已还原：` 逐处迁移）。

## Spec 与文档改动

planned Spec 先写，晋升等实现与测试齐了按 Spec README 的流程做。**条目编号：写 Spec 时先看 `docs/specs/canon/agent-tools.md` 当时（含 t48 已提交的）最大号再接着编，不预占。** 主工作区里该文件现有别人未提交的改动（t48 的输出 15、23a 至 23f、验收 6；本计划写成时已提交的最大输出号是 26），要等那份改动提交，或与它合并后再写，不在它旁边另改同一文件。下文用名字称新条目（“`project` 参数条”“作品标注条”），写 Spec 时才有号。

| 文件 | 改什么 |
|---|---|
| `docs/specs/canon/agent-tools.md` | 输入与前置条件“会话属于一部作品”（现 `:70`）改成“会话属于一部作品，或调用写了 `project`”。已有条文同步：输出 1“找世界”改写（按 `project` 或会话的作品取租约，两者都没有回 `no-project`，引用对不上回 `unknown-project`，文字不露项目 id）；**输出 2**“读取结果的第一行”、**输出 16**“找世界与位置，同输出 1”、**输出 26**“结果文字（`query`、`get` 写位置与版本）”与术语“版本串”（现 `:41` 写“读取结果第一行的‘版本 12·…’”）加作品标注：写了 `project` 的调用第一行行首标“作品：<短名>”，写入与还原回话总标。新增：`project` 参数条（形状是短名、解析规则链接 `runtime.projects` 的“项目引用”、四个工具与六个方法都有、不写的缺省、会话没有作品时必须写、空串与非字符串被内核按参数声明拒收）、作品标注条、审批对象条（工具声明 `subjects`，见上）。失败表：`no-project` 的“调用方怎么办”改为“写 `project`”，新增 `unknown-project`（两种来源的处理），`project-unavailable` 不含它。已知限制：跨作品写的审批与本书一样（`auto` 下问审批模型、“本会话都批准”记整个工具）；版本串不绑作品；作品层规则文件只读会话那本，见下一行。验收加：跨作品会话、绑作品会话指别的书与不存在的书、漏写 `project` 回落本书、eval 的 `canon` 对象带 `project`。均标“（planned）” |
| `docs/specs/agent/permissions.md` | 输出 8 的已知限制补一句：canon 工具与 `canon` 对象的 `project` 参数是字面字符串，`arg` 规则与 `subject` 规则按字面比，短名与 id 写法不等价。**另补一句如实说明作品层规则文件的缺口**：`permissions/project-rules.ts:16-18` 只读会话头那本书的 `.nbook/permissions.json`，带 `project` 写别的书时目标书里按工具名写的拒绝或询问规则不生效。这对设定写入是**新的路径**（以前写某本书的设定只能经绑这本书的会话，那本书的按工具名的规则整个有效）；它与文件类工具经 `projects://` 写别的书的现有限制同类（输出 8 已记），按开发者 2026-12-02 的“审批规则保持最低限度、边角记已知限制”不加读目标书规则文件的机制。汇报里让开发者知道 |
| `docs/specs/bots/main-conversation.md` | “不承诺”的“主对话不绑作品，`project://` 不可用”后加一句：设定等作品工具用 `project` 参数指明书（链接 `canon.agent-tools` 的 `project` 参数条） |
| `docs/specs/agent/builtin-profiles.md` | 输出 14（临时帮手）补一句（planned）：提示词里书的路径对没有作品的子会话也成立（改 `WORK`、升 `version`）。主创与星璃岗位不改（星璃由 t31 的 Spec 管，t34 不另改） |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：设定工具多了可选的 `project` 参数，没有所属作品的对话（如 bot）能指定一本书读写设定；绑作品的会话不写则照旧；写入回话行首多一句作品名 |
| 不改 | `docs/specs/agent/builtin-tools.md`、`workspace/resources.md`（文件类工具不变）；`runtime/projects.md`（引用规则不变） |

## 切片

每片一个提交，每片先写这片条目的测试、看它失败再实现（`docs/specs/README.md` 的验收先行）。

1. **核对：没有作品的会话经 `projects://<短名>/…` 用文件类工具**（未验证项）。在 `agent/builtin-tools-project.test.ts` 的场景里（已有 `loose`：无主项目的资源视图，`:101`；`other` 是第二部作品，`:61-101`）补一组：无主项目的会话对另一部作品的短名与 id 写法各做 `read`、`glob`、`grep`、`edit`、`write`，`shell` 里 `cat projects://<短名>/a.md`，看结果与失败文字；读 `projects://` 根已有（`:257-266`）。目的：确认“跨作品 Agent 已经能用 `projects://`”是真的；有不通的地方在这片报告，是否在 t34 修看结果。**只读式探针先行，不动产品代码。**
2. **planned Spec**：上节各文件（等 `canon/agent-tools.md` 的未提交改动落定）。
3. **取书函数与失败码**：`src/shared/book-ref.ts`（`BookRef`、`BOOK_PARAMETER`、`BookParameter`、`withBook`、`bookSubjects`、已登记清单与失败文字）加它自己的单测（`src/shared/book-ref.test.ts`，用假的 `ProjectsService`：写与不写、空串与非字符串、两种来源的 `unknown-project`、`project://` 提示、清单带书名与 20 本上限、没有项目登记、租约释放与取消）；架构测试加“取书只经 `book-ref`”那条；此片 canon 还没接。自跑：`bun test packages/neuro-book/src/shared/book-ref.test.ts packages/neuro-book/src/architecture.test.ts`。
4. **canon 接入**：`agent-core.ts` 的 `withWorld`（新签名、标注）、`agent-tools.ts` 四个工具、`agent-object.ts` 六个方法（参数、`subjects`、码表 `unknown-project`、`version` 升级）、`agent-object-docs.ts`；场地加第二部作品（见“测试”）；工具层与 eval 层用例；现有测试迁移。自跑：`canon/agent-tools.test.ts`、`canon/agent-object.test.ts`、`canon/agent-books.test.ts`（先建）。
5. **真实 nbook.agent 的两类会话各一例**：新文件 `canon/agent-books-session.test.ts`（见“测试”）：先做一个“能起来”的最小空壳（装好、建出两类会话、不调工具）提交到本地，再往里加用例；含 `ask` 模式下审批请求带着 `project`、`auto` 下审批请求体里的 `subjects`、用户 `subject` 规则拒绝、子会话继承、作品层规则文件缺口的说明用例。
6. **文档与提示词**：`addresses.md` 一小节、`agent-object-docs.ts` 里已在切片 4 做的不重复；临时帮手 `WORK` 与 `version`、`builtin-profiles.test.ts` 加例、CHANGELOG；Spec 逐句核对后去标记（晋升）。

## 验收映射

只写名字；Spec 条目的号在切片 2 写好后以实际编号为准。

| Spec 条目 | 覆盖 |
|---|---|
| `canon.agent-tools` 输出 1（找世界）、输出 2、16、26（第一行与结果文字）、`project` 参数条、作品标注条 | `src/shared/book-ref.test.ts`；`canon/agent-books.test.ts`；`canon/agent-object.test.ts` |
| 失败表 `no-project`、`unknown-project`、`project-unavailable` | 同上：无作品且没写 `project`；写了没登记的名字；写了 `project://`；会话头作品已不在书架；没有项目登记的场地 |
| 审批对象条（`subjects`） | `canon/agent-books.test.ts`（声明）；`canon/agent-books-session.test.ts`（审批请求体、用户 `subject` 规则） |
| 验收：跨作品会话、绑作品会话指别的书与不存在的书、漏写 `project` 回落本书 | `canon/agent-books.test.ts`；`canon/agent-books-session.test.ts` |
| 验收：eval 的 `canon` 对象带 `project` | `canon/agent-object.test.ts` |
| `agent.permissions` 输出 8 的补句（`arg`、`subject` 字面比、作品层规则文件只读会话那本） | `canon/agent-books-session.test.ts` 里“已知限制”的一例（写成可执行的说明：绑 A 的会话带 `project` 写 B，B 的 `.nbook/permissions.json` 里按工具名的拒绝规则不生效；以后补上读目标书规则时这例要连同 Spec 一起改） |
| `agent.builtin-profiles` 输出 14 的补句 | `agent/builtin-profiles.test.ts` 加的一例 |
| 文件类工具“没有作品的会话经 `projects://<短名>/…`” | 切片 1 的补充用例 |

## 测试

- **取书函数单测**：`src/shared/book-ref.test.ts`，见切片 3。
- **工具层（真实项目子进程与世界服务）**：沿用 `canon/testing/agent-scene.ts`（`agentScene(tmp, harnesses, project)` 已支持 `project: null`）。要加：① 第二部作品：`projectHarness` 的 `prepare` 在启动前给状态根登记另一个项目目录（写法同 `builtin-tools-project.test.ts:61-101` 的 `other`），`agentScene` 把 `other` 的 id 与短名交出，书名各给一个不同的（`readMetadata` 取的）；② 会话头的作品用 id：产品里会话头是 id，场地现在传短名 `"book"`（`agent-scene.ts` 的 `project` 缺省），新用例传 `h.project.id`；③ `windowOf` 只绑 `book`（`canon/testing/harness.ts:42`），第二部作品的读写结果经工具自己的 `canon_read`、`history` 看，不另绑窗口。用例：
  1. 跨作品会话（`scene(null)`）：不写 `project` 得 `no-project`，文字写出已登记的短名与书名、不含任何 id；写短名建条目，再用 id 写法读到同一个条目；读取第一行以 `作品：<短名>｜位置：` 开头；
  2. 绑作品会话：不写 `project` 读写本书且读取第一行不带“作品：”；写 `project` 为别的书的短名，改动落在那本书、本书的改动记录里没有；写本书自己的短名行为同不写，读取第一行多一段标注；
  3. **漏写 `project` 回落本书**：绑 A 的会话读 B（写 `project`），再带着读到的版本串写、不写 `project`，改动落在 A；写入回话行首是“作品：<A 的短名>”（无论写没写都标）；
  4. `unknown-project` 三种：写没登记的名字（清单带书名、不含 id、不含模型之外的 id）；写 `project://` 与 `projects://x`（专门提示）；会话头的作品是登记表里没有的 id（模拟被移出书架，同一条 `acquire` 路径，推断；真移出要等项目停止，场地里不好做）：文字是“所属的作品已经不在书架上”，不叫模型改 `project`，不含那个 id；
  5. 空串与非字符串：经内核按参数声明拒收（`invalid-arguments`），不回落本书（工具层用例走 `tools[tool].create(...)` 直接 `execute` 时不过内核，所以空串的用例放切片 5 的真实会话里；这里只测 `withBook` 的兜底）；
  6. `canon_tree`、`canon_lookup` 带 `project` 读别的书；
  7. 版本串（已知限制）：两本书构造成相同世界版本号与相同读取输入摘要（同样的建库步骤），**先断言两个版本串相等**（前提不成立时用例直接红，不会空过），再断言拿 A 的版本串写 B 通过；并写在测试名里“已知限制”；
  8. `subjects`：十个工具与方法的声明上，`subjects({project: "x"})` 得 `[{kind: "project", value: "x"}]`，不写得 `[]`；
  9. eval 对象：`canon.query`、`canon.edit` 带 `project`，失败抛的 `error.code` 是 `unknown-project` 且 `details` 交得到。
- **真实 nbook.agent（两类会话各一例，另加审批与子会话）**：新文件 `canon/agent-books-session.test.ts`。**搭法**：照 `agent/permissions.test.ts:558` 的 `projectWorld`（真实项目子进程加真实 `nbook.agent`，脚本化模型端点 `fakeEndpoint`，`agentWorld` 没有项目支持）与 `canon/canon-object.llm.test.ts:55-100`（同一份装配里再装 `definitionAt("server", canonDescriptor, canonServerPlugin)`，装配写在测试文件里：`testing/` 的非测试文件不能跨插件引 agent，`.test.ts` 不在架构扫描内，有 `canon-object.llm.test.ts` 的先例），加第二部作品的 `prepare` 登记。`auto-review.test.ts:205-225` 那组是手工拼插件，不照它搭。用例：
  1. 跨作品会话（`create({profile, project 缺省})`）：模型脚本调 `canon_write` 带 `project` 写 B 书；看工具结果、`toolStarted` 里的审批、修订落在 B、写入者是这个会话的 Agent；
  2. 绑作品会话（`project: A 的 id`）：不带 `project` 写本书，落在 A；带 `project` 写 B，落在 B；漏写的回落见工具层用例 3；
  3. `ask` 模式：审批请求的参数里有 `project`；
  4. `auto` 模式：审批端点脚本化放行，断言发给它的请求体里 `pending_action.subjects` 是 `[{kind: "project", value: <B 的短名>}]`，不带 `project` 的调用没有 `subjects`；
  5. 用户层规则：`{tool: "nbook.canon.write", when: {type: "subject", kind: "project", glob: <B 的短名>}, action: "deny"}`（工具名按 permissions.md 输入一节的写法）：写 B 得 `rule-denied`，写 A 不受影响；
  6. 子会话继承：测试 Profile 的 `agents.allowed` 含自己，绑 A 的会话派出的子会话不写 `project` 读到 A；不绑作品的会话派出的子会话得 `no-project`（`subagents/tools.ts:354` 的两个分支）；
  7. 空串 `project: ""` 与 `project: 3`：内核回 `invalid-arguments`，没有写入；
  8. 已知限制：B 书的 `.nbook/permissions.json` 写 `{tool: "nbook.canon.write", action: "deny"}`，绑 A 的会话带 `project` 写 B 成功（对设定写入是新路径，写成可执行的说明）。
  **测的是真实的工具、审批与会话，不是替身。**
- **变异检查**：改回提交前先提交（`git show HEAD:<文件> > <文件>` 恢复；变异与提交分开发，先看 `git log` 确认提交落了）。变异点：① `withBook` 里忽略 `given`（工具层用例 1、2 与单测失败）；② 去掉行首读取标注（用例 1、2 的第一行断言）；③ 写入回话改成只在 `explicit` 时标（工具层用例 3 失败）；④ `unknown-project` 并回 `project-unavailable`（用例 4、9）；⑤ `READ_CODES` 去掉 `unknown-project`（用例 9）；⑥ `bookSubjects` 返回 `[]`（真实会话用例 4、5 与工具层用例 8）；⑦ 在 `agent-tools.ts` 里直接读一次 `session.project`（架构检查失败）；⑧ 空串回落本书（单测、用例 7）。
- 不新增 Chrome e2e：本书路径不变，`canon-write.e2e.ts` 合入前照跑一次。

## 验证

- 实施中：改动后只跑覆盖改动的文件：`src/shared/book-ref.test.ts`、`canon/agent-tools.test.ts`、`canon/agent-object.test.ts`、`canon/agent-books.test.ts`、`canon/agent-books-session.test.ts`、`agent/builtin-tools-project.test.ts`、`agent/builtin-profiles.test.ts`、`src/architecture.test.ts`。
- 合入前跑一次：`bun run test:affected --since master`（切片提交后缺省只看未提交，必须带 `--since`，见验证门禁）；`governance:check`（Spec 引用与符号）；后端类型检查（含 `src/shared` 与测试）；`e2e/canon-write.e2e.ts` 一份（先看负载，`cat /proc/loadavg`）。基线：开工前先在起点上把这些文件跑一遍。
- 审查：按“高风险后端”走快速审查（Opus 先审并处理完就开工，同时开 omp `@review` 后台审，回来再处理，修正单独提交）：理由是碰安全边界（跨书写的审批语义）与规则怎样绕过。提示词与文档部分不单独审。
- 手测（开发者，提示词效果不建评测）：在开发服务上与 bot 主对话说“把某本书里某人物的性格改成沉默”，看它先读 `projects://` 列表、再用 `project` 调 `canon_write`，作者页上那本书出现 Agent 的修订；在某本书的普通会话里读另一本书的设定；让 bot 派临时帮手去某本书里读一个文件，看它用不用 `projects://<短名>/…`。
- **未验证边界**：打开一部没在运行的书要等项目子进程启动（`NBOOK_PROJECT_START_MS` 缺省 30 秒），一次工具调用的耗时与工具的超时没有核对；书架窗口里新建的会话（第二类里的一种）没有单独测，推断与 bot 主对话同一条路径；`canon_write` 写入后别的书的窗口里提示“Agent 改了设定”（`canon/web/plugin.ts:274`）只从代码推断；审批模型看到 `subjects` 后怎么判断没有跑（脚本化端点）；嵌套的 eval 调用经同一个参数校验（`tools.ts:427`）是推断，用例核对；审批卡片对设定工具的参数与 `subjects` 怎么显示没有核对（`agent/web` 里没搜到 `subjects`，这是对用户那边的界面，不是对审批模型）。

## 不做与风险

**不做**：改会话头或让主对话绑作品；给 page-agent、plot（现有没有）、tasks 加参数；给 `spawn` 加书参数；给临时帮手加设定工具；让规则扩展按调用过的书注入 `AGENTS.md`（跨书写设定时那本书的规矩不进开场，已知缺口，后续另记）；让审批对跨书写更严或读目标书的规则文件；改版本串格式；认书名或地址写法；改 `modelReviewer` 的 `projectOf` 让审批模型对上短名与 id；在业务代码里写迁移（`project` 是新增的可选参数，旧调用不受影响）。

**风险**：

1. **作品层规则对设定写入的缺口是新增的、如实写进已知限制**：今天写某本书的设定只能经绑这本书的会话，那本书 `.nbook/permissions.json` 里按工具名的拒绝与询问规则对它完整有效；加 `project` 后 bot、绑别的书的会话与子会话都能写它，读不到那本书的这类规则（`permissions/project-rules.ts:16-18` 只读会话头那本）。这与文件类工具经 `projects://` 写别的书的现有限制同类（permissions.md 输出 8），按“审批规则保持最低限度”不加机制。受影响的是在自己书里设了“禁止 Agent 写设定”规则的作者；他们的规则在别的书的会话里管不到这本书的设定。**交开发者知道。** 同一会话里“本会话都批准”记整个工具（permissions.md 输出 18），在 A 书批准过一次后写 B 书不再问，与文件 `write` 同类。
2. **版本串不绑作品**：两本书状态相同时，用 A 书的版本串写 B 书会通过检查。窄场景，首行与回话的作品名缓解；用例 7 把它写成已知限制。
3. **与 t48 抢同一批文件**：`agent-object.ts`、`agent-core.ts`、`canon/agent-tools.md` 两边都要改；t34 先合入，t48 的新方法用 `book-ref`；若 t48 先实施，它的新方法必须改用它。
4. **t31 的星璃 `role` 不改**，没有并行改同一处的风险；若手测里模型不会用 `project` 参数，再改 t31 的 `role` 一处措辞。
5. **没有作品的会话里“`projects://` 能用”只有根列表与审批的测试**：切片 1 补；若发现某个文件工具对 `projects://<短名>/…` 有缺口，那是另一个缺陷，单独记，不借 t34 顺手改。
6. **`unknown-project` 与 `no-project` 的文字列出已登记短名与书名**：只在本机对本用户的 Agent 说出已登记的作品名（`projects://` 根本来就列出），无新增泄露面（推断，未与安全边界逐条对）；文字里不出现项目 id。
7. **版本升级让所有打开着的会话收到“工具已变化”提醒**：机制已有，不是风险，只提示一下。

## 待定问题

详见 `questions.txt`；已按推荐定（待确认默认追认）：

1. 范围：只给 canon 一族加参数，spawn 不加；
2. 参数写法：只认短名与 id（对模型只讲短名）；
3. 审批：不比写本书更严、不读目标书的规则文件，缺口记已知限制（风险 1），设定工具声明 `subjects`；
4. 版本串跨书串用：只标作品名，写入回话总标；
5. 提示词：参数说明进工具声明与 `addresses.md`，星璃不加句，写作助手不动，临时帮手改 `WORK` 里书的那句；
6. 合入顺序：t34 先于 t48 的新方法。

## 设计审查的处理

审查者 Sonnet 九条（重要 6、建议 3），读代码核对后全部成立；处理表见 [`evidences/design-review-disposition.txt`](evidences/design-review-disposition.txt)。第 2 稿落点：

| # | 审查发现 | 处理 | 落在计划哪里 |
|---|---|---|---|
| 1 | 取书函数放错层 | 改 | “关键设计”的 `src/shared/book-ref.ts`（签名、依赖、导入方向、架构检查）；盘点表“排在后面的 canon 同族”行；切片 3；变异 ⑦ |
| 2 | 作品层规则对设定写入的缺口 | 接受取舍，如实说明 | 风险 1；“Spec 与文档改动”里 `permissions.md` 一行；验收映射与真实会话用例 8（“已知限制”）；“不做” |
| 3 | bot 子会话（临时帮手）没有设定工具、提示词写 `project://` | 改 | “两类 Agent”表拆出第三行；盘点表末行；“两类 Agent 的提示词”里临时帮手（`adhoc.ts:30`、`version` 3→4）；`builtin-profiles.md` 输出 14 与测试；切片 6 |
| 4 | 作品标注位置与漏写 `project` | 改 | “`agent-core.ts`：`withWorld` 与标注”（行首、写入回话总标）；工具层用例 3；变异 ②③ |
| 5 | `unknown-project` 来源与文字 | 改 | “取书的失败码与文字”（只讲短名、两种来源、清单带书名、识别 `project://`）；工具层用例 4 |
| 6 | 测试设计 | 改 | “测试”整节重写（版本串用例带前提断言、真实会话搭法、补用例）；切片 3 与 4、5 分开 |
| 7 | 审批对象 `subjects` | 改 | “审批对象：设定工具声明 `subjects`”（读过 hook、judge、审批提示词的路径，说明解决与解决不了的）；验收映射；真实会话用例 4、5 |
| 8 | 星璃那一句 `role` | 不加 | “两类 Agent 的提示词”里常驻助手一条；风险 4 |
| 9 | Spec 改动清单漏条文、编号相撞 | 改 | “Spec 与文档改动”（补输出 2、16、26 与术语“版本串”；新条目写 Spec 时按当时最大号接，不预占） |
