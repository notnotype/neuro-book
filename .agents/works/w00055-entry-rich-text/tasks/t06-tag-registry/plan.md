# t06 实施计划：标签登记表

## Context

开发者 2026-11-26 定：插件的展示组件都登记成主文字里的标签（作者在主文字里摆、模型读得到）；登记给四样——作者看到的界面、读哪些字段（不带属性的也要报）、给模型的描述文字、给模型的用法说明；模型靠三样学会用：按需调的标签列表与用法、默认版式里的现成例子、写入检查被拒时附带的用法。t01 的表达力演示（分支 `spike/w00055-t01-expressive`）开发者试过、说“可以了”；2026-11-27 定不另出演示稿，直接写计划。

开发者 2026-11-28 在会话里同意（“没问题”）：

1. 给模型的描述与读哪些字段**由内核按声明算**，插件不交代码；第一版标签只读设定条目的字段，分档措辞（“几乎满了”）不做，给数值与百分比。
2. 第一批登记**进度条 `StatBar`、次数点 `Pips`**；人物卡、形象这类整块的模块视图留给“模块版式”。
3. 插件升级后属性对不上声明的已存标签：画成带警示的小块，悬停写问题、点开按新属性重填，**不挡写入**。
4. 主会话的默认（开发者没有异议）：两个插件登记同名标签时两边都不生效并写诊断；模型查标签用第五个工具 `canon_tags`；插件的界面组件没加载时画成写名字与描述的灰色小块。

依据：[ADR 0064](../../../../../docs/adr/0064-entry-text-uses-tags-and-the-chapter-parser.md) 决策 1（插件可以登记展示用的标签）、[`canon/rendering`](../../../../../docs/specs/canon/rendering.md) 输出 19（登记的标签，planned）与白名单表、[`canon/components`](../../../../../docs/specs/canon/components.md)（`canon.components` 的先例）、[`canon/agent-tools`](../../../../../docs/specs/canon/agent-tools.md)、[`canon/author-ui`](../../../../../docs/specs/canon/author-ui.md) 输出 48。调研：三份只读调研（内核、演示分支、canon 插件）与一份[独立设计](evidences/independent-design.txt)，本计划以独立设计为底稿，差异写在各节。

工作方式：Work 分支 `feat/w00055-entry-rich-text`（worktree `.worktree/w00055-entry-rich-text`）。内核与 Agent 部分主会话写；前端的 e2e 按“测试与业务并行”交 Sonnet 子代理在自己的 worktree 写（见“测试分工”）。每片提交；S1、S2 合成一个提交范围走快速审查（Opus 先审、omp `@review` 后台），S3、S4 派 Sonnet 审，S5 派 Sonnet 前端审查。

## 技术选型

无新依赖。式子与地址照旧用 acorn 与内核的 `parseExpression`、`parseAddress`；声明的形状用 TypeBox（`Value.Check` 两端都能跑，不进 ajv）；作者界面的表单用 nb-ui 的 `Input`、`SearchSelect`、`Select`、`NumberInput`（以 nb-ui 现有为准）。

## 关键设计

### 1. 声明的形状与登记表（`packages/nb-canon/src/grammar/tags.ts` 新增部分或同目录 `registry.ts`，经 `./grammar` 导出）

两个贡献点按 id 配对（同 `canon.components` 加 `canon.component-views`）：

- `canon.tags`：声明，`implementation: "none"`，`idPrefix: "plugin"`；项目、服务端、浏览器三个入口都登记这个点。**标签名就是贡献 id 去掉插件前缀的最后一段**（`nbook.canon.StatBar` 的名字是 `StatBar`），不另设 name 字段。
- `canon.tag-views`：界面，`implementation: "required"`，只收浏览器入口，贡献 id 与某条 `canon.tags` 相同，实现是 `{load(): Promise<Component>}`。

