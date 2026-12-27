---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.cli
owners:
  - application-runtime
---

# `nbook` 命令行

## 目标与非目标

`nbook` 是随应用发布的命令行，给用户与 Agent 用：在前台启动本地服务端并打开浏览器，状态根上已有实例时打开它；离线管理第三方插件（安装、启停、卸载，下一次启动生效）。服务端本身的启动、停止与实例认领见 [`runtime.server-host`](server-host.md)；插件的安装语义见 [`runtime.plugin-install`](plugin-install.md)。插件作者的命令 `nbooke` 在 SDK 包里，不属于本 Spec。

不承诺：

- 不在后台运行：`nbook start` 在前台运行，终端拥有服务的寿命；要后台常驻只能注册成用户级系统服务（`nbook service …`，输出 25，仅 Linux）。
- 没有配置的子命令；有序停止运行中的服务端（`stop`）、查询状态（`status`）、作品管理（`project …`）与数据迁移（`migrate`）见输出 30、19、23、29。
- 插件子命令不连运行中的服务端：只写登记表，变化在服务端下一次启动生效；不支持从 npm 包名或 npm tarball 安装；插件包、GitHub、git 与市场来源见输出 16，市场命令与搜索见输出 17。
- 不替用户选状态根之外的目录（作品目录见 [`runtime.projects`](projects.md)）。
- 已知限制：Windows 与 macOS 上未实测（状态根缺省由单元测试覆盖）；Windows 没有 SIGTERM 与 SIGHUP，`nbook start` 只能在它自己的控制台里按 Ctrl-C 有序停止，关掉控制台窗口不保证有序停止；Bun 低于最低版本时入口拦下，但 `npm` 与 `bun add` 安装时都不拦。

## 术语与参与者

- **状态根**：见 [`runtime.server-host`](server-host.md)。`nbook` 在命令行这一层定缺省值，服务端进程本身仍要求显式的状态根。
- **实例**：已认领某个状态根的服务端进程（[`runtime.server-host`](server-host.md) 的“实例认领”）；`nbook` 经认领套接字的 `hello` 应答知道它的种类、状态、版本与地址。
- **结果对象**：`--json` 时写到标准输出的那一个 JSON 对象。

## 输入与前置条件

- 运行在 Bun 上，版本满足应用包的 `engines.bun`；入口先核对，不满足时说明需要的版本、以 2 退出。
- **全局选项**（写在子命令前后都可以）：`--state-root <目录>`、`--json`、`-h, --help`、`-v, --version`。
- **状态根**：`--state-root` 优先（给了空串是用法错误，不回落到缺省），其次环境变量 `NBOOK_STATE_ROOT`（空串算没给），都没有时用平台的数据目录：

| 平台 | 缺省状态根 |
|---|---|
| Linux | `$XDG_DATA_HOME/neuro-book`；`XDG_DATA_HOME` 没设或不是绝对路径时 `~/.local/share/neuro-book` |
| macOS | `~/Library/Application Support/NeuroBook` |
| Windows | `%LOCALAPPDATA%\NeuroBook`；没有 `LOCALAPPDATA` 时 `~\AppData\Local\NeuroBook` |

  相对路径按当前目录解析。`start` 在状态根不存在时建出来；只读的命令（`plugin list`）不建。
- **桌面版**：桌面版安装后，可以经设置“在终端里使用 nbook”得到这个命令（输出 26）。
- **子命令**：

| 命令 | 选项 | 作用 |
|---|---|---|
| `start`（不给子命令时就是它） | `--port <端口>`、`--rpc-port <端口>`、`--no-open`、`--safe-mode`、`--watch-stdin` | 前台运行服务端；已有实例时打开它。给了的端口被占用时启动失败，不顺延 |
| `plugin list` | 无 | 列出内置与第三方插件 |
| `plugin install <目录>` | `--yes` | 安装或升级一个本地插件目录；参数也可以是插件包与来源写法（输出 16） |
| `plugin outdated`、`plugin update [id…]`、`plugin pin <id>`、`plugin unpin <id>` | `update` 有 `--yes` | 检查更新、更新、固定与取消固定（输出 16） |
| `plugin market list`、`plugin market add <地址或 o/r>`、`plugin market remove <key>`、`plugin market refresh [key]`、`plugin market enable official`、`plugin market disable official` | `add` 有 `--yes` | 管理插件市场（输出 17，规则见 [`runtime.plugin-marketplace`](plugin-marketplace.md)） |
| `plugin search <词>` | `--limit <n>`（1 到 200，缺省 20） | 在启用的市场的本地缓存里搜插件，不联网（输出 17） |
| `plugin enable <id>`、`plugin disable <id>` | 无 | 启用、禁用 |
| `plugin uninstall <id>` | 无 | 卸载，保留插件的私有数据 |
| `restart` | `--yes` | 重启状态根上运行的服务端 |
| `stop` | `--yes` | 有序停止状态根上运行的服务端（输出 30） |
| `status` | 无 | 报告状态根上的实例，不要求实例（输出 19） |
| `project list`、`project info <引用或目录>`、`project create <书名>`、`project add <目录>`、`project check [<引用或目录>]` | `create` 有 `--parent <目录> --description --color`；`check` 有 `--fix` | 作品管理（输出 23） |
| `migrate [<引用或目录>]` | `--state`、`--all`、`--status`、`--dry-run`、`--yes` | 把旧版本写的作品数据与状态根整理成这一版的格式；不要求实例（输出 29） |
| `tool list`、`tool describe <工具>`、`tool call <工具> [<JSON>]` | `list` 有 `--group`；`call` 有 `--args-file <文件或 ->`、`--call-id`、`--timeout` | 调用开放的工具（输出 21） |
| `session`、`context`、`path <地址>`、`docs [<地址>]` | 连接类命令共用 `--project`、`--session`、`--client`（输出 20） | 外部会话与资源地址（输出 22） |
| `integrate <claude\|codex>` | `--dir <目录>`、`--force` | 把随包 Skill 装进外部 Agent 的 Skill 目录（输出 24） |
| `service install\|uninstall\|status` | `install` 有 `--yes` | 注册、取消、查看用户级系统服务（输出 25） |

- 端口是 0 到 65535 的整数，0 表示由系统分配。只给 `--port` 时 RPC 端口取它加 1（`--port 0` 时也是 0）；都不给时沿用服务端的缺省与成对顺延。`--safe-mode` 等于以环境变量 `NEURO_BOOK_SAFE_MODE=1` 启动（[`runtime.plugin-install`](plugin-install.md) 的安全模式）。
- 应用包另带服务端的托管入口 `server/main.js`，给桌面壳这类托管宿主用，合同见 [`runtime.server-host`](server-host.md) 的“托管宿主”；`nbook` 不经它。桌面版与 `nbook` 共用这里的状态根缺省（[`runtime.desktop-shell`](desktop-shell.md)），桌面壳起的服务端对 `nbook start` 来说是同种类的已有实例。
- Web 产物在应用包里 `nbook.js` 旁的 `../web`；环境变量 `NBOOK_WEB_ROOT` 给出时用它。其余服务端环境变量（`NBOOK_HOST`、项目时限等）照常生效。

## 输出与可观察行为

