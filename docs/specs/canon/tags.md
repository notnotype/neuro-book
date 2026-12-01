---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: canon.tags
owners:
  - nb-canon
  - canon 插件
---

# 世界引擎：登记的标签

## 目标与非目标

插件把展示用的组件登记成条目主文字里的标签（[ADR 0064](../../adr/0064-entry-text-uses-tags-and-the-chapter-parser.md) 决策 1）：作者在主文字里摆它、看到插件画的样子；Agent 读到一段按当时的值写出的描述，能查有哪些标签、怎么写；写手的简报知道它读了哪些字段、提到了谁。本能力定义标签怎样登记（声明与界面两个贡献点）、声明的形状与校验、撞名、描述模板，以及世界怎样把登记表交给各处。标签在主文字里怎样检查、渲染与去值见 [`canon.rendering`](rendering.md)；Agent 的工具见 [`canon.agent-tools`](agent-tools.md)；作者界面的小块与插入见 [`canon.author-ui`](author-ui.md)。内置标签与第三方标签走同一个贡献点（[ADR 0027](../../adr/0027-builtin-and-third-party-plugins-are-equal.md)）。

不承诺：

- **插件代码算描述或读取**：描述与读哪些字段只由声明算，插件不交函数；标签只读设定条目的字段，读不到插件自己的存储（开发者 2026-11-28）。
- **容器标签**：标签都是自闭合的；带内容的写法只是给 Agent 看的描述（[`canon.rendering`](rendering.md) 输出 8）。
- **通配与遍历**：一个标签读一个模块的全部字段、按列表逐行描述。例外是视图标签（输出 8）：它的界面拿整个模块的读写入口，但描述不读字段（视图标签不写 `reads`）。
- **读别的条目的字段**：地址属性只读本条目；别的条目只能用 `entry` 属性提到它（名字进描述）。
- **标签版本**：标签不存数据；属性对不上新声明的旧写法按 [`canon.rendering`](rendering.md) 输出 19 放行并提示。
- **分档措辞**：描述给数值与百分比；“几乎满了”这类说法要用条件写，第一批不写。
- **带描述的块的大小**：描述让给 Agent 的一块变长（每处最多 300 字）；一块里写了很多登记的标签、超过远程结果的预算（[`canon.project`](project.md) 输出 18）或单块去值前的上限时，按那两处的失败处理，不另行分页。
- **登记表的大小**：`tags` 读取一次交出全部声明，不分页；声明多到超过远程结果的预算时读取失败。
- **登记以前的坏写法**：主文字里一处没登记的名字写成的坏标签（例如 `参照写法 <Meter of="panel.hp"`）只是字；这个名字登记以后它成了写坏的标签，这一块要先改掉它（转义或补全）才能整块提交。

## 术语与参与者

- **登记的标签**：经 `canon.tags` 被接受、没有撞名的标签。**内置标签**是 `V`、`If`、`ElseIf`、`Else`、`Ref`、`Image`，不经登记。
- **标签名**：登记的贡献 id 去掉插件前缀以后的最后一段，例如 `nbook.canon.StatBar` 的名字是 `StatBar`。
- **描述**：按当时的值写出的一行文字，给 Agent 看（放在开闭标签中间）、给写手的简报（纯文字里）、给作者当读屏名。
- **描述模式**：解析描述模板的方式；只在这里，`$` 加一个声明过的属性名是**参数**。
- **登记表**：世界持有的已接受的声明与诊断，带摘要。

## 输入与前置条件

**两个贡献点**（拥有者 `nbook.canon`）

| 贡献点 | 交什么 | 在哪收 |
|---|---|---|
| `canon.tags` | 声明（`implementation: "none"`），贡献 id 形如 `<插件 id>.<标签名>` | 项目入口；建登记表交给世界 |
| `canon.tag-views` | 界面（`implementation: "required"`），贡献 id 与一条 `canon.tags` 相同，实现是 `{load(): Promise<Component>}`；声明只带作者界面的文字（下面的 `TagViewDeclaration`），形状不合的不收 | 浏览器入口 |