```ts
type TagAttribute = {
    readonly label: string;          // 作者表单与用法里的名字
    readonly doc?: string;           // 给模型的补充说明
    readonly required?: boolean;
} & (
    | {readonly kind: "address"; readonly entryFrom?: string; readonly valueKinds?: readonly FieldKind[]}
    | {readonly kind: "entry"}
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
    readonly describe?: string;                               // 给模型的描述模板（第 2 节）；不写时自动生成
    readonly usage: string;                                   // 用途与适合的场合，一两句
    readonly example: string;                                 // 一个自闭合的规范写法
}
```

- 文字都是一份中文字符串，同 `ComponentDeclaration` 的 `label`、`usageNotes`（不按语言分）。
- 单条校验（贡献点的 `validate`，纯函数 `tagDeclarationProblem`）：形状；名字 `/^[A-Z][A-Za-z0-9]*$/`，不是内置名（`V`、`If`、`ElseIf`、`Else`、`Ref`、`Image`）、不是 HTML 强调与换行名（`grammar/tags.ts` 的 `HTML_NAMES`）；`entryFrom` 指向本标签一个 `entry` 属性；`describe` 能解析、只用 `V`、`If`、`Ref`（不递归登记的标签）、引用的参数都声明过、读到的字段 ⊆ 地址属性 ∪ `reads`；`example` 过得了只登记这一个标签的写入检查。
- 跨条（`buildTagRegistry(contributions)`）：同名的两条都不登记、各写一条诊断（`canon.tags.name-conflict`）；返回 `TagRegistry {byName, digest, diagnostics}`，内容不变时返回同一个对象（按规范化后的声明比较），`digest` 是规范化声明的 SHA-256。

### 2. 描述模板与参数（与独立设计的差异：占位分两种写法，都不拼字符串再解析）

`describe` 是一段条目文字（标签写法），参数有两种出现位置：

- **标签与式子里写 `$属性名`**：`<V of="$of" />`、`<V expr="percent($of, $max)" />`、`<Ref id="$who" />`。`$of` 在 acorn 里是合法的标识符，`parseAddress` 认 `$` 开头的根为参数。求值时按属性类型绑定：`address` 绑成字段引用（带 `entryFrom` 时连同条目），`entry` 绑成条目 id，`integer`、`enum` 绑成字面值，`text` 不许出现在这里。绑定在解析后的结构上做，作者写的属性值不会变成标签。
- **正文里写 `{属性名}`、`{of.label}`（字段的显示名）、`{who.name}`（条目的名字，记进 `mentions`）**：模板先按纯文字渲染成一行，再替换这些占位；替换在渲染之后，作者在 `label` 里写 `<V …>` 也只是字。

结果是一行纯文字（去掉换行，超过 300 字截断加省略号）。不写 `describe` 时自动生成“{title}：{地址属性的显示名} 值，……”。第一批：

- `StatBar`：属性 `of`（address，必填，数）、`max`（address）、`label`（text，只影响画面）；`describe`：`一条“{of.label}”进度条，<V of="$of" />/<V of="$max" />（<V expr="percent($of, $max)" />）`；`max` 没写时括号里的部分不出（模板里用 `<If test="$max != null">`；若 S0 探针显示未写的地址参数不能这样判，改成声明里 `when` 分段，见 S0）。
- `Pips`：`of`（address，必填，数）、`count`（integer，1 到 12，缺省 3）、`label`（text）；`describe`：`“{of.label}”一排 {count} 个圆点，亮着 <V of="$of" /> 个`。

### 3. 内核接线（`packages/nb-canon/src/`）

