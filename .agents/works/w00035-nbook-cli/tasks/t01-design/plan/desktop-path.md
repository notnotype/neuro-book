# 分文件：桌面版把 nbook 放上 PATH（主计划第 7 节，切片 S7）

决定 3。照桌面快捷方式（`runtime.desktop-shell` 输出 33）与开机自启（输出 27）的写法。第一版只做 Windows（Linux 没有桌面版，F10；macOS 按主会话推荐先不做）。事实编号同主计划。

## 设置与向导

- `nbook.desktop` 新配置项“在终端里使用 nbook”（`terminalCommand`，布尔），声明在 `src/plugins/desktop/shared/contracts.ts`，紧挨 `desktopShortcut`（F11）。**缺省关**（处理 12(a)）：`Path` 是持久的全局环境、卸载清不掉，升级上来的老用户没见过向导（向导按 `first-run` 记录只出现一次，G23），不该升级后被静默改掉。说明写“开着时可以在命令行与 Claude Code、Codex 这类工具里运行 nbook；已打开的终端要重开才生效；卸载前先关掉”。值的来路同输出 25：页面把有效值交给壳，壳缓存在 `settings-cache.json`。
- 首次启动向导“桌面”步（输出 34 第 3 步）多一行开关，放在“桌面快捷方式”之后，**初值开**；按“下一步”离开这一步时把这一行显示的值写进用户层（与这一步别的开关同一时机；跳过向导的不写，保持缺省关）。新装经向导的用户因此是开。显示条件见下一条；说明一句“在终端里输入 nbook 就能用”。macOS 上这一行与设置项都隐藏。
- **生效条件**：正式标识（`OFFICIAL_DESKTOP_IDENTIFIER`，G4）、安装版、状态根来自缺省位置（安装事实，F8）。测试标识（`NBOOK_DESKTOP_IDENTIFIER` 换过的）、便携版、开发构建、设了 `NBOOK_STATE_ROOT` 的运行不写也不删，开着时在壳的日志里说明（处理 12(b)：测试包与正式包共用缺省状态根，各写各的会轮流把脚本改指自己，关掉一个还会删另一个依赖的项；同协议注册只在正式标识下做，`index.ts:813`）。设置项与向导那一行只在生效条件成立时出现。

## 代码位置

- 核心（纯判定、串行与编辑，同 `src/desktop/desktop-shortcut.ts`）：新 `src/desktop/terminal-command.ts`：
  - `terminalCommandPlan(value, facts)`：做不做、做哪一个（ensure-present、ensure-absent）；`facts` 含平台、安装版、缺省状态根、是否正式标识。
  - `launcherScripts({channelRoot, localAppData})`：生成两个脚本的文字；通道根不在 `%LOCALAPPDATA%` 下时交回 null（不写，记诊断）。频道目录名只从本次运行的通道根算，不写固定串（处理 12(d)）。
  - `editUserPath(raw, dir, op, expand)`：`Path` 字符串的增删，规则见下；`expand` 由端口给（用壳进程的环境展开 `%变量%`）。
  - `createTerminalCommandSync(port, log)`：按收到的顺序一次做一件，壳进入停止中后不再做新的，在做的那一次至多等 5 秒（这次等的是 PowerShell 子进程，壳主线程不阻塞，见下文）；第一次收到值时也做一次（开着时补写）。
- Windows 端口：新 `desktop/src/bun/terminal-command.ts`：写脚本文件用 node 的文件接口（先写临时名再改名，内容相同不写）；`Path` 的读与写各是一条固定 PowerShell 命令（同快捷方式端口：参数经环境变量传，`-EncodedCommand`，F9），异步起子进程，单次至多 20 秒，超时杀掉记诊断。
- 接线：`desktop/src/bun/index.ts` 在建快捷方式同步的同一处（F8）按同一个判据建它，交给 `DesktopShell`。

## 写当前用户的 `Path`（处理 2、3）

拼接规则只有一份，在 TS 的 `editUserPath` 里、被单测；PowerShell 只做读、比较后写与广播，不含拼接规则：

