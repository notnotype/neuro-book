---
code: R9
title: 子代理、任务中心与 eval / ui 对象 API 参考
description: NeuroBook 子代理协作工具、任务中心（Job Center）、JS 代码执行内核（eval）以及界面感知引导对象（ui）的完整 API 与失败码参考。
section: reference
order: 9
stable: true
---

# 子代理、任务中心与 `eval` / `ui` 对象 API 参考

本页汇总 `nbook.agent` 的多代理协作、后台任务调度、JS 执行内核（`eval`）以及 `nbook.page-agent` 的界面引导对象（`ui`）的稳定接口合同。

---

## 一、子代理（Subagents）

子会话**不继承父会话对话历史**（仅接收 `prompt` 与 `initial`），建好时继承父会话当时的审批模式、只读状态与 Agent 模式；子会话审批、模式切换与 `questions: "user"` 提问一律交用户（自动冒泡至全部祖先会话停靠区，父 Agent 无权代批）。

### 1. 内置协作工具（均为 `effect: "read"`、`concurrency: "shared"`）

| 工具 ID | 模型名 | 参数 |
|---|---|---|
| `nbook.agent.spawn` | `agent_spawn` | `profile`, `prompt`, `name?`, `initial?`, `model?`（`role:<id>` 或模型 ID）, `effort?`, `questions?`（`"caller"` 缺省 \| `"user"`）, `outputSchema?`, `async?`, `timeout?`（1–7200 秒，缺省 1800） |
| `nbook.agent.send` | `agent_send` | `id`（子会话 ID）, `message?`（缺省为继续中断运行）, `queue?`（默认插话，`true` 排下一轮）, `async?`, `timeout?` |
| `nbook.agent.answer` | `agent_answer` | `id`（子会话 ID）, `question`（事项 ID）, `answer`（`{text, data?}`）, `async?`, `timeout?` |

### 2. 护栏设置与行为规则

| 设置项（仅用户层） | 缺省 | 范围 | 说明 |
|---|---:|---|---|
| `nbook.agent/subagentDepth` | `3` | `1–5` | 最大嵌套派发深度（根会话为 0） |
| `nbook.agent/subagentsPerSession` | `8` | `1–16` | 单会话直接派出的并发在跑子代理上限（前台、后台、`question` 均计） |

- **派发前置校验顺序**（首个失败即拒且不留子会话）：参数 schema → `profile-not-found` → 白名单 `profile-not-allowed` → `depth-limit` → 占会话/全局名额 `concurrency-limit` → `output-schema-fixed` → `initial-invalid` → `mode-unsupported` → `model-unavailable`。
- **前台等待返回条件**：运行结束（`completed`/`failed`/`aborted`/`interrupted`）、出现交给调用方的同步提问（`question`）、父会话缓冲区收到就绪插话（转后台返回 `running`）、或达到 `timeout`（转后台返回 `running`）。
- **中止语义**：中止父会话时，**连带中止其前台等待且由它启动的子代理**（以父会话身份停，`heldBy` 为父会话）；已带 `async: true` 或已转后台的不连带中止，须用 `kill`。
- **远程查询**：`nbook.agent/sessions` 提供 `tree({sessionId})`、`treeChanged`、`ancestors({sessionId})`（`ancestors` 的 `owner` 字段及 `pendingTimeoutMs` 继承在 Spec 中标为**规划中**）。

### 3. 子代理失败码

