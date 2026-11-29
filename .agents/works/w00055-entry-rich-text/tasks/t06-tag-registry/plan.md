# t06 实施计划：标签登记表

## Context

开发者 2026-11-26 定：插件的展示组件都登记成主文字里的标签（作者在主文字里摆、模型读得到）；登记给四样——作者看到的界面、读哪些字段（不带属性的也要报）、给模型的描述文字、给模型的用法说明；模型靠三样学会用：按需调的标签列表与用法、默认版式里的现成例子、写入检查被拒时附带的用法。t01 的表达力演示（分支 `spike/w00055-t01-expressive`）开发者试过、说“可以了”；2026-11-27 定不另出演示稿，直接写计划。

开发者 2026-11-28 在会话里同意（“没问题”）：

1. 给模型的描述与读哪些字段**由内核按声明算**，插件不交代码；第一版标签只读设定条目的字段，分档措辞（“几乎满了”）不做，给数值与百分比。
2. 第一批登记**进度条 `StatBar`、次数点 `Pips`**；人物卡、形象这类整块的模块视图留给“模块版式”。
3. 插件升级后属性对不上声明的已存标签：画成带警示的小块，悬停写问题、点开按新属性重填，**不挡写入**。
4. 主会话的默认（开发者没有异议）：两个插件登记同名标签时两边都不生效并写诊断；模型查标签用第五个工具 `canon_tags`；插件的界面组件没加载时画成写名字与描述的灰色小块。

依据：[ADR 0064](../../../../../docs/adr/0064-entry-text-uses-tags-and-the-chapter-parser.md) 决策 1（插件可以登记展示用的标签）、[`canon/rendering`](../../../../../docs/specs/canon/rendering.md) 输出 19（登记的标签，planned）与白名单表、[`canon/components`](../../../../../docs/specs/canon/components.md)（`canon.components` 的先例）、[`canon/agent-tools`](../../../../../docs/specs/canon/agent-tools.md)、[`canon/author-ui`](../../../../../docs/specs/canon/author-ui.md) 输出 10、48。调研：三份只读调研与一份 Sonnet [独立设计](evidences/independent-design.txt)，本计划以独立设计为底稿。计划审查两份（[内核与 Agent，Opus](evidences/plan-review-backend.txt)、[作者界面，Sonnet](evidences/plan-review-frontend.txt)），处理见文末“计划审查的处理”。

工作方式：Work 分支 `feat/w00055-entry-rich-text`（worktree `.worktree/w00055-entry-rich-text`）。内核与 Agent 部分主会话写；前端的 e2e 按“测试与业务并行”交 Sonnet 子代理在自己的 worktree 写（见“测试分工”）。每片提交；S1、S2 合成一个提交范围走快速审查（Opus 先审、omp `@review` 后台），S3、S4 派 Sonnet 审，S5 派 Sonnet 前端审查。

## 技术选型

无新依赖。式子与地址照旧用 acorn 与内核的 `parseExpression`、`parseAddress`；声明的形状用 TypeBox（`Value.Check` 两端都能跑，不进 ajv）；登记表的摘要照 `ComponentRegistry.digest` 用稳定序列化（不在 nb-canon 里散列，读取戳由宿主注入的 `digest` 再算）；作者界面的表单用 nb-ui 的 `Input`、`SearchSelect`、`Select`、`NumberInput`。

## 关键设计

### 1. 声明与登记表（`packages/nb-canon/src/grammar/registry.ts`，经 `./grammar` 导出）

两个贡献点按 id 配对（同 `canon.components` 加 `canon.component-views`）：

- `canon.tags`：声明，`implementation: "none"`，`idPrefix: "plugin"`，只在项目入口收（世界是唯一来源，见第 3 节）。**标签名就是贡献 id 的最后一段**（`nbook.canon.StatBar` → `StatBar`）。
- `canon.tag-views`：界面，`implementation: "required"`，只收浏览器入口，贡献 id 与某条 `canon.tags` 相同，实现是 `{load(): Promise<Component>}`。

```ts
type TagAttribute = {
    readonly label: string;          // 作者表单与用法里的名字（中文；作者界面另按语言取，见第 6 节）
    readonly doc?: string;           // 给模型的补充说明
    readonly required?: boolean;
} & (
    | {readonly kind: "address"}                                        // 本条目的字段地址，写法同 V 的 of
    | {readonly kind: "entry"}                                          // 条目 id；$代号 照换，记进 reads 与 mentions
    | {readonly kind: "integer"; readonly min?: number; readonly max?: number; readonly default?: number}
    | {readonly kind: "enum"; readonly options: readonly string[]; readonly default?: string}
    | {readonly kind: "text"; readonly maxLength?: number}
);

interface TagDeclaration {
    readonly title: string;                                   // 插入菜单里的名字，“进度条”
    readonly icon?: string;                                   // i-lucide-…
    readonly display?: "inline" | "block";                    // 只影响画法
    readonly attributes?: Readonly<Record<string, TagAttribute>>;
    readonly reads?: readonly string[];                       // 不由属性决定、固定读的本条目字段地址
    readonly describe?: readonly {readonly text: string; readonly when?: string}[];   // 给模型的描述（第 2 节）；不写时自动生成
    readonly usage: string;                                   // 用途与适合的场合，一两句
    readonly looks: string;                                   // 作者看到什么，一句（给模型的用法里用）
    readonly example: string;                                 // 一个自闭合的规范写法
}
```

- 给模型的文字是一份中文字符串，同 `ComponentDeclaration` 的 `label`、`usageNotes`。
- 单条校验（`tagDeclarationProblem`，纯函数，贡献点的 `validate` 与建表共用）：形状；名字 `/^[A-Z][A-Za-z0-9]*$/`，不是内置名、不是 `HTML_NAMES`；属性名 `/^[a-z][A-Za-z0-9]*$/`；`integer` 的 `min ≤ max`、`default` 在范围内，`enum` 的 `options` 非空不重复、`default` 在其中，`required` 与 `default` 不同时写；`describe` 每段能按描述模式解析（第 2 节）、只有段落与行内文字（没有标题、列表、表格、引用）、只用 `V`、`If`、`Ref` 与描述专用的 `Label`，可选属性的参数只出现在 `when` 是它的段里，读到的字段 ⊆ 地址属性 ∪ `reads`；`example` 过得了只登记这一个标签的写入检查。
- 整数属性的写法 `/^-?(0|[1-9][0-9]*)$/`，同一个纯函数给内核与浏览器的表单用。
- 跨条（`buildTagRegistry(contributions)`）：同名的两条都不登记、各写一条诊断（`canon.tags.name-conflict`）；返回 `TagRegistry {byName, digest, diagnostics}`，`digest` 是规范化声明的稳定序列化。

