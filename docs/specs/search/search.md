---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: search.book
owners:
  - nbook.search
---

# 全书多域查找与安全替换

## 目标与非目标

内置插件 `nbook.search` 为绑定作品的窗口提供按阅读序组织的多域检索扩展点 `search.providers`、内置三域只读检索（正文卷章、设定实体与别名、剧情拍点与伏笔）以及面向正文卷章的逐章条件替换、世界讲述影响预检与按组撤回衔接。设计依据见 [NeuroBook 全书智能查找与替换系统](../../proposals/book-search-and-replace.md)。

不承诺：

- 向量语义检索、拼音同音模糊检索或繁简一对多自动宽容匹配。
- 替代编辑器单章内的即时查找与替换（[`workbench.editor`](../workbench/editor.md) 输出 79）。
- 跨作品（`projects://`）批量替换，或将 `.nbook/` 控制文件、`nb-canon` 世界日志与正文文件捆绑为单笔跨存储原子回滚事务。
- 跨多个浏览器窗口合并他窗未保存的输入，或将视图中尚未裁决（`unresolved`）、写不出（`unrepresentable`）的半截缓冲当作已确认正文参与批量替换。
- 向 Agent 会话或公开聚合索引暴露私密便签（`.nbook/writing/notes-private.json`）与超出受限视角上限（`viewToken` / `until`）的后文设定和剧情。

## 术语与参与者

- **搜索域（Search Provider）**：向项目实例贡献点 `search.providers` 登记的一个检索来源，拥有带插件前缀的贡献 id（如 `nbook.search.chapters`）与稳定业务域标识 `domain`（如 `writing.chapters`、`canon.entities`、`plot.beats`）。
- **可见散文跨度（Prose Text Span）**：Markdown 文档剥离头部 BOM 与 YAML frontmatter 后，在可见文字块（段落、标题、引文、提示块标题与正文、围栏代码块内容）内跳过链接与图片目标地址、HTML 注释、脚注引用、行内数学与非正文方言标签控制语法后得到的连续可见文字区间，以及它到原始源码 UTF-16 半开区间 `[rawStart, rawEnd)` 的映射。
- **可逆散文命中**：整个命中区间落在同一原始字面散文片段内、中间未跨越行内格式定界符（如 `**`、`*`、链接边界）或 HTML 实体解码、且能一一映射回源码字面切片的命中（`replaceable: true`）。
- **双射折叠串（`foldedText`）**：与可见文本满足 `foldedText.length === visibleText.length`（每个 UTF-16 码元 1:1 映射、不拆散代理对）的归一化字符串。
- **引号区间**：在单个自然段的原始可见文本上按成对引号栈解析出的台词范围（`inside-quotes`）、叙述范围（`outside-quotes`）或未闭合/错配尾部的不确定范围（`uncertain`），段末强制重置。
- **整章脏稿覆盖（Dirty Chapter Override）**：同一浏览器窗口内已打开且处于 `dirty` 状态的章节文档快照，在本次窗口会话的检索中整章取代磁盘索引版本参与计数、列表与语境提取。
- **替换计划（`ReplacePlan`）**：项目实例按当前基线与选定查询预演生成的只读快照，固定 `planId`、目标章节地址、预期磁盘基线哈希、逐处源码半开区间、预期原文与替换后片段，以及受影响的世界讲述预检列表与关联设定候选。
- **讲述影响（Telling Impact）**：正文修改前后，按 [`canon.model`](../canon/model.md) 输出 24 的 `paragraphsOf` 与 `quote + nth` 规则重算涉及章节的正文讲述，区分保持有效（`intact` / `shifted`）、失联（`lost`：`quote-not-found` 或 `nth-exceeds`）与错绑（`misbound`：原句仍在章内满足 `nth`，但落到了与原锚点映射位置不同的另一处同文段落）。
- 运行实例、项目实例、贡献点、远程服务、公开状态：见[运行时术语表](../runtime/glossary.md)与 [`state.public`](../state/public-state.md)。

## 输入与前置条件

- **贡献点 `search.providers`**（拥有者：`nbook.search` 项目入口；`idPrefix: "plugin"`，`implementation: "required"`）：
  - 声明：`{domain: string, title?: Text, icon: string, order: number, replaceable?: boolean, visibility?: "all" | "human-only"}`；未写 `title` 时补约定键 `searchProviders.<本地 id>.title`。
  - 实现：`{search(request, context, signal): Promise<SearchProviderResult>, readContext?(hitIds, context, signal): Promise<ReadonlyArray<SearchHitContext>>}`，其中 `context` 为宿主签发的 `SearchExecutionContext`（`{audience: "human", consumerId?: string}` 或 `{audience: "agent", viewToken?: string, until?: ReadPosition}`，`consumerId` 由项目宿主按远程连接注入以隔离多窗口并发脏稿视角）。
