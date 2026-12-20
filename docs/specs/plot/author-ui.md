---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: plot.author-ui
owners:
  - plot 插件
---

# 剧情：作者界面（剧情侧与故事编排）

## 目标与非目标

作者在统一工作台里一站式完成设定与剧情编排（planned：拍的编排在因果网图与章节编排里，见本段后面的注）：统一“故事”侧栏顶部呈现四个无框总览入口（“故事编排”“伏笔账本”“谁知道什么”“待定与约束”），下方接设定条目树；“故事编排”是承载树（活页夹卷→章、前史、未排章）与因果树（缩进大纲 + SVG 节点画布）的双树工作台；“伏笔账本”“谁知道什么”“待定与约束”与保留的“目标表”均为可写全局页；人物条目页按固定五核心分页（人物 / 关系 / 目标 / 知道什么 / 经历）展示并支持前史、目标与初始知情的就地编排。每一屏按窗口在看的那条线读（[`canon.author-ui`](../canon/author-ui.md) 输出 34），可以换位置、按计划读。（planned：“故事编排”双树工作台整块由因果网图 [`plot.causal-net`](causal-net.md) 与章节编排 [`plot.chapter-arrange`](chapter-arrange.md) 取代，拍、一场戏、视角与标签见 [`plot.beats`](beats.md)；本 Spec 余下总览页、目标表与人物、秘密条目页的分页。统一“故事”侧栏的四个入口、人物页“经历”分页的分段与“添加前史”与新模型冲突（没有前史与安放，见 [`plot.beats`](beats.md)），本版先标出，随总览页与人物分页的 Task 改写）数据的口径见 [`canon.model`](../canon/model.md) 输出 39（因果边；planned：读作拍的前因，检查见 [`plot.beats`](beats.md) 输出 19）、[`plot.knowledge`](knowledge.md) 输出 11 到 17、[`plot.goals`](goals.md) 输出 6、[`plot.foreshadowing`](foreshadowing.md) 输出 9。

不承诺：

- 写手上下文与简报界面（[`plot.brief`](brief.md)）、写完后的自动检查与记账流程（[`plot.checks`](checks.md)）：后续各期再加。
- 故事时间轴与世界线分叉编辑界面（底层内核字段原样保留）。
- 在故事编排页里增删改活页夹的卷或章结构：卷与章的结构管理仍归活页夹域，故事编排只复用卷章承载树并提供跳往正文编辑器的入口。（planned：删除；章与卷在章节编排里增删改，[`plot.beats`](beats.md) 输出 17）
- 自动推断因果关系或拦截时间倒置写入：因果连线由作者或 Agent 维护，早于前因只给非阻断提示与行内修正浮层。（planned：删除；因只能早于果是内核的写入规则，[`canon.model`](../canon/model.md) 输出 39）
- 区分同名的人：两个同名的人在表头写同一个名字。

## 术语与参与者

- **秘密**：保密档为 `secret` 或 `topSecret` 的知识点（[`plot.knowledge`](knowledge.md)）。界面上“秘密”“保密”“绝密”是作者的说法。
- **主要角色**：[`plot.goals`](goals.md) 输出 6。
- **人群**：[`plot.knowledge`](knowledge.md) 输出 13。
- **程度的写法**：`knows` 写“知道”、`misbelieves`“信错了”、`suspects`“怀疑”、`forgot`“忘了”、显式的 `unaware`“不知道”；没有行时按人群的规则写“不知道”或“没有记录”。
- **承载树与因果树**（planned：删除，拍、先后与前因见 [`plot.beats`](beats.md)）：每条剧情变更（拍）有一个承载坐标（前史 / 卷→章→拍 / 未排章灵感池）与 0 到 N 条前因边（`causedBy`）；日常/气氛拍可标 `standalone` 显式退出因果梳理。
- **待收编状态**（planned：删除，由 [`plot.beats`](beats.md) 输出 19 的检查取代：孤立的拍、写了没下文、没有起因、时间打架、没排先后，判据里没有“非前史”）：读取时按安放全序与因果边算出的三类梳理提示：
  - **未接因**：非 `standalone`、非前史且 `causedBy` 为空（写章时自然新写出的拍默认处于此中性状态，不阻断写作）；
  - **无根拍**：没有指向前史、但从自身沿前因回溯到的起点并非已定前因的待整理拍；
  - **悬尾未接**：已写章节中非 `standalone`、尚未被任何后续变更作为 `causedBy` 承接的拍。
