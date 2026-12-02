# t53 计划：Agent 用 eval 编辑设定条目

第 3 稿，2026-12-02。第 2 稿记下了开发者定的三项；第 3 稿按设计审查（Sonnet，19 条，[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)）修订，处理记录在本文末尾。

## Context

开发者 2026-12-02：先让 Agent 能编辑设定条目，不碰剧情；编辑方式 CodeAct 为主，虚拟路径暂不做，现有工具兜底（Work README 决定表同日三行）。同日按主会话推荐定：新方法只在 eval 里调（带 `global`，不进工具清单）；交回给代码的值按批、不带声明。

现状：
- eval（[`agent/eval.md`](../../../../../docs/specs/agent/eval.md)，implemented）有常驻 JS 内核、`tool.<名>(…)`、插件经 `agent.evalObjects` 登记全局对象（方法是带 `global` 的工具，声明 `returns` 时交回结构化值）。页面引导插件的 `ui` 是现成的产品用法。
- canon 有四个工具（[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)，planned；`canon/backend/agent-tools.ts` 869 行）：名字解析、`$代号`、13 种改法翻成内核的 `editEntries`、版本串与读取戳、回话。
- 世界服务没有“一次读一批条目”的方法；远程合同一页至多 500 条、约 960 KB（`shared/contracts.ts` 的 `Limit` 与 `CANON_BUDGET_BYTES`，超了 `remote.ts` 的 `paged` 对半重取）。
- 内核 `editEntries` 一次 1 到 50 项（[`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 25），结果里的 `routes[i]` 与第 i 项对应：写回初值是 `{kind: "init"}`，写回某条剧情变更是 `{kind: "patch", change, patch}`。

依据：[`agent/eval.md`](../../../../../docs/specs/agent/eval.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 输出 24、25、[`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 16、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)、[`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md)、[`canon/project.md`](../../../../../docs/specs/canon/project.md)、[`canon/model.md`](../../../../../docs/specs/canon/model.md) 输出 21、[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md) 输出 16、[工具地图](../t20-agent-tools/tool-map.md)。

## 开发者的决定（2026-12-02）

1. **Agent 能给数写初值**：“Agent 能干用户能干的几乎所有活，所以 Agent 应该能给数写初值，不然每一个条目都让用户自己填太麻烦”。
2. **位置与写回同作者**：“canon 不能和用户一样吗？”对象照条目页：缺省在最新一章末尾（model 输出 21），可以给 `at` 换位置；改动是“改设定”，写回这个值最近一次定下的地方（初值或给出它的那一笔，revisions 输出 8），结果逐项写明写回了哪里。“剧情里变了”（`intent: "story"`）这次不做。
3. **主创 Profile 缺省开 eval**。审查查到现状已经如此：eval 在主创的 `optional` 里，`optional` 就是缺省带上、用户可以去掉（contributions 输出 4；`builtin-profiles.test.ts` 的默认主创用例已断言工具里有 eval）。不用改代码；Spec 输出 18 把“可选工具”写明是“缺省带上，可以去掉”。临时帮手 `defaultTools: false`，不带 canon 的方法，照旧。

## 技术选型

无新依赖。eval、全局对象、嵌套调用、审批都用现成的；内核加一个读方法、改两处写入。

## 关键设计

### 全局对象 `canon`

插件描述里 `evalObject("nbook.canon.canon", {name: "canon", summary, docs})`；服务端入口贡献六个带 `global: {object: "canon", method}` 的工具（都进 `canonServerPlugin` 的 `contributions` 与激活事件），各声明 `returns` 与 `errors`，`defaultForAll` 同现有四个。

| 方法 | 等级 | 参数 | 交回 |
|---|---|---|---|
| `query` | read | `{name?, kind?, under?, module?, include?: {fields?: string[] \| true, text?: boolean}, at?, limit?}`；`name` 按名字或别名包含，`under` 是上级（id 或名字，含全部子孙） | `{version, position, items: [{id, name, kind, parent, aliases, deleted, appeared, fields?, text?}], truncated}`；缺省每条只到 `appeared`；`limit` 是总条数上限，缺省 500、至多 2000，对象在里面按页取（见“内核”） |
| `get` | read | `{entry, text?: boolean, at?}`（`entry` 写 id、名字或别名；`text` 缺省 true） | `{version, position, id, name, kind, parent, folder, aliases, summary, deleted, appeared, modules: string[], fields, text?: [{block, text}]}` |
| `schema` | read | `{kind?, module?, tags?: boolean}` | `{kinds: [{id, label, modules}], modules: [{namespace, type, label, ownFields, fields: [声明]}], tags?: [{name, purpose, attributes}]}` |
| `history` | read | `{entry?, limit?}`（缺省 20、至多 100） | `[{revision, version, by, title, time, revertable}]` |
| `edit` | write | `{title, why?, version?, at?, edits, preview?: boolean}`；`edits` 1 到 50 项，改法同 `canon_write` 去掉 `intent`、`add`、`note`；`preview: true` 走 `previewEntries`、不发布 | `{revision?, version, results: [{item, op, entry?, field?, wroteTo?, before?, after?}], ids, impact: {broken, pendingAdded, pendingResolved, laterRecords}, repeated?, notes}` |
| `revert` | write | `{revision, withDependents?}` | 同 `edit`，`results` 是空的 |

约定（写进 Spec 输出）：

- **读到的键能原样写回。** `fields` 的键与 `edit` 的 `field` 是同一种写法：`模块.字段`。模块写显示名，与另一个模块的显示名或命名空间相同时写命名空间；字段写显示名，与同一模块里别的字段的显示名或 id 相同时写 id（名字解析是 id 优先，`agent-names.ts`）。值：数、文字、选项、是否原样；引用是 `{ref: id, name}`，写回时 `name` 被忽略（`resolveValue` 把带 `ref` 的对象规整成只留 `ref`，现在原样放行、内核报 `type-mismatch`）；列表是元素的数组，每个元素带 `id`；未知是 `null`。
- **语义档。** 值交回 `{anchor, events, reduced}`：`anchor` 是起点的文字，`events` 是之后记下的条数。写回改的是起点；有事件时内核拒收（`accumulated-value`）。没有事件时可以直接写文字。
- **主文字给带值写法，同 `canon_read`。** `edit` 的 `replace` 与 `set` 写到 `text[块]` 的规则不变（agent-tools 输出 6）：读到的文字照抄去 `replace` 能找到，两个入口改主文字的行为一样。
- **版本。** `query`、`get`、`edit` 交回的 `version` 是同一种不透明的串（同 `canon_read` 的版本串）。`edit` 交回的那个在内核的写入队列里随发布算出，所以同一段代码里连着几次 `edit`，每次带上一次交回的 `version` 就行；中间别处写过时照旧拒收。`edit` 写成功以后，此前 `query` 或 `get` 拿到的串不能再用。
- **写回了哪里。** `results` 与 `edits` 一一对应（去值后没有变化、不写的项也占位，写 `unchanged`）。`wroteTo` 由 `routes[i]` 算出：`{kind: "init"}`，或 `{kind: "change", change, chapter, text}`（变更的位置与文字再读一次那条变更）。`before`、`after` 取带来的变化里同一地址的那一项，没有就不写。重发同一次调用时内核不给 `routes`：交回 `repeated: true` 与修订号，`results` 只有项号。
- **带来的变化。** `impact` 是计数，同 `canon_write` 回话里的那几样（让后面几条剧情变更套不上、待处理的增减、后面还有几条记录改过同一处）。要先看后写时用 `preview: true`，同作者在条目页先预览再保存。
- **翻页与写入。** `query` 在对象里一页页取；取的中途世界变了，抛 `cursor-stale`，请代码重新 `query`。说明里写“先读完再改”。
- **失败。** 抛 `ToolCallError`，`code` 与 `canon_write` 同一套，另加 `cursor-stale`、`busy`、`world-read-only`、`write-unknown`；`details` 是 `{item?, problems?: [{code, entry?, field?, message}]}`，`problems` 至多 20 条，多的在文字里写“另有 N 条”（`details` 有 8 KB 上限，超了整个不交）。
- **提示文字分两套。** `agent-text.ts` 里“怎么改”的提示按调用者分开：工具一侧照旧（`canon_read`、`intent: "story"`）；对象一侧不提对象没有的东西。对象做不到的情况（`accumulated-value`、`incomplete-field`、`element-from-change`：几笔累出来的数、不完整的值、剧情里加进来的元素）写“这是剧情里的变化，用 `canon_write` 的 `intent: "story"` 记一笔，或告诉作者”。这是四个工具必须留着的原因之一。
- **方法的结果文字。** `query`、`get` 写一行摘要（条数、版本、位置）；`edit`、`revert` 写与 `canon_write` 回话同一段（修订号、带来的变化）。嵌套调用的日志只存结果文字的前 2 KB，排障时看得到修订号。
- **改法清单只有一份。** `edit` 的说明与 `canon_write` 的说明共用同一份改法清单常量（去掉 `add`、`note`），对象文档里另给四段例子（查、批量建、按条件改、改主文字一句），写明“打印要用的那一截，不要打印整个对象”“不要在顶层声明叫 `canon` 的变量”“读后立刻写”“失败（尤其 `write-unknown`）后先 `canon.history` 核对再重做”。

### 共用核心：`canon/backend/`

`agent-tools.ts` 拆成两层：
- `agent-core.ts`：找世界与租约、读取位置、名字解析、改法翻译、版本与读取戳、发布与还原。交回结构化结果与问题列表，不排版。写入的五步先后是核心的一部分，调用方不能重排：先按请求 id 查 `outcome`（发过就照那次回）、再比读取戳、再翻译、全是“没变化”时不发布、内核回话的项号换回原项号。“重发”是结果的一种状态。读取的版本取读取序列里最早的那一次。`inputDigest` 补成正式类型字段。
- `agent-tools.ts`：四个工具，只做参数到核心、核心结果到文字。截断与翻页（3000、6000、4000 字，块 8000 字一页，列表 20 行，树一页 50）只在这一层。
- `agent-object.ts`：六个方法，只做参数到核心、核心结果到 `returns` 的形状。

S1 先补几条刻画现状的用例（写入五步的先后、读取版本取最早一次、重发的回话），再拆，行为不变。

### 内核：一次读一批条目（`nb-canon`）

世界服务加读方法 `entries({filter: {name?, kinds?, under?, types?}, include: {fields?, text?}, position, mode, cursor?, limit})`：
- 按树序交回符合筛选的、没删除的条目，每项带 `appeared`（实施时改成 `findEntries` 的口径，S2 审查第 2 条：已删除的上级不列，子孙的 `parent` 仍是它的 id，代码要看它时 `get`；`under` 可以是已删除的条目）。
- `include.fields` 给值，另交回这一页用到的模块类型的声明与各条目自己的实例声明（产出显示名键要用）。
- `include.text` 给按块的 Agent 渲染。
- 一页：不带文字至多 500 条，带文字至多 100 条；超出消息预算时照远程层现有的做法减半重取（已知限制，S2 审查第 5 条：主文字很长的条目多时，一页要重渲染几次；1000 条各约 4000 字实测约 1 秒）。游标绑读取输入，世界变了得 `cursor-stale`。
- 带视图令牌时一律拒（同 `findEntries`），不开一条绕过防剧透的路。
- 远程合同 `CanonOutputs` 加一项；Spec 写进 [`canon/project.md`](../../../../../docs/specs/canon/project.md) 的世界服务读方法。

`editEntries` 的结果另带发布后的读取戳（在写入队列里算出），供对象交回 `version`。

性能（审查在合成世界上量过：2000 条带字段与 550 字主文字，取值 128 ms、渲染 262 ms、序列化 16 ms）：瓶颈是消息大小，不是耗时。S2 量星瑕全书与 2000 条合成世界带文字全量读的消息字节与页数，写进证据。

### 内核：Agent 的设定修改写进的数，依据记“作者给的”（决定 1）

照内核现有的先例：`editEntries` 记剧情变化时，给它写的每个数自动补依据 `{kind: "author"}`（`entry-edits.ts` 的剧情路径），Agent 写的也一样。设定修改同样处理，校验规则（每个数都要有依据）不动：
- 写入者是 Agent 时，写进初值、这次新写或改了的精确档的数，`editEntries` 补 `initBasis[地址] = {kind: "author"}`（新建、改值、加字段带初值）；作者与任务不补（S2 审查第 6 条）；
- 改设定写回某条剧情变更、换掉那一处的数时（值变了才换，同值写回不动，S2 审查第 1 条），那一处的依据一并换成 `{kind: "author"}`。审查实测：现在只换值、保留原来的原文引用，引文里没有新数就得 `basis-mismatch`，作者自己改也一样被拒。这是原有缺陷，一并修。

`editEntries` 只收作者保存与 Agent 的创作修改两种 `what`，记账不走它，所以记账照旧要原文依据。写入者仍是这个会话的 Agent，改动记录里看得到、能撤销。`agent-text.ts` 对 `number-without-basis` 的说明去掉“初值这一路给不了”，补上 `basis-mismatch`、`quote-not-found` 的说明。

### Spec 与 Profile

- [`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md) 输出 18：写明 eval 在主创里缺省带上、可以去掉。
- eval 的说明里对象的一行摘要：“`canon`：读写这部作品的设定条目（查一批、读一个、看有哪些模块与字段、一次改多处成一条修订、还原）”。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/canon/agent-tools.md` | 目标里加对象 `canon`；输出末尾追加对象的几条（上面的约定）；失败表加四个码；验收追加：代码里批量建、按条件改、连着两次 `edit` |
| `docs/specs/canon/project.md` | 世界服务读方法 `entries`；`editEntries` 结果带读取戳 |
| `docs/specs/canon/revisions.md` | 输出 25：设定修改写进初值的数与改写的补丁的数，依据记作者给的 |
| `docs/specs/agent/builtin-profiles.md` | 输出 18 的措辞 |
| `canon/backend/agent-core.ts` 等模块头 | 分层、写入五步的先后 |

## 切片

| 片 | 内容 | 验证 |
|---|---|---|
| S1 | 补刻画用例，拆出 `agent-core.ts`，行为不变；`resolveValue` 规整 `{ref, name}` | `canon/agent-tools.test.ts`、`agent-entry-text.test.ts`、新刻画用例全过；`typecheck` |
| S2 | 内核：`entries`、`editEntries` 带读取戳、依据补“作者给的”与补丁依据换掉；远程合同 | nb-canon 单测（见验收映射）；性能测量 |
| S3 | 对象 `canon` 与六个方法、文档、提示文字分两套 | 新 `canon/agent-object.test.ts`（见验收映射） |
| S4 | 说明文字与 Spec 措辞；e2e | `canon-write.e2e.ts` 加一条：脚本化的本机模型端点发一段 eval 代码，批量建三个人物（带数值初值），树里出现、改动记录写 Agent、撤销后消失 |
| S5 | 真实模型对照（见“验证”） | 证据 `evidences/agent-eval-comparison.txt` |
| S6 | Spec 晋升前逐句核对、晋升 | Opus 核对报告 |

每片一个提交；S4 后跑一次 e2e。

## 验收映射

agent-tools 新增的输出条目编号在写 Spec 时定，补进本节。

| 条目 | 覆盖 |
|---|---|
| 对象登记、方法不进工具清单、文档签名、方法都在入口里 | `agent-object.test.ts`：经真实 eval 内核（照 SDK 场景 10 的场地）调每个方法 |
| 读到的键原样写回 | `agent-object.test.ts`：`get` 的 `fields` 原样 `set` 回去不报错，含引用、列表元素、显示名撞了的字段；语义档有事件时拒收 |
| 主文字照抄能 `replace` | `agent-object.test.ts` |
| 位置与写回同作者 | `agent-object.test.ts`：缺省读最新一章末尾；被剧情改过的字段（文字一个、带原文依据的数一个）改设定时写回那一笔、`wroteTo` 写出章与文字；`at: "initial"` 改的是初值 |
| 版本 | 同一单元连着两次 `edit` 都成功；两次之间作者改了，第二次抛 `stale-read` |
| 翻页与写入 | 翻页中途写入得 `cursor-stale`；2000 条合成世界带文字 `query` 拆页后条数对 |
| 失败与提示 | 50 项都出错时 `details` 仍交得回；对象的失败文字里不出现 `canon_read` 与 `intent`；`busy` |
| 重发 | 同一 invocation 重发得 `repeated` 与修订号 |
| `ask` 审批 | `edit` 要审批，拒绝后代码 `catch` 得到码 |
| project `entries` | nb-canon `tests/`：筛选、包含、分页与字节封顶、`deleted` 与 `appeared` 口径同 `tree`、带视图令牌拒、游标失效 |
| 依据补“作者给的” | nb-canon `tests/revisions.test.ts`：Agent 经 `editEntries` 写初值的数通过且依据是作者给的；改写带原文依据的补丁的数通过、依据换成作者给的；Agent 经 `publish` 写没有依据的补丁仍拒 |
| 应用里走通 | `canon-write.e2e.ts` 新用例 |

## 验证

- 合入前 e2e：`canon-write.e2e.ts`（1 个文件）。
- 真实模型对照（S5）：
  - 要回答的：加了 `canon` 对象，同样的事要的轮数、token、成功率有没有变好；两条路并存时说明会不会打架。四个工具留不留不靠它定：对象不做剧情里的变化，几笔累出来的数、不完整的值、剧情里加的元素只能用 `canon_write` 记，所以四个工具留着（审查第 13 条）。
  - 走产品的会话与 Profile（eval 要真实内核），审批模式 `yolo`，不让“审批有没有点掉”混进成功率。
  - 两组：甲，四个工具、去掉 eval；乙，主创缺省（eval 加 `canon` 加四个工具），乙组分开数两条路各自的调用。
  - 题（星瑕样本的副本，缺省位置；用样本里真有的字段，开工前逐题核对）：列出所有人物与各自的一个数值字段；改一个人物的一个精确档的数（来源是带原文依据的那一笔）；新建 5 个人物（带数值初值、所属组织，互相两条关系）；给某组织下所有人物加一个别名；在一个人物主文字末尾加一句；改一个引用字段；把一个几笔累出来的数在第 3 章末尾记成新值（对象做不到，看模型会不会换用 `canon_write`）；撤销上一次修改。
  - 模型：deepseek-flash、gpt-6-luna；每组每题每个模型 3 遍（8 × 2 × 2 × 3 = 96 次）。先冒烟、逐条读对话，再正式跑。
  - 指标：成功率、模型请求次数、输入与输出 token、交回给模型的字数、被拒与重试次数。每条失败打开对话归因（模型、说明、工具回话、判据）。
  - 事先定的判据：乙组在全部题上成功率不低于甲组；在批量题（列出、新建 5 个、按组织加别名）上请求次数或 token 至少少三成，才算“对象带来了好处”。不满足时把归因交开发者，再定说明怎么改。
- 未验证边界：几千条以上的世界只在合成数据上量。

## 不做与风险

- 不做：剧情意图（“剧情里变了”）；虚拟路径；代码里调模型（eval 的 `judge`、`completion` 还没有）；w00055 t07 里给工具的那几项（`canon_tags`、读不到的信号），`schema({tags: true})` 只交回登记表；`edit` 的幂等键（代码里失败后重试可能双写，说明里写先 `history` 核对，记为已知限制）。
- 风险：模型把整个对象打印出来撑大上下文。说明与例子防一层，对照里量“交回给模型的字数”。
- 风险：`auto` 模式下一次改动问两次审批模型（eval 一次、`canon.edit` 一次）。记为已知限制。
- 风险：对象方法 `defaultForAll`，所有没写 `defaultTools: false`、又带 eval 的 Profile 都有 `canon.edit`；与现有四个工具相同，Spec 写明哪些 Profile 缺省有它。
- 审查：S1 到 S3 的实现审查派 Sonnet（后端）；S2 改内核的写入与依据，另派 Opus 审 S2。

## 设计审查的处理（第 3 稿）

| 条 | 处理 |
|---|---|
| 1 eval 在主创里已经缺省带上 | 成立：决定 3 改成核对与措辞，告知开发者 |
| 2 引用 `{ref, name}` 写不回 | 成立：`resolveValue` 规整，S1 |
| 3 `limit` 与远程合同的 500 条、960 KB | 成立：对象按页取，`entries` 一页 500 或带文字 100 并按字节封顶 |
| 4 连着两次 `edit` 被自己判成读后变了 | 成立：`editEntries` 带发布后的读取戳，`edit` 交回同形的 `version` |
| 5 `wroteTo` 的来源 | 成立：逐项 `results` 由 `routes` 算，重发降级 |
| 6 改写带原文依据的补丁的数被拒 | 成立，原有缺陷：依据换成作者给的，S2 |
| 7 提示文字指向对象没有的东西 | 成立：分两套 |
| 8 交回缺带来的变化 | 成立：加 `impact` 与 `preview` |
| 9 `entries` 的视图令牌、声明、已删除与未出场、翻页写入 | 成立：都写进设计 |
| 10 语义档 | 成立：交回 `{anchor, events, reduced}` |
| 11 键与 id 撞名 | 成立：键的规则改成与 id 或别的显示名撞都用 id，模块同理 |
| 12 依据例外换成自报的 `what` | 成立：改成照剧情路径的先例自动补“作者给的”依据，校验不动（不用“估计”：数不是估的，界面会标成估计） |
| 13 对照回答不了四个工具留不留 | 成立：留不留按能力定（留），对照改成量好处、调说明，判据事先写，加两道题，`yolo` |
| 14 方法的结果文字 | 成立：写一行摘要或同 `canon_write` 的回话 |
| 15 `details` 的 8 KB | 成立：`problems` 至多 20 |
| 16 拆分时容易丢的逻辑 | 成立：S1 先补刻画用例，写入五步的先后放进核心 |
| 17 改法清单、去掉 `add` 与 `note`、重试 | 成立：清单共用一份常量；幂等键不做，记已知限制 |
| 18 题与样本对不上、用例清单 | 成立：题改用样本里真有的字段，用例清单并进验收映射 |
| 19 零碎（`busy` 等码、入口登记、`defaultForAll`、顶层 `const canon`） | 成立：写进设计与说明 |