- **远程服务 `nbook.search/project`**（版本 `1`，提供方：`project`，允许调用方：`["browser"]`）：
  - `providers({})`（读）：列出当前项目已激活的搜索域声明。
  - `syncDirty({upserts, removals, clear?})`（写）：增量更新或清空当前浏览器客户端在项目实例上的整章脏稿覆盖表。
  - `query(request)`（读）：执行多域或单域检索，支持范围过滤（全书 / 分组路径前缀 `groupPath` / 指定章前后 `aroundChapter`）、引号过滤（`all` / `inside-quotes` / `outside-quotes`）、匹配开关（`matchCase`、`wholeWord`、`regex`、`strictPunctuation`、`aliasTerms`）与稳定续查游标 `cursor`（或按章节直跳 `jumpToChapterId`）。
  - `readContext({hitIds})`（读）：按命中标识批量读取前后三段语境详情。
  - `prepareReplace(input)`（写）：为 `writing.chapters` 生成固定 `planId` 的替换计划、每章预览差异、世界讲述影响预检与设定实体候选提示。
  - `executeReplace({planId, requestId, excludedHitIds?})`（写）：对计划内未豁免的正文命中执行全量基线预检、逐章条件写与改动账本收据核对。
  - `replaceOutcome({requestId})`（读）：查询本客户端已提交替换请求的结果收据。
- **浏览器服务与命令**（拥有者：`nbook.search` 浏览器入口）：
  - 服务键 `searchClientKey`（`nbook.search/client`）：封装脏稿快照同步、查询、语境读取、打开目标校验跳转、三遍文档结算替换执行与按组撤回。
  - 公开状态（布尔）：`nbook.search/projectBound`（本窗口已绑定作品）、`nbook.search/hasSession`（本窗口存在可步进的检索会话）。
  - 命令（`search` 域，`expose.agent` 均为 `"never"`）：
    - `nbook.search.open`：参数 `{query?: string, replace?: boolean, domain?: string}`，默认键位 `Mod+Shift+F`，`when: nbook.search/projectBound`，`effect: "read"`。
    - `nbook.search.open-replace`：参数 `{query?: string}`，无默认全局键位（不占用 `Mod+Shift+H`），`when: nbook.search/projectBound`，`effect: "read"`。
    - `nbook.search.next-hit` / `nbook.search.previous-hit`：参数 `{}`，`when: nbook.search/projectBound` 且 `nbook.search/hasSession`，`effect: "read"`。
  - 编辑器页面 `nbook.search.page`（向 `editor.pages` 贡献，挂载 `SearchPage`）：支持经「在侧边展开对照页」在编辑组或侧边组（`group: "side"`）常驻对照，与居中双栏光学大浮窗 `SearchDialog`（向 `workbench.overlays` 贡献）共用同一会话控制器。
  - 工作台入口：向标题栏“编辑”菜单（`3_search` 节）贡献「在全书中查找」「在全书中替换」，目录视图（`nbook.canon.chapters`）在“更多”菜单与查找时的底栏里给出「在全书中查找」（写作景与 IDE 均可见，后者带着已输入的词），向 IDE 标题栏右侧条目区贡献「全书查找」入口，同时支持全局快捷键 `Mod+Shift+F` 与命令面板唤起。
- **传输尺寸前置约束**：所有远程方法的编码后请求与回包字节（`encodedBytes`）不超过业务预算 `384 KiB`（硬上限低于 RPC 单帧 `1 MiB`）。

## 输出与可观察行为

### 搜索域与聚合调度

1. **搜索域登记与排序**：项目实例收集所有已发布 `search.providers` 贡献，按 `order` 升序、`id` 码元序稳定排列；提供方入口停止或撤回时立即移出列表并作废关联游标与缓存。
2. **人机与视角边界**：`nbook.search/project` 只接受 `browser` 调用方。当执行上下文 `context.audience === "agent"` 时，宿主在分发前直接跳过所有 `visibility: "human-only"` 的搜索域，且向 `canon.entities`、`plot.beats` 透传 `viewToken` 与 `until` 上限；无权限或无效令牌的读取不泄露上限之后的条目、别名、马甲关联与拍点。
3. **单域超时隔离与配额裁切**：一次查询扇出到多个搜索域时，慢速或抛错的外部搜索域在超时上限（缺省 `1,500ms`）内独立中止，不影响已完成搜索域返回结果；该域在 `providerStatuses` 中标为 `timed-out` 或 `failed` 并记入诊断。宿主对所有搜索域返回的 `snippet`（上限 `240` UTF-16 码元）与 `matchRanges` 强制裁剪夹紧。
4. **安全打开目标**：点击或执行检索结果的 `target` 仅接受闭合只读目标联合类型：`document`（仅限 `project://`、`user://` 或已登记可读挂载方案的文件地址，走 `nbook.editor.open` 并可附带结构化 `reveal`）、`page`（走 `nbook.editor.open-page`）、`canon-entry`（打开设定条目）与 `plot-beat`（打开剧情拍点或伏笔）。非法方案地址或写操作目标在浏览器侧直接拒绝、不执行。

### 正文卷章域与中文小说检索语义