- **早于前因**（planned：删除；倒置写不进来，[`canon.model`](../canon/model.md) 输出 39）：某条变更的安放早于其任一条有效前因的安放（按 [`canon.model`](../canon/model.md) 输出 2 的全序比较；未排章不判倒置）。
- **页头**：canon 交的页头（[`canon.author-ui`](../canon/author-ui.md) 输出 35）：标题、位置选择、“按计划”（planned：按计划模式是定了、生效的拍，[`canon.model`](../canon/model.md) 输出 40）、两条以上线时的线选择。

别的词按 [`canon.author-ui`](../canon/author-ui.md) 的术语。界面文字里不出现记录 id、Component、命名空间、知识点、`程度`、字段路径、补丁这些内部术语，不写解释用途的废话副标题。

## 输入与前置条件

本能力由剧情插件的浏览器入口提供（随窗口启动激活），窗口绑定了项目才有内容；读取经 canon 浏览器入口交的读取服务（[`canon.author-ui`](../canon/author-ui.md) 输出 35），剧情派生视图经 `nbook.plot/author` 远程合同读，写入统一经世界服务 `nbook.canon/world` 发布成原子修订（需要作者来源的决策操作由浏览器确认经宿主签发，[`canon.revisions`](../canon/revisions.md) 输出 21）。

顶层贡献（插件清单）：

| 种类 | id | 说明 |
|---|---|---|
| 条目种类（`canon.entry-kinds`） | `nbook.plot.kind.foreshadow` | 种类“伏笔”，默认模块 `nbook.plot.foreshadow`，图标 `i-lucide-bookmark` |
| 条目种类（`canon.entry-kinds`） | `nbook.plot.kind.point` | 种类“知识点”，默认模块 `nbook.plot.point`，图标 `i-lucide-key-round` |
| 条目种类（`canon.entry-kinds`） | `nbook.plot.kind.goal` | 种类“目标”，默认模块 `nbook.plot.goal`，图标 `i-lucide-target`，`hiddenInTree: true`（默认条目树隐藏） |
| 人物模板追加 | `nbook.plot.person` | 人物“主要角色”追加 `nbook.plot.knowing`（移除原 `nbook.plot.attitude`，态度已合入 `nbook.canon.rel`） |
| 组织模板追加 | `nbook.plot.organization` | 组织“主要势力”追加 `nbook.plot.knowing` |
| 视图标签 | `nbook.plot.KnowingBoard` | “知道什么”，画 `nbook.plot.knowing`（默认版式去掉末尾重复的 `<Fields>` 原始字段表） |
| 视图标签 | `nbook.plot.PointBoard` | “谁知道”，画 `nbook.plot.point`（默认版式去掉末尾重复的 `<Fields>` 原始字段表） |

浏览器入口贡献（移除原独立侧栏视图 `nbook.plot.sidebar` 与命令 `nbook.plot.show-sidebar`，移除原 `nbook.plot.AttitudeBoard`）：

| 种类 | id | 说明 |
|---|---|---|
| 侧栏入口（`canon.sidebar-items`） | `nbook.plot.nav.workshop` | “故事编排”，`order: 10`，图标 `i-lucide-network`，触发 `nbook.plot.open-workshop`，对应 `nbook.plot.workshop`（planned：改为触发 `nbook.plot.open-arrange`、对应章节编排 `nbook.plot.arrange`，[`plot.chapter-arrange`](chapter-arrange.md)；名字随统一侧栏的 Task 定） |
| 侧栏入口（`canon.sidebar-items`） | `nbook.plot.nav.ledger` | “伏笔账本”，`order: 20`，图标 `i-lucide-bookmark`，触发 `nbook.plot.open-ledger`，对应 `nbook.plot.ledger` |
| 侧栏入口（`canon.sidebar-items`） | `nbook.plot.nav.secrets` | “谁知道什么”，`order: 30`，图标 `i-lucide-eye-off`，触发 `nbook.plot.open-secrets`，对应 `nbook.plot.secrets` |
| 侧栏入口（`canon.sidebar-items`） | `nbook.plot.nav.decisions` | “待定与约束”，`order: 40`，图标 `i-lucide-scale`，触发 `nbook.plot.open-decisions`，对应 `nbook.plot.decisions` |
| 页面（[`workbench.editor`](../workbench/editor.md) 输出 33，无参数） | `nbook.plot.workshop` | 故事编排，刷新后恢复（planned：删除，由 `nbook.plot.causalNet` 与 `nbook.plot.arrange` 取代，[`plot.causal-net`](causal-net.md)、[`plot.chapter-arrange`](chapter-arrange.md)） |
| 页面 | `nbook.plot.ledger` | 伏笔账本，刷新后恢复 |
| 页面 | `nbook.plot.secrets` | 谁知道什么，刷新后恢复 |
| 页面 | `nbook.plot.decisions` | 待定与约束，刷新后恢复 |
| 页面 | `nbook.plot.goals` | 目标表（经命令与人物页“目标”分页入口打开，不占侧栏常驻第 5 行），刷新后恢复 |
| 附加分页（`canon.entry-tabs`） | `nbook.plot.goals` | “目标”，`requires: nbook.canon.person`，`afterComponent: nbook.canon.rel`，`order: 10`，图标 `i-lucide-target` |
| 附加分页（`canon.entry-tabs`） | `nbook.plot.experience` | “经历”，`requires: nbook.canon.person`，`order: 20`（允许在无变更时展示以添加人物前史，不设 `needsChanges`） |