```ts
type TagAttribute = {
    /** 作者表单与用法里的名字。 */
    label: string;
    /** 给模型的补充说明。 */
    doc?: string;
    required?: boolean;
} & (
    | {kind: "address"}                                            // 本条目的字段地址，写法同 V 的 of
    | {kind: "entry"}                                              // 条目 id
    | {kind: "integer"; min?: number; max?: number; default?: number}
    | {kind: "enum"; options: string[]; default?: string}
    | {kind: "text"; maxLength?: number}
);

interface TagDeclaration {
    /** 插入菜单里的名字，例如“进度条”。 */
    title: string;
    /** lucide 图标的类名（`i-lucide-` 开头）。 */
    icon?: string;
    /** 画成行内的小块还是独占一行的块；只影响画法。缺省 `inline`。 */
    display?: "inline" | "block";
    attributes?: Record<string, TagAttribute>;
    /** 不由属性决定、固定读的本条目字段地址。 */
    reads?: string[];
    /** 描述模板（输出 5）；不写时自动生成。 */
    describe?: {text: string; when?: string}[];
    /** 用途与适合的场合，一两句，给模型。 */
    usage: string;
    /** 作者看到什么，一句，给模型。 */
    looks: string;
    /** 一个自闭合的规范写法。 */
    example: string;
    /** 视图标签（输出 8）：这个界面画的模块类型 id，只能是登记这个标签的插件自己的类型。 */
    component?: string;
    /** 视图标签的界面还会读到的、同一条目上别的模块类型 id（`context.other` 只认这里列了的）；只能与 `component` 同写。 */
    uses?: string[];
}
```

- 给模型的文字（`title`、`label`、`doc`、`usage`、`looks`）是一份中文字符串，同 [`canon.components`](components.md) 的 `label` 与 `usageNotes`；作者界面里的标题与属性名另按语言取（[`canon.author-ui`](author-ui.md)），写在界面的声明里：

  ```ts
  interface TagViewDeclaration {
      /** 作者界面里的标题；不写时补约定键 `tagViews.<本地 id>.title`（[`ui.i18n`](../ui/i18n.md) 的“约定键”）。 */
      title?: Text;
      /** 作者界面里的属性名；没写的属性用 `canon.tags` 声明里的 `label`。 */
      attributes?: Record<string, {label: Text}>;
  }
  ```

  没交界面时标题用 `canon.tags` 声明里的 `title`。
- **世界的 `tags` 读取**：返回登记表的声明（按标签名）、诊断与摘要，带读取戳；登记表变了发 `inputChanged`，种类 `tags`。

## 输出与可观察行为

