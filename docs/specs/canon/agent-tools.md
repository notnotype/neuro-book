---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: canon.agent-tools
owners:
  - canon 插件
---

# 世界引擎：给 Agent 的设定工具

## 目标与非目标

给 Agent 会话四个工具，读写这部作品的设定：

- `canon_lookup`：按名字找条目；
- `canon_tree`：看条目树；
- `canon_read`：读一个条目；
- `canon_write`：改设定。

写入与作者走同一条通道（[`canon.revisions`](revisions.md) 输出 25 的一次改几处），一次调用一条修订，作者在改动记录里看得到“Agent”、可以撤销。

另给 eval 一个全局对象 `canon`（输出 15 起）：Agent 写代码一次读一批、按结果再改，一段代码一轮完成。它只改设定，剧情里的变化仍用 `canon_write` 记，所以四个工具留着（开发者 2026-12-02 定：CodeAct 为主，工具兜底，不做把条目映射成文件的虚拟路径）。

工具与 eval 的方法都有可选参数 `project`（输出 27）：写它就读写那本书的设定，不写是会话所属的作品。没有所属作品的会话（例如 bot 的主对话，[`bots.main-conversation`](../bots/main-conversation.md)）靠它用设定工具，绑着作品的会话靠它读写别的书。会话头里的作品不因此改变，主对话仍不绑作品。

不承诺：

- 提案第 9 节的 `changes`、`search`（按章列变更、检索正文与变更）；
- 自动预查用户消息里的名字、模块用法的提醒；
- 写前预览：冷会话的只读模式在工具激活前按声明拒绝，按参数降级拿不到；
- 写入者冒充：写入者由工具填，模型改不了；别的调用方经远程服务写入时给的写入者不在本 Spec 里核对；
- 把会话改绑到另一本书：`project` 只决定这一次调用落到哪本书。

已知限制：

- `auto` 审批模式下 `canon_write` 每次都问审批模型（它没有路径，作品内路径的放行规则用不上）；
- 名字解析一次只看一个读取位置上的名字。
- `auto` 审批模式下，代码里调一次 `canon.edit` 问两次审批模型：整段代码按执行档问一次，`canon.edit` 按写入再问一次。
- 代码里失败后重试，每次是新的请求 id，`write-unknown` 之后重试可能写两遍；说明里请它先 `canon.history` 核对。
- 带 `project` 写别的书时，审批与写本书一样：`auto` 下 `canon_write` 每次问审批模型，“本会话都批准”（[`agent.permissions`](../agent/permissions.md) 输出 18）记整个工具，在一本书上批准之后写另一本书不再问。
- 作品层的规则文件（`.nbook/permissions.json`）只读会话所属的那本：带 `project` 写别的书时，那本书里按工具名写的拒绝与询问规则不生效，见 [`agent.permissions`](../agent/permissions.md) 输出 8。
- 版本串不绑作品：两本书的世界版本号与读取输入摘要都相同时，拿甲书的版本串写乙书，版本检查会通过；靠输出 29 的作品标注让模型看出落在哪本书。
- 分页续读的提示（例如 `canon_tree` 回话末尾的 `cursor`）不带 `project`：读别的书时照提示续读而漏写 `project`，绑着作品的会话得 `cursor-stale`（回话说世界变了，其实是落到了所属的那本书），没有所属作品的会话得 `no-project`。不加机制，续读时要自己带上同一个 `project`。

## 术语与参与者

- **所属作品**：会话头里的作品（`ToolSessionContext.project`，作品的引用），可以没有（bot 的主对话），建会话后不变。
- **作品标注**：结果文字行首的“作品：<短名>｜”，见输出 29。
- **版本串**：读取结果第一行的“版本 12·a1b2c3d4e5f6”，是世界版本加读取输入摘要（[`canon.model`](model.md) 输出 36）的前 12 位；写了 `project` 的调用第一行行首另有作品标注，版本串仍是第一行的最后一项。写入时原样带回，工具解析成一次改几处的读取戳。
- **代号**：`create` 用 `key` 给新条目起的名字，同一次写入里任意项（含前向与双向互引）写 `$代号` 引用它。同一次写入里每个代号只能用一次；没写 `key` 的新条目，结果里写成“第几项”。
- **块**：主文字的一段，有编号。工具不替模型分块：`create` 的 `text` 是一块，`addBlock` 加一块（`after` 写块 id 是放在它后面，写 `null` 是放在最前，不写是放在最后）。工具说明里写明什么时候该另起一块：会随剧情变的、带秘密的部分单独成块，因为剧情里的文字变化是整块替换，给写手的简报按块扣秘密。

## 输入与前置条件

- 工具是 canon 插件服务端入口贡献给 `agent.tools`（[`agent.contributions`](../agent/contributions.md)）的四项，都是 `defaultForAll`，组是“设定”。服务端把内置插件都列为必需，入口随启动激活；不必需它的场地里第一次调用才激活。

  | 工具 id | 给模型的名字 | 等级 | 并发 |
  |---|---|---|---|
  | `nbook.canon.lookup` | `canon_lookup` | `read` | `shared` |
  | `nbook.canon.tree` | `canon_tree` | `read` | `shared` |
  | `nbook.canon.read` | `canon_read` | `read` | `shared` |
  | `nbook.canon.write` | `canon_write` | `write` | `exclusive` |
  | `nbook.canon.tags` | `canon_tags` | `read` | `shared` |

  `canon_tags` 是第五项。

  eval 的对象 `canon` 的六个方法，各是带 `global: {object: "canon", method}` 的工具（[`agent.contributions`](../agent/contributions.md) 输出 24），只从代码里调，不进模型的工具清单，同样 `defaultForAll`、组是“设定”：

  | 工具 id | 方法 | 等级 | 并发 |
  |---|---|---|---|
  | `nbook.canon.query` | `canon.query` | `read` | `shared` |
  | `nbook.canon.get` | `canon.get` | `read` | `shared` |
  | `nbook.canon.schema` | `canon.schema` | `read` | `shared` |
  | `nbook.canon.history` | `canon.history` | `read` | `shared` |
  | `nbook.canon.edit` | `canon.edit` | `write` | `exclusive` |
  | `nbook.canon.revert` | `canon.revert` | `write` | `exclusive` |

- 会话属于一部作品（`ToolSessionContext.project`，作品的引用），或调用写了 `project`（输出 27）。服务端要有项目登记（`projectsKey`）。
- 读取位置参数 `at`：`"initial"`，或 `{chapter, edge}`（`chapter` 写章 id 或从 1 数的序号，`edge` 缺省 `end`）；不给时是最后一章末尾（没有章时是初值）。另有某一拍之前、之后 `{before: 拍 id}`、`{after: 拍 id}`，可带 `line`（[`canon.model`](model.md) 输出 44）；四个工具与 eval 的方法都认，那一拍不存在、没有先后或不在线视图里时回 `position-invalid`。

## 输出与可观察行为

