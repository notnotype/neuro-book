---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: canon.components
owners:
  - nb-canon
  - canon 插件
---

# 世界引擎：Component 类型与字段声明

## 目标与非目标

条目上的数据按 Component 分块：一个带数据的 Component 类型在条目的状态里占一个命名空间，用字段声明说清每个字段是什么、怎么变、怎么约束。本能力定义类型怎样登记、字段怎样声明、条目上的实例怎样加上、去掉、启用，以及类型对不上时数据怎样保留；另定义引用（字段、列表的键、标注里指向条目的值）怎样声明与统一处理，以及标注种类怎样登记（planned：另有插件记录种类的登记，输出 26、27）。内置类型与第三方类型走同一个贡献点（[ADR 0027](../../adr/0027-builtin-and-third-party-plugins-are-equal.md)）。

不承诺：

- **schema 升级函数**：类型声明带版本号，状态值、补丁与修订里的值都记着版本；第一版没有升级，版本对不上的命名空间只读（输出 11）。
- **数值溢出“截到上限”**：第一版只做拒绝。
- 作者界面（各类型的 Tab）、查询视图、记账说明与用法说明的用法：本能力只登记它们，转交给界面与 Agent 的读取面（planned），界面与说明怎么给 Agent 另行定义。
- 第一版内置类型（人物、面板、情节）的字段清单：另行定义；本能力只定它们共用的声明写法。
- 关系、地点与地图 Component。
- **类型后来才允许 `instanceFields` 时旧数据的还原粒度**（planned 的操作实现后适用）：这样的类型，之前建的实例数据里没有实例声明的列表；在它上面第一次新增字段的那次修订，是之后这个实例上各次字段声明修改的依赖，还原它要连同它们一起还原。之后建的实例不受影响。
- **被固定字段盖住的实例字段的值**：留着的值不合固定字段的种类时原样读出，由作者改掉；不自动转换。

## 术语与参与者

- **Component 类型**：一种可以加在条目上的能力，由插件声明。带数据的类型有一个**命名空间**（例如 `panel`）与一组字段声明；只做查询的类型没有命名空间。
- **实例**：某个条目上的一个 Component。一个条目上同一类型最多一个实例。
- **字段声明**：一个字段的 id、显示名、种类、档、约束等（输入与前置条件的表）。
- **字段 id**：补丁、核对点、主文字里的引用用的稳定标识，合法标识符，登记后不变。
- **档**：精确档的值由程序按补丁计算；语义档的值是一段文字，由小模型从最近一个确定的起点与之后的事件归纳（[`canon.model`](model.md) 输出 9）。
- **启用**：每个实例的保留控制字段，地址 `<命名空间>.启用`，表示这个位置上该命名空间可不可见、可不可被剧情变更写。
- **去掉**：创作修改把实例从条目上拿掉；数据保留，与“这个位置没启用”是两回事。
- **类型版本**：类型声明的整数版本号。
- **引用**：指向一个条目的值，写成 `{ref: 条目 id}`；哪些位置是引用由声明给出（输出 18）。
- **以引用为键的列表**：元素 id 就是它指向的条目 id 的列表，一个条目最多一行（输出 19），例如人物的知情（一行一个知识点）。
- **标注种类**：插件登记的一种标注（[`canon.model`](model.md) 输出 28），声明载荷的 schema 与载荷里哪些路径是引用。

## 输入与前置条件

类型经 canon 插件的贡献点 `canon.components` 登记。声明在插件清单里，插件不激活也能读；插件登记且启用期间类型可用，与它的入口是否激活无关：

| 项 | 必填 | 规则 |
|---|---|---|
| `id` | 是 | `<插件 id>.<名>` |
| `label` | 是 | 给作者看的名字（“数值”） |
| `namespace` | 带数据时 | 合法标识符；不能是 `entry`、`text`、`ref` 与保留名（[`canon.rendering`](rendering.md) 输出 2） |
| `version` | 带数据时 | 正整数 |
| `fields` | 否 | 类型固定的字段声明，每个必须给出 `id` |
| `instanceFields` | 否 | 为真时，实例可以在自己身上再声明字段（面板这类每个条目字段不同的） |
| `kinds` | 否 | 这个模块适用的条目种类（条目的 `type`）的列表；只是提示，不限制它加在哪种条目上（输出 24） |
| `presets` | 否 | 只在 `instanceFields` 为真时可写：给“添加一项”用的预设字段声明，每个给出 `id`（输出 24） |
| `agentView` | 否 | 给 Agent 的文字视图，写法同条目的主文字（planned：标签写法），按 [`canon.rendering`](rendering.md) 的白名单解释，地址的根是本命名空间 |
| `bookkeepingNotes`、`usageNotes` | 否 | 记账说明、用法说明，文字 |
| `layout` | 否 | 默认版式，只对带数据的类型生效，写法同条目的主文字；超过 50 000 个 UTF-16 码元时 canon 宿主不用它、补通用字段表（输出 25） |
| `icon` | 否 | 条目页上这个模块分页的图标：lucide 的类名（`i-lucide-` 开头）；不写时用通用的“模块”图标 |

字段声明：

