# 分文件：服务形态（主计划第 6 节，切片 S8）

本机令牌（决定 4）按第 1 轮处理意见 1 撤出本 Work，见主计划 Context 与“待开发者知悉”。事实编号同主计划。

## 服务形态（决定 5）

- `start` 不变。不加 `serve`：系统服务直接跑 `nbook start --no-open`（父进程已处理 77 重启，`runtime.cli` 输出 14）；`serve` 与 `start --no-open` 的差别只在已有实例时开不开浏览器。
- `service install [--yes]`：Linux 写 `~/.config/systemd/user/neuro-book.service` 并 `enable --now`；`uninstall` 反之。缺省状态根之外的根，单元名带根路径的哈希。macOS（LaunchAgent）与 Windows（登录时运行的计划任务）同一形状，实测前以 `unsupported-platform` 拒绝。
- 单元内容（处理 13，G21）：
  ```ini
  [Unit]
  Description=NeuroBook
  StartLimitIntervalSec=300
  StartLimitBurst=5

  [Service]
  ExecStart=<bun 的绝对路径> <nbook.js 的绝对路径> start --no-open --state-root <根>
  Restart=on-failure
  RestartSec=5

  [Install]
  WantedBy=default.target
  ```
  启动次数上限让 `ExecStart` 指向的文件没了（nvm 或 npm 的全局目录随版本换了位置）时不会无限重启；输出进 journal（缺省）。
- `service status`：报单元状态、`hello`，并核对 `ExecStart` 里的两个文件还在；不在时 `{ok: true, unit: {…, stale: true}}`，说明“nbook 换了位置，重新运行 `nbook service install`”。
- **环境变量不搬**：用户服务拿不到登录 shell 里 export 的变量（模型密钥、代理、自己装的工具所在的 PATH），前台 `nbook start` 能用、装成服务后可能报没有凭据。第一版不在单元里写白名单（要决定搬哪些、密钥落盘的权限，收益与成本不对等），写进已知限制；`install` 的输出提示一段：“服务拿不到你在 shell 配置里设的环境变量；要用的写进 `~/.config/environment.d/neuro-book.conf`，或运行 `systemctl --user import-environment <变量名>` 后 `systemctl --user restart neuro-book`”。
- 与桌面版：同一状态根上谁先认领谁跑，另一方连它（桌面不接管，事实 39）；桌面已在跑时服务里的 `nbook start` 报告已有实例并以 0 退出，单元显示未运行，`service status` 写明原因。
- `status`：外部 Agent 先用它判断实例在不在；`--json` 为 `{ok: true, running, instance?: {pid, version, kind, status, url, rpcUrl}, project?}`，不要求实例（没有时 `running: false`、以 0 退出）。`stop` 不加。

## Spec

`runtime.cli`：`service …` 与 `status` 的输出、`unsupported-platform`、已知限制里的环境变量一条。

## 测试

- 单元文件内容的单测：三节、启动次数上限、路径带空格时的引号、非缺省状态根的单元名。
- `service status` 的 `stale` 判断单测（临时目录里删掉 `ExecStart` 指向的文件）。
- 真实 `systemctl --user` 手动核对一次：装、起、`status`、删掉 bun 路径后看到 `stale` 与单元停在启动次数上限、卸。
