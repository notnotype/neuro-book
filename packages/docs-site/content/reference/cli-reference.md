---
code: R11
title: nbook 与 nbooke 命令行参考
description: NeuroBook 应用命令行 nbook（服务、插件、市场、作品、外部工具、系统服务）与插件作者脚手架 nbooke 的完整子命令、选项、退出码与失败码参考。
section: reference
order: 11
stable: true
---

# `nbook` 与 `nbooke` 命令行参考

NeuroBook 提供两个独立命令行工具，均运行在 **Bun** 上：
- **`nbook`**：随 `@notnotype/neuro-book` 发布（桌面版可通过设置「在终端里使用 nbook」安装），用于启动服务、离线管理插件与市场、管理作品以及供外部 Agent 调用工具。
- **`nbooke`**：随 `@notnotype/nb-plugin-sdk` 发布，用于插件作者创建脚手架、构建、热开发、打包与市场索引签名。

---

## 第一部分：`nbook` 应用命令行

### 1. 全局选项与状态根解析

全局选项可写在子命令前后：`--state-root <目录>`、`--json`、`-h, --help`、`-v, --version`。

状态根优先级：**`--state-root`**（传空串报用法错误，不回落）> **`NBOOK_STATE_ROOT`** > 平台缺省目录：

| 平台 | 缺省状态根 |
|---|---|
| Linux | `$XDG_DATA_HOME/neuro-book`（未设或非绝对路径时 `~/.local/share/neuro-book`） |
| macOS | `~/Library/Application Support/NeuroBook` |
| Windows | `%LOCALAPPDATA%\NeuroBook`（无 `LOCALAPPDATA` 时 `~\AppData\Local\NeuroBook`） |

### 2. 子命令全表

#### 服务与实例控制

| 命令 | 选项 | 行为 |
|---|---|---|
| `nbook [start]` | `--port <0-65535>`、`--rpc-port <0-65535>`、`--no-open`、`--safe-mode` | 前台启动并由父进程托管服务端（支持界面“立即重启”）；已有同版本实例时直接报告并打开浏览器。仅指定 `--port` 时 RPC 端口自动为 `port + 1`（`0` 同为 `0`）。SSH 会话或无图形桌面时自动跳过开浏览器并提示端口转发 |
| `nbook restart` | `--yes` | 重启状态根上运行中的受托管实例；有在跑工作时无 `--yes` 以退出码 `2`（`confirmation-required`）列出工作 |
| `nbook status` | 无 | 报告实例运行状态（无实例也以 `0` 退出，不启动不停止实例） |
| `nbook service install\|uninstall\|status` | `install` 有 `--yes` | 注册/移除/查看用户级 **systemd** 服务（仅 Linux，`~/.config/systemd/user/`）；非 Linux 报 `unsupported-platform`（退出 `2`） |

#### 插件与市场管理（离线读写登记表，重启后生效）

| 命令 | 选项 | 行为 |
|---|---|---|
| `nbook plugin list` | 无 | 列出内置与第三方插件及待生效变化 |
| `nbook plugin install <来源>` | `--yes` | 支持本地构建目录、`.nbook.zip`、GitHub（`o/r[@ver]`）、git（`git+https://...[#ref]`）与市场 ID；降级/受阻/风险变更需 `--yes` |
| `nbook plugin outdated` | 无 | 立即刷新并检查可更新、不兼容新版或检查失败的插件 |
| `nbook plugin update [id…]` | `--yes` | 逐个更新可更新插件（遇需确认项停下，已更新不回滚） |
| `nbook plugin pin <id>` / `unpin <id>` | 无 | 固定 / 取消固定插件版本 |
| `nbook plugin enable <id>` / `disable <id>` | 无 | 启用 / 禁用插件（对内置插件报 `builtin-fixed`） |
| `nbook plugin uninstall <id>` | 无 | 卸载插件，保留其私有存储数据 |
| `nbook plugin search <词>` | `--limit <1-200>`（缺省 20） | 仅搜索已启用市场的本地缓存，不联网 |
| `nbook plugin market list` | 无 | 列出已配置市场与缓存状态 |
| `nbook plugin market add <地址或 o/r>` | `--yes`（`--key <公钥>` 规划中） | 添加第三方市场（无 `--yes` 仅警告并退出 `2`） |
| `nbook plugin market remove <key>` | 无 | 移除市场（已装插件照常运行，不再检查更新与封禁） |
| `nbook plugin market refresh [key]` | 无 | 刷新指定或全部已启用且开放的市场索引 |
| `nbook plugin market enable\|disable official` | 无 | 启用或停用官方市场（其他 key 报 `usage`） |