5. **活页夹权威章序与未编排隔离**：`writing.chapters` 严格按 `manuscripts.binder/binder.xml` 的出现顺序与多层嵌套分组路径 `groupPath: readonly string[]` 排列正文章节：
   - 清单中已登记但磁盘尚无对应 `.md` 文件的空章，在 `distribution.chapters` 中占 1 个槽位（`count: 0`、`missingFile: true`），保持章序坐标与 [`canon.project`](../canon/project.md) `chapters` 1:1 对齐；
   - `manuscripts.binder/` 内未列入 `binder.xml` 的 `.md` 文件，以及作品根下（排除 `.nbook/` 与隐藏路径）的普通 `.md` 文件与 `*.content` 内容节点正文 `index.md`（展示标题取自所在 `content.xml` 对应条目的 `title`），统一归入独立的「未编排文稿」只读分组（`inBinder: false`），不混入章节热力分布，也不参与批量替换。
6. **可见散文跨度与格式保护**：正文扫描基于 `@notnotype/nb-markdown-core` 方言表提取可见散文跨度：
   - 自动剥离 UTF-8 BOM 与开头完整的 YAML frontmatter，跳过围栏代码块语言信息串、行内链接与引用定义的地址及标题 `[文字](地址 "标题")`、图片目标地址、HTML 注释、原样 HTML 块、行内数学公式、脚注引用及 `content: "skip"` 的方言标签内容；
   - 连续可见文字命中的区间若完整落在同一未转义源码字面片段内，产出精确 `[rawStart, rawEnd)` 并标 `replaceable: true`；若跨越粗体/斜体/链接文字等行内标记边界（如 `**苏**清寒`）或包含 HTML 实体解码、反斜杠转义，检索照常命中并返回块定位，但标 `replaceable: false`（原因 `crosses-markup`）。
7. **双射宽容折叠与变长标点匹配**：
   - 缺省开启大小写宽容（`matchCase: false`，仅折叠单码元 ASCII `A-Z` 至 `a-z`，保持 `İ` 等变长字符与 UTF-16 代理对长度不变）与中文标点宽容（`strictPunctuation: false`，全角 ASCII、全角空格、弯引号 `“”‘’`、直角引号 `「」『』`、全角引号 `＂＇`、全角括号 `（）【】` 及单码元句读 `，。！？：；` 1:1 折算为半角等价码元）；
   - 宽容字面模式下，查询词含连续省略号或双点以上（`…`、`……`、`...`）自动匹配原文任意连续 `…` 或两个以上 `.`，含破折号或双连字符以上（`—`、`——`、`--`）自动匹配原文任意连续 `—` 或两个以上 `-`，返回的源码区间精确覆盖原文实际命中的起止码元；
   - 开启 `regex: true` 时在项目端以 `RE2JS`（程序指令上限 `5,000`）按块在可见文本上线性时间匹配，不对正则表达式本身做标点宽容改写；零宽匹配不进入批量替换，且扫描游标按完整 Unicode 码点前进、不卡死；语法错误或超复杂度返回 `invalid-regex`。
8. **单段硬重置引号内/外过滤**：
   - 引号区间在每块原始可见文本内独立解析，块末硬重置状态栈：外层方向性引号（`“”`、`‘’`、`「」`、`『』`）闭合前，内层嵌套引号归入同一引号内区间；书名号 `《》`、`〈〉` 不作台词引号；直引号 `"` 与非词内 `'` 仅在同一块内成对闭合时形成引号内区间，未闭合或错配的尾部标为 `uncertain`；[正文标记](../workbench/prose-marks.md)的对话着色用同一份规则，另可以不认直引号，查找始终认；
   - `quoteMode: "inside-quotes"` 仅返回整个命中区间严格位于闭合引号内（不含开闭引号本身）的命中；`"outside-quotes"` 仅返回整个命中区间严格位于所有引号与 `uncertain` 区间之外的命中；跨引号边界或落在 `uncertain` 区间的命中仅在 `"all"` 下返回。
9. **全书计数与游标物化解耦**：
   - 查询分两遍：第一遍在所有符合范围的正文章节上做纯整数非重叠计数（单章命中达 `5,000` 处记下界 `5,000` 并标 `capped: true`，继续扫完后续全部章节），产出完整 `distribution`（含每章计数、卷分组汇总与 `countsComplete`）；扫描每隔固定时间/字节分片让出事件循环，收到取消信号（`AbortSignal`）后在下一个分片边界立即退出；
   - 第二遍从请求游标（缺省全书开头，或 `jumpToChapterId` 指定的章节起点）按序惰性物化至多 `100` 条 `SearchHit`，并为前 `5` 条命中内联前后各一段加本段的三段可见语境（单处三段总长超过 `2,400` UTF-16 码元时围绕命中中心裁剪并标 `truncated: true`）；还有后续命中时返回绑定当前查询与快照指纹的下一页 `cursor`。