| 码 | 工具 | 含义 |
|---|---|---|
| `profile-not-found` / `profile-not-allowed` | `spawn` | Profile 不存在 / 不在父 Profile 白名单内 |
| `output-schema-fixed` / `initial-invalid` | `spawn` | Profile 已声明固定输出 schema / `initial` 不合 schema |
| `depth-limit` / `concurrency-limit` | `spawn` / `send` / `answer` | 超深度上限 / 超并发上限（`detail.scope`: `"session" \| "global"`） |
| `mode-unsupported` / `model-unavailable` | `spawn` / `send` / `answer` | 父会话非 `normal` 而子 Profile 无模式扩展 / 模型无法解析 |
| `not-owner` / `session-not-found` | `send` / `answer` | 非本会话派出的子会话（`fork` 父会话后不再拥有原子会话）/ 不存在 |
| `already-running` / `child-stopping` | `send` / `answer` | 无 `message` 时子会话仍在跑 / 子会话正在中止中 |
| `question-unknown` / `not-allowed` | `answer` | 事项不存在 / 审批、用户提问或模式切换只能由用户回答 |
| `unavailable` | 全部 | `nbook.agent` 正在停止 |

---

## 二、任务中心（Job Center）

统一管理所有子代理运行（`kind: "agent"`）、后台 `shell`（`kind: "shell"`）以及插件经 `AgentToolServices.jobs.begin(...)` 登记的长任务。

### 1. 工具与全局上限

| 工具 ID | 模型名 | 等级 / 并发 | 参数 |
|---|---|---|---|
| `nbook.agent.wait` | `wait` | `read` / `shared` | `jobs?`（任务 ID 数组）, `timeout?`（1–1800 秒，缺省 1800） |
| `nbook.agent.kill` | `kill` | `read` / `exclusive` | `job`（任务 ID） |
| `nbook.agent.jobs` | `jobs` | `read` / `shared` | 无 |

- **全局并发设置**：`nbook.agent/backgroundJobs`（用户层，缺省 **16**，范围 `1–32`），涵盖所有前台、后台与 `question` 状态任务。
- **保留上限与磁盘落点**：未取走的已结束后台任务单会话最多留 **32** 个、全局最多 **1024** 个。后台命令输出落盘于 `sessions://<会话>/home/jobs/<任务 id>/output.log`（上限 **64 MiB**，Agent 只读）及 `status.json`。
- **回执账本**：任务表驻内存（进程重启清空），未送达回执的任务记于 `<状态根>/agent/jobs/ledger.json`，重启后补发不带唤起的回执。
- **远程接口**：`jobs({sessionId})`、`jobsChanged`、`jobTail({sessionId, jobId, lines?})`（缺省 50，0–200 行，每行截 768 字节，重启后仍可读）、`jobStatuses({sessionId, jobIds})`（至多 100 个）、`killJob({sessionId, jobId})`（按用户身份停止）。
- **任务中心失败码**：`concurrency-limit`、`job-unknown`、`job-foreground`、`no-jobs`、`stop-failed`、`unavailable`、`invalid`（工具登记参数不合）。

---

## 三、`eval` 代码执行内核 API

工具 ID `nbook.agent.eval`，模型名 `eval`，等级 **`exec`**（`remember: false`，询问不可记住），并发 `exclusive`。

### 1. 参数表

| 参数 | 类型 | 必填 | 说明 |
|---|---|:---:|---|
| `code` | `string` | 是 | Bun JS 代码，支持顶层 `await`、`for await`、`return`（禁 TypeScript 与 `export`） |
| `title` | `string` | 否 | 界面卡片标题 |
| `timeout` | `integer` | 否 | 单元时限（1–3600 秒，缺省 **30**；等用户审批/提问/高亮期间**暂停计时**） |
| `reset` | `boolean` | 否 | 先重置内核再执行（为 `true` 时 `code` 可空） |

### 2. 代码环境全局 API

- `await tool.<名>(args)`：调用本会话可用工具（含特殊字符用 `tool["名"]`），默认参数 `{}`；声明了 `returns` 的工具返回校验后的结构化对象（如内置 `read`），否则返回结果文字。
- `await <对象>.<方法>(args)`：调用本会话至少绑定了一个方法的插件全局对象（文档位于 `docs://eval/<对象名>.md`）。
- `display({data, mime})`：输出图片（`data` 为 base64 或字节），与嵌套工具返回的图片合计单单元最多 **8 张**（缩放规则同 `read`）。
- `console.*`、`process.stdout.write`、`import` / `require`（相对路径与包名按工作目录解析）。
- **禁止在顶层声明的保留名**：`tool`、`display`、`console`、`require` 及当前会话的全局对象名（违反报 `code-error`）。
- **禁止嵌套调用的工具**：收尾工具、`eval` 自身、`agent_spawn`/`agent_send`/`agent_answer`、`switch_mode`（均报 `invoke-not-allowed`）；`shell` 传 `async: true` 报 `async-in-code`。

