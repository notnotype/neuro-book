---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: canon.project
owners:
  - nb-canon
  - canon 插件
---

# 世界引擎：作品里的世界

## 目标与非目标

每部作品有一个世界。本能力定义世界存在哪、怎样打开与恢复、写入怎样排队与落盘、多个进程怎样不互相覆盖、读写接口与事件、后台任务怎样独占写入、语义档的归纳怎样补算，以及在大书上要达到的速度。取舍见 [ADR 0039](../../adr/0039-world-engine-segmented-revision-log.md)。

不承诺：

- Agent 工具、自动预查、记账与写正文的任务：另行定义，它们经本能力的接口读写。
- 作者界面。
- 关键词与语义检索；给 Agent 读的只读文件视图（做不做由检索实验决定）。
- Git 分支合并：两个分支的日志合在一起出现重号时只读打开（输出 4）。
- 同一时刻在两台设备上写同一部作品（例如经同步盘）：第一版只支持同一时刻一台设备写；同步工具留下的冲突副本不读（输出 20）。
- 彻底清除删掉的内容（重写日志的工具）。
- 系列作品、跨作品共享设定。

## 术语与参与者

- **世界日志**：`<项目>/.nbook/world/log/` 下的 JSONL 文件，一行一次修订，只追加，是世界唯一的真相源。
- **段**：世界日志的一个文件。写满就开新的一段，旧段不再写。
- **世界服务**：canon 插件在 `project` 位置（[`runtime.projects`](../runtime/projects.md)）提供的服务，打开这个项目的世界，经远程服务给浏览器与服务端用（[远程服务与 RPC 协议](../runtime/plugin-channel.md)）。项目实例里只有一份世界，各调用方的远程门面都转到它。
- **独占写入**：一个持有者（例如一章的记账）在一段时间里是唯一能发布的写入者；是一份有期限、要续的租约。
- **归纳缓存**：语义档的归纳结果（[`canon.model`](model.md) 输出 9），按输入的摘要存。
- **小模型**：宿主提供的归纳函数：给字段的显示名、起点与事件，返回一句话；带一个版本标识。

## 输入与前置条件

**宿主提供**（canon 插件在项目实例里接好）：

| 输入 | 用途 |
|---|---|
| 章序 | 活页夹里章的 id 与先后，以及每章讲的世界线（[`canon.worldlines`](worldlines.md) 输入）；打开时给一次，之后每次变化再给。清单不存在时是“没有章”；清单读不出或不合法时不给新章序（输出 23） |
| 正文 | 按章 id 取当前正文，用于校验讲述的原句（[`canon.revisions`](revisions.md) 输出 3）与定位讲述的发生点（[`canon.model`](model.md) 输出 24、26）；正文变了时给出“哪一章变了”的通知 |
| 小模型 | 可选；没有时语义档一直显示“未归纳”的写法 |
| Component 类型、标注种类 | [`canon.components`](components.md) 的登记 |
| 诊断 | `canon.diagnostics` 的登记与插件经项目内接口登记的计算（[`canon.model`](model.md) 输入与前置条件） |
| 作者来源的校验 | 可选，宿主给的同步函数：拿一个作者来源，只验签名，答通过或不通过（`binds` 与实际是否一致由本能力先比，[`canon.revisions`](revisions.md) 输出 21）；没有时需要来源的写入都不通过。本期宿主使用进程内临时密钥签发浏览器确认，不落盘（planned） |
| 项目标识 | 宿主打开世界时给，作者授权的 `binds.project` 用它 |
| 历法与模糊词表 | 作品设置里的（[`canon.time`](time.md)）；变了时再给 |

**世界服务的方法**（远程调用；读取结果都带版本）：