1. **输出约定。** 命令的结果写标准输出，提示与诊断写标准错误。`--json` 时标准输出只有一个结果对象：成功 `{ok: true, ...}`，失败 `{ok: false, code, message, ...}`；提示照常写标准错误。文本模式的失败写一行 `nbook：<说明>` 到标准错误。`code` 是稳定的名称，脚本与 Agent 只按它分支；`message` 是英文的开发诊断，措辞可以变；文本模式的说明是中文（planned）。需要确认时 `message` 不重复预览，预览在 `preview` 等字段里（planned）。
2. **退出码。** 0 成功；1 失败；2 用法错误（不认识的命令或选项、缺参数、参数不合法、Bun 版本过低、需要确认而没有 `--yes`）。连接类命令里工具给出的失败（含工具的参数校验失败）以 1 退出、带工具的码，2 与 `usage` 只用于命令行本身的用法（输出 21）。`start` 运行服务端时以服务端的退出码结束（0、1、75、76，见 [`runtime.server-host`](server-host.md)）。启动序列之前的状态迁移没有完成时以 78 结束，状态根已被更新的版本整理过时以 79 结束（[`runtime/state-migrations.md`](state-migrations.md)），不是 1。
3. **用法错误。** 拼错的子命令报“不认识的命令 <它>”与可用的命令或最接近的那个；不认识的选项、缺少的参数、多余的参数同样说明并以 2 退出，带码 `usage`；命令组（`plugin`）不跟子命令时写出它的帮助并以 2 退出。`--help` 与 `help [命令]` 正常结束（0），子命令的帮助也列出全局选项。帮助与错误说明是中文。
4. **版本。** `--version` 打印产品版本、Bun 版本与缺省状态根，以 0 退出。
5. **start：没有实例。** 认领状态根，在本进程里运行服务端（不打印服务端的 `Listening on` 两行，项目子进程转发来的输出写标准错误，标准输出只留给结果）。运行实例可用（health 返回 200）之后：文本模式打印“NeuroBook 已启动：<地址>”与状态根；`--json` 时写结果对象 `{ok: true, url, rpcUrl, pid, version, stateRoot, started: true}`；标准错误提示“按 Ctrl-C 停止”。然后打开浏览器（见第 9 条）。Ctrl-C（SIGINT）、关闭终端（SIGHUP）与 SIGTERM 都走服务端的有序停止。 停止结算之后在标准错误写“NeuroBook 已停止。”（退出码不是 0 时带上退出码与日志目录）；启动失败时不写这句。
6. **start：已有实例在运行。** 实例已就绪时报告它（`started: false`，`pid` 是那个实例的），打开浏览器，以 0 退出；给了 `--port` 或 `--rpc-port` 时提示“已有实例，忽略这两个选项”；给了 `--safe-mode` 而那个实例不是以安全模式运行时，提示先停掉它再以安全模式启动。
7. **start：已有实例在启动或停止。** 提示一行“正在启动，等它就绪”或“正在停止，等它停完”，然后等：启动中的就绪后按第 6 条报告；停止中的停完后按第 5 条自己启动。60 秒内没有变化时以 1 退出，码 `instance-busy`。几个 `nbook start` 同时运行时恰好一个启动，其余报告它。
8. **start：已有实例不能用。** 以 1 退出，不碰那个实例：开发服务占着（码 `development-instance`）；版本与本命令不同（码 `version-mismatch`，结果对象带 `running` 与 `installed`，提示先停掉运行中的服务；这个码只用于 `start` 与 `restart`，连接类命令见输出 18）；连上了但没有应答（码 `instance-unresponsive`）。状态根不可写（码 `state-root-unwritable`）、认领的其它失败（码 `claim-failed`）同样以 1 退出；服务端配置不合法（例如端口加 1 越界）以 2 退出，码 `config-<服务端的码>`。自己运行的服务端启动失败（例如 Web 产物不存在、端口被占）时以 1 退出，码 `startup-failed`，结果对象带 `causes`（每个失败入口的 `source`、`reason`、`message`），说明里写第一条原因；服务端的致命诊断照样写标准错误。状态迁移没有完成（迁移失败、账本读不懂）或状态根已被更新的版本整理过时，结果对象同样是码 `startup-failed`，`causes` 里 `source` 是 `state-migration`、`reason` 是迁移的失败码或 `ledger-unreadable`、`newer`（[`runtime/state-migrations.md`](state-migrations.md) 的失败表），文本模式的说明以“数据整理没有完成：”开头；进程退出码是 78（没有完成）或 79（已被更新版本整理过），不是 1。启动中按 Ctrl-C 不算启动失败。
9. **打开浏览器。** 用系统的默认浏览器打开“启动时打开”的路由（地址加 `api/nbook.projects/resume`，[`runtime.projects`](projects.md) 输出 23：进上次的作品或书架）；打印出来的仍是根地址。`--no-open` 时不打开。SSH 会话（有 `SSH_CONNECTION` 或 `SSH_TTY`）里不打开，提示用 `ssh -L <端口>:127.0.0.1:<端口>` 转发；Linux 上没有图形会话（`DISPLAY` 与 `WAYLAND_DISPLAY` 都没有）时不打开并提示。打不开时只提示，不算失败。地址总是打印出来。
10. **plugin 子命令的离线语义。** 不经服务端，直接用插件管理读写状态根的插件登记表（与插件页同一套操作与失败码，[`runtime.plugin-install`](plugin-install.md)）；服务端运行时同时写安全（登记表的写入锁）。结果只说目标状态，并写明“重启服务后生效”。有运行中的实例时，以它 `hello` 应答里的本次启动集合计算待生效的变化，与插件页的列表一致；没有实例时按重启后的目标状态列出。`plugin market` 与 `plugin search`（输出 17）同样不经服务端；市场命令联网取索引，经用户层设置的镜像表与代理（输出 16）。
11. **plugin list。** 列出内置与第三方插件：id、版本、来源、启用与否、待生效的变化、没有登记的原因（清单无效、入口文件缺失、不兼容、安全模式；离线就能算出）。服务端运行时的入口失败只有服务端知道，列表末尾给出日志目录。`--json` 时结果对象是 `{ok: true, safeMode, running, plugins: [...]}`，`running` 是运行中实例的 pid 与地址或 null。
12. **plugin install。** 参数是本地目录（相对路径按当前目录）。先预览：打印“插件完全信任”的说明、与已装版本的关系（新装、升级、降级）、重启后会受阻的插件与没核对的插件。降级或有插件会受阻时要 `--yes`，没有就以 2 退出、码 `confirmation-required`，说明要加的参数；其余情形执行命令本身就算确认。成功后说明写入了哪个状态根、“重启服务后生效”；`--json` 时结果对象是 `{ok: true, preview, plugin, stateRoot, restartRequired: true}`，`preview` 是预览（`id`、`version`、`installed`、`relation`、`blocked`、`unchecked`），`plugin` 是这个插件的目标状态；`confirmation-required` 的失败对象也带 `preview`。失败码原样给出；`manifest-invalid` 逐条列出出错的字段（失败对象带 `problems`）；路径不存在或不是目录时提示确认路径、传 `nbooke build` 构建出的 `dist` 目录；`already-installed` 提示开发中用 `nbooke build --dev` 出新的开发版本号。
13. **plugin enable、disable、uninstall。** 对内置插件得到 `builtin-fixed`，对没装的得到 `not-installed`；重复启用、重复禁用照样成功。卸载保留插件的私有数据。`--json` 时结果对象是 `{ok: true, plugin, restartRequired: true}`。
14. **start：父进程看着服务端。** 第 5 条“没有实例”时，`nbook start` 不再在本进程里运行服务端，而是作为父进程拉起一个服务端子进程，由子进程认领状态根、运行服务端，第 5 条的输出照旧（第一轮由子进程写结果对象、提示与打开浏览器）。子进程带 [`runtime.server-host`](server-host.md) 的 `--restart-supervised`，服务端为重启而以 77 退出（插件页的“立即重启”，[`runtime.plugin-install`](plugin-install.md) 输出 12）时父进程用上一轮实际监听的两个端口、同样的 `--safe-mode`，另加 `--restarted` 再拉起一个，标准错误写一行“NeuroBook 已重启”；之后各轮不写结果对象、不打开浏览器。第 6、7、8 条“已有实例”的分支不拉子进程，照旧在 `nbook` 自己的进程里。
    - 停止：父进程收到 SIGINT、SIGTERM、SIGHUP 时经子进程的标准输入请求停止（终端的 Ctrl-C 同时也送到子进程，两者汇合为同一次停止），此后不再拉起，即使子进程以 77 结束；两轮之间（上一个子进程已退出、下一个还没拉起）收到信号同样不再拉起。父进程被强制结束时，子进程读到标准输入结束，有序停止。默认不监听父进程自身的标准输入结束，以便后台或无交互管道下启动即常驻；显式传 `--watch-stdin` 时，父进程自身的标准输入关闭同样触发有序停止（供外部工具或脚本把服务寿命绑在父子管道上）。
    - 退出码：父进程以子进程的退出码结束，但从不以 77 结束（停止请求之后的 77 按 0）；子进程被 SIGINT、SIGTERM、SIGHUP 结束时按 0，被别的信号结束时按 1。
    - 再拉起失败（端口被占、启动失败、状态根被别的 `nbook start` 抢先认领）时不再重试：标准错误写原因与日志目录，以 1 结束；已打开的窗口停在离线。
    - 子进程的环境是父进程启动时的环境：父进程不加载服务端与模型服务的代码，模型服务读进来的 `.env` 不进子进程的启动快照（[`models.service`](../models/service.md) 输出 1）。
    - 结果对象另带 `supervisorPid`（父进程）；`pid` 是第一轮服务端子进程的，不再等于 `nbook` 自己的进程号。