#### 数据迁移

升级后，旧版本写的数据有时要整理成新格式。`nbook migrate` 是唯一入口，不要求实例在运行；迁移作品前先关掉正开着它的 NeuroBook。

| 命令 | 作用 |
|---|---|
| `nbook migrate <引用或目录>` | 迁移一部作品，例如把 0.20 及更早版本写的世界日志换成现行格式（先备份，另写报告）。当前目录就是作品时可以不写目标 |
| `nbook migrate --state` | 迁移状态根（应用自己的数据）；`nbook start` 启动时也会自动做 |
| `nbook migrate --all` | 先状态根，再依次迁移书架上的全部作品 |

| 选项 | 作用 |
|---|---|
| `--status` | 只看哪些已执行、待执行、无需执行，不改任何文件 |
| `--dry-run` | 预演并打印报告，不改任何文件 |
| `--yes` | 不再停下来确认；没加而有要确认的事时以退出码 `2`（`confirmation-required`）停下 |

#### 作品管理与外部 Agent 连接类命令

连接类命令共用选项：`--project <引用或目录>`（或 `NBOOK_PROJECT`，否则向上找已登记 `.nbook/project.json`）、`--session <外部会话 id>`（或 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`，自动识别 Claude Code / Codex，其余记 `shell`）。

| 命令 | 选项 | 行为 |
|---|---|---|
| `nbook project list` | 公共连接选项 | 列出已登记作品 |
| `nbook project info <引用或目录>` | 公共连接选项 | 查询作品详情 |
| `nbook project create <书名>` | `--parent <目录>`、`--description <字>`、`--color <色>` | 新建作品（`--parent` 须为路径，当前目录下子目录写 `./docs`） |
| `nbook project add <目录>` | 公共连接选项 | 将已有目录登记进书架 |
| `nbook project check [<引用或目录>]` | `--fix` | 检查作品结构；**可离线运行**（无实例仅跑内置检查，插件检查标 `skipped`）；`--fix` 要求运行中实例且作品已登记；存在 `error` 级问题以 `1`（`check-failed`）退出 |
| `nbook tool list` | `--group <组>` | 列出开放给外部调用的 `external: true` 工具 |
| `nbook tool describe <工具>` | 公共连接选项 | 输出工具说明、参数 schema 与 `--args-file -` 调用示例 |
| `nbook tool call <工具> [<JSON>]` | `--args-file <文件或 ->`、`--call-id <8-64位>`、`--timeout <秒>` | 执行工具；链路断开/通道 `timeout`/`unknown-outcome` 自动以同一 `--call-id` 重发一次（写操作靠调用号去重）；`--timeout` 到点取消不重发 |
| `nbook session` | 公共连接选项 | 打开或创建外部会话并输出会话 ID 与作品绑定 |
| `nbook context` | 公共连接选项 | 输出当前作品、规则文件（地址/路径/正文）及作品与写作指引 |
| `nbook path <地址>` | 公共连接选项 | 将 `projects://`、`sessions://` 等 URI 解析为本机路径 |
| `nbook docs [<地址>]` | 公共连接选项 | 读取 `docs://` 文档或列出目录 |
| `nbook integrate <claude\|codex>` | `--dir <目录>`、`--force` | 离线将随包 Skill 安装到 `$HOME/.claude/skills/neuro-book`、`$HOME/.agents/skills/neuro-book` 或 `<dir>/neuro-book` |