10. **整章脏稿覆盖**：浏览器同步本窗口打开且 `dirty: true` 的章节正文后，该项目客户端会话对该地址的查询、计数、分布热力条与三段语境均以脏稿文本整章取代磁盘文件（含脏稿中已删光关键词的 `0` 命中覆盖，不再返回磁盘旧命中），命中项标 `dirty: true`；文档保存且文件索引追上新基线、标签关闭、放弃修改或客户端断开连接时撤除覆盖。处于 `unresolved`、`unrepresentable` 或 `conflict` 的打开文档在查询响应的 `unsettledDocuments` 中点名提示。
11. **双向字节预算收敛**：当单页命中加内联语境编码后超过 `384 KiB` 时，项目端依次移除内联预取语境、缩减当页返回的 `hits` 条数（保底至少返回 `1` 条并推进 `cursor`，单条仍过大时裁剪片段中心），绝不发出越过 RPC `1 MiB` 上限的消息或返回停滞不前的游标。

### 设定实体域与剧情伏笔域

12. **设定实体与别名（`canon.entities`）**：检索当前世界线（缺省主线最新位置）未删除条目的主名、当前有效别名、简介、主文字块与模块字符串值；结果带条目 `id`、种类 `kind`、命中位置标签（`name`、`alias`、`summary`、`text`、`field`）、全部当前别名列表与是否已出场标记。当调用方以选定别名词组 `aliasTerms` 发起正文扩展查询时，项目端按**字符长度降序、同起点最长优先、从左到右不重叠**规则单遍匹配，且强制该次结果全部 `replaceable: false`。
13. **剧情拍点与伏笔（`plot.beats`）**：在同一份同步读取的世界快照上检索：
    - 伏笔账本条目（名称、主文字、关联节点原句与备注），返回当前阶段（`unplanted`、`planted`、`echoing`、`paidOff`）、是否放弃（`dropped`）、各已读与计划节点的章号和角色（`plant`/`echo`/`mislead`/`partial`/`payoff`），以及 `longSilence`（久未提及章数）与 `payoffUnplanned`（未排回收）状态徽章；
    - 剧情变更拍点（一句话 `text`、详细 `description`、已写或细纲讲述 `quote`/`summary`、关联一场戏标题、视角与标签），已定位到正文的拍点附带发生章序与直达目标。

### 安全逐章条件替换、讲述预检与撤回衔接

14. **固定替换计划、统一豁免锚点与防注入拼接**：`prepareReplace` 先同步当前窗口脏稿快照（不提前强制写盘未确认草稿，无关未编排文档冲突不阻塞预演），仅对 `writing.chapters` 中属于 `binder.xml`、`replaceable === true` 且不在排除集内的命中分片生成项目端留存的 `ReplacePlan`（有界缓存、绑定发起客户端实例、响应 `AbortSignal` 取消，单计划可替换总处数上限 `50,000`）：
    - `query` 返回的可替换正文章节命中在 `meta.replaceHitId` 中携带与 `ReplaceEditPreview.hitId` 一致的 `rp:<chapterId>:<rawStart>:<rawEnd>` 锚点，且 `prepareReplace` / `executeReplace` 的 `excludedHitIds` 同时兼容 `rp:...` 与 `query` 产出的 `ch:...` 命中标识（即使单章超过每章 40 条预览上限也能逐处豁免）；
    - 字面模式下替换词按原样纯文本插入，**不解析** `$1`、`$&`、`$$` 等任何特殊替换符；正则模式下仅展开 `$1`..`$9`、`$&`、`$$`，未参与匹配的捕获组展开为空串；
    - 同一章多处替换在原始文件内容上按严格升序非重叠 `[rawStart, rawEnd)` 单遍分段拼接一次，绝不在替换后文本上二次扫描；单章生成后经 JSON 编码超过 `TEXT_BUDGET_BYTES` 时在预演阶段直接拒绝（`output-too-large`）；
    - 同时交回查询词在 `nb-canon` 中命中的未删除设定条目候选 `entityHints`（区分命中主名与命中别名，供界面显示直达设定卡提醒，不自动改写世界日志）。
15. **世界讲述（`quote + nth`）影响预检**：`prepareReplace` 对每个受影响正文章节，用替换前原文与预演改后全文按 `nb-canon` `paragraphsOf` 口径对比本章全部正文讲述（`source: "chapter"`）：
    - 原先已定位（`found`）而改后找不到的，列为 `lost`（附 `quote-not-found` 或 `nth-exceeds`）；
    - 原先已定位、改后虽仍能找到第 `nth` 处，但该处对应的原文起点与旧锚点经本章编辑区间平移后的位置不一致（或锚点自身被局部改写后碰巧命中别处同句）的，列为 `misbound`（附前后段号与偏移）；
    - 原先失联而改后重新命中的列为 `rebound`，正常平移且仍指向同一原句实例的为 `intact` / `shifted`。所有 `lost` 与 `misbound` 项随计划返回给调用方展示。
