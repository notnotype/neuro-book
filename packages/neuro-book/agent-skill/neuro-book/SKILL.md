---
name: neuro-book
description: 通过命令行 nbook 读写 NeuroBook 里的长篇小说作品：设定、剧情、章节与写作工作区。用户提到 NeuroBook、nbook、小说、作品、设定、剧情、章节、写作工作区，或当前目录里有 .nbook/ 时使用。
---

# 用 nbook 操作 NeuroBook 作品

NeuroBook 是本地的长篇写作工作区。它在运行时，`nbook` 命令让你和它里面的 Agent 用同一套工具读写作品：设定（canon）、剧情变更、作品管理。章节正文是作品目录里的普通文件。

命令的完整写法见 [references/cli.md](references/cli.md)；工具有哪些、参数怎么写，一律以 `nbook tool list` 与 `nbook tool describe <工具>` 为准，这份 Skill 不抄清单。

## 开工前

1. `nbook status`：NeuroBook 有没有在运行。没有运行时，需要实例的命令会以码 `no-instance` 失败；请用户打开桌面版，或在另一个终端运行 `nbook start`，不要自行在后台拉起常驻的 `nbook start` 或擅自停止用户的实例（除非用户明确要求你用命令行启停，那时用配对的 `nbook start --no-open` / `nbook stop`，或带 `--watch-stdin` 绑定当前子进程寿命）。
2. `nbook context`：打印这个作品的目录、规则文件（地址、本机路径与内容）以及工作指引与写作指引，先读完再动手；它们是 NeuroBook 自己的 Agent 遵守的同一份约定。
3. 确定作品：在作品目录里工作（目录里有 `.nbook/`）时命令自动认出它；在别处，每条命令写 `--project <引用或目录>`。`nbook project list` 列出已登记的作品。

## 调用工具

```bash
nbook tool list                          # 能调的工具，带读写等级
nbook tool describe canon_read           # 说明、参数 schema 与调用示例
echo '{"key":"value"}' | nbook tool call canon_read --args-file -
```

- **参数一律用 `--args-file -` 从标准输入传。** Windows 的 PowerShell 与 cmd 会吞掉命令行里 JSON 的引号，写成 `{key:` 这样的形状，标准输入不受影响。PowerShell 里写成：

  ```powershell
  '{"key":"value"}' | nbook tool call canon_read --args-file -
  ```

- `canon_read` 只是举例，实际的工具名、参数从 `tool list`、`tool describe` 读，不凭记忆写。
- **写入前先读取**，拿到当前的版本或现状再写；写之前确认这就是用户要改的东西。
- 要结构化结果加 `--json`；结果里的 `callId` 是这次调用的号。

## 失败码与怎么办

| 码 | 意思 | 怎么办 |
|---|---|---|
| `unknown-outcome` | 没有拿到结果，不知道写入是否生效（链路断开、`--timeout` 到点都算） | **先读回确认**；确实没写进去才重试，重试带同一个 `--call-id <号>`，不会重复写入（`write`、`edit` 例外，见下一行） |
| `resend-refused` | `write`、`edit` 不能用同一个调用号再执行一次，这一次没有执行 | 先读回确认；确实没写进去就去掉 `--call-id`，当作新的调用再发 |
| `user-denied` | 用户在审批卡上拒绝了，回话里可能有用户的话 | 按用户的话改，不要换个写法再试同一件事 |
| `rule-denied` | 用户的权限规则不许 | 换个做法，或告诉用户是哪条规则 |
| `approval-expired` | 5 分钟没有人批准，没有执行 | 请用户打开 NeuroBook，再重新调用 |
| `exists` | 要建的东西已经有了 | 先读回现状，再决定改用更新还是换个名字 |
| `request-id-reused` | 同一个调用号带了和第一次不同的参数 | 先读回确认第一次写进了什么；要做不同的修改就换新的调用号（不带 `--call-id`） |
| `desktop-updating` | 桌面版正在安装更新 | 稍后重试 |
| `no-instance` | 没有运行的 NeuroBook | 请用户启动它（见开工前） |
| `invalid-arguments` | 参数不符合工具的 schema；需要作品的工具在没有绑定作品时也是这个码 | 回话里有出错的位置；对照 `tool describe` 改，没绑定作品就加 `--project` |
| `project-not-found` | 指明的作品找不到 | 先 `nbook project list` 看已登记的作品 |
| `external-disabled` | 用户在 NeuroBook 设置里关了外部调用 | 请用户在设置的权限分组里打开，不要绕开 |
| `usage`（退出码 2） | 命令行本身写错了 | 按提示改 |

写调用超过 `--timeout` 时也是 `unknown-outcome`：先读回再决定，不要直接再发一遍。

## 作品与文件

- 作品管理用 `nbook project`：`list`、`info`、`create <书名> [--parent <目录>]`（`--parent` 只收目录，建在当前目录下写 `./名字`，不收作品短名）、`add <目录>`。
- 正文可以用 `write`、`edit` 工具改（路径写 `project://…`，用户能在 NeuroBook 里看到改了什么再批准），也可以用你自己的文件工具直接改。作品的地址（`projects://<短名>/…`、`sessions://…`）用 `nbook path <地址>` 换成本机路径；`nbook docs [<地址>]` 读产品文档。
- 在内容文件夹或活页夹里增删、改名文件之后，跑 `nbook project check`；报出的问题里有可自动修的，再加 `--fix`（修完仍有 `error` 级问题时退出码是 1，要人看）。检查不要求 NeuroBook 在运行。

## 注意

- **写入要等用户在 NeuroBook 里批准**（用户也可以设成放行）：命令会停在那里，最长 5 分钟，不要当成卡住去中断；`--timeout` 别设得比它短。用户能批准不等于该改：改设定、建作品、改动已有内容之前，仍按用户的意思来，拿不准就先问。
- 不替用户装、卸、启用插件，也不改 NeuroBook 的设置。
- 看到 `version-differs` 警告说明命令行与运行中的 NeuroBook 版本不同，命令仍会执行；结果不对劲时请用户更新或重启 NeuroBook。