| 项 | 规则 |
|---|---|
| `id` | 合法标识符，在命名空间里不重复，不叫 `启用`。类型固定的字段由类型作者给出；实例字段的 id 由调用方用公开函数 `generateFieldId` 按 `label` 生成（`label` 本身合法且没被占用就用它，否则加序号），写进声明存下；写入时由内核生成（planned）。改 `label` 不改 id |
| `label` | 显示名 |
| `kind` | `number`、`text`、`enum`、`boolean`、`list`、`image`、`ref` |
| `precision` | `exact`（缺省）或 `semantic`，只用于 `number` 与 `text`（列表元素的子字段也可以用，输出 20） |
| `targets` | 可选，只用于 `ref` 与 `keyedBy`：允许指向的条目种类（条目的 `type`）的列表；没有时任何种类都行 |
| `keyedBy` | 可选，只用于 `list`：为 `"ref"` 时这是以引用为键的列表（输出 19），可以带 `targets` |
| `unit` | 可选，数值的单位 |
| `min`、`max` | 可选，只用于精确档的 `number`；`max` 可以是同一命名空间里另一个精确档数值字段的 id（“魔力上限”） |
| `options` | `enum` 的选项 |
| `item` | `list` 的元素字段声明（种类限 `number`、`text`、`enum`、`boolean`、`image`、`ref`，不嵌套列表） |
| `retold` | 可选，为真表示这个文字字段会在正文里被重述（外观、性格），改设定以后要找正文旧写法 |
| `suggestions` | 可选，只用于 `text`（含列表元素的子字段）：建议的值；只是提示，值不必在其中（输出 24） |
| `hint` | 可选，只用于 `text`：值是空的时版式里那一处写的提示（“遇事怎么反应，最在意什么”）；只是界面文字 |
| `carry` | 可选，为真表示回溯时随回溯者保留（回溯次数、魔力这类用掉就不回来的），回溯分叉缺省把它带过去（[`canon.worldlines`](worldlines.md) 输出 7） |

各种类的值与可用补丁（补丁的执行规则见 [`canon.model`](model.md) 输出 6）。所有种类的值都可以是未知：

| 种类与档 | 值 | 可用的补丁 |
|---|---|---|
| `number` 精确档 | 数（输出 14） | 赋值、加减 |
| `text` 精确档 | 文字 | 赋值（整值替换） |
| `number`、`text` 语义档 | 文字（当前的样子） | 赋值（新的起点：数或文字；数按十进制写成文字，声明了单位的后面加单位）、事件（一句发生了什么） |
| `enum` | 选项之一 | 赋值 |
| `boolean` | 真或假 | 赋值 |
| `list` | 元素列表；元素有程序生成的 id、`label` 与 `item` 声明的子字段 | 增加元素、去掉元素、给元素的子字段赋值或加减 |
| `image` | `{"图片": 作品内路径, "说明": 文字}`（输出 15） | 整值赋值 |
| `ref` | 引用 `{ref: 条目 id}`（输出 18） | 赋值 |

地址只能指到声明过的叶子：字段、列表元素、元素的子字段。`image` 只能整值写，不能单写它的“说明”。

**标注种类的登记**（贡献点 `canon.marks`，声明在插件清单里，插件不激活也能读）：

| 项 | 必填 | 规则 |
|---|---|---|
| `id` | 是 | `<插件 id>.<名>`；存下来的标注的 `kind` 就是它 |
| `version` | 是 | 正整数；载荷的形状或意思变了就加一 |
| `label` | 是 | 给作者看的名字（“揭示”“伏笔节点”） |
| `attachTo` | 是 | 能挂在哪类对象上：`telling`、`change`（剧情变更）、`decision` 的非空子集 |
| `schema` | 是 | 载荷的 JSON Schema（不含 `kind`、`version` 两个键） |
| `refs` | 否 | 载荷里是引用的路径与它指向什么，`[{path, kind?, targets?}]`：`kind` 是 `entry`（缺省）、`change`、`line`、`decision`（planned：另有 `record`，带可选的 `recordKinds`：允许的记录种类 id 的列表）；`targets` 只用于 `entry`，是允许的条目种类；路径用 `.键` 逐级写，`[]` 表示数组的每个元素（`nodes[].foreshadow`、`lines[]`） |

**插件记录种类的登记**（planned；贡献点 `canon.records`，声明在插件清单里，插件不激活也能读；记录本身见 [`canon.model`](model.md) 输出 47）：

| 项 | 必填 | 规则 |
|---|---|---|
| `id` | 是 | `<插件 id>.<名>`；存下来的记录的 `kind` 就是它（例如剧情插件的一场戏、视角、标签） |
| `version` | 是 | 正整数；载荷的形状或意思变了就加一 |
| `label` | 是 | 给作者看的名字 |
| `schema` | 是 | 载荷 `data` 的 JSON Schema，关键字的限制同标注种类 |
| `refs` | 否 | 载荷里是引用的路径，写法同标注种类的 `refs` |

## 输出与可观察行为