16. **浏览器三遍收敛结算**：浏览器发起 `executeReplace` 前，对计划涉及的全部章节地址执行 `save(addresses) → begin(addresses) → affected(addresses)` 收敛循环（至多 `3` 遍；若保存与取租约间隙又有新输入则释放租约重试，仍未静默或存在保存失败、`unresolved`、`unrepresentable`、`conflict` 则返回 `documents-blocked`，不向项目端发写请求）；替换完成后在 `finally` 中以 `lease.end({kind: "done"})` 释放保存租约。
17. **全量基线预检、逐章条件写与账本收据对账**：项目端 `executeReplace` 接收 `{planId, requestId, excludedHitIds}`：
    - 若同一客户端的 `requestId` 已有执行记录，直接幂等返回该次 `ReplaceExecutionReport`，不重复写盘；
    - 先核查 `nbook.history` 账本可用性：账本未接管（`available === false`）时拒绝执行并返回 `history-unavailable`；
    - 对选集中全部目标章节重读当前磁盘字节与 `baseline`，核对 `baseline.hash === expectedBaselineHash` 且每处 `[rawStart, rawEnd)` 原文切片与 `expectedText` 完全一致；**任一章不符即整批拒绝（`preflight-conflict`），零文件写入**；
    - 预检全部通过后，在单个 `WorkspaceFiles.group({title})` 内按阅读序逐章调用 `scoped.write(address, afterText, {expect: {hash: expectedBaselineHash}})`（每章只写一次，不调自动重算的 `update`）；遇到首个写入失败或并发冲突立即停止后续章节写入；
    - 写入循环结束后，立即向 `nbook.history` 查询 `group.id` 下已记录的条目路径集合，与本次实际写盘成功的章节路径逐一核对，生成逐章收据 `{chapterId, address, path, status: "written" | "conflict" | "failed" | "skipped", ledgerRecorded: boolean}` 及整批可撤回性 `revertibility: "full" | "partial" | "unavailable"`；超多章替换回包超出 `384 KiB` 时自动优先保留全部异常与未入账收据、截断常规成功收据并标 `receiptsTruncated: true`。
18. **按组撤回与冲突/漏记子集部分撤回**：对已产生 `historyGroupId` 的替换批次，浏览器经 [`workspace.history`](../workspace/history.md) 的 `historyRevertKey.revert({groups: [historyGroupId]}, {skipConflicts})` 撤回：
    - 支持单组超过 `1,000` 章的整组撤回；若本会话已知该组存在账本漏记章节（`revertibility: "partial"`），`revertReplaceGroup` 自动将漏记章节以 `unavailable` 合入返回清单并将全组 `"reverted"` 状态降级为 `"partial"`，防止假性全撤；
    - 作者后续在某章其他非相邻行新增或修改的内容经按行三方合并完整保留；
    - 默认（`skipConflicts` 未开启）遇任一章同段/相邻行后续手改冲突时返回 `status: "blocked"` 与冲突文件清单、零写入；作者显式指定 `skipConflicts: true` 时，跳过冲突/缺失章节（保留磁盘现状与未撤回账本状态），将无冲突的其余章节撤回并返回 `status: "partial"`。
19. **编辑器命中定位与无框 `F3`/`Esc` 接力**：通过 `searchClientKey.openTarget` 打开文档目标时，向 `nbook.editor.open` 传入 `mode: "permanent"` 与结构化 `revealHit: {rawStart, rawEnd, matchedText, matchCase}`（其中 `matchedText` 为本次命中的实际可见字面文本，不传正则原串）；源码编辑器选中对应行列区间并居中滚动，富文本编辑器映射至对应块内选区、滚至视口 `35%` 处并点亮 `MarkdownFind` 命中装饰而不弹出右上角查找框，此时在正文中按 `F3` / `Shift+F3` 可继续步进章内同类命中、按 `Escape` 清除查找装饰（[`workbench.editor`](../workbench/editor.md) 输出 81、82）。

20. **居中双栏光学大浮窗与侧边分屏对照页（Phase 2 界面）**：
    - `Mod+Shift+F`（或命令面板、编辑菜单、目录视图的“更多”菜单与查找底栏、IDE 标题栏入口）打开居中双栏单层光学毛玻璃大浮窗 `SearchDialog`（内层全部使用纯不透明纸墨色阶，严禁嵌套模糊、左边框装饰色条、Tab 彩色上边框与中文斜体），关闭重开完整保留会话原位记忆；
    - 顶部提供三域分段切换、直接平铺的一键引号分段控件（`全部正文 | 仅引号内（台词） | 仅引号外（叙述）`）、分卷限定与渐进式「精确条件」下拉菜单；
    - 全书阅读序热力谱按 `binder.xml` 分卷展示纯整数提及密度柱、右上角自动诊断连续断档提醒（并以浅斜纹标示断档区与无文件空章），点击热力柱经 `jumpToChapterId` 直跳目标章；
    - 命中设定条目时左栏置顶设定实体智能卡及带勾选标记、各自命中计数与可选马甲/称呼语境标注的别名联动芯片；右栏以书籍稿面排版（`--font-display`、`34em` 版心）展示含章名与字数/段数的前后三段语境及「跳入正文」；
    - 安全替换态支持全书/卷/章/单处三级豁免勾选、行内红绿校勘 Diff（兼备删除线与下划线）、命中设定名时温和提醒并直达设定卡（绝不越权代写世界日志）、`nb-canon` 讲述影响预检清点与替换完成后的整批按组撤回（遇同段手改冲突提供跳过冲突章部分撤回）；
    - 点击「在侧边展开对照页」收起浮窗并在 `nb-layout` 侧边组打开共享同一会话状态的独立检索页 `SearchPage`；`≤ 720px`（含 `600px` 与 `390px`）窄屏自动收折为「单栏列表 ⇄ 单栏三段语境详情（带返回按钮）」。

