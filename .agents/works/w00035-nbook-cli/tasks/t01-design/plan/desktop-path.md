# 分文件：桌面版把 nbook 放上 PATH（主计划第 7 节，切片 S7）

决定 3。照桌面快捷方式（`runtime.desktop-shell` 输出 33）与开机自启（输出 27）的写法。第一版只做 Windows（Linux 没有桌面版，F10；macOS 见主计划待确认 1）。事实编号同主计划。

## 设置与向导

- `nbook.desktop` 新配置项“在终端里使用 nbook”（`terminalCommand`，布尔，缺省开），声明在 `src/plugins/desktop/shared/contracts.ts`，紧挨 `desktopShortcut`（F11）；说明写“开着时可以在命令行与 Claude Code、Codex 这类工具里运行 nbook；已打开的终端要重开才生效；卸载前先关掉”。值的来路同输出 25：页面把有效值交给壳，壳缓存在 `settings-cache.json`。
- 首次启动向导“桌面”步（输出 34 第 3 步）多一行开关，放在“桌面快捷方式”之后；显示条件同前两行（安装版且状态根来自缺省位置），说明一句“在终端里输入 nbook 就能用”。macOS 上这一行与设置项都隐藏。
- 只对安装版、且状态根来自缺省位置的运行生效（安装事实，F8）：便携版、开发构建、设了 `NBOOK_STATE_ROOT` 的运行不写也不删，开着时在壳的日志里说明。缺省状态根的要求还保证脚本里的 `nbook` 用的状态根正是桌面版这一个（`nbook` 的平台缺省与桌面版缺省相同，`desktop-shell` 输入与前置条件）。

## 代码位置

- 核心（纯判定与串行，同 `src/desktop/desktop-shortcut.ts`）：新 `src/desktop/terminal-command.ts`：`terminalCommandPlan(value, facts)` 决定做不做、做哪一个（ensure-present、ensure-absent）；`createTerminalCommandSync(port, log)` 按收到的顺序一次做一件，壳进入停止中后不再做新的，在做的那一次至多等 5 秒；第一次收到值时也做一次（开着时补写，更新换上后路径不变也照写一遍，见下文）。`editUserPath(raw, dir, op)` 是纯函数，做 `Path` 字符串的增删（规则见下）。
- Windows 端口：新 `desktop/src/bun/terminal-command.ts`：写脚本文件用 node 的文件接口（先写临时名再改名，内容相同不写）；读写 `Path` 用固定 PowerShell 脚本（同快捷方式端口：路径与动作经环境变量传，`-EncodedCommand` 交给 PowerShell，重查与改在同一条命令里，F9）；广播用 `desktop/src/bun/win32.ts` 里已有的 `user32.dll` FFI 加一个 `SendMessageTimeoutW`。
- 接线：`desktop/src/bun/index.ts` 在建快捷方式同步的同一处（F8）按同一个判据建它，交给 `DesktopShell`，壳在收到页面交来的值时调用。

## 启动脚本