1. **登记。** `canon.components` 的每条声明在载入时校验：`namespace` 合法且不是保留名；固定字段都有 id，id 合法、在命名空间里不重复、不叫 `启用`；`max` 指向同一命名空间里的精确档数值字段；`enum` 有选项。不过的整条不登记，写诊断 `component-declaration-invalid`，指出哪一项。
2. **命名空间撞名。** 两个已登记的类型声明了同一个 `namespace` 时，两个都不可用，写诊断 `component-namespace-conflict`，列出两个类型的 id；世界里这个命名空间的数据保留，按输出 12 处理。不按登记先后决定谁赢。
3. **加实例。** 给条目加一个带数据的类型是一次创作修改：在条目的初值里加上这个命名空间，字段的初值都是未知，`启用` 为真。写入请求写的是条目的整份初值：条目上已有这个命名空间时就是改这份初值；已被去掉的，写回时去掉 `removed` 标记即恢复（输出 7）。只做查询的类型加上后只记“有这个 Component”，不占命名空间。一次改几处的 `component` 操作（[`canon.revisions`](revisions.md) 输出 25）照这条加、去与恢复，带实例声明的类型补上空的实例声明（planned）。
4. **实例字段。** 类型允许 `instanceFields` 时，作者或 Agent 可以在实例上新增、改显示名、删除字段声明，都是创作修改；新增字段的 id 按“输入”的规则给出并存下，与类型固定的字段一起不重复。删除一个字段声明时，这个字段的初值与所有补丁保留，读取时看不到它；再声明同一个 id 时恢复（新声明的要求见输出 16）。一次改几处（[`canon.revisions`](revisions.md) 输出 25）给出四个操作：新增、改显示名、去掉、恢复。去掉不删声明，是给它打上“已去掉”的标记：声明连同种类、这个字段的初值、对它的补丁、值里的引用都保留，读取与渲染看不到它，对它的补丁在计算时按“不适用”跳过；恢复是去掉标记，种类不变。去掉过的 id 一直占着：新增的字段不会得到它，也不会得到初值里留着键、或任何剧情变更的补丁指过的 id。条目的读取结果另列去掉过的字段（`removedFields`：命名空间到各项的 id 与显示名，没有时不写；被同 id 的固定字段盖住的不列），界面据此给“恢复”。
5. **启用。** `启用` 是内核随时可写的控制字段：初值里不启用、再由某一章的剧情变更启用，表示“从这一章起有这个 Component”。一个位置上没启用的命名空间，在这个位置读不到（读取结果里没有它）；剧情变更对它的数据字段打补丁，写入时拒收，已存的在计算时按“不适用”跳过（[`canon.model`](model.md) 输出 7）。初值与创作修改不受启用限制。同一条剧情变更里先处理启用，再处理数据字段，整条一起校验。
6. **启用前的位置。** 作者在启用前的位置上看这个命名空间时，读取结果标明“第 N 章起生效”，给出的是它在启用那一刻的起始值。（planned）第 N 章是这条线上第一个章末尾（按 [`canon.model`](model.md) 输出 44 换算）已在启用那条剧情变更之后的章；没有这样的章（启用的变更还没讲到、或讲在所有章之后）时标“稍后才生效”。
7. **去掉实例。** 去掉是一次创作修改：实例标为“已去掉”，数据隐藏、保留；读取、渲染都看不到它，对它的补丁在计算时按“不适用”跳过。“已去掉”与“没启用”分开记，互不影响。再加回同一类型时去掉这个标记，原来的数据与各位置的启用照旧，不重新从未知开始。条目的读取结果另列去掉过的实例（`removedComponents`：命名空间与类型，没有时不写），界面据此给“恢复”（planned）。
8. **字段 id 与显示名。** 补丁、核对点、主文字里的引用都用字段 id，改显示名不影响它们。给 Agent 的带值写法与查询结果里，显示名与 id 不同时两者都给（[`canon.rendering`](rendering.md) 输出 9）。写入请求里的字段写 id；写显示名、按当前声明解析成 id 后存下，显示名在命名空间里不唯一时拒收（`ambiguous-field`）（planned）。
9. **约束。** 精确档数值字段的 `min`、`max` 在一条剧情变更的补丁全部套完之后检查；`max` 引用的字段取同一时刻的值。不满足时，写入拒收（`constraint-violated`），计算时这条变更套不上（[`canon.model`](model.md) 输出 7）。值或 `max` 引用的值是未知时，这一项不检查；语义档不检查约束。
10. **版本随值记录。** 每个命名空间的数据、对它的补丁、修订里它的改前与改后，都记着写入时的类型版本。
11. **版本对不上。** 世界里某个命名空间的数据记的版本与当前登记的类型版本不同（第一版没有升级函数）：这个命名空间只读，读取与渲染照常给出存下来的值，并带诊断 `component-version-unsupported`；对它的写入拒收（同一码）。
12. **类型不在。** 数据所属的类型没有登记（插件停用、卸载，或撞名）：数据保留，读取结果里给出原始值并带诊断 `component-unknown`，渲染这个命名空间的字段显示占位；对它的写入拒收（同一码）。类型重新可用后恢复正常，不丢数据。
13. **只做查询的类型。** 没有命名空间的类型不能被补丁写，读取结果里只列出“有这个 Component”。
14. **精确档的数。** 精确档的数是有限的十进制数，绝对值小于一千亿（10¹¹），最多 4 位小数（这样的数在 JSON 里读写不失真）；加减按十进制精确计算，不出现二进制浮点的误差（0.1 加 0.2 等于 0.3）。写入的数或算出的结果超出这个范围，写入拒收（`number-out-of-range`），计算时这条变更套不上。
15. **作品内路径。** 图片的路径是相对作品根目录的路径：不带协议、不以 `/` 开头、没有 `..` 段、不在 `.nbook/` 下。不合规则的写入拒收（`invalid-asset-path`）。文件不存在时照样存，渲染显示“图片找不到”的占位。
16. **重新声明同一个 id。** 实例上重新声明一个删除过的字段 id 时，留着的值必须合乎新声明，否则拒收（`field-redeclare-mismatch`）；显示名、单位、约束可以不同。
17. **标注种类。** `canon.marks` 的每条声明在载入时校验：`id` 的写法，前缀必须是声明它的插件的 id；`attachTo` 非空；`schema` 只用这些关键字：`type`、`properties`、`required`、`additionalProperties`（只能是 `false`）、`items`、`enum`、`const`、`minimum`、`maximum`、`minLength`、`maxLength`、`anyOf`，另有注释类的 `description`、`title`、`$id`、`default`、`examples` 照收、不起作用，出现别的关键字整条不登记；`refs` 的每条路径只经过 `properties` 与 `items`（不经过 `anyOf`），指到 `type: string` 的位置，同一路径只出现一次。路径指到的属性可以是可选的：载荷里没有它就没有引用。不过的整条不登记，写诊断 `mark-declaration-invalid`，指出哪一项。`refs` 的 `kind` 只能是 `entry`、`change`、`line`、`decision` 之一（planned：另有 `record`，`recordKinds` 只能与它同用），`targets` 只能与 `entry` 同用。重复按两步判：先按前缀筛，前缀不是声明者的那条不登记、写诊断，不参与重复判定；剩下的里同一个 `id` 出现不止一次的，全部不登记（同一诊断）。同一时刻一个 `id` 只有一个登记的版本。种类可用的条件与 Component 类型相同（插件登记且启用）；不可用、或存下的版本与登记的不同时，已存的标注按 [`canon.model`](model.md) 输出 28 只读。
18. **引用。** 引用位置按指向的对象分五类，下表是完整的清单（planned：六类，另有插件记录，输出 27；表里各行按下面的 planned 注改）：

    | 指向 | 位置 |
    |---|---|
    | 条目 | `ref` 种类的字段与元素子字段；以引用为键的列表的元素 id（输出 19）；标注种类声明的 `refs` 里 `kind` 为 `entry` 的路径；地址里的条目（补丁的 `at`、核对点的 `at`、写入请求 `reads` 里的地址）；剧情变更的 `involves`、`lines`（planned：删除）、`cast[].who`、`cast[].as`，分叉的 `fork.who`、`fork.carry[].entry`，时间说法的 `when[].who`（`age`、`birth`）；决策 `about` 里的 `entry` 与 `address.entry`；条目的 `parent`、`sameAs`；（planned）插件记录种类 `refs` 里 `kind` 为 `entry` 的路径 |
    | 剧情变更 | 标注种类 `refs` 里 `kind` 为 `change` 的路径；`links[].plan`、`links[].by`（planned：删除）；`causedBy[]`（planned：`causedBy[].change`）；分叉的 `fork.cut`、`fork.trigger`、`fork.endAt`；时间说法的 `when[].of`；决策 `about` 里的 `change`；核对点的 `anchor.change`；（planned）核对点 `place` 与条目 `appears` 的 `change`、决策 `groups[].changes[]`、插件记录种类 `refs` 里 `kind` 为 `change` 的路径 |
    | 世界线 | 安放与读取位置的 `line`、分叉的 `fork.parent`、标注种类 `refs` 里 `kind` 为 `line` 的路径；分叉的 `fork.line` 是新线的 id（planned：“安放的 `line`”改为剧情变更的 `line` 与先后上的点的 `line`；另有插件记录种类 `refs` 里 `kind` 为 `line` 的路径） |
    | 决策 | 决策 `about` 里的 `decision`、`supersededBy`、标注种类 `refs` 里 `kind` 为 `decision` 的路径；（planned）插件记录种类 `refs` 里 `kind` 为 `decision` 的路径 |
    | 插件记录（planned） | 标注种类与插件记录种类 `refs` 里 `kind` 为 `record` 的路径；记录的 `mergedInto`（输出 27） |
    | 核对点 | 依据里的 `check`（由核对点推出的差额） |

    稳定键（[`canon.model`](model.md) 输入）里的对象引用不是引用位置。对所有引用位置，内核统一做：
    - 写入时，新写或改过的引用指向的对象存在（条目还要没删除、种类在 `targets` 里；世界线还要至少在按计划模式下存在，计划线也算；已写的记录安放在计划线上时只报 `line-planned`，[`canon.worldlines`](worldlines.md) 输出 1；planned：世界线要存在，计划线与 `line-planned` 去掉）；不过拒收，详情给出路径与原因（`ref-invalid`：`entry-missing`、`entry-deleted`、`ref-type-mismatch`、`change-missing`、`line-not-found`、`decision-missing`、`check-missing`）；地址里的条目只做临时 id 的替换，存在与否由补丁能不能套上判断（[`canon.revisions`](revisions.md) 输出 3）；这几处由各自的规则查、报各自的码：依据里的 `check`（`basis-mismatch`）、决策 `about`（`invalid-about`，[`canon.model`](model.md) 输出 33）、`supersededBy`（`invalid-transition`）、条目的 `parent` 与 `sameAs`（`invalid-tree`）；各 Spec 另有的规则（例如切口要在父线视图里、计划线上只收计划；planned：去掉“计划线上只收计划”，另有先后上的点要指向有先后的变更、决策的几组拍要是设想，[`canon.revisions`](revisions.md) 输出 3）照常另查；
    - 写入请求里的临时 id（`tmp:` 开头）在引用位置上换成程序生成的 id，新线的 `fork.line` 也一样（[`canon.revisions`](revisions.md) 输入）；主文字里活的标签指向的条目（`V` 的 `entry`、`Ref` 的 `id`、式子里的 `ref('…')`，[`canon.rendering`](rendering.md)）不是引用位置、写入时不查存在与否，里面的临时 id 也照样换，只换这次新写的块与补丁（与输出 1 的规范化同一个判定：与旧世界里同 id 的块、同一条变更里内容相同的补丁不同的才算），原样留着的旧块里存着的临时 id 不因这次新建了同名的临时 id 被改绑；不在这些位置上的 `tmp:` 文字原样存下；
    - 指向的条目后来删除时，存下来的引用照常给出，读取与渲染标“已删除的条目”并带它原来的名字。保存引用的那个条目照常可写：改这个引用字段、改以被删条目为键的那一行的子字段、去掉那一行，补丁照常套上（新写的引用仍不能指向已删除的条目）；对被删除的条目自己的补丁套不上（[`canon.model`](model.md) 输出 14）；
    - 改动记录按条目筛选时，新写或改过指向这个条目的引用的修订也算（[`canon.revisions`](revisions.md) 输出 14）；
    - 还原的依赖：新写了指向被还原的修订所建对象（条目、剧情变更、决策、世界线；planned：另有插件记录）的引用的修订，依赖它（[`canon.revisions`](revisions.md) 输出 12）。
