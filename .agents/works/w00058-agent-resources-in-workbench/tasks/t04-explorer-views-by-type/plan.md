# 计划：侧栏“项目”按资源类型拆成四个视图

## 1. Context

开发者 2026-12-10 要求优化资源管理器：会话一次全列（至多 200）、表情出现两次、九个根挤在一棵树上。设计经两轮评审定稿，决定见 [Task README](README.md) 的“决定”1 到 8，原型在草稿 worktree `.worktree/w00058-t04-drafts` 的 `lab/web/drafts/w00058-t04/`（组件 `ProjectSidebarDraft`），评审板 [review](artifacts/review/index.html) v1、v2。

代码现状由只读调研核实（2026-12-10，Opus），要点：

- 一个插件往同一容器登记多个视图已经支持（`workbench.views` 多条同 `container`，按 `(order, id)` 排）；视图声明没有“缺省收起”“缺省高度”。老用户的布局按视图 id 记，读入时 `reconcileViews` 把新视图追加成容器的最后几个分节。
- 视图的切换动作（`toggled`）已有 `aria-pressed`，但按下后照样随鼠标隐去：悬停豁免只给框架按钮（`workbench/web/components/hover-actions.css`、views.md 输出 10）。
- 四个分区都收起时外壳已有垫底的分节（workbench-layout.md 输出 11），不用另做。
- 资源管理器从 `ExplorerSession`、控制器到命令都按单视图写；从“文件”拖进会话 `home/` 本来就被“不跨根、不跨挂载点”挡住，拆视图不新增跨视图搬运。
- 会话没有服务端分页与搜索：右栏用 `nbook.agent/sessions` 的 `list` 一次拉全量、前端过滤；`sessions://` 根不按作品过滤，截到 200 个。
- “开着的对话”只有三个位置（右栏、编辑区对话页、书房），各一个会话；`conversation-focus.ts` 只公开当前那个；公开状态不收列表。
- `skills://` 根条目没有来源，`stickers://` 的来源是中文显示字；根条目 Agent 与浏览器看到的是同一份。

## 2. 技术选型

无新增依赖。分页用不透明的键集游标（含后代的最近活动时间倒序、id 倒序），在 agent 后端常驻的会话索引上做；搜索与右栏一致，匹配标题与说明的子串、不分大小写；不引入全文检索。

## 3. 关键设计

第二稿：按 [设计审查](evidences/design-review-frontend.txt)（F1–F13）与 [服务端审查](evidences/design-review-backend.txt)（B1–B14）改写，处理见第 9 节。

### 3.1 工作台：视图声明、按下的动作、动态标题（`plugins/workbench/`、`nb-workbench-layout`）

- 视图声明加两个可选字段，只给内置视图（同 `replaces` 从 SDK 的 `view()` 里去掉）：`collapsed?: boolean`（文档里还没有这个视图的分节时，新建的分节收起）、`weight?: number`（`exclusiveMinimum: 0`、`maximum: 100`，缺省 1）。`defaultLayoutDoc` 按展开分节的 `weight` 比例分高度；`reconcileViews` 追加分节时写入声明的 `collapsed`，展开的新分节从前一个展开分节里按两者 `weight` 的比例取高度（老用户只有“文件”时，追加后文件与会话是 3 : 2）。布局模板只含旧单分节时走同一条追加路径。
- 视图动作里按下的切换按钮（`aria-pressed="true"`）一直显示，同组别的按钮照旧随鼠标显示：透明度从动作容器下放到每个按钮，框架按钮的规则不变。对所有视图生效。
- `ViewImplementation` 加可选的 `titleSuffix?(): Text | null`（响应式，同 `badge`），外壳追加在标题后、收起时也显示；会话视图在“全部”时给“（全部）”。

### 3.2 服务端：会话索引与分页（`plugins/agent/backend/`、`agent/shared/remote.ts`）