| 方法 | 种类 | 主要参数 | 结果 |
|---|---|---|---|
| `status` | 读 | — | 版本、可写或只读（带原因）、独占写入的持有者、诊断（含最近一次打开与发布的重算量与耗时） |
| `entry` | 读 | 条目 id、读取位置、模式、是否要来历；另可要每个字段最近一次改动 | 条目在这个位置的样子（[`canon.model`](model.md) 输出 5、14、15）；另带上级、本体与分组（输出 33），要了的话每个字段状态带最近一次改动（输出 32）；引用字段有值时另带它指向的条目在这个位置上的名字（按条目 id，删除的写“已删除的条目”） |
| `tree` | 读 | 父条目、游标、可选 `excludeKinds`（planned） | 条目树的一层（每项带它的分组）；另可给读取位置与模式，每项与页多带的见输出 30（planned） |
| `textBlocks`（planned） | 读 | 条目 id、读取位置（只按实际模式读） | 读取戳、服务器解析后的位置（写明线）与这个位置上主文字的每一块：`id`、`source`；`write`：改设定时改这一块的字写到哪（`init` 初值、`change` 给出它的那条变更并带 `change`）；`fixed`：碰过它的变更 id（任何一条线上的，与改设定删块的拒收同一个判断，[`canon.revisions`](revisions.md) 输出 25），非空就不能删；`anchor`：改设定时把新块放在它后面该写的 `after`（初值里的块是它自己，剧情加出来的块是沿锚点追到的初值块，追到最前为 `null`；锚点取读取位置那条线上加出这一块的那条补丁的，两条线上各有一块同号的块时各追各的，同一条变更里删了又加的取最后加的那一份）；`init`：在初值里是第几块，不在初值里时没有。条目不存在或已删除为 `null`；全部的块超过输出 18 的预算时是 `too-large`，不分页 |
| `lookup` | 读 | 名字或别名的列表、读取位置 | 每个词：匹配到的条目（按这个位置上有效的名字），或没找到 |
| `findEntries`（planned） | 读 | 搜索词（名字或别名的片段）、可选的种类与类型、读取位置（缺省最后一章末尾）、游标与条数 | 名字或别名不分大小写地包含搜索词的条目（id、这个位置上的名字、种类、上级、出场了没有，只按别名命中时给出别名），排序全等、前缀、包含（名字先于别名），同档按树序（上级在前、它的子条目紧跟着，同一层按顺序与 id）；不列删除的；共几条与游标。带视图令牌一律拒 |
| `entries` | 读 | 可选的名字或别名片段、种类、类型、`under`（某个条目的全部子孙，那个条目可以是已删除的）、`include`（`fields`、`text`）、读取位置与模式（同 `entry`）、游标与条数（不带主文字至多 500、带主文字至多 100） | 按树序列出这个位置上没删除的、符合筛选的条目（筛选同 `findEntries`，不分档）：id、种类、上级、这个位置上的名字、别名、简介、出场了没有；带字段时另有各模块字段的状态（同 `entry` 的 `view.namespaces`），声明按类型给一份（这一页用到的模块），条目自己声明过字段的模块在那一项另给全；带主文字时另有按块的给 Agent 的渲染（[`canon.rendering`](rendering.md)）。共几条与游标；已删除的上级不列，子孙的上级仍是它的 id。给 Agent 的代码按批读（[`canon.agent-tools`](agent-tools.md) 的对象 `canon`）。带视图令牌一律拒；一页超过消息预算时减半条数重取（主文字很长的条目多时一页要重渲染几次，已知限制） |
| `referrers` | 读 | 条目 id、一个字段地址 `via`（类型固定的、值里能有引用的字段：引用字段、以引用为键或带引用子字段的列表）、可选的副信息地址 `detail`（同一条目上的文字字段）、读取位置与模式（同 `entry`）、游标与条数 | 在这个位置上经 `via` 指向这个条目的条目（id、这个位置上的名字、种类；给了 `detail` 时带它的值，超过 200 字截断），按树序；删除的与这个位置上尚未出场的不列（筛在分页之前）；共几条与游标。“指向”按发布时列引用的同一个规则（[`canon.components`](components.md) 输出 18）。`via` 不是这样的字段、`detail` 不是文字字段时失败 `invalid-input`，条目不存在或已删除时失败 `not-found`；带视图令牌一律拒 |
| `usage` | 读 | 条目 id | 这个条目现在被用在多少处：没删除的直接子条目数 `children`、引用它的别的条目数 `entries`、写到它的剧情变更数 `changes`（已撤销的不算）。引用按发布时列引用的同一个规则，主文字的标签里写着它的也算；一个条目、一条变更里引用几次只算一处；不看读取位置，因为删除对每个位置都生效。条目不存在或已删除时失败 `not-found`；带视图令牌一律拒 |
| `changes` | 读 | 筛选（章、涉及的条目、改了哪个命名空间 `namespace`（有改动落在它下面；给了条目时只算这个条目上的改动；planned）、剧情线 `line`、已写或计划、生效状态、计划进展、性质、安放在哪条世界线 `placedOn`、只列某条线视图里的 `inView`、安放的范围 `{after?, through?}`：变更 id，按安放的全序，`after` 不含、`through` 含）（planned：筛选改为输出 37）、按哪条世界线算 `worldline`（缺省当前线）、游标、条数 | 剧情变更，每条带生效状态、安放的线 `placedOn` 与这次套没套上；套没套上与计划进展按 `worldline` 那条线算，不在它视图里的为 null（[`canon.worldlines`](worldlines.md)）。带视图令牌时 `worldline` 是令牌的线、只列它视图里的；筛选另有 `before`，另可从新到旧，页带总数（输出 31） |
| `object` | 读 | 对象的种类与 id | 存下来的那个对象（条目、剧情变更、核对点、决策、正文建议；planned：另有插件记录），没有时为空；改它的写入请求从这里取原样（planned：剧情变更另带一拍的章 `chapter`，按它所在的线的讲述主序算，[`canon.author-ui`](author-ui.md) 术语“一拍的章”） |
| `records`（planned） | 读 | 记录种类、是否列已删除的、游标、条数 | 这个种类的插件记录（[`canon.model`](model.md) 输出 47），按 id 的数值部分排，带读取戳；种类不在时照常列出存下的、各带诊断 |
| `pending` | 读 | 读取位置（缺省见 [`canon.model`](model.md) 输出 21）、模式（缺省实际模式）、哪一组（待处理、提示或已处理）、游标、条数 | 这一组的一页，按同一 Spec 输出 16 排序；每页都带“完整与否”、没算出与被截断的诊断、因插件停用而未计算的诊断（输出 34）、各组的总数，以及待定的决策与未处理的正文建议各有几条；另带这一页提到的插件诊断（这一页的发现与重复键的提示、没算出的、被截断的）的显示名，即声明的 `label`；停用的诊断声明已经不在，不带。显示名是读取时的显示数据，不属于读取输入（[`canon.model`](model.md) 输出 36）（planned） |
| `decisions`、`suggestions` | 读 | 状态筛选、游标；`decisions` 还能按挂的对象筛 | 决策、正文建议 |
| `lines` | 读 | — | 世界线的树：每条线的 id、名字、父线、种类、定义它的分叉、在实际模式与按计划模式下各自存不存在（planned：只给一个“存不存在”，两种模式相同）、是否已建；分叉写了的另带触发处、谁、往回多久、带过去的字段、结束方式与停在哪一拍（[`canon.worldlines`](worldlines.md)） |
| `presence` | 读 | 人（条目 id）、线、安放的范围（planned：先后上的两点，[`canon.model`](model.md) 输出 29）、模式 | 他在场的剧情变更，另给这段里没记参与者的变更数（[`canon.model`](model.md) 输出 29） |
| `tellings` | 读 | 讲述位置或章的范围、筛选（条目、标注种类、是否生效）、游标 | 讲述、所在的对象、发生点、失联与原因（[`canon.model`](model.md) 输出 24 到 27）（planned：另可给线 `line`，每条讲述另带章里第几 `order`、“章已不在” `chapterMissing`，候选讲述另带分类 `class`：`main` 主序、`flashback` 补叙、`foreshadow` 预叙、`merged` 并入主序的读取位置讲述、`unmerged` 没并入的，[`canon.model`](model.md) 输出 43） |
| `pointAt`（planned） | 读 | 读取位置 | 它换算出的先后上的点（[`canon.model`](model.md) 输出 44、45；子线读值时带过去的抬升不算）；失败 `chapter-not-found`、`position-invalid`、`line-not-found`；带视图令牌得 `view-denied` |
| `time` | 读 | 线、模式、查询（[`canon.time`](time.md) 输出 8） | 范围与依据 |
| `timeline` | 读 | 线、模式、几个人、游标与条数 | 一条线上每一拍的起止、年龄与整条线的时间待处理（[`canon.time`](time.md) 输出 21） |
| `previewWhen`、`timeRepairs`、`previewTime` | 读 | 换成的说法；说法的键；历法、第 1 天与词表 | 换上以后会怎样，不写世界（[`canon.time`](time.md) 输出 22 到 24） |
| `openView` | 读 | 看的人（条目 id，可以没有）、线、位置上限（读取位置）、用途（`writer`、`character`、其它文字） | 视图令牌（输出 24） |
| `closeView` | 读 | 视图令牌 | — |
| `viewAudit` | 读 | 游标 | 视图里被拒的读取（输出 24） |
| `revisions` | 读 | 筛选（章、条目、写入者）、游标 | 改动记录（[`canon.revisions`](revisions.md) 输出 14） |
| `revision` | 读 | 修订 id | 这一次修订的全部（输出 29），没有时为空 |
| `chapters` | 读 | — | 章表，含扁平章列表与活页夹分组树 `groups`（输出 28，`groups` planned） |
| `origins`（planned） | 读 | 地址（条目 id 加路径）、读取位置、模式、游标、条数 | 这个地址的来历的一页，从最近一步往前（[`canon.model`](model.md) 输出 37） |
| `components` | 读 | — | 登记的 Component 类型与字段声明（[`canon.components`](components.md) 输出 21） |
| `tags`（planned） | 读 | — | 登记的标签：按标签名排的声明、登记表的诊断与摘要，带读取戳（[`canon.tags`](tags.md)“输入与前置条件”） |
| `render` | 读 | 条目、读取位置、模式、给作者或 Agent | [`canon.rendering`](rendering.md) 输出 7、8；结果带版本、位置与模式，回写时照带 |
| `renderSource`（planned） | 读 | 条目、一段源文字、读取位置、模式；不收视图令牌 | [`canon.rendering`](rendering.md) 输出 16：把这段源文字当作条目的主文字渲染成给作者的一块，带版本、位置与模式；不写入。条目不存在为 `null`；源文字超过 5 万个字符（UTF-16 码元）、或结果超过输出 18 的预算时是 `too-large` |
| `preview` | 读 | 写入请求，或还原请求（修订 id、是否连同依赖） | [`canon.revisions`](revisions.md) 输出 5；还原请求的预览另给补偿与需要的作者授权（同一 Spec 输出 21） |
| `previewEdit` | 读 | `input`：`{kind: "edit" \| "delta" \| "note", …}`，`kind` 写明是哪一种，其余是 `editInPlace`、`recordDelta` 或 `recordNote` 那一种写入的业务字段，不带独占令牌 | [`canon.revisions`](revisions.md) 输出 22 |
| `outcome` | 读 | 请求 id | 这次写入有没有发布、发布成了哪次修订（[`canon.revisions`](revisions.md) 输出 16） |
| `publish` | 写 | 写入请求，可选独占令牌 | 修订 id、版本、新对象的 id 对照，或失败 |
| `editInPlace`、`recordDelta`、`writeBack`（planned：删掉 `writeBack`，主文字经 `editEntries` 写） | 写 | 见 [`canon.revisions`](revisions.md) 输出 8、9 与 [`canon.rendering`](rendering.md) 输出 12；可选独占令牌 | 同 `publish` |
| `editEntries` | 写 | `input`：一次改几处的输入（[`canon.revisions`](revisions.md) 输出 25）；可选独占令牌 | 同 `publish`，另带各项的路由与发布后的读取戳（重发同一请求 id 时没有）：读取戳在写队列里按换上的世界算，写入者接着写时带它不用重读（写后另查状态时，两步之间别人的写入会被算成读过） |
| `previewEntries` | 读 | `input`：同 `editEntries` | 各项的路由、预览的修订、后面改过同一地址的记录 |
| `recordNote`（planned） | 写 | 读取位置、语义档字段的地址、一句发生了什么、读到的值；可选独占令牌 | 同 `publish`（[`canon.revisions`](revisions.md) 输出 23） |
| `revert` | 写 | 修订 id、是否连同依赖、请求 id、作者授权（[`canon.revisions`](revisions.md) 输出 21，补偿里有需要来源的决策修改时必带）；可选独占令牌 | 同 `publish` |
| `acquireExclusive` | 写 | 一句说明（“第 5 章记账”） | 令牌与到期时间，或 `busy` |
| `renewExclusive` | 写 | 令牌 | 新的到期时间，或 `exclusive-lost` |
| `releaseExclusive` | 写 | 令牌 | — |
| `breakExclusive` | 写 | — | 作者强行解除当前的独占写入 |

