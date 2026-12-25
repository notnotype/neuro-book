---
code: R1
title: 资源寻址协议完整参考：URI Schemes
description: NeuroBook 统一资源寻址（方案://路径）语法规则、Agent 单数地址改写、全部全局与挂载方案权限矩阵及完整失败码参考。
section: reference
order: 1
stable: true
---

# 资源寻址协议完整参考（URI Schemes）

NeuroBook 的资源统一以 `方案://路径` 寻址，由内置插件 `nbook.files` 按方案分派，不向浏览器暴露服务端磁盘绝对路径（用户自登记的作品目录路径除外）。Agent 的文件工具另外还收本机绝对路径，见 [内置工具参考](/reference/builtin-tools)。

---

## 一、地址语法硬约束

| 规则项 | 约束 |
|---|---|
| 格式 | `<scheme>://<path>`；方案根本身为空路径（如 `projects://`、`sessions://`） |
| 路径分隔符 | 仅允许 `/`；**禁止**反斜杠 `\` |
| 禁止路径段 | 空段（`a//b`）、`.`、`..`、NUL 字符；第一段不得为盘符形式（如 `C:`、`C:notes.md`） |
| 长度上限 | 编码后 **≤ 4096 字节** |
| Windows 宿主附加限制 | 拒绝含 `:` 的路径段（NTFS 备用数据流）、UNC 路径与 Windows 设备名 |
| 校验时机 | 单数地址先校验路径合法性再拼接，**不做 `.` / `..` 规约**；非法路径直接返回 `invalid-address` |

---

## 二、单数地址改写表（仅 Agent 会话有效）

文件服务本身不识别 Agent 的单数地址（浏览器的 `project://` 除外）。`nbook.agent` 在会话资源视图（`SessionResources`）中先将单数地址改写为全局地址，再交由文件服务执行。

:::widget{name="UriRewriteSimulator" presets="project,projects,session,bot"}
- **输入区**：选择会话类型（绑定作品的普通会话 / 无作品会话 / Bot 主对话 / 子代理会话），输入单数或短名地址（如 `project://第1章.md`、`session://plan.md`、`session://Attachments/a.png`、`bot://memory/note.md`、`bot://persona.md`）。
- **输出区**：实时展示改写后的全局地址、是否属于会话自有目录（`own` 免问写入）、以及 `ask` 模式下的写入结果与失败码。
:::

<!-- ai-fallback:start -->
> **互动演示等价表：Agent 单数地址改写与权限判定示例（写操作结果按 `ask` 模式）**
>
> | 会话上下文 | 输入地址 | 改写后的全局地址 | 是否自有目录（`own`） | 写操作结果（`ask` 模式） |
> |---|---|---|---|---|
> | 绑定作品 p1（短名 xingxia） | `project://第1章.md` | `projects://p1/第1章.md` | 否 | 询问审批 |
> | 绑定作品 p1（短名 xingxia） | `projects://xingxia/第1章.md` | `projects://p1/第1章.md` | 否 | 询问审批（与 `project://` 等价） |
> | 无主项目会话 | `project://第1章.md` | 改写失败：`no-project` | 否 | 失败（`no-project`） |
> | 绑定作品 p1（短名 xingxia） | `session://plan.md` | `sessions://s1/home/plan.md` | **是** | 免问放行（`own`） |
> | 绑定作品 p1（短名 xingxia） | `session://Attachments/a.txt` | `sessions://s1/home/Attachments/a.txt` | **否**（宿主子目录不分大小写） | 执行被拒（`permission-denied`） |
> | Bot lyra 主对话 | `bot://memory/a.md` | `bots://lyra/memory/a.md` | **是**（`memory/` 已在） | 免问放行（`own`） |
> | Bot lyra 主对话 | `bot://persona.md` | `bots://lyra/persona.md` | **否**（`except: ["persona.md"]`） | 询问审批 |
> | Bot lyra 派出的子代理 | `bot://memory/a.md` | 改写失败：`no-owner-root` | 否 | 失败（`no-owner-root`） |
>
> 小组件也接受自己输入的地址，按同一套规则算：`project://…` 改写成 `projects://<主项目 id>/…`，无主项目报 `no-project`；`projects://<短名>/…` 的短名换成作品 id；`session://…` 改写成 `sessions://<会话 id>/home/…`，`attachments/`、`artifacts/`、`jobs/` 三个宿主子目录（不分大小写）不算自有、写入被拒，其余算自有、免问放行；`bot://…` 只在 Bot 主对话里改写成 `bots://<bot id>/…`（子代理报 `no-owner-root`），`memory/` 下算自有，`persona.md` 例外要询问审批。别的方案不在这个演示里。
<!-- ai-fallback:end -->