- **属性角色收成一个查询**（独立设计风险 1）：`attributeRoles(tagName, registry)` 给出每个属性是地址、条目 id、式子还是普通值。`grammar/check.ts` 的 `RULES`、`render/syntax.ts` 的 `meaningOf`、`render/render.ts` 的 `collectStatic`、`grammar/text.ts` 的 `rewriteEntryIds` 与去值、浏览器 `web/entry-chip-edit.ts`、`backend/agent-entry-text.ts` 写死 `V`、`Ref` 属性名的地方都改经它。内置标签的专属语义（`V` 的 `of` 与 `expr` 二选一）留在内置规则里。
- **检查**：`CheckOptions.registered` 换成 `tags?: TagRegistry`。登记的标签按声明查：自闭合（带中间文字的报“中间的文字是程序加的”）；没声明的属性与重名列出能写的属性；缺必填；值按类型（地址过 `parseAddress`、`entry` 非空、`integer` 整数且在范围、`enum` 在选项、`text` 不超长）。字段存不存在不在写入时查（同 `V`）。问题带 `tag`（标签名），给工具层取用法。
- **分析缓存分两层**（独立设计第 8 节）：基础层照旧按源文缓存、不看登记表，非内置名的标签记 `{kind: "custom", name}`；绑定层 `bindTags(analysis, registry)` 只处理 `custom` 的标签，结果放 `WeakMap<TagRegistry, WeakMap<BlockAnalysis, Bound>>`，登记表换了旧结果随对象回收。
- **基线放行**：`unregisteredTags` 改成“活的、自闭合的、非内置名”（`existingCustomTags`），属性对不上新声明的旧标签同样放行（决定 3）。
- **三种渲染**（rendering 输出 7、8、15）：作者的值表多一种项 `{tag, start, registered: true, attributes, values: {地址 → 同 V 的值项}, description}`，属性对不上声明的给 `{tag, start, invalid: 原因}`，没登记的照旧 `needsPlugin`；给 Agent 的写成 `<StatBar of=… max=…>描述</StatBar>`；纯文字写描述，`reads` 记地址属性（带 `entryFrom` 的记那个条目）、`entry` 属性的条目、`reads` 与模板静态可见的地址，`mentions` 记 `{x.name}` 与 `Ref`。属性对不上的、没登记的，纯文字照旧报 `unknown-tag`（写手简报整块扣）。
- **去值**：`stripEntryText` 接登记表，带中间文字的登记标签换回自闭合。
- **输入摘要**：读取输入摘要加 `tags`（登记表的 `digest`），`setRegistries` 加 `tags`，内容变了发 `inputChanged` 的 `"tags"`；不推动 `lines.advance`（标签不影响引擎）。

### 4. canon 插件宿主（`packages/neuro-book/src/plugins/canon/`）

- `shared/tags.ts`：两个贡献点（`validate` 调第 1 节的纯函数）；`shared/contracts.ts` 导出。
- `plugin.ts` 的清单交 `StatBar`、`Pips` 的声明；项目入口 `backend/plugin.ts` 收 `canon.tags`、建表、经 `world-host.ts` 的 `setRegistries` 交进世界，诊断并进世界快照（同 `canon.marks`）；服务端入口像读 `entryKinds` 那样现读声明，给 `canon_tags` 与去值用；浏览器入口收两个点，建同一张表（`buildTagRegistry` 是同一个纯函数）。

### 5. Agent 工具（`backend/agent-tools.ts`、`agent-text.ts`、`agent-entry-text.ts`）

- 新工具 `canon_tags`（只读，参数 `{name?, entry?, at?}`）：不带参数列出内置的四类与登记的标签，一行一个；带 `name` 给完整用法（用途、作者看到什么、属性表、读哪些字段、例子；带 `entry` 时按这个条目现在的值读回例子，并列出能写进地址属性的字段）。
- `canon_write` 的说明只留内置标签的写法，加一句“插件登记的标签（进度条等）用 canon_tags 查”。
- 写入被拒（`validation-failed`）且问题带 `tag` 时，回话附这个标签的用法（只附第一个，至多 600 字，由声明生成）；没登记的名字列出能用的标签名。
- 写入成功且这次写了登记的标签时，回话附一行读回的样子（同 `canon_read` 的带值写法，只摘这几个标签）。
- `$代号` 换成临时 id 经属性角色查询（`entry` 属性也换）。

### 6. 作者界面（`web/`）