### 2. 描述模板（与初稿的差异：去掉花括号占位，全部在解析后的结构上绑定）

`describe` 是一组段，每段是一段条目文字，**按描述模式解析**：只在这里，`$` 加一个声明过的属性名是参数（存下的主文字不受影响，`$` 开头的命名空间照旧合法）。参数只出现在：

- `V` 的 `of`、`Ref` 的 `id`：`<V of="$of" />`、`<Ref id="$who" />`（条目名，记进 `mentions`）。
- 式子里：`<V expr="percent($of, $max)" />`、`<If test="$of >= $max">`。
- 描述专用标签 `<Label of="$of" />`：字段的显示名。

绑定按属性类型：`address` 绑成字段引用、`entry` 绑成条目 id、`integer`、`enum` 绑成字面值、`text` 绑成字符串字面值（只能出现在 `<V expr="$label" />` 里，作为值输出）。作者写的属性值从不进解析，所以写进 `label` 的 `<V …>` 只是字。段的 `when` 写一个属性名：作者没写这个属性时整段不出；可选属性的参数只许出现在 `when` 是它的段里，建表时查（避免 `$max != null` 这类三值逻辑恒为未知的写法，审查第 1 条）。各段渲染成纯文字后用一个空格连起来，去掉换行，超过 300 字截断加省略号。

描述的求值走纯文字渲染（`renderBlockPlain`）的同一条路，它产生的 `reads`、`mentions`、问题（`unavailable`、`raw-value` 等）与行键、`text[…]` 的规则都并回这个标签所在的块（审查第 5 条）。不写 `describe` 时自动生成“title：地址属性的显示名 值，……”。第一批：

- `StatBar`：属性 `of`（address，必填）、`max`（address）、`label`（text，只影响画面）；`describe`：`[{text: '一条“<Label of="$of" />”进度条，<V of="$of" />'}, {when: "max", text: '/<V of="$max" />（<V expr="percent($of, $max)" />）'}]`。
- `Pips`：`of`（address，必填）、`count`（integer，1 到 12，缺省 3）、`label`（text）；`describe`：`[{text: '“<Label of="$of" />”一排 <V expr="$count" /> 个圆点，亮着 <V of="$of" /> 个'}]`。

### 3. 内核接线（`packages/nb-canon/src/`）

- **世界是登记表的唯一来源**（审查第 9 条，同 `canon.components`）：项目入口建表、经 `setRegistries` 交进世界；世界服务加 `tags` 读取（声明、诊断、`digest`，带读取戳）。浏览器的检查与界面、服务端的 `canon_tags`、去值、被拒附用法都读它；浏览器自己只收 `canon.tag-views`（组件）。`inputChanged.what` 的封闭联合（`shared/contracts.ts` 两处）加 `"tags"`，浏览器收到后重读 `tags` 与文字的值表。不推动 `lines.advance`。读取输入摘要加 `tags`。
- **属性角色收成一个查询**：`attributeRoles(tagName, tags)` 给出每个属性是地址、条目 id、式子还是普通值。要改经它的地方（审查第 6 条补全）：`grammar/check.ts` 的 `RULES`；`render/syntax.ts` 的 `meaningOf`；`render/render.ts` 的 `collectStatic`；`grammar/text.ts` 的 `rewriteEntryIds`（对任何标签改写 `expr`、`test` 的那段改成按角色）与 `DECORATION_ATTRIBUTES`（第二份装饰表，并进内置规则）；`world/references.ts` 的 `replaceTextTempIds`（`ReferenceContext` 加 `tags`，由 `world.ts` 的写入调用）；`world/entry-edits.ts` 的读回核对（同一函数，同一张表）；`sample/convert.ts`；浏览器的 `web/entry-chip.ts`、`web/entry-chip-edit.ts`、`web/lab/EntryTextEditorFixture.vue`；`backend/agent-entry-text.ts` 的 `valuesOf` 与 `DECORATED`（不再把作者写的 `label` 当装饰）。`rewriteEntryIds(text, map, tags)` 的登记表参数必填（可传 `null`），让调用方编译期被找到。
- **检查**：`CheckOptions.registered` 换成 `tags?: TagRegistry`。登记的标签按声明查：自闭合（带中间文字的报“中间的文字是程序加的”）；没声明的属性与重名列出能写的属性；缺必填；值按类型（地址过 `parseAddress`、`entry` 非空、`integer` 按上面的写法且在范围、`enum` 在选项、`text` 不超长、不含双引号与换行）。字段存不存在不在写入时查（同 `V`）。这些问题都带 `excusable`（基线里有规范写法相同的就放行，决定 3）。问题新增字段 **`tagName`**（现有的 `tag` 是标签序号，基线放行靠它，不改，审查第 7 条、前端 F6），经 `CheckProblem` → `SyntaxProblem` → 世界的 `Problem`（`world.ts` 两处现拼）→ `agent-text.ts` 传到工具层。
- **分析缓存分两层**：基础层照旧按源文缓存、不看登记表，非内置名的标签不论写成什么样（`self`、写坏的、代码里的）都记 `{kind: "custom", name}`；绑定层 `bindTags(analysis, tags)` 处理**全部**非内置名（写坏的照旧报 `tag-malformed`、字面位置的写坏标签照旧让纯文字报 `syntax`，审查第 8 条），结果按 `Map<digest, WeakMap<BlockAnalysis, Bound>>` 记，只留最近两份登记表。
- **两个检查入口都带登记表**：写入（`world.ts` 的初值与补丁）与预览（`render/entry.ts` 的按源文字渲染，rendering 输出 16）。
- **基线放行**：`unregisteredTags` 改成“活的、自闭合的、非内置名”（`existingCustomTags`），属性对不上新声明的旧标签同样放行。
- **三种渲染**（rendering 输出 7、8、15）：作者的值表多一种项 `{tag, start, registered: true, attributes, values: {地址 → 同 V 的值项}, description}`，属性对不上声明的给 `{tag, start, invalid: 问题码与参数}`，没登记的照旧 `needsPlugin`；给 Agent 的写成 `<StatBar of=… max=…>描述</StatBar>`，属性对不上的写成 `<StatBar …>（写法与登记不符：原因）</StatBar>`；纯文字写描述，`reads` 记地址属性、`entry` 属性的条目、`reads` 与描述求值读到的字段，`mentions` 记描述里的 `Ref`。属性对不上的、没登记的，纯文字照旧报 `unknown-tag`（写手简报整块扣）。
- **去值**：`stripEntryText` 用世界交来的登记表，带中间文字的登记标签换回自闭合（不改 rendering 输出 19“没登记的带内容写法不放行”）。

