# nbook 命令参考

全局选项：`--json`（结果是标准输出上的一个 JSON 对象，失败是 `{ok: false, code, message, …}`）、`--state-root <目录>`。退出码：0 成功，1 失败，2 命令行用法错误。

## 要运行中的 NeuroBook 的命令

这些命令共用三个选项：

- `--project <引用或目录>`：指明作品。不写时依次取环境变量 `NBOOK_PROJECT`、当前目录向上找到的 `.nbook/project.json`（作品要已登记）；都没有就不绑定作品。
- `--session <外部会话 id>`（或环境变量 `NBOOK_SESSION`）：沿用已有的外部会话；不写时命令自己建立或找回。同时给了 `--project` 且它不是会话绑定的那本作品时以 2 退出（`usage`），不会写进别的作品。
- `--client <名>`（或环境变量 `NBOOK_CLIENT`）：你是哪个客户端，用来区分外部会话。

| 命令 | 作用 |
|---|---|
| `nbook status` | NeuroBook 有没有在运行，版本、启动来源与地址；没有运行也以 0 退出（`running: false`） |
| `nbook stop [--yes]` | 有序停止状态根上运行的实例（仅在用户明确要求停止 CLI 服务时使用；有在跑的工作时无 `--yes` 以 2 退出、码 `confirmation-required`） |
| `nbook context` | 打印作品目录、规则文件（地址、本机路径与内容）与工作、写作指引；开工先读 |
| `nbook session` | 建立或找回外部会话，打印会话 id、作品与是否新建 |
| `nbook tool list [--group <组>]` | 能调用的工具，带读写等级与所属插件 |
| `nbook tool describe <工具>` | 工具的说明、参数 schema 与用 `--args-file -` 写的调用示例 |
| `nbook tool call <工具> [<JSON>] [--args-file <文件或 ->] [--call-id <号>] [--timeout <秒>]` | 调用工具；参数优先用 `--args-file -` |
| `nbook project list` | 已登记的作品 |
| `nbook project info <引用或目录>` | 一本作品的信息 |
| `nbook project create <书名> [--parent <目录>] [--description <文字>] [--color <颜色>]` | 建作品 |
| `nbook project add <目录>` | 把已有目录登记为作品 |
| `nbook path <地址>` | 把 `projects://…`、`sessions://…` 等资源地址换成本机文件路径 |
| `nbook docs [<地址>]` | 读 `docs://` 下的产品文档；不写地址时列目录 |

`tool call` 的工具名可以写完整 id、提供方给的名字（例如 `canon_read`）或对象方法（`canon.<方法>`）；`tool describe` 只认 `tool list` 里的名字与完整 id。

### tool call 的结果与重发

- 文本模式的标准输出是工具回话的文字；`--json` 的结果对象有 `ok`、`tool`、`status`、`code`、`text`、`details`、`effect`、`callId`、`session`、`project`。
- 没给 `--call-id` 时命令自己生成调用号。链路在结果之前意外断开时，命令用同一个调用号自动重发一次（写入按调用号去重，不会重复；`write`、`edit` 做不到去重，重发不执行，得 `resend-refused`）。
- `--timeout <秒>` 到点由命令取消调用、不重发，得到 `unknown-outcome` 与调用号：先读回确认，要再试带同一个 `--call-id`（`write`、`edit` 去掉它）。
- 写入可能要等用户在 NeuroBook 里批准，最长 5 分钟；2 秒没有结果时标准错误会提示。没批准时的码是 `user-denied`、`rule-denied`、`approval-expired`。
- 工具失败以 1 退出并带工具给的码；JSON 解析失败以 2 退出、码 `usage`。

## 不要运行中的 NeuroBook 的命令

| 命令 | 作用 |
|---|---|
| `nbook project check [<引用或目录>] [--fix]` | 检查作品的目录结构与内容文件；没有运行的 NeuroBook（或它不应答）时只跑内置检查项，结果里没有 `callId`、`session`。有 `error` 级问题时以 1 退出、码 `check-failed`。`--fix` 要 NeuroBook 在运行且作品已登记，修完仍剩 `error` 级问题时同样以 1 退出 |
| `nbook integrate <claude\|codex> [--dir <目录>] [--force]` | 把这份 Skill 装进 `~/.claude/skills/neuro-book` 或 `~/.agents/skills/neuro-book`（`--dir` 装到 `<目录>/neuro-book`） |
| `nbook start [--no-open] [--watch-stdin]` | 前台启动本地服务（已有实例时报告它并退出）；被父进程托管且希望随父进程结束自动停服时加 `--watch-stdin` |

## 常见失败码

`no-instance`、`agent-unavailable`、`instance-error`、`denied`、`instance-version-differs`、`unknown-outcome`、`desktop-updating`、`check-failed`、`skill-exists`（`integrate` 的目标已存在且内容不同，确认后加 `--force`）。工具自己的码（`invalid-arguments`、`project-not-found`、`exists`、`request-id-reused` 等）原样交出。