- `web/tag-views.ts`：`canon.tag-views` 的收件处，同 `ComponentViewRegistry`（第一次用到时 `load()`，只加载一次，撤回与失败时回退）。
- 小块（阅读视图 `EntryText.vue` 与富文本的节点视图 `entry-chip-views.ts`）：`entry-chip.ts` 的 `ChipKind` 加 `"tag"`；外框由宿主画（选中框、焦点环、点开浮层、读屏名用描述），里面挂插件的组件（`props: {attributes, values, description}`，`context` 只读，按版式的需要以后再加可选成员）。四种状态：正常；需要插件（没登记，现有）；没有界面（有声明、组件没加载或加载失败：灰色小块写名字与描述，失败时悬停写原因）；有问题（属性对不上：警示色，悬停写第一个问题，点开按声明重填）。`display: "block"` 的画成独占一行。
- 插入：“插入值”与 `{` 的列表最后一组是“插件的标签”（标题、图标，按标题与用途筛）。有必填地址属性的先选本条目的字段（复用 `{` 的字段列表，按 `valueKinds` 过滤），插好就打开属性浮层；没有必填属性的直接插入。演示里按名字猜“上限”的预填不做。
- 属性浮层：按声明出控件——地址用字段选择器、`entry` 用条目选择器、`enum` 下拉、`integer` 数字框、`text` 文字框；必填没填、不合范围时“应用”不可用；应用前整篇过一遍浏览器里的检查（`web/entry-check.ts` 带登记表），同现有小块。`entry-chip-edit.ts` 加 `{kind: "registered", name, attributes}`，写回用规范写法。
- `StatBar`、`Pips` 的组件放 `web/components/tags/`，各带同名 `.md`、dom 测试与 Lab 场景（四种状态、英文、390 宽）。实施前请 omp `@designer` 看演示截图与 Lab 稿，主会话取舍（开发者 11-26 定）。

## Spec 与文档改动

- 新增 `docs/specs/canon/tags.md`（`canon.tags`，planned）：两个贡献点、声明形状、校验与诊断、撞名、描述模板与参数、内置的两个标签；注册进 `docs/specs/README.md`。
- `canon/rendering.md`：白名单表“登记的标签”一行、输出 7（值表的新项）、8 与 9（带描述）、15（纯文字与 `reads`、`mentions`）、19（按声明查、基线改“非内置”、属性对不上的放行与画法）、22（去值）。
- `canon/agent-tools.md`：第五个工具 `canon_tags`；被拒附用法、成功附读回；`$代号` 对 `entry` 属性。
- `canon/author-ui.md`：输入与前置条件加两个贡献点；输出 48 加标签小块的四种状态、插入与属性浮层。
- `canon/model.md` 输出 36：读取输入摘要加 `tags`。
- 组件同名 `.md`：`EntryRichInput.md`、`EntryText.md`，新组件 `StatBar.md`、`Pips.md`。
- 合入后在 t02 `plan.md` 的“后续 Task”里把 t04 那条标成已由本 Task 做完（只追加一句）。

## 切片

| 片 | 内容 | 对应设计 | 自跑验证 |
|---|---|---|---|
| S0 | 探针：`$` 参数在 acorn 与 `parseAddress` 里、未写的可选地址参数在 `If` 里怎么判、渲染后替换 `{…}` 不能造出标签、登记标签的带描述写法与去值往返、换表时同一次渲染只读一张表；结果写进 `evidences/probes.txt`。Spec 按上一节写成 planned 交开发者过目 | 2、3 | 探针脚本 |
| S1 | 内核：声明形状与校验、`buildTagRegistry`、属性角色查询（先收拢六处）、检查带登记表、缓存分层、基线改“非内置” | 1、3 | `bun test` nb-canon 相关文件 |
| S2 | 内核：描述模板与参数、三种渲染、`reads` 与 `mentions`、去值、输入摘要与 `inputChanged`；剧情插件的简报关卡加一条真实测试（测试里登记一个带 `entry` 属性的标签指向要扣的人，整块被扣） | 2、3 | nb-canon 测试、`plot/core/brief` 测试；变异：删掉“`entry` 属性记进 `reads`”一句 |
| S3 | 宿主：两个贡献点、三个入口收声明、`setRegistries`、诊断、`StatBar`、`Pips` 的声明 | 4 | canon 后端测试、类型检查 |
| S4 | Agent：`canon_tags`、说明改写、被拒附用法、成功附读回、`$代号` | 5 | `agent-tools.test.ts` 等 |
| S5 | 作者界面：`canon.tag-views`、小块四种状态、插入、属性浮层、浏览器检查带登记表、两个组件与 Lab | 6 | canon dom 测试、Lab 挂载测试、类型检查 |
| S6 | 收口：e2e、Spec 逐句核对后晋升、记录 | — | 见“验证” |