### 完整单数地址改写规则

| 单数地址 | 改写后的全局地址 | 适用条件与特殊规则 |
|---|---|---|
| `project://<路径>` | `projects://<主项目 id>/<路径>` | 会话须有主项目；无主项目报 `no-project`。工具结果里的主项目地址回显为 `project://<路径>` |
| `projects://<主项目短名>/<路径>` | `projects://<主项目 id>/<路径>` | 仅当会话有主项目且第一段与主项目当前短名精确相等（区分大小写、不解码）时改写；其他作品短名原样通过 |
| `session://<路径>` | `sessions://<当前会话 id>/home/<路径>` | 属于自有目录；但 `attachments/`、`artifacts/`、`jobs/` 三个宿主写入子目录除外（**不分大小写**，且拦截 Windows 8.3 短名/尾随点空格/含 `:` 别名） |
| `profile://<路径>` | `profiles://<当前 Profile>/<路径>` | 跨项目持久笔记；会话切换 Profile 后随之指向新 Profile |
| `tmp://<路径>` | `temps://<当前会话 id>/<路径>` | 属于自有目录；按状态根隔离在系统临时目录下 |
| `bot://<路径>` | `bots://<bot id>/<路径>` | 经贡献点 `agent.ownerRoots` 登记（仅收内置插件）；仅归属 `nbook.bots` 的 Bot 主对话可用，`fork` 与子会话无归属，报 `no-owner-root`。属于自有根，但 `persona.md` 列在 `except` 中 |

> [!NOTE] Agent 列出 `projects://` 根的展示差异
> 经会话资源视图列出或读取 `projects://` 根时，主项目条目地址显示为 `project://`，其余作品显示为 `projects://<短名>`，**所有条目均不暴露项目 ID**；文件服务原生虚拟根与浏览器视角仍保持原样。

---

## 三、全局与挂载方案权限矩阵

| 方案 | 提供者 | 根含义 / 磁盘落点 | Agent 权限 | 浏览器权限（`nbook.files/schemes` 或合同） |
|---|---|---|---|---|
| `project://` | `nbook.files`（项目实例） | 客户端窗口绑定的作品目录 | （经单数改写到 `projects://`） | 完整读写与文件/内容文件夹/活页夹操作；绑定代次结束即失效 |
| `projects://` | `nbook.files`（服务端） | 已登记作品列表 → `<项目 id 或短名>/...` | 可读写（写走审批规则，`.nbook/` 受保护） | 仅服务端插件经写入接口访问（跨项目自动取租约） |
| `user://` | `nbook.files`（服务端） | `<状态根>/user/` | 可读写（写走审批规则） | 完整读写与文件操作 |
| `sessions://` | `nbook.agent`（挂载，`agent` 组） | 最近 200 个非后台会话（Agent 读根时父/子/兄弟置顶）→ `<会话 id>`（仅露 `session.jsonl` 与 `home/`） | 所有会话可读；**仅自己 `home/` 可写**，`attachments/`、`artifacts/`、`jobs/` 与 `session.jsonl` 只读 | 可读写任意会话 `home/`（含三宿主子目录）；`session.jsonl` 只读；挂载点与 `home/` 受结构性保护 |
| `profiles://` | `nbook.agent`（挂载，`agent` 组） | `<Profile key>` → `<状态根>/agent/profiles/<key>/` | 全部可读；仅当前 Profile 可写 | 可读写；挂载点受结构性保护 |
| `temps://` | `nbook.agent`（挂载，`agent` 组） | `<会话 id>` → 系统临时目录下本状态根分区 | 全部可读；仅自己可写 | 可读写；挂载点受结构性保护 |
| `bots://` | `nbook.bots`（挂载，`agent` 组） | `<bot id>` → `<状态根>/bots/<bot id>/` | 全部可读；**仅该 Bot 主对话（会话 id `bot-<bot id>`）**可写 `persona.md` 与 `memory/`，头像等报 `permission-denied`，`.created.json` 报 `protected-path` | 可读写 `persona.md` 与 `memory/`；头像只读（须经「Bot」设置页）；`.created.json` 报 `protected-path`；挂载点受结构性保护 |
| `docs://` | `nbook.agent`（挂载，`reference` 组） | `builtin/`（含 `builtin/sdk/`）、`agent/`、`eval/`（按会话生效工具集动态生成 `<对象名>.md`） | **只读**（写报 `permission-denied`） | **只读** |
| `skills://` | `nbook.agent`（挂载，`reference` 组） | `<Skill id>` → 内置/插件/用户 Skill 目录 | **只读**（可读、列、取真实路径） | **只读** |
| `stickers://` | `nbook.stickers`（挂载，`reference` 组） | 表情包资源目录 | **只读** | 按表情包管理规则 |