### 4. canon 插件宿主（`packages/neuro-book/src/plugins/canon/`）

- `shared/tags.ts`：两个贡献点；`shared/contracts.ts` 导出与 `tags` 读取的合同。
- `plugin.ts` 的清单交 `StatBar`、`Pips` 的声明；项目入口 `backend/plugin.ts` 收 `canon.tags`、建表、经 `world-host.ts` 交进世界，诊断并进世界快照（同 `canon.marks`）。照 `setComponents` 写全三处：打开世界时的初始选项、打开期间到的登记（`usedAtOpen`、`missed`）补交、`dirty` 的种类加一项（审查第 12 条）。
- 服务端入口的 `canon_tags`、去值、被拒附用法经世界的 `tags` 读取，不现读声明。

### 5. Agent 工具（`backend/agent-tools.ts`、`agent-text.ts`、`agent-entry-text.ts`）

- 新工具 `canon_tags`（只读，参数 `{name?, entry?, at?}`）：不带参数列出内置的四类与登记的标签，一行一个；带 `name` 给完整用法（用途、作者看到什么、属性表与不写时怎样、读哪些字段、例子；带 `entry` 时按这个条目在 `at` 的值读回例子，并列出这个条目上的字段地址）。
- `canon_write` 的说明只留内置标签的写法，加一句“插件登记的标签（进度条等）用 canon_tags 查”。
- 写入被拒（`validation-failed`）且问题带 `tagName` 时，回话附这个标签的用法（只附第一个，至多 600 字，由声明生成）；没登记的名字列出能用的标签名。
- 写入成功**不附**读回（审查第 10 条：回话刻意不在写后读，读到的未必是这次写的那一版）；读回例子靠 `canon_tags` 带 `entry` 与 `canon_read`。
- `$代号` 换成临时 id 经属性角色查询（`entry` 属性也换）。

### 6. 作者界面（`web/`）

- **组件收件处** `web/tag-views.ts`：同 `ComponentViewRegistry`（第一次用到时 `load()`，只加载一次，撤回与失败时回退）；它与世界的 `tags` 读取变化时，经编辑器插件的元事务让小块重画（节点视图本身不订阅，前端 F2）。
- **小块里挂组件**（前端 F1）：照 nb-markdown 的 `image-views.ts`，用 `render(h(…))` 带宿主的 `appContext` 挂进节点视图的面，节点视图写 `destroy` 卸载；`paintChip` 对标签小块不再整面写 `textContent`。`EntryRichInput` 交给编辑器的宿主带 `appContext`。条件支里的小块同样在重画时卸载旧的。插件组件渲染抛错时退回“没有界面”并在悬停里写原因；组件的面设 `inert`，里面不放可聚焦的东西（焦点与选中只在外框上）。
- **数据**：值表是唯一的状态来源（正常、有问题、需要插件）；组件收 `{attributes, values, description}`，`values` 的每项同 `V` 的值项（未知、不完整、读不到照写）。刚插入、改完属性、值表还没回来时，用现有小块等值的状态，不闪成别的状态。
- **四种状态**：正常；需要插件（没登记，现有）；没有界面（有声明、组件没加载或加载失败：灰色小块写名字与描述）；有问题（属性对不上：用警示的令牌画外框与图标，文字仍用正文色，悬停写第一个问题）。各状态之间的过渡写进同名 `.md` 的“状态”，令牌照 UI 规范。选中框规则覆盖新的面。
- **`display: "block"`**：只在标签独占一段时画成块；在段中间、表格单元格、条件支里照行内画。
- **插入**（前端 F3，照现有“应用才插入”）：“插入值”与 `{` 的列表最后一组是“插件的标签”（标题、图标，按标题与用途筛）。选一个后：有必填地址属性的先选本条目的字段（复用 `{` 的字段列表与它的取消行为），然后在光标处打开属性浮层；没有必填属性的直接打开浮层。点“应用”才插入，插入后光标在新小块后面（author-ui 输出 48）。必填没填、值不合时“应用”不可用，浮层的状态行写原因；回车在能应用时应用。
- **属性浮层**：按声明出控件——地址用字段选择器（下面一行写这个字段现在的值，同演示）、`entry` 用条目选择器、`enum` 下拉、`integer` 数字框（按第 1 节的写法校验）、`text` 文字框（拦双引号，现有 `quoteProblem`）。改已有的标签时，没声明的旧属性列在下面、各带“去掉”，不去掉就原样留着（同 `entry-chip-edit.ts` 的“不改的属性逐字保留”）。应用前整篇过一遍浏览器里的检查（`web/entry-check.ts` 带登记表，登记表变化时重算）。浮层里嵌 `Select`、`SearchSelect` 时点候选会不会关浮层，S5 开工先在 Lab 里试，不行就都用 `SearchSelect`。
- **阅读视图**：标签小块整体是一个按钮，点开浮层列出它读的字段，每个值是同阅读视图的值按钮（来历照常，author-ui 输出 10）。
- **文案**：作者看到的标题与属性名按语言取，照 `canon.component-views` 的约定键（`tagViews.<id>.title`、`tagViews.<id>.attributes.<属性>`），没有时用声明里的中文；内核的问题按问题码在浏览器里译成文案。新文案（插入组名、四种状态、浮层的状态行与“去掉”）进 zh、en 两份目录。
- `StatBar`、`Pips` 的组件放 `web/components/tags/`，各带同名 `.md`、dom 测试与 Lab 场景（四种状态、英文、390 宽）。实施前请 omp `@designer` 看演示截图与 Lab 稿，主会话取舍（开发者 11-26 定）。