S1 与 S2 提交后合成一个范围做快速审查；S3、S4 一起派一个 Sonnet；S5 派 Sonnet 前端审查。

## 验收映射

- `canon.tags` 新 Spec 的各输出：nb-canon 的 `tags.test.ts`（新）与 canon `shared/tags.test.ts`（新）。
- rendering 输出 7、8、9、15、19、22：nb-canon 渲染与检查的测试（现有文件加用例）；输出 15 的 `reads`、`mentions` 另由剧情插件的简报关卡测试覆盖。
- agent-tools 的 `canon_tags`、被拒用法、读回：`agent-tools.test.ts`。
- author-ui 输出 48 的标签小块与插入：`EntryRichInput.dom.test.ts`、`EntryText.dom.test.ts`，e2e `canon-write.e2e.ts` 加用例（子代理写）。
- model 输出 36：nb-canon 服务的输入摘要测试。

## 验证

- 每片：上表的自跑命令；内核片另跑 `bun run typecheck`（nb-canon 与 neuro-book）。
- 合入前 e2e：`canon-write.e2e.ts`、`canon-character.e2e.ts`、`canon-author.e2e.ts`（基线在 S1 开工前于起点跑一遍记下；`canon-character` 第 219 行是原有失败）。实施中只重跑改到的文件。
- 开发服务上走一遍：插入进度条、改属性、看 Agent 视图与 AI 视图里的描述、拿掉插件声明后看“需要插件”。
- 真实模型的小评测（可选，按 t02 的做法）：只给 `canon_tags` 与被拒用法时，模型能不能写对两个标签；不过线只改用法文字。
- 未验证的边界：第三方插件晚激活期间的写入（按基线放行与重试覆盖，不另做等待）。

## 测试分工

e2e 由 Sonnet 子代理在自己的 worktree 写（从 Work 分支开，只改 e2e、辅助函数与 Lab 场景），S5 开工前先派第一段（用例先于实现，先会失败），S5 做完再派新的子代理跑、修。约定的可观察状态：

- 标签小块：`data-entry-chip="tag"`、`data-entry-tag="<标签名>"`、`data-tag-state="ok|needs-plugin|view-missing|invalid"`；读屏名是描述。
- 插入菜单里的标签项：`data-insert-tag="<标签名>"`。
- 属性浮层的控件：`data-tag-attr="<属性名>"`；“应用”按钮沿用现有浮层的写法。

## 不做与风险

- 不做：容器标签与带内容的写法；通配与遍历（读一个模块的全部字段）；插件代码出口（读插件自己的存储）；预填函数；标签版本；`Field` 字段行；章节正文里的标签（章节另有 `markdown.dialects`）。
- 风险：属性角色漏收一处（S1 第一件事收拢，并列清单逐处对；`$代号` 与 `reads` 都有测试兜底）；描述注入（第 2 节的两种占位都不拼字符串再解析，S0 探针验证）；模块视图是交互视图，“只读展示”撑不住版式（本 Task 只保证声明与读法不挡路，版式的容器与跨标签状态留给那个 Task）；读取输入摘要加了 `tags`，插件启停会让挂着的读取戳作废一次（Agent 重读即可）。