1. **找世界。** 每次调用先取项目租约（没在运行的会被打开），再经远程服务的 `{project}` 目标调世界服务，结束时释放。取哪部作品：写了 `project` 的取它指的作品，没写的取会话的作品（输出 27）；两者都没有时回 `no-project`，写的对不上已登记的作品时回 `unknown-project`（输出 28）。取不到租约时回“作品打不开”与原因（`project-unavailable`）。
2. **读取结果的第一行**写读取位置（“第 2 章（2）末尾”）与版本串。写了 `project` 的调用，第一行行首另标作品（输出 29）。
3. **`canon_lookup`。** `names` 1 到 20 个：
   - 每个名字最多 5 个按名字或别名完全匹配的条目，每个一行：id、种类、名字、别名、启用的模块、简介；
   - 没有时写“没有这个名字的条目”，附名字或别名包含这个词的最多 3 个（`findEntries`）；
   - 全文最多 3000 字。
4. **`canon_tree`。** 一层的条目：id、名字（这个位置上的）、种类、有没有子条目、已删除或还没出场；`parent` 写 id 或名字，不给是最上层；`limit` 缺省 30、最多 50；有下一页时给出剩下几项与 `cursor`。全文最多 3000 字。
5. **`canon_read`。** `entry` 写 id 或名字。`show` 缺省 `fields`：
   - `fields`：每个模块一节，每个字段一行：显示名、id、值、种类与可取的值（选项、范围、单位、可指向的种类、语义档）。列表每个元素一行，最多 20 行，另写还有几项；`field` 只读一个字段时列全。另列以后才启用的、去掉过的模块。
   - `text`：给 Agent 的渲染（[`canon.rendering`](rendering.md)），每块写块 id。值写在标签中间、只给看（rendering 输出 8）；出错的块标“出错”并带原因（rendering 输出 14）。
   - `field` 写 `text[块 id]`：只读主文字的这一块，一页 8000 字，长的给 `cursor`（从第几个字续读）。
   - `origins`：`field` 这个字段的来历，最近 15 步，有更早的给 `cursor`。
   - `history`：涉及这个条目的最近 10 次修订：id、版本、写入者、标题。
   - 全文最多 6000 字（只读主文字时 4000 字），超了截断并写明怎么读全。主文字的块不在中间截断：放不下的块只写“这一块共 N 字，用 `field: "text[块 id]"` 读”，Agent 读到的块要么是整块、要么明确没读到。
6. **`canon_write` 的写入。**
   - 参数：`title`（最多 60 字）、`why`、`intent`（`setting` 缺省，即创作修改；`story` 是在 `at` 记一条剧情变化）、`at`、`version`、`edits`（1 到 30 项）。
   - 每一项换成一次改几处的一项操作，整次一条修订、全部生效或整批不生效。

   | `op` | 参数 | 换成 |
   |---|---|---|
   | `create` | `name`、`kind`、`key`、`parent`、`folder`、`summary`、`aliases`、`components`（模块的 id、名字或命名空间）、`fields`（`{"模块.字段": 值}`）、`text` | `create` |
   | `set`、`replace` | `entry`、`field`、`value`；`find`、`with` | `set`、`replace` |
   | `add`、`note` | `entry`、`field`、`delta`；`text` | `add`、`note` |
   | `listAdd` | `entry`、`field`（列表字段）、`value`（元素：子字段的 id 或名字到值；别的列表写 `label`）、`target`（以条目为键的列表指向的条目） | `listAdd` |
   | `listRemove` | `entry`、`field`（写到元素） | `listRemove` |
   | `aliases` | `entry`、`add`、`remove` | `aliases` |
   | `addBlock`、`removeBlock` | `entry`、`text`、`after`；`block` | `addBlock`、`removeBlock` |
   | `addComponent`、`removeComponent` | `entry`、`component`；加的时候可以带 `declare`（这个条目在这个模块上自己的字段，写法同 `addField` 的声明项，类型要允许） | `component` |
   | `addField` | `entry`、`component`（模块）、`label`（显示名）、`kind`（缺省 `text`）与别的声明项（`unit`、`min`、`max`、`options`、`suggestions`、`precision`、`item`）、可选的 `id` 与初值 `value` | `fieldAdd` |
   | `renameField` | `entry`、`field`、`label` | `fieldRename` |
   | `removeField`、`restoreField` | `entry`、`field`（恢复时认去掉过的字段） | `fieldRemove`、`fieldRestore` |
   | `move` | `entry`、`parent`（id、名字或 null）、`after`（同上）、`folder`、`kind` | `place` |
   | `delete`、`restore` | `entry` | `delete`、`restore` |

   - 写主文字：`create` 与 `addBlock` 的 `text`、`set` 写到 `text[块]` 的值整段按 [`canon.rendering`](rendering.md) 输出 22 去值再写。`replace` 写到 `text[块]` 时，`find` 与 `with` 不单独去值：按读取位置、实际模式渲染这一块的带值写法，`find` 在里面恰好出现一次，换成 `with`，整块去值后照输出 1 检查再写回；按读取戳先回 `stale-read`（同细则），读取戳没拦下而这一块变过时按版本冲突拒收。找不到、而 `find` 里带着装饰时，回话写明“按实际模式重读这一块再抄”；找不到、而 `find` 里有标签却没带读到的值时，回话写明标签要连同属性与中间的值照读到的抄，或者只找标签以外的文字。交回的文字里有值与当时的不同时（按标签名与地址或式子配对，配不上的不算），照常写入、字段不改，回话写明“文字里的值不写入，现在是 X，改值用 set”（算出来的值写“改它依赖的字段”）。工具说明里写出每种标签的写法与例子。
   - 写主文字的细则：
     - 交回的一块去值、规范化以后与存下的源文规范化以后相同，算没有改动、不写这一项，不论同一批有没有别的改动（剧情意图下不因此记一条整段替换）；一批里全是这样的项时不发布，回话写“主文字没有改动”。没写的项不占项号：回话里的“第 N 项”照交来的数。
     - 带了读取戳时先比读取戳（同输出 9），变了就回 stale-read，再解析各项：读后被改的块里找不到 `find`，回话不把 Agent 引向“抄错了”。
     - `set` 写到 `text[块]` 带的读取值是存下的源文（世界服务按块渲染时给），不从带值写法反推：存下的源文不是规范写法时也写得进去。出错的块读到的就是源文，交回的文字原样写、不去值。
     - 这一块的带值写法超过一页（8000 字，canon_read 一页读不全）时 `set` 拒收，回话请它用 `replace` 改局部；`replace` 不受这个限制。
     - 交回的文字超过 10 万字的不解析，去值后超过一块的上限（rendering 输出 1）的拒收，都请它拆成几块。
     - 写入成功的回话请模型接着改之前先 `canon_read` 重读、拿新的版本；回话里不给新的读取戳。