1. **读**（PowerShell）：`[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')`，`GetValue('Path', '', 'DoNotExpandEnvironmentNames')` 取原文、`GetValueKind('Path')` 取类型，以 JSON 交回；没有这个值时原文是空串、类型按 `ExpandString`。
2. **算**（TS）：`editUserPath`：按 `;` 切分，去掉空段之外原样保留每一段；比较时每段展开环境变量、去掉首尾引号与末尾 `\`、不分大小写；有等价的一段就是 `present`，不写；没有就追加到**末尾**（不抢在用户自己装的 `nbook` 前面）。删除时只去掉与本目录等价的段，其余逐字不变；没有就是 `absent`。写进去的是本目录展开后的绝对路径。结果超过 32,767 字符（F13）时不写、记诊断。
3. **比较后写并广播**（PowerShell，一条命令）：参数是读到的原文、新值、原类型。重新读一次原文，与第 1 步的不同就不写、交回 `changed`（别的程序在这中间改过）；相同就 `SetValue('Path', $new, <原类型>)`（`REG_EXPAND_SZ` 仍是它，F14），然后在同一个进程里用 `Add-Type` 声明 `SendMessageTimeout` 的 P/Invoke，`SendMessageTimeout(HWND_BROADCAST, WM_SETTINGCHANGE, 0, "Environment", SMTO_ABORTIFHUNG, 5000, …)`（F13），交回 `written` 或 `written-broadcast-timeout`。
4. 得到 `changed` 时 TS 从第 1 步重来，至多 3 次，仍不成记诊断。

- 为什么广播不在壳里做：`desktop/src/bun/win32.ts` 开头写明窗口归 Electrobun 的原生 UI 线程，跨线程同步发消息会等那个线程，而它可能在等 Bun 主线程，所以那个文件一律用 `PostMessageW`；`HWND_BROADCAST` 会向壳自己的窗口同步发，正是这条死锁路径，且 5000 毫秒是每个窗口的上限、不是总时限（审查发现 2）。放进 PowerShell 子进程后壳只等一个子进程。
- 先读后比较再写，读与写之间的空档里别的程序（安装器、nvm）改过 `Path` 时不会被覆盖，只是重来；比较与写在同一个 PowerShell 进程里，剩下的空档只有几毫秒（写进已知限制）。不用 `setx`（F12）、不用 .NET `SetEnvironmentVariable`（F14）。
- 已开的终端、自己缓存环境的终端程序（Windows Terminal、VS Code 已开的窗口，推断）要重开。
- 结果：`added`、`present`、`removed`、`absent`、`failed`；读写失败、广播超时只记诊断，不影响运行。

## 启动脚本

- 目录：`<状态根>\bin\`（缺省 `%LOCALAPPDATA%\NeuroBook\bin\`），只放这两个文件。
- `nbook.cmd`（cmd、PowerShell 经 `PATHEXT` 找到它），只含 ASCII，路径以 `%LOCALAPPDATA%` 起头（cmd 按控制台代码页读批处理，中文用户名的字面路径会读坏，推断，验收核对）。退出照 npm cmd-shim（处理 12(c)，G19），免得 Ctrl-C 时问“终止批处理操作吗”，`nbook start` 的“按 Ctrl-C 停止”照常：
  ```bat
  @ECHO off
  SETLOCAL
  SET "_prog=%LOCALAPPDATA%\<标识>\<频道>\app\bin\bun.exe"
  SET "_entry=%LOCALAPPDATA%\<标识>\<频道>\app\Resources\app\neurobook\server\nbook.js"
  endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%_entry%" %*
  ```
  `<标识>\<频道>` 由 `launcherScripts` 从通道根算出，实际只会是正式标识。`endLocal` 之后 `%_prog%` 仍能展开，是因为整行在执行前已经展开（cmd-shim 同样依赖这一点）。
- `nbook`（不带扩展名，`#!/bin/sh`，给 Git Bash，F17、F18）：`exec "$LOCALAPPDATA/<标识>/<频道>/app/bin/bun.exe" "$LOCALAPPDATA/<标识>/<频道>/app/Resources/app/neurobook/server/nbook.js" "$@"`；Git Bash 里正斜杠与 Windows 路径能否交给 Bun，验收核对。不写 `.ps1`（执行策略会拒绝它）。
- 更新后仍指对：更新替换通道根下 `app\` 的内容，路径不变（F7）；壳每次启动第一次收到“开”时核对一遍内容（不同才写）。
- 版本一致：脚本跑的就是装着的这个版本，与桌面实例同版本。

## 终端里的 nbook 与桌面更新（处理 11）

- **问题**：更新器换上时整个替换 `app\`，正在运行的 `bun.exe` 换不掉；“在用这份安装”以前只数壳（G1），终端里经脚本跑着的 `nbook start`、以后的 `nbook mcp` stdio 桥占着同一个 `bun.exe`，壳却照常发起换上，换上程序等约 5 分钟后失败、还原，用户只看到“更新没有完成”。
- **改法**：让这些 `nbook` 也登记在用，用壳已有的那把锁（G2）。新 `src/cli/install-use.ts`，`main.ts` 解析命令之前调用（`--version`、`--help` 也调，简单起见）：
  - 判据：`process.execPath` 的上一级是 `bin`、再上一级是 `app`，并且 `<通道根>\nbook-install.lock` 已经存在（通道根 = `bin` 的上上级）；不满足就什么都不做（npm 装的 `nbook` 用的是用户自己的 Bun，不满足）。锁文件不存在时不建：不为随便一个目录建锁文件。
  - 满足时 `tryLock(<锁文件>, {shared: true})`（nb-flock，G3；应用已依赖它，`skill init` 在命令行进程里已经用它，G8），持有到进程退出。
  - 拿不到（壳正持有独占在发起换上）：立即以 1 退出、码 `desktop-updating`，说明“NeuroBook 正在更新，稍后再试”。不等：这时多跑一秒都在占着要被替换的文件（壳那边等 30 秒是因为它要接着启动，命令行没有这个需要）。
- **效果**：壳启动时有 `nbook` 持共享锁，取不到独占，这次不换、照常启动旧版本、保留更新，下一次启动再试（desktop-update 输出 8 第一条，已有行为）。短命令只持锁一两秒，几乎碰不上；长驻的 `nbook start`、stdio 桥开着时更新一直推迟到它们关掉后的下一次启动（待确认 1）。壳退出后到换上之间新起的 `nbook` 与“换上进行中又打开旧程序”同一种情形（desktop-update.md:52），短命令很快退出，换上照常完成。
- **否决的做法**：脚本把 `bun.exe` 复制到 `bin\` 下按版本命名的副本再运行：约 100 MB，并且 `nbook.js` 与它旁边的 chunk 同样在 `app\` 里，要连 `server\` 一起复制才完整；更新时“在用”之外再多一套要清理的副本。让壳在发起换上前列出占用 `app\` 的进程：要枚举进程与打开的文件，Windows 上需要额外的系统接口，且只是提示、挡不住。

## 关掉时

删掉 `bin\` 下这两个文件（只删这两个名字），从 `Path` 里去掉本目录那一段（同上面的读、算、比较后写并广播）。

## 已知限制（写进 Spec）

- 卸载清不掉（同开机自启，Electrobun 的卸载程序没有钩子），之后运行 `nbook` 报找不到 `bun.exe`；设置说明提示卸载前先关掉。
- 与 npm、bun 全局装的 `nbook` 谁先谁后看 PATH 顺序：系统 `Path` 在用户 `Path` 前面，本目录在用户 `Path` 末尾。
- 已开的终端要重开。
- 终端里开着长驻的 `nbook`（`start`、以后的 MCP 桥）时，桌面更新推迟到它关掉之后的下一次启动；壳正在发起换上的那几秒里，`nbook` 以 `desktop-updating` 退出。
- 比较与写之间几毫秒的空档里别的程序改 `Path`，那次改动会被覆盖。
- 升级上来的老用户缺省关，要在设置里打开。

## Spec（归 w00046）

- `runtime.desktop-shell`：输出 25 的配置项加“在终端里使用 nbook”；新输出“终端里的 nbook（planned）”：设置、生效条件、脚本、`Path`、广播、关掉、已知限制；输出 34 第 3 步三行变四行，第四行初值开、离开这一步时写入；失败表：“`Path` 写不进或脚本写不出”→ 记诊断 → 用户自己把 `<状态根>\bin` 加进 PATH，或改用 npm 装的 `nbook`；验收见下。`runtime.cli` 输入与前置条件加一句：桌面版安装后可以经这个设置得到 `nbook`；失败码加 `desktop-updating`。
- `runtime.desktop-update`：术语“安装的使用与换上”加上“由这份安装的 Bun 运行的 `nbook` 进程”；失败表“换上时安装被占用”的情形里写明含终端里的 `nbook`。
- 协调：开工前在 w00046 README 记一行；w00046 t02 的输出 33、34 晋升核对时把这一条一起核。

## 测试

- 核心单测：`terminalCommandPlan` 的判据表（正式与测试标识、安装版、便携、dev、设了状态根、macOS）；串行与停止中不做新的；`editUserPath`：空串、末尾带 `;`、已有等价项（大小写、末尾 `\`、带引号、写成 `%LOCALAPPDATA%\NeuroBook\bin`）、删除只去本目录、其它段逐字不变、超长不写；`launcherScripts`：频道目录取自通道根（stable 与别的频道各一例）、通道根不在 `%LOCALAPPDATA%` 下交回 null、文字只含 ASCII、`%*` 与 `"$@"`、cmd-shim 那一行。
- 读、比较后写的重试：端口用替身交回一次 `changed`，断言重读重算后写入；替身只替 PowerShell 这一层（真实的拼接规则跑的是上线的那份）。PowerShell 脚本里的比较与写只在 Windows 真机验（验收写明）。
- 命令行取锁：`install-use.test.ts` 在临时目录里造 `<根>/app/bin/` 与锁文件，用真实子进程以那个路径为 `execPath` 的条件跑（或把判据函数与取锁分开测）：锁文件在时子进程持共享锁、另一进程取独占失败；另一进程先持独占时命令行以 `desktop-updating` 退出；锁文件不在时不建、不取。
- 向导：`FirstRunWizard.dom.test.ts` 加第四行的显示条件与初值；`desktop-first-run` e2e 加一行的可见性。
- 真机：交开发者在 pc-notype 的安装版上按 Spec 验收走一遍：开关切换后两个文件与 `Path` 末尾那一段出现、消失，类型仍是 `REG_EXPAND_SZ`、原有的 `%…%` 引用原样；新开 cmd、PowerShell、Git Bash 里 `nbook --version` 与桌面版同版本；`nbook start` 里按 Ctrl-C 不出现“终止批处理”的问句；中文用户名；测试标识的包不写；已下载更新、终端里开着 `nbook start` 时重启桌面版不换上，关掉后再重启换上。
