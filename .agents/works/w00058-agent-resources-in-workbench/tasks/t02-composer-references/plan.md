# 计划：Composer 引用与拖入 Agent 的资源

## Context

t01 让 Agent 的资源（会话、Profile 笔记、临时文件）在资源管理器里看得到、编辑器里打得开。用户还没法在对话里指着这些文件说话：Composer 的 `@` 菜单只查作品（服务端 `find`，`project://`），从资源管理器把一行拖到输入框落到的是工作台“在编辑器里打开”的落点，资源管理器也没有“引用到对话”。

依据：[agent/conversation.md](../../../../../docs/specs/agent/conversation.md) 输出 28（`@` 引用）、58（打开消息里的文件）；[workspace/resources.md](../../../../../docs/specs/workspace/resources.md) 的“浏览器访问已注册的方案”；[workbench/files-explorer.md](../../../../../docs/specs/workbench/files-explorer.md) 的“拖到编辑区”与“挂载方案的根”。

开发者 2026-11-29 定（见 README 决定表）：

1. `@` 菜单在作品之外只加当前对话自己的：当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录；别的会话的文件从资源管理器拖进来。
2. 引用写全局地址（`sessions://<id>/home/plan.md`），fork、换 Profile 后仍指同一个文件，与拖进来的写法一致。
3. 从资源管理器拖进来的图片也是引用（链接），不复制成附件。
4. 资源管理器右键加“引用到对话”。

工作方式：主会话写业务代码与单测；e2e 交 Sonnet（测试分工见末节）；前端审查派 Sonnet，`find` 进挂载方案是服务端读路径、授权照旧，按普通后端派 Sonnet。

## 技术选型

无新的通用问题。拖放沿用 nb-layout 的落点种类（`defineDropKind`、`useDropTarget`、`dropTargetAt`），与资源树拖到编辑区同一套；查找沿用 `files-service.ts` 的扫描与排序。

## 关键设计

### `packages/neuro-book/src/plugins/files/`

- `shared/contracts.ts`：`schemesFilesContract` 加方法 `find {scheme, path, query, limit}`，输出同 `project://` 的 `FindResult`，`path` 是挂载点里的起点目录（`s1/home`），找不到挂载点为 `not-found`，方案不支持 `list` 为 `unsupported`。合同版本加 1。
- `backend/mounted.ts`：`find` 走 `#run` 的读授权，在起点目录下扫描；扫描与排序抽出 `files-service.ts` 现有的那份（`FIND_SCAN_LIMIT`、前缀优先、以 `.` 开头不进）共用，不另写一份。逐项按读授权过滤（与列出同样：受保护的路径不出现）。
- 门面 `FilesService` 加 `find(directory: string, query: string, options?: {limit?, signal?})`：`project://`、`user://` 走各自合同的 `find`（`user://` 合同已有），挂载方案走新方法；结果里的路径换成完整地址。

### `packages/neuro-book/src/plugins/agent/web/`

- `mentions.ts`：数据源从“项目的 `find`”改成一组来源：作品（绑定了作品时）、当前会话的 `home/`、当前 Profile 的笔记、当前会话的临时目录；后三者在会话还没建出来、Profile 还不知道时不查。各来源并行查，每个至多 8 条（作品 20 条），按来源的固定次序拼起来，条目的说明写来源与路径（“会话 · plan.md”），图标按文件类型。任何一个来源失败只少那一组，全部失败才显示失败。插入 `[名字](全局地址)`，链接编码沿用 `encodeFileTarget`。
- 挂载点名字的来源：当前会话 id 与 Profile 由宿主（`session-host.ts` 的 `sessionId`、`sessionProfile()`）交给 mentions，不在 mentions 里另读。
- 拖入落点：`workbench/shared/contracts.ts` 加落点种类 `WORKBENCH_REFERENCE_DROP`（`resolve(addresses)` 交回能不能落、拖影的字，`commit(addresses)`）。Agent 在三个对话位置的输入框外层登记它（`plugin.ts` 的 `focusable` 包裹改为带盒子的元素，或在 Composer 根上登记，实施时看哪个能拿到元素），`commit` 经宿主把每个地址写成引用插进输入框，插入点是光标处，没有焦点时在末尾。
- 资源树（`explorer/web/tree-drag.ts`）在树外先问 `WORKBENCH_REFERENCE_DROP`、再问 `WORKBENCH_FILE_DROP`：指针在输入框上时插引用，不在编辑区开文件。
- 命令 `nbook.agent.reference-files {addresses}`：插进当前对话（t01 的 `conversation-focus`）的输入框并把焦点给它；没有画着的对话时先揭示右栏的消息视图。经 `explorer.context` 贡献“引用到对话”（`context: "selection"`，只给文件与目录行，根与挂载点行没有）。