19. **以引用为键的列表。** `keyedBy` 为 `ref` 的列表，增元素时给的元素 id 是一个条目 id（或同一请求里的临时 id），校验同输出 18；同一条目在列表里最多一行，增一个已有的 id 套不上（[`canon.model`](model.md) 输出 6）。元素的 `label` 不存，读取时取被引用条目在这个位置上的名字；条目已删除时显示“已删除的条目”。地址照常写 `[元素 id]`（`know.知情[k12].程度`）。
20. **列表元素的语义档。** 列表元素的子字段可以声明 `precision: semantic`（只用于 `number`、`text`）：起点、事件、归纳与归纳缓存都按元素子字段的地址记，规则同字段的语义档（[`canon.model`](model.md) 输出 9）；去掉元素后它的事件不再参与归纳。有元素的子字段还没归纳时，字段读取结果标“未归纳”，另列出是哪几个元素（按元素的 id），没归纳的只是那几行。
21. **读登记的类型。** [`canon.project`](project.md) 的 `components` 返回此刻登记的、可用的带数据的类型（有命名空间；撞名被拒的与只做查询的登记不在其中）：类型 id、显示名、命名空间、版本、是否允许实例字段，以及每个字段的声明原样（“输入与前置条件”里字段声明的各项）；另带类型的 `kinds`、`presets`；带读取戳（[`canon.project`](project.md) 输出 19）（planned）。登记变了（插件启用或停用）时世界版本不动，调用方收到 `inputChanged`（同一 Spec 输出 34）后重读得到新的（planned）。`entry` 另带 `declarations`：条目每个命名空间的数据与此刻登记的类型对得上时，是类型登记的加上条目上实例声明的（形状同上），面板这类只有实例字段的类型，字段的种类与单位从这里拿；带视图令牌时不给（planned）。
22. **生效的字段。** 一个实例上生效的字段是类型固定的字段，类型允许实例字段时再加上没去掉的实例字段（类型后来不再允许时，留着的实例声明不生效）；同一个 id 两边都有时固定的生效，实例上的那一条不起作用（类型后来新增了一个与某个条目上实例字段同 id 的固定字段时，那一项从此按固定字段的声明读写，值留用）。读取、渲染、补丁、约束、引用种类的核对都只认生效的字段。例外：去掉的字段里的引用照旧算作引用（输出 18 的各项照常），所以恢复时它们不算新写的引用，指向的条目在这期间被删除也恢复得回来。
23. **声明上的规则只查新写或改过的。**写入时对实例字段声明的校验只针对这次新写或改过的声明；原样留着的不查，也不因为它们有问题而拒收这次写入（还原是补偿写入、不经这些校验，可能留下下面的规则不允许新写的组合；planned：补偿只守 [`canon.revisions`](revisions.md) 输出 11 列的几条跨对象的规则，声明上的规则照旧不查）：
    - 类型不允许 `instanceFields` 而新写了声明：`fields-not-declarable`；
    - 新写的声明的 id 不与这个命名空间里任何声明（固定的、实例的、去掉过的）相同：`id-taken`；
    - 新写或改了显示名的生效声明，显示名在生效的字段里唯一：`label-taken`（去掉过的不算；恢复一个与生效字段同名的声明同样拒收）；
    - 新写或改过的生效声明的 `max` 指向一个生效的精确档数值字段；这次写入让一个字段不再是生效的精确数（去掉、删掉声明）时不能还有生效的声明的 `max` 指着它：`field-referenced`，详情的路径写到那条声明；
    - 已有的声明（去掉过的也算）不改种类、精度、列表的键与子字段（增删子字段、改子字段的种类与精度；子字段的显示名照改），这些决定旧补丁套不套得上：`field-redeclare-mismatch`，要换就新增一个字段；
    - 字段的值只核这次值变了或声明变了的字段。“原样留着”是对同一个类型、同一个版本说的：这次把一组数据改记成另一个类型或版本时，这一组的声明与值都按新写的查。

    约束（输出 9）的 `max` 指向的字段不生效时，这一项上限不检查。