### 3. `--json` 输出合同与退出码

- **`--json`**：标准输出仅写单个 JSON 对象——成功 `{ok: true, ...}`，失败 `{ok: false, code, message, ...}`；人类提示与诊断写标准错误。`warnings` 稳定警告码包括：`version-differs`、`install-lock-failed`、`instance-unavailable`、`project-missing`、`leftover`、`left-data`。
- **退出码表**：

| 退出码 | 含义 |
|---:|---|
| `0` | 成功（`--help`、`--version`、`status` 无实例均返回 `0`） |
| `1` | 运行期失败、实例不可用、工具返回业务失败、`project check` 存在 `error` |
| `2` | 命令行自身用法错误（`usage`）、Bun 过旧（`bun-too-old`）、服务端配置非法（`config-*`）、缺 `--yes`（`confirmation-required`）、`integrate` 目标冲突或非法、非 Linux 调 `service` |
| `75` / `76` | `start` 透传服务端宿主特定退出码 |
| `78` | 状态迁移未完成（迁移失败或账本读不懂） |
| `79` | 状态根已被更新版本的 NeuroBook 整理过 |

### 4. `nbook` 核心失败码速查

| 失败码 | 触发场景与处置 |
|---|---|
| `usage` / `bun-too-old` / `config-<码>` | 参数/选项/端口非法或 Bun 版本不足（退出 `2`） |
| `confirmation-required` | 降级、受阻、风险来源、添加市场、有工作重启、覆盖不同 systemd 单元、迁移后有改动不能再整次还原，缺 `--yes`（退出 `2`） |
| `no-instance` / `instance-busy` / `instance-unresponsive` | 无运行实例 / 60s 内未就绪或未停完 / 实例无应答 |
| `development-instance` / `version-mismatch` / `instance-version-differs` | 状态根被开发服占用 / `start`/`restart` 版本不符 / 连接类命令 RPC 合同版本不匹配 |
| `startup-failed` / `state-not-migrated` / `state-root-unwritable` / `claim-failed` | 服务端启动失败（`causes` 列根因）/ 登记表未迁移 / 目录无权 / 认领失败 |
| `restart-unavailable` | 实例未由支持重启的父进程托管或处于安全模式（`restart-timeout` 标为规划中） |
| `agent-unavailable` / `instance-error` / `denied` / `unknown-outcome` | RPC 通道映射失败码；`unknown-outcome` 带 `callId`，重试须复传 `--call-id` |
| `not-external-tool` / `not-external-session` / `external-disabled` / `session-busy` / `session-incomplete` / `call-cancelled` | 外部调用合同业务失败 |
| `invalid-address` / `no-project` / `not-found` / `address-denied` | `path` 地址解析失败 |
| `ledger-unreadable` / `newer` | `migrate` 的迁移账本读不懂（从备份恢复，不要删）/ 数据已被更新版本整理过（装回不低于它的版本） |
| `instance-running` / `project-locked` / `world-locked` | `migrate` 时状态根上有实例在运行 / 另一个迁移命令在处理这部作品 / 作品正开着；关掉或等它结束再运行 |
| `not-a-project` / `project-missing` | `migrate` 给的目录不是作品 / 登记的作品目录不在了 |
| `check-failed` | `project check`（含 `--fix` 后）仍有 `error` 级问题 |
| `desktop-updating` | 桌面版正在执行更新，稍后重试 |
| `skill-exists` / `skill-target-invalid` / `skill-install-failed` | `integrate` 目标已存在（退出 `2`）/ 非目录（退出 `2`）/ 写入失败（退出 `1`） |
| `service-failed` / `unsupported-platform` | `systemctl --user` 失败（退出 `1`）/ 非 Linux 平台（退出 `2`） |

---

## 第二部分：`nbooke` 插件作者命令行

通过项目依赖执行（`bunx -p @notnotype/nb-plugin-sdk nbooke ...` 或 `package.json` 脚本），仅支持 Bun 运行（模板内的 `bun run typecheck` 通过 `vue-tsc` 调用 Node）。