- 后端维护一份常驻的会话索引快照：启动扫描时建，之后由日志事件（改标题、归档、后台、活动）、分叉与新会话的首条日志增量更新；`list` 与新方法都从它出（`list` 的排序补 id 次级键）。预算：5000 个会话时 `page` 每批 50 毫秒以内（bun 测试量）。
- `nbook.agent/sessions` 加 `page`：输入 `{project?, query?, cursor?, limit?, ids?}`（`limit` 缺省 20、上限 50；`query`、`cursor` 有长度上限）；输出 `{items, nextCursor, total}`，条目同 `list` 的摘要并多 `hasTemps`。范围与右栏一致：当前作品（`project` 缺省为全部作品）、不含归档与后台、不含归属树、不含 `caller.kind === "session"` 的子会话；排序按自身与后代中最新的活动时间。`total` 是当前作品、当前查询下的命中数，每次调用重算、批与批之间可能变。给 `ids` 时按 id 取摘要，不受范围限制、不分页（“开着的”取标题与时间用）。失败码 `invalid-cursor`、`storage-failed`。
- 事件 `sessionsChanged`（无载荷，合并到每秒至多一次）：索引里有会话新增、改标题、归档、后台变化、活动时间变化时推。
- `sessions://`、`temps://` 给 Agent 的内容与 200 的上限不变。

### 3.3 服务端：参考资料的来源（`plugins/files/shared/`、`agent/backend/schemes.ts`、`stickers/backend/scheme.ts`）

- 虚拟根条目（`VirtualEntrySchema`）加只给浏览器的 `origin?: "builtin" | "plugin" | "user"`，`nbook.files/schemes` 升版本；`skills://`、`stickers://` 的根填它（表情按 `pack.source`，不按显示字）。Agent 看到的渲染不输出它（加用例守住）。
- 被过滤掉的用户来源条目，揭示与跟随遇到它们的地址时按 `user://skills/`、`user://stickers/` 下的对应位置揭示。

### 3.4 开着的对话（`plugins/agent/web/`、资源管理器的贡献点）

- `conversation-focus.ts` 对外给不可变的位置快照 `positions()`（最近获得焦点在前，没获得过焦点的按显示先后补在后面）；释放一个位置时只在它确实不再画着时才从 `recent` 抹掉（修先卸后挂的换手把当前位置换走的问题，审查 B11 已复现）。补“先卸后挂、先挂后卸、从未聚焦”三种次序的单测。
- `plugin.ts` 里一个 `computed` 产出 `openSessions: {sessionId, current}[]`（右栏、编辑区对话页、书房三个位置，按会话去重），公开状态 `focusedSession` 也从它派生，两处不会不一致。
- 资源管理器拥有新贡献点 `explorer.conversation-source`（每个插件至多一条）：形状 `{open: 响应式的 openSessions, page(input), changed(listener)}`。agent 在激活产出里贡献，停用时撤回；资源管理器没收到贡献时会话视图只有空态、没有“新对话”。打开会话、新对话走已有命令 `nbook.agent.focus-session`、`nbook.agent.new-session`（bot 会话的分流照旧）。依赖方向不变：资源管理器不依赖 agent。

### 3.5 资源管理器：视图是控制器的一等概念（`plugins/explorer/web/`）

