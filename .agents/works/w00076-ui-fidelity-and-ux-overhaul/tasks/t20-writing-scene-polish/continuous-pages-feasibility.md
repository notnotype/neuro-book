# 写作景连续稿面可行性与代价

**能做。推荐每个分屏放一条连续稿面，按章挂载同一种 Markdown 编辑器，先让每屏一章接收输入。** 作者在第十二章末尾能直接看到第十三章，点第十三章第三行就在那里写。点章尾“新建下一章”会在两章之间插入空章，光标落在空章首行。滚轮只翻稿，保存、撤销、剧情和插件跟着最后一次明确落笔或跳转的章走。第一期的选区、替换和撤销止于章界。

**最大风险是换章与回收抢在输入结算之前。** 例如作者在左屏第十二章用中文输入法选字，同时右屏改了同一段。若左屏一滚就把实例交给第十三章，候选字可能丢失，旧回调还可能写进新章。当前的自动保存、关签询问和离开确认各自从标签或标签引用找文档。把相邻编辑器画出来容易，把离屏的未存稿可靠地交还作者才是大头。见 `editor/web/area.ts:668`、`editor/web/area.ts:955`、`editor/web/area.ts:1512`、`editor/web/documents/store.ts:818`。

以下按 master `38bfca7da6` 静态核对。性能、工期和交互效果均为工程估计，待原型实测。插件路径从 `packages/neuro-book/src/plugins/` 起算，`nb-markdown/` 从 `packages/` 起算，三份 Spec 的文件名分别指 `docs/specs/workbench/editor.md`、`docs/specs/workbench/markdown-editing.md`、`docs/specs/ui/workbench-layout.md`。剧情跟随额外核对了公开状态的直接消费点。缩进引自独立分支提交，标记与专注引自 `w76-prose/marks-proposal.md` 提案。

## 三种做法

| 做法 | 作者得到什么 | 工程改动与最容易坏的地方 |
| --- | --- | --- |
| **按章多个编辑器，共用一个滚动区，推荐** | 能一直翻，邻章预先排好版，点哪一行就从哪一行写。每章独立保存，分屏可各写一章。 | 中高。编辑器区新增稿面与章视图的关系，Markdown 控件拆出公共滚动、查找、页边和菜单。约束同一屏只有一个命令目标。风险是焦点切换、未提交输入、章高回填与实例释放。现有控件自己拥有滚动容器及浮层。见 `editor/web/components/EditorGroup.vue:375`、`markdown/web/components/MarkdownControl.vue:988`、`markdown/web/components/MarkdownControl.vue:1003`。 |
| 只读邻章加一个编辑器 | 适合回看，点“编辑此章”后切到该章。若允许第二次点击才精确落笔，原型最便宜。 | 展示成本低，产品化中高。用 MarkdownDisplay 加载邻章，仍要接脏稿、保存、剧情与定位。展示器默认按对话排版，折叠与图片加载会改变高度，点击位置还要从只读 DOM 翻译成富文本选区。要一次点准，需两套渲染共享块映射、缩进和尺寸。见 `nb-markdown/src/display/MarkdownDisplay.md:13`、`nb-markdown/src/display/MarkdownDisplay.md:58`、`markdown/web/components/MarkdownControl.vue:316`。 |
| 多章拼成一个编辑文档，再拆回各文件 | 能承载跨章拖选与统一撤销，适合确实要一笔删改两章的产品。 | 极高。每章要有结构边界、单独的 frontmatter、原文字节映射和路径基准。直接拼接时上一章未闭合的代码围栏可吞掉下一章。还要分解粘贴、删章界、撤销和外部重载事务，处理甲章已存而乙章冲突的部分成功。只拼三章也要随滚动迁移选区和历史。见 `nb-markdown/src/language/codec/codec.ts:19`、`nb-markdown/src/language/codec/codec.ts:53`、`markdown-editing.md:173`、`editor.md:174`。 |

按一名熟悉编辑器的工程师估算，推荐方案原型约 3 至 5 人日，达到下面一期边界再约 3 至 5 人周。约一半用于文档归属、关闭与异常路径，其余用于共用滚动区、虚拟化、分屏与真机验收。只读演示约 1 至 2 人日。跨章编辑按另一个多文件编辑项目估算，先定部分保存与撤销语义才有可靠排期。若只要连续翻阅且接受先点“编辑此章”，选第二种能节省首轮投入。

## 一期怎么接入

