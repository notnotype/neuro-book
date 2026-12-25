---
code: R7
title: Agent 内置工具全表
description: NeuroBook nbook.agent 贡献的 10 个内置工具参数、并发与权限等级、截断与产物规则、审批预览及完整失败码参考。
section: reference
order: 7
stable: true
---

# Agent 内置工具全表

所有内置工具均由 `nbook.agent` 经 `agent.tools` 贡献，读写统一使用资源地址（支持单数与全局写法），文件写入自动归属当前会话、附带本次调用条目 ID 并组成操作分组。工具结果中，**主项目文件统一回显为 `project://<路径>`**，其余为全局地址。

---

## 一、内置工具总览表

| 工具 ID | 模型线名 | 审批等级 | 并发 | 参数签名 |
|---|---|---|---|---|
| `nbook.agent.read` | `read` | `read` | `shared` | `path`, `offset?`（≥1 整数）, `limit?`（1–2000 整数） |
| `nbook.agent.write` | `write` | `write` | `exclusive` | `path`, `content` |
| `nbook.agent.edit` | `edit` | `write` | `exclusive` | hashline：`customFormat`（Lark 语法） |
| `nbook.agent.edit-replace` | `edit` | `write` | `exclusive` | `path`, `old_string`, `new_string`, `replace_all?` |
| `nbook.agent.grep` | `grep` | `read` | `shared` | `pattern`, `path?`, `glob?`, `ignoreCase?`, `context?`（0–10）, `limit?`（1–500，缺省 100） |
| `nbook.agent.glob` | `glob` | `read` | `shared` | `pattern`, `path?`, `limit?`（1–1000，缺省 200） |
| `nbook.agent.shell` | `shell` | `exec`（恒为执行） | `exclusive` | `command`, `timeout?`（1–3600 秒，缺省 300）, `cwd?`, `async?` |
| `nbook.agent.switch-mode` | `switch_mode` | `read`（工具内直问用户） | `exclusive` | `mode`（`"normal" \| "discuss" \| "plan"`） |
| `nbook.agent.ask` | `ask` | `read` | `exclusive` | `questions`（1–4 题：每题 `question`, `header?`, `options` 2–4 项含 `label`/`description?`, `multiSelect?`）, `async?` |
| `nbook.agent.ask-form` | `ask` | `read` | `exclusive` | 同 `ask`，每题额外支持 `form?`（受 Agent 表单策略约束的 JSON Schema）, `async?` |

> [!NOTE] 同名二选一规则
> - `edit`（hashline）与 `edit-replace` 模型名均为 `edit`，单个 Profile 只绑一条（主创默认绑 `edit-replace`）。
> - `ask` 与 `ask-form` 模型名均为 `ask`，单个 Profile 只绑一条（主创默认绑 `ask-form`）。

---

## 二、逐工具精确行为与上限

> [!NOTE] 路径参数也收本机绝对路径
> `read`、`write`、`edit`、`grep`、`glob` 的路径除了资源地址，还收这台电脑上的绝对路径（`/home/me/notes.md`、`C:\\Users\\me\\notes.md`）。指向已登记作品的绝对路径等同于它的作品地址；作品的 `.nbook/` 控制目录用哪种写法都改不了（`protected-path`）。

### 1. `read`

| 读取目标 | 上限与返回规则 |
|---|---|
| **文本文件** | 单次至多 **2000 行 / 50 KB**；单行超过 **2000 字符**截断并标出。返回 `[地址#标记]` 头 + 带行号正文；超过 **4 MiB** 的文件不生成行锚标记（提示改用 replace、`write` 或 `shell`） |
| **目录 / 虚拟根** | 列一层，至多 **500 项** |
| **图片** | 按文件头识别 `png` / `jpeg` / `gif` / `webp`；原图超 **20 MB** 报 `too-large`。满足「最长边 ≤ 1568px、最短边 ≥ 200px、≤ 125 KiB、非动图」原样返回；否则等比缩放至 `[200, 1568]` 并在 PNG/JPEG/WebP 中取最小（含透明通道不用 JPEG，动图仅取首帧），超 **500 KiB** 逐级降质缩图 |
| **其他二进制** | 返回 `not-text`（不读 PDF 等需转换格式） |
| **符号链接** | 读跟随链接；指向根外按目标读，指向受保护位置被拒 |
| **`eval` 嵌套调用结构化返回值（`returns`）** | 文本：`{kind: "text", address, content, from, to, total, more, next, clipped}`（`content` 为无行号原文，>4 MiB 时 `total: null`）；目录：`{kind: "directory", address, entries, more}`；图片：`{kind: "image", address, mime, width, height}` |