命令（域 `plot`，只改窗口布局、不改作品，不暴露给模型单步工具；Agent 读写剧情经 `eval` 里的 `canon` 对象）：

| 命令 | 参数 | 做什么 |
|---|---|---|
| `nbook.plot.open-workshop` | 无 | 打开或切到“故事编排”（planned：删除，由 `nbook.plot.open-causal-net`、`nbook.plot.open-arrange` 取代） |
| `nbook.plot.open-ledger` | 无 | 打开或切到“伏笔账本” |
| `nbook.plot.open-secrets` | 无 | 打开或切到“谁知道什么” |
| `nbook.plot.open-decisions` | 无 | 打开或切到“待定与约束” |
| `nbook.plot.open-goals` | 无 | 打开或切到“目标表” |

远程合同 `nbook.plot/author`（项目实例提供，`callers: ["browser", "server"]`，同时服务作者界面与剧情插件向 `eval` `canon` 对象贡献的只读方法）：每个方法用同一份读取输入算出一个页面块要的全部东西；结果都带 `version`、`inputDigest`、实际读的线 `line` 与名字表 `names`。读取位置与模式缺省同 `nbook.plot/world`（最新一章末尾、实际模式）。

| 方法 | 输入 | 给出 |
|---|---|---|
| `workshop`（planned：删除，两个新标签按 [`plot.beats`](beats.md) 的输入读世界） | 读取位置、模式、剧情线筛选、可选分页游标与条数 | 故事编排工作台有界视图（受 [`canon.project`](../canon/project.md) 输出 18 字节预算约束）：同一读取快照下的活页夹卷章承载树（含各章拍数）、前史与未排章及“原章已移出”计数、按游标分页的轻量摘要拍（id、kind、status、at、截断短文本、lines、causedBy、standalone、cast/patches/marks/links 摘要，单拍完整正文/补丁按 id 另读）及在完整有效图上算出的因果提示（互斥未接因/无根/悬尾，及倒置前因）与剧情线清单 |
| `secrets` | 读取位置、模式、分段、点名的人（至多 12 个）、游标、条数（至多 200） | 保密表的一页、分段条数、候选的人与主要角色（[`plot.knowledge`](knowledge.md) 输出 14） |
| `point` | 知识点、读取位置、模式 | 一个知识点谁知道（同上 输出 15） |
| `person` | 人、读取位置、模式 | 他的知情（同上 输出 16）、目标（含冲突、前提与 `premiseChanged` 诊断）与关系里的态度摘要（[`plot.goals`](goals.md) 输出 6） |
| `goals` | 读取位置、模式、持有者、是否列达成与放弃的、游标、条数 | 作者用的目标表（[`plot.goals`](goals.md) 输出 6） |
| `ledger` | 读取位置、模式、分段、游标、条数 | 作者用的账本（[`plot.foreshadowing`](foreshadowing.md) 输出 9） |
| `decisions` | 状态筛选、游标、条数 | 待定与已定/已放弃/被取代决策列表，带挂点条目/章名、到期预警与守卫标注摘要 |
| `experience` | 人、读取位置、模式、游标、条数 | 经历，从新到旧（[`plot.knowledge`](knowledge.md) 输出 17） |
| `plotLines`（planned：删除，剧情线降为标签，[`plot.beats`](beats.md) 输出 21） | 读取位置、模式 | 剧情线列表：已出场、未删除、种类为“剧情线”的条目，含 `plotline` 字段（层级、状态、主题、核心人物）与节拍计数 |

游标、读取输入、子列表上限与预算裁切规则同 [`canon.project`](../canon/project.md) 输出 18、19。

## 输出与可观察行为

### 统一“故事”侧栏

1. **四项无框总览入口。** 活动栏不再单独出现“剧情”图标；在统一“故事”侧栏（`nbook.canon.entries`）顶部依次列出“故事编排”“伏笔账本”“谁知道什么”“待定与约束”四个无框平铺入口行，点击打开对应页面，当前编辑区活动标签对应某页时该行高亮；下方接设定条目树（剧情线、伏笔、秘密等条目正常位于条目树中，“目标”条目隐藏不显）。

### 全局页面的共同行为

