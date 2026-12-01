# t49 实施计划：组织、地点、物品、物种与境界，反查

第 2 稿（2026-12-01，按设计审查改；第 1 稿与两份审查的处理见 [evidences/design-review-triage.txt](evidences/design-review-triage.txt)）。

## Context

清单第三期（[component-catalog](../t10-setting-schema/component-catalog.md) 第三节第 7 到 9 组、第七节“按引用反查”）。开发者 2026-12-01 试过 t47 后说：“接下来直接推进 t49 这些。可以先不用我审查了。你直接把写小说中可能用到的一些版式给补充好吧。可以让 gemini 当顾问来审查和补充看看小说创作中还需要哪些。组件 UI UX 也可以让 gemini 审查。”所以本 Task 不出评审板、不等开发者确认计划；界面由 Gemini（omp `@designer`）当顾问，计划与实现照常请审查者审。改动开发者定过的东西（清单第九节、t47 的决定）的，不在本 Task 做，列进 README 交开发者。

Gemini 第 1 轮的取舍在 [README](README.md) 的“顾问意见的取舍”。

依据：[`canon/components.md`](../../../../../docs/specs/canon/components.md)（字段、预设、`kinds`、输出 18 引用）、[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（种类登记、输出 4、38、49、58）、[`canon/tags.md`](../../../../../docs/specs/canon/tags.md)（视图标签、输出 8、9）、[`canon/project.md`](../../../../../docs/specs/canon/project.md)（读取方法表）、[`canon/model.md`](../../../../../docs/specs/canon/model.md) 输出 38（加模块时存默认版式）。

## 技术选型

无新的通用问题。反查照内核已有的读取写法，“什么算引用”复用 `world/references.ts`；界面复用 `CharacterCard`、`CharacterView` 与 `ModuleList` 的做法。

## 关键设计

### `canon/shared/components.ts`：新类型

字段的 id 就是显示名。凡是带预设的类型都写 `instanceFields: true`（内核要求，registry.ts 的 `presets need instanceFields`）；`hint` 只写在文字字段上（同上，`hint applies to text`）；预设 id 不带括号。

- **组织** `nbook.canon.org`（命名空间 `org`，kinds [组织]）：性质（建议值 国家、门派、公司、帮派、学校、军队、秘密结社）、徽记（图片）、简介（hint“一句话：做什么的、图什么”）、首领（引用人物）、据点（引用地点）、成员（以人物为键的列表：职位）、存续（建议值 存续、潜伏、分裂、覆灭、解散）、现状（语义档）。字段照清单，只加了简介与存续。预设：规模、实力、公开程度、规矩。
- **地点** `nbook.canon.place`（`place`，kinds [地点]）：性质（建议值 国家或地区、城镇、建筑、房间、野外、秘境、星球或设施）、图片、风貌（`retold`，hint“看到、听到、闻到什么”）、归属（引用组织、人物）、现状（语义档）。预设：相对位置、进入条件、内部布局、特产、气候、旧称。
- **物品** `nbook.canon.item`（`item`，kinds [物品]）：性质（建议值 武器、装备、法宝、信物、文书、消耗品、载具、证物）、图片、样子（`retold`）、作用、持有者（引用人物、组织）、存放地（引用地点）、状态（语义档，hint“完好、封印、受损、已用完、已毁”）。“存放地”只在没人随身带着时填，这条规则写进 Spec 与 Agent 读得到的类型说明，字段上不能挂 hint（引用字段）。预设：余量（数）、使用条件、品阶、来历。
- **物种** `nbook.canon.species`（`species`，kinds [物种]）：类别（建议值 智慧种族、魔物、异兽、机械体）、图片、外貌（`retold`）、习性与能力、弱点、栖息地（引用地点）、族群现状（语义档）。
- **境界** `nbook.canon.realm`（`realm`，kinds [人物]，不带预设、不开实例字段）：体系、境界（普通文字，同技能的等级）、天赋、特性、瓶颈（语义档）。版式用通用字段表（`withDefaultLayout`）。
- 放宽适用的种类（只是提示）：数值 [人物、组织、地点、物品]，技能 [人物、物品、物种]，物品栏 [人物、组织]（两种都能“持有”物品，见反查），关系 [人物、组织]。

### 种类与模板（`shared/entry-kinds.ts`、`shared/components.ts`、`plot/plugin.ts`）

- 新种类“物种”加进 `ENTRY_KINDS` 与 `BUILTIN_ENTRY_KINDS`（图标 `i-lucide-paw-print`，order 4）；注释里“内置的四个种类”跟着改。
- 默认模块：组织 [组织]，地点 [地点]，物品 [物品]，物种 [物种]；人物不变。
- 模板：人物加“龙套”（人物）；组织“一般”（组织、关系）、“主要势力”（组织、关系；剧情插件追加 `know`）、“领地势力”（组织、关系、数值、物品栏）；地点“一般”（地点）、“据点”（地点、数值）；物品“一般”（物品）、“法宝装备”（物品、技能、数值）；物种“一般”（物种）、“魔物”（物种、技能）。
- 组织的“主要势力”模板 id 导出成常量（照 `PERSON_MAIN_PRESET`），剧情插件引它。

### 内核：反查读取 `referrers`（`nb-canon/src/service/service.ts`、`world/references.ts`）

`referrers({entry, via, detail?, position?, mode?}, cursor?, limit = 50)`：哪些条目在这个位置上经 `via` 指向 `entry`。

- `via`：一个字段地址（`<命名空间>.<字段>`），必须是登记的引用字段或以引用为键的列表（实例字段不算）；不是时失败 `invalid-input`（写明哪个地址）。一次只查一个地址：界面每块各自一个读取，块是定死的几种（见下）。
- 读哪条线、哪个位置照 `entry` 读取（按 `mode` 取线；不照抄 `findEntries` 写死的实际模式）。目标条目不存在或已删除：失败 `not-found`。
- 逐条目（跳过删除的、这个位置上尚未出场的，筛在分页之前）取这个位置上算出来的那个字段的值，用 `references.ts` 导出的“按字段声明与值列引用”的函数（就是 `fieldReferences`，发布时列修订 `refs` 的同一份）看有没有指向目标。
- 每项：条目 id、这个位置上的名字、种类。`detail` 是同一条目上一个文字字段的地址：给出它在这个位置上的值（不是文字或没有值时不给，超过 200 字截断）。
- 排序按树序（同 `findEntries`）；分页游标同 `#page`。带视图令牌的照 `findEntries` 一律拒。
- 合同（`shared/contracts.ts`）、远端（`backend/remote.ts`）加一条；窗口读取层把它加进 `ListMethod`（`shared/reads.ts`），随版本与位置重读、按已读条数翻回来。
- 成本（后端审查实测：一千条目、三千变更、负载 19 时一次 22 到 87 毫秒，按计划模式第一次 116 毫秒，读取是同步的）：一页至多两块，先不加索引；量法写进 nb-canon 的用例（一千条目），数字记进 Task。

### 界面：资料卡（泛化 `CharacterView` 与 `CharacterCard`）

- `CharacterView` 收一个 `shape`（照 `ModuleListView` 的做法，人物、组织、地点、物品、物种各一份，放 `web/components/groups/facts-shapes.ts`）：短资料的字段、“现在”的那一项、图从哪来（人物：形象模块的立绘；其它：本模块的图片字段）、图的比例（人物竖 3:4；徽记、物品、物种方；地点横 4:3）。人物以外的不经形象交接；加一项、改名、去掉、确认对话框这段原样共用，不复制。
- 成段文字（风貌、样子、作用、习性与能力、弱点、简介）照人物的做法放进默认版式（小标题加 `<V of=… />`），卡里只画图、短资料与“现在”那一项；作者能删能挪。
- “现在”那一项的提示读字段声明的 `hint`，没有时用人物那句（人物页文案不变）。
- 图那一格：本模块的图用单独的状态（`own`：有图 / 没有图 / 读不出 / 这一格不画），与形象的六种分开。有图时点图在这一格上原地改（同 `LookCard` 的立绘：`editor` 插槽、锚点、悬停写“换一张”）；没有图时只是短资料末尾一个小的“添加图片”按钮，不占大格；写不了时不可用、悬停写原因。人物页的图格状态、文案、禁用规则一律不变。
- 卡根上加 `data-facts-card='<命名空间>'`；`data-character-card` 只留给人物。
- 视图标签：`OrgFacts`、`PlaceFacts`、`ItemFacts`、`SpeciesFacts`，各绑自己的模块（`component`），`moduleTagView` 带 `shape`。

### 界面：成员与反查块

- 组织的“成员”是以人物为键的列表：照 t47 的 `ModuleList` 加一份形状（`MODULE_LISTS.members`：名字是链接、后面是职位；“添加成员”选人物），视图标签 `Members`（component 组织）。
- 反查块是几个绑定在各自模块上的视图标签（每个都写 `component`，所以拿得到模块的读写入口，不另造特殊标签；`via` 写死在声明里，不是属性）：
  - `Territory`（组织）：经 `place.归属`；
  - `PeopleHere`（地点）：经 `character.现在在哪`，副信息 `character.身份`；
  - `ItemsHere`（地点）：经 `item.存放地`；
  - `HeldItems`（物品栏）：经 `item.持有者`。
- `ComponentViewContext` 加 `referrers?(via, detail?)`（可选；宿主 `EntryPageHost` 给，按这个条目、所在位置与模式经窗口读取层 `list` 读，返回 `PagedState`）；只读入口 `readOnlyContextFor` 也给（读取不受写入限制）。
- 展示层 `ReferrerList.vue`（先写同名 `.md`）：一行一项，名字是链接（打开那个条目），后面是副信息；四态：读到之前（占位行，高度与一行相同）、空（一行淡色“还没有”）、失败（原因加“重试”）、有更多（“显示更多”，在途时不可用）。换位置期间旧行留着到新的读到（输出 26）。行的出入照 `ModuleList` 的动效。绑定层 `ReferrersView.vue` 照 `ModuleListView` 用 `shape`。
- 给模型的文字（标签声明的 `describe`）：静态写“成员”“地盘（地点的‘归属’指向它的）”这类说明；Agent 读条目时看不到反查出来的名字（见“不做”）。
- 默认版式：
  - 组织：`<OrgFacts />`，“简介”，“成员”`<Members />`，“地盘”`<Territory />`；
  - 地点：`<PlaceFacts />`，“风貌”，“在这里的人”`<PeopleHere />`，“放在这里的东西”`<ItemsHere />`；
  - 物品：`<ItemFacts />`，“样子”，“作用”；
  - 物种：`<SpeciesFacts />`，“外貌”，“习性与能力”，“弱点”；
  - 物品栏：`<Inventory />` 后加“持有的物品”`<HeldItems />`。只对之后新加的物品栏生效（model.md 输出 38：加模块时存下当时的默认版式），已有的用“恢复默认版式”拿到。

### 样本（`server/dev/xingxia-modules.ts`，同一次修订）

模块一层给已有条目加模块并填几项（名字经 `nameIndex` 找）：魔法少女部（暂名）加组织（性质、简介、成员：星瑕“前成员”）；对策委员会、联邦加组织；蓝星、星家加地点（星家“归属”星瑕）；魔偶、《如何做个好哥哥》加物品（书的“存放地”空着、“持有者”空着：书已经在数值的“物品”里，基础数据第 20 章的补丁写的是那里，不再记第二处；魔偶“存放地”星家）。星瑕、星瑾的“现在在哪”写星家（基础数据里是空的）。另加一个物种条目“精灵（物种）”与星瑕的境界。所有写入仍在 `writeModuleSample` 的那一次发布里（`xingxia.test` 断言修订数加一）。

## Spec 与文档改动

- `canon/author-ui.md`：输入一节的内置种类与模板改写；新增输出 59（组织、地点、物品、物种的分页与资料卡）、输出 60（成员与反查块）；都标 planned。
- `canon/tags.md` 输出 9：加四个资料卡、`Members` 与四个反查块。
- `canon/project.md`：读取方法表加 `referrers`（planned）。
- `canon/components.md`：无。

## 切片

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 声明与样本 | 五个类型、kinds 放宽、种类与模板、剧情追加；样本一层 | 声明经 `buildRegistry` 没有诊断的单测；canon 后端测试、`entry-kinds.dom.test.ts`、`entries-view.dom.test.ts`、`NewEntryDialog.dom.test.ts`、`ComponentChecklist.dom.test.ts`、`xingxia.test.ts`、`typecheck` |
| S2 反查读取 | 内核 `referrers`、合同、远端、读取层 `ListMethod` | nb-canon 服务新用例、canon 后端测试 |
| S3 资料卡 | `CharacterView`/`CharacterCard` 泛化、四个资料卡标签、默认版式、Lab 场景（含英文与 390 宽） | `CharacterCard.dom.test.ts`（人物原样过加新状态）、`entry-page.dom.test.ts` 新组、Lab 挂载、`typecheck`；开发服务上点 |
| S4 成员与反查块 | `Members`、`ReferrerList` 与四个反查标签、宿主的 `referrers` | `ReferrerList.dom.test.ts`、`entry-page.dom.test.ts` 新组；开发服务上点 |
| S5 收口 | e2e、实现审查、Gemini 看界面、合入、晋升核对 | 见“验证” |

## 验收映射

- author-ui 输出 59 → `entry-page.dom.test.ts` 新组“组织、地点、物品、物种的分页”、`CharacterCard.dom.test.ts` 本模块的图（含写不了时不可用）、e2e `canon-world-kinds.e2e.ts`
- author-ui 输出 60 → `ReferrerList.dom.test.ts`（四态、显示更多、换位置不闪）、`entry-page.dom.test.ts`（成员加一项、反查跟着发布与位置变、计划模式）、e2e 同上
- 人物页回归 → `CharacterCard.dom.test.ts` 原有用例、`entry-page.dom.test.ts` 立绘一组、e2e `canon-character.e2e.ts`
- 种类与模板 → `entry-kinds.dom.test.ts`、`NewEntryDialog.dom.test.ts`
- project.md `referrers` → nb-canon `service` 新用例：引用字段、键控列表、列表元素里的引用子字段、`via` 不合法、目标删除或不存在、尚未出场的不占页、`detail`、按计划模式、分页、视图令牌
- tags.md 输出 9 → `canon.test.ts` 的标签清单

## 验证

- 起点上的基线（S1 前，负载降下来后）：`canon-modules`、`canon-character`、`canon-author`、`canon-write`、`canon-layouts`、`canon-tags`。
- 合入前 e2e：上面六个加新文件 `canon-world-kinds.e2e.ts`。
- 实施中改了哪片只重跑那片的测试。每片界面做完在开发服务上点一遍（不留到收口）。

## 测试分工

e2e 交 Sonnet 子代理（自己的 worktree），S3 合进来后派第一段，S4 合进来后派第二段跑与修。约定的属性（定位器一律以块的根开头）：

- 资料卡：根 `data-facts-card='<命名空间>'`，每行 `data-fact='<字段>'`，值按钮 `data-edit='<命名空间>.<字段>'`，图格 `data-own-image='<状态>'`（`image`、`empty`、`unreadable`），“添加图片” `data-add-image`。
- 成员：沿用 `ModuleList` 的（根 `data-module-list='members'`）。
- 反查块：根 `data-referrers='<标签名>'` 与 `data-referrers-state='loading|ready|failed'`，每行 `data-referrer='<条目 id>'`，名字按钮 `data-open-entry='<条目 id>'`，副信息 `data-referrer-detail`，空态 `data-referrers-empty`，重试 `data-referrers-retry`，“显示更多” `data-referrers-more`。

## 不做与风险

不做（见 README 的取舍表，“交开发者”的几条等开发者定）：作品级的“各种类默认带哪些模块”（Agent 工具在服务端读不到项目层设置，新建对话框的写法边界多；有了组织、地点、物品的模板，先不做）、Agent 读条目时列反查出的名字、反查块里原地写（添加、移交）、物品栏一项升级为物品条目、“事件”与时间线、下级地点与下属组织的汇总（“在这里的人”只列“现在在哪”正好是这里的）。

风险：
- `CharacterView` 泛化后人物页的行为与文案不能变：人物的 dom 测试与 e2e 原样要过，基线先跑。
- 反查是同步扫描，会占单写者队列几十毫秒；开着几个带反查块的页面时每次世界变了各扫一遍。数字记进 Task，条目多时再加索引。
- 已有的物品栏实例不带“持有的物品”（已知限制，写进 Spec）。