- 登记四个视图，同在容器“项目”：`nbook.explorer`（文件，id 不改，`weight: 3`）、会话（`weight: 2`）、Agent 设定（`collapsed: true`）、参考资料（`collapsed: true`）；id 按 `VIEW_ID` 写法定，实现时核对不撞。
- 控制器按视图组织：每个视图声明它的行来源（文件：项目、用户资产；Agent 设定：Profile 笔记、Bot；参考资料：Skill、表情、文档，过滤 `origin: "user"`；会话：见 3.6）。`rowsOf(view)`、`key(view, …)`、点选、全选、范围选择、`createTarget`、`collapseAll` 都按视图取行集。选择全局一份但记着所在视图：在另一个视图点选先清掉旧选择；标题动作的可用性按“本视图的选择”算，选择不在本视图时按无选择（文件视图的缺省目标是项目根）。
- 意图归属：新建、改名、删除、展示名、粘贴等入口带视图 id（菜单、按键、带 `args: "instance"` 的标题动作带入；命令面板用“最近交互的视图”，初值是第一个可见视图，视图卸载时回落到下一个）。`editing`、`dialog`、`report`、`running`、`unknown`、`notice`、`focusRequest` 带 `owner`，只在 owner 视图里画；偏好读写失败的提示只在文件视图画。拖动的取消只在最后一个视图卸载时做。
- `ExplorerSession` 按视图 id 记多个实例；刷新等核对视图的命令核对意图所在的视图。树的可访问名称用视图标题。
- 行模型拆两个字段：`dir`（真实目录地址，给文件操作）与 `parent`（树上的上级行，给导航与动画）；动作目标读 `target`（会话行是它的 `home/`，其余等于地址）。
- 各视图的标题动作：

  | 视图 | 动作 |
  |---|---|
  | 文件 | 新建文件、新建文件夹、刷新、全部收起、显示清单文件（同现在，只作用于本视图） |
  | 会话 | 切换“全部”（按下态）、新对话、全部收起、显示会话日志（按下态） |
  | Agent 设定 | 刷新、全部收起 |
  | 参考资料 | 刷新、全部收起 |

- 偏好：新记录 `explorer.sessions-view`（用户作用域，`version: 1`，字段 `scope`、`showLog` 都有缺省），不动 `explorer.preferences`；两个开关各有公开状态键与命令。挂载方案的展开记录里会话地址按最近展开留 50 个。

### 3.6 会话视图（从草稿 `SessionsViewDraft` 起步）

- 行由控制器投影（菜单、拖放、打开、复制路径、跟随都找得到）：顶层是会话行 `sessions://<id>`，数据来自 3.4 的贡献（“开着的”用 `open` 加 `page({ids})` 取标题与时间；“全部”用 `page` 分批）。挂载点不再依赖 `sessions://` 根的展开与列出：对声明 `mounts` 的方案，会话视图行集里的挂载点直接可见、不被根列出修剪（审查 F1 的探针已证实旧规则下会被修剪）；订阅与列出只对行集里展开的会话开。
- 展开会话：子行是 `home/` 的内容（`dir` 是 `…/home`），有临时文件（`hasTemps`）时末尾一个“临时文件”行（地址 `temps://<id>`，`parent` 是会话行）；“显示会话日志”开着时 `session.jsonl` 排在最后，调淡只读。会话行的新建、粘贴、落点都是 `home/`；“临时文件”行与里面的条目照 `temps://` 的权限；当前圆点只画在会话行。
- “全部”的状态机：

  | 状态 | 进入 | 离开 |
  |---|---|---|
  | 空闲 | 视图第一次可见、切到“全部” | 发首批 |
  | 取批中（带代次） | 首批、下一批、刷新 | 到达：追加并按 id 合并；内容未溢出且还有下一批时接着取 |
  | 失败待重试 | 请求失败 | 0.6、1.2 秒后自动重试两次；仍失败停在“失败”，手动重试或离底 72 像素后再滚到离底 48 像素内重来 |
  | 到底 | `nextCursor` 为空 | 刷新 |

  同一时刻至多一个在途请求；搜索词（防抖 250 毫秒）、范围、作品变化时代次加一，旧请求与重试计时器作废，从第一批重来。收到 `changed` 或视图重新可见时，按已加载的批数从头重取并按 id 合并，保留展开与滚动位置。视图收起时暂停计时器，展开补一次。切换“开着的 / 全部”保留搜索词与已加载的批次。底栏固定一行高，转圈、进度、失败三态同高。