15. **restart。** 找状态根上的实例：没有实例以 1 退出、码 `no-instance`；正在停止时以 1 退出、码 `instance-busy`。连上了但没有应答、版本不同时同第 8 条的码；实例正在启动时等它就绪（至多 60 秒）（planned）。开发服务的实例照常重启（开发会话的后端遇到 77 同样重新拉起，[`runtime.server-host`](server-host.md) 的“重启请求”）。没有 `--yes` 时先取实例的 `GET /api/runtime/work`（开发会话的后端没有页面地址，不查工作），有在跑的工作以 2 退出、码 `confirmation-required`，结果对象带 `work`（同那份汇总），文本模式列出工作。然后经认领套接字请求重启（`{"type":"restart"}`，带 `force`）：实例拒绝时以 1 退出、码 `restart-unavailable`、带 `reason`（`not-supervised`、`safe-mode`，认领之后服务端还没装配好时为 `not-ready`）。请求通过后至多等 60 秒，直到状态根上有一个 `ready`、pid 与原来不同的实例：文本模式打印“NeuroBook 已重启：<地址>”（开发会话没有页面地址时只写已重启），`--json` 时结果对象是 `{ok: true, pid, previousPid, url}`，以 0 退出。超时以 1 退出、码 `restart-timeout`（planned）。查工作与请求重启之间新起的工作照样被打断（已知限制，同插件页的“立即重启”）。

16. **插件来源与更新。** `plugin install` 的参数按 [`runtime.plugin-sources`](plugin-sources.md) 的来源写法解析：本地目录、插件包文件、GitHub、git 与市场。非本地来源先打印与插件页确认框同一组信息；降级、有受阻插件或有 plugin-sources 输出 11 的提醒（来源变了、安装目录被改过、代码仓库地址变了、新增服务端代码或 Agent 工具）时要 `--yes`，从只有一个第三方市场有的 id 安装同样要（[`runtime.plugin-marketplace`](plugin-marketplace.md) 输出 6）。`--json` 的结果对象加 `origin`；来源是市场时，`preview` 另带 `market`（`key`、`displayName`、`official`；索引自称的发布者与清单的不同时另有 `marketPublisher`），文本模式多写市场与它是官方还是第三方。`plugin outdated` 立即检查并列出可更新、只有不兼容新版本与检查失败的插件，`--json` 为 `{ok, plugins: [{id, installed, latest, newestIncompatible, error}]}`；`plugin update` 不给 id 时更新全部可更新的，逐个进行，遇到有要提醒的事又没给 `--yes` 的插件就停下、以 `confirmation-required` 退出，已经更新的不回滚；`--json` 为 `{ok, updated: [{id, from, to}], restartRequired}`，停下时的失败结果也带 `updated`。`plugin pin`、`plugin unpin` 固定与取消固定，`--json` 为 `{ok, pinned, plugin}`。命令行只读状态根的用户层设置（代理与镜像表），下载放在系统临时目录、装完删掉。登记表还是旧格式时，读写登记表的 `plugin` 子命令（含 `plugin search`，它要标出已安装的）以 1 退出、码 `state-not-migrated`；迁移已记为完成而登记表仍是旧格式时码是 `registry-failed`，状态根已被更新的版本整理过时码是 `startup-failed`（`causes` 里原因为 `newer`，同 `nbook start`，以 1 退出而不是 79）；没有登记表时照常。`plugin market …` 不读写登记表，不受这条限制（只有 `market refresh` 记待通知时读它，旧格式时记不下来，只在标准错误提示）。
17. **插件市场与搜索。** 规则见 [`runtime.plugin-marketplace`](plugin-marketplace.md) 输出 2 到 5、14 与 16；这里只写命令行上的结果对象与退出码。失败时按输出 1 的失败对象，码是市场的失败码（见失败表），除下面写明以 2 退出的以外都以 1 退出。
    - `plugin market list`：`{ok, markets}`，每个市场一项（key、是否官方、状态、地址、插件数、更新时刻、最近一次刷新的失败）。
    - `plugin market add <地址或 o/r> [--yes]`：先把第三方市场的警告写到标准错误。没有 `--yes` 时不联网、不写文件，以 2 退出、码 `confirmation-required`，失败对象带 `address`；有 `--yes` 才取索引、校验并写入，结果 `{ok, market}`。（planned）`--key <公钥>` 添加带签名的市场（plugin-marketplace 输出 21）。
    - `plugin market remove <key>`：结果 `{ok, key}`，文字写明“从它装的插件照常使用，但不再检查更新，它的封禁也不再生效”。
    - `plugin market refresh [key]`：不给 `key` 时刷新全部启用且已开放的市场。结果 `{ok, results}`，每个市场一项（更新了、没有变化、已停用没有刷新、官方尚未开放没有发请求，或失败带码）。任何一个市场失败就以 1 退出，码取第一个失败的，失败对象仍带 `results`。刷新后新命中已安装插件的封禁记为待通知（plugin-marketplace 输出 12）。
    - `plugin market enable official`、`plugin market disable official`：结果 `{ok, key, enabled}`；`key` 不是 `official` 以 2 退出、码 `usage`。
    - `plugin search <词> [--limit <n>]`：只读本地缓存，不联网；`--limit` 不是 1 到 200 的整数以 2 退出、码 `usage`。结果 `{ok, total, items}`，`items` 是前 `n` 项（每项的字段见 plugin-marketplace 输出 14），`total` 是截断前的命中数，比 `items` 的项数大时标准错误提示。

18. **连接类命令与连接实例。** `status`、`project`（除离线的 `check`）、`tool`、`session`、`context`、`path`、`docs` 要经运行中的实例：先读认领套接字的 `hello` 应答找到它，再以 `tui` 调用方经 RPC 调用 `nbook.agent/external` 与相关工具（合同见 [`agent.external`](../agent/external.md)）。状态根上没有实例时以 1 退出、码 `no-instance`，提示先 `nbook start`（`status` 例外，见输出 19）；`restart` 的 `no-instance` 不变。实例在运行但 `nbook.agent` 没有提供外部调用合同（例如插件被禁用）时，码 `agent-unavailable`。命令行与实例的版本不同时不拒绝：标准错误写一行警告，`--json` 的 `warnings` 里加 `version-differs`，命令照常执行；只有调用本身返回 `version-changed` 或 `wire-version`（两边的合同版本对不上）才以 1 退出、码 `instance-version-differs`。`version-mismatch` 只留给 `start` 与 `restart`。连接层的结果换成命令行的码：

   | 远程结果 | 命令行码 |
   |---|---|
   | `not-provided`、`unavailable` | `agent-unavailable` |
   | `denied` | `denied` |
   | `version-changed` | `instance-version-differs` |
   | `provider-error` | `instance-error` |
   | 链路意外断开、`timeout`、`unknown-outcome` | `unknown-outcome`（`tool call` 与作品管理命令先按输出 21 重发一次；`tool list`、`tool describe`、`status`、`session`、`context`、`path`、`docs` 这些只读命令不自动重发，直接以这个码退出，重跑即可） |

   `instance-unresponsive` 对连接类命令的补救是“重试，或请用户看一下 NeuroBook”。外部调用合同自己的失败码换成命令行的码：`agent-stopping`（实例的 Agent 服务正在停止）换成 `agent-unavailable`，`missing-key` 换成 `usage`（退出 2），`invalid-call-id` 在命令行先校验、以 `usage` 退出 2（服务端的 `invalid-call-id` 留给不经命令行的调用方）；其余同名，含义见 [`agent.external`](../agent/external.md) 的失败表。
