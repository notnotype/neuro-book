# t49 实施计划：组织、地点、物品、物种与境界，反查，作品级的默认模块

## Context

清单第三期（[component-catalog](../t10-setting-schema/component-catalog.md) 第三节第 7 到 9 组、第六节第 3 条、第七节“按引用反查”）。开发者 2026-12-01 试过 t47 后说：“接下来直接推进 t49 这些。可以先不用我审查了。你直接把写小说中可能用到的一些版式给补充好吧。可以让 gemini 当顾问来审查和补充看看小说创作中还需要哪些。组件 UI UX 也可以让 gemini 审查。”所以本 Task 不出评审板、不等开发者确认计划；界面由 Gemini（omp `@designer`）当顾问，实现与计划照常请审查者审。

Gemini 第 1 轮报告（本地 `.local/agent/works/w00039-novel-writing-plugins/tasks/t49-components-phase-3/reports/designer-r1/report.md`，要点抄在 [README](README.md) 的“顾问意见的取舍”）。采用的、不做的与要交开发者看的，都写在 README 那张表里；本计划只写采用的。

依据：[`canon/components.md`](../../../../../docs/specs/canon/components.md)（字段、预设、`kinds`）、[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（种类登记、输出 4、38、49、58）、[`canon/tags.md`](../../../../../docs/specs/canon/tags.md)（视图标签、输出 9）、[`canon/project.md`](../../../../../docs/specs/canon/project.md)（读取方法表）、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md) 输出 7（Agent 新建用种类的默认）。

## 技术选型

无新的通用问题。反查照内核已有的 `findEntries` 写法（逐条目按位置算、分页游标）；作品级设置用已有的 `defineSettings`（项目层）；界面复用 `CharacterCard` 与 `ModuleList` 的画法。

## 关键设计

### `canon/shared/components.ts`：新类型

字段的 id 就是显示名。“随剧情常变”的引用与状态照清单；`retold` 与 `hint` 照人物的写法。

- **组织** `nbook.canon.org`（命名空间 `org`，`instanceFields`，kinds [组织]）：性质（文字，建议值 国家、门派、公司、帮派、学校、军队、秘密结社）、徽记（图片）、简介（文字，hint“一句话：做什么的、图什么”）、首领（引用人物）、总部（引用地点）、存续（文字，建议值 存续、潜伏、分裂、覆灭、解散）、现状（文字，语义档）。不设“成员”：成员是人物的“所属”反查出来的（一件事只记在一处）；地盘是地点的“归属”反查出来的。预设：规模、实力、公开程度、规矩、别名。
- **地点** `nbook.canon.place`（`place`，kinds [地点]）：性质（建议值 国家或地区、城镇、建筑、房间、野外、秘境、星球或设施）、图片、风貌（文字，`retold`，hint“看到、听到、闻到什么”）、归属（引用组织、人物）、现状（语义档）。上下级用条目树。预设：相对位置、进入条件、内部布局、特产、气候、旧称。
- **物品** `nbook.canon.item`（`item`，kinds [物品]）：性质（建议值 武器、装备、法宝、信物、文书、消耗品、载具、证物）、图片、样子（`retold`）、作用、持有者（引用人物、组织）、存放地（引用地点，hint“没人随身带着时才填：藏在、寄放在、丢在哪”）、状态（语义档，hint“完好、封印、受损、已用完、已毁”）。预设：余量（数）、使用条件、品阶、来历。
- **物种** `nbook.canon.species`（`species`，kinds [物种]）：类别（建议值 智慧种族、魔物、异兽、机械体）、图片、外貌（`retold`）、习性与能力、弱点、栖息地（引用地点）、族群现状（语义档）。
- **境界** `nbook.canon.realm`（`realm`，kinds [人物]）：体系、境界（普通文字，理由同技能的等级）、天赋、特性、瓶颈（语义档）。版式用通用字段表（`withDefaultLayout`），不写专门界面。
- 放宽适用的种类（只是提示）：数值 [人物、组织、地点、物品]，技能 [人物、物品、物种]，物品栏 [人物、组织、地点]，关系 [人物、组织]。

### `canon/shared/components.ts`：种类与模板

- 新种类“物种”加进 `ENTRY_KINDS`（`shared/entry-kinds.ts`）与 `BUILTIN_ENTRY_KINDS`（图标 `i-lucide-paw-print`，order 4）。
- 默认模块：组织 [组织]，地点 [地点]，物品 [物品]，物种 [物种]；人物不变。
- 模板：
  - 人物加“龙套”（人物）；“基本”“主要角色”不变（开发者 12-01 定的）。
  - 组织：“一般”（组织、关系），“主要势力”（组织、关系；剧情插件追加“知道什么”），“领地势力”（组织、关系、数值、物品栏）。
  - 地点：“一般”（地点），“据点”（地点、数值、物品栏）。
  - 物品：“一般”（物品），“法宝装备”（物品、技能、数值）。
