# t53 计划：Agent 用 eval 编辑设定条目

第 2 稿，2026-12-02（第 1 稿开头三项开发者已定，见下）。

## Context

开发者 2026-12-02：先让 Agent 能编辑设定条目，不碰剧情；编辑方式 CodeAct 为主，虚拟路径暂不做，现有工具兜底（Work README 决定表同日两行）。同日按主会话推荐定：新方法只在 eval 里调（带 `global`，不进工具清单）；交回给代码的值按批、不带声明；开了 eval 的会话里四个工具留不留，由真实模型的对照定。

现状：
- eval（[`agent/eval.md`](../../../../../docs/specs/agent/eval.md)，implemented）有常驻 JS 内核、`tool.<名>(…)`、插件经 `agent.evalObjects` 登记全局对象（方法是带 `global` 的工具，声明 `returns` 时交回结构化值）。页面引导插件的 `ui` 是现成的产品用法。
- canon 有四个工具（[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)，planned；`canon/backend/agent-tools.ts` 869 行）：名字解析、`$代号`、13 种改法翻成内核的 `editEntries`、版本串与读取戳、回话。它们没有 `codeCallable: false`，代码里能 `tool.canon_write(…)`，交回的是文字。
- 世界服务没有“一次读一批条目”的方法：`tree` 一层一页至多 50，`findEntries` 按名字，`entry` 一次一个。
- 内核的 `editEntries` 一次 1 到 50 项（[`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 25）；工具另限 30。

依据：[`agent/eval.md`](../../../../../docs/specs/agent/eval.md)、[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 输出 24、25、[`agent/resources.md`](../../../../../docs/specs/agent/resources.md) 输出 16、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)、[`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md)、[`canon/project.md`](../../../../../docs/specs/canon/project.md)、[工具地图](../t20-agent-tools/tool-map.md)。

## 开发者的决定（2026-12-02）