7. **名字与地址的解析。**
   - `entry`、`parent`、引用字段的值、`target` 可以写 id、名字（别名也行）或 `$代号`；`move` 的 `after` 仅填已有兄弟条目的 id 或名字（不含同批新建的 `$代号`）。主文字里指向条目的地方（`V` 的 `entry`、`Ref` 的 `id`、式子里的 `ref('…')`，登记的标签里 `entry` 类的属性）也可以写 `$代号`，换成这一批任意 `create` 的条目（预扫描整批代号，支持前向引用与双向互引）；不是这一批 `create` 的代号时拒收、回话说明。这一块原来就有的 `$` 开头的 id（作者手写的）按出现的次数原样留着，不当成代号。按读取位置上的名字完全匹配：没有时回“没有叫 X 的条目”与相近的几个，多于一个时列出候选、请它写 id，不替它选。
   - `field` 写“模块.字段”或“模块.字段[元素].子字段”。模块写命名空间或类型名，字段、元素、子字段写 id 或名字；“名字”“简介”“别名”是条目自己的。写 id 的总是认得；写名字时只有唯一命中才认，几个模块、字段、元素或子字段同名时列出它们的 id，不替它选。
   - `create` 的 `components` 写类型 id、命名空间或名字，同一个模块列两次拒收；`fields` 写到的模块没列在 `components` 里时一并启用。没写 `components` 时用这个种类登记的默认模块（[`canon.author-ui`](author-ui.md) 的贡献点 `canon.entry-kinds`）；写了就照写的，空列表表示不要默认；两种情况下 `fields` 写到的模块都并上。`create` 可以带 `declare`（`{"模块": [声明…]}`）：新建时就在那个模块上声明这个条目自己的字段，`fields` 里可以接着给它们初值（按显示名写也认得：没写 id 的声明在工具里先按内核同一个规则生成好 id，显示名带空格、括号时也对得上；`max` 按显示名写的换成那个字段的 id）。`components`、`declare`、`fields` 写了却不是该有的形状（一个名字、null、数组当对象）时拒收、说明该怎么写，不当成没写；`declare` 里同一个模块用两个名字写了两次时拒收。写入成功的回话在每个新条目后面写出它带了哪几个模块（没有时写“没有模块”）。
   - 字段声明的四个操作只能用在允许条目自己加字段的模块上（[`canon.components`](components.md) 输出 4、23）；`field` 写“模块.字段”，字段写 id 或显示名。回话里把拒收的原因写成能照着改的话：类型不允许、这个显示名已经有了、字段是类型固定的、没有这个字段；声明里 `kind` 写错时列出几种种类，显示名是空的、写了不认识的键（初值 `value` 写进了声明）时说明。`addField` 不给初值时新字段是未知，数与引用也照加。`addComponent` 加一个条目上已经有的模块时回“这个条目已经有这个模块”。给 Agent 的字段说明里，文字字段有建议值时列出来，并写明可以写别的。
   - 写不对时回话列出有哪些。
8. **值的预检。** 选项不在范围内时回允许的取值；精确档的数超出最小、最大时回范围；引用写的名字换成 `{ref: id}`。预检只为回话好懂，内核的校验才是最终的。
9. **版本。**
   - `version` 带回版本串，工具解析成一次改几处的 `baseVersion` 与读取戳；只写版本号时只比版本。
   - 读过之后有新修订、或读取的输入变了，整批拒收，回话写“你读过之后世界变了”、之间的修订（标题与写入者），请它用 `canon_read` 重读再写。
   - 只建新条目时可以不给；不全是新建却没给时回“要带 version”。
10. **写入者与请求 id。**
    - 写入者是 `{kind: "agent", session: 会话 id}`，`what` 是 `creative`。
    - 请求 id 是“`agent:` 会话 id `:` 这次调用的 `invocation`”。同一次调用重发得到第一次的结果，回话写明：先按请求 id 查这次调用写过没有（`outcome`），写过就照那次修订回话，不再解析参数里的名字（第一次可能改了名字或删了条目）；两条回复里的调用即使 `callId` 相同也各算一次。
11. **结果。** 成功写修订 id、新版本、新建条目的代号到 id、带来的变化的前 20 处（改前改后，另写让几条剧情变更套不上、待处理的增减）、后面还有几条记录改过同一处；最多 1500 字。`details` 里有修订、版本与 id 对照，另有 `project`（这次落到的作品的项目 id）：只有对话里的 `canon_write` 的成功结果（写入与还原）带，eval 的 `canon.edit`、`revert` 的 `details` 不加这个字段，失败的结果不带。没有写入的成功结果（回话“主文字没有改动”）的 `details` 里 `unchanged` 为真，同样带 `project`。
12. **失败的回话。** 写码、第几项、为什么、该怎么改：
    - `accumulated-value` 指向 `story` 的 `add`、`note`，或用 `origins` 找到那一笔；
    - `element-from-change` 指向 `story`；
    - 校验细项列前 5 条。
    - 问题出在一个登记的标签上时，回话后面附这个标签的用法（同输出 14 带 `name` 的写法，只附第一个，至多 600 字）；没登记的标签名，列出能用的标签名并提 `canon_tags`。
13. **还原。** 不写 `edits`、写 `revert: {revision, withDependents}`：还原那次修订，写入者同上；有依赖时照 [`canon.revisions`](revisions.md) 输出 11、12 拒收或连同依赖一起还原。
14. **`canon_tags`。**查主文字里能写的标签（[`canon.tags`](tags.md)），参数 `{name?, entry?, at?}`。不带 `name`：先列内置的四类（取值与计算、条件、条目引用、图片，各一行写法），再列登记的标签，一行一个（`<StatBar>` 进度条：用途；属性名，必填的标出）。带 `name`：这个标签的用途、作者看到什么、属性表（类型、必填、缺省、可选值、不写时怎样）、读哪些字段、例子；带 `entry` 时按这个条目在 `at` 的值写出例子读回来的样子，并列出这个条目上能写进地址属性的字段。没有这个名字时回能用的标签名。登记表来自世界（[`canon.tags`](tags.md) 输出 4），与写入检查同一张。


### eval 里的 canon 对象