读取位置都可以带线（[`canon.worldlines`](worldlines.md) 输出 12）；读方法都可以带视图令牌（输出 24）。（planned）读取位置另有“某一拍之前”“某一拍之后”（[`canon.model`](model.md) 输出 44）；指向的那一拍不存在、没有先后或不在所读的线的视图里时，读取失败 `position-invalid`。

**事件**：`changed`（每次世界版本前进后：`{version, revision, by, what, title}`；一次读进别的进程写的几行时，每行一个）、`exclusive`（独占写入开始或结束：持有者的说明）、`reduced`（补上了归纳，版本不变）、`textChanged`（宿主通知某一章的正文变了，版本不变：`{chapter}`，输出 25）、`inputChanged`（章表、登记的类型、插件诊断的登记或标注种类变了而版本没动：`{what}`，输出 34）。

## 输出与可观察行为

1. **一个项目一个世界。** 世界服务在项目实例启动时打开这个项目的世界；同一项目实例里的所有调用方（所有窗口、服务端插件、经它们来的 Agent 与后台任务）共用它。浏览器里的插件经 canon 插件的浏览器入口，以自己的身份转到本窗口绑定的项目实例；窗口没有绑定项目时调用得到 `no-project`。
2. **日志的格式。** 每行一个 JSON 对象，是一次修订（[`canon.revisions`](revisions.md) 的形状），另带 `"format": 2`（讲述的 id 与标注、参与者、性质、时间说法、分叉与安放的线、决策）。格式 1 的行按“不认识的格式”处理（输出 4）：从第一行格式 1 的行起不重放，世界只读，不迁移；（planned：格式改为 3：剧情变更去掉 `kind`、`links`、`lines` 与安放，加确定度、已记账、先后键、线、一句话与描述、前因 `{change, note?}`；讲述加章里第几；核对点与出场存先后上的点；决策加几组拍；新增插件记录（[`canon.model`](model.md) 输入）。格式 1、2 的世界拒绝打开，见输出 36）UTF-8，以换行结尾。版本号从 1 起，每行比上一行大一，跨段也一样。段的文件名是这一段第一行的版本号，左补零到至少 6 位，扩展名 `.jsonl`；打开时按数值排序。
3. **分段。** 追加前，当前这一段已有 256 KiB 或更多时，新开一段；一行不跨段。一行本身超过 256 KiB 时，它独占一段。一行最大 4 MiB，超过的写入拒收（`too-large`）。旧段此后不再写。
4. **打开。** 持日志的跨进程锁，依次读各段、逐行解析、按顺序重放：
   - 目录不存在：空世界，版本 0；
   - 最后一段的末尾有一截没有换行结尾的字节（写了一半）：把这截字节另存到 `.nbook/world/` 下带时间的旁存文件，从段里截掉，写诊断 `torn-tail`，照常可写；
   - 任何一行（包括最后一行）以换行结尾却解析不了、版本号不连续、或不认识的 `format`：只重放到这一行之前，世界只读（`world-read-only`），诊断指出段与行；不改写任何文件。（planned：格式 1、2 的行不在这里，按输出 36 拒开）