- 剧情插件（`plot/plugin.ts`）往组织的“主要势力”追加 `know`（它的 kinds 本来就含组织）。

### `nb-canon/src/service/service.ts`：反查读取 `referrers`

`referrers({entry, via?, position?, mode?}, cursor?, limit = 50)`：哪些条目在这个位置上指向这个条目。逐条目（不含删除的）按位置与模式算（`findEntries` 写死了实际模式，这里不照抄），看各模块算出来的字段值里的引用。“什么算引用”复用 `world/references.ts` 的 `fieldReferences`（引用字段、以引用为键的列表的元素、列表元素里的引用子字段；发布时列修订的 `refs` 用的同一份），导出一个按字段声明与值列引用的函数给它用，不另写一份遍历。`via` 是字段地址（`<命名空间>.<字段>`）的列表，给了只看这几处。每项：条目 id、这个位置上的名字、种类、出场了没有、经由的地址；可选 `detail`（同一条目上一个文字字段的地址，给出它在这个位置上的值，界面画“身份”这类副信息）。排序按树序（同 `findEntries`）；分页游标同 `#page`。不带视图令牌以外的限制与 `findEntries` 同（带视图令牌一律拒）。canon 的合同（`shared/contracts.ts`）、远端（`backend/remote.ts`）、窗口读取层照 `findEntries` 加一条。

不变量：只读；同一位置上结果与 `entry` 读取一致（同一个 engine）；按计划模式照 `mode`。

### `canon/web`：`ComponentViewContext.referrers` 与两种视图标签

- `component-views.ts` 加 `referrers(via: string, detail?: string): PagedReadState`：宿主（`EntryPageHost`）按这个条目、所在位置与模式经窗口读取层读，版本、位置变了重读。
- 视图标签 `Facts` 一类（`OrgFacts`、`PlaceFacts`、`ItemFacts`、`SpeciesFacts`）：`moduleTagView` 带形状（哪个字段是图、哪几项是短资料、哪项是“现在”的状态、哪几段是成段文字），绑定层 `FactsView.vue` 照 `CharacterView` 把 `context` 折成 `CharacterCard` 的属性。图在本模块里：没有图时“添加图片”直接打开选图（不经形象）。自己加的项（预设与自己写的）照人物进短资料，所以加了就看得见。`CharacterCard` 的文案里“立绘”“添加立绘”改由属性给（缺省仍是立绘）。
- 视图标签 `Referrers`（属性 `via` 必填、`detail` 可选）：绑定层 `ReferrersView.vue`、展示层 `ReferrerList.vue`：一行一项，名字是链接（打开那个条目），后面是 `detail` 的值；空着写“还没有”；多于一页“显示更多”。没出场的（这个位置上尚未出场）不列。
- 给模型的文字（标签声明的 `describe`）：`OrgFacts` 等照 `PersonFacts` 写成“这一组的短资料与现在的状态”；`Referrers` 写“指向这个条目的<条目>：名字列表”，Agent 读条目时看得到成员与地盘（渲染给 Agent 时按同一个反查读取展开成名字）。
- 默认版式：
  - 组织：`<OrgFacts />`，“成员”`<Referrers via="character.所属" detail="character.身份" />`，“地盘”`<Referrers via="place.归属" />`。
  - 地点：`<PlaceFacts />`，“在这里的人”`<Referrers via="character.现在在哪" />`，“放在这里的东西”`<Referrers via="item.存放地" />`。
  - 物品：`<ItemFacts />`；物种：`<SpeciesFacts />`。
  - 物品栏（人物）：`<Inventory />` 后加“持有的物品”`<Referrers via="item.持有者" />`（重要物品是条目，人物这边查出来列）。

### 作品级的默认模块

- `shared/settings.ts` 加项目层设置 `kindComponents`（`Record<种类, 类型 id[]>`，缺省 `{}`）：写了某个种类时，新建这个种类的条目默认带这几组，替代登记的默认；写到不可用的类型当作没写。
- 读的两处：新建对话框的缺省勾选（`entries-view.ts` 的 `kindDefaults`），Agent 新建（`backend/agent-tools.ts` 的 `defaultComponents`）。并起来的函数放 `shared/entry-kinds.ts`（`defaultComponents` 多收一个作品级的表）。
- 改的入口：新建对话框里勾选和这个种类的缺省不同时，下面出“以后新建‘组织’都这样勾”（复选），勾着创建时一并写设置；设置页里这一项是原样的 JSON（高级）。模板不受它影响（模板是有名字的另一套勾法）。

### 样本（`server/dev/xingxia-modules.ts`）