24. **建议值、适用的种类、预设字段。**三样都只是提示，内核只转交，不据此校验值、不拒收写入。`suggestions` 只能写在 `text` 字段上；`presets` 只能写在允许 `instanceFields` 的类型上，每个预设单独与固定字段放在一起按字段声明的规则校验（id 与显示名都不与固定字段、别的预设相同，`max` 指向固定的精确档数值字段，或同一类型里另一个精确档数的预设、不能是自己，被别的预设当作上限的预设自己不再指向字段：指向预设的那一项加到条目上时照实例字段的规则要求上限已经生效，调用方把这一对一起加）；固定字段、预设与列表元素的子字段里不能写“已去掉”的标记。不合规则的整条不登记（输出 1）。预设是新增字段时用的模板：加上以后是这个实例自己的声明，类型之后改、撤预设不影响已有的。三样都随 `components`（输出 21）返回；它们变了不引起整本重算，调用方照常收到登记变了的通知（输出 21）。

25. **默认版式。**带数据的类型可以声明默认版式 `layout`：模块分页怎么画这个模块（[`canon.model`](model.md) 的版式，[`canon.author-ui`](author-ui.md) 输出 12）。加模块（含新建条目时一起加的）时把类型此刻的默认版式复制进这个实例，之后归条目自己，类型再改默认不影响它；去掉以后再加回来，留着原来的版式。类型没写默认版式时实例不存版式。默认版式里有没登记的标签照样能加模块，读时那一块是“需要插件”。canon 插件的宿主给没写默认版式、或默认版式超过 50 000 个码元的类型补 `<Fields module="<命名空间>" />`（[`canon.tags`](tags.md) 输出 9）。默认版式不随 `components`（输出 21）返回（全文加起来会超过一次读取的预算），只经单个模块的版式读取（[`canon.rendering`](rendering.md)）给；声明了默认版式的类型，默认版式的摘要进世界读取的输入摘要（[`canon.model`](model.md) 输出 36）。