5. **读的是某一个版本。** 每个读取结果带版本，同一次读取内部看到的是同一个版本；发布进行中、或正在读进别的进程写的行时，读取看到的是之前的完整版本，完成后的读取看到新版本，不会看到一半。
6. **单写者。** 一个项目实例里所有写入排队、一次一个：在当前版本上校验与计算（[`canon.revisions`](revisions.md)），写进日志，写入确定落盘后才更新内存里的世界、发 `changed`。成功返回之后，即使进程崩溃或断电，重开后也看得到这次修订。预览不排队。
7. **写盘失败。** 写入日志失败、且能确定没有落盘（写之前就失败，或已写的部分已截回并落盘）时，这次写入失败（`write-failed`），内存里的世界不变。不能确定有没有落盘时，世界转为只读（`write-unknown`），这次写入的结局按 `outcome` 查：重开项目后，日志里有这次的请求 id 就是已发布。
8. **两个进程。** 写入时持日志的跨进程锁，核对日志的尾部（最后一段的文件名与长度）还是本实例上次读写后的样子；不是（别的 NeuroBook 进程写过），先把新增的行读进来（输出 17），再按 [`canon.revisions`](revisions.md) 输出 7 判这次请求冲不冲突；写完后再核对一次尾部，发现重号就转为只读并写诊断；然后释放锁。
9. **章序。** 打开后与每次宿主给出新章序时，章序与世界里最近一次记下的不同，就发布一次章序调整修订（[`canon.model`](model.md) 输出 3）。章序调整是系统写入，不受独占写入限制；发布前在持锁、读进别的进程写的行之后再比一次，相同就不发。世界从没记过章序、宿主给的也是空的（没有活页夹，或活页夹里没有章）时，不论版本都不发布。世界只读时不发布，只按宿主给的章序计算并写诊断。
10. **独占写入。** 申请独占的调用方同时持有一个租约订阅；`acquireExclusive` 成功后得到令牌与到期时间（60 秒后）；带这张令牌的写入或 `renewExclusive` 把到期时间往后推 60 秒。持有期间，不带这张令牌的写入都得到 `busy`（详情是持有者的说明与开始时间），读取不受影响；同一时刻只有一个持有者，第二次申请得到 `busy`。持有者 `releaseExclusive`、到期没续、租约订阅结束（所经的连接断开、调用方实例失效或入口停止）、作者 `breakExclusive`，都结束独占并发 `exclusive` 事件；结束后，旧令牌的写入与续期得到 `exclusive-lost`。独占只在这个项目实例里有效：另一个 NeuroBook 进程打开同一部作品时不受它限制，那边的写入按 [`canon.revisions`](revisions.md) 输出 7 判冲突。
11. **补归纳。** 读取遇到缓存里没有的归纳时，结果先标“未归纳”（[`canon.model`](model.md) 输出 9），并把这个输入排进补算；每次发布后，把这次修订涉及的条目在最新一章末尾缺的归纳也排进去；别的条目缺的归纳读到时才排。补算在写入队列之外调用小模型，成功后追加进归纳缓存，发 `reduced`；失败的写诊断、下次遇到再排。同一个项目实例里，同一输入同一时刻只算一次。补算不改版本，也不挡发布。
12. **归纳缓存。** 在 `<项目>/.nbook/cache/reductions.jsonl`，一行一条，只追加，每行一次写完。键是这些输入的 SHA-256：字段所属类型与字段 id、显示名、种类与单位、起点、事件列表、小模型的版本标识。同一个键有几行时，取文件里最早的那条有效的；坏行跳过并写诊断。删掉它只会让值暂时回到“未归纳”并重新调小模型。
13. **不经文件服务。** 世界日志与缓存在控制目录 `.nbook/` 下，由世界服务直接读写，不经 nbook.files，不进 nb-history（[`workspace/files.md`](../workspace/files.md)）。
14. **速度。** 在参考机器（项目文件底座定的 i5-1035G1）上，系统负载低于 1，在项目进程里直接调用（不经远程），用三百万字的模拟世界（约 1000 章，每章 5 个计划、15 条已写变更、2 个核对点，约 520 个条目，日志约 19 MB，形状同“证据”里的规模测量）：
    - （planned：模拟世界的形状改为“每章 20 拍：15 拍定了、已记账、有正文讲述，5 拍定了、没记账、只有细纲讲述”，其余照旧）
    - 打开到可以读（日志文件已在系统缓存里；从开始打开到第一次读取可以返回，含重放与首次计算）：2 秒以内；
    - 打开之后，在随机的读取位置读随机的一个条目（实际模式，不要来历）：50 次的中位数在 20 毫秒以内；按计划模式第一次读取 1 秒以内，之后同样 20 毫秒以内；
    - 在最新一章发布一次记账（15 条变更、2 个核对点，含校验、计算、写入落盘，不算小模型）：10 次的中位数在 100 毫秒以内；
    - 改一个常出场条目的初值（影响从第 1 章起）：5 次的中位数在 1 秒以内。有几条世界线时，每条受影响的线另算一次（没建的多约两次整条线的构建，[`canon.worldlines`](worldlines.md) 输出 15、17）。