2. **页头、面包屑与视觉纪律。** 页头见术语；面包屑为“故事 › 页面名”，点“故事”显示故事视图（`nbook.view.open`）。全部使用设计 Token，禁止写死字面色值；剧情线归属用小圆点加线名（主线 `--accent-main`，支线 `--text-muted`），不用色条或整卡着色，不借状态色当分类色（planned：剧情线归属改为标签，画成第一个没隐藏的标签颜色的圆点，[`plot.beats`](beats.md) 输出 21）；所有表格固定等高行与对齐列，数字用 `tabular-nums`，交互浮层与控件显现不引起布局抖动。
3. **标签自己的状态。** 位置、“按计划”、分段筛选、模式切换、选中节点、选的人、右栏展开与收起，是这个标签自己的状态：切走再回来不变；关掉或刷新以后回到缺省。窗口在看的线不是标签的状态，换线以后按新线重读（planned：因果网与章节编排除外：因果网看的线是它自己的状态，章节编排按各章讲的线读，见 [`plot.causal-net`](causal-net.md) 与 [`plot.chapter-arrange`](chapter-arrange.md) 的输入）。
4. **读取、写入与失败。** 新鲜度、断开与重连同 [`canon.author-ui`](../canon/author-ui.md) 输出 26、27；本窗口所有剧情写入均经窗口读取协调层（`world.write`）发布，确保成功返回前已完成本窗口重读并统一处理 `unknown-outcome` 查结局。锚定浮层绑定打开时的读取戳、线、位置与对象基线；换线、筛选切换或锚点移除时关闭或提示重新核对后才允许提交，避免旧行误写到新线或新位置。读取失败保留旧内容，原因与“重试”跟在内容后面、超出视口时吸在底部（出现时已经画出的内容不移动）；写入失败把错误原因写在对应锚定浮层或表单内，不丢失作者输入。
5. **名字与链接。** 每行的主名字（秘密、伏笔、目标、人、剧情线）、宽表表头的人名、“和它有关的”里的条目是链接，点了打开对应条目页；删了的条目写“已删除的条目”。
6. **宽度。** 常规表页内容列封顶 1100 像素，窄于 640 像素时切换为竖排列表无横向滚动；故事编排工作台占满编辑区宽，窄至 390 像素编辑区时退化为单栏（左栏承载树/待收编与右栏局部因果收为可切换抽屉），无横向滚动且控件全部键盘可达。（planned：故事编排的这一句删除，两个新标签的窄版见 [`plot.causal-net`](causal-net.md) 输出 27 与 [`plot.chapter-arrange`](chapter-arrange.md) 输出 25）

### 故事编排（双树工作台）

（planned：本节输出 7 到 9 删除，由 [`plot.causal-net`](causal-net.md)、[`plot.chapter-arrange`](chapter-arrange.md) 与 [`plot.beats`](beats.md) 取代：没有承载树、前史与未排章；检查改为 `plot.beats` 输出 19 的五种叫法与判据；倒置写不进来，没有三个修正按钮；剧情线降为标签。）

7. **两模式切换与共用工具栏。** 故事编排页顶部提供“写章编排”与“因果梳理”模式切换、剧情线筛选（全部或单条主/支线）、新建拍（前史/本章/未排章）与新建剧情线入口（新建剧情线在不挡页面的浮动窗口里填）。
8. **模式 1：写章编排。**
   - **左栏（承载树）**：依次列“前史”、按 `.binder` `groups` 呈现的卷→章树（含章号、章标题、拍数，每章行尾带经公开打开章节命令直达正文编辑器的跳转图标按钮，尚无正文文件时给轻提示；不做卷/章结构增删改）、“未排章灵感池”，以及存在时列出的“原章已移出”分组（保留原 `at` 供重新安放，不篡改存储）。点击任一承载节点，中栏聚焦该节点的拍列表。
   - **中栏（拍流与内联编辑）**：按章内排序键列出该承载节点下的全部事件与计划（含主/支剧情线小圆点标签、参与者、设定补丁摘要、伏笔/揭示标记、前因/后果摘要）；可新建拍、编辑文字与安放（移拍时若已写拍带正文讲述或子线范围受限，提示并按合法原子操作处理）、增改设定补丁/参与者/剧情线/伏笔节点/揭示标注、拆分计划（未写计划拆分在同一次原子修订中撤销旧计划或保留首条并新建拆出条，明确交接因果边与标注；仅部分兑现场景使用 `splitFrom`）或合并计划（同一次原子修订中经 `replaces` 合并并交接因果边，内核遍历全部 `replaces` 边判环）、切换 `standalone`（仅无前因拍可设为日常拍）；新建章内拍默认不强制填前因，自然处于中性“未接因”状态，不打断写作流。连续按键写入按编辑意图排队，出队时基于最新已读对象重建提交，避免覆盖并行修改。
   - **右栏（局部因果）**：展示当前所选章或拍的跨章前因、后果与本章未接因拍，支持快速连线或标为日常拍。默认展开策略为自动：当前章存在跨章因果边或未接因拍时默认展开，否则默认收起，并记住作者本标签的手动展开/收起状态。