15. **对象。** 插件描述登记 eval 的全局对象 `canon`（[`agent.eval`](../agent/eval.md)），并声明 `extensible: true`（[`agent.contributions`](../agent/contributions.md) 输出 25），允许剧情插件按启动登记集往 `canon` 上追加剧情语义高阶方法。每个方法各声明 `returns` 与 `errors`，交回的值照声明。说明（`docs://eval/canon.md`）按本次启动登记集汇总所有贡献到 `canon` 的有效方法与签名，并写明读了就改、只打印要用的那一截、键的写法、位置与写回、因果编排、失败后先 `canon.history` 核对及示例。说明里的因果编排按先后、确定度与已记账写，不写“前史”“未排章”“计划”。说明另写明每个方法都可以写 `project`、不写与必须写的情形、读写别的书时每次都写（输出 27）。
16. **找世界与位置。** 同输出 1（每个方法都可以写 `project`，输出 27）；`at` 同工具的读取位置（缺省最新一章末尾，同条目页的“在看”）。
17. **字段的键与值。** 键是“模块.字段”：字段写显示名，与同一模块里别的字段的显示名或 id 相同时写 id。模块写显示名，与登记的别的模块的显示名或命名空间相同时写命名空间（按整张登记表，各条目、各方法同一个模块的键一样）。显示名是空的、两头有空白、含 `.`、`[`、`]` 时也写 id 或命名空间（地址按这几个字符切）。`edit` 的 `field` 照输出 7 解析，读到的键原样写回总落在同一个字段上。值是读取位置上的值，没有值是 null；引用是 `{ref, name}`（`query` 只有 `ref`），写回时只留 `ref`。列表是元素的数组，元素带 `id`，子字段按 id。语义档的值照读到的给，起点之后还有没归纳的事件时另在 `unreduced` 里写起点与条数（这时改它是剧情里的变化）。值不完整的字段另列在 `incomplete`。
18. **`query`。** 参数 `name`（名字或别名包含，不分大小写）、`kind`（一个或几个种类）、`under`（某个条目的全部子孙）、`module`（带着这个模块）、`include`（`fields`：`true` 或要的键；`text`）、`at`、`limit`（至多 2000）。不给 `limit` 时至多 500 条。按树序交回这个位置上没删除的条目：id、名字、种类、上级、别名、出场了没有；带字段时另有简介、`fields`、`unreduced`；带主文字时 `text` 是按块的给 Agent 的渲染（同 `canon_read`）。出错的块带 `error`。另交回版本、位置、总条数与有没有超过 `limit`（`truncated`）。对象在里面一页页读世界服务的 `entries`（[`canon.project`](project.md)）。取的中途世界变了抛 `cursor-stale`。
19. **`get`。** 参数 `entry`（id、名字或别名，解析同输出 7）、`text`（缺省带）、`at`。交回版本、位置、id、名字、种类、直接上级（id 与名字）、分组、别名、简介、删除了没有、出场了没有、条目上的模块（键）、`fields`、`unreduced`、`incomplete` 与主文字。
20. **`schema`。** 参数 `kind`、`module`、`tags`。交回各种类新建时默认带的模块（键）；各模块的键、命名空间、类型、显示名、能不能加条目自己的字段与类型固定的字段声明；带 `tags` 时另有主文字里能写的登记标签（[`canon.tags`](tags.md) 输出 4 的登记表）。
21. **`history`。** 参数 `entry`、`limit`（缺省 20、至多 100）。最近的修订：id、版本、写入者的种类、标题、时间、能不能还原。
22. **`edit`。** 参数 `title`、`why`、`version`、`at`、`edits`（1 到 50 项，内核的上限）、`preview`。改法同输出 6 去掉 `intent`、`add`、`note`（整段写一块不受 8000 字的限制：`get` 不分页）：都是改设定，写回这个值最近一次定下的地方（[`canon.revisions`](revisions.md) 输出 8）；名字、代号、主文字与值的预检同输出 6 到 8；写入者与请求 id 同输出 10。交回：
    - `revision`：发布的修订；预览与没有改动时没有。
    - `version`：发布后的版本，接着改时带它；重发同一次调用时只有版本号（先重读）。
    - `results`：与 `edits` 一一对应：第几项（从 1 数）、改法、条目、交来的 `field`；去值后没有改动的标 `unchanged`；`wroteTo` 是写回的地方：最初的值，或给出它的那条剧情变更的 id、哪一章、写的什么；带来的变化里有这一处时另有改前改后（带来的变化按读取位置算，改了初值而这个位置上的值由后面某一笔给出时没有）。
    - `ids`：新建条目的代号（没写的是 `#第几项`）到 id；`impact`：后面还有几条记录改过同一处；另有让几条剧情变更套不上、待处理的增减。`notes`：交回的主文字里不写入的值。
    - `preview: true` 走 `previewEntries`：同一份方案，不发布、不比读取戳，`version` 照旧。