15. **停止。** 项目实例停止时：正在进行的那次发布做完或失败；排着的写入得到 `stopping`；独占写入结束；补算中的归纳丢弃。
16. **按请求 id 查结局。** `outcome` 按请求 id 回答：已发布（修订 id 与版本）、没有这个请求、或世界只读期间无法确定（`write-unknown`）。
17. **别的进程写的行。** 别的 NeuroBook 进程追加到日志的行，在本实例下一次写入前（输出 8）或日志目录变化时读进来。读入一律在持锁时做（目录变化只是提示），只读以换行结尾的完整行；尾部比记下的短时视为日志被外部改动，转为只读并写诊断。读进来的行在一份新的世界上重放、整体换上，再按每行发 `changed`；与本实例的有重号时转为只读。
18. **大小上限。** 写入请求与读取结果的预算是远程消息的上限（1 MiB）减去 64 KiB：请求超过预算时在调用方一侧就得到 `too-large`，不发出；结果超过预算时世界服务回 `too-large`；列表类的方法用游标分页，单页不超过预算。
19. **游标。** 游标记着它所属的读取输入的摘要（[`canon.model`](model.md) 输出 36）与它的读取参数；读取输入的任何一项变了，拿着旧游标继续读得到 `cursor-stale`，从头再读。读取结果都带世界版本、正文快照的摘要与读取输入的摘要。
20. **日志目录里的其它文件。** 文件名不符合输出 2 的文件（例如同步工具留下的冲突副本）不读，写诊断 `foreign-file`，列出文件名。
21. **目录。** 第一次写入前（含打开时修复写了一半的末行），先建好 `.nbook/world/log/` 与 `.nbook/locks/`。
22. **等锁。** 跨进程锁约 3 秒内拿不到（与项目里别的跨进程写入同一把锁的等法），这次写入或打开时的修复失败（`world-locked`），世界不变；正常关闭时锁随即释放，进程崩溃留下的锁最迟 10 秒后可被接管。
23. **活页夹清单坏了。** 宿主读活页夹清单失败或清单不合法时，世界不改章序，继续按上一次的章序计算，写诊断 `binder-invalid`；清单恢复后照常。清单里没有的章节文件不算章。
24. **视图。** `openView` 给出一张绑定了看的人、线与位置上限的视图令牌，寿命不超过申请它的调用方实例，`closeView` 或调用方断开即失效（之后用它得到 `view-denied`）。带令牌时，`entry`、`render`、`lookup`、`presence`、`time` 的读取位置与范围不写时夹到上限；写了晚于上限的位置、范围或讲述位置，或指向别的线，得到 `view-denied`。`changes`、`tellings` 只返回安放（讲述位置）不晚于上限、在这条线视图里的；（planned：上限是读取位置，按 [`canon.model`](model.md) 输出 44 换算成先后上的点；“晚于上限的位置”按换算出的点比（输出 45）；`changes` 只返回先后在上限的点之内、在这条线视图里的变更，没有先后的不返回；`tellings` 照旧按讲述位置；楔子讲的拍不在主序上，不会把上限推到后面）`object`、`tree`、`revisions`、`decisions`、`suggestions`、`pending`（planned：另有 `pointAt`）带令牌一律 `view-denied`；带令牌的写入与预览一律 `view-denied`。进程内的调用方拿到的令牌，在它的插件入口停止时失效。按计划模式读取照常（上限之前安放的计划都在；planned：上限的点之内定了、生效的变更都在）。带令牌读条目与渲染时不给“之后才启用的命名空间”（那是上限之后的事）。带令牌的 `time` 只用上限之前安放的事建网（[`canon.time`](time.md) 输出 15）。每次被拒记一条：时间、看的人、用途、方法、要读的位置；插件在视图之上把一些对象换成占位的（例如剧情插件按知情挡掉的知识点），经项目内接口记进同一份审计，种类为“占位”、带被挡的对象。每个项目实例在内存里留最近 500 条，`viewAudit` 可读、可以按看的人筛，游标按条目的序号（不随读取输入作废），项目实例停止时丢弃。视图只管线与位置，不按知情过滤内容：按视角过滤保密的知识点由剧情插件在视图之上做（[`plot/knowledge.md`](../plot/knowledge.md) 输出 9）。
25. **正文变了。** 宿主通知某一章的正文变了以后，这一章的讲述的发生点与失联在下一次读取时按新正文算，世界版本不变，发 `textChanged`。因此同一版本上，讲述的发生点、失联、读过的讲述，以及依赖它们的诊断与提示，会随正文变化（[`canon.model`](model.md) 输出 24、26）；别的读取结果不受正文影响。
26. **线与诊断的耗时。** `status` 另给出当前打开的视图数（看令牌有没有随调用方收口）；`status` 的诊断另给出：最近一次发布更新了哪些线、各带全部适用的原因（`records` 视图里的记录变了、`carry` 带过去的值变了、`entries` 条目的初值变了、`structural` 分叉的定义、章序或登记变了而从头建、`built` 为这次发布当场建的），各线是否已建与常驻（[`canon.worldlines`](worldlines.md) 输出 8、9、17）；最近几次插件诊断的计算耗时，一次超过 200 毫秒的标出来（[`canon.model`](model.md) 输出 34）。这些不进读取结果。
27. **诊断的计算。** 插件诊断的计算在世界服务所在的项目实例里同步调用，读的是同一版本的世界；它们的发现与本能力自己的待处理一起受输出 18 的大小上限与游标约束。
28. **章表。** `chapters` 返回按章序的每一章：章 id、序号（从 1 起）、标题（宿主给的，取自这一章的章节文件名；没有时为空）、这一章各段讲的线（没分段的章是从第 1 段起的一段），带读取戳（输出 19）；另带 `groups`（planned）：保留活页夹 `binder.xml` 里嵌套 `<group title>` 与章节点的层级树（没有分组时即扁平章节点列表，扁平 `chapters` 照旧保留）。章序、章标题与 `groups` 作为同一份宿主输入原子切换，仅改卷名或调整章所属分组而章序不变时不推进世界版本，照常发 `inputChanged(chapters)` 并刷新读取代次，项目内快照 `CanonSnapshot` 同步携带同一份章表与 `groups`（planned）。带视图令牌时 `chapters` 只返回位置上限及以前的章，并按同一可见章集自底向上裁剪 `groups`（去掉不含可见章的分组，不泄露未来章与未来卷名）（planned）。
29. **读一次修订。** `revision` 按 id 返回存下来的修订（[`canon.revisions`](revisions.md)“存下来的修订”：谁、种类、标题、时间、章、操作、带来的变化），另带能不能还原与原因（同一 Spec 输出 14）；不存在时为空。是一次还原时另带还原的是哪一次（planned）。带视图令牌时拒绝（`view-denied`），同改动记录。
30. **条目树带位置。** `tree` 给了读取位置时，每项另带这个位置上的名字 `nameAt`、是否已出场 `appeared`、它是谁的马甲 `sameAs`（不是马甲时为空）；现有的 `name`（初值里的名字）、`deleted` 不变；不给位置时只有原来的字段。模式缺省实际模式，也可以按计划模式读（planned）。已删除的条目只在它还有没删除的子孙时列出（同一 Spec 输出 23 的墓碑），`hasChildren` 与页另带的 `remaining`（这一层在这一页之后还有几项）都只数会列出的。另可给 `excludeKinds`（planned，规范化去重排序后的条目种类列表）：语义为隐藏匹配 `type` 的节点并将其可见子孙向上提升到最近可见祖先（避免误挂在隐藏节点下的普通设定失联），同一投影统一用于 `items`、`hasChildren`、`remaining` 与墓碑裁剪（只挂着被排除叶子子条目的父条目不显示展开箭头）；规范化后的 `excludeKinds`、位置与模式都属于游标的读取参数（输出 19）（planned）。位置的线读不到得 `line-not-found`，章不存在得 `chapter-not-found`（planned）。
31. **剧情变更的筛选与顺序。** `changes` 的筛选另有 `before`（读取位置与模式）：只列安放在这个位置之前的变更，“之前”按 [`canon.model`](model.md) 输出 2 的全序。已写的不论生效状态都列（要只看生效的另给 `status`）；计划只在按计划模式时列，生效的计划只列这个位置计入的（同一 Spec 输出 5：已兑现、被取代的不算），待定与已撤销的计划按安放列（planned）。（planned：前两句改为“`before` 只列先后在这个位置换算出的点之内的变更（[`canon.model`](model.md) 输出 44、45）；实际模式列已记账的，按计划模式另列没记账、定了的，设想只在筛选写了确定度时列；生效状态不论，要只看生效的另给 `status`”）按这个位置的线算（不写线时是那一章讲的线），只列那条线视图里的；与 `range` 同用时取交集（planned）。位置是初值时一条也没有。`order` 为 `desc` 时从新到旧，缺省从旧到新；同一安放（同一章、同一排序键）的按 id 排（planned）。（planned：顺序按先后键的全序，没有先后的排在最后、按 id）页另带 `total`：符合筛选的总条数。`before` 与 `order` 属于游标的读取参数（输出 19）（planned）。`namespace` 也是筛选的一部分、随筛选进游标的读取参数：换了命名空间拿旧游标得到 `cursor-stale`；不给条目时算任何条目上落在这个命名空间下的改动（planned）。
32. **字段状态带最近一次改动。** `entry` 的调用方要了的时候，每个字段状态另带 `changedAt`：所选位置之前，最近一次定下这个地址（含它的元素与子字段）的值的那一步，`{by: "change" | "check", id, at}`。算的是来历里（[`canon.model`](model.md) 输出 15）最后一步不是初值、不是归纳的那一步：剧情变更的补丁给那条变更与它的安放（与来历同一个口径：整条变更套上了、补丁碰到这个字段就算），核对点给的起点给那个核对点与它的安放（planned：`at` 改为剧情变更的先后键与线、核对点的点），子线上带过去而本线没再改过的给原线上的那一条，不给分叉；值只由初值给出时没有。按计划模式时计入的计划也算（planned）。（planned：“计入的计划”改为按计划模式的成员）带这一项的读取同样在输出 14 的预算之内（planned）。带视图令牌时不给（planned）。
33. **条目读取带上级、本体、分组与字段声明。**（planned）`entry` 另带 `ancestors`（从最上面一级到直接上级，每级是条目的 id 与它在这个位置上的名字；没有上级时为空）、`sameAs`（它是谁的马甲：本体的 id 与名字，不是马甲时为空）、`folder`（分组）、`kind`（种类，条目的 `type`）、`appears`（出场：存下的安放，一开始就在时为空；planned：存下的先后上的点）与 `declarations`（每个命名空间生效的字段声明，[`canon.components`](components.md) 输出 21）；条目树每项的 `sameAs` 只是本体的 id。带视图令牌时这几项都不给：上级与本体会说出马甲是谁。
34. **版本不动的变化。** 世界版本没有前进、读取的结果却会变时，发 `inputChanged`，`what` 说是哪一样变了。调用方收到后重读依赖它的读取（planned）：
    - `time`：历法、第 1 天或词表换了，内容真的不同才发；重读带时间的读取。
    - `chapters`：章表变了而没有发布修订（只改了某一章各段讲的线、章的标题变了，或世界只读、写入失败时宿主给的新章序照样换上，输出 28）；正常的章序调整发布修订，发的是 `changed`。重读章表与按章写的读取。
    - `components`：登记的 Component 类型或字段声明变了；重读登记的类型与依赖字段声明的读取（planned）。
    - `diagnostics`：插件诊断的声明变了（插件启用、停用或升级；声明的级别、显示名这些改了而版本没改也算），插件的项目入口登记或注销了诊断的计算，或报告了新的数据版本；重读 `pending`（planned）。此前拿到的 `pending` 游标得到 `cursor-stale`，即使读取输入的摘要没变（同一插件以同一数据版本换了一套计算时就是这样）。
    - `marks`：登记的标注种类变了；重读讲述与带标注提示的对象读取（[`canon.model`](model.md) 输出 28）。（planned）
    - `records`：登记的插件记录种类变了；重读 `records` 与记录的 `object` 读取，它们的诊断（`record-kind-unknown`、`record-version-unsupported`）可能变了（[`canon.model`](model.md) 输出 47）。（planned）