9. **模式 2：因果梳理。**
   - **左抽屉（待收编）**：按三类互斥判据（在完整有效图上计算，不随筛选跳变）列出待梳理拍：**未接因**（非前史、非日常、既无前因也无后果；中性弱化：虚线空心圈 + 次级色文字；可一键接因或标为 `standalone` 日常拍移出）、**无根拍**（非前史、无前因但已有后果的链头；可为其补前因）、**悬尾未接**（已有前因、落在已写拍但尚无后果；提供“接后果”与“标完结”动作，不直接提供标日常以避免与非空 `causedBy` 冲突）。
   - **主区（缩进大纲 ↔ SVG 节点连线画布）**：默认提供缩进因果大纲，支持键盘编排：`Enter` 同级新建拍、`Tab` 在当前拍下生后果（自动挂 `causedBy`）、`Shift+Tab` 为当前拍补前因、`Esc` 退出行内编辑交还键盘焦点（不构成焦点陷阱）；多前因拍除挂在主前因下外，以副行 `↳ 另源于 <前因名>` 标注其余前因。顶部一键切换为 SVG 节点连线画布，展示主因果树与虚线多因连线，支持节点选中与因果编辑。
   - **时间倒置提示与非阻断修正**：若某条拍的安放早于其任一前因（“早于前因”），在大纲中以 `--status-danger` 图标与文字标出，在画布中以 `--status-danger` 连线与菱形 `!` 标记标出；点击打开锚定修正浮层，提供“挪到前因之后”“调整前因位置”或“解除该因果边”三项非阻断操作。

### 伏笔账本（可写）

10. **行、列与状态一致。** 一行一个伏笔（[`plot.foreshadowing`](foreshadowing.md) 输出 9）：固定等高行，列依次为名字与重要程度（主线/支线/次要）、阶段（还没埋/埋了/呼应中/收了一部分/收了/已放弃）、上次提到（`tabular-nums`，久没提以警告色标“N 章没提”）、接下来（有未兑现后续计划时写该计划，否则未收完写“待排回收”；若虽有非回收计划但无回收计划，独立标“待排回收”，不出现矛盾的“没有打算”）、节点带（实心为已写、虚线为计划，所选位置标记，带图例）（planned：“计划”读作没写的讲述上的节点，“未兑现后续计划”读作所选位置之后、还没落到正文的讲述上的节点，[`plot.foreshadowing`](foreshadowing.md) 输出 4、9）与关联芯片（区分一般关联设定 `相关` 与敏感依赖 `物件`）。
11. **分段筛选与就地写入。** 分段筛选清晰标明“还没收（缺省）”“很久没提”“待排回收”“已放弃”“全部”及各自条数。页头提供“+ 新建伏笔”（在不挡页面的浮动窗口里填，关窗时有没保存的改动先问是否放弃）；行内与节点带支持通过锚定浮层直接新增/编辑/删除伏笔节点（选章或未排章、角色 `plant`/`echo`/`mislead`/`partial`/`payoff` 与写手提示；planned：节点挂在一拍的一条讲述上，选拍与讲述，没有未排章）、编辑伏笔属性（重要程度、意图、答案、关联设定与敏感物件）。

### 谁知道什么（可写）

12. **矩阵与分段筛选。** 按主体分组列出保密以上知识点（行头与表头吸顶固定），列为选中的人物（至多 12 列，缺省取前 3 位主要角色）、“别的人”、读者进度与“打算怎么揭”（揭示计划与关联决策）。分段筛选为“全部”“只有读者知道”“读者还不知道”“没打算怎么揭”及条数。
13. **就地写入。** 页头提供“+ 新建秘密”（浮动窗口，同新建伏笔）；点任一角色格子打开锚定浮层，可就地设置该角色的初始知情或按所选章新增知情变更（planned：新增的知情变更在所选读取位置上写，同 [`canon.revisions`](../canon/revisions.md) 输出 8 的读取位置的讲述）（选程度、误信内容、知情方式、传话人；若角色尚未启用 `nbook.plot.knowing` 模块或缺少显式行，保存时原子补建模块/行；若处于不可写状态则明示原因）；点“打算怎么揭”格可新建揭示计划（章 + 暗示/明说）或挂接待定决策。（planned：“揭示计划”改为带揭示标注、还没落到正文的讲述，[`plot.knowledge`](knowledge.md) 输出 14）