26. **插件记录种类的登记。**（planned）贡献点 `canon.records` 的每条声明在载入时校验，规则同标注种类（输出 17）：`id` 的前缀是声明者的插件 id，`schema` 只用输出 17 列的关键字，`refs` 的路径只经过 `properties` 与 `items`、指到 `type: string` 的位置、同一路径只出现一次，`kind` 只能是 `entry`、`change`、`line`、`decision`、`record` 之一，`targets` 只与 `entry` 同用、`recordKinds` 只与 `record` 同用。不过的整条不登记，写诊断 `record-declaration-invalid`；重复的 `id` 按输出 17 的两步判。种类可用的条件同 Component 类型（插件登记且启用）；不可用、或存下的版本与登记的不同时，已存的记录按 [`canon.model`](model.md) 输出 47 只读。登记的种类 id 与版本进读取输入的摘要（同一 Spec 输出 36）。
27. **插件记录与引用。**（planned）插件记录是第六类被引用的对象（输出 18 的表）：引用位置是标注种类与记录种类的 `refs` 里 `kind` 为 `record` 的路径，与记录的 `mergedInto`。写入时新写或改过的这类引用指向存在、没删除的记录，种类在 `recordKinds` 里（没写 `recordKinds` 时任何种类都行）；不过拒收（`ref-invalid`：`record-missing`、`record-deleted`、`record-kind-mismatch`）。临时 id 的替换、删除后的读取（“已删除的记录”，合并的按 `mergedInto` 解析，[`canon.model`](model.md) 输出 47）、改动记录的筛选与还原的依赖照输出 18 对条目的做法。插件停用时，已存的标注与记录里的引用仍按修订里存下的 `refs` 算依赖，不按当前的登记重算。

## 状态与转换

| 实例状态 | 怎样进入 | 读取 | 剧情变更的补丁 |
|---|---|---|---|
| 不存在 | 初始 | 没有 | 写入拒收 |
| 存在、在这个位置启用 | 加上；启用 | 有 | 正常 |
| 存在、在这个位置未启用 | 初值里不启用，或被剧情变更停用 | 没有（作者在启用前的位置上看到输出 6） | 写入拒收；已存的按“不适用” |
| 已去掉 | 去掉（输出 7） | 没有 | 写入拒收；已存的按“不适用” |
| 只读 | 版本对不上（输出 11）、类型不在（输出 12） | 有原始值与诊断 | 写入拒收 |

- 类型随插件的登记与启用可用、随停用与卸载不可用；变化在下一次读取时生效，不改写世界里的数据。
- 实例的加、去、启用都是修订（[`canon.revisions`](revisions.md)），能还原。