1. **入口限于写作景里能核实的活页夹正文。** 由 canon 经共享合同交付有版本的阅读顺序、章 id、规范文件地址与变更，卷折叠只影响目录。按清单顺序铺稿，复用同编号重名文件的选择规则。普通 Markdown、源码、显式预览、非清单文件走单文件编辑器。清单损坏沿用最后一次有效顺序，缺文件原位给重试，其他章可读。见 `canon/backend/binder.ts:2`、`canon/backend/world-host.ts:183`、`canon/shared/binder-files.ts:29`、`canon/web/plugin.ts:418`、`editor/web/components/EditorGroup.vue:54`。
2. **每屏有自己的稿面标签。** 工作台拿到稳定的 tabId，编辑器区增加稿面类型，内部以稿面 id、项目代次、文档身份建章视图。抽出单文件与章视图共用的绑定、编辑资格和关闭结算，按地址向同一个文档库取引用。挂载、正在编辑、仍有未存输入分别登记。移动标签时跟随 tabId，分屏时另建视图。普通页面签的拆分会被拒绝，保存也走页面提交，直接套它会丢掉文件命令。见 `editor/web/groups/groups.ts:30`、`editor/web/area.ts:453`、`editor/web/area.ts:1386`、`editor/web/area.ts:1427`。
3. **每屏一个滚动容器和一套交互控件。** MarkdownControl 把章正文、属性面板与编辑内核从外框拆开。邻章用同一编辑内核排版，先锁写入，点入前取章内位置。稿面持有查找框、工具栏、纸顶浮层、薄纸、滚动与定位。章内菜单、块拖动、页边事件只交给事件来源章。章名、章界、新章按钮在可编辑正文之外。见 `markdown/web/components/MarkdownControl.vue:996`、`markdown/web/components/menus/MarkdownMenus.md:19`、`markdown-editing.md:155`、`editor.md:366`。
4. **每次换章先完成旧章的输入。** 点击、目录跳转、检索命中、明确的新章操作才申请换章。先固定目标章和坐标，等待组字完成，刷入旧章正文与属性，遇未裁决或写不出就留在旧章处理。允许离开后触发对应自动保存，再一起切换文档、命令句柄、菜单地址、状态和光标。迟到的读取只更新所属章。要焦点的跳转以最后一次为准。见 `editor/web/area.ts:803`、`editor/web/state.ts:81`、`editor/shared/contracts.ts:475`、`markdown/web/components/MarkdownControl.vue:265`。
5. **明确新章落点。** 章尾入口传 `{after: 当前章 id}`，目录已有指定位置的入口沿用所选位置，全局新章命令现传 `null`，落在最后一卷末尾。如也要在当前章后插入，应在写作景命令入口显式传位置。创建前先判旧章能否离开，创建成功用回执里的章 id 对齐清单，再定位首行。若创建成功但打开失败，原位重试打开已有章。早敲的字按打开请求与目标章隔离，防止连续建章时共用 tabId 串字。见 `canon/shared/contracts.ts:677`、`canon/shared/contracts.ts:689`、`canon/web/plugin.ts:428`、`canon/web/plugin.ts:490`、`canon/web/chapters-view.ts:170`、`editor/web/early-typing.ts:108`。

## 作者能观察到的行为

