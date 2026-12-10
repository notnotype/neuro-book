# 计划：侧栏“项目”按资源类型拆成四个视图

## 1. Context

开发者 2026-12-10 要求优化资源管理器：会话一次全列（至多 200）、表情出现两次、九个根挤在一棵树上。设计经两轮评审定稿，决定见 [Task README](README.md) 的“决定”1 到 6，原型在草稿 worktree `.worktree/w00058-t04-drafts` 的 `lab/web/drafts/w00058-t04/`（组件 `ProjectSidebarDraft`），评审板 [review](artifacts/review/index.html) v1、v2。

代码现状由只读调研核实（2026-12-10，Opus），要点：

- 一个插件往同一容器登记多个视图已经支持（`workbench.views` 多条同 `container`，按 `(order, id)` 排）；视图声明没有“缺省收起”“缺省高度”。老用户的布局按视图 id 记，读入时 `reconcileViews` 把新视图追加成容器的最后几个分节。
- 视图的切换动作（`toggled`）已有 `aria-pressed`，但按下后照样随鼠标隐去：悬停豁免只给框架按钮（`workbench/web/components/hover-actions.css`、views.md 输出 10）。
- 四个分区都收起时外壳已有垫底的分节（workbench-layout.md 输出 11），不用另做。
- 资源管理器从 `ExplorerSession`、控制器到命令都按单视图写；从“文件”拖进会话 `home/` 本来就被“不跨根、不跨挂载点”挡住，拆视图不新增跨视图搬运。
- 会话没有服务端分页与搜索：右栏用 `nbook.agent/sessions` 的 `list` 一次拉全量、前端过滤；`sessions://` 根不按作品过滤，截到 200 个。
- “开着的对话”只有三个位置（右栏、编辑区对话页、书房），各一个会话；`conversation-focus.ts` 只公开当前那个；公开状态不收列表。
- `skills://` 根条目没有来源，`stickers://` 的来源是中文显示字；根条目 Agent 与浏览器看到的是同一份。

## 2. 技术选型

无新增依赖。分页用游标（会话的最近使用时间加 id），搜索按标题子串（不分大小写），都在 agent 后端内存里的会话索引上做；不引入全文检索。

## 3. 关键设计

### 3.1 工作台：视图声明与按下的动作（`plugins/workbench/`、`nb-workbench-layout`）

- 视图声明加两个可选字段：`collapsed?: boolean`（第一次出现时收起）、`weight?: number`（同一容器里展开分节分高度的比例，缺省 1）。`defaultLayoutDoc` 与 `reconcileViews` 新建分节时用它们；已存在的分节不动（用户拖过、收起过的照旧）。
- 视图动作里按下的切换按钮（`aria-pressed="true"`）不随鼠标隐去，与框架按钮同一条豁免；对所有视图生效（例如“显示清单文件”开着时也一直显示）。

### 3.2 服务端（`plugins/agent/backend/`、`plugins/files/shared/`、`plugins/stickers/backend/`）

- `nbook.agent/sessions` 加 `page`：输入 `{project, query?, cursor?, limit}`（`limit` 上限 50），输出 `{items, nextCursor, total}`；条目形状同 `list` 的会话摘要。范围与右栏列表一致：当前作品、不含归档与后台、不含挂在别的会话下的子会话；按最近使用倒序。`list` 不变。
- 虚拟根的条目（`VirtualEntrySchema`）加只给浏览器的 `origin?: "builtin" | "plugin" | "user"`；`skills://`、`stickers://` 的根填它。Agent 看到的渲染不输出这个字段（核对渲染函数并加用例守住）。
- `sessions://`、`temps://` 给 Agent 的内容与 200 的上限不变。

### 3.3 Agent 前端：开着的对话（`plugins/agent/web/`）

- `conversation-focus.ts` 的 `shown` 与 `recent` 改成响应式，加 `open()`：还画着的位置按最近获得焦点排。
- agent 浏览器入口提供服务 `nbook.agent/conversations`（浏览器内），给 `open: ReadonlyArray<{sessionId, current}>`（按会话去重）、`page(query, cursor)`（转 3.2 的 RPC）、`openSession(id)`（在右栏打开）、`newSession()`；资源管理器以可选依赖取它，没有 agent 时会话视图显示空态、没有“新对话”。

### 3.4 资源管理器拆成四个视图（`plugins/explorer/web/`）

- 登记四个视图，同在容器“项目”：`nbook.explorer`（文件，id 不改，老布局不用迁移，`weight: 3`）、`nbook.explorer-sessions`（会话，`weight: 2`）、`nbook.explorer-agent`（Agent 设定，`collapsed: true`）、`nbook.explorer-reference`（参考资料，`collapsed: true`）。确切 id 按 `VIEW_ID` 写法定，实现时核对与已有视图不撞。
- 共享一个控制器：展开、选择、剪贴板、拖动、编辑、对话框、跟随仍是一份；每个视图一份投影（只取自己的根），树的可访问名称用视图标题。选择全局一份：在另一个视图里点选即换掉选择。`ExplorerSession` 的 `view` 改成按视图 id 记多个实例，命令按“焦点所在的视图”判可见。
- 文件视图：项目、用户资产两个根，标题动作照旧。Agent 设定：Profile 笔记、Bot 两个根。参考资料：Skill、表情、文档三个根，过滤掉 `origin: "user"` 的条目。不再有组间分隔线（`data-explorer-group` 去掉）。
- 偏好：挂载方案的展开记录照旧一条；新增会话视图的“开着的 / 全部”与“显示会话日志”两个开关，存法同“显示清单文件”。