### 1. 子命令全表（对齐 `plugin-sdk/cli.ts`）

| 命令 | 选项与缺省值 | 行为 |
|---|---|---|
| `nbooke create <目录>` | `--publisher <段>`（缺省 `my`）、`--name <段>`、`--sdk <依赖写法>` | 生成可直接构建与安装的插件脚手架；若目录已存在，仅允许含 `package.json`、`bun.lock`、`node_modules`、`.git`、`.npmrc`（合并 `package.json`）。推导自目录/`package.json` 的 `name` 自动去 `nbook-` 前缀，显式 `--name` 原样保留 |
| `nbooke build [作者目录]` | 缺省 `.`；`--out <目录>`（缺省 `<作者目录>/dist`）、`--clean`、`--dev`、`--verbose` | 构建产物、生成并校验清单、打包 Skill 单文件脚本、核对并复制 Bot 预设文件；`--clean` 仅清理同一插件上次产物；`--dev` 生成 `<version>+dev.<UTC秒>.<毫秒>` 开发版本号 |
| `nbooke pack [构建目录]` | 缺省 `./dist`；`--out <目录>`（缺省 `./release`） | 按安装规则校验并打出确定性插件包 `<id>-<version>.nbook.zip` 与包说明 `nbook-plugin.json`（打印 sha256 与字节数）；拒绝带 `+dev` 等构建元数据的版本 |
| `nbooke dev [作者目录]` | 缺省 `.`；`--state-root <目录>`（缺省 `<作者目录>/.nbook-dev`）、`--no-open` | 隔离开发循环：执行 `build --clean --dev` → `nbook plugin install --yes` → 若无实例则启动 `nbook start` → 监听源码自动重编、安装并调用 `nbook restart`（有在跑工作时提示手动重启） |
| `nbooke market keygen` | `--out <文件>`（缺省 `./nbook-market.key`） | 生成市场索引签名私钥文件并打印公钥与 `keyId`（严禁提交私钥进仓库） |
| `nbooke market sign <索引文件>` | `--key <私钥文件>`（必填） | 为市场索引 JSON 生成同目录 `.sig` 签名文件（签名有效期 **7 天**，到期或改索引须重签） |

### 2. `nbooke` 退出码与信号处理

| 退出码 | 含义 |
|---:|---|
| `0` | 成功（`build` / `pack` 仅存在警告时亦返回 `0`，警告输出至标准错误）；`dev` 收到 `SIGINT` / `SIGTERM` / `SIGHUP` 后有序停止自启实例并以 `0` 退出 |
| `1` | 构建失败（`PluginBuildError`）、打包失败（`PluginPackError`）、生成失败（`PluginCreateError`）、签名失败（`MarketSignError`）或文件系统错误，逐行打印至标准错误 |
| `2` | 用法错误（缺少/不认识的子命令、非法选项或参数个数错误，打印用法至标准错误） |
| `130` | `nbooke dev` 有序停止排空期间再次收到中止信号时强制结束自启实例并返回 `130` |

---

## 第三部分：已知限制

- **平台验证状态**：`nbook` 在 Windows 与 macOS 上尚未完成全量实测；Windows 无 `SIGTERM`/`SIGHUP`，`nbook start` 仅支持在控制台内按 `Ctrl-C` 有序退出，直接关闭窗口不保证有序收口。
- **`service` 子命令仅限 Linux**：依赖 `systemd --user`；未开启 `loginctl enable-linger` 时服务会在最后一个登录会话退出后停止，且不读取登录 shell 环境变量（需写入 `~/.config/environment.d/neuro-book.conf`）。
- **依赖安装检查**：Bun 版本低于最低要求时由 `nbook` 运行入口拦下（退出 `2`），`npm`/`bun add` 安装阶段不拦截。
- **规划中命令行细节**：`nbook plugin market add --key <公钥>`、`nbook restart` 等待启动中实例就绪及 `restart-timeout` 在 Spec 中标注为规划中。