| 项目 | 建议的一期规则与依据 |
| --- | --- |
| 一章一个文件 | 各自读写、各自保留原始换行、frontmatter、相对链接和未改块字节。章界属于界面。移动章节后按 id 重排，改名时更新地址。见 `editor.md:177`、`editor.md:182`、`markdown-editing.md:173`。 |
| 标签与预览标签 | 稿面用正式标签。写作景单击、双击目录都在本组复用稿面并定位，只有显式打开章才记最近打开。普通文件的临时 preview 签照常可替换，显式只读预览按当前章另开并共享未存正文。见 `editor.md:41`、`editor.md:155`、`editor.md:223`、`editor.md:267`。 |
| 保存与脏标记 | Ctrl+S 保存活动章，全部保存覆盖所有持有的脏章。标题显示稿面内未存章数及可跳回的清单，章头标本章，公开 dirty 取活动章，全窗按文档去重。换章按失焦策略，单纯滚动只变视野。关闭稿面逐章复核最后可编辑持有者，遇取消或失败保留剩余稿件。只读邻章不算可编辑持有者。关窗、终态抢救、文件操作与快照同查这套登记。见 `editor.md:158`、`editor.md:187`、`editor.md:208`、`editor.md:293`、`editor/web/area.ts:959`。 |
| 撤销与重做 | 每屏每章单独一条历史，甲乙两章交替写，回甲只撤甲。DOM 回收时保留编辑过的章状态。同章另一屏的写入或外部重载只映射本屏历史。章节创建与排序由目录处理。见 `editor.md:24`、`editor.md:167`、`markdown/web/components/MarkdownControl.md:39`、`markdown/web/components/MarkdownControl.md:42`。 |
| 查找与替换 | 框上标出章名，Ctrl+F、Ctrl+H、F3、全部替换都只操作活动章，全部替换一步撤销。全书检索用各文件快照，点命中先装载对应章再按该文件源码 UTF-16 区间定位。见 `editor.md:355`、`editor.md:362`、`editor.md:364`、`nb-markdown/src/editor/find.ts:66`。 |
| 选区跨章 | 全选、拖选、剪切、粘贴、批注、块拖动止于起始章。章首退格与章尾 Delete 保住边界。提供键盘可达的上一章、下一章入口，保留首块上键进入属性面板。跨章只读复制可另做按章拼接的复制命令。见 `markdown-editing.md:117`、`markdown-editing.md:121`、`markdown-editing.md:166`。 |
| 光标与滚动恢复 | 一屏分别记编辑章与章内光标、视野顶部章与段内锚点。回看上一章后切回来仍能接着看。重启按活动章光标恢复，关闭再开优先已记顶块。显式命中、继续写作、点入位置优先，迟到定位可取消。见 `editor.md:214`、`editor.md:222`、`editor.md:338`、`editor/web/area.ts:1154`。 |
| 批注页边与属性 | 每屏按同一宽度留页边，当前章画卡片、计数和前后导航，邻章给批注符号，点入后展开。页边卡片用章容器偏移加段坐标定位，窄屏或薄纸打开时走浮层。薄纸仅活动屏一份。翻稿保住正在写的卡片，真正换章按现行规则收起含未保存意见的卡片，先写回属性输入。见 `markdown-editing.md:139`、`markdown-editing.md:145`、`markdown-editing.md:181`、`markdown-editing.md:193`。 |
| 字数 | 状态栏按活动章当前正文计数，邻章和分屏副本不加进去。目录合计已有按文件读取的缓存，保存前允许与活动章有时差。见 `editor/web/status-items.ts:75`、`canon/web/chapter-words.ts:4`、`canon/web/chapter-words.ts:130`。 |
| 行内改写与续写 | 请求绑定章、视图令牌与原选区。滚动回看时停止自动跟滚并保住草稿。真正切章、转只读、原文失效时停请求并丢弃未采纳稿，采纳只写原章。文末续写和“新建下一章”分成两种操作。见 `markdown/web/components/menus/inline-ai/MarkdownInlineAi.md:17`、`markdown/web/components/MarkdownControl.vue:464`、`markdown/web/components/menus/MarkdownMenus.md:46`。 |
| 外部改动与冲突 | 干净章按变更重载，脏章标磁盘已变，冲突时显示具体章和重载或覆盖选项。已删章保留只读正文及抢救入口，清单移除仍有未存稿的章时也保留入口。离屏冲突仍能定位，其他正常章可分别保存。见 `editor.md:173`、`editor.md:175`、`editor.md:178`、`editor/web/documents/store.ts:416`。 |
| 输入法 | 组字期间保住原 DOM、焦点和绑定，暂缓回收、切章、自动居中与标记重画。组合结束且最终事务落地后再处理最新换章意图。现控件只在停手路径检查 composing，换文档会立即结算，需在外层提前拦住。见 `markdown/web/components/MarkdownControl.vue:438`、`markdown/web/components/MarkdownControl.vue:453`、`markdown/web/components/MarkdownControl.vue:855`。 |
| 分屏 | 拆分复制当下活动章和光标，两边独立滚动、撤销、查找、专注。同章共享正文和基线，旧修订上的不同输入交给原屏裁决。移动标签时视图跟着走。分屏后两份稿面并入同一组时保留各自身份，避免按当前地址合并掉另一屏编辑历史。见 `editor.md:156`、`editor.md:172`、`editor.md:271`、`editor/web/area.ts:1388`。 |
| 本章剧情 | 左屏写十二章、右屏写三章，点左屏跟十二，滚到十一回看仍跟十二，点十一才切。点进剧情伴随页时按现有 visibleDocument 回退，刷新首帧可从可见章恢复，普通页面沿用最近章。见 `plot/web/plugin.ts:122`、`plot/web/plugin.ts:134`、`plot/web/plugin.ts:706`、`editor/web/area.ts:653`。 |
| 插件读当前文档 | activeDocument 给真实章地址，activeEditor、可写性、标题菜单地址、字数、查找句柄同步指向它。目标读取中按打开合同先给地址，禁用旧句柄。可见区域另存稿面内部状态。目录跟选、历史、导出、Agent 等都能继续用文件地址。见 `editor.md:127`、`editor/web/state.ts:95`、`canon/web/plugin.ts:365`、`history/web/plugin.ts:102`、`export/web/plugin.ts:148`、`agent/web/plugin.ts:355`。 |

