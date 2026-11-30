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

无新的通用问题。渲染复用内核的“按给的源文字渲染”（`renderSourceForAuthor`），编辑复用主文字的富文本编辑器与稿会话，就地改复用 `context.FieldEditor`。

## 关键设计

### 数据：版式存在模块实例上（`packages/nb-canon/src/core/schema.ts`、`world/entry-edits.ts`）

- `NamespaceDataSchema` 加 `layout?: string`。它只在初值里，剧情变更改不了，同主文字第一版；也不是字段，不进地址表，所以不会和叫 `layout` 的字段撞名。
- `ComponentDeclaration`（`components/registry.ts`）加 `layout?: string`，即类型给的默认版式；内置三个类型在 `canon/shared/components.ts` 填上。
- 加模块（`case "component"` 的 add）时，新建的命名空间填进类型此刻的 `layout`；类型没给的就不写。去掉后再加回不改原来的版式。
- 新写入 `{op: "layout", entry, namespace, source: string | null}`。`null` 表示恢复默认：写进类型此刻的默认版式，类型没给时删掉这一项。校验：
  - 走主文字的块级写入检查（`checkEntryText`，带登记表与“基线放行旧写法”，同 t06）；
  - 长度上限同主文字一块；
  - 模块不在、已去掉时拒收。
- 旧条目（t08 以前加的模块）没有 `layout`：读的时候按类型此刻的默认版式画，**不写迁移**（开发者 11-30 定）。作者一旦改过就存下来，之后归条目自己；没改过的会跟着插件升级换默认版式。
- 日志格式不变，只加可选字段（project.md 的约定，`EntryState.components` 是先例）。

### 渲染：条目读取带上每个模块的版式（`render/entry.ts`、`service/service.ts`）

- 作者读条目时，每个命名空间多一项 `layout: {source, own: boolean, blocks: AuthorBlock[]}`：
  - `source` 是存的版式，没有时取类型的默认，类型也没给时用通用的默认版式 `<Fields module="命名空间" />`（下一节），所以每个模块都有版式；
  - `own` 表示存的是条目自己的，而不是用的类型默认；
  - `blocks` 由 `renderSourceForAuthor` 按同一位置、同一模式画出。
- 版式里的 `<V of="…" />` 照主文字取值，能读本条目所有模块（决定 3）。
- 一个分页一份渲染：缓存同主文字的块缓存，按源文字加读取戳。

### 模块视图登记成标签（`canon/shared/tags.ts`、`web/tag-kit.ts`）

- `canon.tags` 的声明加 `component?: string`，表示这个标签是某个模块类型的视图，例如 `PersonFacts` 的 `component` 是 `nbook.canon.character`。这样的标签不写 `reads`：它读整个模块。描述照常按 `describe` 写，给模型。
- 界面收到的属性（`TagViewProps`）加 `context?: ComponentViewContext`。宿主给这个条目上那个类型的模块建一个 context：
  - 在它自己的模块分页里，写入入口照常；
  - 在主文字或别的模块里，`blocked` 写“去‘某某’分页改”，界面按只读画（决定 1）；
  - 条目上没有这个模块时不给 context，界面画“没有这个模块”。
- 内置的视图标签：
  - 人物：`PersonFacts`（立绘、短资料、现在的状态，就是 `CharacterView` 拆掉三段文字的部分）；
  - 形象：`LookFacts`（立绘、外貌、现在穿的）与 `Wardrobe`（衣柜）；
  - 数值：`PanelBoard`（值卡与流水，就是 `PanelDataView`）。
  - plot 插件的三个模块界面（态度 `AttitudeView`、知情 `KnowingView`、视角 `PointView`）同样改成视图标签，默认版式各摆它一个。
  - 通用的 `Fields`：属性 `module`（文字，命名空间），画通用字段表（现在的 `FieldsDataView`）。没给默认版式的类型（第三方）用 `<Fields module="命名空间" />` 当默认版式。
  - 绑定层（`CharacterView`、`LookView`、`PanelDataView`、plot 的三个）改成收 `TagViewProps.context`，展示层（`CharacterCard` 等）不动。