### 待定与约束（可写）

14. **两段清单。** 分“待定问题”（按到期章紧急度排序，到期章不晚于最新章的以警告色标“第 N 章到期”）与“已定约束”（展示结论、理由、约束清单与挂点条目/章），另可切看“已放弃 / 被取代”。
15. **新建、拍板与作者确认授权。** 页头提供“+ 新建待定”（浮动窗口，同新建伏笔）；行内点击或通过锚定浮层可编辑待定问题的候选、到期章、挂点，并支持“拍板定稿”（填结论、理由、约束）、“放弃”、“重开为待定”与“新决策取代旧决策”。（planned：候选是几组设想拍的决策只在因果网里管，见 [`plot.beats`](beats.md) 输出 24；本页列出它们、不能就地改候选）受保护决策转换点击确认后携带 `authorConfirm` 与预览版本经宿主轻量浏览器确认通道签发并原子发布（[`canon.revisions`](../canon/revisions.md) 输出 21），服务端普通 Agent 工具不可绕过此通道直接定稿。

### 目标表（保留全局页）

16. **按人分组与筛选。** 经命令 `nbook.plot.open-goals` 或人物页“目标”分页入口打开。按主要角色分组列出进行/受挫目标（含隐秘标记、对称冲突、前提知识点、`premiseChanged` 提示与动过章数），支持“也列达成与放弃的”开关与按持有者筛选，以及在浮动窗口里新建目标（同新建伏笔）、锚定浮层就地编辑目标。

### 人物与秘密条目页的分页

17. **固定五核心分页（人物）。** 人物条目页始终按固定顺序展示五个核心分页：**人物** / **关系**（合入态度、起因、称呼的四列对齐表，见 [`canon.author-ui`](../canon/author-ui.md) 输出 58）/ **目标**（经 `canon.entry-tabs` 且 `afterComponent: nbook.canon.rel` 紧跟关系之后）/ **知道什么** / **经历**（外加文字、数值、技能、物品栏等其余已启用分页与“情节”；文字分页在无主文字时不插在五个核心分页之间）。若某普通/龙套人物尚未启用 `nbook.canon.rel` 或 `nbook.plot.knowing` 模块，“关系”与“知道什么”仍作为空态核心分页按固定位置露出，作者首次在分页内添加关系或知情时原子自动启用对应模块并写入数据。
18. **目标分页（人物）。** 列出该人物全部状态的目标（进行、受挫在前，达成、放弃可展开），展示层次（想要/需要）、轻重、为什么、前提知识点（及 `premiseChanged` 警告）、对称冲突目标与隐秘绑定；页内支持“+ 新建目标”与行内编辑（同一个浮动窗口；窗口开着时换成别的目标，有没保存的改动先问是否放弃）、状态推进（记入剧情变更）、**删除目标**（带对称冲突影响确认，确认后在确认框里等结果、失败原因写在框里，调用条目删除墓碑并可还原）及右上“查看全部目标”入口（打开 `nbook.plot.goals`）。新建的目标自动作为种类“目标”、`parent` 指向该人物的条目存入世界且不在默认条目树中产生冗余子节点。
19. **知道什么分页（人物与组织）。** 去掉默认版式末尾重复的 `<Fields module="know" />` 原始字段块（开发期破坏性切换，清理样本，不迁移旧默认版式副本），保留结构化的“保密的事”与“别的事”两组及独立语义字段“听过的说法”可写区：每行展示程度、秘密链接、误信内容/知情方式与来处，支持点击行打开锚定浮层设置初始知情或按当前所选章记入知情变化（未启用 `know` 模块时首次保存自动启用）。
20. **经历分页（人物）。**（与新模型冲突：没有前史与安放，“按前史与章分段”“添加前史”“包含前史的读取位置”要改成按先后与讲述，随人物分页的 Task 改写；在那之前，“添加前史”写一拍没讲的、定了、已记账的暗线拍，先后排在所看的线最前，[`plot.beats`](beats.md) 输出 2）列出在场剧情变更（按前史与章分段、从新到旧，标出同时在场的人与“记得原线上的”），顶部提供“+ 添加前史”（贴在按钮上的小浮层：一行输入、取消与添加）与“在故事编排中打开”入口：作者创建人物时或事后回补前史，均可在此直接添加前史事件（自动把该人物作为 `role: "present"` 写入 `cast`）并按需挂接设定补丁、知情变化或因果边，不再要求先有剧情变更才显示该分页；无章作品读取经历时使用包含前史的读取位置（而非排在前史之前的 `initial`），确保刚保存的前史立即可见。
21. **谁知道分页（知识点）。** 去掉默认版式末尾重复的 `<Fields module="point" />` 原始字段块；顶上展示并可就地编辑保密档、行内规则、人前表现、揭穿马甲与读者问题；下接“角色知情”（可就地增改角色知情行）、“读者进度”与“和它有关的”（关联决策可点击跳转“待定与约束”、关联伏笔、关系起因与隐秘目标）。