1. **Agent 能给数写初值**：“Agent 能干用户能干的几乎所有活，所以 Agent 应该能给数写初值，不然每一个条目都让用户自己填太麻烦”。做法按主会话推荐：`what` 是 `creative` 时初值里的数同作者保存一样不查依据，记账与剧情补丁照旧严格；日志格式不变。
2. **位置与写回同作者**：“canon 不能和用户一样吗？”所以对象照条目页：缺省在最新一章末尾（[`canon/model.md`](../../../../../docs/specs/canon/model.md) 输出 21），可以给 `at` 换位置（同 `canon_read` 的写法，对应条目页的“在看”）；改动是“改设定”，写回这个值最近一次定下的地方（初值或给出它的那一笔，[`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 8），结果逐处写明写回了哪里（同条目页确认条的“改最初的值”“改第 2 章‘订了蛋糕’那一笔”）。“剧情里变了”（`intent: "story"`）这次不做。
3. **主创 Profile 缺省开 eval**。

## 技术选型

无新依赖。eval、全局对象、嵌套调用、审批都用现成的；内核加一个读方法。

## 关键设计

### 全局对象 `canon`

插件描述里 `evalObject("nbook.canon.canon", {name: "canon", summary, docs})`；服务端入口贡献六个带 `global: {object: "canon", method}` 的工具，各声明 `returns` 与 `errors`。`docs://eval/canon.md` 由参数与 `returns` 生成签名，插件写的说明里给四段例子（查、批量建、按条件改、改主文字一句）并写明“打印要用的那一截，不要打印整个对象”。

| 方法 | 等级 | 参数 | 交回 |
|---|---|---|---|
| `query` | read | `{name?, kind?, under?, module?, include?: {fields?: string[] \| true, text?: boolean}, at?, limit?, cursor?}`；`name` 按名字或别名包含，`under` 是上级（id 或名字，含全部子孙） | `{version, items: [{id, name, kind, parent, aliases, fields?, text?}], cursor?}`；缺省每条只到 `aliases`；`limit` 缺省 500、至多 2000 |
| `get` | read | `{entry, text?: boolean, at?}`（`entry` 写 id、名字或别名；`text` 缺省 true） | `{version, id, name, kind, parent, folder, aliases, summary, modules: string[], fields, text?: [{block, text}]}` |
| `schema` | read | `{kind?, module?, tags?: boolean}` | `{kinds: [{id, label, modules}], modules: [{namespace, type, label, ownFields, fields: [声明]}], tags?: [{name, purpose, attributes}]}` |
| `history` | read | `{entry?, limit?}`（缺省 20、至多 100） | `[{revision, version, by, title, time, revertable}]` |
| `edit` | write | `{title, why?, version?, edits}`；`at?`；`edits` 1 到 50 项（内核上限），改法同 `canon_write` 去掉 `intent` | `{revision, version, ids, changes: [{entry, field, before, after, wroteTo}], notes}`；`wroteTo` 是写回的地方（初值，或哪一章的哪一笔） |
| `revert` | write | `{revision, withDependents?}` | 同 `edit` |

约定（写进 Spec 输出）：

- **读到的键能原样写回。** `fields` 的键与 `edit` 的 `field` 是同一种写法：`模块.字段`，用显示名；同一个条目里显示名撞了的用 id。值：数、文字、选项、是否原样；引用是 `{ref: id, name}`；列表是元素的数组，每个元素带 `id`；未知是 `null`；语义档的数是文字。
- **主文字给带值写法，同 `canon_read`。** `edit` 的 `replace` 与 `set` 写到 `text[块]` 的规则不变（agent-tools 输出 6：按带值写法找、整块去值再写）。所以读到的文字照抄去 `replace` 能找到；两个入口改主文字的行为一样。（上一轮回复里说“交回源文字”，读过现行 Spec 后改成这样：带值写法读写已经对得上，换成源文字反而让两个入口不一致。）
- **版本。** `query`、`get` 交回的 `version` 是不透明的字符串（同 `canon_read` 的版本串），`edit` 原样带回；读后世界变了照旧整批拒收。同一段代码里读了就写，一轮完成。
- **失败。** 抛 `ToolCallError`，`code` 与 `canon_write` 同一套；`details` 是 `{item?, problems?: [{code, entry?, field?, message}]}`，`errors` 声明各码的形状。文字说明与工具回话同一份（`agent-text.ts`）。
- **不交回给模型看的东西。** 声明、来历、修订细节都不放进 `get`；`query` 缺省不带字段与主文字。

### 共用核心：`canon/backend/`

`agent-tools.ts` 拆成两层：
- `agent-core.ts`：找世界与租约（`withWorld`）、读取位置、名字解析（`resolveEntry`、`$代号`）、改法翻译（`translate`）、版本与读取戳、发布与还原。交回结构化结果与问题列表，不排版。
- `agent-tools.ts`：四个工具，只做参数到核心、核心结果到文字（上限与截断照旧）。
- `agent-object.ts`：六个方法，只做参数到核心、核心结果到 `returns` 的形状。

第一片只做拆分，行为不变：现有 `agent-tools.test.ts` 全过即证明。

### 内核：一次读一批条目（`nb-canon`）

世界服务加读方法 `entries({filter: {name?, kinds?, under?, types?}, include: {fields?, text?}, position, mode, cursor?, limit})`：按树序交回符合筛选的条目，`include.fields` 给值（同 `entry` 的 `view.namespaces`），`include.text` 给按块的 Agent 渲染。分页按树序的游标，读取戳同别的读方法。远程合同 `CanonOutputs` 加一项；Spec 写进 [`canon/project.md`](../../../../../docs/specs/canon/project.md) 的世界服务读方法。

性能：星瑕全书与 2000 条的合成世界上量一次全量带字段的 `entries`，写进证据；超过 1 秒再定是否拿掉 `include.text` 的批量或降上限。

### 内核：创作修改的初值不查依据（决定 1）

`world.ts` 的 `strictBasis` 对初值的那一处改为只在 `what` 不是 `creative` 时生效（`agent`、`task` 的记账与剧情补丁照旧）。改 revisions 输出 3 的“每个数有依据”加一句例外；`agent-text.ts` 对 `number-without-basis` 的说明去掉“初值这一路给不了”。

### Profile 与说明

- 主创 Profile 缺省开 eval（决定 3）：[`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md) 输出 18 改成缺省带 eval。
- eval 的说明里全局对象一行摘要：“`canon`：读写这部作品的设定条目（查一批、读一个、看有哪些模块与字段、一次改多处成一条修订、还原）”。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/canon/agent-tools.md` | 目标里加对象 `canon`；输出末尾追加对象的几条（六个方法、读到的键能写回、位置与写回同作者、版本、失败、上限）；验收追加一条代码里批量建与按条件改 |
| `docs/specs/canon/project.md` | 世界服务读方法 `entries` |
| `docs/specs/canon/revisions.md` | 输出 3 的依据例外（决定 1） |
| `docs/specs/agent/builtin-profiles.md` | 输出 18：主创缺省开 eval（决定 3） |
| `canon/backend/agent-core.ts` 等模块头 | 分层与谁调谁 |

## 切片

| 片 | 内容 | 验证 |
|---|---|---|
| S1 | 拆出 `agent-core.ts`，行为不变 | `canon/agent-tools.test.ts`、`agent-entry-text.test.ts` 全过；`typecheck` |
| S2 | 内核 `entries` 与远程合同；初值依据的例外（决定 1） | nb-canon 单测：筛选、包含、分页、读取戳、已删除与没出场；依据例外三格（creative 初值过、bookkeeping 初值拒、剧情补丁拒）；性能测量 |
| S3 | 对象 `canon` 与六个方法、文档 | 新 `canon/agent-object.test.ts`：经真实 eval 内核（照 SDK 场景 10 的场地）调每个方法；`docs://eval/canon.md` 有签名；`get` 读到的键原样 `edit` 写回；读后作者改了时 `edit` 抛 `stale-read`；50 项上限；`ask` 下 `edit` 要审批、拒绝后代码 `catch` 得到码 |
| S4 | 主创缺省开 eval（决定 3）、说明文字；e2e | `canon-write.e2e.ts` 加一条：脚本化的本机模型端点发一段 eval 代码，批量建三个人物，树里出现、改动记录写 Agent、撤销后消失 |
| S5 | 真实模型对照（见“验证”） | 证据 `evidences/agent-eval-comparison.txt` |
| S6 | Spec 晋升前逐句核对、晋升 | Opus 核对报告 |

每片一个提交；S1 到 S4 合入前各自跑受影响的测试，S4 后跑一次 e2e。

## 验收映射

agent-tools 新增的输出条目编号在写 Spec 时定；映射在 S3 前补进本节。

| 条目 | 覆盖 |
|---|---|
| 对象登记、方法不进工具清单、文档签名 | `agent-object.test.ts` |
| 读到的键原样写回、主文字照抄能 `replace` | `agent-object.test.ts` |
| 位置与写回同作者 | `agent-object.test.ts`：缺省读最新一章末尾；剧情改过的字段改设定时写回给出它的那一笔、`wroteTo` 写明；`at: "initial"` 时改的是初值 |
| 版本与拒收、失败码与 `details` | `agent-object.test.ts` |
| project `entries` | nb-canon `tests/` 新用例 |
| revisions 依据例外 | nb-canon `tests/revisions.test.ts` |
| 应用里走通 | `canon-write.e2e.ts` 新用例 |

## 验证

- 合入前 e2e：`canon-write.e2e.ts`（1 个文件）。
- 真实模型对照（S5）：沿用 w00055 t01 的做法（每次新起场地、程序判据、每条失败打开对话归因），但走产品的会话与 Profile（eval 要真实内核），不用评测台的直调。
  - 组：甲，四个工具、没有 eval；乙，eval 加 `canon` 加四个工具；丙，eval 加 `canon`、不给四个工具。
  - 题（星瑕样本的副本，缺省位置）：列出所有人物与各自的境界（只读）；把星瑕的发色改成黑；新建 5 个人物（性别、年龄、所属组织，互相两条关系）；所有属于某组织的人物加一个别名；在星瑕主文字末尾加一句；撤销上一次修改。
  - 模型：deepseek-flash、gpt-6-luna；每组每题每个模型 3 遍（6 × 3 × 2 × 3 = 108 次）。先冒烟、逐条读对话，再正式跑。
  - 指标：成功率、模型请求次数（轮数）、输入与输出 token、交回给模型的字数、被拒与重试次数。
  - 结论交开发者：开了 eval 的会话里四个工具留不留。
- 未验证边界：几千条以上的世界的 `query` 耗时只在合成数据上量。

## 不做与风险

- 不做：剧情意图（“剧情里变了”）；虚拟路径；代码里调模型（eval 的 `judge`、`completion` 还没有）；w00055 t07 里给工具的那几项（`canon_tags`、读不到的信号），`schema({tags: true})` 只交回登记表。
- 风险：模型把整个对象打印出来撑大上下文。说明与例子防一层，对照里量“交回给模型的字数”看实际情况。
- 风险：`auto` 模式下一次改动问两次审批模型（eval 一次、`canon.edit` 一次）。记为已知限制，对照里记下审批耗时。
- 审查：S1 到 S3 的实现审查派 Sonnet（后端）；S2 碰内核的校验规则，另派 Opus 审 S2。