- 默认版式：
  - 人物：`<PersonFacts />` 加性格、说话方式、背景三段 `### 名字` 与 `<V of="character.名字" />`；
  - 形象：`<LookFacts />`、`### 衣柜`、`<Wardrobe />`；
  - 数值：`<PanelBoard />`。
- **删掉 `canon.component-views`**（开发者 11-30 定）：贡献点、`ComponentViewRegistry`、条目页按类型选界面的那段、它的 dom 测试与 Spec 条目都去掉。全仓只剩“视图标签加默认版式”一种做法。`ComponentViewContext` 类型留着，改由视图标签与附加分页（`canon.entry-tabs`）用。
- 视图标签的界面加载失败、贡献方停了：块里写原因，同 t06 的“界面出错了”“没交界面”，分页里其余的块照常画。原来“专门界面停了换通用字段表”的回退（author-ui 输出 12、验收 9）改成这一条。

### 阅读视图：整块的标签与版式里的值（`web/components/text/EntryText.vue`）

- 声明 `display: "block"` 的登记标签单独占一块时画成占满一行的块。不再包在按钮里：交互的整块卡不能套在按钮里（第 1 轮搭稿时查到）。行内的仍是按钮，开读值浮层（t06）。
- `EntryText` 加 `module?: {namespace: string; context: ComponentViewContext}`（在模块分页里画版式时给）：
  - 地址在这个命名空间里的 `<V>` 是“就地改”的按钮，点了开 `context.FieldEditor`（同人物分页的值按钮，输出 51），不开来历；
  - 别的命名空间的 `<V>` 照主文字，开来历；
  - 文字字段空着（未知）时写字段声明里的提示（淡字），点了就填（板上“直接修”）。
  - 主文字（不给 `module`）照旧写“未知”。

### 编辑版式与恢复默认（`web/components/entry-page/EntryPageHost.vue`、`web/text-tab.ts`、`web/text-drafts.ts`）

- 模块分页在“用户视图”且有版式时，右上角“编辑版式”（写不了时不可用、悬停写原因，同文字分页的“编辑”）。点了以后分页换成 `EntryTextEditor`，内容是版式源文字。
- 稿会话按“条目加目标”存：目标是 `text` 或 `layout:<命名空间>`。提交写 `{op: "layout"}`。“有没提交的改动时不能换位置”与离开时的保存沿用主文字。
  - 冲突：版式是一整段，没有分块，比对时整段当一块。别处改过、提交被拒时开同一个冲突对话框（`TextConflictDialog`）。
- 编辑版式时“更多”里有“恢复默认版式”，确认框写清只换版式、不动已填的值，确认后写 `source: null`。条目用的本来就是默认时不可用。
- 版式删空、画出来没有内容时，分页画空态：“编辑版式”加“恢复默认版式”。
- 插入列表（`{` 与“插入”菜单）在版式里另给一组“这个模块的字段”，没摆出来的排前面、带记号。视图标签按 `component` 只列条目上有的模块。

### 原始视图（`ComponentRawView`）

初值里的命名空间原样显示，所以 `layout` 自然在里面，不另做。没摆出来的字段原本就都在原始视图里。

## Spec 与文档改动

- `canon/model.md`：命名空间数据的 `layout`；写入 `layout`；“版式不随剧情变”；旧条目按类型的默认画。
- `canon/components.md`：声明的 `layout`；加模块时填进去。
- `canon/tags.md`：声明的 `component`；`TagViewProps.context`；视图标签在哪里能写；内置的 `Fields`。
- `canon/rendering.md`：作者读条目带每个模块的版式渲染。
- `canon/author-ui.md`：删掉 `canon.component-views` 的贡献点一节与验收 9，模块分页由版式画（改输出 9、12、49、50、51）；“编辑版式”、恢复默认、空态；版式里的值就地改与空值提示；整块标签不套按钮（改输出 10）；插入列表的模块字段。
- `plot/author-ui.md`：态度、知情、视角三个界面改成视图标签与默认版式。
- `canon/agent-tools.md` 不动（t07）。

## 切片