- 目录：`<状态根>\bin\`（缺省 `%LOCALAPPDATA%\NeuroBook\bin\`）。这个目录只放这两个文件，加进 `Path` 只多出 `nbook` 一个命令。
- `nbook.cmd`（cmd、PowerShell 经 `PATHEXT` 找到它）：
  ```bat
  @"%LOCALAPPDATA%\io.github.notnotype.neurobook\stable\app\bin\bun.exe" "%LOCALAPPDATA%\io.github.notnotype.neurobook\stable\app\Resources\app\neurobook\server\nbook.js" %*
  ```
  路径用 `%LOCALAPPDATA%` 相对写，文件里只有 ASCII：cmd 按控制台代码页读批处理，用户名是中文时字面路径会读坏（推断，Windows 验收时用中文用户名核对）。频道目录名取自本次运行的应用标识与频道；算出的通道根不在 `%LOCALAPPDATA%` 下时不写，记诊断。
- `nbook`（不带扩展名，`#!/bin/sh`，给 Git Bash；Claude Code 在装了 Git for Windows 时用 Git Bash 跑命令，F18；npm 的全局命令同样三种都写，F17）：`exec "$LOCALAPPDATA/…/bun.exe" "$LOCALAPPDATA/…/server/nbook.js" "$@"`；Git Bash 里 Windows 路径与正斜杠混用能否被正确交给 Bun，Windows 验收时核对。不写 `.ps1`：PowerShell 会因执行策略拒绝它，`.cmd` 已够用。
- 为什么更新后仍指对：Electrobun 的更新替换通道根下 `app\` 的内容，路径不变；Bun 与 `server\nbook.js` 都在 `app\` 里（F7）。脚本不随版本变；壳每次启动在第一次收到“开”时照样核对一遍内容（不同才写），覆盖用户或旧版本改坏的情形。
- 版本一致：脚本跑的就是装着的这个版本的 `nbook`，与桌面实例同版本，不会遇到分文件 external 的版本警告。

## 写当前用户的 `Path`

- 读：`[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)`，`GetValue('Path', '', 'DoNotExpandEnvironmentNames')` 取原文（保留 `%USERPROFILE%` 这类引用），`GetValueKind('Path')` 取类型；没有这个值时当空串、类型按 `ExpandString`。
- 改：`editUserPath`：按 `;` 切分，去掉空段之外原样保留每一段；比较时把每段展开环境变量、去掉首尾引号与末尾 `\`、不分大小写；已有等价的一段就不动（`present`）；没有就追加到**末尾**：不抢在用户自己装的 `nbook`（npm、bun 的全局目录）前面，与 npm 全局 `nbook` 的先后交给 PATH 顺序（决定 3 的已知限制）。删除时只去掉与本目录等价的段，其余逐字不变。
- 写：`SetValue('Path', $new, <原来的类型>)`：原来是 `REG_EXPAND_SZ` 的仍是它（F14），原来是 `REG_SZ` 的不改类型；写的是本目录的展开后的绝对路径（不依赖类型能否展开）。不用 `setx`：它截到 1024 字符并把引用展开写死（F12）；不用 .NET 的 `SetEnvironmentVariable`：会把类型改成 `REG_SZ`（F14）。
- 广播：写成功后 `SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, "Environment", SMTO_ABORTIFHUNG, 5000, …)`（F13），让资源管理器取新环境；之后从开始菜单、资源管理器新开的终端能找到 `nbook`。已开的终端、以及自己缓存环境的终端程序（Windows Terminal、VS Code 已开的窗口，推断）要重开。
- 结果：`added`、`present`、`removed`、`absent`、`failed`；读写失败、广播超时只记诊断，不影响运行，这次不写也不删。`Path` 原文超过 32,767 字符（单个变量上限，F13）时不写、记诊断。

## 关掉时

删掉 `bin\` 下这两个文件（只删这两个名字），从 `Path` 里去掉本目录那一段，广播。只删等价于本目录的段：用户手工加的别的目录不动。

## 已知限制（写进 Spec）

- 卸载清不掉：Electrobun 的卸载程序没有挂钩子的接口（同开机自启，`desktop-shell` 边界里那一条），`Path` 里留下本目录、脚本留在状态根（卸载不删状态根），之后运行 `nbook` 报找不到 `bun.exe`。设置说明提示卸载前先关掉。
- 与 npm、bun 全局装的 `nbook` 谁先谁后看 PATH 顺序：系统 `Path` 总在用户 `Path` 前面，用户 `Path` 里本目录在末尾。
- 已开的终端要重开。
- 更新换上的那几秒里调用会失败（`app\` 正在替换）。
- 升级上来的老用户不再看向导：配置项缺省开，升级后第一次启动就加上（同快捷方式的缺省开）；他们可以在设置里关。

## Spec（`runtime.desktop-shell`，归 w00046）

- 输出 25 的配置项列表加“在终端里使用 nbook”。
- 新输出（接在 33 之后编号由写 Spec 时定）“终端里的 nbook（planned）”：上面的设置、脚本、`Path`、广播、关掉、判据与已知限制。
- 输出 34 第 3 步：三行变四行，前三行在安装版且缺省状态根时出现。
- 失败表：“`Path` 写不进或脚本写不出”→ 记诊断 → 用户自己把 `<状态根>\bin` 加进 PATH，或改用 npm 装的 `nbook`。
- 验收：安装版打开设置：`bin\` 下有两个文件、用户 `Path` 末尾多一段、类型仍是 `REG_EXPAND_SZ`、原有的 `%…%` 引用原样；新开 cmd、PowerShell、Git Bash 里 `nbook --version` 与桌面版同版本；关掉后两个文件与那一段都没了，其余不变；设了 `NBOOK_STATE_ROOT` 的运行不写。
- `runtime.cli` 输入与前置条件加一句：桌面版安装后可以经这个设置得到 `nbook`。
- 协调：开工前在 w00046 README 记一行；w00046 t02 的输出 33、34 晋升核对时把这一条一起核。

## 测试

- 核心单测：`terminalCommandPlan` 的判据表（安装版、便携、dev、设了状态根、macOS）；串行与停止中不做新的；`editUserPath`：空串、末尾带 `;`、已有等价项（大小写、末尾 `\`、带引号、写成 `%LOCALAPPDATA%\NeuroBook\bin`）、删除只去本目录、其它段逐字不变。
- 脚本内容单测：生成的两个文件的文字（ASCII、引号、`%*` 与 `"$@"`）。
- 向导：`FirstRunWizard.dom.test.ts` 加第四行的显示条件；`desktop-first-run` e2e 加一行的可见性。
- 真机：交开发者在 pc-notype 的安装版上按 Spec 验收走一遍（含中文用户名时的 cmd、Git Bash）。