## 状态与转换

| 对象 | 状态 | 触发 | 下一状态 |
|---|---|---|---|
| 章节索引单元 | 未建立 / 已失效 | 项目启动、首次查询或收到 `projectFilesContract.events.changes` 涉及该文件 / `binder.xml` | 增量重读并编译为最新 `ready` 单元 |
| 客户端脏稿覆盖槽 | 空 / 已登记 `(address, revision)` | `syncDirty` 更新或删除；客户端断线 / 插件停止 | 覆盖生效；断线或停止时整表清空 |
| 替换计划 `ReplacePlan` | `prepared` | `executeReplace` 消费、同客户端超出缓存容量淘汰、或客户端释放 | `executed`（保留收据供 `replaceOutcome` 幂等查询）或淘汰失效 |
| 替换请求 `requestId` | 未登记 → `executing` → `completed` | `executeReplace` 完成（`completed` / `partial` / `preflight-conflict`） | 幂等终态，重复同 `requestId` 返回同一份报告 |

时序与寿命：

- `canonProjectKey.snapshot()` 返回的世界快照仅在同一次同步计算段内读取章表、分组、条目、拍点与讲述，跨任何 `await`（包括分片让出事件循环与文件 I/O）前必须拷出所需纯数据，绝不在异步恢复后访问旧快照视图。
- 检索游标 `cursor` 编码查询条件摘要与当前章序快照指纹：查询条件、过滤开关、活页夹章序或该客户端脏稿覆盖集合变化后，持旧游标续查返回 `stale-cursor`，调用方从头重查。
- 替换计划 `planId` 仅对创建它的浏览器客户端实例有效，另一窗口拿同一 `planId` 提交得到 `plan-not-found`；计划生成后至 `executeReplace` 期间若任一目标章节被外部或另一窗口改写，全量预检以 `preflight-conflict` 零写入拦下。
- `executeReplace` 在链路发出后若遭遇断线得到 `unknown-outcome`，浏览器侧必须释放 `DocumentLease`（避免永久锁死编辑器保存），重连后凭原 `requestId` 调 `replaceOutcome` 对账，严禁生成新 `requestId` 自动重放同一替换计划。

## 副作用与数据

- **分段内存索引与计划表**：仅驻留项目实例内存，不向作品工作目录或 `.nbook/` 写入任何索引文件；项目子进程退出即释放。每客户端脏稿覆盖表与替换计划/收据表均设有界容量上限并在客户端连接释放时主动清理。
- **正文写入与改动记账**：`executeReplace` 唯一通过 `WorkspaceFiles.group` 的条件写 `write(..., {expect})` 修改 `project://` 下已列于 `binder.xml` 的正文章节文件，写入来源按项目插件记入 `<书>/.nbook/history.sqlite` 同一操作分组，绝不触碰 `.nbook/**` 控制路径或世界引擎日志。
- **诊断**：第三方或内置搜索域抛错、超时、活页夹清单损坏或账本漏记均经 `diagnosticsKey` 记录结构化事件，不在日志中记录长正文原文。

## 失败与恢复

1. `empty-query`：查询词为空串且未提供非空 `aliasTerms`；不扫描，返回空结果或拒绝预演。
2. `invalid-regex`：正则表达式语法不被 `RE2JS` 支持或编译后指令数超过 `5,000`；明确返回失败码，不静默退化为字面搜索。
3. `stale-cursor`：分页游标对应的查询参数、章序指纹或脏稿覆盖版本已过期；调用方丢弃旧游标重新发起首屏查询。
4. `too-large`：单次 `syncDirty`、`query`、`prepareReplace` 或 `executeReplace` 的输入载荷超过 `384 KiB`（或单份脏稿超过 `TEXT_BUDGET_BYTES`）；请求在边界直接拒绝，连接保持不断开。
5. `output-too-large`：替换后某章全文经 JSON 编码将超过 `TEXT_BUDGET_BYTES`；在 `prepareReplace` 或预检阶段零写入拒绝。
6. `too-many-edits`：单份替换计划命中的可替换总处数超过 `50,000` 处；零写入拒绝并提示缩小范围或细化查询词。
7. `plan-not-found`：`planId` 不存在、已过期淘汰或不属于当前客户端会话；调用方重新调用 `prepareReplace` 生成最新计划并请作者确认。
8. `empty-selection`：豁免后没有任何可执行的正文章节替换项；零写入返回。
9. `documents-blocked`：目标正文章节在预演时存在编辑器冲突/未裁决状态，或浏览器端执行替换前三遍 `save → begin → affected` 结算未收敛、保存失败；零写入返回受阻文档地址列表。
10. `history-unavailable`：当前项目实例未接管改动账本（如另一进程持有账本锁）；为保证批量替换可核账撤回，默认 fail-closed 拒绝执行批量替换。
11. `preflight-conflict`：执行前全量重读发现至少一章磁盘基线哈希或源码切片已与 `ReplacePlan` 不一致（或目标文件缺失/不可写）；**零文件写入**，返回冲突章节列表供刷新预演。
12. `partial-write`：预检通过后在逐章条件写中途某章因并发抢写或系统 I/O 返回失败；立即停发后续章节，返回逐章写入与账本到账收据及已生成 `historyGroupId`，调用方可对已记账章节一键撤回。