---

## 四、提供者能力矩阵与浏览器字节路由

### 提供者类型能力差异

| 操作 | 真实目录型提供者 | 虚拟提供者 | 挂载方案（经写入接口） | 挂载方案（经浏览器 `nbook.files/schemes`） |
|---|---|---|---|---|
| `read` | 字节 + 基线（≤ 32 MB） | 实体文本呈现 | 支持（读虚拟根得文字） | 支持（读文本 + 基线） |
| `write` / `stage` | 原子替换 + 来源 + 记账 | 仅专用结构化工具 | 支持（首次写按需建目录） | 支持按基线保存 |
| `list` | 一层目录（不读内容与 frontmatter） | 提供者枚举 | 支持（根为虚拟列表） | 支持（虚拟根可带 `origin`） |
| `glob` / `grep` | 由 Agent 工具在 `readPath` 上运行 | `unsupported-capability` | 挂载点内支持；方案根不支持 | 提供 `find({scheme, path, query, limit?})`（至多 100 项，扫描上限 5000） |
| 改名/移动/复制/删除 | 支持 | 不支持 | 不经写入接口（`unsupported-capability`） | 仅声明写能力的方案支持；移动/复制限同一挂载点内 |
| 真实路径（`readPath` / `realPath`） | 支持（供 `shell` 用） | `unsupported-capability` | 挂载点支持（按需建目录）；方案根不支持 | `realPath` 不建目录，未建时返回 `not-found` |

- **挂载方案浏览器字节地址**：`GET` / `HEAD /api/nbook.files/raw/scheme/<方案>/<路径…>`（只读，带 `Content-Security-Policy: sandbox`、`nosniff`、ETag；跨站请求返回 `403 cross-site`；受保护/不存在/未建挂载点返回 `404`）。
- **挂载点生命周期**：首次请求或订阅跟踪时打开；无在途请求与订阅且空闲 **5 分钟**后自动关闭；同时打开超过 **64** 个时优先回收空闲挂载点。
- **结构性保护**：挂载点本身、声明的随建子目录（如 `sessions://` 的 `home/`）与监视子目录禁止改名、移动、删除或被同名项占用（不分大小写，含符号链接），违规一律返回 `permission-denied`。

---

## 五、写入来源归属表

调用方不得在业务参数中自报来源（否则按输入不合法拒绝），来源完全由内核签发的调用方身份决定：

| 调用方 | 记录的写入来源 |
|---|---|
| 浏览器 / TUI 窗口插件 | `{kind: "user", plugin}` |
| 服务端 / 项目实例插件 | `{kind: "system", plugin}` |
| 服务端 `nbook.agent` 代表某会话写入 | `{kind: "agent", session, entry?}`（`entry` 为工具调用或嵌套调用条目 ID） |
| 文件监视发现的外部修改（含 `shell` 绕过写入） | `{kind: "external"}` |

