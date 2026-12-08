# t02 实施计划：插件页的立即重启

## 1. Context

开发者 2026-12-08 提出插件热重载；内核没有热卸载（[`runtime.plugins`](../../../../../docs/specs/runtime/plugins.md) 不含热卸载，[`runtime.plugin-hot-plug`](../../../../../docs/specs/runtime/plugin-hot-plug.md) 仍是 planned），定为先做“立即重启”（[w00038 README](../../README.md) 2026-12-08 的决定第 13、15 条，[ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 决策 6）。

现状：安装、启停、卸载、升级都写登记表、下次启动生效，插件页只写“重启后生效”（[`runtime.plugin-install`](../../../../../docs/specs/runtime/plugin-install.md) 输出 9）。用户要自己关掉 NeuroBook 再打开；窗口在服务端换进程后停在“服务端已重启”页，只给刷新（[`runtime.browser-host`](../../../../../docs/specs/runtime/browser-host.md) 输出“失败与恢复”）。

期望：插件页有待生效变化时给“立即重启”；有在跑的工作时先问；服务端有序停止后由托管它的宿主在原端口拉起新进程；已打开的窗口自动重新加载，有没保存的正文时照旧停在“服务端已重启”页让用户取回。

已定：`nbook start` 改为父进程看着服务端子进程，三种宿主（桌面壳、`nbook start`、开发服务）都能重启；没有托管宿主的服务端（第三方直接跑 `server/main.js`）不显示按钮。

## 2. 技术选型

无通用问题。子进程沿用 `Bun.spawn`（开发服务的 `backend-process.ts` 与桌面壳的 `owned-server.ts` 已在用）。

## 3. 关键设计

设计审查（Sonnet，报告存 `evidences/design-review-r1.txt`）之后修订：开关改用启动参数，后到的停止取消重启，`nbook start` 的父进程统一经标准输入转发停止。

### 3.1 重启的流程

1. 插件页调 `nbook.plugins/registry` 的新方法 `restart({force})`。权限同安装：现在没有鉴权，安装也不判所有者，这里不另加判断；Spec 里照安装写“只允许插件所有者”，鉴权上线时一起生效。
2. 服务端核对：不可重启时失败 `restart-unavailable`；`force` 为假且有在跑的工作时失败 `work-running`，详情带工作列表。工作列表与 `GET /api/runtime/work` 同一份汇总：服务端自己的加上各项目子进程的（`projects.work()`），取不到的项目也列出。页面弹确认框列出工作，用户确认后带 `force: true` 再调。
3. 通过后，服务端写重启标记（3.3，写失败只记诊断，照常重启，窗口退回手动刷新），先回应成功，在下一轮事件循环发 `requestStop("restart")`：处理函数里不同步触发停止的 `beforeStop`（排空本身不会死锁，它等的是请求结算）。
4. 有序停止照常，进程以新退出码 **77** 结束，除非停止期间又来了别的停止来源（3.2）。
5. 托管宿主看到 77，用同样的参数和端口、另加一次性的 `--restarted` 拉起新进程。
6. 窗口断线、重连时发现服务端已换进程，按 3.4 自动重新加载。

### 3.2 服务端：`packages/nb-host/src/server/`、`packages/neuro-book/src/server/`

- **退出码 77 的规则**：停止来源是 `restart`、且整个停止期间没有再收到别的停止来源（信号、标准输入的 `stop`、致命错误）时以 77 结束，停止中有步骤失败也是 77（失败照常写诊断，宿主照样重启）。重启之后又收到别的来源，表示用户要停：退出码按没有重启请求时的规则算（0 或 1），宿主不重启。nb-host 的 `requestStop` 现在只记第一个来源，要另记“重启之后来了别的来源”。`ExitCode` 类型加 77，`RunningServer.stopped`、`process.ts` 的 `onStopped` 跟着改；77 时不打印“已停止（退出码 77）”。75、76 还没实现，Spec 里写明它们优先于 77。
- **可重启由启动参数告诉服务端，不用环境变量**（环境变量会被项目子进程、Agent 的 shell 工具与嵌套起的服务端继承，没人托管的服务端也会显示按钮，点了以后服务端就没了）：`readServerConfig` 加 `--restart-supervised`（配置 `restartable`）与 `--restarted`。进程内的测试经 `startServer` 的选项传，不改 `process.env`。
- **安全模式下不可重启**：重启沿用安全模式，待生效的变化仍不生效，`available` 为假、原因 `safe-mode`，插件页照旧提示退出安全模式的办法。
- 新宿主能力 `serverRestartKey`（`src/shared/host.ts`）：`{available: boolean, unavailableReason, request({force}): Promise<{ok: true} | {ok: false, code: "restart-unavailable" | "work-running", work?}>}`。由 `src/server/start.ts` 装配，因为只有那里同时拿得到在跑工作的两半（`runningWorkOf(store)` 与 `projects.work()`）；`runningWorkKey` 是给报告方登记用的，插件拿不到汇总。`nbook.plugins` 的 `restart` 方法只是转给它。

### 3.3 窗口怎么知道这是“说好的重启”：`src/server/restart-marker.ts`

- 每次服务端启动生成一个 `runId`（`crypto.randomUUID()`），作为浏览器引导应答的可选新字段 `runId`、`restartedFrom` 交出（`src/shared/browser-bootstrap.ts`）。读取方本来就容忍多出来的字段，协议版本不升：升了会让开着的旧窗口在服务端升级后进“版本不一致”页。
- 重启前，旧服务端把 `{runId, writtenAt}` 写进 `<状态根>/run/restart.json`（nb-file-lock 的加锁替换；`run/` 目录由写的一方建，不进状态迁移：它只是一次性的交接文件）。
- 新服务端在**认领成功之后**读、读完就删（认领不到的进程不碰它，免得删掉运行中实例还没读的标记）。有 `--restarted` 时 `restartedFrom` 取文件里的 `runId`，否则为 `null`。不按时间判断；`writtenAt` 只用于诊断。
- 不用内核的 `boot`：它在 nb-runtime 的路由里是私有的，应用自己的 `runId` 够用，内核不用改。

### 3.4 窗口：`src/web/host/window.ts`、`src/web/host/endpoint-refresh.ts`

- 窗口记住首次引导的 `runId`。
- nb-host 的 `createRemoteSession` 只从 `refreshEndpoint` 拿端点。应用的 `refreshEndpoint` 是窗口给的闭包，在闭包里记下最近一次成功取到的引导；会话每次重连都先调它再握手，所以转入 `server-restarted` 时记下的就是同一次尝试取到的引导。nb-host 不用改。
- 窗口转入 `server-restarted` 时，记下的引导里 `restartedFrom` 等于自己的 `runId`：先照现有流程同步收集抢救内容（`windowRescueKey`）。
  - 没有要抢救的正文：调 `navigateDocument(当前地址)` 整页重新加载。
  - 有：照旧显示“服务端已重启”页。
- 意外退出、开发模式改后端文件的重启（都没有标记）、窗口来自更早的进程（连续两次重启，`restartedFrom` 对不上）：行为不变，停在“服务端已重启”页。写进 Spec。
- 已知限制：抢救提供者现在只有编辑器一个，Agent 输入框草稿、填了一半的表单这类别的未保存状态在自动重新加载时会丢。写进 Spec 的已知限制；给 Agent 草稿登记抢救提供者记为后续。

### 3.5 插件页：`src/plugins/plugins/`

- `list` 的结果加 `restart: {available: boolean, reason?: "not-supervised" | "safe-mode"}`。
- 有待生效变化且可重启时，提示行（`data-plugins-restart`）里加按钮“立即重启”（`data-plugins-restart-now`）。不可重启时按原因写文案（没有托管：“重新启动 NeuroBook 后生效”；安全模式：沿用现有的安全模式提示）。
- 安装成功后的提示同样带这个按钮。
- `work-running` 时弹确认框（沿用插件页卸载确认的对话框写法）：列出工作，按钮“仍然重启”“取消”，默认在取消。
- 点了以后按钮显示“正在重启”并禁用（`data-plugins-restarting`），之后交给窗口的自动重新加载。
- 两份 locales 加键，`PluginsPage.md` 补说明，Lab 场景加“可重启”“不可重启”“工作在跑”三态。

### 3.6 桌面壳：`src/desktop/shell.ts`、`src/desktop/owned-server.ts`

- 托管服务端时加 `--restart-supervised`。
- `#serverExited` 遇到 77 时不弹“意外退出”对话框，直接拉起（同一组端口）。`#startServer` 加一次性参数 `restarted`，只在 77 这一次带 `--restarted`；崩溃后用户点“重新启动服务”不带，窗口照旧停在“服务端已重启”页。
- 77 之后拉起失败时用单独的文案（“重启没有成功”，带原因与日志目录），不说“意外退出（退出码 77）”；之后的选择与现有对话框相同。
- 连到别人起的实例（不是壳拥有的）时不管，由那边的宿主决定。

### 3.7 `nbook start`：`src/cli/run.ts`、新文件 `src/cli/supervise.ts`、`src/cli/start.ts`

- **分支点在 `run.ts` 的 start 命令里、导入 `omp-process` 与 `./start` 之前**：先问状态根上的实例（`queryNeuroBook`，轻模块），已有实例、在等、不能用这些分支不变（仍由同一个进程报告，等待期间 Ctrl-C 照旧是缺省动作）；要自己运行服务端时进入父进程监管。父进程不求值 OMP 与产品清单，子进程的环境就是父进程启动时的 `process.env`，OMP 并入的 `.env` 不会进子进程的启动快照（`models/service.md` 输出 1）。
- 父进程以 `nbook start --serve-child --restart-supervised [--restarted] --port <p> --rpc-port <r> [--safe-mode] [--json]` 拉起子进程（内部选项，帮助里不列）。第一轮的端口按用户给的；之后各轮用第一轮子进程经 IPC（`Bun.spawn` 的 `ipc`）报来的实际 `url`、`rpcUrl` 两个端口，安全模式原样传。
- **输出归属**：子进程继承标准输出与标准错误。第一轮由子进程照现在的规则打印结果对象、“已启动”与浏览器；之后各轮带 `--restarted`，子进程不打印结果对象、不开浏览器，只在标准错误写一行“NeuroBook 已重启”。77 那一轮不写“已停止”。
- **停止**：父进程在子进程拉起之后装 SIGINT、SIGTERM、SIGHUP 的处理器：记下“要停”，往子进程的标准输入写 `stop`（Windows 没有 SIGTERM、SIGHUP，标准输入可移植）。Ctrl-C 同时也送到子进程，`requestStop` 对重复来源幂等。记下“要停”之后不再拉起：子进程哪怕以 77 结束，父进程也以 0 结束。重启空档（上一个子进程已退出、下一个还没拉起）收到信号同样不再拉起、以 0 结束。
- 子进程的标准输入接父进程的管道，读到结束即有序停止：父进程被强制结束时子进程不成孤儿（同 `backend-process.ts`）。
- **退出码**：父进程以子进程的退出码结束，但从不以 77 结束；子进程被信号结束（`exitCode` 为 null）时以 1 结束。
- **重新拉起失败**：端口被占、启动失败、认领被别的 `nbook start` 抢走（子进程发现已有实例时以内部码交回）：父进程不再重试，在标准错误写原因与日志目录，以 1 结束；已打开的窗口停在离线。都写进 Spec。
- **结果对象**：`pid` 仍是服务端进程（第一轮子进程）的；新增 `supervisorPid`（父进程）。`pid` 不再等于 `nbook` 自己的进程号，写进 cli.md 的兼容一节。

### 3.8 开发服务：`src/server/dev/supervisor.ts`、`run.ts`、`backend-process.ts`

- 后端进程加 `--restart-supervised`。
- `launch(reason)` 带上起因：后端以 77 退出时 `reason` 为 `restart`，这一次加 `--restarted`；文件改动、首次启动不加。
- 运行中后端以 77 退出时直接起新后端（不进 `waiting`）。`restarting` 期间后端以 77 退出与以 0 退出同样处理。
- 会话结束时 `stop()` 把 77 当作 0（重启排空中用户按 Ctrl-C，后端照 3.2 已是 0；这一条兜底）。

## 4. Spec 与文档改动

Spec 只在主工作区的 master 上改（见第 5 节）。

| 文件 | 改什么 |
|---|---|
| `runtime/server-host.md` | 停止来源 `restart` 与退出码 77 的规则（第 99 行的优先级、第 147 行状态表、第 174 行兼容）；`--restart-supervised`、`--restarted`；重启标记；开发模式见 77 即重启；托管宿主一节 |
| `runtime/plugin-install.md` | 输出 9 加立即重启、`restart` 方法、`list.restart`、失败码 `restart-unavailable`、`work-running`；新验收场景；“明确不承诺”按 ADR 0068 改 |
| `runtime/browser-host.md` | 引导加 `runId`、`restartedFrom`；第 59、108、128、173 行与验收 9：说好的重启自动重新加载，其余情形（意外退出、开发模式改文件、来自更早的进程）照旧；抢救范围的已知限制 |
| `runtime/desktop-shell.md` | 输出 21 与状态表（225、226、262 行附近）：77 不弹框、原端口拉起、失败的文案；崩溃后的“重新启动服务”不触发自动重新加载 |
| `runtime/cli.md` | 输出 2（父进程不以 77 结束）、输出 5（父进程监管、输出归属、停止转发）、第 87、114、136 行；结果对象加 `supervisorPid`；认领被抢等失败；Windows 的已知限制 |
| `runtime/stall-watchdog.md` | 第 49、86 行：`nbook start` 的父进程只为 77 重启，75、76 不重启；与 Manager 职责的边界 |
| ADR 0068 | 决策 6 补一句：`nbook start` 仍由终端拥有寿命，父进程只为 77 重新拉起，不恢复 ADR 0033 不要的 Manager |

## 5. 切片

1. **S1 服务端**：nb-host 的 77 与来源规则、启动参数、`serverRestartKey`、重启标记、`restart` 方法与失败码、引导的 `runId`、`list.restart`。Spec：server-host、plugin-install。
2. **S2 三个宿主**：桌面壳、`nbook start` 父子进程、开发服务。真实子进程测试。Spec：desktop-shell、cli、stall-watchdog。
3. **S3 窗口与插件页**：自动重新加载、按钮、确认框、Lab 场景、文案。Spec：browser-host。
4. **S4 收口**：e2e、开发服务上手点一遍、实现审查。

代码每片在 Work 分支 `feat/w00038-t02-w00038-plugin-distribution` 的 worktree 上提交一次。Spec 只在主工作区的 master 上改，用 `git commit -- <路径>` 提交；`docs/specs/README.md` 此刻有别的会话没提交的改动，要登记状态时只提交自己的那几行。

## 6. 验收映射

Spec 条目号在写进 Spec 时定，这里按行为列：

| 行为 | 覆盖 |
|---|---|
| `restart` 来源以 77 结束；停止有失败也是 77；重启后又来信号、`stop`、致命错误时按 0 或 1 结束 | nb-host `start.test.ts` |
| 不可重启（没托管、安全模式）时 `restart-unavailable`；有工作时 `work-running`（含项目子进程里的工作，项目不应答时列为取不到）；`force` 通过 | `src/server/` 的装配测试与 `src/plugins/plugins/plugins.test.ts` |
| 认领后才读标记、读完即删；有 `--restarted` 才交出 `restartedFrom`；标记写失败时照常重启 | `restart-marker.test.ts` 与装配测试 |
| 桌面壳：77 原端口拉起、带 `--restarted`、不弹框；崩溃后“重新启动服务”不带；77 后拉起失败的文案；其它退出码照旧弹框 | `src/desktop/shell.test.ts` |
| `nbook start`（真实进程）：重启后 pid 换、端口不变（含 `--port 0`）、结果只打印一次、安全模式原样传；只给父进程发 SIGINT、SIGTERM、SIGHUP 各以 0 结束、不留子进程；重启排空中与重启空档收到信号不再拉起；强制结束父进程后子进程有序停止；重新拉起失败以 1 结束；子进程启动环境不含 OMP 并入的变量 | `src/cli/cli.test.ts` |
| 开发服务：77 即重启并带 `--restarted`；文件改动的重启不带 | `src/server/dev/supervisor.test.ts` |
| 窗口：说好的重启自动重载；有抢救正文时停在服务端已重启页；意外退出、来自更早的进程不重载 | `src/web/host/window.test.ts`（真实的编辑器抢救提供者见第 9 节） |
| 按钮出现条件（可重启、没托管、安全模式）、确认框、正在重启态 | `PluginsPage.dom.test.ts` |
| 端到端：命令行装插件 → 插件页立即重启 → 窗口自动重载（`data-window-instance` 变化）后看到插件的设置项；之后对父进程 SIGINT 以 0 结束 | `e2e/app-package.e2e.ts`（改现有“装插件后手动重启服务”的用例；`list` 每次从磁盘读登记表，命令行写入的变化页面看得到） |

## 7. 验证

- 每片：上面对应的单测加 `bun run test:affected --typecheck`。
- 合入前 e2e：`app-package.e2e.ts`、`plugins.e2e.ts`、`browser-host.e2e.ts`（3 个文件），开工前先在 master 上各跑一次记基线。
- 真实页面：`nbdev dev start` 后在开发服务上装一个示例插件、点“立即重启”，看窗口自动回来；再在 `nbook start` 起的实例上点一遍。截图用亮色。
- 未验证边界：桌面壳的 Electrobun 适配层不在自动测试里，Windows 实测留给开发者（与桌面壳现有的做法一致）；Windows 上 `nbook start` 的 Ctrl-C 与父子进程只做代码核对。

## 8. 测试分工

不派 e2e 子代理：只改一个现有 e2e 用例，主会话自己写。

## 9. 不做与风险

- 不做热插拔、不做“重启后回到原来的标签布局”以外的恢复（布局本来就持久化）。
- 重启前不走桌面版退出时那种逐窗口的“关闭前询问”：只查在跑的工作；其它窗口没保存的正文由 3.4 的抢救页兜底。
- 不给 `nbook` 加 `restart` 子命令（没要求；以后可以经认领套接字加）。
- 风险：父子进程改动了 `nbook start` 的进程模型，`cli.md` 场景 1 到 9 的真实进程测试要全过；Windows 的控制台信号只做了代码核对。
- 风险：其它窗口里没保存的正文。缺省自动保存是“失焦时”，点插件页时编辑器已失焦；剩下的由抢救页兜底，测试用真实的编辑器抢救提供者（`src/plugins/editor/web/plugin.ts`），不用替身。