### 规模、键盘与文字

22. **速度**（1000 章、500 个秘密、200 个人、60 个目标、30 个伏笔的模拟作品）：`nbook.plot/author` 各方法在读取输入变化后的首次计算在 1 秒以内，同输入缓存复用与翻页在 100 毫秒以内（项目进程内调用，不含远程）。
23. **键盘与读屏。** 故事编排大纲支持 `Enter` / `Tab` / `Shift+Tab` / 方向键导航（planned：这一句删除，键盘见 [`plot.causal-net`](causal-net.md) 输出 26、[`plot.chapter-arrange`](chapter-arrange.md) 输出 22）；分段筛选用左右方向键切换；表格主按钮与操作键均 Tab 可达；程度、阶段、到期、未接因与倒置均有明确文字说明，不单靠颜色或图标（planned：“未接因与倒置”删除）。
24. **界面文字。** 界面文字均经 [`ui.i18n`](../ui/i18n.md) 输出；作品内容原样显示。

## 状态与转换

全局页状态同 [`canon.author-ui`](../canon/author-ui.md)（加载中、正常、断开、读不出来）。

时序与寿命：

- 每个页面块的数据来自单次同一读取输入快照（`nbook.plot/author` 内部复用同一份 `CanonSnapshot` 含卷章树，不拼接两次可能不同代的 RPC）；窗口换线后前台可见页按新线重读，期间保留旧内容。
- 任一浮层经窗口 `world.write` 提交写入成功发布修订后，成功返回前已完成本窗口重读，所有打开页（故事编排、伏笔账本、谁知道什么、待定与约束、人物页；planned：故事编排换成因果网与章节编排）自动对齐最新世界状态。
- 剧情插件浏览器入口停止后，五个剧情页显示编辑器“这个页面已经不在了”，侧栏四个总览入口、附加分页（目标、经历）与剧情视图标签按声明消失处理，设定条目树与设定编辑照常可用。

## 副作用与数据

界面不存自有真相源；所有剧情编排写入均经 `nbook.canon/world` 以原子修订落进世界日志。页面开启与活动标签由编辑器记，模式与右栏展开状态随标签 `state` 存。`nbook.plot/author` 只读。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `line-not-found`、`chapter-not-found`、`cursor-stale`、`too-large`、`stopping` | 同 [`canon.project`](../canon/project.md) | 同左；界面按输出 4 |
| `invalid-causal` | 因果连线成环、自环、重复、目标撤销或与 `standalone` 互斥（planned：去掉“与 `standalone` 互斥”，另有指向够不着的线，[`canon.model`](../canon/model.md) 输出 39） | 浮层内标明原因，不关闭输入 |
| `author-source-required`、`author-source-invalid` | 决策受保护转换缺少或未通过作者来源校验 | 浏览器确认操作重试签发；非浏览器入口提示需作者拍板 |
| `not-found` | `point`、`person` 指向的条目不存在或种类不对 | 界面写“找不到” |
| `external-failed` | 窗口读取层取数抛错 | 界面按输出 4，“重试”再取 |

## 边界与兼容

- 公开接口：上表的侧栏贡献项、页面、附加分页、命令与条目种类 id；远程合同 `nbook.plot/author` 的方法与结果形状；以及剧情插件向可扩展 `eval` 全局对象 `canon` 贡献的高阶方法（[`canon.agent-tools`](../canon/agent-tools.md) 输出 23f；planned：参数与说明里不出现安放、前史、未排章、计划与兑现，指定一拍写拍的 id，位置写读取位置）。
- 依赖方向严格保持 `nbook.plot` → `nbook.canon`（含侧栏入口 `canon.sidebar-items`、附加分页 `canon.entry-tabs`、条目种类 `canon.entry-kinds` 与 `eval` `canon` 对象扩展方法），`nbook.canon` 不反向依赖 `nbook.plot`。

## 验收与 Smoke