## 边界与兼容

- 公开接口：`nbook/plugins/search/shared/contracts` 导出的贡献点 `SEARCH_PROVIDERS_POINT`（`"search.providers"`）、远程合同 `searchProjectContract`（`"nbook.search/project"`，版本 `1`）、浏览器服务键 `searchClientKey`、命令 id 常量与公开状态键。
- 宿主特性：`"search.providers"` 登记于平台档案 `HOST_FEATURES`。Phase 1 仅内置插件使用，待生态示例齐备后再导出至 `@notnotype/nb-plugin-sdk`。
- 信任边界：搜索域运行在受信的项目实例内（[ADR 0022](../../adr/0022-extensible-platform-and-plugin-trust.md)），但宿主仍对超时、返回片段长度、字节预算、打开目标只读性与 `SearchExecutionContext` 受限视角执行强制边界保护。

## 验收与 Smoke

1. **千章三百万字长篇检索、十万处完整热力与取消让出**：Given 一部含 `1,000` 章、约 `300` 万汉字且嵌套多卷（含无文件空章与未编排废稿）的作品；When 检索双字人名、跨省略号/破折号宽容短语、引号内台词以及在全书出现 `100,000` 次的高频单字；Then 结果严格按 `binder.xml` 阅读序排列，未编排文稿不混入章节热力条，`100,000` 次高频词的 `distribution` 完整覆盖至第 `1,000` 章无假断档（超 `5,000` 处的单章标 `capped: true`），直跳第 `950` 章无需逐页翻取，中途触发 `AbortSignal` 可在分片边界即时中止。
2. **可见散文跨度、双射折叠与单段引号栈边界**：Given 章节含 YAML frontmatter、`[林白](project://林白.md)`、`![林白](assets/林白.png)`、跨粗体 `**苏**清寒`、变长 `……`/`...` 与 `——`/`--`、嵌套引号 `“他说『好』”`、书名号 `《林白传》` 以及某段漏打右引号 `“先走`；When 分别执行检索与生成替换计划；Then frontmatter 与链接/图片地址均不被误命中，跨粗体可被搜到但标为不可自动替换，漏右引号绝不污染下一自然段的引号内外判定，跨引号边界命中仅在 `"all"` 出现。
3. **本窗口整章脏稿零命中覆盖与多域隔离**：Given 第 12 章在磁盘含“青铜古印”、第 15 章不含，本窗口编辑器在未保存状态下删掉第 12 章的“青铜古印”并在第 15 章新写“青铜古印”，同时项目登记了 `canon.entities`（含多别名重叠词 `清寒师姐`/`苏清寒`/`清寒`）、`plot.beats`（含埋设与久未提及伏笔）及一个故意延迟超时的第 4 测试搜索域；When 执行全域检索；Then 第 12 章为 0 命中、第 15 章实时命中且标 `dirty: true`，别名扩展按最长优先不重叠计数且锁定只读，慢速第 4 域超时隔离不阻塞前三域返回，超大片段被宿主裁切且单帧恒 `≤ 384 KiB`。
4. **28 章替换故障矩阵、讲述错绑预检与超千章分组/部分撤回**：
   - Given 30 章命中“林”，作者豁免 2 章，将 28 章中的“林”替换为包含原词的“林先生”（含同段多处命中部分豁免、字面替换词 `$100 & $1`、保留 BOM 与 CRLF）；When 执行替换；Then 28 章字节精确符合预演（绝不二次膨胀、不解析 `$1`），2 章与账本分毫无动；
   - Given 第 13 个目标章在写入前或逐章提交途中发生并发基线冲突；Then 预检期冲突零文件写入，提交中途冲突立即停发（12 章已写、1 章冲突、15 章未尝试），重复同一 `requestId` 查询收据幂等不重放；若模拟某已写章未记入账本，报告如实标记 `revertibility: "partial"`；
   - Given 某章含 3 段相同原句“苏清寒拔剑”，世界讲述绑定 `nth: 2`，替换只改掉第 1 段该句；When `prepareReplace` 预检；Then 准确检出该讲述发生 `misbound`（漂移到原第 3 段）并列给作者；
   - Given 28 章替换落盘后，作者在第 1 章远隔数行处新写一段文字、在第 2 章同一行（或相邻行）追加手改；When 默认撤回该组；Then 返回 `blocked` 且 28 章均未改动；When 以 `skipConflicts: true` 撤回；Then 返回 `partial`，其余 27 章全部撤回（第 1 章远隔行新写文字完好保留）且第 2 章保留手改与未撤回账本状态；另对 `1,050` 章单组改动执行按 `groups` 撤回，一次成功不受 `1,000` 条 id 数组上限阻断。