1. **单条校验。** 一条声明下面任一条不合就整条不登记，写诊断 `canon.tags.declaration-invalid`（带插件、贡献 id 与原因）：形状不合（含 `describe` 的一段或 `example` 超过 1000 个 UTF-16 码元）；贡献 id 不恰好是“插件 id.标签名”；标签名不是 `/^[A-Z][A-Za-z0-9]*$/`，或是内置标签名，或是 HTML 的强调与换行名（不分大小写的 `B`、`BR`、`EM`、`I`、`DEL`、`S`、`STRONG`）；属性名不是 `/^[a-z][A-Za-z0-9]*$/`；`integer` 的 `min` 大于 `max`、`default` 不在范围里；`integer` 的 `min`、`max`、`default` 不是安全整数（绝对值不超过 2^53−1）；`enum` 没写 `options`，或 `options` 为空或重复、有含双引号或换行的（写不进属性）、`default` 不在其中；一个属性同时写了 `required` 与 `default`；`reads` 里有不合写法的地址或引另一块原文的 `text[…]`；`describe` 不合输出 5；`example` 不是恰好一个这个标签的规范自闭合写法（前后没有别的字，写法同输出 18 的规范写法），或过不了只登记这一个标签时的块级写入检查（[`canon.rendering`](rendering.md) 输出 1、19）。
2. **撞名。** 通过了输出 1 的声明里，两条以上的标签名相同时都不登记，各写一条诊断 `canon.tags.name-conflict`；不按先后选。撞名消失后照常登记。
3. **属性值的写法。** `integer` 属性的值写成 `/^-?(0|[1-9][0-9]*)$/` 且是安全整数，作者表单与写入检查用同一个判定。`address` 属性不能写引另一块原文的 `text[…]`（只有 `V` 能引，描述因此不会写出别处的源文）。
4. **登记表交给世界。** 项目入口收齐 `canon.tags` 后建登记表交给世界；插件启停、声明变化时重建，内容变了才换：内容是声明与诊断（诊断按贡献 id 与码排，与交进来的先后无关），另加各标签属性的声明先后（自动生成的描述按先后写），登记表的摘要按它算；没交过登记表与交来一张空表内容相同。登记表里的声明是复制后冻结的，插件之后改了自己交出的对象也不影响已建的表。世界打开期间到的登记在打开后补交，不等下一次变化。同一次渲染、检查只读一张登记表。登记表的摘要进世界读取的输入摘要（[`canon.model`](model.md) 输出 36），所以登记表一变，挂着的读取戳作废。
5. **描述模板。** `describe` 是一组段，每段是一段条目文字，按描述模式解析：
   - 只能有段落与行内文字（没有标题、列表、表格、引用、强调，也不写转义与 `&lt;` 这类字符引用：纯文字照源文写，它们会原样留在描述里），标签只能是 `V`、`If`、`ElseIf`、`Else`、`Ref` 与描述专用的 `<Label of="…" />`（字段的显示名），不能是登记的标签；`If` 有开有闭，其余自闭合；一个标签的属性不重复，`V` 恰好写 `of`、`expr` 之一。
   - 参数 `$属性名` 只出现在 `V` 的 `of`、`Ref` 的 `id`、`Label` 的 `of` 与式子（`V` 的 `expr`、`If` 的 `test`）里；正文里的 `$` 是字，只有两边紧贴文字成对的 `$…$` 按条目文字的写法读成行内公式，描述里不允许、整条不登记（描述不收转义，要写这样的字用全角 `＄`）。参数按属性类型绑定：`address` 是本条目的那个字段；`entry` 是那个条目，只能出现在 `Ref` 的 `id`（写进式子会把条目 id 当字写出来）；`integer`、`enum` 是写的值（没写用 `default`）；`text` 是写的文字，只能出现在式子里（`<V expr="$label" />`）。作者写的属性值不经解析，写进 `label` 的标签只是字。
   - 段的 `when` 写一个属性名：作者没写这个属性时整段不出。没有 `default` 的可选属性，它的参数只能出现在 `when` 是它的段里。
   - 读到的字段只能是地址属性与 `reads` 里的；不合以上任一条按输出 1 不登记。
   - 渲染时各段写成纯文字（[`canon.rendering`](rendering.md) 输出 15）后直接连起来（段与段之间的标点、空格由模板自己写），换行（回车也算）连同两侧的空白写成一个空格，去掉首尾的空白，超过 300 个字符（按码点数）截断加省略号，不切开一个字符。
   - 不写 `describe` 时自动生成：`title`、冒号，再按声明的先后写每个写了的地址属性所指字段的显示名与值、每个写了的条目属性的显示名与条目的名字，用逗号连起来；`title` 与属性的显示名照字写，不当条目文字解析。
6. **读取。** 一个登记的标签读的字段是：写了的地址属性、`reads` 与描述求值时读到的字段；它提到的条目是写了的 `entry` 属性与描述里 `Ref` 的条目。这些并进标签所在的块（[`canon.rendering`](rendering.md) 输出 15）。
7. **内置的两个标签**（`nbook.canon` 登记）：
   - `StatBar`（进度条）：`of`（地址，必填）、`max`（地址）、`label`（文字，最多 40 个 UTF-16 码元，只影响画面）；描述“一条‘<字段名>’进度条，<值>”，写了 `max` 时接“/<上限>（<百分比>）”。
   - `Pips`（次数点）：`of`（地址，必填）、`count`（整数，1 到 12，缺省 3）、`label`（文字，最多 40 个 UTF-16 码元，只影响画面）；描述“‘<字段名>’一排 <count> 个圆点，亮着 <值> 个”，亮着的个数把值向下取整、限在 0 到 `count` 之间，界面按同一条规则画（字段的值随故事位置变，可能越界）。