## Spec 与文档改动

- 新增 `docs/specs/canon/tags.md`（`canon.tags`，planned）：两个贡献点、声明形状、校验与诊断、撞名、描述模板与参数（描述模式、`Label`、`when`）、世界的 `tags` 读取、内置的两个标签；注册进 `docs/specs/README.md`。
- `canon/rendering.md`：白名单表“登记的标签”一行；输出 7（值表的新项）、8 与 9（带描述、属性对不上的写法）、15（纯文字与 `reads`、`mentions`）、16（预览带登记表）、19（按声明查、基线改“非内置”、属性对不上的放行与画法）、22（去值）。
- `canon/agent-tools.md`：第五个工具 `canon_tags`；被拒附用法；`$代号` 对 `entry` 属性。
- `canon/author-ui.md`：输入与前置条件加 `canon.tag-views` 与 `tags` 读取；输出 10（标签小块的值按钮）、48（四种状态、插入与属性浮层）。
- `canon/model.md` 输出 36：读取输入摘要加 `tags`；`inputChanged` 的种类。
- 组件同名 `.md`：`EntryRichInput.md`、`EntryText.md`，新组件 `StatBar.md`、`Pips.md`。
- 合入后在 t02 `plan.md` 的“后续 Task”里把 t04 那条标成已由本 Task 做完（只追加一句）。

## 切片

| 片 | 内容 | 对应设计 | 自跑验证 |
|---|---|---|---|
| S0 | 探针：描述模式下 `$` 参数在 acorn、`parseAddress`、式子检查里的读法与不影响存下的地址；`Label` 与 `when`；登记标签的带描述写法与去值往返；同一次渲染只读一张表。结果写进 `evidences/probes.txt`。Spec 按上一节写成 planned 交开发者过目 | 1、2 | 探针脚本 |
| S1 | 内核：声明与校验、`buildTagRegistry`、属性角色查询（先按第 3 节清单逐处收拢）、检查带登记表与 `tagName`、缓存分层、两个检查入口、基线改“非内置” | 1、3 | `bun test` nb-canon 相关文件 |
| S2 | 内核：描述模板与参数、三种渲染、`reads` 与 `mentions`、去值、`tags` 读取、输入摘要与 `inputChanged`；剧情插件的简报关卡加一条真实测试（测试里登记一个带 `entry` 属性的标签指向要扣的人，整块被扣） | 2、3 | nb-canon 测试、`plot/core/brief` 测试；变异：删掉“`entry` 属性记进 `reads`”一句 |
| S3 | 宿主：两个贡献点、项目入口建表与交进世界（初始、补交、`dirty`）、诊断、`StatBar`、`Pips` 的声明 | 4 | canon 后端测试、类型检查 |
| S4 | Agent：`canon_tags`、说明改写、被拒附用法、`$代号` | 5 | `agent-tools.test.ts` 等 |
| S5 | 作者界面：组件收件处、小块挂组件与四种状态、插入、属性浮层、阅读视图的值按钮、浏览器检查带登记表、文案、两个组件与 Lab | 6 | canon dom 测试、Lab 挂载测试、类型检查 |
| S6 | 收口：e2e、开发服务走查、Spec 逐句核对后晋升、记录 | — | 见“验证” |

S1 与 S2 提交后合成一个范围做快速审查；S3、S4 一起派一个 Sonnet；S5 派 Sonnet 前端审查。

## 验收映射

- `canon.tags` 新 Spec 的各输出：nb-canon 的 `registry.test.ts`（新）与 canon `shared/tags.test.ts`（新）。
- rendering 输出 7、8、9、15、16、19、22：nb-canon 渲染与检查的测试（现有文件加用例）；输出 15 的 `reads`、`mentions` 另由剧情插件的简报关卡测试覆盖。
- agent-tools 的 `canon_tags`、被拒用法、`$代号`：`agent-tools.test.ts`；内核写入的临时 id 替换与读回核对：nb-canon 写入测试。
- author-ui 输出 10、48 的标签小块与插入：`EntryRichInput.dom.test.ts`、`EntryText.dom.test.ts`、组件的 dom 测试；e2e `canon-write.e2e.ts` 加用例（子代理写）。
- model 输出 36：nb-canon 服务的输入摘要测试。

## 验证

- 每片：上表的自跑命令；内核片另跑 `bun run typecheck`（nb-canon 与 neuro-book）。
- 合入前 e2e：`canon-write.e2e.ts`、`canon-character.e2e.ts`、`canon-author.e2e.ts`（基线在 S1 开工前于起点跑一遍记下；`canon-character` 第 219 行是原有失败）。实施中只重跑改到的文件。
- 开发服务上走一遍：插入进度条、改属性、看 Agent 视图与 AI 视图里的描述、阅读视图点开标签看来历。
- 真实模型的小评测（可选，按 t02 的做法）：只给 `canon_tags` 与被拒用法时，模型能不能写对两个标签；不过线只改用法文字。
- 未验证的边界：第三方插件晚激活期间的写入（世界是唯一来源以后，各处判定一致；晚到前写的按没登记拒收，作者重试即可）。

## 测试分工

e2e 由 Sonnet 子代理在自己的 worktree 写（从 Work 分支开，只改 e2e、辅助函数与 Lab 场景），S5 开工前先派第一段（用例先于实现，先会失败），S5 做完再派新的子代理跑、修。e2e 覆盖正常的插入、改属性、阅读视图、需要插件（样本里存一个没登记的标签）；没有界面、有问题两种状态由 Lab 场景与 dom 测试覆盖（e2e 里造它们要停插件或改声明，运行时没有单独的停启接口）。沿用现有小块的钩子：

- 标签小块：`data-entry-chip="tag"`、`data-chip-tag="<标签名>"`、`data-chip-state` 加 `needs-plugin`、`view-missing`、`invalid` 三个值；读屏名是描述。
- 插入列表里的标签项：按菜单项的文字定位（同现有 `{` 列表的写法；S5 开工时核对 `SuggestionMenu`、`DropdownMenu` 能不能带 `data-*`，能就加 `data-insert-tag`）。
- 属性浮层：沿用 `data-chip-popover`，控件 `data-chip-attr="<属性名>"`。