5. **编辑器结构化命中定位与无框 `F3`/`Esc` 步进**：Given 通过检索结果打开某 Markdown 章节并携带 `reveal: {kind: "hit", ...}`；When 控件就绪；Then 选区精准落在该命中处并点亮查找装饰而不弹出右上角查找条；在正文按 `F3` / `Shift+F3` 顺滑跳至下一处/上一处，按 `Escape` 清除查找装饰。
6. **Phase 2 真机双栏浮窗、侧边分屏与安全替换撤回闭环**：Given 含多卷章节、连续断档、空章、设定别名与正文讲述的真实作品；When 在真实 Chrome 按 `Ctrl+Shift+F` 执行三域快查、切换平铺引号分段过滤、点击热力柱直跳目标章、勾选别名芯片、展开安全替换豁免单章并核对讲述影响预检、执行写入与一键按组撤回、关闭重开验证会话记忆并点击「在侧边展开对照页」；Then 磁盘落盘与撤回准确无误，设定日志零越权写入，侧边分屏页保留同一会话，亮暗双主题与 `600px` 窄屏均零控制台报错、零横向溢出。

Smoke：运行 `packages/neuro-book` 的 `plugins/search/` 合同与组件测试（含 1,000 章 300 万字基准测试、28 章替换与撤回故障矩阵、`SearchPanel.dom.test.ts`）、Lab 场景登记检查与 `e2e/search-book.e2e.ts`。

## 实现合同

- 公开入口：`nbook/plugins/search/shared/contracts`（`SEARCH_PROVIDERS_POINT`、`ON_SEARCH_PROVIDERS`、`SEARCH_OPEN_COMMAND`、`SEARCH_REPLACE_COMMAND`、`SEARCH_OPEN_PAGE_COMMAND`、`SEARCH_PAGE_ID`、`searchProjectContract`、`searchClientServiceKey`、`searchStateKey`）。
- owner 与依赖方向：owner 为 `nbook.search`；服务端只读 `nbook/shared/projects`、`nbook/plugins/workspace/shared/contracts`、`nbook/plugins/history/shared/contracts` 与 `nbook/plugins/canon/shared/contracts`，浏览器端经 `searchClientServiceKey` 与命令、工作台、编辑器服务协作，不跨插件导入内部实现。
- 内部不变量：
  1. 正文索引按 `manuscripts.binder/binder.xml` 权威顺序分片扫描，仅在可见散文跨度内匹配且双射折叠回原始偏移，frontmatter 与链接/图片地址绝不参与匹配或替换。
  2. 每客户端脏稿覆盖与替换计划均按 `clientId` 隔离并设有界上限，客户端释放时主动清理，且不向作品目录或 `.nbook/` 写入任何索引文件。
  3. `executeReplace` 始终先完成编辑器三遍脏稿结算并全量基线预检，所有正文写入均经 `WorkspaceFiles.group` 的条件写进入同一 `nbook.history` 操作分组，绝不修改 `.nbook/**` 或世界引擎日志。
  4. 搜索居中大浮窗与侧边对照页共享同一 `SearchController` 会话状态，命中设定名时只提供前往设定卡的提示与直达动作，绝不代写跨日志改名。

## 证据

- 批准依据：[NeuroBook 全书智能查找与替换系统](../../proposals/book-search-and-replace.md)
- 实现入口：[`packages/neuro-book/src/plugins/search/plugin.ts`](../../../packages/neuro-book/src/plugins/search/plugin.ts)、[`packages/neuro-book/src/plugins/search/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/search/backend/plugin.ts)、[`packages/neuro-book/src/plugins/search/web/plugin.ts`](../../../packages/neuro-book/src/plugins/search/web/plugin.ts)
- 合同测试：[`packages/neuro-book/src/plugins/search/prose-and-matching.test.ts`](../../../packages/neuro-book/src/plugins/search/prose-and-matching.test.ts)、[`packages/neuro-book/src/plugins/search/search-service.test.ts`](../../../packages/neuro-book/src/plugins/search/search-service.test.ts)、[`packages/neuro-book/src/plugins/search/replace-and-revert.test.ts`](../../../packages/neuro-book/src/plugins/search/replace-and-revert.test.ts)、[`packages/neuro-book/src/plugins/search/search-benchmark.test.ts`](../../../packages/neuro-book/src/plugins/search/search-benchmark.test.ts)、[`packages/neuro-book/src/plugins/search/locales.test.ts`](../../../packages/neuro-book/src/plugins/search/locales.test.ts)、[`packages/neuro-book/src/plugins/search/web/components/SearchPanel.dom.test.ts`](../../../packages/neuro-book/src/plugins/search/web/components/SearchPanel.dom.test.ts)
- Smoke：[`packages/neuro-book/e2e/search-book.e2e.ts`](../../../packages/neuro-book/e2e/search-book.e2e.ts)