23. **`revert`。** 参数 `revision`、`withDependents`，同输出 13。
23a. **`chapters`**。读活页夹的章序与卷/分组层级（复用世界服务 `chapters`，含扁平 `chapters`、层级 `groups` 与版本串）。
23b. **`changes`**。查询剧情变更：按章（这一章有讲述的）、涉及条目、确定度（定了、设想）、已记账、生效状态、性质、所在世界线、有没有先后、讲述（没讲、有讲述没写、写了）、落选、先后的范围筛（[`canon.project`](project.md) 输出 37），另可按剧情插件的因果检查筛（`causal`：`isolated` 孤立的拍、`rootless` 没有起因、`danglingWritten` 写了没下文，判据与诊断同 [`plot.beats`](../plot/beats.md) 输出 19，在这次读的线与位置上算；剧情插件没启用时传 `causal` 得 `bad-edit`）；不认 `unlinked`、`dangling`、`inverted`（因晚于果写不进来）；交回版本串、位置、每条变更的一句话、描述、确定度、已记账、生效状态、先后键（只用于比较与相对位置，不让 Agent 自己造）、线、性质、前因（`{change, note?}` 与分类：普通、跨世界线、够不着）、`standalone`、`cast`、`marks`、`told`（带章与章里第几）、`patches`、写没写与落选与否。没有按前史、未排章的筛选。
23c. **`writeChanges`**。原子批量新建、修改或撤销剧情变更（1 到 50 项，参数 `title`、`why?`、`version`、`ops`、`requestId?`、`preview?`）：覆盖一句话与描述、确定度（`settled`、`idea`）、已记账、先后（写相对位置 `{after}`、`{before}`、`{edge}`，或不写表示没有先后，[`canon.revisions`](revisions.md) 输出 26；不收先后键本身）、前因 `{change, note?}`、`standalone`、`cast`、`patches`、`marks`、`told`（带章的讲述可给章里第几，不给按 [`canon.revisions`](revisions.md) 输出 30 排；细纲转正文写原来那条讲述的 id）与同批 `tmp:` 临时 id 互引。不收安放、`kind`、`links`、`lines`；新建时可给所在世界线 `line`（缺省主线，相对位置按这条线的视图解析；之后不能经 Agent 改线）。因晚于果时整批拒收并在说明里列出那条边与要挪的拍（`causal-inverted`）；Agent 不能带 `adjust`，接前因并调整只由作者在界面上做。`version` 为基线世界版本号（供对象乐观锁校验）；可选 `requestId` 支持跨 eval 调用重试幂等与查结局（未传时按 `invocation` 派生）；成功返回修订号、新版本、`idMap`、第一次讲到时没排上先后的拍（`impact.unplaced`）与受预算约束的 `impact` 摘要（拿不到完整影响时以显式标记说明，不以空数组冒充）。 同一批的 `ops` 另可写插件记录（见 23g），与剧情变更合成同一次修订。
23d. **`decisions`**。按状态（`pending` / `decided` / `superseded` / `dropped`）或挂点对象查询决策，返回当前世界版本串与各决策的要定的事、到期章、候选、建议、结论、理由、约束、挂点与标注。
23e. **`writeDecisions`**。批量新建待定决策、修改待定决策（要定的事、候选、到期章、挂点）或提交/更新作者未确认建议 `suggestion`（参数 `title`、`why?`、`version`、`ops`、`requestId?`、`preview?`）；不带作者授权不可直接转 `decided` 或修改已定决策（`author-source-required`）。
23f. **剧情插件追加的编排方法**。`nbook.plot` 随启动登记集向 `canon` 追加 6 个高阶编排方法（全部经 `projectsKey` 取得与释放会话项目租约，同输出 1；读方法 `defaultForAll: true`，写方法按常规写审批）：`foreshadowing`（读伏笔账本）、`secrets`（读谁知道什么与有效知情）、`goals`（读人物目标与对称冲突、前提诊断）、`writeGoal`（以人物视角创建/更新/删除/推进隐藏在条目树外的 `目标` 条目及冲突/前提/隐秘绑定，支持 `version` 与可选 `requestId`）、`writeForeshadow`（创建/更新伏笔含关联设定 `相关` 与敏感 `物件`，以及在指定的拍上增删改 `nbook.plot.node` 节点，支持 `version` 与可选 `requestId`）、`writeSecret`（创建/更新知识点、设人物初始知情或在变更上增改知情补丁与 `presentLearns` / `reveal` 标注，支持 `version` 与可选 `requestId`）。这些方法的参数与说明里不出现安放、前史、未排章、计划与兑现；指定一拍写拍的 id，位置写读取位置（含“某一拍之前、之后”，[`canon.model`](model.md) 输出 44）。节点（`nbook.plot.node`）与揭示（`nbook.plot.reveal`）只能挂在讲述上：调用方给了章而这一拍在该章还没有讲述时，在同一次修订里补一条细纲讲述并把标注挂上去；没给章且这一拍没有可挂的讲述时拒收并说明。
23g. **插件记录**。Agent 读写插件记录（[`canon.model`](model.md) 输出 47，例如剧情插件的一场戏、视角、标签、细纲注释），与作者走同一条写入队列与修订（[`canon.revisions`](revisions.md) 输出 32）：读是 `canon.records({kind, includeDeleted?, limit?, cursor?})`，交回版本串与每条记录的 id、种类、版本、载荷、删除了没有与 `mergedInto`（同 [`canon.project`](project.md) 的 `records`）；写是 23c 的 `ops` 里的四种：`{op: "createRecord", id: "tmp:…", kind, data}`（临时 id，同批的标注与记录可以引用它，结果的 `idMap` 给出正式 id）、`{op: "setRecord", record, data}`（整份换载荷，种类不能改）、`{op: "deleteRecord", record, mergedInto?}`（加墓碑）、`{op: "restoreRecord", record}`。校验全由内核做（种类登记、版本、schema、64 KiB、引用、`mergedInto`），失败码照内核（`record-kind-unknown`、`record-version-unsupported`、`record-invalid`、`ref-invalid`）；剧情插件自己的规则（例如删用着的视角要拒、合成一场要挨着）不经这条路，Agent 写坏了由剧情插件的检查报出（[`plot.beats`](../plot/beats.md) 输出 20）。`records` 是读方法、`defaultForAll`；写随 `writeChanges` 审批。还原照输出 13。
23h. **写前简报、视角与体检**。`nbook.plot` 另追加 4 个方法，让 Agent 走完“取简报、写、记账、体检”这一圈（租约、`project` 与 `defaultForAll` 同 23f）：
    - `brief`（读）：参数 `chapter`（id 或从 1 数的序号）、`outline?`（自己另写的细纲；不写时从这一章的节拍现算，带上作者写的注释，写了就照写、不带注释，[`plot.outline`](../plot/outline.md) 输出 12）、`targetWords?`（缺省 3000）、`limits?`。交回 [`plot.brief`](../plot/brief.md) 的整份上下文：全文 `text`、按段的 `common` 与 `parts`、`hints`、被省略的 `omitted`、拼装的输入 `inputs`（各摘要、目标字数、插件版本）与版本串。
    - `viewpoint`（读）：参数 `viewer`（人物或组织的 id 或名字；null 是没有看的人）、`at?`（缺省最新一章末尾）、`line?`、`purpose?`（缺省 `agent-viewpoint`，进视图审计）、`entries?`、`names?`、`includeExperience?`、`knowingWho?`、`limit?`。只经 [`plot.knowledge`](../plot/knowledge.md) 输出 9 的视角读取：条目的名字与 `knowingWho` 的名字也在这个视角之内找，读不到的同没有这个条目一样逐项回 `not-found`，指着几个的回 `ambiguous`，不让整次调用失败。`viewer` 是 null 时要经历或知情得 `no-viewer`；`line` 与 `at.line` 不同得 `bad-position`。视角句柄在读完、失败、抛错与调用中止时都关掉。
    - `checkRecord`（读）：参数 `chapter`。交回在不在跑、最近一次失败、记录的状态（`none`、`valid`、`stale`）、发现（诊断、级别、对象与名字、逐条引文、作者处理它的决策 `handledBy`）与三种条数、没问的题、没查完的线、引文对不上的条数、模型用量。过期时不交旧发现（[`plot.checks`](../plot/checks.md) 输出 8）。
    - `runCheck`（写，常规写审批）：参数 `chapter`、`followUps?`（没问的题的 id，只补问它们）、`action?`（`run` 缺省，`cancel` 取消）。跑完交回这次的调用数与 `checkRecord` 的同一份摘要。调用方中止只是不再等（`cancelled`），体检照跑、结果照存；同一章正在跑得 `plot-check-busy`；没有能用的模型得 `plot-check-unavailable`，`details.resolution` 是模型解析的码（`role-unbound`、`no-model` 等），文字说明该绑哪两个角色；别的失败码照 [`plot.checks`](../plot/checks.md) 的失败表，`details` 带到此为止的用量。同一个调用标识在这个服务进程里重发时，接上在跑的那次或交回已完成的结果，不再调模型（记最近 50 次；失败的不记，重发就是重试）。
24. **版本。** `query`、`get`、`edit` 交回的 `version` 是同一种版本串（同输出 2）。`edit` 交回的是发布后的读取戳（[`canon.project`](project.md) 的 `editEntries`），同一段代码里连着几次 `edit` 带上一次交回的就行；`edit` 成功以后，之前读到的作废，带它写照输出 9 拒收。
25. **失败。** 抛 `ToolCallError`（[`agent.eval`](../agent/eval.md) 输出 8），码与工具同一套，另有 `cursor-stale`。`details` 是 `{code, item?, problems?}`：`item` 是第几项（从 1 数），`problems` 是内核列出的问题（码、说明、路径，对得上项时另带第几项 `item`）。`problems` 至多 20 条，多的在说明里写“另有 N 条”。说明里“该怎么改”不提对象没有的东西：读过之后变了写“重新 get 或 query”，几笔累出来的数写“这是剧情里的变化，用 `canon_write` 的 `intent: "story"` 记一笔，或告诉作者”。不完整的值、剧情里加进来的元素也这样写。
26. **结果文字。** `query`、`get` 是一行摘要（`query` 写条数，两个都写位置与版本）；`edit` 开头写修订号与版本：嵌套调用的日志只存结果文字的前 2 KB（[`agent.eval`](../agent/eval.md)），排障时看得到修订号。作品标注照输出 29：写了 `project` 的读取方法（`query`、`get`、`schema`、`history`）行首标作品，`edit`、`revert` 无论写没写都标（取书失败除外）。
27. **`project` 参数。** 输出 3 到 6 的四个工具与 eval 的 `canon` 对象的六个方法（`query`、`get`、`schema`、`history`、`edit`、`revert`）都有可选参数 `project`：一个非空字符串，写作品的短名（写项目 id 也认，对模型只讲短名）。输出 14 的 `canon_tags` 与输出 23a 到 23h 的方法加进来时同样带它。
    - 写了：这次调用落到它指的作品，不论会话有没有所属作品。先按项目 id、再按短名精确匹配已登记的作品（[`runtime.projects`](../runtime/projects.md) 术语“项目引用”）。写的恰是会话所属作品的短名（或 id）时，与不写同样落在这本书。
    - 没写：落到会话所属的作品；会话没有所属作品时回 `no-project`（输出 28）。
    - 空串或不是字符串的值，在审批与执行之前就按参数声明被拒（`invalid-arguments`），没有任何写入，不当作没写；eval 里调方法同样。
    - 工具声明里 `project` 的说明写明：值是作品的短名；不写是会话所属的作品；会话没有所属作品时必须写。读写别的书时每次都写，包括写入。会话没有所属作品时，声明里这个参数就是必填（输出 31）。
    - 一次调用只落到一本书。写入者与请求 id 的合成同输出 10，不因 `project` 而变（请求 id 不含作品）。