在模块一层（`options.modules`）给已有的组织（魔法少女部（暂名）、对策委员会、联邦）、地点（蓝星、星家）、物品（魔偶、《如何做个好哥哥》）加上对应模块并填几项：书的“持有者”写星瑕、“存放地”空着，魔偶的“存放地”写星家；魔法少女部的“总部”空着、“上级”关系不另记。基础数据里人物的“所属”“现在在哪”都是空的，这一层给星瑕写“所属”魔法少女部、“现在在哪”星家，星瑾“现在在哪”星家，组织与地点页的反查才有内容。另加一个物种条目（“精灵（物种）”）与星瑕的境界（开发者 11-29：新功能的样例都加进这一本）。名字经 `nameIndex` 找，不写原型 id。

## Spec 与文档改动

- `canon/components.md`：无（字段与预设的规则不变）。
- `canon/author-ui.md`：输入一节的内置种类与模板改写；新增输出 59（组织、地点、物品、物种的分页与资料卡）、输出 60（反查列表）、输出 61（作品级的默认模块与新建对话框的那个复选）；都标 planned。
- `canon/tags.md` 输出 9：加 `OrgFacts` 等四个与 `Referrers`。
- `canon/project.md`：读取方法表加 `referrers`（planned）。
- `canon/agent-tools.md` 输出 7：Agent 新建先看作品级的表。

## 切片

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 声明与样本 | 五个类型、kinds 放宽、种类与模板、剧情追加；样本一层 | nb-canon 不动；canon 后端测试、`entry-kinds.dom.test.ts`、`xingxia.test.ts`、`typecheck` |
| S2 反查读取 | 内核 `referrers`、合同、远端、窗口读取层 | nb-canon 服务测试（新用例）、canon 后端测试 |
| S3 界面 | `FactsView`、`Referrers` 两类标签、`CharacterCard` 文案属性、默认版式、Lab 场景 | 组件 dom 测试、`entry-page.dom.test.ts` 新组、Lab 挂载检查、`typecheck` |
| S4 作品级默认 | 设置、两处读、新建对话框的复选 | `NewEntryDialog`、`entries-view`、`agent-tools` 的测试 |
| S5 收口 | e2e、实现审查、Gemini 看界面、开发服务点一遍、合入、晋升核对 | 见“验证” |

## 验收映射

- author-ui 输出 59 → `entry-page.dom.test.ts` 新组“组织、地点、物品、物种的分页”、`FactsView` 与 `CharacterCard` 的 dom 测试、e2e `canon-world-kinds.e2e.ts`
- author-ui 输出 60 → `ReferrerList.dom.test.ts`、`entry-page.dom.test.ts` 新组、e2e 同上
- author-ui 输出 61 → `NewEntryDialog.dom.test.ts`、`entry-kinds` 的单测、`agent-tools` 测试
- project.md `referrers` → nb-canon `service` 新用例（引用字段、键控列表、`via` 过滤、`detail`、删除与未出场、位置与模式、分页）
- tags.md 输出 9 → `canon.test.ts` 的标签清单

## S1 开工前要搜的

组织、地点、物品有了默认模块、标签多了“组织”“地点”“物品”，会碰到原来的断言：搜 agent-tools 新建、`NewEntryDialog`、`ComponentChecklist`（kinds 放宽后“适用于”分组变了）的测试，e2e 与 dom 测试里按文字定位的“物品”“地点”“组织”；搜测试插件里用到的命名空间 `org`、`place`、`item`、`species`、`realm`（t47 的 `bag` 撞名）。受影响的 e2e 文件加进基线。

## 验证

- 合入前 e2e：新文件 `canon-world-kinds.e2e.ts`、`canon-modules.e2e.ts`、`canon-author.e2e.ts`（新建对话框）、`canon-layouts.e2e.ts`（默认版式）；基线先在起点上跑一遍。
- 实施中改了哪片只重跑那片的测试。
- 开发服务上带样例点一遍组织、地点、物品页与新建对话框。
- 未验证：物种与境界没有样本，只有 dom 测试。

## 测试分工

e2e 交 Sonnet 子代理（自己的 worktree），S1 合进来后派第一段，S3 合进来后派第二段跑与修。约定的属性：

- 资料卡沿用 `CharacterCard` 的：`data-card-facts`、`data-edit='<命名空间>.<字段>'`、`data-portrait`（图那一格）。
- 反查列表：根 `data-referrers='<via>'`，每行 `data-referrer='<条目 id>'`，名字按钮 `data-open-entry='<条目 id>'`，副信息 `data-referrer-detail`，空态 `data-referrers-empty`，“显示更多” `data-referrers-more`。
- 新建对话框的复选：`data-kind-default`。

## 不做与风险

- 不做“事件”与时间线、反查列表里的原地写入（添加成员、移交物品）、物品栏升级为物品条目、人物的“所属”改成多值、“现在的状态”改成多条状态项：见 README 的取舍表。
- 风险：反查每次逐条目算，条目多时慢；与 `findEntries` 同一量级，先不加索引，测量放 S2 的用例里（一千个条目一次读取的时间记进 Task）。
- 风险：`CharacterCard` 改成给多种模块用，人物页的文案与行为不能变：人物的 dom 测试与 e2e 原样要过。