- 失败显示（决定 6）：弱化字加文字按钮“重试”，下一批在底栏、首次与搜索在列表区居中；`role="alert"`，恢复用 `role="status"`；不抢焦点。
- 空态：开着的为空：“新对话”“查看全部”；全部为空：“新对话”；搜索没结果：“清除搜索”。没有贡献时只有空态句子。
- 跟随：当前会话在“开着的”里总排第一（重排时放移动动画），跟随就展开它并滚进视野；在“全部”里只在它已在已加载的批次里时滚进视野。
- 行尾：相对时间（按分钟走的时钟，可注入）、圆点（当前：强调色；“全部”里开着的：淡色）；搜索命中字浅底标出；会话图标。
- `nb-tree` 的 `VirtualTree` 加滚动位置事件（离底距离），同名 `.md` 与 `ui/virtual-tree.md` 一起改；`ExplorerTree`、`ExplorerRow` 补行尾元数据、命中标出、会话图标、圆点的三态，同名 `.md` 一起改。

## 4. Spec 与文档改动

- `docs/specs/workbench/files-explorer.md`：“挂载方案的根”改写为“四个视图”：各视图的根与标题动作、会话视图（开着的、全部、分批、搜索、失败与重试、空态、展开结构、会话日志开关）、参考资料不列用户来源、当前对话与跟随在新结构下的规则、选择与意图归属、测试可观察属性。
- `docs/specs/workbench/views.md`：声明字段 `collapsed`、`weight`（只给内置视图）；`titleSuffix`；输出 10 改为“按下的切换按钮一直显示，同组其余照旧”；改正“视图容器未实现”的过时说法。
- `docs/specs/ui/workbench-layout.md`：内置侧栏分节的说法改成现状；追加分节按 `weight` 分高度。
- `docs/specs/ui/virtual-tree.md`：滚动位置事件。
- `docs/specs/agent/sessions.md`：会话索引、`page`、`sessionsChanged`。
- `docs/specs/workspace/resources.md`：虚拟根条目的 `origin` 与合同版本。
- `docs/specs/agent/conversation.md`：开着的对话（位置、顺序、与 `focusedSession` 同源）与 `explorer.conversation-source` 的贡献。
- 应用 `CHANGELOG.md` [Unreleased]。

## 5. 切片

1. 工作台（3.1）：声明字段、追加分节的比例、按下的按钮常显、`titleSuffix`。
2. 服务端会话索引与 `page`、`sessionsChanged`（3.2）。
3. `origin` 与合同版本（3.3）。
4. 开着的对话与贡献点（3.4）。
5. 资源管理器按视图组织（3.5）：先迁移 e2e 辅助函数（按视图找树、各视图的动作数）。这一片里会话视图是过渡实现：沿用现有 `sessions://` 与 `temps://` 两个根的整棵树放进会话视图，第一段 e2e 全绿地验证拆分。
6. 会话视图（3.6）：`VirtualTree` 的滚动事件、行模型扩展、状态机、换掉过渡实现。
7. Spec 晋升、CHANGELOG、收口验证与实现审查。

e2e 按“测试与业务并行”交 Sonnet 子代理：切片 5 前写第一段（拆分、参考资料不重复、老布局追加三个分节、选择互斥、命令按视图），切片 6 前写第二段（会话视图）。`data-*` 约定在切片 5 开工前写进本文件的“测试分工”。`files-explorer.e2e.ts` 的“Agent 的资源”组按视图分三处改写。

### 测试分工

主会话写业务代码与 bun、组件测试；浏览器测试交 Sonnet 子代理，两边照下面的约定。

| 对象 | 约定 |
|---|---|
| 视图 id 与标题 | `nbook.explorer`（文件 / Files）、`nbook.explorer.sessions`（会话 / Sessions）、`nbook.explorer.agent`（Agent 设定 / Agent setup）、`nbook.explorer.reference`（参考资料 / References） |
| 视图根元素 | `[data-explorer-view="files|sessions|agent|reference"]`；分节头沿用工作台的 `[data-panel-tab="view:<视图 id>"]` |
| 行 | 沿用 `[data-explorer-row="<地址>"]`、`aria-selected` |
| 缺省 | 文件、会话展开（高度 3 : 2），Agent 设定、参考资料收起；收起的视图展开后才加载 |
| 归属 | 文件：`project://`、`user://`；会话：按会话起名的挂载方案（`sessions://`、`temps://`）；Agent 设定：Profile 笔记、Bot；参考资料：Skill、表情、文档，不列用户来源（`skills://user.*`、`stickers://user.*`） |
| 标题动作 | 文件：新建文件、新建文件夹、刷新、全部收起、显示清单文件；其余三个：刷新、全部收起（第 6 片会话视图改成：全部、新对话、全部收起、显示会话日志） |