### 3.5 会话视图（`plugins/explorer/web/`，组件新写，从草稿 `SessionsViewDraft` 起步）

- 顶层行来自 3.3 的服务：“开着的”是 `open`；“全部”是 `page` 分批（每批 20，离底 48 像素加载下一批，离开 72 像素后再次触底才再触发），搜索框常驻、输入防抖后从第一批重来。顶层行是 `sessions://<id>`，行尾相对时间与圆点（当前：强调色；“全部”里开着的：淡色）。
- 展开会话：直接列出 `home/` 的内容（会话行代表 `home/`：新建、粘贴落进 `home/`），有临时文件时末尾一个“临时文件”子节点（地址 `temps://<id>`，订阅与列出照现在的挂载点）；`session.jsonl` 只在“显示会话日志”开着时列出，调淡只读。
- 失败：首次、搜索、下一批都先自动重试两次（间隔 0.6、1.2 秒），底栏或列表区转圈；仍失败显示一行弱化字加文字按钮“重试”，`role="alert"`；成功 `role="status"`。不加行、已有的行不动。
- 空态：开着的为空：“新对话”“查看全部”；全部为空：“新对话”；搜索没结果：“清除搜索”。
- 跟随当前对话：当前会话在“开着的”里总排第一，跟随就展开它并滚进视野；在“全部”里只在它已在已加载的批次里时滚进视野，不切回“开着的”、不多加载。
- `ExplorerTree` 补三处（同名 `.md` 一起改）：`parentOf` 可由调用方给（`temps://<id>` 挂到会话下）；行尾元数据（相对时间）；滚到底的事件（`nb-tree` 的 `VirtualTree` 若做不到，在 nb-tree 加，另开它所属 Work 的 Task 时先问）。

## 4. Spec 与文档改动

- `docs/specs/workbench/files-explorer.md`：“挂载方案的根”改写为“四个视图”：各视图的根、会话视图（开着的、全部、分批、搜索、失败与重试、空态、展开结构、会话日志开关）、参考资料不列用户来源、当前对话与跟随在新结构下的规则、测试可观察属性。
- `docs/specs/workbench/views.md`：声明字段 `collapsed`、`weight`；输出 10 补“按下的切换动作一直显示”；改正“视图容器未实现”的过时说法。
- `docs/specs/ui/workbench-layout.md`：内置侧栏分节的说法改成现状。
- `docs/specs/agent/sessions.md`：`page` 的输入、输出、范围与游标语义。
- `docs/specs/workspace/resources.md`：虚拟根条目的 `origin` 字段（只给浏览器）。
- `docs/specs/agent/conversation.md`：浏览器服务 `nbook.agent/conversations`（开着的对话清单）。
- 应用 `CHANGELOG.md` [Unreleased]。

## 5. 切片

1. 工作台声明字段与按下动作常显（3.1），单测加 `workbench-containers` 相关 e2e。
2. 服务端 `page` 与 `origin`（3.2），bun 测试走真实服务端。
3. 开着的对话服务（3.3），`conversation-focus.test.ts` 扩展。
4. 资源管理器拆四视图（3.4），先迁移 e2e 辅助函数（`tree` 按名称“文件”找树、`explorerHead` 要 5 个动作这些假设）。
5. 会话视图（3.5）与 `ExplorerTree` 的三处扩展。
6. Spec 晋升、CHANGELOG、收口验证与实现审查。

e2e 按“测试与业务并行”交 Sonnet 子代理：切片 4 前写第一段（四视图结构、参考资料不重复、老布局追加三个分节），切片 5 前写第二段（会话视图）。`data-*` 约定在切片 4 开工前写进本文件的“测试分工”。

## 6. 验收映射

Spec 条目编号在第 4 节改动写完后补到这里，每条对到测试。

## 7. 验证

- 每片：受影响的 bun 测试与组件测试、三处 typecheck。
- 收口：`test:affected --since master`；e2e 只跑 `files-explorer`、`agent-conversation`、`workbench-containers`、`workbench-shell`、`workbench-side-rail`（超过的写理由）；开发服务上把主路径点一遍（切换、搜索、滚动加载、失败重试用断网模拟、展开会话、新建文件落进 `home/`、跟随）。
- 未验证边界：会话数上千时的分页性能只用生成的样本测。

## 8. 不做与风险

- 不做跨视图拖动与跨根搬运（原本就不支持）。
- 右栏会话列表不改。
- 风险：控制器从单视图改多视图牵动命令可见性与焦点，是本 Task 最大的一片；按下动作常显改了所有视图的行为。