### 3. 内核寿命与自动重置条件

每个会话一个独立 Bun 子进程（进程组长），顶层 `var`/`let`/`const`/`class`/函数跨单元保留。以下任一情形触发重置（下次执行首行注明重置原因）：
- `reset: true`；单元超时或运行中止；内核进程意外退出；
- 上次调用后会话叶子移动（回退、切分支）；会话切换 Profile；工作目录或布局变量变化；
- 空闲超过 **30 分钟**；全服务端活跃内核超过 **8 个**时淘汰最久未用者；服务端重启或 `fork` 新会话。
- **会话关闭不重置内核**：关闭后继续保留直至 30 分钟空闲或被淘汰。

### 4. `ToolCallError` 与失败码

嵌套调用非 `ok` 时抛出 `ToolCallError`（含 `tool`、`status`、`code`、说明；若工具声明了 `errors[code]` 且 `details` 校验通过且 JSON ≤ **8 KB**，则附带 `details`）：

| 失败码 | 含义 |
|---|---|
| `code-error` | 语法错误、运行异常、`export`、重声明保留名、未捕获异步错误 |
| `timeout` / `aborted` | 单元超时 / 运行被停止（内核随之重置并清理全部子进程） |
| `kernel-unavailable` / `kernel-exited` | 内核无法启动 / 执行中意外退出 |
| `returns-mismatch` | 工具成功返回但 `details` 不符合其声明的 `returns` schema |
| `invoke-not-allowed` / `code-only` / `invoke-limit` / `parent-finished` / `async-in-code` | 嵌套调用被拒（抛 `ToolCallError`） |

---

## 四、`ui` 全局对象 API（`nbook.page-agent`）

`ui` 是 `defaultForAll` 的 `eval` 全局对象（后台会话、Bot 归属会话及它们派出的子会话**不可用**，`typeof ui === "undefined"`），仅读取窗口与高亮引导，**不代替用户点击或修改设置**。

### 1. 方法全表

| 方法 | 审批档 | 参数 | 返回与超时 |
|---|---|---|---|
| `ui.snapshot` | `read` | `scope?`（定位）, `includeText?`, `maxTokens?`（缺省 3000，上限 8000） | 窗口信息、缩进文本树、元素数组（上限 500 个，总文本 ≤ 64 KB）、`truncated`、`warnings`（超时 **3 秒**） |
| `ui.find` | `read` | `query`, `kind?`（`"setting" \| "section" \| "view" \| "command"`）, `limit?`（缺省 5，上限 20） | 按命令面板打分排序的界面目录与引导路径 `path`（每步含 `at` 与 `appears`，跳过已完成步骤；超时 **3 秒**） |
| `ui.screenshot` | `exec` | `of?`（定位） | 窗口信息、宽高 + JPEG 附图（长边 ≤ 1280px，≤ 512 KB；判定对象 `{kind: "screen", value: "window" \| "element"}`；超时 **15 秒**） |
| `ui.highlight` | `read` | `at`（定位）, `message`, `title?`, `side?`, `until`（`"click" \| "next"`）, `step?`, `total?`, `back?`, `dim?`, `timeout?`（1–3600 秒，缺省 **300**） | 先等目标出现（≤ 5 秒），装上高亮（超时 10 秒）后**暂停 `eval` 单元计时**等待用户，返回结局并撤掉高亮 |

### 2. 定位对象语法（`Locator`）