## 副作用与数据

- 类型声明在插件清单里，不写进世界。
- 实例（含“已去掉”的标记与类型版本）、实例字段声明、各命名空间的初值都存在条目的初值里，随修订写进世界日志（[`canon.project`](project.md)）；去掉的实例与删除的字段声明不删数据。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `component-declaration-invalid` | 类型声明不合规则（诊断，不是调用失败） | 插件作者改声明 |
| `component-namespace-conflict` | 两个类型声明了同一个命名空间（诊断） | 停用其中一个插件 |
| `component-unknown` | 数据所属的类型没有登记 | 启用提供它的插件；数据不会丢 |
| `component-version-unsupported` | 数据的版本与登记的类型版本不同，第一版不升级 | 换回对应版本的插件 |
| `component-disabled` | 剧情变更写了生效位置上没启用或已去掉的命名空间 | 先启用或加回，或改成创作修改 |
| `ambiguous-field`（planned） | 写入里的显示名对应多个字段 | 改用字段 id |
| `unknown-field` | 地址指到没声明的字段、子键，或单写了图片的一部分 | 改地址 |
| `constraint-violated` | 补丁套完后不满足 `min`、`max` | 改补丁；详情给出字段、约束与算出的值 |
| `number-out-of-range` | 数超出精确档的范围或小数位数 | 改数 |
| `invalid-asset-path` | 图片路径不是作品内的相对路径 | 改路径 |
| `field-redeclare-mismatch` | 重新声明的字段 id 与留着的值对不上；或者改了已有声明的种类、精度、列表的键与子字段（增删子字段、子字段的种类与精度） | 换一个新字段 |
| `fields-not-declarable` | 类型不允许实例字段，却新写了字段声明 | 换一个允许的类型，或把资料写进主文字 |
| `label-taken` | 新增、改名或恢复的字段，显示名与一个生效的字段相同 | 换一个名字；恢复时先给其中一个改名 |
| `field-referenced` | 声明的 `max` 指向的不是生效的精确档数值字段，或要去掉的字段还被别的声明的 `max` 指着 | 先改或去掉指着它的那个字段 |
| `mark-declaration-invalid` | 标注种类的声明不合规则（诊断，不是调用失败） | 插件作者改声明 |
| `ref-invalid` | 引用指向的条目不存在、已删除或种类不对，详情给出路径与原因（planned：另有 `record-missing`、`record-deleted`、`record-kind-mismatch`） | 改引用，或先建那个条目 |
| `record-declaration-invalid`（planned） | 插件记录种类的声明不合规则（诊断，不是调用失败） | 插件作者改声明 |

## 边界与兼容

- 公开接口：贡献点 `canon.components` 与 `canon.marks` 的声明形状（输入与前置条件里的各张表；planned：另有 `canon.records`）、字段 id 规则、各种类的值形状与引用值的写法（存进世界日志，属于持久化格式）。
- 标注种类与 Component 类型一样没有升级函数：载荷的形状变了只能升版本，旧版本的标注只读。插件记录种类同样（planned）。
- 字段 id 一经登记不变；类型改字段种类、拆字段要升级函数，第一版不支持，只能新增字段。
- 第三方类型与内置类型同一套规则，没有内部登记表。

## 验收与 Smoke

1. **从第 3 章起有面板。** 星瑕加面板时选“从第 3 章起”：初值里不启用，第 3 章一条剧情变更启用。第 2 章末尾读星瑕，结果里没有 `panel`；作者在第 2 章看面板，标“第 3 章起生效”并给出起始值；第 2 章的一条剧情变更给 `panel.存款` 加减被拒收（`component-disabled`）；第 3 章末尾读到面板。去掉面板再加回来，各章读到的值与启用情况都与去掉之前相同。
2. **版本对不上。** 面板类型的声明版本从 1 改成 2（没有升级函数）后打开作品：星瑕的面板照常读到、带诊断 `component-version-unsupported`，给它记一笔被拒收；改回版本 1，可以写，数据没变。
3. **撞名。** 两个插件都声明命名空间 `panel`：两个都不可用，诊断列出两者；停用一个后，另一个可用，数据完整。
4. **数。** 存款初值 0.1，记一笔 +0.2，读到 0.3；记一笔 +0.00001 被拒收（`number-out-of-range`）。
5. **引用与以引用为键的列表。** 一个类型的“知情”是以引用为键的列表，`targets` 为“知识点”，元素有语义档的子字段“他以为的”。一次写入新建知识点“哥哥能回溯”（临时 id `tmp:k`），同一请求给星瑾的知情加一行 `[tmp:k]`：发布后行的 id 是生成的知识点 id。给知情加一行指向一个人物：拒收（`ref-invalid`，`ref-type-mismatch`）。删除这个知识点：星瑾的那一行照常存在，显示“已删除的条目”；还原新建它的修订得到 `has-dependents`，列出加这一行的修订。按条目筛改动记录时，加这一行的修订出现在这个知识点下面。
6. **标注种类的版本。** 插件登记标注种类“揭示”（版本 1，`refs` 是 `point`，`targets` 为“知识点”）。给一处讲述加一条载荷缺字段的揭示：拒收。停用插件：已存的揭示照常读到、带 `mark-kind-unknown`，给它再加一条揭示被拒收，改这处讲述的原句照常可以；插件以版本 2 回来：已存的揭示带 `mark-version-unsupported`、只读。
7. **插件记录种类**（planned）。剧情插件登记记录种类“视角”（版本 1，`refs` 里 `link` 指向人物条目）与标注种类“讲述的视角”（`refs` 里 `perspective` 的 `kind` 是 `record`、`recordKinds` 是视角）。一次写入新建视角（`tmp:p`）并给一条讲述加指向它的标注：通过，引用换成生成的 id。标注指向一条标签记录：拒收（`ref-invalid`，`record-kind-mismatch`）。声明里 `recordKinds` 写在 `kind: entry` 的路径上：整条不登记，诊断 `mark-declaration-invalid`。