第 5 片里会话视图是过渡实现：两个根的整棵树，行与现在相同。

第 6 片的会话视图（替换过渡实现）：

| 对象 | 约定 |
|---|---|
| 视图根 | `[data-explorer-view="sessions"]`，另带 `data-session-scope="open|all"` |
| 标题动作 | 命令 `nbook.files.toggle-all-sessions`（名“查看全部会话”，按下即“全部”）、`nbook.files.new-conversation`（“新对话”）、`nbook.files.collapse-all`（“全部收起”）、`nbook.files.toggle-session-log`（“显示会话日志”，按下态）；“全部”时分节标题写“会话（全部）” |
| 行 | 会话 `[data-explorer-row="sessions://<id>"]`；它下面是 `sessions://<id>/home/…` 的内容（`home` 自己不成行），有临时文件时末尾“临时文件”行 `temps://<id>`，开着会话日志时最后是 `sessions://<id>/session.jsonl` |
| 行尾 | 相对时间 `[data-explorer-meta]`；当前会话 `[data-explorer-current]`；“全部”里开着但不是当前的 `[data-explorer-open]` |
| 搜索与底栏 | 输入框在 `[data-session-search]` 里；底栏 `[data-session-footer="loading|error|progress|done"]`，文字“已显示 X / Y”“已显示全部 N 个会话” |
| 失败与空态 | `[data-session-error="initial|search|more"]`；`[data-session-empty="open|all|search"]`（文字“没有开着的对话”“还没有会话”“没有匹配的会话”） |
| 按钮 | `[data-session-action="new|view-all|clear-search|retry"]` |

## 6. 验收映射

Spec 条目在左，覆盖它的测试在右。`views`、`sessions`、`explorer` 指 `e2e/files-explorer-views.e2e.ts`、`files-explorer-sessions.e2e.ts`、`files-explorer.e2e.ts`；其余是 `src/plugins/` 下的 bun 与组件测试。

| Spec | 覆盖 |
|---|---|
| `files-explorer` 验收 31–33（会话下直接列 `home/`、订阅与撤订阅、挂载点失败重试） | `explorer/mounted.test.ts`；`explorer` 的“Agent 的资源”组 |
| 验收 34、35（右键与拖放的结构保护） | `explorer/mounted.test.ts`；`explorer` 的“结构保护”；`sessions` 的“会话行代表它的 home/” |
| 验收 36（跟随当前对话） | `explorer/mounted.test.ts`；`explorer` 的“当前对话与跟随”；`sessions` 的“开着的” |
| 验收 37（刷新恢复展开） | `explorer/session.test.ts` |
| 验收 38（Bot 根） | `explorer` 的“Bot 根”；`explorer/mounted.test.ts` |
| 验收 39（老布局追加三个分节） | `views` 的“打开作品”“老布局”；`workbench/web/state/default-tree.test.ts` |
| 验收 40（四个视图的选择、键盘、命令） | `views`；`explorer/mounted.test.ts` |
| 验收 41–43（“全部”分批、展开与日志开关、失败与重试） | `sessions`；`explorer/web/sessions/session-list.test.ts`；`explorer/web/components/SessionsFrame.dom.test.ts` |
| `agent/sessions` 输出 34、35（分页、变化通知、开着的对话） | `agent/session-pages.test.ts`、`agent/backend/session-catalog.test.ts`、`agent/conversation-focus.test.ts` |
| `workbench/views` 输出 10（按下的按钮常显）、17（标题后的文字） | `sessions` 的“按下的查看全部会话”“缺省只列开着的对话”；`e2e/lab-workbench-surface.e2e.ts` |
| 标题只差一个按钮时不收进“⋯” | `ui/menus/title-actions.test.ts`；`views` 的“打开作品” |
| `workbench/views` 输出 26、`ui/workbench-layout` 输出 1、4（缺省收起与权重、第三方插件的两个字段忽略） | `workbench/web/state/default-tree.test.ts`、`workbench/web/views/registry.test.ts`；`views` 的“打开作品”“老布局” |
| `ui/virtual-tree` 输出 13（离底距离，量到尺寸前不发） | `sessions` 的“超过一批”“一直滚能取到底”“首次加载失败”“下一批加载失败”（要真实布局，组件测试量不到） |
| `agent/conversation` 输出 72（开着的对话与来源） | `agent/conversation-focus.test.ts`；`sessions` 的“开着的”“会话行右键打开对话” |
| `workspace/resources` 的 `origin`（浏览器看得到、Agent 读根的文字里没有） | `agent/resources.test.ts`、`stickers/stickers.test.ts`；`explorer/mounted.test.ts` 的参考资料一条。旧版本合同的 `version-changed` 是远程层的通用机制，不另写 |
| `harness/session` 输出 19（打开时补写的 `profileChanged` 不算活动） | `nb-harness` 的 `kernel/session/session.test.ts` |