### 地址与显示

- 消息里的引用打开时走 t01 的输出 58（全局地址原样打开）；Markdown 分类走 markdown-dialect 输出 29（内置挂载方案归文件、显示成引用小块）。
- 引用一个目录时写目录的地址，模型自己列。

## Spec 与文档改动

- `agent/conversation.md`：输出 28 改写（来源、条数、写法、失败）；新增输出：拖入引用、命令 `reference-files`；“边界与兼容”加命令。
- `workspace/resources.md`：“浏览器访问已注册的方案”的方法表加 `find`。
- `workbench/files-explorer.md`：“拖到编辑区”旁加“拖到对话的输入框”；右键菜单的贡献项写进挂载方案的根一节。
- `workbench/views.md` 或 `ui/workbench-layout.md`：新落点种类与 `WORKBENCH_FILE_DROP` 的先后（实施时看哪份写了 `WORKBENCH_FILE_DROP`）。

## 切片

1. **挂载方案的 `find`**（files 合同、`mounted.ts`、门面）：真实服务端与真实目录测；单独提交。
2. **`@` 菜单的来源**（`mentions.ts`、宿主交当前会话与 Profile）：单测用真实服务端与本机端点；单独提交。
3. **拖入与右键引用**（落点种类、对话位置登记、资源树先问引用落点、命令与 `explorer.context` 贡献）：组件测试与真实控制器测；单独提交。
4. **Spec 晋升与收口**。

每片：`bun run test:affected --since master`；e2e 见“验证”。

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 挂载方案的 `find`：起点目录下按名字与路径找、前缀优先；受保护的不出现；没有的挂载点 `not-found` | `files/schemes-remote.test.ts` |
| `@` 列作品、当前会话、当前 Profile、临时目录的文件，插入全局地址；会话没建出来时只有作品；一个来源失败只少那一组 | `agent/mentions.test.ts`（或现有的 mentions 用例所在文件） |
| 从资源管理器拖一行到输入框：插入引用、不在编辑区开文件；拖到输入框以外照旧开文件 | `files-explorer.e2e.ts` |
| 右键“引用到对话”：插进当前对话的输入框并聚焦；没有画着的对话时先揭示消息视图 | 组件测试、`files-explorer.e2e.ts` |
| 发出去的消息里的引用点开在编辑区打开那个文件 | `agent-conversation.e2e.ts` |

## 验证

- 单测与合同测试：`bun run test:affected --since master`。
- e2e 合入前跑一次：`files-explorer.e2e.ts`、`agent-conversation.e2e.ts`，共 2 个文件；开工前在起点上各跑一遍记作基线（t01 收口时的基线：`files-explorer:245`、`:634`、`agent-conversation:546` 原有失败）。
- 交付前在开发服务上点一遍：`@` 选会话文件、从资源管理器拖一个会话文件进输入框、右键引用。
- 未验证边界：会话多、`home/` 很大时 `@` 的查找耗时（扫描上限沿用 5000 项）。

## 测试分工

第三片做完后派 Sonnet 写 e2e（自己的 worktree，只改 `e2e/` 与辅助函数）：

- `files-explorer.e2e.ts`：把会话文件的行拖到输入框（`[data-agent-composer]` 之类的现有定位，开工时核对），输入框里出现 `[名字](sessions://…)`，编辑区的标签数不变；拖到编辑区照旧打开；右键文件行“引用到对话”后输入框里出现引用、焦点在输入框。
- `agent-conversation.e2e.ts`：输入 `@`、键入会话文件名，菜单里有“会话 · <名字>”，选中后发出，消息里的引用点开在编辑区打开。

要新增的 `data-*`：落点反馈 `data-agent-reference-drop`（拖到输入框上方时输入框外框带它）。

## 不做与风险

- 不做 `bot://`（`nbook.bots` 还没注册 `bots://`）。
- 不把引用展开成内容、不复制成附件（决定 3）；模型看不到被引用的图片，要看图仍从系统拖入作附件。
- 别的会话的文件不进 `@`（决定 1）；从资源管理器拖或右键引用。
- 风险：Composer 在 nb-agent-ui 里，落点登记要拿到输入框的元素；若组件不暴露，要给 nb-agent-ui 加一个最小的接口（`expose` 根元素或 `dropTarget` 插槽），按 nb-agent-ui 的组件规范改并补它的 dom 测试。