Smoke：不适用——本能力没有独立的运行入口，由 [`canon.project`](project.md) 的 Smoke 一并覆盖。

## 实现合同

- **公开入口**：`@notnotype/nb-canon`：`buildRegistry`、`effectiveFields`、`fieldsProblem`、`generateFieldId`、`buildMarkRegistry`、`valueProblem`、`listItemProblem`、`assetPathProblem`、`semanticText`、`addExact`、`subtractExact`、`exactProblem`；`@notnotype/nb-canon/schema` 的 `buildRegistry`；应用侧 `nbook/plugins/canon/shared/components`（贡献点 `CANON_COMPONENTS_POINT`、`CANON_MARKS_POINT`、`CANON_DIAGNOSTICS_POINT`，`componentsPoint`）。
- **owner 与依赖方向**：登记与校验、字段值校验、补丁套用与约束检查、引用位置的遍历都在 `nb-canon`；canon 插件只声明贡献点，贡献集合变化时把整份声明交给 `nb-canon` 重建登记，内置类型走同一个贡献点。`nb-canon` 不依赖应用包；`./schema` 的导入闭包只到 TypeBox（`tests/architecture.test.ts`）。
- **关键不变量**：
  - 命名空间撞名、类型没登记时，数据保留并只读，类型重新可用后恢复，不按先后决定谁赢（输出 2、11、12）：[`components.test.ts`](../../../packages/nb-canon/tests/components.test.ts)“两个类型声明同一个命名空间：两个都不可用，不按先后决定”。
  - 命名空间没启用的位置读不到，启用前的位置给出起始值；已存的补丁按“不适用”跳过（输出 5、6）：[`model.test.ts`](../../../packages/nb-canon/tests/model.test.ts)“命名空间在这个位置没启用：只跳过这个补丁，同一条的别的补丁照套（不适用）；启用前的位置给出起始值”。
  - 精确档的数加减没有二进制浮点误差；超精度的差额拒收，不悄悄舍掉（输出 14）：[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)“场景 4：直接发布 0.1 加 0.2 读到 0.3；加 0.00001 拒收，不悄悄舍掉”。
  - 被引用的条目删除后引用照常存在、显示“已删除的条目”，还原新建它的修订牵连写引用的修订（输出 18、19）：[`references.test.ts`](../../../packages/nb-canon/tests/references.test.ts)“删掉知识点：那一行照常在，显示“已删除的条目”；还原新建它的修订得到 has-dependents，列出加这一行的修订”。
  - 标注种类的登记按两步判：前缀不是声明者的不登记且不连累本来的，重复 id 全部不登记（输出 17）：[`marks.test.ts`](../../../packages/nb-canon/tests/marks.test.ts)“前缀不是声明者的那条不登记，也不连累本来的那条；同一 id 声明两次的全部不登记”。

## 证据

- 批准依据：[作者视角的世界引擎内核（第一版）](../../proposals/world-engine-kernel.md)第四部分第 6 节；[ADR 0037](../../adr/0037-world-engine-story-change-log.md)；w00039 Work README 决定表 2026-11-02（精确与语义两档、第一版不做 schema 升级函数与“截到上限”）；剧情侧：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 2、4、10 节；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）。开发者 2026-11-06 批准晋升为 `implemented`。planned 条目的依据：[作者视角的世界引擎：剧情侧第二版](../../proposals/world-engine-plot-beats.md)（2026-12-16 接受）第七部分第 1 项。
- 实现入口：[`registry.ts`](../../../packages/nb-canon/src/components/registry.ts)、[`values.ts`](../../../packages/nb-canon/src/components/values.ts)、[`marks.ts`](../../../packages/nb-canon/src/components/marks.ts)、[`apply.ts`](../../../packages/nb-canon/src/model/apply.ts)、[`components.ts`](../../../packages/neuro-book/src/plugins/canon/shared/components.ts)
- 合同测试：[`components.test.ts`](../../../packages/nb-canon/tests/components.test.ts)（真实的 `buildRegistry` 与 `World`）、[`references.test.ts`](../../../packages/nb-canon/tests/references.test.ts)、[`marks.test.ts`](../../../packages/nb-canon/tests/marks.test.ts)、[`model.test.ts`](../../../packages/nb-canon/tests/model.test.ts)、[`revisions.test.ts`](../../../packages/nb-canon/tests/revisions.test.ts)、[`core.test.ts`](../../../packages/nb-canon/tests/core.test.ts)
- Smoke：不适用——没有独立的运行入口，验收场景由上面的合同测试覆盖。
