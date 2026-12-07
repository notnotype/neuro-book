# t34 跨作品与绑作品的 Agent 都能用作品相关的工具：实施计划（初稿）

状态：初稿，待开发者答 [待定问题](#待定问题)（问题清单另存 `questions.txt`）；确认前不改产品代码、不提交实现。凡从代码推断、没跑过的，标“推断”或“未验证”。

## Context

**为什么做。** 开发者 2026-12-07：bot 的主对话不绑作品（2026-11-18 提案点过“同意”；会话头里的作品建会话时定下、不可改），所以用不了设定（canon）这类“绑作品”的工具：它们按会话所属的作品找世界，没有作品回 `no-project`。定方向 A：这类工具多一个可选参数“哪本书”（短名或 id），不写就按会话所属的作品；不动会话头，不推翻“主对话不绑作品”。其它绑作品的工具照改；务必让两类 Agent 都能用，两种 Agent 的提示词按需调整。

**两类 Agent。**

| 类 | 谁 | 有 `project://` | 凭据 |
|---|---|---|---|
| 绑作品 | 窗口绑着书时新建的会话（`agent/web/session-host.ts:1281` 把窗口的作品写进会话头）、绑了作品的定时任务（`bots/schedule.md:134`）、它们派出的子会话（`subagents/tools.ts:354` 照抄父会话的 `project`） | 是 | 会话头的 `project`（项目 id） |
| 跨作品 | bot 主对话（`bots/main-conversation.md:20`）与 bot 的子会话、书架窗口（没绑书）里新建的会话、不带 `project` 的 `startTask`（`agent.ts:396`） | 否，`project://` 回 `no-project`（`agent/backend/resources.ts:36`），用 `projects://<短名>/…` | 无 |

**依据。** 项目引用规则（先比 id、再比短名、精确相等）：`docs/specs/runtime/projects.md` 术语“项目引用”，实现 `server/projects/registry.ts:213-217`；canon 工具的合同 `docs/specs/canon/agent-tools.md`；审批 `docs/specs/agent/permissions.md`；提示词规范 `docs/standards/prompts.md`。已确认的决定：开发者 2026-12-07 的方案 A（见上）。相关 Task：t31（星璃岗位，计划第 4 稿已定、未实现）、t32（地址写法，已合入）、t33（本书短名展开，分支 `w00043-t33/short-name-expand` 审查中）、w00039 t48（canon 对象与 plot 的新方法，主工作区未提交计划）。

### 盘点

查法：`grep` 搜 `session.project`、`context.project`、`project://`、`projects://`、`agentTool(`、`subjects`、`foreground`，再逐个读调用点。**事实来自读代码；没有对“没有作品的会话经 `projects://<短名>/…` 用每个文件工具”跑真实探针，这一格标“未验证”，切片 1 补。**

| 对象 | 怎么找作品 | 没有作品时 | 读写 | 审批认什么 | 加“哪本书”参数 |
|---|---|---|---|---|---|
| canon 四个工具（`canon/backend/agent-tools.ts`） | `withWorld(…, session.project, …)`：`:120`、`:153`、`:185`、`:281`；共用核心 `agent-core.ts:42-57`，`projects.acquire(project)` 取租约后经 `{project}` 目标调世界服务 | 码 `no-project`，文字“这个会话不属于任何作品，设定工具用不了。”（`agent-core.ts:43`）；没有项目登记 `project-unavailable`（`:44`）；租约被拒一律并成 `project-unavailable`“作品打不开：<reason>（<detail>）”（`:46`，含 `unknown-project`） | lookup、tree、read 读（`shared`），write 写（`exclusive`，`agent-tools.ts:38-110`） | 认工具名与参数：四个工具都没有 `subjects`（`agent/shared/points.ts:147` 缺省没有），没有路径对象；`auto` 下 `canon_write` 每次交审批模型（Spec 已知限制）；作品规则文件只读会话那本（`permissions/project-rules.ts:16-18`） | 是 |
| eval 的 `canon` 对象六个方法（`canon/backend/agent-object.ts:305` 的 `method()`） | 同上，同一个 `withWorld` | 同上；`READ_CODES` 列的码才把 `details` 交给代码（`agent-object.ts:167`） | query、get、schema、history 读；edit、revert 写 | 同上；嵌套调用各按读或写等级再问（Spec 已知限制） | 是 |
| 排在后面的 canon 同族 | Spec 输出 14 的 `canon_tags`（planned，代码里还没有）；t48 计划的 `canon.chapters`、`changes`、`writeChanges`、`decisions`、`writeDecisions`（`t48 plan.md` 3.3 节）与 plot 追加的六个方法（`plan.md:140`，“沿用 agent-core 的租约获取”） | 同上 | 读与写都有 | 同上 | 是：照同一个取书函数与参数片段，不各写一份 |
| 文件类内置工具 `read`、`write`、`edit`、`grep`、`glob`、`shell`（`nb-harness/src/kit/tools/`） | 只经会话的资源视图改写地址（`resources.ts:30-39`）：`project://` 换成 `projects://<主项目 id>/…`；`projects://<短名或 id>/…` 原样通过，文件服务按“先 id 后短名”解析并每次调用取租约（`files/backend/projects-scheme.ts:70-77`（`locate`）、`:98-110`（`call`，取租约再调用）） | `project://` 回 `no-project`“这个会话不属于任何作品，project:// 不可用”；`projects://<没登记的>` 回 `not-found`“没有登记项目 X”（`projects-scheme.ts:73-75`）；shell 的工作目录是 `session://`、没有 `$NBOOK_PROJECT`（`resources.ts:193-201`） | 都有 | 认路径：判定对象是展开后的全局地址，按字符串前缀比（`nb-harness/src/kit/approval/hook.ts:60`）；没有作品时 `autoWrites` 为空（`resources.ts:199`），`auto` 下写 `projects://…` 问审批模型（`auto-review.test.ts:173` 已有用例，用脚本化审批端点）；作品规则文件只读会话那本（`project-rules.ts:17`，没有作品为 `[]`），permissions.md 输出 8 已把“没有作品的会话经全局地址写作品不受 `project://` 规则约束”记为已知限制 | 不需要：地址本身指明书。“没有作品的会话经 `projects://<短名>/…` 读写、搜索、列出”的真实运行时核对：未验证 |
| `nbook.agent.rules` 规则扩展（`builtin/profiles/rules.ts:15-17`、`:36`） | 开场读 `user://AGENTS.md` 与 `project://AGENTS.md` | `no-project` 时跳过本书规矩，不报错 | 读 | 不适用 | 不适用；但跨书写设定时那本书的 `AGENTS.md` 不进开场，见问题 5 |
| page-agent 的工具与 `ui` 对象（`page-agent/backend/tools.ts:62`、`windows.ts:61-64`） | 按会话的作品选窗口：有作品选打开这部作品的窗口，没有作品选没打开作品的窗口 | `no-window`“没有书架窗口：这个会话不属于任何作品，只能用不打开作品的窗口” | 读（快照、截图）与高亮 | 工具声明里的等级与 `subjects`（`tools.ts:203`） | 不加：`toolBase` 带 `foreground: true`，没人在窗口前的会话（bot 归属与后台会话及其子会话）里去掉这类工具（`agent/backend/tools.ts:145`、`contributions.md` 输出 4）；剩下的是书架窗口里的前台会话，选的就是用户眼前的窗口，不是“哪本书”的问题 |
| plot（`plot/backend/`） | 没有 Agent 工具：`plugin.ts` 是项目实例入口，`server.ts` 只替项目入口调模型；`results.ts` 是远程合同的结果写法（grep `agentTool`、`TOOLS_POINT` 没命中） | 不适用 | 不适用 | 不适用 | 不适用；t48 加方法后走 canon 一族的取书函数 |
| tasks（`tasks/backend/core.ts:105`、`groups.ts`） | 任务面板的行按“作品、会话、应用”分组，不是 Agent 工具 | 不适用 | 不适用 | 不适用 | 不适用 |
| `nbook.agent.spawn`（`subagents/tools.ts:354`） | 子会话照抄父会话头的 `project`（可能没有） | 子会话同样没有作品 | 写会话 | 按 spawn 工具 | 不加参数；子会话要设定工具时自己写 `project`，是否另给 spawn 加书参数见问题 1 |

**没有查到的。** 在 `packages/neuro-book/src` 与 `packages/nb-harness/src` 内没搜到别的工具按 `session.project` 取作品；`agent/backend/builtin/common.ts:6` 的 `workingAddress` 没有调用方（grep 只命中定义）。更广的范围（`neuro-agent-harness` 等冻结包、legacy）没有查。

**现有提示词里与“书”有关的句子。** 写作助手 ROLE“书的文件在 project:// 下。没有打开书时可以讨论，产物放 session://”（`builtin/profiles/main.ts:39`）、SHELL_NOTE（`:64`）；旧常驻助手“不绑定某一本书，没有 project://：用户提到哪本书时，按 projects://<短名>/… 去读写那本书”（`bots/backend/profile.ts:26`，t31 重写）；`docs://agent/addresses.md` 已写“`projects://` 已登记的书，`projects://<短名>/…` 读写别的书”。

## 技术选型

无新依赖。解析引用复用 `ProjectsService.acquire(reference)`（`shared/projects.ts:147`；`server/projects/manager.ts:242-262` 先解析再取租约），不另写按短名找 id 的代码；“列出已登记的短名”用同一个服务的 `list()`。

## 关键设计

### canon/backend/agent-core.ts：取书只在一处

- 新增共用片段 `PROJECT_PARAMETER`（JSON Schema：`{type: "string", minLength: 1, description}`），描述一处写：`哪本书：作品的短名或 id（projects:// 列出的短名）。不写是这个会话所属的书；会话没有所属的书时必须写。`。四个工具的 `parameters` 与六个方法的 TypeBox 参数都引用它。
- `withWorld` 改签名：`withWorld(services, session, args, signal, run)`，`run(call, book)`。`book = {id, name, explicit}`：`explicit` 是调用写了 `project`。取书规则：`args.project` 是非空字符串就用它，否则用 `session.project`；两者都没有回 `no-project`。引用直接交给 `projects.acquire`，租约上的 `lease.id` 是项目 id、`lease.name` 是短名（`shared/projects.ts:116-127`）。
- 失败：
  - `no-project`（码不变，文字改）：“这个会话不属于任何作品。要写 project 参数指明哪本书：作品的短名（已登记：…）。”列出至多 20 个短名，多的写总数，来自 `projects.list()`；
  - `unknown-project`（新码，从 `project-unavailable` 里拆出，`acquired.reason === "unknown-project"`）：“没有登记的作品“X”。project 写短名或 id，不是书名，也不带 projects://。已登记：…”；
  - 其余租约被拒、没有项目登记仍是 `project-unavailable`。
- `Context` 带上 `book`；`head()`（`agent-core.ts:104`）在 `explicit` 时第一行末尾加 `｜作品：<短名>`，没写 `project` 时与现在一致；`canon_write` 的写入回话（`writtenReply`）与还原回话同样加（`explicit` 时）。结果文字里只写短名，不露项目 id（t32、`builtin-tools.md` 输出 1）。eval 对象交回的结构化值不变（调用的代码自己写了 `project`）。
- 版本串不改（待定，见问题 4）。

### canon/backend/agent-tools.ts 与 agent-object.ts

- 四个工具的 `parameters.properties` 加 `project`；六个方法的 `QueryArgs`、`GetArgs`、`SchemaArgs`、`HistoryArgs`、`EditArgs`、`RevertArgs` 加 `project: Type.Optional(...)`（同一段描述的 TypeBox 版）；各个 `execute` 把 `session` 与 `args` 传给新的 `withWorld`。
- 参数加了，工具声明的 `version` 升一位（Spec“边界与兼容”：改参数含义要升）：`canon_lookup` 1→2、`canon_tree` 1→2、`canon_read` 2→3、`canon_write` 3→4；六个方法 1→2。
- eval 的码表：`READ_CODES`（`agent-object.ts:167`）加 `unknown-project`，写入类的 `WRITE_CODES` 跟着（它从 `READ_CODES` 展开）。否则 eval 里拿不到这条失败的 `details`（`eval.md` 输出 8）。
- 不变量：参数解析与租约只在 `withWorld` 一处；工具与方法的 `execute` 不自己读 `session.project`。写入者仍由工具填 `{kind: "agent", session}`，模型改不了；请求 id 仍由会话 id 与 `invocation` 合成（不含作品，世界各有各的结局表，跨书不会撞）。

### canon/shared/agent-object-docs.ts 与 agent/docs/addresses.md（模型按需读的材料）

- `docs://eval/canon.md`（`CANON_OBJECT_DOCS`）加一条：“哪本书：每个方法都可以写 `project`（短名或 id）；不写是会话所属的书，会话没有所属的书时必须写。读写别的书时每次都写。”
- `agent/docs/addresses.md`“目录”一节的 `projects://` 一行之后加一小节“指明一本书”：文件类工具用地址（`projects://<短名>/…`），设定等作品工具用参数 `project`（同一个短名）；没有所属的书的会话（bot 主对话）都要写。

### 两类 Agent 的提示词

- **写作助手（绑作品）：不动、不升 `version`**。它在书里默认就是本书；要读别的书的设定时，参数描述与 `addresses.md` 够用。t31 已定它不动。若有 bot 使用写作助手岗位（t31 保留的第三方预设能力），“没有打开书时可以讨论”这句不会教它用 `project`，靠工具描述与失败文字兜底。
- **星璃（跨作品，t31 的 Profile）：无书时的 `role` 加一句**，大意：“读写设定、剧情这类作品工具时，`project` 写和 `projects://<短名>/…` 里同一个短名；动一本书之前先看它的 `AGENTS.md`（如果有）。”（后半句待定，见问题 5。）措辞照 `docs/standards/prompts.md`：写要达到的结果与什么时候用，不重复参数说明，不点名负面反例；这句属于“会变的内容放槽”之外的静态岗位说明，只在没有主项目时渲染（t31 的 `hasProject` 分支）。这一句落在 t31 的星璃岗位里，由 t31 实施时写，见问题 6。
- **工具描述**里不另写“怎样指明一本书”的段落，只有参数的一句话（共用片段）。
- 三份提示词文字都是“第一轮”，按提示词规范，行为变化的评测在评测建起来之前不做；手测清单见“验证”。

### 要改的现有测试

`canon/agent-tools.test.ts` 里依赖旧文字的断言：“看树、还原；会话不属于作品时回一句话”用例（`:522` 起，只断言码，文字不变也过）；“声明：四个工具都给所有会话…”用例（`:66`，只比 id、名字、等级，不受 `version` 影响）。第一行格式在没写 `project` 时与现在一致，现有读取结果的断言不动（改完跑一遍确认）。

## Spec 与文档改动

planned Spec 先写，晋升等实现与测试齐了按 Spec README 的流程做。主工作区里 `docs/specs/canon/agent-tools.md` 现有别人未提交的改动（t48 的输出 15、23a 至 23f、验收 6）：新条目编号接在它之后（输出 27 起、验收 7 起），**要等那份改动提交，或与它合并后再写**，不在它旁边另改同一文件。

| 文件 | 改什么 |
|---|---|
| `docs/specs/canon/agent-tools.md` | 输入与前置条件第 70 行“会话属于一部作品”改成“会话属于一部作品，或调用写了 `project`”；输出 1“找世界”改写：按 `project`（有）或会话的作品取租约，两者都没有回 `no-project`（文字教怎么办），引用不认识回 `unknown-project`；新增输出 27（`project` 参数：形状是短名或 id、解析规则链接 `runtime.projects` 的“项目引用”、六个方法与新增的作品工具都有、缺省值）与输出 28（写了 `project` 的调用，读取结果第一行与写入回话标明“作品：<短名>”，不露项目 id）；失败表 `no-project` 的“调用方怎么办”改为“写 `project`”，加 `unknown-project`；已知限制加：跨作品写的审批与本书一样（`auto` 下问审批模型、“本会话都批准”记整个工具）、版本串不绑作品；验收加 7（跨作品会话）、8（绑作品会话指别的书与不存在的书）、9（eval 的 `canon` 对象带 `project`）。均标“（planned）” |
| `docs/specs/agent/permissions.md` | 输出 8 的已知限制补一句：canon 工具与 `canon` 对象的 `project` 参数是字面字符串，`arg` 规则按字面比，短名与 id 写法不等价；跨作品写时目标书的 `.nbook/permissions.json` 不生效（同 `projects://` 写文件） |
| `docs/specs/bots/main-conversation.md` | “不承诺”的“主对话不绑作品，`project://` 不可用”后加一句：设定等作品工具用 `project` 参数指明书（链接 `canon.agent-tools` 输出 27） |
| `docs/specs/agent/builtin-profiles.md`、`docs/specs/bots/bots.md` 的星璃岗位 `role` | 由 t31 的 planned Spec 写，t34 不另改；需要的话把上面那句补进 t31 的计划与 Spec（问题 6） |
| `packages/neuro-book/CHANGELOG.md` | Unreleased：设定工具多了可选的 `project` 参数，没有所属作品的对话（如 bot）能指定一本书读写设定；绑作品的会话不写则照旧 |
| 不改 | `docs/specs/agent/builtin-tools.md`、`workspace/resources.md`（文件类工具不变）；`runtime/projects.md`（引用规则不变） |

## 切片

每片一个提交，每片先写这片条目的测试、看它失败再实现（`docs/specs/README.md` 的验收先行）。

1. **核对：没有作品的会话经 `projects://<短名>/…` 用文件类工具**（未验证项）。在 `agent/builtin-tools-project.test.ts` 的场景里（已有 `loose`：无主项目的资源视图，`:101`；`other` 是第二部作品，`:61-101`）补一组：无主项目的会话对另一部作品的短名与 id 写法各做 `read`、`glob`、`grep`、`edit`、`write`，`shell` 里 `cat projects://<短名>/a.md`，看结果与失败文字；读 `projects://` 根已有（`:257-266`）。目的：确认“跨作品 Agent 已经能用 `projects://`”是真的；有不通的地方在这片报告，是否在 t34 修看结果。**只读式探针先行，不动产品代码。**
2. **planned Spec**：上节各文件（等 `canon/agent-tools.md` 的未提交改动落定）。
3. **canon 工具与对象方法的取书**：`agent-core.ts`、`agent-tools.ts`、`agent-object.ts`、`agent-object-docs.ts`；两本书的场地（见“测试”）；声明 `version` 升级。
4. **真实 nbook.agent 的两类会话各一例**（见“测试”），含 `ask` 模式下审批请求里带着 `project` 参数。
5. **文档与提示词**：`addresses.md` 一小节、CHANGELOG；星璃那一句并入 t31（或在 t31 合入后补）；Spec 逐句核对后去标记（晋升）。

## 验收映射

只写编号；Spec 条目在切片 2 写好后以实际编号为准。

| Spec 条目 | 覆盖 |
|---|---|
| `canon.agent-tools` 输出 1（找世界）、输出 27（`project` 参数）、输出 28（标明作品） | `canon/agent-tools.test.ts` 新增两本书的用例；`canon/agent-object.test.ts` 同样 |
| 失败表 `no-project`、`unknown-project`、`project-unavailable` | 同上：无作品且没写 `project`；写了没登记的名字；没有项目登记的场地 |
| 验收 7（跨作品会话）、8（绑作品会话指别的书）、9（eval 的 `canon` 对象） | 新文件 `canon/agent-books.test.ts`（真实 nbook.agent，见下）与上两个测试文件 |
| `agent.permissions` 输出 8 的已知限制 | 测试里断言：`arg` 规则写短名时 `project` 写 id 不命中（把限制写成可执行的说明）；不在计划里承诺修 |
| 文件类工具“没有作品的会话经 `projects://<短名>/…`” | 切片 1 的补充用例 |

## 测试

- **工具层（真实项目子进程与世界服务）**：沿用 `canon/testing/agent-scene.ts`（`agentScene(tmp, harnesses, project)` 已支持 `project: null`）。场地要第二部作品：`projectHarness` 的 `prepare` 在启动前给状态根登记另一个项目目录（写法同 `builtin-tools-project.test.ts:61-101` 的 `other`）；`windowOf` 只绑 `book`（`canon/testing/harness.ts`），第二部作品的读写结果经工具自己的 `canon_read`、`history` 看，不另绑窗口。用例：
  1. 跨作品会话（`scene(null)`）：不写 `project` 回 `no-project`、文字写出已登记的短名；写短名建条目、再用 id 写法读到同一个条目；第一行带“作品：…”；
  2. 绑作品会话（`scene("book")`）：不写 `project` 读写本书且第一行不带“作品：”；写 `project` 为别的书的短名，改动落在那本书、本书的改动记录里没有；写本书自己的短名行为同不写，只多一行标注；
  3. 写没登记的名字：`unknown-project`，文字列出已登记的短名；
  4. 版本串：把 A 书读到的版本串带去写 B 书，被拒（`stale-read`，现有行为，写成测试把它记下来），不承诺回话措辞；
  5. eval 对象：`canon.query`、`canon.edit` 带 `project`，失败抛的 `error.code` 是 `unknown-project` 且 `details` 交得到。
- **真实 nbook.agent（两类会话各一例）**：新文件 `canon/agent-books.test.ts`，写法同 `agent/auto-review.test.ts`（`agentWorld` 加 `projectHarness` 加 `fakeEndpoint`，脚本化模型），装上 canon 的服务端入口；建两个会话：一个不带 `project`（等同 bot 主对话的作品情形）、一个带 `project`；模型脚本各调一次 `canon_write`（跨作品那个带 `project`），看工具结果、`toolStarted.approval`、`ask` 模式下审批请求的参数里有 `project`、修订落在对的那本书。**测的是真实的工具、审批与会话，不是替身。**
- **变异检查**：改回提交前先提交（`git show HEAD:<文件> > <文件>` 恢复）。变异点：① `withWorld` 里忽略 `args.project`（应让用例 1、2 失败）；② 去掉 `explicit` 标注（用例 1、2 的第一行断言）；③ `unknown-project` 并回 `project-unavailable`（用例 3、5）；④ `READ_CODES` 去掉 `unknown-project`（用例 5）。
- 不新增 Chrome e2e：本书路径不变，`canon-write.e2e.ts` 合入前照跑一次。

## 验证

- 实施中：改动后只跑覆盖改动的文件：`canon/agent-tools.test.ts`、`canon/agent-object.test.ts`、`canon/agent-books.test.ts`、`agent/builtin-tools-project.test.ts`。
- 合入前跑一次：`bun run test:affected --since master`（切片提交后缺省只看未提交，必须带 `--since`，见验证门禁）；`governance:check`（Spec 引用与符号）；后端类型检查（含 `src/shared` 与测试）；`e2e/canon-write.e2e.ts` 一份（先看负载，`cat /proc/loadavg`）。基线：开工前先在起点上把这些文件跑一遍。
- 审查：按“高风险后端”走快速审查（Opus 先审并处理完就开工，同时开 omp `@review` 后台审，回来再处理，修正单独提交）：理由是碰安全边界（跨书写的审批语义）与规则怎样绕过。提示词与文档部分不单独审。
- 手测（开发者，提示词效果不建评测）：在开发服务上与 bot 主对话说“把某本书里某人物的性格改成沉默”，看它先读 `projects://` 列表、再用 `project` 调 `canon_write`，作者页上那本书出现 Agent 的修订；在某本书的普通会话里读另一本书的设定。
- **未验证边界**：打开一部没在运行的书要等项目子进程启动（`NBOOK_PROJECT_START_MS` 缺省 30 秒），一次工具调用的耗时与工具的超时没有核对；书架窗口里新建的会话（第二类里的一种）没有单独测，推断与 bot 主对话同一条路径；`canon_write` 写入后别的书的窗口里提示“Agent 改了设定”（`canon/web/plugin.ts:274`）只从代码推断。

## 不做与风险

**不做**：改会话头或让主对话绑作品；给 page-agent、plot、tasks 加参数；给 `spawn` 加书参数（问题 1）；让规则扩展按调用过的书注入 `AGENTS.md`（问题 5）；让审批对跨书写更严或读目标书的规则文件（问题 3）；改版本串格式（问题 4）；认书名或地址写法（问题 2）；在业务代码里写迁移（`project` 是新增的可选参数，旧调用不受影响）。

**风险**：

1. **跨书的审批比本书松的地方是已知限制，不是新增口子**：文件类工具经 `projects://<别的书>/…` 写别的书本来就不受目标书规则约束；`canon_write` 的“本会话都批准”记整个工具，用户在写 A 书时点了它，同一会话写 B 书不再问（`permissions.md` 输出 18）。写进 Spec 的已知限制，交问题 3。
2. **版本串不绑作品**：两本书状态相同时，用 A 书的版本串写 B 书会通过检查。窄场景，首行标作品名缓解，交问题 4。
3. **与 t48 抢同一批文件**：`agent-object.ts`、`agent-core.ts`、`canon/agent-tools.md` 两边都要改；先后见问题 6。若 t48 先实施，它的新方法必须改用共用的取书函数。
4. **t31 的星璃 `role` 要改同一处**：写星璃那一句在 t31 里，别在 t34 分支上并行改 `bots/backend/profile.ts`。
5. **没有作品的会话里“`projects://` 能用”只有根列表与审批的测试**：切片 1 补；若发现某个文件工具对 `projects://<短名>/…` 有缺口，那是另一个缺陷，单独记，不借 t34 顺手改。
6. **`unknown-project` 的失败文字列出已登记短名**：只在本机对本用户的 Agent 说出已登记的作品名（`projects://` 根本来就列出），无新增泄露面（推断，未与安全边界逐条对）。

## 待定问题

详见 `questions.txt`：

1. 范围：哪些工具加参数，spawn 要不要能指定书（推荐只 canon 一族）；
2. 参数写法：只认短名与 id，还是也认地址与书名（推荐只认短名与 id）；
3. 审批：跨书写是否更严、目标书规则文件是否生效、绑作品的 Agent 能否指别的书（推荐都不加严，记已知限制，允许）；
4. 版本串跨书串用（推荐只标作品名）；
5. 提示词：谁写、写到哪，动别的书之前要不要先看它的 `AGENTS.md`（推荐参数说明进工具与 `addresses.md`，星璃一句，写作助手不动）；
6. 与 t31、t33、t48 的合入顺序（推荐 t34 先于 t48 的新方法，星璃那句交 t31）。