## 一百章、每章两万字

**回收单位要覆盖真实实例。** 目前每种编辑器最多保留最近 20 个挂载控件，活动标签另有保护。Vue 卸载只执行 editor.unmount()，实例留在宿主槽，视图槽还持有 EditorState、原文映射和历史。若滚过一章就开一个隐藏签，一百章后仍可能保留一百份实例。见 `editor/web/area.ts:527`、`editor/web/area.ts:393`、`markdown/web/components/MarkdownControl.vue:90`、`markdown/web/components/MarkdownControl.vue:945`、`markdown/web/components/MarkdownControl.vue:972`。

- **给每屏定预算。** 两万字长章先试视口章及上下各一章，正在编辑但已滚远的章额外保护一份，两屏预计最多八个重实例。短章按可见范围补齐，空章优先画轻量章头与首行。整书常驻清单、章高及少量定位信息。优先加载当前屏，后台预取限并发，快速拖到第九十章时取消沿途过期任务，按代次拒收旧结果。目录字数统计另有读队列，应分别量它和稿面新增的读量。见 `canon/web/chapter-words.ts:4`、`editor.md:25`。
- **回收前区分浏览与编辑。** 纯浏览章离窗后销毁实例、图片引用、观察器与分析任务，归还文档引用。已编辑章可卸视图，保留可恢复的章内历史和来源映射，验证重挂后扩展与 schema 相容。未存、在途、冲突、未裁决、写不出等状态由编辑器区继续持有，只有安全结算后才释放最后引用。单纯翻阅应达到内存平台。若一百章都改了且要保留全部撤销历史，内存会按有效历史和草稿增长。要硬上限需约定已保存章的历史淘汰提示或可恢复的历史存储，另计成本。见 `editor/web/documents/store.ts:521`、`editor/web/documents/store.ts:834`、`markdown/web/components/MarkdownControl.vue:410`、`nb-markdown/AGENTS.md:15`。
- **用看得见的文字稳住位置。** 按章缓存实测高，键含修订、可用宽度、字体、行距、段距、缩进与页边状态。未测章按历史字数与版心估高，按累计高度找到可见章。更新前记录第一个可见文字的章 id、块内位置与距视口顶的距离，更新后按同一文字的新旧坐标差补一次滚动。单段两万字要用行内位置，单记段顶会漂。字体、图片、批注、上方插删章、分屏拖宽用同一套补偿，每帧合并测量。原锚被删时取最近存活章。见 `markdown/web/components/MarkdownControl.vue:650`、`editor.md:22`。
- **只让一个地方改滚动位置。** 统一处理浏览器原生锚定、编辑器自动滚入、查找跳转、改写跟随和专注居中。手动滚动期间只补布局造成的偏移，显式定位优先于恢复和自动居中。鼠标点击邻章先记录相对文字位置，激活后复核原位置，防止页边出现或占位换真文时落到下一行。见 `markdown/web/components/MarkdownControl.vue:427`、`markdown/web/components/MarkdownControl.vue:724`、`markdown/web/components/menus/inline-ai/MarkdownInlineAi.vue:88`。

## 与正文标记、空两格、专注的关系