35. **新方法与视图令牌。** 带视图令牌时：`components` 照常（登记不涉及位置）（planned）；`origins`、`revision` 拒绝（`view-denied`）；`chapters` 按输出 28；`previewEdit`、`recordNote` 同别的预览与写入，拒绝。（planned）`records` 拒绝（`view-denied`）：记录不随位置变，无法按位置上限裁剪。（planned）
36. **旧格式拒开。**（planned）打开时日志里有格式 1 或 2 的行：世界不重放、不打开，进入“需要转换”状态：除 `status` 以外的读写都得到 `world-format-outdated`，详情写日志用的格式、第一处旧格式所在的段与行，与“用转换命令转换后再打开”；不改写、不挪动任何文件。`status` 照常返回这个状态与同样的详情。空目录与只有格式 3 的日志照常打开；比 3 大的、不认识的格式照输出 4 只读。转换命令 `nbook migrate` 见 [`canon.conversion`](conversion.md)，不属于本能力，也不进插件的业务代码。
37. **`changes` 的筛选。**（planned）在输出 31 的基础上（`before`、`status`、`order`、`range` 照输出 31 的 planned 口径），其余筛选改为：章（这一章有正文、细纲或读取位置的讲述的变更）、涉及的条目、`namespace`（同上）、确定度 `certainty`、已记账 `booked`、生效状态、性质、所在线 `placedOn`、只列某条线视图里的 `inView`、有没有先后 `ordered`、讲述 `told`（`none` 没有正文或细纲讲述（读取位置的讲述不算，[`canon.model`](model.md) 输出 43）、`unwritten` 有正文或细纲讲述但没写、`written` 写了，[`canon.model`](model.md) 输出 46）、落选 `discarded`（[`canon.model`](model.md) 输出 48）、先后的范围 `{after?, through?}`（变更 id，按先后键的全序，`after` 不含、`through` 含；没有先后的变更不在任何范围里）。去掉剧情线 `line`、已写或计划与计划进展。每条变更另带确定度、已记账、先后键、线、写没写 `written`、落选与否 `discarded?: {decision, group}`（受限视图不带）、一拍的章 `chapter`（章 id，按 `worldline` 那条线的讲述主序；主序上没讲过时不带；带视图令牌时讲到的章晚于上限、或上限不是章位置时不带）、前因的分类 `causes: [{change, kind}]`（`kind` 为 `ordinary` 普通、`cross-line` 跨世界线、`unreachable` 够不着，[`canon.model`](model.md) 输出 39；与 `causedBy` 逐项对应）；套没套上仍按 `worldline` 那条线算。
38. **远程合同的版本。**（planned）随格式 3，已有方法的输入与语义变了（读取位置、剧情变更的形状、`changes` 与 `presence` 的筛选），远程合同 `nbook.canon/world` 的版本从 2 升到 3。版本不同的调用方得到路由层的 `version-changed`（[远程服务与 RPC 协议](../runtime/plugin-channel.md)），刷新页面后照常；旧会话里 Agent 工具与 eval 对象按旧形状发来的调用同样失败，不按旧形状猜。

## 状态与转换

| 世界状态 | 怎样进入 | 读 | 写 |
|---|---|---|---|
| 打开中 | 项目实例启动 | 等打开完成 | 等打开完成 |
| 可写 | 打开成功 | 可以 | 排队 |
| 独占中 | `acquireExclusive` | 可以 | 只有持令牌的；其余 `busy` |
| 只读 | 坏行、版本不连续、不认识的格式、重号、写入结局不确定 | 可以（到坏行之前，或到最后确定的版本） | `world-read-only` 或 `write-unknown` |
| 需要转换（planned） | 日志里有格式 1 或 2 的行（输出 36） | `world-format-outdated`（`status` 除外） | `world-format-outdated` |
| 已停止 | 项目实例停止 | — | `stopping` |

时序与寿命：

- 方法在世界打开完成后才处理，之前到达的调用等待打开完成；打开后只读时读取照常、写入失败。
- `changed` 事件在写入落盘、内存换上新版本之后发出；收到事件后再读，一定读到不早于事件里版本的世界。
- 独占令牌的寿命不超过它的到期时间，也不超过申请它的调用方实例；调用方断开即失效。
- 同一个窗口重连后（[远程服务与 RPC 协议](../runtime/plugin-channel.md)）重新订阅事件，先读一次 `status` 拿当前版本。

## 副作用与数据