缺口：“会话来源撤回后视图回到空态”只覆盖到来源为空时的列表与组件两层（`session-list.test.ts`、`SessionsFrame.dom.test.ts`），贡献点接收方 `explorer/web/conversation-sources.ts` 没有单独的用例。

## 7. 验证

- 每片：受影响的 bun 测试与组件测试、三处 typecheck。
- 收口：`test:affected --since master`；e2e 只跑 `files-explorer`、`agent-conversation`、`workbench-containers`、`workbench-shell`、`workbench-side-rail`（超过的写理由；引用 `nbook.explorer` 的其它 e2e 先读一遍是否假设侧栏只有一个分节）；开发服务上把主路径点一遍（切换、搜索、滚动加载、断网模拟失败与重试、展开会话、新建文件落进 `home/`、跟随）。

## 8. 不做与风险

- 不做跨视图拖动与跨根搬运（原本就不支持）。右栏会话列表不改。
- 风险：控制器按视图重组是最大的一片，牵动命令、焦点、对话框；会话索引常驻改了 `list` 的数据来源，要守住与现在一致的结果。

## 9. 设计审查的处理

两位 Sonnet 审查者（前端 13 条：阻断 2、重要 10、建议 1；服务端 14 条：重要 11、建议 3），逐条核实全部成立，已改进上文：

- F1 会话行依赖 `sessions://` 根的列出与修剪 → 3.6 挂载点直接可见、只订阅行集里的。F3、F4、F2 → 3.5 视图是控制器的一等概念、意图带视图、界面状态带 owner。F5、F6、F11 → 3.5 行模型 `dir`、`parent`、`target`，3.6 行由控制器投影。F7 → 新偏好记录。F8 → 3.6 状态机。F9、B8 → 3.1 `titleSuffix`、3.6 行尾。F10 → 切片 5 的过渡实现与 e2e 分段。F12 → 只订阅行集里的、展开记录留 50 个。F13 → 当前排第一保留（决定 2），重排放移动动画；开着的至多三个，跳动有限。
- B1 → 常驻索引与耗时预算。B2 → 游标、`total`、`sessionsChanged`、失败码。B3 → 范围补 `caller.kind`、排序含后代、搜索含说明，与右栏一致。B4 → `page({ids})`。B5 → 打开与新建走已有命令。B6 → 追加分节按 `weight` 比例取高度，验收三种起点。B7 → 透明度下放到按钮。B9 → 升合同版本。B10 → 改为资源管理器的贡献点，依赖方向不变。B11 → 同源 `computed` 与位置快照，修换手问题。B12 → `hasTemps`，不再订阅 `temps://` 根。B13 → 第 6 节。B14 → 字段只给内置视图、取值范围。
- 偏离决定 2 的一处：开着的对话含书房（第三个位置，调研时才知道）；书房也是画着的对话，计入。