## 不做与风险

- 不做：容器标签与带内容的写法；通配与遍历（读一个模块的全部字段）；读别的条目字段的地址属性（`entryFrom`）；插件代码出口（读插件自己的存储）；按名字猜的预填；标签版本；`Field` 字段行；章节正文里的标签（章节另有 `markdown.dialects`）；“默认版式里的现成例子”这条学习途径随模块版式的 Task 做。
- 风险：属性角色漏收一处（第 3 节列了清单，`$代号`、`reads`、读回核对都有测试兜底）；节点视图里挂 Vue 子树的寿命（照 `image-views.ts` 的先例，撤销重做、条件支重画都有 dom 测试）；模块视图是交互视图，“只读展示”撑不住版式（本 Task 只保证声明与读法不挡路）；读取输入摘要加了 `tags`，插件启停会让挂着的读取戳作废一次（Agent 重读即可）。

## 计划审查的处理

两份审查（内核与 Agent 16 条，作者界面 11 条）都按“成立，要改”处理，已改进上文：

- 内核：1（`when` 段代替 `$max != null`）、2（只在描述模式里认 `$` 参数）、3 与 4 与 13（去掉花括号占位，条目名用 `Ref`、字段名用 `Label`、文字参数用 `V expr`）、5（描述求值的引用与问题并回块）、6（属性角色清单补全，`ReferenceContext` 加 `tags`）、7（新字段叫 `tagName`，列出四层）、8（绑定层处理全部非内置名）、9（世界是唯一来源，`tags` 读取，`inputChanged` 加一项）、10（成功不附读回）、11（属性名、整数写法、声明一致性、描述只许段落）、12（摘要用稳定序列化，宿主三处）、14（预览入口、Agent 视角的不符写法）、15（声明加 `looks`）、16（默认版式的例子写进“不做”）。
- 作者界面：F1（照 `image-views.ts` 挂组件、`destroy`、`appContext`、`inert`）、F2（元事务重画、值表唯一来源、等值状态）、F3（应用才插入、光标在后、必填全填才能应用）、F4（旧属性原样留、整数校验、浮层嵌选择器先在 Lab 试、停用写原因）、F5（阅读视图的值按钮、块级只在独占一段时、渲染出错的兜底）、F6（`tagName`、`excusable`、登记表变化时重算）、F7（作者文案按语言取、问题码译文、新文案清单）、F8（沿用 `data-chip-*`、难造的状态交给 Lab 与 dom 测试）、F9（地址控件下写现在的值）、F10（状态过渡写进 `.md`、警示令牌只用于外框与图标）、F11（并入上述各项）。

### omp 计划审查（`@review`，在 S2 提交时处理）

[报告](evidences/plan-review-omp.txt)审的是 plan-v2 的固定副本，共 14 条：1 条阻断，11 条重要，2 条建议。按当时的实现逐条重跑后，处理如下：

- **已在 S2 改掉**：
  - 02：装饰转义加反斜杠，写成 `&#92;`，并做了变异检查；rendering 输出 9 同步。
  - 05：条目参数只能写在 `Ref` 里，式子里的拒收；补了用例，tags 输出 5 同步。
  - 08：登记表摘要计入属性的声明先后；tags 输出 4 同步。
  - 11：整数界限限安全整数，选项要写得进属性；tags 输出 1、3 同步。
  - 12 的一半：例子必须恰好是一个本标签的自闭合写法。
  - 模型侧：model 输出 36 的 `tags` 改为登记表摘要的 SHA-256，不把整份声明放进每次读取的摘要输入。
- **当时已不成立**：01。有缺省的整数不受 `when` 限制，描述模式也不跑 `no-field-expression`。次数点的缺省模板能登记，也能写出“一排 3 个圆点”，已补用例。
- **S3 做**：
  - 10：贡献点的 `validate` 只查身份与位置，语义校验交给建表，被拒的才进得了世界的诊断。用真实宿主一路验到 `tags` 读取。
  - 13：次数点的描述与组件对越界值用同一条规则，在 S3 写声明时定。
- **S4 做**：
  - 03：依赖登记表的翻译（`$代号`、去值）随请求带上所用表的摘要，进单写者队列后核对，换代就要求重读。
  - 12 的另一半：`canon_tags` 的动态例子由世界按一次读取渲染，不在工具里另拼。
  - 14：单块续读的游标绑定读取戳，登记表换代后旧游标失败，要求从第一页读。
- **按先例接受，写进 Spec**：09。给已有事件加种类不升合同版本（先例是给 `inputChanged` 加 `marks`）。老页签丢掉不认识的种类，刷新后照常；写进 project 的“边界与兼容”。
- **接受取舍，写进 tags 的“不承诺”**：
  - 04：块里登记的标签很多时，描述可能撑破远程预算或去值前的上限。
  - 07：登记表不分页。
  - 06：名字登记以前写下的坏写法，登记后要先改掉才能整块提交。

  这三条都要很极端的数据才会碰到，收益比不上加机制的代价。

### S1、S2 的实现审查（Opus 与 omp `@review`，修正在 `d62615633`）

报告：[Opus](evidences/impl-review-s1s2-opus.txt)（10 条：1 条阻断、4 条重要、5 条建议）、[omp](evidences/impl-review-s1s2-omp.txt)（15 条：13 条重要、2 条建议），两份有 9 条重合。两份到齐后一起归类，成立的都改了，用例补在暴露缺口的那条行为里；兜底的 6 处各做了一次变异检查，都被用例抓到。

改掉的：

- 原型链上的属性名（`constructor` 这些）绕过白名单：标签名与属性名只认表自己的键，临时 id 的映射也一样。临时 id 映射这一处 base 上就有。
- 字面位置里写坏的登记标签名，纯文字也报 `syntax`。
- 地址属性与固定读取不许写 `text[…]`，所以描述不会写出别的块的源文。
- 属性不合的问题带原因与属性名，作者值表照传；`tagName` 经 `SyntaxProblem` 传到世界的问题；警示与描述同一个 300 字上限。
- 描述的收尾：
  - 截断按字符，不切开代理对；回车也当换行去掉。
  - 自动描述的标题照字写，条目属性也写进去。
  - 模板拒收转义、字符引用、带内容的标签、重复属性、同写 `of` 与 `expr`、没声明的参数。
