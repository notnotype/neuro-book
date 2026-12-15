# 分文件：服务形态与本机令牌（主计划第 6 节，切片 S8、S9）

## 服务形态（S8，决定 5）

- `start` 不变。不加 `serve`：系统服务直接跑 `nbook start --no-open`（父进程已处理 77 重启，`runtime.cli` 输出 14）；`serve` 与 `start --no-open` 的差别只在已有实例时开不开浏览器。
- `service install [--yes]`：Linux 写 `~/.config/systemd/user/neuro-book.service`（`ExecStart=<bun> <nbook.js> start --no-open --state-root <根>`，`Restart=on-failure`，输出进 journal）并 `enable --now`；`uninstall` 反之；`status` 报单元状态与 `hello`。缺省状态根之外的根，单元名带根路径的哈希。macOS（LaunchAgent）与 Windows（登录时运行的计划任务）同一形状，实测前以 `unsupported-platform` 拒绝。
- 与桌面版：同一状态根上谁先认领谁跑，另一方连它（桌面不接管，事实 39）；桌面已在跑时服务里的 `nbook start` 报告已有实例并以 0 退出，单元显示未运行，`service status` 写明原因。
- `status`：外部 Agent 先用它判断实例在不在；`--json` 为 `{ok: true, running, instance?: {pid, version, kind, status, url, rpcUrl}, project?}`，不要求实例（没有时 `running: false`、以 0 退出）。`stop` 不加。

## 本机令牌（S9，决定 4，最后一片）

背景：RPC 端口对不带 `Origin` 的本机进程都放行，是 `runtime.server-host` 的已知限制（事实 9）；外部调用让同机别的用户的进程也能改设定。

- 令牌文件：服务端每次启动、开始受理 RPC 之前，生成 32 字节随机数（base64url），原子替换写到 `<状态根>/rpc-token`。POSIX 上先以 0600 建临时文件再改名；Windows 上依赖状态根所在的 `%LOCALAPPDATA%` 只给本用户访问（推断，按用户配置文件目录的缺省 ACL；实施时用 `icacls` 核对一次）。停止时不删（下次启动覆盖）。
- 升级规则（`runtime.plugin-channel` 输出 2 改写）：带 `Origin` 的照旧按允许来源集合判；不带 `Origin` 的必须带令牌，缺失或不对回 401 并关闭，不进 hello。令牌用请求头 `Authorization: Bearer <令牌>` 传；S9 开工先核对 Bun 的 WebSocket 客户端能带请求头，不能就改用 `Sec-WebSocket-Protocol` 的一个子协议值携带。比较用定长比较。
- 命令行：`instance.ts` 连 RPC 前读 `<状态根>/rpc-token`；读不到（旧版本实例没有这个文件）时不带，由服务端决定（旧服务端照旧放行）。被拒时以 1 退出、码 `rpc-unauthorized`，说明“状态根里的令牌与运行中的实例对不上，重启 NeuroBook 再试”。
- 开工先列全不带 `Origin` 的连接方，逐个改成带令牌：已知 `src/server/server.test.ts` 的 tui 客户端测试；项目子进程、开发面板、nb-page-agent 连服务端走什么链路要核对（从代码推断项目子进程不走 RPC 端口，没有核对）。
- 不防同一用户的进程（它们能读令牌，也能读状态根里的一切），Spec 里写明。以后 MCP 插件的 Streamable HTTP 传输复用同一个令牌。
- Spec：`runtime.server-host` 的已知限制改写、新增令牌文件；`runtime.plugin-channel` 输出 2；`runtime.cli` 新失败码。
- 测试：nb-host 的 RPC 监听测试（不带 Origin 不带令牌 401、带对的令牌通过、带 Origin 的浏览器路径不受影响）；`cli.test.ts` 真实服务端进程下 `nbook status`、`tool list` 照常；变异：去掉令牌检查后 401 那条变红。