28. **找不到书。** `no-project` 与 `unknown-project` 的回话只对模型讲作品的短名，文字里没有项目 id（模型自己写在 `project` 里的字符串原样引用除外）；eval 里抛的 `ToolCallError` 同码，`details.code` 同工具。
    - 没写 `project`、会话没有所属作品：`no-project`，文字请它在 `project` 里写作品的短名，并列出已登记的作品。模型直接调与 eval 嵌套调用在到这里之前就因声明必填得 `invalid-arguments`（输出 31），本码只留给声明之外的入口。
    - 写的 `project` 对不上任何已登记的作品：`unknown-project`，文字引用它写的那个字符串，说明 `project` 写短名、不是书名，并列出已登记的作品。
    - 写的 `project` 以 `project://` 或 `projects://` 开头：同码，文字改为提示 `project` 只写短名、不带地址；会话有所属作品时另说“要用本书时不写这个参数”，没有时不说这半句。
    - 没写 `project`、会话所属的作品已不在登记表里（被移出了书架）：`unknown-project`，文字说这个会话所属的作品已不在书架上、请告诉用户；不叫模型改 `project`，不写出那个项目 id。
    - 已登记作品的清单：每本写“短名（书名）”，没有书名的只写短名；至多 20 本，多的写总数并指向 `projects://` 看全部；登记表读不了时省略清单。
    - 租约被拒的别的原因（登记表读不了、不再接受新使用者、创建失败、代次已换）与没有项目登记仍是 `project-unavailable`，不并进 `unknown-project`。
29. **作品标注。**
    - 读取结果（输出 2 的第一行；工具侧的 `canon_lookup`、`canon_tree`、`canon_read` 与 eval 的读取方法 `query`、`get`、`schema`、`history` 的结果文字）：写了 `project` 的调用，第一行行首标“作品：<短名>｜”，后面照旧；版本串仍是第一行的最后一项。没写 `project` 的调用第一行不变。
    - 写入与还原的回话（输出 6、13；eval 的 `edit`、`revert` 的结果文字）：无论写没写 `project`，成功与世界侧失败（例如找不到条目、`stale-read`）的回话行首都标“作品：<短名>｜”。漏写 `project` 的写入因此在回话里露出落到了哪本书，写入被拒时也看得出是哪本书拒的。取书失败（`no-project`、`unknown-project`、`project-unavailable`、调用已取消）没有落到哪本书，不标，文字自己说明了出在哪。
    - 标的是这次落到的作品的短名，模型写的是 id 时也一样；文字里没有项目 id；`details` 的结构不变，只有对话里 `canon_write` 的成功结果多一个 `project`（输出 11）。
30. **审批对象。** 输出 27 的四个工具与六个方法（读与写都有）在写了 `project` 时交出一个判定对象 `{kind: "project", value: <模型写的原字符串>}`，没写时不交判定对象。
    - 用户层与作品层的规则可以写 `{type: "subject", kind: "project", glob}` 按书匹配（[`agent.permissions`](../agent/permissions.md) 输入一节的 `subject` 匹配器）：字面比，短名与 id 写法不等价；拒绝规则在一切审批模式下先于别的步骤（[`agent.permissions`](../agent/permissions.md) 输出 1）。
    - `auto` 下交给审批模型的请求，这次调用的判定对象里含它（[`agent.permissions`](../agent/permissions.md) 输出 20）；没写 `project` 的调用没有这个对象。
    - 已知限制：它的值是模型写的字符串，而审批模型的输入里会话所属作品用全局地址表示；写了本书自己的短名时审批模型认不出是同一本，只会偏向转人工，不会因此放过。
31. **没有所属作品时 `project` 必填。** 会话没有所属作品时，输出 27 里带 `project` 的全部工具与方法（`canon_lookup`、`canon_tree`、`canon_read`、`canon_write` 与 eval 的 `canon` 对象的六个方法；plot 里带同样参数的工具与方法同样）声明里 `project` 必填、版本带 `+book`（[`agent.permissions`](../agent/permissions.md) 输出 29）：缺它的调用在批准之前得 `invalid-arguments`，用户不被问；有所属作品的会话里声明不变。
32. **写设定的结果行。** 写入成功后，对话里这次调用画成一行；展开后先是一句与审批卡同样写法的摘要（[`agent/conversation.md`](../agent/conversation.md) 输出 73），成功且新建了条目的再列出每个新条目的名字与种类（名字与种类取自参数，不向 canon 查；条目 id 取自 `details.ids`，对不上的不列）。窗口绑定的作品就是 `details.project` 那本、窗口里能执行命令时，名字是按钮，读屏名“打开条目 <名字>”，点了打开条目页（命令 `nbook.canon.open-entry`），名字过长时在按钮里省略、悬停写完整名字；窗口绑定的是别的书、没绑书、窗口里不能执行命令，或旧记录里没有 `details.project` 时只显示文字。成功、没有新建条目、有修订 id 且是同一本书时给“看这次修改”按钮，打开修订回执页（命令 `nbook.canon.open-receipt`）。被拒、出错、运行中与没有改动的调用只有摘要，没有条目与回执入口。已知限制：命令执行失败（条目页打不开）时没有提示。行标题与折叠行的写法见 [`agent/conversation.md`](../agent/conversation.md) 输出 71。
33. **对外部 Agent 开放。** 下列工具与方法声明 `external: true`（[`agent.contributions`](../agent/contributions.md) 输出 30、[`agent.external`](../agent/external.md)），外部 Agent 能经命令行调用：`canon_lookup`、`canon_tree`、`canon_read`、`canon_write`，以及 `canon` 对象的方法（含剧情插件追加的 `foreshadowing`、`secrets`、`goals`、`writeGoal`、`writeForeshadow`、`writeSecret`，输出 23f；`brief`、`viewpoint`、`checkRecord`、`runCheck`，输出 23h）。其余工具暂不开放。写类工具与方法承诺声明义务：同一个调用标识重发不重复写，写入按请求 id `agent:<会话 id>:<调用标识>` 提交，重发得到写入层的幂等回话（不新增修订）。`runCheck` 不发布修订，它的去重按输出 23h。外部会话绑了作品时，不写 `project` 落到那本作品；没有作品时（作用域是工作目录）带 `project` 的工具与方法要求写 `project`（输出 31），缺了在执行前被参数校验拒绝（`invalid-arguments`）；审批对象（输出 30）不适用于外部调用，外部调用不经用户的审批规则。