1. **统一“故事”侧栏与默认隐藏目标。**（与新模型冲突：“故事编排”一行改指章节编排，侧栏四个入口随统一侧栏的 Task 改写）Given 带剧情数据的星瑕样本，When 打开作品，Then 活动栏仅有一个“故事”视图（无独立“剧情”图标），顶部依次为“故事编排”“伏笔账本”“谁知道什么”“待定与约束”四行，下方条目树不含种类为“目标”的子条目，人物节点不因只挂着目标而出现空展开箭头。
2. **人物页五核心分页与合并关系。** When 打开星瑾条目页，Then 分页顺序为“人物”“关系”“目标”“知道什么”“经历”；“关系”呈四列对齐表含关系/备注/态度/起因/称呼并可就地编辑；“目标”可新建、编辑目标且新建后不在左侧条目树显现；“知道什么”无底部重复原始“字段”块并可就地设置知情；“经历”可添加一条前史事件（planned：改为添加一拍暗线拍，见输出 20）。
3. **双树故事编排。**（planned：删除，由 [`plot.causal-net`](causal-net.md) 与 [`plot.chapter-arrange`](chapter-arrange.md) 的验收取代）When 打开“故事编排”，Then 左栏展示前史、卷→章承载树（可点图标直达章节正文）与未排章池；写章编排新建章内拍默认中性未接因，右栏“局部因果”按本章是否存在跨章因果/未接因自动展开或收起；切到“因果梳理”，左抽屉含未接因与已写章节“悬尾未接”拍，大纲支持 `Tab`/`Shift+Tab`/`Enter` 建因生果并可切到 SVG 画布；制造早于前因倒置后呈现危险色提示，点击行内浮层修正后倒置消失。
4. **三张可写总览页与决策授权。** When 在“伏笔账本”新建伏笔（区分一般关联设定与敏感物件）并补一个呼应计划而不排回收，Then “接下来”显示该呼应计划且独立标“待排回收”，无“没有打算”矛盾；在“谁知道什么”点击格子修改角色知情并刷新保持一致；在“待定与约束”新建待定后由作者拍板定稿，宿主签发浏览器来源并成功转为已定约束，改动记录可追溯授权。
5. **换线与响应式。** Given 样本含回溯分叉，When 切换故事线，Then 故事编排（planned：去掉“故事编排”）、总览表与人物页按新线无缝刷新；在窄宽度下常规表页无横向滚动。

Smoke：`bun run --cwd packages/neuro-book test:e2e -- e2e/plot-author.e2e.ts`（涵盖验收 1 到 5）与 `e2e/canon-write.e2e.ts`（涵盖 Agent `eval` `canon` 扩展编排）。

## 实现合同

- **公开入口**：`nbook.plot` 浏览器入口（侧栏项、五个页面、两个附加分页、两个视图标签、五个命令）、项目入口（`nbook.plot/author` 远程服务）与服务端入口（向 `eval` `canon` 贡献 `foreshadowing`、`secrets`、`goals`、`writeGoal`、`writeForeshadow`、`writeSecret`）。
- **owner 与依赖方向**：`plot` 的核心计算（`core/author/`）只依赖 `CanonReadView` 与 `@notnotype/nb-canon/schema`；浏览器入口依赖 `canonReadsKey` 与 `canonWorldContract`；服务端入口依赖 `projectsKey`、`canonWorldContract` 与 `plotAuthorContract`。`nbook.canon` 绝不依赖 `nbook.plot`。

## 证据

- 批准依据：w00039/t48 三轮设计评审最终批准记录（`.agents/works/w00039-novel-writing-plugins/tasks/t48-plot-unify/artifacts/review/index.html` v1–v7，开发者 2026-12-03/12-04 确认范围、目标方案 B、统一侧栏、五核心分页、可写总览表与双树故事编排工作台）；原有 t16/t31 记录。
- 实现入口：[`plot/web/plugin.ts`](../../../packages/neuro-book/src/plugins/plot/web/plugin.ts)、[`plot/backend/author.ts`](../../../packages/neuro-book/src/plugins/plot/backend/author.ts)、[`plot/backend/server.ts`](../../../packages/neuro-book/src/plugins/plot/backend/server.ts)、[`plot/shared/author.ts`](../../../packages/neuro-book/src/plugins/plot/shared/author.ts)、[`plot/core/author/`](../../../packages/neuro-book/src/plugins/plot/core/author/)
- 合同测试：[`secrets-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/plot/web/secrets-page.dom.test.ts)、[`tables-pages.dom.test.ts`](../../../packages/neuro-book/src/plugins/plot/web/tables-pages.dom.test.ts)、[`entry-views.dom.test.ts`](../../../packages/neuro-book/src/plugins/plot/web/entry-views.dom.test.ts)、[`node-world.dom.test.ts`](../../../packages/neuro-book/src/plugins/plot/node-world.dom.test.ts)、[`knowing.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/author/knowing.test.ts)、[`secrets.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/author/secrets.test.ts)、[`tables.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/author/tables.test.ts)、[`xingxia.test.ts`](../../../packages/neuro-book/src/server/dev/xingxia.test.ts)
- Smoke：[`plot-author.e2e.ts`](../../../packages/neuro-book/e2e/plot-author.e2e.ts)