- 建表：
  - 枚举没写选项时只拒这一条，不让整张表建不出来。
  - 模板与例子限 1000 字；例子要是规范的自闭合写法，并过块级检查。
  - 贡献 id 必须恰好是“插件 id + . + 标签名”。
  - 声明复制后冻结。
  - 诊断排序；空表与只登记一个标签的表用同一个摘要算法。
- 静态读取与提到的兜底补了用例：没生效的分支、字段值是引用的情形。

去掉的：描述里式子引用的换址层。地址属性禁写 `text[…]` 以后它写不出反例，行键由块的静态收集按写了的属性记上。

留到 S4：`agent-entry-text.ts` 的 `DECORATED` 与 `valuesOf` 改按规则表判装饰（Opus 第 8 条、omp 第 15 条）。

### S3 的实施记录（`7b4448e2c`）

- 贡献点放在 `shared/tags.ts`。`canon.tags` 的 `validate` 只查身份，规则交给世界建表查（omp 计划审查第 10 条），用探针插件在真实项目子进程里核对过。内置声明叫 `BUILTIN_TAG_DECLARATIONS`，免得和 nb-canon 里的内置语法标签名单 `BUILTIN_TAGS` 撞名。
- 次数点越界（omp 计划审查第 13 条）：亮着的个数取整、限在 0 到 `count` 之间，描述里写成 `min(max(floor($of), 0), $count)`；S5 的组件照同一条规则画。
- 新发现，留给 S4：登记标签的字段读不到时，按纯文字的规则那一处留空，给 Agent 的描述成了“一条“”进度条，”，看不出字段读不到。内置 `V` 有 `unavailable` 装饰，登记标签没有对应的信号。S4 定 `canon_tags` 与描述的写法时一起处理（候选：读不到时开闭之间改写原因，或者给开标签加 `unavailable`）。

### S3 的审查（Sonnet，[报告](evidences/impl-review-s3-sonnet.txt)，修正在 `3461a6e1e`）

5 条：1 条重要、4 条建议。处理如下：

- **已改**：
  - 内置两个标签的真实声明补了用例（`shared/tags.test.ts`）：越界与读不到，次数点的取整限界做了变异检查。
  - 两个文件头补上了标签。
  - Spec 写明 `label` 最多 40 字。
- **并入 S4**：字段读不到时，给 Agent 的描述是残句：进度条带上限时是 `一条“”进度条，/（）`，次数点中间留两个空格。纯文字有 `unavailable`、作者值表有原因，只有 Agent 没有信号。`canon.test.ts` 里断言的两个残句（`'一条“”进度条，'`、`'仪表：'`）到时一起改。
- **S5 开工前定**：
  - `canon.tag-views` 和 `canon.tags` 都没有译名约定键的挂钩，author-ui 输出 48 要求标题与属性名按语言取。
  - 样本世界（`scripts/canon-sample.ts`、`testing/text-scene.ts`）没有接内置标签。Lab 与 e2e 要用时接上。
- **按先例接受**：`world-host` 打开期间补交与 `dirty` 合并这两处没有用例，另外三种登记也没有。审查者用真实的 `createWorldHost` 实测过，行为一致。

## 2026-11-29 重排（开发者：先做界面，Agent 工具最后做）