## 状态与转换

工具不存状态；每次调用取租约、调用、释放。

## 副作用与数据

写入是世界日志里的修订（[`canon.project`](project.md)），没有别的落点。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `no-project` | 会话不属于任何作品；且调用没写 `project` | 在作品里开会话；写 `project`，值是作品的短名，回话列出了已登记的 |
| `unknown-project` | 写的 `project` 对不上已登记的作品，或会话所属的作品已不在书架上 | 前一种照回话改写短名（只写短名，不带地址）；后一种告诉用户 |
| `project-unavailable` | 打不开作品、没有项目登记；不含 `unknown-project` | 告诉作者 |
| `world-format-outdated` | 作品的世界日志是旧格式，打不开（[`canon.project`](project.md) 输出 36） | 确认作品已关闭、备份过，把 `nbook migrate <作品目录>` 给作者，或作者要求时直接运行；转换后重新打开 |
| `bad-position` | `at` 写错了，或没有这一章 | 照回话改 |
| `position-invalid` | `at` 写的某一拍之前、之后：那一拍不存在、没有先后或不在所读的线视图里（[`canon.model`](model.md) 输出 44） | 换一拍，或先给它排先后 |
| `not-found`、`unknown-field`、`bad-edit` | 名字、字段或某一项写得不对 | 照回话改 |
| `bad-version`、`no-version`、`no-edits`、`too-large` | 参数不全或太多 | 照回话改 |
| 世界服务的失败码（`stale-read`、`version-conflict`、`validation-failed` 等） | 见 [`canon.revisions`](revisions.md) | 照回话改或重读 |
| `cursor-stale` | `canon.query` 一页页取的中途世界变了 | 重新 `query` |

## 边界与兼容

工具的名字与参数是给模型的公开接口；改参数的含义要升工具声明的 `version`。`project` 是新增的可选参数：不写的旧调用，读取结果与参数的含义不变，成功与世界侧失败的写入、还原回话行首多了作品标注（输出 29）；加它之后四个工具与六个方法的声明 `version` 各升一位，内核照常在下一轮给打开着的会话写“工具已变化”的提醒。

## 验收与 Smoke

1. **建、查、读、改。** 一次写入建“学院”和挂在它下面的“星瑕”（带别名与外观初值），按别名查得到；读出外观与版本串；带版本改外观与别名。改动记录里这次修订的写入者是这个会话的 Agent。
2. **读过之后作者改了。** Agent 读过以后，作者改了同一个条目的简介；Agent 带旧版本串的写入被拒，回话写出作者那次修订的标题，并提到 `canon_read`。
3. **两条回复同一个 callId。** 两次调用 `callId` 相同、`invocation` 不同，各写一条修订；同一个 `invocation` 重发返回第一次的修订。

4. **代码里批量改。** 主创的会话里一段 eval 代码先读 `docs://eval/canon.md`，用 `canon.edit` 建一个组织与它下面三个带数值初值的人物，`canon.query` 按种类读这批、带字段，按值挑出几个再 `canon.edit` 加别名；连着几次 `edit` 都带上一次交回的 `version`，不重读。代码里每次写入各问一次审批（已知限制），作者在树与条目页看得到结果，卡片里有代码的输出。
5. **写回同作者。** 第 2 章里剧情改过的字段，在缺省位置用 `canon.edit` 改：写回第 2 章那一笔，`wroteTo` 写出章与变更的文字；`at: "initial"` 时改的是初值；预览不发布。
6. **因果编排与轻决策**。在 eval 代码里先调 `canon.chapters()` 拿到卷章结构，用 `canon.writeChanges` 一次批建一条没讲的暗线拍（定了、已记账、`{edge: "start"}`）与第 2 章讲的一拍（细纲讲述，前因引用同批 `tmp:` id，不写先后：第一次讲到时由内核排在暗线拍之后）、同时建一条没有先后的设想与一条 `standalone: true` 的日常拍；调 `canon.changes({causal: "isolated"})` 确认日常拍不进孤立的拍；同一批 `writeChanges` 再建一条视角记录（`createRecord`，种类 `nbook.plot.perspective`）并让第 2 章那条细纲讲述的视角标注引用它的临时 id，`canon.records({kind: "nbook.plot.perspective"})` 读得到它，改动记录里这一批是一次修订；再写一条让后果早于前因的前因，整批拒收、`ToolCallError` 的码是 `validation-failed`、问题里有 `causal-inverted`；用 `canon.writeDecisions` 建一条带到期章的待定决策并提 `suggestion`，试图不带作者授权直接转 `decided` 抛 `ToolCallError`（码 `author-source-required`）；再调 `canon.writeGoal` / `canon.goals`、`canon.writeForeshadow` / `canon.foreshadowing`、`canon.writeSecret` / `canon.secrets` 验证剧情高阶读写端到端一致。
7. **没有所属作品的会话读写别的书。**不绑作品的会话（bot 的主对话）不写 `project` 调 `canon_lookup`，得 `invalid-arguments`（参数校验，输出 31），文字是参数校验的通用说明，不列已登记的作品（已知限制，见 [`agent/permissions.md`](../agent/permissions.md)）；写短名用 `canon_write` 建一个条目，再用项目 id 写法读到同一个条目；读取结果第一行以“作品：<短名>｜位置：”开头；那本书的改动记录里这次修订的写入者是这个会话的 Agent。
8. **绑着作品的会话指别的书。**绑甲书的会话：不写 `project` 读写甲书，读取第一行不带“作品：”；写乙书的短名，读写落在乙书，甲书的改动记录里没有；写甲书自己的短名与不写落点相同，只是读取第一行多了标注；`canon_tree`、`canon_lookup` 同样可以带 `project` 读别的书；写没登记的名字得 `unknown-project`；写 `project://` 或 `projects://x` 得同码与只写短名的提示。
9. **漏写 `project` 回落所属作品。**绑甲书的会话读乙书（写了 `project`）后，不写 `project` 写入：落在甲书，回话行首标的是甲书的短名。
10. **所属作品已不在书架上。**会话所属的作品不在登记表里：不写 `project` 的调用得 `unknown-project`，文字说所属作品已不在书架上、不叫模型改 `project`，不含那个项目 id；写另一本书的短名照常用。
11. **空串与非字符串。**`project: ""` 与 `project: 3` 在工具与 eval 的方法上都得 `invalid-arguments`，没有写入，也没有落到会话所属的作品。
12. **审批。**绑甲书的会话带 `project` 写乙书：`ask` 下审批请求的参数里有 `project`；`auto` 下发给审批模型的请求里判定对象是 `[{kind: "project", value: <乙书的短名>}]`，不带 `project` 的调用没有判定对象；用户层规则 `{tool: "nbook.canon.write", when: {type: "subject", kind: "project", glob: <乙书的短名>}, action: "deny"}` 让写乙书得 `rule-denied`，写甲书不受影响；乙书的 `.nbook/permissions.json` 里按工具名的拒绝规则不生效（已知限制，见 [`agent.permissions`](../agent/permissions.md) 输出 8）。
13. **子会话继承。**绑甲书的会话派出的子会话（有设定工具的 Profile）不写 `project` 读到甲书；不绑作品的会话派出的子会话得 `no-project`。
14. **eval 的 `canon` 对象带 `project`。**不绑作品的会话里 `canon.query`、`canon.edit` 带 `project` 读写那本书；写没登记的名字抛 `ToolCallError`，`details.code` 是 `unknown-project`。
15. **版本串不绑作品**（已知限制）。两本书构造成相同的世界版本号与读取输入摘要（两个版本串相等）时，拿甲书的版本串写乙书通过。
16. 不绑作品的会话：不写 `project` 调 `canon_write`、`canon_lookup` 与 eval 里的 `canon.edit`，都在批准之前得 `invalid-arguments`，没有审批卡；写上 `project` 后进入审批；绑作品的会话里这些声明与版本和现在一致。写入成功后 `details.project` 在；窗口绑定的是被写的那本书时新建的条目名可点，换成别的书时不可点；折叠行写“改了设定”，被拒的调用不计入；读到的值与现在相同、没有写入的调用标题写“设定没有改动”，折叠行不写“改了设定”。
17. 外部会话（命令行）调 `canon_write` 写一条设定、再 `canon_read` 读回：不写 `project` 得 `invalid-arguments`（同没有所属书的内部会话），写上后成功且修订来源是外部会话（调用号只在写入的请求 id 里）；同一调用号重发不新增修订；对外部调用，`canon_lookup`、`canon_tree`、`canon_read` 都能调到，未开放的工具得 `not-external-tool`。