- `<项目>/.nbook/world/log/*.jsonl`：世界日志，属于作品，要备份；作者用 Git 时应提交。
- `<项目>/.nbook/world/` 下的旁存文件：写一半的末行（输出 4），作者确认无用后可以删。
- `<项目>/.nbook/cache/reductions.jsonl`：归纳缓存，可以删。
- `<项目>/.nbook/locks/` 下的锁：跨进程锁（输出 22）。
- 内存：世界的全部对象与修订都在项目实例的内存里。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `world-read-only` | 日志有坏行、版本不连续、重号、格式不认识 | 读诊断，修好日志文件后重开项目 |
| `write-unknown` | 上一次写入有没有落盘不确定，世界转为只读 | 重开项目，按请求 id 查结局 |
| `busy` | 别人正在独占写入 | 等 `exclusive` 事件；作者可以强行解除 |
| `exclusive-lost` | 独占已结束（到期、断开或被强行解除），旧令牌作废 | 停止这次任务 |
| `world-locked` | 跨进程锁约 3 秒内拿不到 | 稍后重试；查别的 NeuroBook 进程 |
| `write-failed` | 写盘失败，确定没有写进去，世界没变 | 看诊断（磁盘、权限）后重试 |
| `too-large` | 请求、结果或一行日志超过上限 | 拆小；列表用游标 |
| `cursor-stale` | 游标所属的版本已经过去 | 从头再读 |
| `chapter-not-found` | 读取位置指向不存在或已删除的章 | 换位置 |
| `position-invalid`（planned） | 读取位置“某一拍之前、之后”指向的那一拍不存在、没有先后，或不在所读的线的视图里（[`canon.model`](model.md) 输出 44） | 换位置，或先给那一拍排先后 |
| `world-format-outdated`（planned） | 世界日志是旧格式（1 或 2），不打开（输出 36） | 用转换命令转换以后重开项目；原文件没动 |
| `line-not-found` | 读取位置指向不存在的世界线（[`canon.worldlines`](worldlines.md)） | 换线 |
| `view-denied` | 视图令牌已失效，或带令牌读了上限之后、别的线，或带令牌写入 | 在视图允许的范围里读；需要更多的，由作者或主 Agent 不带视图读 |
| `stopping` | 项目实例正在停止 | 重开项目后重试 |
| `not-found` | 修订或块不存在，或 `referrers`、`usage` 的条目不存在、已删除（读不存在的条目是成功返回，`view` 为 null） | 重读 |
| `invalid-input` | 参数合乎合同的形状，但不合方法自己的规则（`referrers` 的 `via` 不是能有引用的字段、`detail` 不是文字字段） | 改参数 |
| `no-project` | 浏览器窗口没有绑定项目 | 打开作品后再调 |
| 路由层的失败（`unknown-outcome`、`unavailable`、`timeout`、`target-gone` 等，[远程服务与 RPC 协议](../runtime/plugin-channel.md)） | 链路或目标实例的问题，不是世界的 | 写方法得到 `unknown-outcome` 时按请求 id 调 `outcome` 查结局（场景 7）；其余按那份 Spec 处理 |
| 其余 | 校验、冲突、渲染与回写的失败 | 见 [`canon.revisions`](revisions.md)、[`canon.rendering`](rendering.md) |

## 边界与兼容

- 公开接口：世界服务的方法、事件与失败码；世界日志的行格式与分段规则（持久化格式，`format: 2`；planned：`format: 3`，输出 2、36）；归纳缓存的行格式。
- 远程合同 `nbook.canon/world` 加方法时不升版本：只加方法、不改已有方法，老页签只调老方法照常能用（升了版本老页签只显示“世界已断开”，没有刷新的出路）；改已有方法的输入或语义才升版本（planned）。给已有事件加种类（例如 `inputChanged` 的 `marks`、`tags`）、给值表加新的项也不升版本：老页签丢掉不认识的事件种类，认不得的值项（例如登记的标签）在老页签里可能不显示，刷新页面后照常。
- 日志格式只加字段：读到不认识的字段原样保留；`format` 变了的行只读打开，不改写。（planned：格式 2 到 3 是例外，改了剧情变更的形状，旧格式拒开、另用转换命令，输出 36；回滚到旧程序时，旧程序读到格式 3 的行照它自己的规则只读，要切回转换前备份的日志）
- 世界服务只对同一项目实例里的调用方与经远程服务绑定这个项目的客户端开放；日志里的主文字是项目数据，按 [`canon.rendering`](rendering.md) 的白名单解释。

## 验收与 Smoke

1. **星瑕的一周。** 把作者界面原型里的星瑕样本（开局、两章记账、作者改设定、还原、补记）作为写入请求依次发布到一个临时项目：每个读取位置上的条目状态、待处理与回执，与原型算出的相比，只在事先列好的差异清单（原型与本组 Spec 不同的地方，逐条注明依据）里有出入；关掉项目再打开，结果逐字相同。
2. **写一半。** 发布第 20 次时在写入落盘之前杀掉项目子进程，并在最后一段末尾留半行：重开后版本是 19，旁存文件里是那半行，诊断 `torn-tail`，再发布得到版本 20。
3. **坏在中间。** 手改第一段中间一行成非法 JSON：重开后只读，诊断指出段与行，读取到坏行之前的版本，写入得到 `world-read-only`，文件没被改写。最后一行以换行结尾但被改坏，同样只读，不截掉。
4. **两个进程。** 两个 NeuroBook 进程开同一个项目，交替发布，包括其中一个在段边界开新段之后：版本连续、没有重号；一边改了星瑕的存款后，另一边先收到 `changed`，基于旧版本改星瑕得到 `version-conflict`，改星瑾正常发布。
5. **独占写入。** 后台任务“第 5 章记账”申请独占：作者在条目页保存得到 `busy`（说明是“第 5 章记账”），读取照常；任务发布后释放，作者再保存成功。作者强行解除时，任务的下一次发布得到 `exclusive-lost`；任务不续期、过了 60 秒，独占自动结束。
6. **分段与速度。** 按输出 14 的形状生成三百万字的模拟世界：除了独占一段的超长行，段大小都不超过 256 KiB 加一行；输出 14 的各项都达标。
7. **断线重试。** 发布时远程连接断了：调用方按请求 id 调 `outcome`，得到已发布的修订；重发同一个请求得到同一次修订，日志里只有一行。
8. **视图。** 写第 10 章的写手拿到星瑾、主线、上限为第 10 章开头的视图：读第 9 章末尾的星瑕照常；读第 11 章、读 r1 上的第 10 章、发布一次写入，都得到 `view-denied`，`viewAudit` 里有这三条；写手的会话断开后，令牌失效。
9. **正文与格式。** 作者在编辑器里删掉第 5 章的一句：宿主通知以后，`tellings` 里那处讲述标失联，世界版本不变，收到 `textChanged`。拿一份格式 1 的日志打开：只读，诊断指出第一行的格式。（planned：改为“拿一份格式 2 的日志打开：不打开，读写都得到 `world-format-outdated`，`status` 写明格式与第一处的段与行，文件没被改动”）
10. **界面要的几项读取。** 星瑕样本：`chapters` 给出各章的序号与标题；`tree` 在第 1 章开头读“星瑕”下面这一层，马甲“哥哥”的 `sameAs` 是星瑕；读根这一层，之后才出场的条目 `appeared` 为假，一页 2 项时 `remaining` 是其余会列出的条数；删掉一个没有子条目的条目后它不再列出，`remaining` 少一。`entry` 读星瑕、要最近一次改动：第 1 章末尾存款的 `changedAt` 是空的（只在初值设过），第 2 章末尾是“工资到账”那条变更与它的安放；读“哥哥”，`ancestors` 只有星瑕一级，`sameAs` 是星瑕；带视图令牌读，没有 `ancestors`、`sameAs` 与 `changedAt`（planned）。`changes` 筛“涉及星瑕、第 1 章末尾之前、从新到旧”，第一项是第 1 章最后一条、`total` 等于前史加第 1 章涉及她的条数。（planned：改为“第一项是第 1 章末尾换算点那一拍或在它之前先后最晚的一条，`total` 等于先后在这一点之内、涉及她的已记账变更的条数”）`revision` 读第 2 章记账那次修订：新建的对象有改后，改过的对象逐个字段有改前与改后；后面有修订改过它新建的变更，所以能不能还原是“有依赖”。宿主只改第 2 章各段讲的线：版本不变，收到 `inputChanged`，重读 `chapters` 得到新的线（planned）。