1. **S1 内核**：`layout` 的存储、写入、校验、加模块时填默认、读取带渲染。单测在 `nb-canon/tests`。
2. **S2 宿主与合同**：`editEntries` 带上 `layout` 写入，读取结果的形状，内置三个类型的默认版式，视图标签的声明（`component`）。Bun 测试。
3. **S3 阅读视图**：整块标签不套按钮；`module` 模式下的 `<V>` 就地改与空值提示；`TagViewProps.context`。dom 测试。
4. **S4 视图标签**：`PersonFacts`、`LookFacts`、`Wardrobe`、`PanelBoard`、`Fields` 与 plot 的三个的登记，绑定层改接 context；模块分页一律用版式画；删掉 `canon.component-views`。Lab 场景、dom 测试，plot 的 e2e 一起跑。
5. **S5 编辑版式**：稿会话的目标、编辑器、提交、冲突、恢复默认、空态、插入列表的模块字段。dom 测试。
6. **S6 收口**：e2e、样本（星瑕的条目会用到新默认版式，生成器不用改）、Spec 晋升前核对、审查、合入。

每片单独提交；S1、S2 合起来交一次后端审查（Opus，碰数据格式；omp `@review` 在后台），S3 到 S5 合起来交前端审查（Sonnet）。

## 验收映射

Spec 条目写好后补编号。计划内的场景：

| 场景 | 测试 |
| --- | --- |
| 加人物模块后，版式是类型的默认；去掉再加回，版式不变 | nb-canon `entry-edits` 单测 |
| 写版式：合法的存下；写坏的拒收；基线里的旧写法放行；恢复默认 | nb-canon 单测 |
| 旧条目没有 `layout`，按类型的默认画；类型换了默认，跟着换 | nb-canon 单测 |
| 剧情变更改不了版式 | nb-canon 单测 |
| 人物分页按默认版式画：资料卡、三段，值点了就地改，空的写提示 | `EntryPageHost` dom、e2e |
| 视图标签摆进主文字只读，点值不出改的浮层 | dom |
| 编辑版式：删掉“说话方式”一段、提交，分页上没了，原始视图里还在；恢复默认后回来 | e2e |
| 别处改了版式时提交：冲突对话框 | dom |
| 整块标签占满一行、不在按钮里 | dom |

## 验证

- 每片：`bun run typecheck`，改到的包的 Bun 测试与 canon 的 vitest（整个插件目录）。
- 合入前跑一次的 e2e：`canon-tags`、`canon-character`、`canon-author`、`canon-write`、`plot-author`，再加新写的 `canon-layouts`。基线先在起点跑一遍（`canon-character:219` 是已知的原有失败）。
- 交付前在开发服务上把人物、形象、数值三页与编辑版式点一遍（UI 验收分档）。

## 测试分工

e2e 交 Sonnet 子代理写，S4 做完后派第一段（分页的画法），S5 做完后派第二段（编辑与恢复）。用到的定位：
- `[data-layout-edit]`：右上角的“编辑版式”；
- `[data-layout-restore]`：恢复默认版式；
- `[data-layout-empty]`：版式的空态；
- `[data-module-value="<路径>"]`：版式里能就地改的值；
- 整块标签在 `.canon-tag--block`（不是 `button`）。

## 不做与风险

- 不做：
  - AI 视图与 `canon_read` 改读版式（t07）；
  - Agent 改版式的工具（t07）；
  - 版式随剧情变；
  - 第三方类型自己的视图标签示例（SDK 示例以后补；第三方没给版式的用 `<Fields />`）；
  - 版式里的条件按模块的值换整块（`If` 照主文字能用，不另做）。
- 风险：
  - 删掉 `canon.component-views` 会动到 plot 的三个界面；plot 的 e2e（`plot-author`；master 上已有的失败是保密表窄版与伏笔表缺“没有打算”两条）合入前一起跑。
  - 稿会话加目标会动到主文字的提交路径，主文字的 e2e 要一起跑。
  - 视图标签在主文字里只读，靠 `blocked` 原因画，内置三个界面都要按 `blocked` 关掉写入入口（现在已经这样做，写不了时的状态已有）。

## 开发者已定（11-30，会话里）

1. 旧条目没有存版式时按类型此刻的默认画、不写迁移（同推荐）。
2. `canon.component-views` 这次就删掉（没按推荐的“先保留给第三方”）；没给默认版式的类型用通用的 `<Fields module="…" />`。