开发者定的先后见 [Work 的决定表](../../README.md#决定)。原 S4 拆成两半：

- **随 t06 合入（S4a）**：写入一侧接上世界的登记表。11-29 用真实世界实测（临时探针，用 `agent-tools.test.ts` 的场地）：块里有 `<StatBar of="character.性格" />` 时，`canon_read` 读到 `<StatBar of="character.性格">一条“性格”进度条，冷静</StatBar>`，改一个字整块交回被拒（`validation-failed`：`<StatBar> takes no content`）。界面一能插登记标签，Agent 就改不动那一块，所以这段不能推后。做：`agent-tools.ts` 三处 `{tags: null}` 换成世界的登记表（去掉读时加上的描述、`$代号` 在 `entry` 属性里也换）；`agent-entry-text.ts` 的 `DECORATED`、`valuesOf` 按规则表判；翻译带所用登记表的摘要、进单写者队列后核对（omp 03）。
- **推到 [t07](../t07-tag-agent-tools/README.md)**：`canon_tags`（含按一次读取渲染的动态例子，omp 12）、`canon_write` 说明改写、被拒附用法、读不到时给 Agent 的信号（连同 `canon.test.ts` 里两句残句的断言）、单块续读游标绑定读取戳（omp 14）。

新的顺序：

| 片 | 内容 | 审查 |
|---|---|---|
| S5 | 作者界面（原计划第 6 节），先请 omp `@designer` 看方案；样例里放进度条、次数点等 [w00039 t46](../../../w00039-novel-writing-plugins/tasks/t46-dev-sample-xingxia/README.md) 合入后，在星瑕样例上加一层 | Sonnet 前端 |
| S4a | 上面那一半 | 碰单写者队列：Opus 先审、omp `@review` 后台 |
| S6 | 收口：e2e、Spec 晋升（Agent 的条目留 planned、标到 t07）、记录、合入 | — |

### S5 开工前的设计顾问（omp `@designer`，[说明](evidences/designer-s5-brief.md)、[意见](evidences/designer-s5.txt)）

15 条，主会话取舍以后照下面做（改了上文第 6 节的地方以这里为准）：

- **块级与行内**：标签独占一段、声明是 `display: "block"` 时画成块，铺满内容列、上限约 480 像素，去掉重的外框；其余照行内，行内高度不超过行高。
- **四种状态分得开**：需要插件（没登记）是虚线灰框、缺件图标加标签名，同时改掉它与行内代码撞脸的样子；没有界面（声明在、组件没加载、加载失败或渲染出错）是实线浅灰框、标签图标加描述句；有问题只用警示色画外框与图标，点开浮层时出问题的属性排最前、标出来；等值时画成与目标同尺寸的骨架，不先放文字再缩回。
- **插入少一步**：不再先选字段再开浮层，选了标签就在光标处开属性浮层，焦点落在第一个必填属性、字段选择器直接展开；点“应用”才插入（照旧）。列表里标签项的右边写用途的短句，不写 `<StatBar>`，源文字的名字只参与筛选。
- **属性浮层**：字段控件显示“数值 · 魔力”，下面一行“现在是 1,200”，地址只在悬停里；底部左边“删掉”，右边“取消”“应用”，应用不了的原因写在按钮上面一行；声明外的旧属性在底部单独一区、各带“去掉”（不做“全部清理”：插件大改属性很少见）。
- **阅读视图**：标签小块不画常驻的按钮框，悬停才显出可点；只读一个字段时点开直接是值与来历入口，读几个字段时浮层里逐个列出、各带最近改动的章。
- **进度条**：行内总高不超过 22 像素、轨道 6 像素高、48 到 64 像素宽，数字 `1,200/3,000` 紧跟右边；块级两行，上行左名字右数字（等宽数字），下行通栏 8 像素轨道，390 宽照样成立。值越界：超过上限画满并写出实际数，负数画空，上限是 0 或没有上限时不画比例；值不是数时退成文字。值未知时轨道画成虚线占位，数字写“—”；没写上限时写“未设上限”，不当成 0。
- **次数点**：亮的实心、没亮的空心描边，看得出总数；行内 6 到 8 像素、块级 10 像素；行内超过 5 个、块级超过 10 个时折成“一个点加 `8/12`”。值未知时画虚线空圈。
- **动效**：只给填充长度、点的实空、悬停与选中的颜色加短过渡（令牌里 120 到 180 毫秒那一档），不做引起宽高变化或位移的动效，状态切换（等值到正常、行内与块级、出问题）不动画；减弱动效时都不过渡。
- **插件组件的约束**：组件拿宿主的语义色令牌、继承字体，行内的高度由宿主的外框限住，写进 `tags.md` 给插件作者的那一节；渲染抛错落回“没有界面”，不影响整个编辑器。
- **不做**：块级标签“退格先选中再删除”（与现有取值小块一致，不另加）。

测试分工的钩子随之改：插入不再经过字段列表；`data-chip-state` 另加 `pending`（骨架），属性浮层里出问题的那一项带 `data-chip-attr-problem`。

### S5、S4a 的实施记录（`566695edc` 到 `0a47f4a94`）

- **界面**：`web/tag-kit.ts`（世界的 `tags` 读取建登记表、`canon.tag-views` 的收件处）、`web/tag-mount.ts`（节点视图里挂插件组件，外包出错兜底）、`web/tag-form.ts`（属性浮层的行与第一处问题）；小块分出 `tag` 种类与 `needs-plugin`、`view-missing`、`invalid`、`pending` 几种状态；`{` 列表与“插入”菜单的最后一组是“插件的标签”；阅读视图的标签是按钮，浮层列出它读的字段，点值在浮层里看来历。内置的 `StatBar`、`Pips` 组件放 `web/components/tags/`，Lab 场景在 `web/lab/tags.scenes.ts`（各状态、块级、英文）。
- **首屏**：`tag-kit.ts` 随浏览器入口在首屏加载，第一版从 grammar 主入口引了 `tagRegistryFromRead`，`check:dist` 拦下（首屏带了解析器），改成就地建索引、只引类型。
- **样例**：星瑕加一层 `tags`（`src/server/dev/xingxia-tags.ts`，星瑕主文字末尾放进度条与次数点），开发样例带上，命令行加 `--tags`。
- **e2e**：Sonnet 子代理先写的 `e2e/canon-tags.e2e.ts`（5 条，插入两条入口、改属性、阅读视图、需要插件）并进 Work 分支；实现后 5 条全过。用例按猜的菜单层级与“放弃”按钮写的两处，照实现改（“插入”菜单的标签在“插件的标签”下一级；没改动时离开是“取消”）。
- **S4a**：`agent-tools.ts` 的 `Context` 带世界的登记表（`contextOf` 多读一次 `tags`），三处 `agentBlockText` 用它；`replace` 的 `find` 带登记标签的闭标签时同样请它重读。omp 03（翻译带登记表摘要进队列核对）没另加机制：写入带的读取戳的输入摘要已含登记表（model 输出 36），内核在单写者队列里比读取戳，登记表换了就拒成 `stale-read`。`valuesOf` 只认 `V`（只有它有值），不改。新用例“读到带描述的写法、改一个字整块交回照收”做了变异（把 `tags` 换回 null 就失败）。
- **验证**：neuro-book 类型检查、`governance:check`；canon 与开发样例的 bun 测试 315 项、canon 与 Lab 的 vitest 331 项、nb-canon 947 项都过；`canon-tags.e2e.ts` 5 条过。审查：前端、后端各派一个 Sonnet（S4a 最后没碰内核的写入队列，按派发规则用 Sonnet）。

### S5、S4a 的审查（Sonnet 两份：[前端](evidences/impl-review-s5-frontend-sonnet.txt) 19 条、[后端](evidences/impl-review-s4a-backend-sonnet.txt) 8 条，没有阻断）

要改：
- 前端 1：阅读视图的标签浮层按当时的块重算，标签不在了就关上、清掉浮层里的来历。
- 前端 2：有问题的小块悬停写第一个问题（按问题码译成文案，不放内核的英文原句），没有界面的写原因；有问题的除了警示色另加波浪下划线（状态不只靠颜色）。
- 前端 3：补 dom 测试（富文本里五种状态与挂组件、阅读视图的标签浮层），更新 `EntryRichInput.md`、`EntryText.md`、`EntryTextEditor.md`。
- 前端 4：节点视图从登记标签换成别的小块时清掉 `data-chip-tag` 与块级的类。
- 前端 6：组件换了（重新交付）以后重试，不因上一个组件出过错一直画“没有界面”。
- 前端 7：标题与属性名按语言取：`canon.tag-views` 的声明带 `title`（约定键 `tagViews.<本地 id>.title`）与可选的属性名，canon 的两个内置标签在目录里写中英文；没有时用 `canon.tags` 声明里的中文。
- 前端 9：没定义的 `--border-default` 换成定义了的令牌（原有三处一起改）。
- 前端 10、18：登记表还没读到时画等值，不先闪成“没有界面”；值不算时画“没有算”，不一直是骨架。
- 前端 12：文字属性的长度与内核同一个算法（UTF-16 长度）。
- 前端 13：没登记的标签（没有声明）点开仍只给原文与“删掉”，不给属性表单。
- 前端 14：阅读视图浮层里给模型的描述不上界面（读屏名里有）；属性浮层不放 `doc` 说明行（界面不靠说明文字）。
- 前端 15：删掉没用到的 `firstAttribute`；“应用”为什么不能用写在 `role="status"` 里，应用之后的问题才是 `alert`。
- 后端 1：补 `create`、`addBlock` 带登记标签描述的用例。
- 后端 2：`Context.tags` 的注释写清前提（带了读取戳的写入才在队列里核对；只建新条目、只写版本号的由内核按当时的登记表拒收）。
- 后端 3：标签样例改用内核的 `addBlock` 操作取块 id，不手写。
- 后端其余：读工具不读 `tags`（只有写入要）；`replaceInBlock` 的登记表参数改成必填；`AGENTS.md` 补 `--tags`；`registry.ts` 的注释与 `tag-kit.ts` 一致。

接受、记下：
- 前端 5：块级只在节点视图重画时判定，同一段里打字不重算。内置的两个标签都是行内，块级只有第三方的声明才会用到；到 t08 模块版式里块级的标签多了再做。
- 前端 8：`entry` 属性用文字框、整数用文字框加数字键盘，没有条目选择器。内置标签没有 `entry` 属性；条目选择器随 t08 做，`author-ui` 那一句留 planned。
- 前端 11：条件支里的登记标签在富文本里画成写标题的文字小块，阅读视图里一律行内。写进 Spec。
- 前端 16、17：每次重画整面重写、第一次读登记表就加载全部登记标签的界面：标签只有几个，收益小。
- 前端 19：e2e 的断言按排除法写，正常状态有 `data-chip-state="value"`，不再改。
- 后端 4、5 的“读不到登记表与改了描述时给 Agent 的提示”：属于 t07 的“给 Agent 的信号”。

### S5、S4a 审查的修正（`65d523578` 到 `0b769116c`）

- 后端：写入工具才读登记表；`replaceInBlock` 的登记表参数必填；样例改用内核的 `addBlock`（要带 `baseVersion`）；`agent-tools.test.ts` 的登记标签用例补上新建与加块两条路径，两处接线各做一次变异都被测到。
- 前端：
  - 标签的作者界面文字按语言取：`canon.tag-views` 的声明带 `title`（约定键 `tagViews.<本地 id>.title`）与可选的 `attributes.<属性>.label`，形状不合的不收；内置两个标签的中英文在 canon 的目录里；`TagKit.names` 先取界面声明、再退回 `canon.tags` 的中文；共用的 `tag-words.ts` 给富文本、阅读视图与“插入”菜单用。
  - 有问题与没有界面写原因：写法问题按问题码译（`tag-form.ts` 的 `tagMismatchWords`），悬停与读屏名里写；没有界面分“没交界面”“界面出错了”；有问题另加波浪下划线。
  - 状态：登记表还没读到时照等值画；整篇不算时是“没有算”；节点视图换给另一种小块时清掉 `data-chip-tag` 与块级的类；渲染出错按“组件与值”记，组件重新交付或值换了再试。
  - 浮层：阅读视图的标签浮层只记哪一处，内容从此刻的块里现取，标签不在了就关上并清掉里面的来历；没登记的标签点开只给原文与“删掉”；“应用”不能用的原因放进 `role="status"` 的次级色一行（`data-chip-blocked`），被拒的原因仍是 `alert`；属性浮层不放声明的 `doc`，阅读浮层不放描述；“插入”列表不再写用途（给模型的中文）。
  - 文字属性的长度按 UTF-16，条目属性只写空格算没写（同内核）；`--border-default` 换成 `--border-color`（原有三处一起）；删掉 `firstAttribute`。
  - 测试：`web/testing/tags.ts`（真实的登记表、`TagViewRegistry` 与 `createTagKit`，世界只换成交 `tags` 读取的替身）；`EntryRichInput.dom.test.ts` 加 7 条、`EntryText.dom.test.ts` 加 2 条；8 处变异都被测到。e2e `canon-tags` 改成在 `data-chip-blocked` 上断言原因。
- 与计划不同、已写进 Spec 的：选了插件的标签直接开属性浮层，字段在浮层里选（计划写的是先弹字段列表）；整数用带数字键盘的文字框；条目选择器留 planned（t08）。

### S6 收口：晋升前逐句核对与补测试

- 两份逐句核对（后端与内核 Opus、作者界面 Sonnet，[后端](evidences/promotion-check-backend.txt)、[前端](evidences/promotion-check-frontend.txt)）。分三类：没实现、与字面不一致、没有测试。
- 查出的代码问题，修在 `61653581a`：
  - 阅读视图里组件出错时不写原因。改成同富文本：小块写描述，悬停写原因；组件或值换了再试。
  - 带着声明外的旧属性改别的属性时，写入检查拒收，界面上显示的是内核的英文原句。现在“应用”不可用，并写明要先去掉哪个属性。
- 与字面不一致的，按实现改了 Spec 措辞：
  - 撞名只在合格的声明之间判；
  - 自动描述写字段的显示名；
  - 换行写成空格，向下取整；
  - 长度按 UTF-16 码元计；
  - 带内容、不是自闭合的整块按出错给；
  - 描述正文里紧贴文字成对的 `$…$` 读成行内公式、整条不登记，作为已知限制写进 Spec。补测试的子代理查出这一条，主会话用真实内核核过。
- 没有测试的，补齐：
  - 前端 11 条：`EntryRichInput`、`EntryText`、`EntryTextEditor` 的 dom 测试，加 e2e 里“回车应用”一条。
  - 后端 10 条，由 Sonnet 子代理在独立 worktree 写，[报告](evidences/promotion-tests-backend.txt)：长度上限、诊断带插件、安全整数、`reads`、正文里的 `$`、按给的源文字渲染、值表三种原因、条目属性空串、世界打开期间到的登记补交、插件停用后按没登记处理。
  - 每条都做了变异，都被测到。
- 补测试的子代理记下一件宿主行为：应用 `startup` 之后才登记的插件，它的顶层贡献不补交给已激活的 canon 接收者。真实产品里插件都在启动前登记，所以没有改。
- 仍标 planned：`canon_tags`（t07）与条目选择器（t08）。“描述里的字段读不到时给 Agent 什么信号”记在 t07，开工时请开发者定。