Smoke：在应用里让写作助手“给星瑕加别名小瑕、把性格改成沉默”，看条目页与改动记录（真实模型的验收留到人物闭环）。

## 实现合同

本节只写 `project` 参数与取书（输出 27 到 30）。

- **公开入口**：`nbook/shared/book-ref` 的 `withBook`、`BOOK_PARAMETER`、`BookParameter`、`bookSubjects`（设定与剧情两个插件的 Agent 工具与 eval 方法共用）；canon 一侧是 `backend/agent-core.ts` 的 `withWorld`（在 `withBook` 之上建世界客户端并给结果标作品）、`backend/agent-tools.ts` 的 `canonAgentTools`、`backend/agent-object.ts` 的 `canonObjectMethods`。工具 id 与方法名见输出 3 到 6、15 起。
- **owner 与依赖方向**：`book-ref` 属 `packages/neuro-book` 的共享层（`src/shared/`），不依赖任何插件与 nb-harness；canon 与剧情插件的后端依赖它，它不依赖它们；跨插件只经 `shared/contracts.ts`。
- **关键不变量**：
  - 设定与剧情插件的后端源文件不自己读 `session.project`、不自己 `.acquire(`：取哪本书、失败码与文字、租约的取与放只在 `withBook`（`architecture.test.ts`“取书只经 book-ref”）。
  - 写了 `project` 却写错（空串、非字符串、地址）：`unknown-project`，不回落到会话所属的作品、不取租约（`book-ref.test.ts`输出 28 各组，`agent-books.test.ts`“project 写成空串或非字符串”）。
  - 租约在 run 成功、抛错、调用已取消三种情况下都释放且只释放一次（`book-ref.test.ts`“租约的释放与取消”）。
  - 作品标注按效果而不按调用点：读取只在写了 `project` 的成功结果上标；写入与还原无论写没写都标，成功与世界侧失败都标；取书失败不标；十处调用点逐个核对声明的效果（`agent-books.test.ts`“作品标注按效果”）。
  - 判定对象是模型写的原字符串，写了才交，短名与 id 写法不换算；四个工具与六个方法同一个实现，规则与审批模型看到的就是它（`agent-books.test.ts`“审批对象”，`agent-books-session.test.ts`“审批（验收 12）”与“经真实 eval 的 canon 对象”）。

## 证据

- 批准依据：开发者 2026-12-07 的决定（[w00043 t34](../../../.agents/works/w00043-neurobot/tasks/t34-cross-project-tools/README.md)：设定工具多一个可选参数“哪本书”，不动会话头，bot 主对话仍不绑作品；输出 27 到 30、验收 7 到 15）；[作者视角的世界引擎内核（第一版）](../../proposals/world-engine-kernel.md)第 9 节；w00039 Work README 决定表 2026-11-19（作者与 Agent 都能改设定）；2026-12-02（Agent 编辑设定以 eval 的对象为主、工具兜底；Agent 能给数写初值；位置与写回同作者）。23b、23c、23f、23g、读取位置的“某一拍之前、之后”与场景 6 另依据 [作者视角的世界引擎：剧情侧第二版](../../proposals/world-engine-plot-beats.md)（2026-12-16 接受）第五部分“接口”。
- 实现入口：[`shared/book-ref.ts`](../../../packages/neuro-book/src/shared/book-ref.ts)（取书、失败文字、租约、判定对象）、[`backend/agent-core.ts`](../../../packages/neuro-book/src/plugins/canon/backend/agent-core.ts)（`withWorld`、作品标注）、[`backend/agent-tools.ts`](../../../packages/neuro-book/src/plugins/canon/backend/agent-tools.ts)、[`backend/agent-object.ts`](../../../packages/neuro-book/src/plugins/canon/backend/agent-object.ts)、[`shared/agent-object-docs.ts`](../../../packages/neuro-book/src/plugins/canon/shared/agent-object-docs.ts)（`docs://eval/canon.md` 里 `project` 的说明）。
- 合同测试：[`book-ref.test.ts`](../../../packages/neuro-book/src/shared/book-ref.test.ts)（输出 27、28、30，租约）、[`agent-books.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-books.test.ts)（四个工具与六个方法的声明、落点、作品标注、审批对象、版本串）、[`agent-books-session.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-books-session.test.ts)（真实 `nbook.agent` 与 eval：验收 7 到 14）、[`agent-object.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-object.test.ts)、[`agent-tools.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-tools.test.ts)、[`architecture.test.ts`](../../../packages/neuro-book/src/architecture.test.ts)（取书只经 book-ref）、[`builtin-tools-project.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools-project.test.ts)（没有作品的会话用 `projects://` 地址）；输出 23h：[`plot.test.ts`](../../../packages/neuro-book/src/plugins/plot/plot.test.ts)（真实项目子进程与本机假模型端点：简报、视角的占位与找不到、体检的失败码、重发、过期、中止与取消）、[`agent-plot.test.ts`](../../../packages/neuro-book/src/plugins/plot/backend/agent-plot.test.ts)（视角句柄与租约的收口）、[`agent-external.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-external.test.ts)（对外开放的名单）。
- Smoke：不适用——真实模型的验收留到人物闭环（见“验收与 Smoke”的 Smoke 一段）；真实模型读写 eval 的对象见 [`canon-object.llm.test.ts`](../../../packages/neuro-book/src/plugins/canon/canon-object.llm.test.ts)（`test:llm`，没有带 `project` 的用例）。