---

## 六、完整失败码参考表

| 失败码 | 含义 | 建议处置 |
|---|---|---|
| `invalid-address` | 地址格式非法、含禁止路径段、超 4096 字节或 Windows 非法段 | 修正地址 |
| `unknown-scheme` | 方案未注册或提供方已撤回 | 不重试 |
| `no-project` | 无主项目会话使用了 `project://` | 改用全局地址或其他方案 |
| `no-owner-root` | 会话无对应归属插件却使用了归属单数地址（如非 Bot 主对话用 `bot://`） | 改用全局地址（如 `bots://<id>/...`） |
| `root-gone` | 方案根被移走、删除或替换为其他目录 | 提示用户，不自动改投他根 |
| `outside-root` | 解析符号链接后落到方案根外，或跨挂载点移动/复制 | 修正目标路径，不重试 |
| `protected-path` | 命中受保护控制目录或隐藏文件（如 `.nbook/`、会话目录 `home/` 外、`.created.json`） | 不重试 |
| `permission-denied` | 操作系统拒绝、方案只读、Agent 无写权限或命中结构性保护 | 不重试（挂载方案拒绝时可附中文原因） |
| `not-found` | 资源不存在、悬空符号链接或不存在的挂载点 | 重新列出 |
| `not-a-file` / `not-a-directory` | 目标类型不符 | 重新列出 |
| `not-text` | 非合法 UTF-8 文本（如 `update` 或文本编辑器打开二进制文件） | 改用二进制接口或说明不支持 |
| `too-large` | 超过读取或正文上限（写入接口 `read` 上限 32 MB） | 改用 `readPath` 或拒绝打开 |
| `conflict` | 条件保存基线不符（结果带当前基线），或文件操作目标已存在 | 重读处理冲突或换名 |
| `into-itself` | 移动或复制到自身或其后代目录 | 更换目标 |
| `source-changed` | 文件操作源与冻结时身份不符（被替换或移走） | 重新选择 |
| `unsupported` | 文件系统不支持排他改名/跨设备移动，或调用方案不支持的方法 | 不重试 |
| `unsupported-capability` | 方案或位置未声明该能力（如虚拟根取真实路径、挂载方案调清单方法） | 不重试 |
| `invalid-order` | 内容文件夹清单排序参数缺项或重复 | 重新列出 |
| `busy` | 文件操作锁被占用未能取得 | 稍后重试 |
| `io-failed` | 底层读写错误 | 可重试 |
| `cancelled` | `signal` 在提交前触发，暂存文件已丢弃 | 不重试 |
| `project-unavailable` | `projects://` 无法取得目标作品租约或作品登记表损坏 | 检查作品状态与登记表 |

---

## 七、规划中能力与已知限制

- **第三方插件注册自定义方案（规划中）**：`files.schemes` 贡献点目前仅接受内置插件注册，第三方插件公开面将随剧情插件的 `plot://` 一并开放；`history://`、`mcp://` 不在本协议范围内。
- **`shell` 不受文件服务授权约束**：授权仅在文件服务入口与落点执行，`shell` 直接操作磁盘真实路径，可绕过方案权限并产生 `external` 来源变动。
- **并发链接替换竞态**：落点授权校验通过后、内核实际创建目录或落盘前，若本机其他进程并发替换中间目录为符号链接，不在防护范围内。
- **临时目录清理时机**：`temps://` 仅在服务端**启动时**清理已删除或已归档会话的临时目录，运行期归档不会立即删除。
- **挂载点等待期间的外部建目录**：浏览器订阅尚未创建的挂载点时，若目录由 `shell` 或外部程序建出，不会唤醒订阅，需等待经文件服务的写入或重新订阅。
- **旧消息单数地址改写**：不含 `details.files` 的旧消息或正文中的 `profile://` 由浏览器按会话**当前** Profile 改写；换过 Profile 或 `fork` 后可能指向新位置。