必须恰好给出**一种**主定位，外加可选修饰字段 `exact?: boolean`、`nth?: number`、`within?: Locator`（`within` 不可嵌套 `within`）：
- `{ref: string}`（当次页面加载的快照引用，如 `"a3.12"`）
- `{target: string, key?: string}`（控件 `data-nb-target` 与 `data-nb-key`）
- `{command: string}`（等同 `{target: "command", key: <命令 id>}`）
- `{role: string, name?: string}`
- `{text: string}`（默认不区分大小写、折叠空白的子串匹配）

### 3. 内置控件稳定名速查表

| 控件 | `target` | `key` |
|---|---|---|
| 视图/编辑区标题栏命令按钮 | `command` | 命令 ID |
| 活动栏项 | `workbench.activity` | 项 ID |
| 视图容器入口 | `workbench.container` | 容器 ID |
| 视图标题 / 叠放标签 | `workbench.view` | 视图 ID |
| 设置窗口层切换组 | `settings.layers` | （无；组内单选用 `within` 按角色/名字定位） |
| 设置窗口左栏节 | `settings.section` | 节 ID |
| 设置行 | `settings.row` | 设置键 |

### 4. `ui.highlight` 全部 11 种结局

| 结局 | 触发条件 |
|---|---|
| `clicked` | `until: "click"` 时用户点击或按 Enter/空格操作目标 |
| `next` / `back` | `until: "next"` 时用户点“下一步/完成”或“上一步”（需 `back: true`） |
| `asked` | 用户在说明框内提交提问（带 `question`，≤ 2000 字） |
| `missed` | `until: "click"` 时用户左键点击了目标/说明框/滚动条/模态遮罩之外的元素（带 `clicked`） |
| `dismissed` | 用户点“跳过引导” |
| `gone` / `replaced` | 目标消失 / 同窗口发起了新高亮 |
| `timeout` / `window-gone` / `cancelled` | 等待超时 / 窗口断开或刷新 / `eval` 被停止或单元超时 |

### 5. `ui` 选窗顺序与失败码

选窗顺序（仅在打开同作品的窗口中选；无作品会话仅选书架窗口）：① 2 分钟内上次用过且可见窗口 → ② 有焦点且可见窗口 → ③ 最近有用户输入的可见窗口 → ④ 均不可见时取最近输入窗口（此时 `screenshot`/`highlight` 报 `window-hidden`）。

| 失败码 | 含义 |
|---|---|
| `no-window` | 无符合条件的窗口，或窗口通道版本陈旧需刷新 |
| `window-hidden` | 选中窗口不可见（截图与高亮要求可见） |
| `window-gone` | 调用或等待期间窗口断开或刷新 |
| `window-unresponsive` | 窗口超时未响应或内容不合格 |
| `stale-ref` | 快照引用因刷新或元素身份变更失效（同层唯一同 `target`+`key` 时自动 `rebound`） |
| `ambiguous` | 定位命中多个且未指定 `nth`（`details` 含候选） |
| `not-found` | 未命中或等目标超 5 秒（`details` 含 `layers` 及可选 `covered: {layer}`） |
| `invalid-arguments` | 定位或参数写法非法 |

---

## 五、已知限制

- **无沙箱**：`eval` 代码以服务端进程权限运行，可读写磁盘、联网与启子进程，审批是唯一入口。
- **并发顺序与重启恢复**：同一回复内并发子代理工具不保证按序生效；进程重启后任务表与 `eval` 变量清空，后台子代理按 `interrupted` 收口，不会自动续跑；进程崩溃后后台子代理卡片在打开子会话前显示「状态未知」。
- **`ui` 截图与快照边界**：截图为按 DOM 重画的近似图（不叠引用编号、不进 iframe）；密码框值不输出；Agent 对话消息列表与 `data-nb-agent="skip"` 区域仅输出占位；`ui.find` 不收录右键/溢出菜单命令，折叠进“⋯”或未激活标签页中的按钮需先切入可见。