8. **视图标签。**写了 `component` 的声明是一个模块的视图标签：模块分页的版式（[`canon.model`](model.md) 的版式）摆它，画这个模块的专门界面。另按下面几条校验，不合按输出 1 不登记：`display` 必须是 `block`；不写 `reads`（它读整个模块）；`uses` 只能与 `component` 同写；`component` 必须以登记它的插件 id 加点开头（只有类型的主人能给它做视图，同附加分页的前缀规则）。描述不读字段（不写 `reads`）。
   - 界面组件除了属性、值与描述，另收 `context`：这个条目上那个模块的读写入口（[`canon.author-ui`](author-ui.md) 输入一节的 `ComponentViewContext`）。摆在这个模块自己的分页里时是可写的；摆在主文字、别的模块的分页里时是只读的：没有写入的成员，`edit` 什么也不做、`record` 拒收，字段表的“改”不可用，`blocked` 写“去‘<模块显示名>’分页改”。条目上没有这个模块时不画界面，写“这个条目上没有‘<标题>’”。
   - 只能整块摆：一段里只有这个标签时（或一段里只有一个条件、生效的那一支里只有这个标签时）画成占满一行的块，不套按钮；写在一段文字中间时只画标题小块，不挂界面。编辑器里（富文本）视图标签与 `Fields` 都只写标题，不挂界面。
   - 界面没交、加载失败或渲染出错时，那一块写“<标题>：插件没有交这个标签的界面”或“……界面出错了”，下面是这个模块的通用字段表（在自己的分页里照样能改值）。
9. **内置的视图标签与字段表**（`nbook.canon` 登记）：`PersonFacts`（人物资料：立绘、短资料与现在的状态，`uses` 形象）、`LookFacts`（形象：立绘、外貌与现在穿的）、`Wardrobe`（衣柜）、`PanelBoard`（数值），以及 `Skills`（技能）、`Inventory`（物品栏）、`Relations`（关系）（[`canon.author-ui`](author-ui.md) 输出 58）；（以下 planned）`OrgFacts`、`PlaceFacts`、`ItemFacts`、`SpeciesFacts`（组织、地点、物品、物种的资料卡）、`Members`（组织的成员）与 `Territory`（组织）、`PeopleHere`、`ItemsHere`（地点）、`HeldItems`（物品栏）四个反查块（[`canon.author-ui`](author-ui.md) 输出 59、60）。反查块各绑自己的模块，查哪个字段由宿主的界面定，不是属性。另有通用字段表 `Fields`：必填的文字属性 `module`（模块的命名空间，最多 40 个 UTF-16 码元），画那个模块的通用字段表；它不写 `component`，在模块自己的分页里可写、别处只读，同视图标签。没写默认版式的类型，宿主给它补 `<Fields module="<命名空间>" />`（[`canon.components`](components.md)）。

## 状态与转换

- 一条声明：被接受（登记）、被拒（输出 1）、撞名（输出 2）。被拒与撞名的标签在主文字里按没登记处理。
- 时序与寿命：
  - 登记表跟着插件的声明走，不跟着世界的版本；世界的版本不因登记表变化而变。
  - 浏览器、服务端都从世界的 `tags` 读取登记表，不各自从声明建表；它们收到 `inputChanged` 的 `tags` 后重读。
  - `canon.tag-views` 的组件第一次画这个标签时加载，只加载一次；撤回或加载失败时画回退的样子（[`canon.author-ui`](author-ui.md)）。

## 副作用与数据

不写作品数据。登记表只在内存里，随插件的声明重建；诊断进世界快照，同 `canon.marks`。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `canon.tags.declaration-invalid`（诊断） | 一条声明不合输出 1 | 插件作者按原因改声明 |
| `canon.tags.name-conflict`（诊断） | 几个插件登记了同名的标签 | 改名或停用其中一个插件 |

## 边界与兼容

公开接口是两个贡献点的声明形状、世界的 `tags` 读取与 `inputChanged` 的 `tags` 种类。声明形状加字段要兼容旧声明；第三方的标签名建议带自己的前缀习惯，避免以后与内置标签撞名。描述只由声明算，信任边界同主文字：插件的界面组件的属性只有世界算好的属性、值与描述，拿不到世界与写入入口（组件挂在宿主的应用上下文里，能取界面文字与主题）。视图标签（输出 8）的界面另拿到它自己类型的模块的读写入口：归属在登记表与宿主两处核对，宿主只在 `component` 等于这个分页的类型时给可写的入口。

## 验收与 Smoke