- **标记能共用章内坐标。** 仅当前可编辑、身份核实的章节启动分析。只读邻章保持静默。绑定代次、提供者版本、目标段与上下文版本一起验收，离屏隐藏、切章、改名、重排与切线分别使对应结果失效。两屏可共享同一时点的只读词表，各自持有选区与装饰。重词检查的邻文先止于章界，章初人物状态跟该章与线走。见 `marks-proposal.md:5`、`marks-proposal.md:89`、`marks-proposal.md:100`、`marks-proposal.md:159`。
- **段首空两格会影响章高。** 分支 `e620541818` 用段节点装饰加 2em 样式，排除自带特定空白、纯图等段落。相邻章复用同一扩展与字号设置，切开关整屏重新量高。该版每次正文变化遍历本章，全书拼接会把一次键入的遍历扩大到整书。只读展示方案要另处理相同缩进判据。见该提交 `nb-markdown/src/editor/prose-indent.ts:45`、`nb-markdown/src/editor/prose-indent.ts:69`、`markdown/web/components/MarkdownControl.vue:1184`。
- **专注跟分屏走。** 每屏只突出活动章的光标段，邻章按其余段处理。上下半屏留白只放整条稿面首尾。用活动章光标的屏幕矩形校正公共滚动区，滚轮、拖选、查找、恢复、失焦、组字期间暂停，下一次主动编辑再接手。见 `marks-proposal.md:138`、`marks-proposal.md:153`、`marks-proposal.md:155`。

## 需要改的合同与架构边界

- **编辑器 Spec 有直接冲突。** 当前每标签一个控件、一份绑定，按标签建立和释放文档，按地址及编辑器复用。要为稿面明确复合视图、预读、章视图所有者、命令目标、最近打开与历史寿命，补输出 1 至 5、7 至 10、26、30、49、51、60、63、74、78 至 84 的稿面规则。单文件签保留旧合同。见 `editor.md:14`、`editor.md:37`、`editor.md:98`、`editor.md:155`、`editor.md:499`、`editor.md:501`。
- **Markdown 编辑 Spec 要定义何时算换文档。** 实际激活另一章时执行卡片、查询、属性输入结算。补输出 16、20、21、33、39、49、50、63 的章界、页边与事件归属。现有章内查找与单文件撤销正好适用。见 `markdown-editing.md:117`、`markdown-editing.md:139`、`markdown-editing.md:165`、`markdown-editing.md:193`、`editor.md:355`。
- **布局只需补恢复字段及可见性解释。** 工作台照常持有标签、分组和活动项，稿面在同一内容实例内管理章。编辑器的 editor.tabs 增加稿面类型和恢复锚点，按旧记录能识别的文件签恢复历史数据，切景、移动和浮动保持视图身份。普通页面签的恢复规则另算。见 `workbench-layout.md:145`、`workbench-layout.md:192`、`workbench-layout.md:292`、`workbench-layout.md:350`、`editor/web/tabs-record.ts:26`。
- **推荐路径符合核对到的 ADR。** 另建分屏树或把脏稿、章序塞进布局文档会碰 ADR 0044 决策 1、2、4。把章节逻辑放进通用布局库会碰 ADR 0054 决策 1。绕过文件服务直接拆写会碰 ADR 0040 决策 2。专给内置插件开当前章私有通道会碰 ADR 0027 决策 1。见 `docs/adr/0044-workbench-single-layout-tree.md:23`、`docs/adr/0054-nb-layout-general-library.md:25`、`docs/adr/0040-file-writes-staged-and-committed-by-root-owner.md:25`、`docs/adr/0027-builtin-and-third-party-plugins-are-equal.md:27`。

## 先拿原型验证的四件事

1. **先验证输入归属。** 真中文输入法在章尾选字，同时滚出窗口、点击邻章、连建两章并立即输入、右屏改同章。记录各文件字节和撤销结果。丢字、重字、串章、旧请求抢焦点任一发生就先修换章时序。
2. **再验证回收安全。** 关自动保存，跨多章输入并滚远，混入外部改名、删除、冲突和未裁决输入。核对全部保存、关屏取消、终态抢救、全书检索脏稿和重新进入后的撤销。所有未保存的版本都能找到归属章与处理入口。
3. **量一次点准与滚动稳定性。** 一百章各两万字，另加单段两万字、长图、密集批注、空章。两屏互相独立快速往返，切字号、缩进、薄纸、专注和标记。建议以静止回填后同一文字漂移不超过 2 CSS 像素、点击命中同一字符、手动回看无回弹作为原型目标。若预热邻章仍卡，先降预取并发，再评估显式点入编辑的只读方案。
4. **量内存与输入延迟。** 区分只浏览、逐章修改、双屏同章三种负载。预热后全书往返三轮，记活编辑器、DOM、图片引用、监听器、请求数和回收后堆大小。只浏览时重实例应回到上述预算，堆趋稳。逐章写时单列脏稿与撤销历史占用。标记开关对照每秒十次输入五十秒，参考提案的输入到绘制 p95 增量 8 毫秒与组字期额外装饰零派发目标。见 `marks-proposal.md:163`、`marks-proposal.md:168`。
