# t08 实施计划：模块分页改成作者能改的版式

## Context

开发者 11-26、11-27 定：模块分页改成作者能改的版式，模块只在加到条目上时填进字段与版式，之后归条目自己。11-29 排在 t06 之后、w00039 t47 之前，以后的新模块直接做成“登记的标签加默认版式”。11-30 在会话里定了四条（[README 的决定表](README.md#决定)）：
1. 版式里的值摆在自己模块的分页里能就地改，摆进主文字或别的模块时只读；
2. 版式不随剧情变；
3. 版式能读本条目所有模块的字段；
4. AI 视图随 t07 做。

第 1 轮评审板选了乙：人物的默认版式是 `<PersonFacts />` 加三段“小标题加 `<V />`”。“直接修”一表照做。

依据：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（输出 9、10、12、49 到 51、54）、[`canon/tags.md`](../../../../../docs/specs/canon/tags.md)、[`canon/components.md`](../../../../../docs/specs/canon/components.md)、[`canon/model.md`](../../../../../docs/specs/canon/model.md)、[`canon/rendering.md`](../../../../../docs/specs/canon/rendering.md) 输出 16。

工作方式：在 Work 分支 `feat/w00055-entry-rich-text` 上做。主会话写业务与纯逻辑单测，e2e 交 Sonnet 子代理（见“测试分工”）。

## 技术选型

无新的通用问题。复用现成的部件：
- 渲染：内核按块绑定的作者渲染（`renderBlockForAuthor`，不做写入检查）与切块（`splitBlocks`）；编辑时的预览用 `renderSourceForAuthor`；
- 写入检查：块级检查 `blockProblem`（带基线）；
- 编辑：主文字的富文本编辑器 `EntryTextEditor`、冲突对话框 `TextConflictDialog`；
- 就地改：`context.FieldEditor`。

## 关键设计

### 数据：版式存在模块实例上（`packages/nb-canon/src/core/schema.ts`、`world/entry-edits.ts`、`world/world.ts`）

- **存哪里**：`NamespaceDataSchema` 加 `layout?: string`。它只在初值里，剧情变更改不了；也不是字段，不进字段地址表，所以不会和叫 `layout` 的字段撞名。两份严格 schema 都要改：
  - `NamespaceDataSchema`；
  - `ComponentDeclaration` 的 schema（`core/schema.ts` 与 `components/registry.ts`）。
- **类型的声明**：`ComponentDeclaration` 加三项。宿主把声明交给世界之前，给没写 `layout` 的类型补上 `<Fields module="<命名空间>" />`（`backend/world-host.ts` 的 `setComponents`），所以内核看到的每个类型都有默认版式，内核本身不认识 `Fields`。
  - `layout?: string`：默认版式；
  - `icon?: string`：分页图标，原来在 `canon.component-views` 的声明里；
  - 字段声明（`FieldDeclarationCore`）加 `hint?: string`：空着时的提示。内置人物的提示从界面文案搬进声明，`CharacterView` 改读声明。
- **三种状态**（model.md 写明）：
  - 存了：照存下的画。
  - 没存（t08 以前加的模块）：照类型此刻的默认画，跟着插件升级变（开发者 11-30 定）。
  - 读取结果给 `isDefault`：没存，或存下的与类型此刻的默认相同。由内核比对，只给界面当提示用。
- **填进去**：新建的命名空间都经 `namespaceData`。在那里填类型此刻的 `layout`，所以加模块（`case "component"` 的 add）与新建条目时带的模块（`create` 的 `buildEntry`）都有。去掉后再加回不改原来的版式。
- **写入 `{op: "layout", entry, namespace, source: string | null}`**（revisions.md 输出 25 的操作表补一行）：
  - `source` 是作者写的版式；`null` 表示恢复默认，写进类型此刻默认版式的副本，同 11-27 的“之后归条目自己”。
  - 地址记作 `$component.<类型 id>.layout`，和加、去模块的 `$component.<类型 id>` 同一前缀，所以同一批里去掉模块与写它的版式判为重叠。
  - 失败码：
    - 条目已删除：`field-unavailable`，同加块；
    - 模块不在条目上或已去掉：`element-missing`，同 `fieldAdd`（S1、S2 实现审查后定，不另开新码）；
    - 命名空间只读（版本对不上、类型不在）：沿用 `component-version-unsupported`、`component-unknown`；
    - `intent: "story"`：`op-not-in-intent`，版式没有剧情变化。
  - 同一批里新加的模块要改版式，下一批再写：`created-in-batch`，同 `fieldAdd`（实现审查后定；新加的模块已经带着默认版式）。
  - 不做读回核对：版式不进地址表，写下的就是这一项给的规范写法。问题对回第几项：这个模块（`init.data.<命名空间>`）下的问题都对回这一项。
  - 并发只靠 `baseVersion`，读取戳另见“读取输入”一条。
- **写入检查**放在 `validate`，凡是 `init.data.<ns>.layout` 变了都查，所以原样的 `puts` 也经过（还原修订是补偿写入，不经 `validate`，同主文字）：
  - 规范写法：同主文字，rendering.md 输出 18，存下的都是规范写法。
  - 切块：按 `splitBlocks` 切成块，每块走 `blockProblem`；只查新写的块，与改之前的版式、类型此刻的默认版式里某一块逐字相同的不查（插件默认里写坏的块不挡作者改别处）。
  - `puts` 原样写对象时同样规范化；超过上限的先拒收、不解析。
  - 基线：这个条目各模块存下的版式加各类型此刻的默认版式里出现过的标签。这样版式里原样留着的、停用插件的标签照样能存，同主文字输出 19。
  - 从类型复制默认版式（加模块、新建条目、`source: null`）不做标签检查：作者没写过这段文字，不能因为它被拒。
  - 长度：整段不超过 `RENDER_SOURCE_MAX`。
- **修订“带来的变化”**：只改版式的修订另记一类 `impact.layouts: {entry, namespace}[]`，不进字段的 `values`、不存整段原文（revisions.md 写明）。
- **读取输入**：model.md 输出 36 的登记部分，每个类型从 `[id, version]` 改成 `[id, version, digest(layout)]`（`service/reads.ts` 的 `declarationsInput`），所以默认版式变了，读取戳也变。

### 渲染：单独一个读取（`render/entry.ts`、`service/service.ts`、`canon/shared/contracts.ts`）

- **新的读取方法** `layout({entry, namespace, position, mode})`，不进条目读取 `entry`，所以 Agent 工具读到的不变（t07 再定）。
  - 返回 `{source, isDefault, blocks: AuthorBlock[]}`。
  - 命名空间不在、已去掉、所选位置上还没启用、条目已删除时，返回“不可用”加原因。
- **块**：
  - 按 `splitBlocks` 切成块，id 是 `l1`、`l2`……；
  - 每块按 `renderBlockForAuthor` 只做绑定：没登记的标签是“需要插件”，对不上声明的是带警示的项，读不出结构的那一块是出错块，其余照常画；
  - 版式里的 `<V>` 照主文字取值，能读本条目所有模块（决定 3）。
- **大小**：一段版式不超过 `RENDER_SOURCE_MAX`，渲染结果照主文字的预算算，一次只读一个模块。
- **编辑时的预览**：用 `renderSource`（`renderSourceForAuthor`），过不了写入检查的整段给出错块，同主文字的编辑。

### 视图标签（`canon/shared/tags.ts`、`nb-canon/src/components/tags.ts`、`web/tag-kit.ts`）

- **声明**：`canon.tags` 的声明加两项。登记时校验，不合整条不登记、写诊断（tags.md 输出 1）：
  - `component?: string`：这个标签是哪个模块类型的视图。要求：
    - 类型 id 以登记它的插件 id 开头，只有类型的主人能给它做视图，同原来 `canon.component-views` 的 `idPrefix: "plugin"`；
    - `display` 必须是 `"block"`；
    - 不写 `reads`：视图读的是整个模块。
  - `uses?: string[]`：它还会读同一条目上的哪些模块，原来在 `canon.component-views` 的声明里。
  - 这一条推翻了 tags.md 的“不承诺：通配”，只放开给视图标签，Spec 里写成例外。
- **context**：界面收到的属性（`TagViewProps`）加 `context?: ComponentViewContext`。
  - 在自己模块的分页里：给可写的 `contextFor(namespace)`。
  - 在主文字、别的模块的分页里：给另一个对象 `readOnlyContextFor(namespace)`。它不带任何写入成员：没有 `record`、`list*`、`field*`、`addComponent`；`FieldTable` 是只读的那一版；没有 `FieldEditor`。`blocked` 写“去‘某某’分页改”。不靠界面看 `blocked` 自觉不写。
  - 条目上没有这个模块时不给 context，界面画“没有这个模块”。
  - 内置视图里 `const context = props.context` 只取一次的，改成每次读 props，context 从没有变成有时跟着换。
- **出错兜底**：视图标签没交界面、加载失败、渲染出错时，块里写原因（t06 的“没交界面”“界面出错了”）。在它自己的模块分页里，原因下面再画宿主自带的通用字段表（`FieldsDataView`），作者照样能改值，保住原来验收 9 的能力，粒度从分页变成块。
- **只能整块摆**：
  - 视图标签只在单独占一块时画界面；
  - 写在行内（和别的字同一段）时画成写标题的只读小块；
  - 富文本编辑器里画成写标题的整块小块，不挂界面，所以编辑器里没有 context 也不算“没有这个模块”；
  - 条件的支里单独占一块的照画。
- **内置的视图标签**：
  - canon：
    - `PersonFacts`（人物：立绘、短资料、现在的状态）；
    - `LookFacts`（形象：立绘、外貌、现在穿的）；
    - `Wardrobe`（衣柜）；
    - `PanelBoard`（数值：值卡与流水）；
    - `Fields`（属性 `module`，画通用字段表，`component` 不写，按属性找模块；插入列表里按条目上的模块预填）；
  - plot：
    - `AttitudeBoard`（态度）；
    - `KnowingBoard`（知情）；
    - `PointBoard`（视角）。
- **默认版式**：
  - 人物：`<PersonFacts />`，加性格、说话方式、背景三段 `### 名字` 与 `<V of="character.名字" />`；
  - 形象：`<LookFacts />`、`### 衣柜`、`<Wardrobe />`；
  - 数值：`<PanelBoard />`；
  - plot 三个类型：各摆自己的那一个。
- **删掉 `canon.component-views`**（开发者 11-30 定）：
  - 删贡献点（`shared/component-views.ts`）、条目页按类型选界面的 `dataView`，以及它的 dom 测试与 Spec 条目（author-ui 输入一节、输出 12、验收 9 改写成块级兜底）。
  - `ComponentViewRegistry` 留着，附加分页（`canon.entry-tabs`）还在用它，改名 `ContributionViews`，挪到 `web/contribution-views.ts`。
  - 分页标题取类型声明的 `label`，图标取新的 `icon`；`uses` 搬到视图标签的声明。
  - 附加分页用的是 `EntryTabContext`，不受影响。

### 阅读视图（`web/components/text/EntryText.vue`）

- **视图标签**画成占满一行的块（`.canon-tag--block`），不套按钮，交互的整块卡不能套在按钮里。别的登记标签（`StatBar`、`Gauge` 等，即使声明了块级）仍是按钮，保留读值浮层与读屏名（t06）。
- **`module` 模式**：`EntryText` 加 `module?: {namespace: string; context: ComponentViewContext}`，在模块分页里画版式时给。
  - **本模块的 `<V>`，能就地改的类型**（文字、数、选项、是否、引用）：
    - 值是按钮，带 `data-edit="<命名空间>.<字段>"` 与 `data-module-value`；
    - 点了开 `context.FieldEditor`：成段文字用整块的编辑区，短的用浮层，建议值照声明给，同人物分页（输出 51）；
    - 保存或放弃后焦点回到这个按钮（`useInPlaceEdit.refocus` 按 `data-edit` 找）；
    - 读屏名是“改 性格”这样的动作，和别处只开来历的值区分开；
    - 改过的写“第 N 章改过”的小按钮，点了开来历，同现在人物分页成段文字的标记。
  - **本模块的 `<V>`，不能就地改的类型**（图片、列表、累出来的数、语义档）：点了开来历，同主文字。
  - **同一个字段在版式里出现几次**：只有第一个能就地改，后面的照别处的画法，所以同一时刻只有一个编辑器。
  - **空着的值**：写声明里的 `hint`（淡字），没写提示的写“写点什么…”，点了就填。主文字（不给 `module`）照旧写“未知”。
  - **别的命名空间的 `<V>`**：照主文字，开来历。来历的浮层、改过标记与读取开关现在都以 `tab === "text"` 为前提，改成“文字分页或模块分页”。

### 编辑版式与恢复默认（`web/components/entry-page/EntryPageHost.vue`、新的 `web/draft-sessions.ts` 与 `web/layout-drafts.ts`）

- **入口**：模块分页在“用户视图”时，右上角“编辑版式”（`data-layout-edit`）。写不了时不可用、悬停写原因，同文字分页的“编辑”。点了分页换成 `EntryTextEditor`，内容是版式源文字。
- **版式的稿与主文字的稿共用一个会话引擎**（S5 开工前改，原写“另开一个很小的会话”）：主文字稿的会话里，暂存的条件写、回执丢了以后的读回核对、冻结进稿并存下才发、结局不明时原样重发、别的窗口也在改时的“用这里的”“换成那边的”，与稿长什么样无关；另写一份会在这几处出错。
  - 从 `text-drafts.ts` 抽出 `draft-sessions.ts`：会话引擎按一个“稿的主题”工作，主题给读取（位置 → 读到的内容与读取戳，或读不出的原因）、对齐（稿对新读到的内容，得出冲突）、编成操作（含问题与“没有改动”）、作者选冲突、存取的格式与记录定义。主文字的主题就是现在的按块与整篇两种。
  - 抽取单独一个提交：`TEXT_DRAFTS_RECORD` 与它的格式不变，主文字稿现有的单测与 dom 测试一行不改都过；做不到就退回另写一份会话。
  - 版式的稿记录 `canon.layout-drafts`，**键是条目 id**，值里写命名空间与类型：每个条目至多一份版式稿。标签条在页面读到命名空间之前就要问“有没有未提交的”，按条目 id 读得到；“一个条目一份版式稿”跨窗口也经已有的“另一个窗口也在改”成立。
  - 稿是 `{at, namespace, type, base, text, pending?}`，`base` 是开始编辑时读到的版式源文字。对齐照整篇的规则（`text-whole.ts` 的 `realign`）：作者没改就跟着读到的走；读到的与开始时不同、与作者的也不同时出一条整篇冲突，用同一个 `TextConflictDialog`。
  - 编成操作：与读到的源文字相同时没有改动；否则一项 `{op: "layout", entry, type, source: text}`，删空了写 `""`（不是 `null`，那是恢复默认）。内核的校验问题（`validation-failed`，指到 `ops[0]`）写在编辑器下面，带行号。提交带版式读取的读取戳。
  - 被拒以后算“确定没有发布”的码沿用主文字的那张表；版式操作的拒收都包在 `validation-failed` 里，用表驱动测试逐个核对。
- **多份稿的规则**：一个条目同一时刻最多一份稿在编辑。
  - 文字稿有改动时点“编辑版式”，提示先提交或放弃，反过来也一样。同一窗口里检查；跨窗口是先查后做的两条记录，记为已知限制。
  - 标签上的未保存圆点、“有没提交的改动时不能换位置”（输出 46）、重开页面回到有稿的那一页，都按“这个条目有稿”算：
    - 主文字稿进文字分页；
    - 版式稿进那个模块分页并进编辑。
  - 版式稿所在的模块在别处被去掉、条目被删：分页没了，页头下面写一行（`data-layout-orphan`）带“放弃”，圆点与位置锁照常。
- **恢复默认版式**：编辑版式时的“更多”里有一项（`data-layout-restore`）。
  - 确认框写明会丢掉对这个模块版式的改动、已填的值不动，按钮写“恢复默认版式”。理由是作者对版式的改动会丢失，要靠还原修订才找得回。
  - 确认后直接写一次 `{op: "layout", source: null}`（不经稿的冻结：恢复默认重发一次结果相同），带读取戳，世界变了就重读再发；成功后丢掉这份稿。
  - `isDefault` 为真时不可用，悬停写“已经是默认版式”。
- **空态**：版式删空、画出来没有内容时，分页画空态（`data-layout-empty`），带“编辑版式”与“恢复默认版式”。
- **插入列表**（`{` 与“插入”菜单）在版式里另给一组“这个模块的字段”，按声明的顺序；视图标签只列条目上有的模块。“没摆出来的排前面”不做：字段全集在原始视图里看。

### 界面文案与过渡

| 位置 | 中文 | 英文 |
| --- | --- | --- |
| 右上角 | 编辑版式 | Edit layout |
| 更多里 | 恢复默认版式 | Restore default layout |
| 确认框 | 恢复“人物”的默认版式？对版式的改动会丢掉，已填的值不变。 | Restore the default layout for “Person”? Your layout changes are discarded; values stay. |
| 不可用 | 已经是默认版式 | Already the default layout |
| 只读处 | 去“人物”分页改 | Edit in the “Person” tab |
| 有别的稿 | 先提交或放弃“文字”的改动 | Submit or discard the changes in “Text” first |
| 空值 | 字段的提示，没写时“写点什么…” | the field hint, or “Write something…” |

过渡：进出编辑版式同文字分页的切换（已有）；空态与兜底的字段表随内容换，不另加动画。Lab 给新状态各登记英文场景，并按 390 宽截图。

### 原始视图（`ComponentRawView`）

初值里的命名空间原样显示，`layout` 就在里面，不另做。

## Spec 与文档改动

- `canon/model.md`：
  - 命名空间数据的 `layout` 与三种状态；
  - 读取输入里类型带默认版式的摘要（输出 36）；
  - 版式不随剧情变。
- `canon/revisions.md`：
  - 输出 25 的操作表加 `layout`：地址、失败码、意图、读回核对；
  - 模块不在给 `element-missing`，同一批新加的模块给 `created-in-batch`；
  - “带来的变化”加版式一项。
- `canon/components.md`：声明的 `layout`、`icon`、字段的 `hint`；加模块、新建条目时填进默认版式；宿主给没写的类型补 `<Fields />`。
- `canon/rendering.md`：
  - 新的 `layout` 读取，按块、只绑定；
  - 输出 16 写明它只给编辑时的预览；
  - 写入检查与基线覆盖版式。
- `canon/tags.md`：
  - 声明的 `component`、`uses` 与归属校验，作为“不承诺：通配”的例外；
  - `TagViewProps.context`，可写与只读两种；
  - 只能整块摆；
  - 出错兜底；
  - 内置的 `Fields` 等。
- `canon/author-ui.md`：
  - 删掉 `canon.component-views` 的贡献点一节；
  - 模块分页由版式画，改输出 9、12、49、50、51；
  - 编辑版式、多份稿、恢复默认、空态；
  - `module` 模式的值；
  - 视图标签不套按钮，改输出 10；
  - 验收 9 改成块级兜底。
- `plot/author-ui.md`：态度、知情、视角三个界面改成视图标签与默认版式。
- `canon/agent-tools.md` 不动（t07）。

## 切片

1. **S1 内核的数据与写入**：
   - `layout`、`icon`、`hint` 的 schema；
   - `namespaceData` 填默认；
   - `{op: "layout"}` 与失败码；
   - `validate` 的检查与基线；
   - 读取输入的摘要；
   - 修订的“带来的变化”。
   - nb-canon 单测。
2. **S2 内核的读取与宿主**：
   - `layout` 读取，按块、只绑定；
   - 宿主补 `<Fields />`；
   - 内置三个类型的默认版式与提示；
   - 方法表与 `editEntries` 的形状。
   - Bun 测试。
3. **S3 阅读视图**：视图标签整块不套按钮、只能整块摆；`module` 模式的 `<V>`；`TagViewProps.context`。dom 测试。
4. **S4a canon 的视图标签**：
   - `PersonFacts`、`LookFacts`、`Wardrobe`、`PanelBoard`、`Fields` 的登记，绑定层改接 context；
   - 可写与只读两种 context；
   - 出错兜底；
   - 模块分页一律用版式画；
   - 删掉 `canon.component-views`，`ContributionViews` 改名；
   - 改写 `component-views.dom.test.ts`、`entry-page.dom.test.ts`、`entry-tabs.dom.test.ts`。
   - Lab 场景、dom 测试。
5. **S4b plot 的视图标签**：
   - plot 项目入口的三条 `canon.tags` 声明（`example` 要过块级检查，描述只写标题）；
   - 浏览器入口改交 `canon.tag-views`，包装层从 props 取 context，再补 `reads`、`client`；
   - `PLOT_COMPONENTS` 三个类型的默认版式；
   - plot 的 locales 从 `componentViews.*` 搬到 `tagViews.*`；
   - `entry-views.dom.test.ts` 改写。
   - 单独提交，跑 `plot-author` e2e。
6. **S5 编辑版式**，分三个提交：
   - S5a 抽出会话引擎（`draft-sessions.ts`），主文字稿行为不变，现有测试不改；
   - S5b 版式稿的记录与主题（`layout-drafts.ts`）：读取、对齐、编成操作、冻结与重发、被拒的码；单测（真实世界服务与真实 Storage）；
   - S5c 界面：编辑版式、多份稿的规则、孤儿稿、恢复默认、空态、插入列表的模块字段；dom 测试。
7. **S6 收口**：e2e、样本（星瑕会用到新默认版式，生成器不用改）、Spec 晋升前核对、实现审查、合入。

审查：
- S1、S2 合起来交一次实现审查：Opus 先审，omp `@review` 在后台；
- S3 到 S5 合起来交 Sonnet。

## 验收映射

Spec 条目写好后补编号。计划内的场景：

| 场景 | 测试 |
| --- | --- |
| 加人物模块、新建带人物的条目：都存下类型的默认版式；去掉再加回，版式不变 | nb-canon `entry-edits` 单测 |
| 写版式：合法的存下并成为规范写法；写坏的拒收，问题对回那一项；含停用插件标签的版式改别处能存 | nb-canon 单测 |
| 默认版式里有没登记的标签：照样能加模块，读时那一块是“需要插件” | nb-canon 单测 |
| 恢复默认写进此刻默认的副本，`isDefault` 为真；类型换了默认，存了的不变、没存的跟着换 | nb-canon 单测 |
| 同一批去掉模块又写它的版式判重叠；已删条目、没有的模块、`intent: story` 各给各的码；原样 `puts` 改版式也经检查 | nb-canon 单测 |
| 默认版式变了，读取戳也变 | nb-canon `reads` 单测 |
| 只改版式的修订，“带来的变化”有一项 | nb-canon 单测 |
| `layout` 读取：按块，坏一块不影响别的块；去掉的、没启用的给不可用 | nb-canon 单测、canon Bun 测试 |
| 第三方插件的标签声明指向别人的类型：不登记、写诊断 | nb-canon `tags` 单测 |
| 人物分页按默认版式画：资料卡、三段；值点了就地改、焦点回到值；空的写提示；改过的有标记 | `EntryText` dom、e2e |
| 视图标签摆进主文字：只读，没有写入入口（只读 context 里没有写入成员） | dom |
| 视图标签加载失败：写原因，下面是通用字段表、能改值 | dom、e2e |
| 编辑版式：删掉“说话方式”一段、提交，分页上没了，原始视图里还在；恢复默认后回来 | e2e |
| 文字稿没提交时点“编辑版式”：提示先提交或放弃；有版式稿时圆点亮、位置锁住、重开回到那一页 | dom |
| 别处改了版式时提交：冲突对话框 | dom |
| 视图标签整块、不在按钮里；`StatBar` 仍是按钮 | dom |
| plot 三个模块分页照默认版式画，值照常改 | plot dom、`plot-author` e2e |

## 验证

- 每片：`bun run typecheck`，改到的包的 Bun 测试与 canon 的 vitest（整个插件目录，plot 一片加 plot 的）。
- 合入前跑一次的 e2e：`canon-tags`、`canon-character`、`canon-author`、`canon-write`、`plot-author`，加新写的 `canon-layouts`。开工前在起点跑一遍记作基线：`canon-character:219` 与 `plot-author` 的保密表窄版、伏笔表缺“没有打算”两条是 master 上已有的失败。
- 交付前在开发服务上把人物、形象、数值、plot 三页与编辑版式点一遍（UI 验收分档）。

## 测试分工

e2e 交 Sonnet 子代理写，分两段派：
- S4b 做完后派第一段：分页的画法、兜底；
- S5 做完后派第二段：编辑与恢复、多份稿。

用到的定位：
- `[data-layout-edit]`、`[data-layout-restore]`、`[data-layout-empty]`；
- `[data-module-value]` 与 `[data-edit="<命名空间>.<字段>"]`：版式里能就地改的值；
- `.canon-tag--block`：视图标签（不是 `button`）；
- `[data-tag-fallback]`：出错兜底的那一块。

## 不做与风险

- 不做：
  - AI 视图与 `canon_read` 改读版式（t07）；
  - Agent 改版式的工具（t07）；
  - 版式随剧情变；
  - 第三方视图标签的 SDK 示例；
  - 插入列表里“没摆出来的字段”的记号。
- 已知限制：
  - 版式里引用同一批新建条目的临时 id 不换（Opus 实现审查 7）；
  - 写入被拒时问题的行号按规范化后的文字算（Opus 实现审查 6）；
  - 整段的标签与私用区字符超过 6000 个时整段成一个出错块（omp 实现审查 17）；
  - 英文界面下模块分页名是中文类型名（开发者 11-30 定，类型显示名的翻译以后统一做）；
  - 主文字稿与版式稿互斥只在同一窗口里查。
- 风险：
  - 删掉 `canon.component-views` 牵动 plot 的三个界面与三份测试；S4b 单独一片、单独提交，`plot-author` 合入前一起跑。
  - 版式稿与主文字稿互斥，改到主文字的提交路径（圆点、位置锁、重开），主文字的 dom 与 e2e 要一起跑。
  - 只改版式的修订照现有发布路径重算各条线（omp 计划审查第 15 条）；收口时量一次。
  - 视图标签放开了“读整个模块、拿写入入口”。归属校验在登记表与宿主两处：宿主只在 `component` 等于这个分页的类型时给可写的 context，对插件声明的字符串不盲信。

## 开发者已定（11-30，会话里）

1. 旧条目没有存版式时按类型此刻的默认画、不写迁移（同推荐）。
2. `canon.component-views` 这次就删掉（没按推荐的“先保留给第三方”）；没给默认版式的类型用通用的 `<Fields module="…" />`。

## 计划审查的处理（第 1 轮）

两份审查，[内核 Opus](evidences/design-review-backend-opus.txt) 12 条（阻断 2、重要 6、建议 4），[界面 Sonnet](evidences/design-review-frontend-sonnet.txt) 14 条（重要 11、建议 3），全部成立，改进了上面的设计。按条：

- 内核：
  - 1：存下的版式另走只绑定的渲染，按块切。
  - 2：默认版式进读取输入的摘要。
  - 3：版式单独一个读取，不进 `entry`。
  - 4：检查放进 `validate`，基线带版式与默认，复制默认不查。
  - 5：填默认放在 `namespaceData`，新建条目也有。
  - 6：`<Fields />` 由宿主补。
  - 7：选甲，`isDefault` 由内核比对；“恢复默认”写此刻的副本。
  - 8：`{op: "layout"}` 的地址、失败码、意图、读回、问题对回都写进计划。
  - 9：修订的“带来的变化”加一项。
  - 10：两份严格 schema 都改，`component` 加归属校验。
  - 11：不可用的几种情况写进读取。
  - 12：验收映射补齐。
- 界面：
  - 1：只读 context 另做、不带写入成员。
  - 2：归属校验，同内核 10。
  - 3：贡献点的标题、图标、`uses` 的去向，`ComponentViewRegistry` 改名留给附加分页。
  - 4：版式稿另开记录与会话，写明多份稿的规则。
  - 5：视图标签只能整块摆，编辑器里是标题小块。
  - 6：只有视图标签不套按钮。
  - 7：字段声明加 `hint`。
  - 8：改过标记与读屏名。
  - 9：按路径只挂一个编辑器，写明可改的类型，加 `data-edit`，接上来历。
  - 10：出错时块里写原因，下面画通用字段表。
  - 11：plot 单独一片，清单写全。
  - 12：文案表与过渡。
  - 13：验收映射补齐。
  - 14：“没摆出来”不做。
- S1、S2 的实现审查（Opus，[报告](evidences/impl-review-s12-opus.txt)，11 条：重要 4、建议 7），修正在 `02b13355d`：
  - 改：1（先比长度再解析）、2（只查新写的块）、3（带来的变化另记一类）、4（同批新加的模块给 `created-in-batch`、模块不在给 `element-missing`、问题对回这一项、不做读回核对，计划随之改）、5（`puts` 的版式规范化）、8（默认版式按存下的类型取）、9（宿主换掉超长的默认）、10（补用例）、11（注释改对：还原是补偿写入，不经 `validate`，同主文字）。
  - 不改：6（问题的行号按规范化后的文字算；编辑时的预览按作者的原文给行号，写入被拒时才看到规范化后的）、7（版式里引用同一批新建条目的临时 id 不换；极少见，写进已知限制）。
- omp `@review`（[报告](evidences/design-review-backend-omp.txt)，16 条：阻断 1、重要 12、建议 3）审的是改之前的计划。逐条对照改过的计划：
  - 已在上面处理的：1、3、4、6、7、8、9、11、13、16。
  - 2：宿主补了默认版式，新加的第三方模块存下的是 `<Fields />`，不会被当成旧条目。
  - 5：成立。宿主补默认版式时，超过一块上限的默认版式换成 `<Fields />`，类型照常可用。
  - 10：成立。
    - 计划里把 `PersonFacts` 的类型写成了命名空间，实现用 `nbook.canon.person`。
    - `<Fields module="…" />` 按属性挑模块，不走 `component` 的绑定：它的界面是 canon 自己的组件，经条目页的 provide/inject 按命名空间取入口（自己的分页里可写，别处只读）。这个能力不进 `TagViewProps`、不开放给第三方。
  - 12：不改，记进已知限制。第三方另登记同名的 `Fields`、`PersonFacts` 时，按 t06 的撞名规则两边都不登记，那些模块分页的块写原因并兜底画通用字段表（视图标签的兜底）。`Fields` 是这次新加的名字，现在没有第三方用它。
  - 14：视图标签的描述只写静态文字，不读字段，`reads` 照旧不写。`component` 只给作者界面选入口，不是服务端的读取声明。
  - 15：成本记进风险。只改版式的修订照现有发布路径让各条线从初值起重算一遍，隔开要动内核的重算时序，这次不做；收口时在多线的样本上量一次耗时。
- omp `@review` 对 S1、S2 的实现审查（[报告](evidences/impl-review-s12-omp.txt)，19 条：重要 18、建议 1）审的是 `1712ced99`；Opus 子代理在 `cabcd6ffb` 上逐条重跑反例（[复核](evidences/impl-review-s12-omp-triage.txt)）：
  - 已修（`02b13355d`）：4、5、7、10、12、13。
  - 改（S5 之前一个提交）：18（`components` 读取不带默认版式的全文，默认版式只经单个模块的 `layout` 读取：全文加起来会撑爆目录的读取预算）、6（命名空间按自有属性判）、9（主文字的基线只用主文字与补丁，回到 rendering.md 输出 19；版式的基线照上面“写入检查”）、14（加去模块与版式的地址写成 `$component[<类型 id>]`，类型 id 有前缀关系时不再误判重叠，顺带修好原有的加模块误拒）、11（只给声明了默认版式的类型写摘要项）。
  - 改（S5b）：8 与 16。编辑版式时的预览另走版式自己的预览读取：按块切、按块渲染，问题按写入检查的规则给（原样留着的块不查），预览与阅读、与写入检查三处一致；跨块的引用式链接在预览里也是原样的字。
  - 不改，记进已知限制：17（整段的标签与私用区字符超过 6000 个时整段成一个出错块；版式里写这么多标签不现实）。
  - 不成立：15（无改动的编辑发一次空修订是内核的通用行为，不归 t08）。
  - 计划里已有的取舍：1、2、3、19。
  - 复核另发现：只改版式的修订，回执的“带来的变化”写“别的都不变”。S5c 在回执与 Agent 摘要里补“改了‘<模块>’的版式”。