1. **两处一致。** 一个第三方插件登记 `Gauge`：浏览器的检查、服务端的去值与 `canon_tags`（planned，[`canon.agent-tools`](agent-tools.md) 输出 14）、世界的写入检查都认它；停用这个插件后三处都按没登记处理，已存的 `<Gauge … />` 按 [`canon.rendering`](rendering.md) 输出 19 放行。
2. **描述的读取。** 测试里登记一个带 `entry` 属性的标签，描述里写 `<Ref id="$who" />`；主文字写它指向写手简报里要扣的人：简报整块扣下；指向不扣的人时照写，名字按简报的规则写。

Smoke：canon 插件的项目入口测试（[`canon.test.ts`](../../../packages/neuro-book/src/plugins/canon/canon.test.ts)“canon.tags 输出 1、4、7：登记的标签经贡献点交进世界”）与 nb-canon 的登记表测试（[`tags.test.ts`](../../../packages/nb-canon/tests/tags.test.ts)）。

## 实现合同

- **公开入口**：`@notnotype/nb-canon/grammar`：`TagDeclaration`、`TagRegistry`、`RegisteredTag`、`tagRegistryFromRead`、`integerValue`；`@notnotype/nb-canon`：`buildTagRegistry`、`tagDeclarationProblem`；世界的 `tags` 读取与 `inputChanged` 的 `tags` 种类；canon 插件的贡献点 `canon.tags`、`canon.tag-views`（`shared/tags.ts`）与浏览器侧的 `TagKit`（`web/tag-kit.ts`）。
- **owner 与依赖方向**：声明的校验、登记表与描述在 nb-canon（不依赖应用包）；canon 插件的项目入口收 `canon.tags` 建表交给世界，浏览器入口收 `canon.tag-views`；浏览器与服务端都只从世界的 `tags` 读取登记表。
- **关键不变量**：
  - 登记表的内容与交来的先后无关、内容不变不换、摘要进读取输入（输出 4）：[`tags.test.ts`](../../../packages/nb-canon/tests/tags.test.ts) 与 [`diagnostics.test.ts`](../../../packages/nb-canon/tests/diagnostics.test.ts)“canon.tags 输出 4：登记的标签内容变了发 inputChanged 的 tags……”。
  - 描述只由声明算，读的字段与提到的条目并进块（输出 5、6）：[`rendering.test.ts`](../../../packages/nb-canon/tests/rendering.test.ts)“canon.rendering 输出 7、8、15、22 与 canon.tags 输出 5、6：登记标签的渲染”。
  - 内置两个标签的声明过输出 1 的校验、描述与界面按同一条规则（输出 7）：[`shared/tags.test.ts`](../../../packages/neuro-book/src/plugins/canon/shared/tags.test.ts)。

## 证据

- 批准依据：开发者 2026-11-26 定“插件的展示组件都登记成标签”与登记的四样、模型学会用的三条路（Work `w00055-entry-rich-text` 的决定表）；2026-11-28 定描述由内核按声明算、第一批 `StatBar` 与 `Pips`、属性对不上的不挡写入（t06 的决定）。（2026-11-29 晋升核对：[后端](../../../.agents/works/w00055-entry-rich-text/tasks/t06-tag-registry/evidences/promotion-check-backend.txt)、[作者界面](../../../.agents/works/w00055-entry-rich-text/tasks/t06-tag-registry/evidences/promotion-check-frontend.txt)）。
- 实现入口：[`registry.ts`](../../../packages/nb-canon/src/grammar/registry.ts)、[`components/tags.ts`](../../../packages/nb-canon/src/components/tags.ts)、[`describe.ts`](../../../packages/nb-canon/src/render/describe.ts)、canon 的 [`shared/tags.ts`](../../../packages/neuro-book/src/plugins/canon/shared/tags.ts)、[`web/tag-kit.ts`](../../../packages/neuro-book/src/plugins/canon/web/tag-kit.ts)
- 合同测试：[`tags.test.ts`](../../../packages/nb-canon/tests/tags.test.ts)、[`rendering.test.ts`](../../../packages/nb-canon/tests/rendering.test.ts)、canon 的 [`shared/tags.test.ts`](../../../packages/neuro-book/src/plugins/canon/shared/tags.test.ts)、[`canon.test.ts`](../../../packages/neuro-book/src/plugins/canon/canon.test.ts)
- Smoke：不适用——没有独立的运行入口，验收场景由上面的合同测试与 e2e [`canon-tags.e2e.ts`](../../../packages/neuro-book/e2e/canon-tags.e2e.ts) 覆盖。