19. **status。** 不要求实例。`--json` 结果对象 `{ok: true, running, stateRoot, instance?: {pid, version, kind, status, url, rpcUrl, runId?, runForm?, startedAt?, supervisorPid?}}`：有实例时 `running` 为真并给出实例信息（含 `hello` 应答带回的运行身份与运行形态 `runForm`），没有时 `running: false` 且以 0 退出；它只问认领套接字，不建立外部会话，所以没有作品字段。文本模式写实例的地址、运行形态（桌面版、命令行、系统服务或开发服务）与版本，或“没有运行中的 NeuroBook”。它不启动、不停止实例。
20. **作品、会话与客户端的指定。** 连接类命令共用：`--project <引用或目录>`、`--session <外部会话 id>`（或环境变量 `NBOOK_SESSION`）、`--client <名>`（或 `NBOOK_CLIENT`；都没有时按已知客户端的环境变量认 Claude Code 与 Codex，认不出记作 `shell`）。作品的取法依次是：`--project`、环境变量 `NBOOK_PROJECT`、从当前目录向上找 `.nbook/project.json` 且该作品已登记；都没有则不绑定作品。给了 `--session` 时直接用它，不再按作品或工作目录取会话，只让实例核对它是外部会话；它不是外部会话（包括从外部会话分出去的会话）时码 `not-external-session`。同时给了 `--project`（或 `NBOOK_PROJECT`）而它与会话绑定的作品不是同一本时，以 2 退出、码 `usage`，不静默写进会话原来绑的那本。目录参数（`--project` 与各命令的目录）相对路径按命令行的当前目录换成绝对路径再交给实例；写作品引用时，不像路径的值（不含 `/`、`\`，不以 `.`、`~` 开头）一律当短名或 id，作品里的子目录要写成 `./docs` 这样。
21. **tool。**
    - `tool list [--group <组>]`：列出开放工具，每项带名字、读写等级与所属插件；`tool describe <工具>`：给出说明、参数 schema 与一个用 `--args-file -` 写成的调用示例。`tool call` 的工具名认完整 id、提供方名（如 `canon_read`）或对象方法 `canon.<方法>`；`tool describe` 只认 `tool list` 里显示的名字与完整 id。
    - `tool call <工具> [<JSON>] [--args-file <文件或 ->] [--call-id <号>] [--timeout <秒>]`：参数来自位置参数 JSON、`--args-file <文件>` 或 `--args-file -`（读标准输入）。JSON 解析失败以 2 退出、码 `usage`；内容形如 `{key:`（引号被终端吞掉）时提示改用 `--args-file -`。没给 `--call-id` 时命令行自己生成一个调用号；给的值不符合格式（字母、数字、下划线与连字符，长度 8 到 64）时在命令行先校验，以 2 退出、码 `usage`。
    - 重发：只在链路于结果之前意外断开，或通道自己返回 `timeout`、`unknown-outcome` 时，重连一次并用同一个调用号重发一次（写入靠调用号去重，读取重做）；仍拿不到结果则以 1 退出、码 `unknown-outcome`，说明里写出调用号，提示先读回确认、要再试带同一个 `--call-id`。`--timeout` 到点由命令行取消调用，不重发，以 1 退出、码 `unknown-outcome` 并给出调用号；不给 `--timeout` 不设上限。
    - 结果：文本模式标准输出是工具回话的文字；`--json` 为 `{ok, tool, status, code?, text, details?, effect, truncated?, artifact?, callId, session, project, warnings?}`。工具失败以 1 退出、带工具给的码（含 `invalid-arguments`、`project-not-found`、`exists`）；`not-external-tool`、`not-external-session`、`external-disabled` 同样以 1 退出；退出码 2 与 `usage` 只用于命令行本身的用法错误。
22. **session、context、path、docs。** `session`：`open` 外部会话并打印会话 id、作品与是否新建（`--json` 为 `{ok, session, project, created}`），不打开任何界面。`context`：打印外部会话的作品、作品的规则文件（地址、本机路径与正文）与作品和写作两份指引的正文（见 [`agent.external`](../agent/external.md) 输出 14）。`path <地址>`：把 `projects://`、`sessions://` 等资源地址解析成本机文件路径，不能解析时以 1 退出、码取自 [`agent.external`](../agent/external.md) 输出 15 的 `invalid-address`、`no-project`、`not-found`、`address-denied`，并说明原因。`docs [<地址>]`：读 `docs://` 下的文档，不给地址时列出文档目录。
23. **project。** `project list`、`project info <引用或目录>`、`project create <书名> [--parent <目录> --description <文字> --color <颜色>]`、`project add <目录>`、`project check [<引用或目录>] [--fix]` 是作品管理工具（[`runtime.projects`](projects.md) 输出 24 到 29）的命令行别名，结果对象与退出码同输出 21，`check` 另有 `issues` 字段（取自工具结果的 `details`）。`--parent` 是放新作品目录的父目录，只收目录（相对路径按当前目录换成绝对路径），不像路径的值（如作品短名）以 2 退出、码 `usage`，要建在当前目录下的 `docs` 里写 `./docs`；`create` 重发得 `exists` 靠的是目录已存在，不靠调用号去重。`check` 不要求实例：有实例时经实例检查（含插件加进来的检查项），工具得 `project-not-found` 而参数是存在的目录时，改为在命令行进程里检查这个目录；没有实例或实例连得上却不应答时（后者在 `warnings` 里加 `instance-unavailable`，原因记“应用没有应答”）直接读登记表与磁盘，按同样的规则找到整本作品、找不到而参数是目录时检查这个目录，只跑内置检查项，插件的检查项标 `skipped`（原因“应用没有运行”“应用没有应答”或“目录没有登记”），结果文字比在线多一行“其它插件的检查跳过”，问题逐项相同。`--fix` 要实例且目录已登记：没有实例 `no-instance`，目录没有登记 `project-not-found`。`check` 有 `error` 级问题时以 1 退出、码 `check-failed`，结果里带全部问题；`--fix` 修完仍有 `error` 级问题时同样以 `check-failed` 退出（`project_fix` 工具本身仍返回 `ok`，命令行按修完之后的问题判）。
24. **integrate。** `integrate claude` 把随包的 Skill 装到 `$HOME/.claude/skills/neuro-book`，`integrate codex` 装到 `$HOME/.agents/skills/neuro-book`，`--dir <目录>` 装到 `<目录>/neuro-book`（相对路径按当前目录解析）；不要求实例。写法与 `nbstory skill install` 一致（[`story.cli-skill`](../story/cli-skill.md) 输出 16、17）：成功的 `state` 是 `installed`、`unchanged` 或 `replaced`（带 `--force`），不装半份，替换后删不掉旧目录时另有 `leftover`（`--json` 里是 `{path, code}`，文本模式提示手动删除）；目标已存在、内容不同又没给 `--force` 时以 2 退出、码 `skill-exists`；目标是符号链接或文件而不是目录时以 2 退出、码 `skill-target-invalid`，不跟随、不覆盖；`HOME` 为空或不是绝对路径又没给 `--dir`、写入失败与随包的 Skill 找不到时以 1 退出、码 `skill-install-failed`，不装进当前目录。不认识的 Agent 名以 2 退出、码 `usage`。Skill 只有 `name` 与 `description` 两个头字段，`description` 写明在 NeuroBook、nbook、小说、作品、设定、剧情、章节、写作工作区或 `.nbook/` 出现时用它。正文教外部 Agent：先 `nbook status` 与 `nbook context`；参数一律用 `--args-file -` 从标准输入传；得到 `unknown-outcome`、`exists` 时先读回再决定，重试带同一个 `--call-id`；得到 `request-id-reused`（同一个调用号带了和第一次不同的内容）时先读回确认第一次写进了什么，要做不同的修改就换新的调用号、不带 `--call-id`；得到 `desktop-updating` 时稍后重试；改动内容文件夹或活页夹里的文件后跑 `nbook project check`；优先复用已在运行的实例或配置 `nbook mcp`，临时启动了 `nbook start` 的任务收尾时用 `nbook stop` 有序停止（或启动时传 `--watch-stdin` 随管道结束自动退出）。工具清单不抄进 Skill（只举 `canon_read` 一例），以 `nbook tool list` 为准。
25. **service。** 把 `nbook start --no-open` 注册为用户级系统服务，让服务端在后台常驻。目前只有 Linux 实现：`service install [--yes]` 写用户的 systemd 单元（放在 `$XDG_CONFIG_HOME/systemd/user/`，`XDG_CONFIG_HOME` 没设或不是绝对路径时 `~/.config/systemd/user/`，与 systemd 查找用户单元的位置一致）并启用，`uninstall` 反之，`status` 报单元状态与 `hello` 应答；已有同名单元、内容与这次要写的不同、它指向的文件都还在时，没有 `--yes` 以 2 退出、码 `confirmation-required`（可能是用户改过的，或装自另一份 `nbook`）；它指向的文件已不在或内容相同时直接替换。systemctl 调用失败，或没有 `systemctl` 与用户总线时以 1 退出、码 `service-failed`。用户没有开 linger 时 `install` 提示服务随最后一个登录会话退出而停、要常驻运行 `loginctl enable-linger`（只提示，不代开）。单元在 5 分钟内启动失败超过 5 次就停止重试，失败后 5 秒再拉起，输出进系统日志。单元指向的可执行文件不在了（Bun 或 `nbook` 换了位置）时，`status` 的结果里 `unit.stale` 为真并提示重新 `install`。`install` 的输出提示：服务拿不到登录 shell 里设置的环境变量，要用的写进 `~/.config/environment.d/neuro-book.conf` 或用 `systemctl --user import-environment`。其它平台以 2 退出、码 `unsupported-platform`。同一状态根上已有实例（桌面版，或手动运行的 `nbook start`）时，服务里的 `nbook start` 只报告已有实例并以 0 退出，单元显示没有在运行；写出的单元带 `Environment=NBOOK_RUN_FORM=service`，`status` 按 `hello` 应答的 `runForm` 区分桌面版、命令行或系统服务（旧版本没有 `runForm` 时退回提示“可能是桌面版，或手动运行的 `nbook start`”）。
26. **桌面版终端里的 nbook 与桌面更新。** 桌面版的“在终端里使用 nbook”（[`runtime.desktop-shell`](desktop-shell.md) 输出 41）装的 `nbook` 与应用包里的是同一个命令，由这份桌面安装自带的 Bun 运行。只有这种运行（由桌面安装里的 Bun 起、且桌面版在用的更新占用标记存在）在做任何事之前（包括 `--version`、`--help`）登记“在用这份安装”，让桌面更新认出它并等它关掉（见 [`runtime.desktop-update`](desktop-update.md) 输出 12）；npm 或 bun 全局装的 `nbook` 不登记、不受影响。桌面壳正在换上（或正在判断占用者）时，命令不等、不重试，以 1 退出、码 `desktop-updating`，说明“NeuroBook 正在更新，稍后再试”，且不留占用标记。登记用的标记打不开（权限、杀毒软件占着）时照常运行，标准错误写一行警告，`--json` 的 `warnings` 里加 `{code: "install-lock-failed"}`；这次运行不算在用，桌面壳可能照常换上。登记持到进程退出：短命令只占一两秒，长驻的 `nbook start` 开着时桌面更新推迟到它关掉之后。
27. **mcp。** `nbook mcp [--project <引用或目录>] [--client <名>]`：在标准输入输出上说 MCP（一行一条 JSON-RPC），逐条转给实例的 MCP 入口（[`agent.mcp-server`](../agent/mcp-server.md)），应答原样写回；供客户端配置成本地命令。作品与客户端名的取法同输出 20，`--json` 与 `--session` 不适用，以 2 退出。标准输出只有 MCP 消息，别的文字写标准错误。
    - 每条请求现找实例：应用重启、换了端口之后，下一条请求就接上，客户端不用重连。
    - 没有实例、实例不应答、正在停止或入口不在（HTTP 404、503）时进程不退出：`tools/call` 得 `isError` 的结果，写明 NeuroBook 没有在运行或不可用、请用户打开；其余请求得 JSON-RPC 错误。
    - 应答到达之前链路断了时不重发：`tools/call` 得 `isError`、码 `unknown-outcome`，提示先读回确认。
    - `notifications/cancelled` 与标准输入结束都中止对应的转发（标准输入结束后进程以 0 退出）。
    - 已知限制：桌面版装的 `nbook` 运行期间算在用这份安装（输出 26），外部 Agent 开着时桌面更新会推迟；桌面版用户用地址连接没有这个问题。
28. **外部写入的批准。** 写入类的工具调用按 [`agent.external`](../agent/external.md) 输出 18 可能要等用户在 NeuroBook 里批准，`tool call` 与 `project create`、`add`、`check --fix` 都算；等待超过 2 秒时标准错误写一行说明在等什么。没批准时以 1 退出，码是 `user-denied`、`rule-denied`、`approval-expired` 等。自动重发与显式给出的 `--call-id` 都标明是重发；遇到 `external: "once"` 的工具（`write`、`edit`）重发不执行，以 1 退出、码 `resend-refused`，提示先读回、确实没写进去再去掉 `--call-id` 重新调用；没得到批准的重发以 1 退出、码 `unknown-outcome`（上一次可能已经写了）。随包的 Skill 按工具分开教这两种。
29. **migrate。** `nbook migrate [<引用或目录>] [--state] [--all] [--status] [--dry-run] [--yes]`：把旧版本写的数据整理成这一版的格式，是状态根迁移（[`runtime.state-migrations`](state-migrations.md)）与作品迁移（[`runtime.project-migrations`](project-migrations.md)）共同的命令行入口。不要求实例在运行。
    - **目标。** 作品、`--state`、`--all` 至多给一个，多给以 2 退出、码 `usage`。作品参数的解析同 `project check`（输出 23）：短名、id、作品目录或里面的子目录；登记表读不出时给目录照样能用。没登记的目录里既没有 `.nbook/project.json` 也没有 `.nbook/world` 时码 `not-a-project`，不往里写任何东西。`--state` 是状态根；`--all` 先状态根、再依次是登记表里的每一部作品。三样都没给时，只有当前目录自己就有 `.nbook/project.json` 才以它为目标，不向上找，也不认外层登记的作品；否则以 2 退出、码 `usage`，说明里列出三种用法。
    - **方式。** 缺省是执行；`--status` 只列出每条迁移做过没有、要不要做；`--dry-run` 预演要做的并给出报告。后两种不改任何文件，一起给以 2 退出、码 `usage`。
    - **确认。** 执行命令本身就算确认；只有迁移写明要先问的事（现在只有 [`canon.conversion`](../canon/conversion.md) 输出 17）才停下，以 2 退出、码 `confirmation-required`，加 `--yes` 再运行。
    - **状态根。** 没有要执行的、或状态根的目录还不存在时不认领、不写文件，以 0 退出，所以应用开着时也能运行。有要执行的时先认领，做完就放下；有实例在运行时以 1 退出、码 `instance-running`。失败以 1 退出，不用 78、79。
    - **全部。** 状态根没有整理好就停下，作品都不动。一部作品失败不影响后面的；登记着而目录不在的跳过，`warnings` 里加 `project-missing`。有失败时按第一个失败的码与退出码结束，失败对象照样带全部 `targets`。
    - **结果对象。** `{ok: true, mode, targets}`，`mode` 是 `run`、`dry-run` 或 `status`。`targets` 每个目标一项：`kind`（`state` 或 `project`）、`path`、登记过的作品另有 `id` 与 `name`、`state`（`migrated`、`up-to-date`、`pending`、`blocked`，`--all` 时另有 `failed` 与 `missing`）与 `migrations`。`migrations` 每条迁移一项：`id`、`state`（两份 Spec 各自定义的状态）、记账的 `version` 与 `at`，执行时另有 `ran`，执行或预演过的作品迁移另有 `result`。单个目标失败时，失败对象带 `kind`、`project` 或 `stateRoot`、`migration`、`detail` 与失败码自己的字段；`message` 是英文诊断，`detail` 是给人看的完整说明。`warnings` 另有 `leftover`（世界已换好、暂存文件没删干净）与 `left-data`（状态根迁移留下了没处理的数据）。
30. **stop。** `nbook stop [--yes]`：有序停止状态根上正在运行的实例（[`runtime.server-host`](server-host.md) 的“停止请求”）。
    - 找状态根上的实例并锁定首个观察到的目标身份（`pid` 与已发布的 `runId`）：没有实例以 1 退出、码 `no-instance`；连上了但没有应答以 1 退出、码 `instance-unresponsive`。
    - 等待就绪与停止排空分开计算时限：实例正在启动（`starting`）时提示并在 60 秒启动等待预算内等它就绪后再发停止请求，超时以 1 退出、码 `instance-busy`（启动中途原目标自己退出了则按已停止报告；若在停止请求被受理前状态根换上了另一代进程或不同 `runId`，以 1 退出、码 `instance-changed`，绝不把 `--yes` 转嫁给新一代实例）。实例已处于 `stopping`（含正在为重启排空）时，同样先向该目标代次发一次 `{"type":"stop","force":true,"runId"}` 以取消可能的监管重拉，再进入 60 秒排空等待预算。
    - 经认领套接字发 `{"type":"stop"}`（带锁定的 `runId`，给了 `--yes` 时带 `force: true`；从不直接向数字进程号发信号）：实例报 `work-running`（有在跑的工作且没有 `--yes`）时以 2 退出、码 `confirmation-required`，结果对象带 `work`，文本模式列出工作并提示加 `--yes`；旧版本（`<= 0.21.4`）实例回 `unknown-request` 时以 1 退出、码 `stop-unsupported`，给出实例版本、进程号与手动停止方式；实例回 `not-ready` 时在 60 秒启动等待预算内轮询重试；回 `instance-changed` 时若状态根已空闲则按已停止报告，若已换成别的活跃实例则以 1 退出、码 `instance-changed`。命令行与实例版本不同时不拒绝（支持跨版本有序停止支持该协议的实例）。
    - 请求通过后单独起算至多 60 秒排空等待预算，直到状态根上该目标代次退出（超时以 1 退出、码 `stop-timeout`）：文本模式打印“NeuroBook 已停止（pid <pid>）”，`--json` 时结果对象是 `{ok: true, stopped: true, pid, stateRoot}`，以 0 退出。`nbook start` 的监管父进程看到子进程以 0 退出后随之以 0 结束，不会重启。

## 状态与转换

`start` 每一轮问一次状态根上的实例：

| 问到 | 做什么 |
|---|---|
| 没有实例 | 认领；认领到就运行服务端；被别人抢先认领了就进下一轮 |
| 就绪的产品实例，版本相同 | 报告并打开它，以 0 退出 |
| 启动中或停止中的产品实例，版本相同 | 提示后等，进下一轮（至多 60 秒） |
| 开发实例、版本不同、没有应答 | 以 1 退出 |

时序与寿命：

- 结果对象在运行实例可用之后才写出；写出时 `url` 已能打开、health 返回 200。
- `start` 自己运行的服务端停止后，进程以服务端的退出码结束；认领随之放下，下一次 `start` 立即可以认领。父进程看着服务端时，退出码的规则见第 14 条。
- 已有实例时 `start` 不改变它，只读它的应答。

## 副作用与数据

- `start` 建出缺省状态根（没有时），其余数据由服务端写（[`runtime.server-host`](server-host.md)）。
- 插件子命令写状态根的 `plugins/` 下的登记表与安装目录，诊断写状态根的日志目录。
- 市场命令与 `plugin outdated`、`plugin update` 另写状态根 `plugin-sources/` 下的市场源、市场缓存与待通知的封禁（`outdated`、不给 id 的 `update` 先刷新市场，`market refresh` 刷新后记待通知；格式见 [`runtime.plugin-marketplace`](plugin-marketplace.md) 的“副作用与数据”）；检查结果文件 `updates.json` 命令行只读（[`runtime.plugin-sources`](plugin-sources.md)）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `usage` | 命令行本身的用法错误（以 2 退出；连接类命令里工具给的失败不用它） | 按说明改参数 |
| `bun-too-old` | Bun 低于最低版本（以 2 退出） | `bun upgrade` |
| `development-instance` | 状态根正由开发服务使用 | 用开发服务的页面，或换一个状态根 |
| `version-mismatch` | `start`、`restart` 时运行中的实例版本不同 | 停掉它（在它的终端按 Ctrl-C）再启动 |
| `instance-unresponsive` | 实例连得上但不应答 | 结束那个进程后再启动 |
| `instance-busy` | 实例 60 秒内没有就绪或停完 | 看它的日志，稍后再试 |
| `state-root-unwritable` | 状态根不可写 | 换一个状态根或改权限 |
| `claim-failed` | 认领的其它失败 | 看说明 |
| `config-<码>` | 服务端配置不合法（以 2 退出） | 按说明改端口或环境变量 |
| `startup-failed` | 自己运行的服务端启动失败；含状态迁移没有完成、状态根已被更新版本整理过（`causes` 里 `source` 为 `state-migration`，退出 78 或 79） | 按 `causes` 修（Web 产物、端口、插件；迁移的失败看日志目录里的 `state-migrations.log`，被更新版本整理过的要装回更高的版本），看状态根的日志 |
| `state-not-migrated` | 登记表还是旧格式，状态根还没迁移；例外见输出 16 | 先运行一次 `nbook start` 或 `nbook migrate --state` |
| `confirmation-required` | 降级、有插件会受阻或有输出 16 列的要提醒的事，没有 `--yes`（以 2 退出）；只写 id 而要装第三方市场的插件没有 `--yes`；`plugin market add` 没有 `--yes`；`migrate` 遇到转换后不能再整次还原的改动（输出 29）；`restart` 或 `stop` 时有在跑的工作；`service install` 遇到内容不同、指向的文件都在的已有单元没有 `--yes`（输出 25） | 确认后加 `--yes` |
| `no-instance` | `restart`、`stop` 与所有要实例的连接类命令（`status` 与离线的 `project check` 除外）时状态根上没有运行的实例 | 先 `nbook start` |
| `restart-unavailable` | 实例不接受重启：不是由能重新拉起它的进程托管、或以安全模式运行 | 手动停掉再启动 |
| `restart-timeout` | `restart` 请求通过后 60 秒内没有出现新的就绪实例（planned） | 看日志目录；用 `nbook start` 起 |
| `stop-unsupported` | `stop` 时运行中的旧版本实例（`<= 0.21.4`）不认识认领套接字上的 `stop` 请求 | 在它的终端按 Ctrl-C、在桌面版退出或按提示的进程号结束 |
| `stop-timeout` | `stop` 请求通过后 60 秒内实例仍未退出 | 看日志目录，必要时按进程号结束 |
| `instance-changed` | `stop` 等待启动或发送请求期间，状态根上的原目标实例已被另一代实例替换 | 运行 `nbook status` 确认新实例后再决定是否停止 |
| `not-external-tool`、`not-external-session`、`external-disabled`、`session-busy`、`session-incomplete`、`call-cancelled` | 外部调用合同的失败，含义见 [`agent.external`](../agent/external.md) 的失败表（`invalid-call-id` 与 `missing-key` 在命令行换成 `usage`，`agent-stopping` 换成 `agent-unavailable`，见输出 18） | 同那里的恢复栏 |
| `invalid-address`、`no-project`、`not-found`、`address-denied` | `path` 的地址解析失败（以 1 退出），含义见 [`agent.external`](../agent/external.md) 输出 15 | 按说明改地址或加 `--project` |
| `unknown-outcome` | 调用发出后没有拿到结果：链路断开重发一次仍失败、通道 `timeout`、`--timeout` 到点；结果对象带调用号 | 先读回确认，要再试带同一个 `--call-id` |
| `agent-unavailable`、`instance-error`、`denied` | 实例上没有提供外部调用合同；实例端的内部错误；实例拒绝这次调用 | 看实例的日志，或请用户检查 NeuroBook |
| `instance-version-differs` | 调用返回 `version-changed` 或 `wire-version`：命令行与实例的合同版本对不上 | 升级命令行或重启实例到同一版本 |
| `instance-running` | `migrate --state` 有要执行的迁移，而状态根上有实例在运行 | 关掉它再运行 |
| `ledger-unreadable`、`newer` | `migrate` 的目标：迁移账本读不懂；已被更新的版本整理过。没有执行任何迁移 | 从备份或 Git 恢复账本，不要删它；装回不低于 `writtenBy` 的版本 |
| `not-a-project`、`project-missing` | `migrate` 给的目录不是作品；登记过的作品目录不在了 | 给作品的根目录或短名；目录移动过就 `nbook project add <新目录>` |
| 迁移的失败码 | `migrate` 里原样给出：状态根的见 [`runtime.state-migrations`](state-migrations.md)，作品的见 [`runtime.project-migrations`](project-migrations.md) 与 [`canon.conversion`](../canon/conversion.md) | 见那里 |
| `check-failed` | `project check` 报出 `error` 级问题；`--fix` 修完仍有 `error` 级问题 | 按问题逐条改，可修的加 `--fix` |
| `desktop-updating` | 桌面版正在安装更新 | 稍后重试 |
| `unsupported-platform` | `service` 在非 Linux 平台 | 在前台用 `nbook start` |
| `skill-exists` | `integrate` 的目标已存在、内容不同又没给 `--force`（以 2 退出） | 确认后加 `--force` |
| `skill-target-invalid`、`skill-install-failed` | `integrate` 的目标是符号链接或文件（以 2 退出）；写入失败、找不到用户级目录或随包的 Skill（以 1 退出） | 换目录或用 `--dir`，检查权限与安装 |
| `service-failed` | `service` 的 `systemctl --user` 调用失败，或没有 `systemctl` 与用户总线（以 1 退出） | 按说明里的 systemctl 输出处理 |
| 工具的失败码 | 连接类命令里原样透传（`invalid-arguments`、`project-not-found`、`exists` 等） | 见各工具的 Spec |
| 插件管理的失败码 | 见 [`runtime.plugin-install`](plugin-install.md) | 同插件页 |
| 来源与市场的失败码 | 见 [`runtime.plugin-sources`](plugin-sources.md) 与 [`runtime.plugin-marketplace`](plugin-marketplace.md)，原样交出 | 同插件页 |

## 边界与兼容

- 公开接口是命令、选项、退出码、失败码与结果对象的字段；字段只加不改。文本模式的措辞不是接口。警告码（`warnings` 里）也属于接口：`version-differs`、`install-lock-failed`、`instance-unavailable`（`project check` 在实例不应答时退到离线）、`project-missing`、`leftover`、`left-data`（输出 29）。
- 认领套接字上的 `hello` 应答是 [`runtime.server-host`](server-host.md) 的接口，`nbook` 只读它。
- 信任边界：插件以完全信任运行（[`runtime.plugin-install`](plugin-install.md)），`plugin install` 打印这一点；执行命令就算用户确认。

## 验收与 Smoke

1. **启动与再启动。** 在临时状态根上 `nbook start --json`：结果对象写出时 health 为 200、首页可取，“启动时打开”的路由 302 到书架（新状态根上没有上次的作品），浏览器打开的是这条路由；再运行 `nbook --json`（不给子命令）得到同一个 pid、`started: false`，浏览器再打开一次；对第一个发 SIGHUP，以 0 退出，状态根上不再有实例。
2. **不打开浏览器。** `--no-open` 与 SSH 会话里都不打开，SSH 时提示端口转发；SIGINT 以 0 退出。
3. **缺省状态根。** 不给 `--state-root` 与 `NBOOK_STATE_ROOT` 时，状态根是主目录下的平台数据目录，结果对象里的 `stateRoot` 就是它。
4. **等已有实例。** 状态根上的实例还在启动：`start` 提示后等，实例就绪后报告它；实例正在停止：`start` 等它停完后自己启动。
5. **不能用的实例。** 版本不同、开发服务占着：以 1 退出，码分别是 `version-mismatch`、`development-instance`。
6. **用法。** 拼错的命令、不认识的选项、越界的端口、空的 `--state-root` 以 2 退出、码 `usage`；`--version`、`--help`、`help <命令>` 以 0 退出。服务端启动失败时结果对象是 `startup-failed`、以 1 退出。
7. **插件。** 服务端运行时 `nbook plugin install` 一个用 `nbooke build` 构建的插件、`list --json` 列出待生效的安装，重启服务后插件页列出它；降级不带 `--yes` 以 2 退出。
8. **托管入口。** 从 tarball 装好的应用包里，以 `--stop-stdin` 运行 `server/main.js`：认领应答就绪后 `nbook start --json` 报告它（`started: false`、同一个 pid），页面打开书架（新状态根，经“启动时打开”的路由落到书架）；标准输入写 `stop` 或关闭标准输入都以 0 退出；同一状态根上再起一个以 1 退出、致命诊断是 `runtime.state-root.busy`。
9. **状态迁移没有完成。** 状态根的账本里有本版本不认识的迁移时 `nbook start --json`：结果对象是 `startup-failed`、`causes[0].source` 为 `state-migration`、`reason` 为 `newer`，进程以 79 结束、不监听端口；账本读不懂或一条迁移失败时同样是 `startup-failed`，进程以 78 结束；两种情形下认领都已放下（[`runtime/state-migrations.md`](state-migrations.md) 验收 3、4、8）。
10. **立即重启。** `nbook start --json --port 0` 起服务端，经插件管理请求重启：服务端子进程换了一个、两个端口不变、标准输出仍只有第一轮的一个结果对象；带 `--safe-mode` 时重启前后都是安全模式（插件管理给 `restart-unavailable`，不重启）。只对父进程发 SIGINT、SIGTERM、SIGHUP，各以 0 结束、不留子进程；重启的停止还在排空时发 SIGINT，以 0 结束、不再拉起；`SIGKILL` 父进程后子进程有序停止、放下认领；重启时占住原端口，父进程以 1 结束。
11. **命令行重启。** `nbook start --json --port 0` 起服务端；`nbook restart --json` 得到新的 pid、`previousPid` 是原来的，两个端口不变；有一个在跑的工作时不带 `--yes` 以 2 退出并列出它，带 `--yes` 照样重启；没有实例时 `no-instance`；以 `--safe-mode` 起时 `restart-unavailable`、实例照常。

12. **连接与版本。** 状态根上没有实例时 `nbook tool list`、`session`、`context` 以 1 退出、码 `no-instance`，`status --json` 得 `running: false` 且以 0 退出；有实例时 `status --json` 的 `instance` 与 `hello` 应答一致。停用 `nbook.agent` 的实例上连接类命令得 `agent-unavailable`。命令行与实例版本不同时命令照常执行并带 `version-differs` 警告；调用返回 `version-changed` 时以 1 退出、码 `instance-version-differs`；`start` 遇到版本不同的实例仍是 `version-mismatch`。
13. **tool call 端到端。** 真实实例上用 `--args-file -` 调 `canon_write` 写一条设定、调 `canon_read` 读回；参数形如 `{key:` 时以 2 退出并提示 `--args-file -`；参数不符合 schema 时以 1 退出、码 `invalid-arguments`；工具名写完整 id、提供方名与对象方法三种都能调到同一个工具。
14. **重发与超时。** 调用发出后让链路断开：命令行用同一个调用号重发一次，作品里只多一条修订；重发仍无结果时以 1 退出、码 `unknown-outcome` 并写出调用号；`--timeout` 到点以 `unknown-outcome` 退出，实例只收到一次调用。
15. **project 命令。** `project create`、`add`、`list`、`info` 经别名各调一次，结果与外部调用的工具一致；同一调用号重发 `create` 得 `exists`；`project check` 在有实例与没有实例时的内置问题一致，插件检查项离线为 `skipped`；有 `error` 时以 1 退出、码 `check-failed`；`--fix` 对未登记目录得 `project-not-found`，没有实例时得 `no-instance`。
16. **integrate。** 缺省目标不存在时装好（`installed`），再装一次得 `unchanged`；改动其中一个文件后不带 `--force` 以 2 退出、码 `skill-exists`，带 `--force` 得 `replaced`；`--dir` 装到 `<目录>/neuro-book`。`SKILL.md` 的头字段只有 `name` 与 `description`。
17. **service。** Linux 上 `service install` 写出的单元启用后，`service status` 报它在运行；删掉单元里指向的可执行文件后 `status` 的 `unit.stale` 为真；`uninstall` 后单元不在。macOS 与 Windows 上得 `unsupported-platform`。
18. **桌面更新的锁。** 桌面壳持有安装锁时，连接类命令与 `start` 以 1 退出、码 `desktop-updating` 且不留锁；锁打不开时命令照常运行并带 `install-lock-failed` 警告；`start` 运行期间桌面壳取不到安装锁，更新被推迟（见 [`runtime.desktop-update`](desktop-update.md) 验收 8）。
19. **migrate。** 旧格式世界的作品：`--status` 与 `--dry-run` 之后作品逐字节不变，执行后应用打得开，再执行是 `up-to-date`；没给目标而当前目录不是作品以 2 退出、什么都不动；`--state` 在旧布局的状态根上整理数据、写账本并放下认领；`--all` 里一部作品失败不影响后面的，状态根没整理好时作品都不动；`nbook project convert-world` 是不认识的命令，以 2 退出。
20. **命令行停止与标准输入寿命绑定。** `nbook start --json --port 0` 起服务端：`nbook stop --json` 有序停止它，子进程与监管父进程均以 0 退出、不会重新拉起，状态根上不再有实例；没有实例时 `nbook stop` 以 1 退出、码 `no-instance`；有在跑的工作时不带 `--yes` 以 2 退出、码 `confirmation-required` 并带 `work`，带 `--yes` 有序停止。以 `nbook start --watch-stdin` 启动时，关闭父进程的标准输入后服务端与监管父进程有序停止并以 0 退出；不带 `--watch-stdin` 时关闭父进程的标准输入不影响常驻运行。

Smoke：`bun test src/cli` 把命令行与项目宿主构建到临时目录，用真实进程运行场景 1 到 7（场景 7 用临时目录里只有清单的插件，以重启后的实例应答核对登记）；`e2e/app-package.e2e.ts` 用 `scripts/pack-app.ts` 打出的 tarball `bun add -g` 装上 `nbook`，在本机 Chrome 上跑场景 1 的启动与打开作品、场景 7 的安装与重启生效。`bun run release:smoke`（仓库根）用发布前打好的 tarball，在仓库外的临时 `BUN_INSTALL` 下装上应用，跑场景 1 的启动与打开书架、场景 8 的托管入口（装好的包与组装出的桌面载荷各一次），再用 `bunx -p` 装 SDK 生成插件，跑场景 7 的安装与重启生效；发布后 `--from registry` 对 registry 上的版本再跑一遍。

## 实现合同

- **实现 owner 与入口**：application-runtime。入口 `packages/neuro-book/src/cli/main.ts`（commander 的命令表、中文帮助与错误、退出码），打包成应用包的 `server/nbook.js`（与托管入口 `server/main.js` 一次打包、共用 chunk，`scripts/pack-app.ts`），应用包的 `bin` 指向它；`start.ts` 的 `start(context, options)`，`plugin.ts` 的 `listPlugins`、`installPlugin`、`setPluginEnabled`、`uninstallPlugin`，市场命令 `listMarkets`、`addMarket`、`removeMarket`、`refreshMarkets`、`setOfficialMarketEnabled` 与搜索 `searchPlugins`，`state-root.ts` 的 `resolveStateRoot`、`defaultStateRoot`，`output.ts` 的 `CliFailure(code, message, exitCode)` 与 `createOutput(json)`。依赖方向：命令行依赖服务端的认领与进程入口（`src/server/instance.ts` 的 NeuroBook 认领档案，认领本身在 `@notnotype/nb-host/server`；`src/server/process.ts`）和插件平台的插件管理（`createPluginInventory`、`previewInstalledPlugins`）与市场（`createMarkets`、`createMarketSearch`、`syncNoticesFromRegistry`、`readMarketBans`），它们都不依赖命令行。
- **关键不变量**：
  - `start` 在 `nbook` 自己的进程里只问实例（已有实例、等待、不能用的分支，`existing-instance.ts` 的 `awaitFreeStateRoot`）；要运行服务端时由父进程（`supervise.ts` 的 `supervise`，只依赖 Bun 与启动环境快照，不加载服务端、产品清单与 OMP）经 IPC 拉起 `nbook start --serve-child`，认领与服务端都在子进程里（`start.ts`）；子进程只在有 IPC 通道时才带 `--restart-supervised`。停止只经子进程的标准输入转发，“要停”记下后不再拉起，父进程从不以 77 结束。测试从外面请求重启用 `src/server/testing/restart-client.ts`。
  - 状态根的缺省只在命令行这一层定，服务端进程仍要求显式的状态根；`--state-root` 的空串是用法错误，不回落到缺省。
  - 插件子命令与插件页用同一套插件管理与失败码，只写登记表、不连服务端；列表的待生效变化有实例时按实例应答里的启动集合算，没有时按下一次启动算。
  - commander 的错误不让它自己打印，按错误码换成中文、以 2 退出；`--json` 时标准输出只有一个结果对象，提示与诊断走标准错误。
- **合同测试**：`src/cli/cli.test.ts`（真实进程，命令行与项目宿主构建到临时目录：场景 1 到 7）、`src/cli/state-root.test.ts`（三个平台的缺省与取值顺序）；应用包 `scripts/pack-app.test.ts`（含场景 8 的标准输入结束、状态根被占用与打包时托管核对的失败分支）。父进程监管与立即重启（输出 14、场景 10）：`src/cli/cli.test.ts` 的真实进程用例（重启后端口不变与只有一个结果对象、只给父进程发三种信号、排空中发信号、结果对象出现之前对进程组发 SIGINT、`SIGKILL` 父进程、原端口被占、重启那一轮被抢先认领、安全模式、手动运行 `--serve-child`、子进程启动环境），`src/cli/supervise.test.ts`（替身：重启空档收到信号、从不以 77 结束）。`restart`（输出 15、场景 11）：`src/cli/restart.ts`，`cli.test.ts` 的 `nbook restart` 一组（真实进程：没有实例、有工作在跑与 `--yes`、新 pid 与端口不变、文本输出、正在停止、开发实例与 `not-ready`、安全模式与手动运行的 `restart-unavailable`）。插件来源与更新（输出 16）：`cli.test.ts` 的“nbook plugin install 经假 GitHub”与“经本机 git 仓库”两组，以及 `state-not-migrated`、`registry-failed`、`startup-failed` 的几个用例；市场与搜索（输出 17）：`cli.test.ts` 的 `nbook plugin market` 一组与 `plugin search` 用例。
- **实际 smoke**：`bun test src/cli`；`e2e/app-package.e2e.ts`（`bun run test:e2e`）从 tarball 装上 `nbook`，在本机 Chrome 上跑场景 1 与 7；发布前后的 `bun run release:smoke`（`scripts/release/pack-smoke.ts`）在仓库外装上应用与 SDK 跑场景 1 与 7。

## 证据

- 批准依据：开发者 2026-10-24、2026-10-25 与 2026-10-27 的决定，见 [t15 第二期计划](../../../.agents/works/w00027-plugin-platform/tasks/t15-author-api-round2/plan-phase2.md) 的 Context（D1 到 D4）；[ADR 0033](../../adr/0033-app-delivered-as-built-npm-package.md)。；`start` 的父进程监管与立即重启（输出 14、场景 10）依据 [ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md) 决策 6 与开发者 2026-12-08 确认的 [w00038 t02 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t02-restart-now/plan.md)。`restart` 依据开发者 2026-12-08 的决定（[w00038 t05 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t05-author-docs-and-examples/plan.md) 第 0 节第 5 条），实现审查见同一 Task 的 `evidences/impl-review-s3-r1.txt`。
- 批准依据：连接类命令、`tool`、`session`、`context`、`path`、`docs`、作品管理别名、`integrate`、`service`、桌面版终端里的 `nbook` 与更新锁（输出 18 到 26、验收 12 到 18）依据开发者 2026-12-15 的决定（[w00035 Work 决定 7 到 9](../../../.agents/works/w00035-nbook-cli/README.md)、[t01 决定 1 到 6](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/README.md)）与已接受的 [t01 计划](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/plan.md)。
- 批准依据：输出 27（`nbook mcp`）与 28（外部写入的批准）依据 [w00072 t01 计划](../../../.agents/works/w00072-mcp-server/tasks/t01-design-and-impl/plan.md)（开发者 2026-12-20 的答复）。
- 批准依据：输出 29（`nbook migrate`，同时去掉 `project convert-world`、不留别名）依据开发者 2026-12-24 的决定。
- 实现入口：[`main.ts`](../../../packages/neuro-book/src/cli/main.ts)、[`start.ts`](../../../packages/neuro-book/src/cli/start.ts)、[`stop.ts`](../../../packages/neuro-book/src/cli/stop.ts)、[`plugin.ts`](../../../packages/neuro-book/src/cli/plugin.ts)、[`state-root.ts`](../../../packages/neuro-book/src/cli/state-root.ts)、[`supervise.ts`](../../../packages/neuro-book/src/cli/supervise.ts)、[`existing-instance.ts`](../../../packages/neuro-book/src/cli/existing-instance.ts)、插件来源的出口与镜像表 [`egress.ts`](../../../packages/neuro-book/src/cli/egress.ts)；外部 Agent 调用的连接类命令（输出 18 到 26）：[`instance.ts`](../../../packages/neuro-book/src/cli/instance.ts)、[`status.ts`](../../../packages/neuro-book/src/cli/status.ts)、[`tool.ts`](../../../packages/neuro-book/src/cli/tool.ts)、[`session.ts`](../../../packages/neuro-book/src/cli/session.ts)、[`docs.ts`](../../../packages/neuro-book/src/cli/docs.ts)、[`project.ts`](../../../packages/neuro-book/src/cli/project.ts)、[`project-check.ts`](../../../packages/neuro-book/src/cli/project-check.ts)、[`integrate.ts`](../../../packages/neuro-book/src/cli/integrate.ts)、[`skill-install.ts`](../../../packages/neuro-book/src/cli/skill-install.ts)、[`service.ts`](../../../packages/neuro-book/src/cli/service.ts)、[`install-use.ts`](../../../packages/neuro-book/src/cli/install-use.ts)、[`external.ts`](../../../packages/neuro-book/src/cli/external.ts)、[`mcp.ts`](../../../packages/neuro-book/src/cli/mcp.ts)、[`migrate.ts`](../../../packages/neuro-book/src/cli/migrate.ts)
- 合同测试：[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)、[`state-root.test.ts`](../../../packages/neuro-book/src/cli/state-root.test.ts)、[`pack-app.test.ts`](../../../packages/neuro-book/scripts/pack-app.test.ts)、[`supervise.test.ts`](../../../packages/neuro-book/src/cli/supervise.test.ts)、[`external.test.ts`](../../../packages/neuro-book/src/cli/external.test.ts)、[`instance.test.ts`](../../../packages/neuro-book/src/cli/instance.test.ts)、[`service.test.ts`](../../../packages/neuro-book/src/cli/service.test.ts)、[`skill-install.test.ts`](../../../packages/neuro-book/src/cli/skill-install.test.ts)、[`install-use.test.ts`](../../../packages/neuro-book/src/cli/install-use.test.ts)、[`mcp.test.ts`](../../../packages/neuro-book/src/cli/mcp.test.ts)、[`migrate.test.ts`](../../../packages/neuro-book/src/cli/migrate.test.ts)
- Smoke：[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)（`bun test src/cli`）、[`app-package.e2e.ts`](../../../packages/neuro-book/e2e/app-package.e2e.ts)（`bun run test:e2e`）、[`pack-smoke.ts`](../../../scripts/release/pack-smoke.ts)（`bun run release:smoke`）