### 2. `write`

- 目标不存在则自动创建（含上级目录），存在则**整份覆盖，不核对基线**。
- 返回 `[地址#标记]` 与行数（写完可直接用 hashline 续改）；结果的 `details.files` 记录 `[{address, status: "written"}]`。
- 上级路径是文件时返回 `not-a-directory`，无写权限返回 `permission-denied`。

### 3. `edit` / `edit-replace`

- 目标必须是**已存在且合法的资源地址**或本机绝对路径（相对路径、未登记方案或含删除/移动操作整次拒绝，不读不写；目标不存在报 `not-found`）。
- 文件超过 **32 MB** 报 `too-large`。
- 写回时核对本次调用内读到的基线，并发冲突返回 `conflict` 不覆盖；行锚快照在会话内存内共享，服务端重启或工具释放后失效需重新 `read`。
- **多文件非原子**：中途失败不回滚已写入文件，结果列出每个文件的地址、状态与失败码。

### 4. `grep` 与 `glob`

| 维度 | `grep` | `glob` |
|---|---|---|
| 默认搜索根 `path` | `shell` 工作目录（有主项目为 `project://`，否则 `session://`） | 同左 |
| 搜索根类型 | 目录或文件（可为符号链接）；虚拟根报 `unsupported-capability` | **必须为目录**（否则 `not-a-directory`）；虚拟根报 `unsupported-capability` |
| 过滤与链接 | 搜隐藏文件、按 `.gitignore` 过滤；不进入子目录链接；跳过受保护/不露出文件（如 `.nbook/`、`index.json`、`blobs/`） | 同左 |
| 模式引擎 | `pi-natives` 正则（非法模式不报错，退回字面搜或零条） | glob 通配 |
| 预算与超时 | 单行 ≤ 500 字符，结果 ≤ **50 KB**，超时 **30 秒**（超时交回已有结果并标“不完整”） | 候选 ≤ **5000**（截断标“不完整”），超时 **5 秒**（报 `timeout`） |

### 5. `shell`

| 规则项 | 规格 |
|---|---|
| 审批等级 | **恒为 `exec`**，不判断命令是否只读（已删除 `readOnlyCommands`） |
| 工作目录 | `cwd` 指定的资源地址或本机绝对路径；不写时有主项目为 `project://` 真实路径；无主项目为 `session://` 真实路径（首次用时建好） |
| 环境变量 | 继承服务端进程环境，并注入 `NBOOK_PROJECT`（无主项目时不设）与 `NBOOK_SESSION`（真实路径） |
| 地址替换 | 执行前把命令中直接写出的已登记方案/单数地址替换为真实路径（不碰 `https://` 与未登记方案）；虚拟根或无法解析时执行前报错且不执行命令；heredoc、变量拼接、命令替换内不保证替换 |
| 输出窗口与全文 | 总量 ≤ 50 KB、≤ 2000 行且无 >768 字节行时返回全文；否则截留头尾各 ≤ 20 KB / 500 行（单行 >768 字节截断），并在 `session://artifacts/` 保存完整输出（单个上限 **64 MiB**，保存失败不影响命令结果） |
| 后台模式（`async: true`） | 立即登记任务中心并返回任务 ID 与只读输出文件 `sessions://<会话>/home/jobs/<任务 id>/output.log`（上限 64 MiB）及结束后的 `status.json`；不写 `timeout` 则不限时；父会话中止不影响它；**在 `eval` 嵌套调用中传 `async: true` 直接报 `async-in-code`** |
| 自动转后台 | 模型直接调用且不在子代理会话的前台 `shell`，超过设置 `nbook.agent/shellAutoBackground`（用户层，缺省 **60 秒**，范围 `0–3600`，`0` 关闭）自动转入任务中心（保留原超时与全部已有输出，`details.autoBackground: true`）；名额满或 `timeout` 不大于门槛时留在前台 |