11. **楔子与视图**（planned）。星瑕第 1 章楔子讲第 25 章的 `b25c2`：写第 10 章的写手拿到上限为第 10 章开头的视图，`changes`、`entry` 都读不到 `b25c2` 与坠落之后的设定；读“`b25c2` 之后”得到 `view-denied`。远程合同升到 3 以后，仍开着的旧页签调 `entry` 得到 `version-changed`。

Smoke：场景 1 跑 nb-canon 包目录的 `bun test tests/sample.test.ts`；场景 2、3 是同目录的 `tests/node-log.test.ts`（写一半由注入失败的文件操作造出，不杀进程）；场景 4 是应用包的 `src/plugins/canon/two-process.test.ts`；场景 6 在应用包目录跑 `bun scripts/perf/canon-scale.ts`。

## 实现合同

- **公开入口**：`@notnotype/nb-canon/node`：`WorldService`、`LEASE_MS`、`openLog`、`appendRevision`、`readNew`、`SEGMENT_LIMIT`、`LINE_LIMIT`、`nodeFiles`、`loadReductions`、`appendReduction`、`createReadView`；应用侧 `nbook/plugins/canon/shared/contracts`（`canonWorldContract`，服务 id `nbook.canon/world`；`canonClientKey`；`canonProjectKey`）；插件 `nbook.canon` 的项目入口与浏览器入口。
- **owner 与依赖方向**：世界的语义在 `World`；日志、锁、队列、独占租约、归纳补算、事件、视图与审计由 `WorldService` 持有，文件操作经窄接口与注入的锁、时钟、摘要、小模型。canon 插件的项目入口接上真实的跨进程锁、`.nbook` 路径、活页夹、作品设置与日志目录的监视，远程层按调用方管理令牌与视图，浏览器入口只是远程合同的调用方。`nb-canon` 不依赖应用包；世界日志不经 `nbook.files`，也不进 `nb-history`。
- **关键不变量**：
  - 日志每行一次修订，段名是第一行的版本号，写满 256 KiB 开新段，超长行独占一段，超过 4 MiB 拒收（输出 2、3）：[`node-log.test.ts`](../../../packages/nb-canon/tests/node-log.test.ts)“一行一次修订，带 format: 2；段名是第一行的版本号；写满 256 KiB 开新段，打开后重放得到全部修订”。
  - 打开时对坏日志 fail-closed：末尾写了一半的另存并截掉，别的坏行让世界只读、不改写文件（输出 4、20）：[`node-log.test.ts`](../../../packages/nb-canon/tests/node-log.test.ts)“最后一段末尾写了一半：另存、截掉、诊断 torn-tail，照常可写”。
  - 单写者，落盘后才生效：落盘成功后才换上新世界、发 `changed`（输出 5、6、7）：[`service.test.ts`](../../../packages/nb-canon/tests/service.test.ts)“发布落盘前读到的是之前的版本；两次基于同一版本、改不同对象的发布依次成功，版本连续”。
  - 两个进程不重号、不互相覆盖；读进别的进程的行整批换上（输出 8、17、22）：[`two-process.test.ts`](../../../packages/neuro-book/src/plugins/canon/two-process.test.ts)“交替发布、跨过段边界：版本连续、没有重号；一边改了星瑕，另一边先收到 changed，基于旧版本改星瑕得到 version-conflict，改星瑾正常发布”。
  - 独占写入是有期限的租约，持有期间不带令牌的写入得 `busy`，结束后旧令牌得 `exclusive-lost`（输出 10）：[`service.test.ts`](../../../packages/nb-canon/tests/service.test.ts)“强行解除、到期没续、释放都结束独占（持有者断开由插件经释放结束）；之后旧令牌得到 exclusive-lost”。

## 证据

- 批准依据：[ADR 0039](../../adr/0039-world-engine-segmented-revision-log.md)；[作者视角的世界引擎内核（第一版）](../../proposals/world-engine-kernel.md)第四部分第 5 节“并发”；w00039 Work README 决定表 2026-11-02（存储四条、内核 Spec 的能力地图与假设：独占写入、语义档归纳失败不挡发布、性能要求）；规模与速度的测量见 w00039 t09 证据 `log-scale.txt`、`engine-scale.txt`、`disk-growth.txt`；剧情侧：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 3、7、8、14 节与第五部分；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）、ADR 0042（`docs/adr/0042-world-engine-worldlines-as-per-line-views.md`）。开发者 2026-11-06 批准晋升为 `implemented`。planned 条目的依据：[作者视角的世界引擎：剧情侧第二版](../../proposals/world-engine-plot-beats.md)（2026-12-16 接受）第五部分与第七部分第 9 项；[ADR 0073](../../adr/0073-plot-beat-order-is-a-per-line-key.md)；[ADR 0074](../../adr/0074-plot-beat-certainty-replaces-plan-and-written.md)。
- 实现入口：[`service.ts`](../../../packages/nb-canon/src/service/service.ts)、[`log.ts`](../../../packages/nb-canon/src/node/log.ts)、[`world-host.ts`](../../../packages/neuro-book/src/plugins/canon/backend/world-host.ts)、[`remote.ts`](../../../packages/neuro-book/src/plugins/canon/backend/remote.ts)
- 合同测试：[`service.test.ts`](../../../packages/nb-canon/tests/service.test.ts)（真实文件与 `WorldService`）、[`node-log.test.ts`](../../../packages/nb-canon/tests/node-log.test.ts)、[`views.test.ts`](../../../packages/nb-canon/tests/views.test.ts)、[`canon.test.ts`](../../../packages/neuro-book/src/plugins/canon/canon.test.ts)（真实项目子进程与远程合同）、[`two-process.test.ts`](../../../packages/neuro-book/src/plugins/canon/two-process.test.ts)（两个真实子进程与真实跨进程锁）
- Smoke：[`sample.test.ts`](../../../packages/nb-canon/tests/sample.test.ts)、[`two-process.test.ts`](../../../packages/neuro-book/src/plugins/canon/two-process.test.ts)、[`canon-scale.ts`](../../../packages/neuro-book/scripts/perf/canon-scale.ts)