### 6. `ask` / `ask-form` 与 `switch_mode`

- **`ask` / `ask-form`**：经内核提问通道挂起等待回答（每题自动附带“其它”选项）；回答须符合 `{answers: [{selected: string[], other?: string, form?: unknown}]}`（仅 `questions: "caller"` 时父会话可纯文字回答）。传 `async: true` 立即返回并将后续回答作为新输入送入缓冲区。后台会话调用报 `ask-unavailable`。
- **`switch_mode`**：`effect` 为 `read` 但不走普通审批，直接经提问通道请用户确认（`yolo` 与放行规则无法跳过，拒绝规则可禁用）。退出 `plan` 模式时读取 `session://plan.md`（不存在或超 **256 KB** 则失败不打扰用户），用户批准后一次原子更新 Agent 模式与审批模式。

---

## 三、只读审批预览（`approvalPreview`）

仅 `write`、`edit`、`edit-replace` 提供只读试算预览（不写盘、不激活提供方，按会话资源权限读）：

| 分组结果 | 含义 |
|---|---|
| `diff` | 给出 `{before, after}` 改动对比 |
| `too-large` | 单个文件超过 **256 KiB**；`edit` 原文件超限时跳过试算，同次调用其余文件报 `failed`（`preview-skipped`） |
| `failed` | 试算失败（如引用前置寄存器导致无预览时码为 `edit-no-preview`） |

---

## 四、失败码全表

除原样透传资源视图与文件服务失败码（`not-found`、`permission-denied`、`conflict`、`too-large`、`no-project`、`no-owner-root`、`unknown-outcome` 等）外，内置工具特有失败码如下：

| 失败码（`details.code`） | 触发工具 | 含义 |
|---|---|---|
| `not-text` | `read` | 目标为不支持的二进制文件 |
| `edit-<errorKind>` | `edit` / `edit-replace` | 编辑引擎失败（如 `edit-no_match`、`edit-unseen_lines`），按返回文字修正或重新 `read` |
| `unsupported-capability` | `grep` / `glob` / `shell` | 对虚拟根执行搜索或 `shell` |
| `exit-nonzero` | `shell` | 命令退出码非 0 |
| `timeout` | `shell` / `glob` | 命令超时或 `glob` 超 5 秒期限 |
| `cancelled` | 全部 | 工具调用被中止 |
| `async-in-code` | `shell` | 在 `eval` 嵌套调用中传入 `async: true` |
| `ask-invalid-answer` | `ask` / `ask-form` | 回答结构不符合问题声明或表单 schema |
| `ask-form-invalid` | `ask-form` | `form` JSON Schema 不符合 Agent 表单策略 |
| `ask-unavailable` | `ask` / `ask-form` / `switch_mode` | 后台会话无人可答 |
| `ask-declined` | `ask` / `ask-form` | 用户拒绝、中断或中止回答 |
| `ask-expired`（规划中） | `ask` / `ask-form` | 会话等待用户期限到期未获回答 |

---

## 五、已知限制

- **`shell` 安全边界**：`shell` 直接以服务端进程权限运行、继承全部环境变量，可绕过只读模式、读写任意路径与密钥；其写入在文件系统中仅计为 `external` 外部改动，无会话来源与分组。
- **链接竞态与平台验证**：路径定位与实际读取之间链接被并发替换不设防护；Windows 上的 `shell` 尚未完成验证。
- **跨文件系统自动转后台（规划中）**：前台 `shell` 超时自动转后台时，暂存文件跨文件系统改名失败的拷贝兜底与 `shell-auto-background-failed` 诊断在 Spec 中标注为规划中。
