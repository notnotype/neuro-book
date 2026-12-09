# Electrobun 2.0.6 到 2.0.8：仓库依赖逐项核对

调研日期 2026-12-09，只读。上游源码取自 `blackboardsh/electrobun`（标签 v2.0.6、v2.0.7、v2.0.8）与 `blackboardsh/hutch`（v0.29.0、v0.30.0、v0.31.0）的本地克隆；文中 `U6` 指 v2.0.6、`U8` 指 v2.0.8，链接形如 `https://github.com/blackboardsh/electrobun/blob/v2.0.8/<路径>#L<行>`。未在 Windows 上构建或运行过 2.0.8，凡写“推断”的都是读源码得出，“没查到”是指没搜到。

## 总判断

1. **2.0.8 是带 argv 转发的最早稳定版，2.0.7 没有**（U7 的 `package/src/launcher/` 里没有 `arguments.zig`，`main.zig` 只把运行时与脚本交给子进程）。转发在 2.0.8-beta.1（提交 6d768cd6，2026-11-22）进入，Windows 命令行的完整引号处理与 stdio 句柄白名单在 2.0.8-beta.6（提交 99738ac7，2026-11-28）补齐。2.0.9 到 2026-12-08 还只有 beta（v2.0.9-beta.24）。所以“更小的版本”没有：要么 2.0.8，要么不升。
2. **建议升 2.0.8，但不是只改一个版本号。** 必改的有一处会让便携版启动失败的代码（下面第 2 节第 1 项，推断）、一处发布清单的取舍（Hutch 版本，第 9 节）、一批写着 “2.0.6” 的注释与 Spec 句子。其余行为多数不变，几处变了的对我们是中性或更好（hiddenInset 样式、新窗口请求）。
3. **升级前要在 Windows 上重测的**：便携包能否启动；自动更新全流程（检查、下载、启动时换上、结果文件）；最大化与最小尺寸；托盘；Ctrl 点击与弹窗；更新检查走不走代理。

## 1. 仓库里写死 2.0.6 的位置与它依赖的行为

| 位置 | 依赖的行为 |
| --- | --- |
| `packages/neuro-book/desktop/hutch.config.ts:5` | 固定 `electrobun.version`；Hutch 0.29.0 在 `package.json` 的 `config.hutch`；注释写“Hutch 0.29.0 设了 HTTPS_PROXY 时下载会失败” |
| `desktop/README.md:3`、`:32` | 端口接到 2.0.6；升级时要复测 hiddenInset 最大化、`app-region`、最小尺寸与窗口过程链 |
| `desktop/scripts/build-variant.ts:31-39` | Hutch 稳定版产物名（Artifact Names）：更新清单与完整包带 `stable-<os>-<arch>-` 前缀，必须有 `update.json` 与 `update-v2.json`，清单取 `update-v2.json` |
| `desktop/src/bun/preload.ts:4` | 2.0.6 在 Windows 上没处理 WebView2 的新窗口请求；Ctrl 点击由 SDK 预加载发 `new-window-open` |
| `desktop/src/bun/desktop-shortcut.ts:3` | 照 `createWindowsShortcutFile`、`deleteWindowsShortcutIfTargets` 的 PowerShell WScript.Shell 做法 |
| `desktop/src/bun/win32.ts:2` 与 `:94-107`（`adoptCustomFrame`） | hiddenInset 窗口缺 `WS_SYSMENU/MINIMIZEBOX/MAXIMIZEBOX`，壳补样式；`WM_GETMINMAXINFO` 只管 `WS_POPUP` |
| `desktop/src/bun/min-size.c:2` | 没有 minWidth/minHeight；壳用 `GWLP_WNDPROC` 子类化 |
| `desktop/src/bun/index.ts:17` | `Tray.setVisible` 隐藏后再显示沿用 id 与菜单，所以用 `remove()` 再新建 |
| `index.ts:20`、`:127-173` | `UpdaterPort` 用 `Updater.getLocalInfo/appDataFolder/checkForUpdate/downloadUpdate/updateInfo/getStatusHistory/applyUpdate`；不靠事件判断结果；`applyUpdate` 之后看有没有 `launching-new-version` |
| `index.ts:185` | 换上程序复制成 `%TEMP%\electrobun-update-<事务号>.exe`（`copyUpdateHelper`），用 `tasklist` 认映像名 |
| `index.ts:315` | `win.on` 没有解绑，所以用全局 `resize` 监听按窗口 id 查表 |
| `index.ts:351-362` | `will-navigate` 载荷是 JSON 字符串 `{url, allowed}`；`new-window-open` 由 SDK 解成对象；Ctrl 点击与按住 Ctrl 的前端路由跳转经 `new-window-open` |
| `index.ts:640` | macOS 的 `activate` 不还原最小化窗口，壳先 `unminimize` |
| `index.ts:667-680` | `before-quit` 同步否决；`Updater.getLocalInfo()` 不抛错 |
| `src/desktop/install-facts.ts:5` | 2.0.6 对开发构建也会推出 dev 通道根，Windows 上只比 exe 目录的上上级是不是标识目录（`resolveInstalledChannelRootForPlatform`） |
| `src/desktop/update-install.ts:39`、`:264-290`（`scanApplyResults`） | `.electrobun-update-<32 位十六进制>.result.json` 的位置、九个字段、八个 phase、`success === (phase === "complete")`、64 KiB、1024 条目、64 个文件 |
| `desktop/scripts/smoke/windows.ts:271` | 同样的结果文件名正则 |
| `src/desktop/update.test.ts:564`、`update-install.test.ts:3`、`:357` | 以 2.0.6 的格式造结果文件 |
| `docs/specs/runtime/desktop-shell.md:19` | 安装程序按当前用户装、不要管理员权限、没有选项页、英文进度框；安装位置固定 |
| `desktop-shell.md:30`、`:102`、`:103`、`:321` | 内嵌页面弹窗是已知限制；补样式；没有最小尺寸接口；`hiddenInset` 的 `WM_NCCALCSIZE`、`WM_GETMINMAXINFO` 行为 |
| `docs/specs/runtime/desktop-update.md:31`、`:118` | 换上程序等旧程序约 5 分钟（实测）；适配层用 2.0.6 的 `Updater` |
| 未写版本号但依赖的 | `release/` 脚本与发布清单：`scripts/release/github-release.ts:53,67`、`verify-update-feed.ts:122-134,177`、`desktop/scripts/smoke-update.ts:86`、`scripts/smoke/windows.ts:124-128`（卸载项 `HKCU\...\Uninstall\<标识>.stable`） |

## 2. 更新器：换上结果文件与 Updater API（变化最大）

**上游事实**：2.0.7 起更新器从 TypeScript（U6 `package/src/sdks/main/core/Updater.ts` 2500 多行）整体搬到 Zig 核心（U8 `package/src/core/updater.zig`、`updater_protocol.zig`、`updater_results.zig`、`updater_handoff.zig`），`Updater.ts` 只剩 14 行门面，逻辑在 `UpdaterClient.ts`。2.0.7 更新日志写明保持公开 API 与 `before-quit` 批准行为不变。

- **结果文件位置与文件名：不变。** 仍是通道根下 `.electrobun-update-<32 位十六进制>.result.json`（U8 [`updater_handoff.zig#L258`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_handoff.zig#L258)、[`updater_results.zig#L9-L10`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_results.zig#L9)；U6 [`Updater.ts#L248-L250`](https://github.com/blackboardsh/electrobun/blob/v2.0.6/package/src/sdks/main/core/Updater.ts#L248)）。
- **格式：不变。** 写结果的换上程序是 `extractor`，`ApplyUpdateResult` 九个字段两版逐行相同（U6 [`extractor/main.zig#L301-L311`](https://github.com/blackboardsh/electrobun/blob/v2.0.6/package/src/extractor/main.zig#L301)，U8 [`#L473-L483`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/extractor/main.zig#L473)）。校验也等价：Zig 版 [`updater_protocol.zig#L88-L98`、`#L181-L186`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_protocol.zig#L181) 与 U6 [`validateNativeUpdateResult`（L852）](https://github.com/blackboardsh/electrobun/blob/v2.0.6/package/src/sdks/main/core/Updater.ts#L852) 一样：`schema_version` 为 1、八个 phase、消息 1 到 4096 字节且无控制字符、`success` 等于 `phase == complete`；扫描上限 1024 条目、64 个文件、64 KiB 也一致（`updater_results.zig#L11-L15`）。结论：`scanApplyResults` 与 `RESULT_*` 常量不用改，注释里“2.0.6 `Updater.ts` 的 `scanNativeUpdateResults`”要改成指 `updater_results.zig`。
- **旧结果文件的清理：行为相同。** U6 `cleanupOlderNativeUpdateResults`（L1156）在换上前删更旧的合格结果；U8 [`updater.zig#L569`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater.zig#L569) 调 `results.cleanupOlder`（`updater_results.zig#L139`）同样只在换上发起时、扫描没被截断时删。
- **“已观察”标记：不变**，仍是 `.electrobun-observed-update-result.json`（`updater_results.zig#L8`；U6 L248）。壳不写它，不受影响。
- **换上程序副本：名字与位置不变**（`%TEMP%\electrobun-update-<事务号>.exe`），实现从 TS 的 `copyUpdateHelper`（U6 L1651）搬到 Zig 的 `copyHelper`（U8 [`updater_handoff.zig#L428`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_handoff.zig#L428)）。Windows 上仍经计划任务拉起（`schtasks.exe`，`updater_handoff.zig#L484`；U6 的 `WindowsUpdateTask.ts` 被删）。所以 `updateHelperRunning` 用 `tasklist` 匹配 `electrobun-update-` 仍成立。等旧程序的时间常量两版都是 120 秒（`extractor/main.zig` U6 L59、U8 L230），“约 5 分钟”是之前的实测总时长，没发现代码变化，仍需实测。
- **`launching-new-version` 状态：仍有**（`updater.zig#L581`），`UpdateStatusType` 列表也没删（`UpdaterTypes.ts#L30`）。适配层按它判断“更新器已在结束进程”还成立。`before-quit` 批准流程也没变：U6 `Updater.ts` L2398 与 U8 `UpdaterClient.ts` 里的 `requestQuitApproval`/`quitAfterApproval` 都是先问退出、再布置换上。
- **检查失败的表达：不变。** 失败时 `updateInfo.error` 仍有文字（`updater.zig#L430-L466`），`checkForUpdate()` 返回的对象里读得到，适配层的 `checked.error` 判断成立（推断，未实测）。

**变了、要改的（推断，需在 Windows 实测）**：

1. **`Updater.getLocalInfo()` 在 2.0.8 可能抛错，2.0.6 不会。** U6 `getLocalInfo`（L2502）只读 `../Resources/version.json`，读不到给空字段。U8 [`UpdaterClient.ts#L198`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/sdks/main/core/UpdaterClient.ts#L198) 的 `initialize()` 要先让原生核心 `updaterConfigure` 成功，否则抛 “The native core updater is unavailable or could not be configured”。核心的配置在 [`updater_protocol.zig#L752-L795`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_protocol.zig#L752) 里解通道根：程序不在 `%LOCALAPPDATA%\<标识>\<通道>\app` 下、通道不是 dev、`updateAuthority` 是缺省的 `direct`，就返回 `UnmanagedUpdateDirectory` 并让配置失败（第 793 行）。**我们的便携包正是这种**（`scripts/portable.ts` 把 stable 完整包解到任意目录，Hutch 0.29.0 写的 `version.json` 没有 `updateAuthority`，缺省按 `direct`）。而 `index.ts:127` 与 `:680` 两处 `await Updater.getLocalInfo()` 都没有 `try`。后果推断：便携版启动时壳的 `main()` 被拒绝，窗口打不开。要改：两处都包 `try`，失败时自己读 `Resources/version.json`（或按“没有更新”处理），并写诊断。`desktopUpdates()` 里原有的“`appDataFolder()` 抛错就当通道根为 null”分支，在 2.0.8 里变成 `getLocalInfo()` 先抛，要一并改。
2. **`Updater.appDataFolder()` 在 2.0.8 返回核心算出的通道根**（`state.channelRoot`，[`UpdaterClient.ts` 末段](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/sdks/main/core/UpdaterClient.ts)），规则同 U6 `resolveInstalledChannelRoot`（Windows 上都比 exe 目录的上上级的父目录是不是标识目录，dev 通道回到 `<标识>\dev`）；区别是核心用 `exeDir\main.exe` 当可执行路径而不是 `process.execPath`，实际同在 `app\bin`，等价。`install-facts.ts:5` 的“开发构建推出 dev 通道根”描述仍成立，注释把“2.0.6 `Updater.ts` 的 `resolveInstalledChannelRootForPlatform`”改指 `updater_protocol.zig#L279`。
3. **更新检查与下载不再读环境里的代理变量（推断）。** U6 用 Bun 的 `fetch`；U8 的 `updater_http.zig`（[`#L216-L242`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_http.zig#L216)）用 Zig 的 `std.http.Client{.allocator, .io}`，`package/src/core`、`extractor` 里搜不到 `initDefaultProxies`、`http_proxy`、`HTTPS_PROXY`。Windows 系统代理两版本来就不读；变化只在环境变量代理。直连 GitHub 慢的机器（见记忆里 pc-notype 那条）更新会更慢，需实测。
4. **检查改为只取 `update.json`，不再优先取 `update-v2.json`**（[`updater_http.zig#L59`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/core/updater_http.zig#L59)）；归档完整性改取固定名 `<通道>-<系统>-<架构>-checksum.json`，两种名字都 404 时按“没有完整性数据”继续（`#L67-L86`）。U6 优先取 `update-v2.json` 且要求里面有 `tarSha256`（U6 `Updater.ts` L1814-L1850）。含义见第 9 节。
5. 本地更新源允许 `http` 回环地址（`checkedUpdateUri`，`updater_protocol.zig#L632-L644`），`NBOOK_UPDATE_BASE_URL` 指本地假服务的冒烟不受限；`localhost` 会被换成 `127.0.0.1`。

## 3. 事件与 SDK 表面

| 项 | 2.0.6 | 2.0.8 | 结论 |
| --- | --- | --- | --- |
| `will-navigate` 载荷 | 原生拼 JSON 字符串 `{"url":..,"allowed":..}`，SDK 不解析 | 原生同样拼字符串（`win/nativeWrapper.cpp` U8 L8012-L8025），`native.ts` 只解析 `new-window-open`、`host-message`、下载四种（U8 L3505-L3520，与 U6 逐行相同） | 不变，`parse` 两种形状都收即可 |
| `new-window-open` 载荷 | `{url,isCmdClick,modifierFlags}` | 来自真实 WebView2 弹窗请求时多 `userGesture`（U8 L7960-L7981）；类型 `NewWindowOpenData` 含 `isCmdClick`、`targetDisposition?`、`userGesture?` | 形状向上兼容，`parse(event)?.url` 仍有效 |
| `win.on` 解绑 | 无（`BrowserWindow.on` 只 `emitter.on`） | 同（U8 `BrowserWindow.ts#L454-L457`） | 不变，`index.ts:315` 的全局 `resize` 做法仍必要 |
| `Tray.remove()`/`setVisible` | 见 U6 `Tray.ts` | `remove()` 额外释放菜单动作数据并清 id；`setVisible` 与 `createNativeTray` 逻辑不变（U8 `Tray.ts#L122-L156`） | 不变，remove 后新建的做法成立；`tray-clicked` 事件仍是 `{id,action,data}`，多了“失效动作不触发”（`native.ts#L3690`），新建托盘不受影响 |
| `Utils.quit/openExternal/openPath`、`Screen`、`PATHS` | — | `Utils.ts` 的差异只有通知相关 | 不变 |
| macOS `activate` | `showWindow`/`activateWindow` 里没有 `deminiaturize` | 同（U8 `nativeWrapper.mm` `showWindow#L9352`，`applicationShouldHandleReopen#L7996` 只 `activateIgnoringOtherApps`） | 不变，`index.ts:640` 的 `unminimize` 仍要 |

**Windows 上新窗口请求变了**（`index.ts:351-362`、`preload.ts:4`、Spec `desktop-shell.md:30` 要改）：U6 在 WebView2 的 `NavigationStarting` 里“只要 Ctrl 按着就发 `new-window-open` 并取消导航”（500 毫秒防抖，U6 [`nativeWrapper.cpp#L7812-L7843`](https://github.com/blackboardsh/electrobun/blob/v2.0.6/package/src/native/win/nativeWrapper.cpp#L7812)），没有处理 `NewWindowRequested`。U8 删了前一条，新加 `add_NewWindowRequested`（[`#L7960`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/native/win/nativeWrapper.cpp#L7960)）：把真实弹窗请求吞掉并发 `new-window-open`（`isCmdClick = 用户发起 && Ctrl 按着`），按住 Ctrl 的普通导航不再产生该事件（更新日志 #549）。对我们：

- 页面脚本的 `window.open` 与 `target` 链接仍被我们的预加载先截住，不会双开。
- **内嵌页面里的弹窗**从“WebView2 自己开一个不受约束的窗口”变成“发 `new-window-open`，走 `routeAway`”：同源开产品窗口、外部 http(s) 交系统浏览器、其它拒绝。Spec 第 30 行的已知限制可以删或改写（需 Windows 验证）。
- **Ctrl 点击 `<a>`** 仍由 SDK 预加载在捕获阶段截下发事件（`preload/events.ts#L100-L120`，两版相同），不受影响。**按住 Ctrl 触发的非锚点导航**（`location` 赋值、表单提交等）不再开新窗口，改为照导航规则处理；`index.ts:358` 的注释“按住 Ctrl 的前端路由跳转”要改。`pushState` 路由跳转本来就不经 `NavigationStarting`，预加载里的 `pushState` 拦截只认 Meta（`isCmdHeld`），所以 Windows 上“Ctrl + 前端路由”这条是否曾被 2.0.6 截住没查到，需手测。

## 4. Windows 快捷方式

`createWindowsShortcutFile`、`deleteWindowsShortcutIfTargets` 两版同在 `extractor/main.zig`（U6 [`#L2806`、`#L2849`](https://github.com/blackboardsh/electrobun/blob/v2.0.6/package/src/extractor/main.zig#L2806)，U8 [`#L3084`、`#L3127`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/extractor/main.zig#L3084)）。逐行 diff：PowerShell 脚本内容不变，只给 `runWindowsCommandChecked` 多传了一个操作名参数用于报错；另新增 `preflightWindowsShortcutForCleanup`。快捷方式的目标与工作目录仍是 `launcher`，开始菜单目录仍取“Programs”已知文件夹。结论：不变；`desktop-shortcut.ts:3` 只需改版本号。

## 5. 安装位置、安装程序、卸载、产物名

- **安装位置不变**：`%LOCALAPPDATA%\<标识>\<通道>\app`（U6 `extractor/main.zig#L1247`、`#L1391`；U8 [`#L1430`、`#L1575`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/extractor/main.zig#L1575)）。2.0.8 新增校验：目录名必须是 `app`（`#L1655`）、拒绝路径上的链接或文件（`prepareNormalInstallChannel`）。
- **安装程序**：仍按当前用户装；新增 `release.installer.showProgress`（缺省 true，`AppMetadata.showProgress` 有缺省值，旧版 Hutch 打的包不带该字段也能读，U8 `#L320-L326`）；进度框标题由 `{metadata.name} Setup` 改成 `{app_name} Setup`（两者对 NeuroBook 是否相同没查到，需看一眼安装界面）。
- **卸载**：`launcher.exe --uninstall [--quiet [--delete-data]]` 的解析规则不变，只认 argv[1] 为 `--uninstall`（U8 [`uninstall.zig#L75-L91`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/launcher/uninstall.zig#L75)，测试 `#L389` 明确：`app-url` 之后的 `--uninstall` 不算）；注册表卸载项仍是 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<标识>.<通道>`，值名两版相同（`extractor/main.zig` U6 L3036，U8 L3316）。`smoke/windows.ts:124-128` 不用改。新增的改动集中在 macOS（`macosBootstrapRequired`）。
- **产物名**：`win-x64-<名>-Setup.zip`、`stable-win-x64-<名>.tar.zst`、`stable-win-x64-update.json` 不变（U8 `bundling-and-distribution.mdx#L136-L190` 与 U6 同节相同）。**变化在 Hutch 版本**：Hutch 0.30.0 起不再生成 `*-update-v2.json`，改生成固定名 `*-checksum.json`（见第 9 节）。Hutch 0.29.0 + Electrobun 2.0.8 时产物名不变。

## 6. hiddenInset 标题栏、最大化、窗口过程

- **样式**：2.0.8 自己给 hiddenInset 加了 `WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX`（U8 [`nativeWrapper.cpp#L13377-L13385`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/native/win/nativeWrapper.cpp#L13377)，U6 同段只有 `WS_CAPTION | WS_THICKFRAME | WS_CLIP*`），更新日志 #558。`win32.ts` 的 `adoptCustomFrame` 是“样式已含则不动”的写法（`wanted === style` 直接返回 `[]`，`:100-101`），所以不会出错，但它的前提注释（`win32.ts:2-16`、README 第 32 行、Spec 第 102 行）该改，`SWP_FRAMECHANGED` 那一步不再执行。win32.ts 头注释本来就写着“升级时复测：它自己处理了这件事，这里就该删掉”：复测最大化落在工作区后可删这一段与 `WS_*` 常量。
- **`WM_NCCALCSIZE`/`WM_GETMINMAXINFO`**：窗口过程里的这两段未变（`WM_GETMINMAXINFO` 仍只给 `WS_POPUP` 夹到工作区；U6 `#L5923`，U8 `#L5949`）。2.0.8 在窗口过程里新增 `WM_ENTERMENULOOP/EXITMENULOOP/MENUCOMMAND`，是菜单命令注册表改造，与我们无关。
- **最小尺寸**：整个 `package/src` 在 U8 里搜不到 `minWidth`、`minHeight`、`ptMinTrackSize`、`setMinSize`（非测试、非 SDK 示例范围），没有新增接口，`min-size.c` 子类化继续要。窗口创建与类的 `GWLP_WNDPROC` 方式两版相同，子类化应仍在链上，但 README 要求的“确认我们的过程仍在链上”需要用 `min-size-probe` 再跑一遍。
- **`app-region` 回 `HTCAPTION`**：Electrobun 的 Windows 原生代码里两版都搜不到 `HTCAPTION`、`startWindowMove`（只有 core 的 `main.zig` 有 `beginWindowMove`），所以这一条是 WebView2 自己的行为，Electrobun 2.0.8 没有改它；预加载 `dragRegions.ts` 的改动（mousedown 带时间戳、blur 结束拖动）是为 macOS。仍按 README 复测一次。

## 7. launcher 转发 argv（要的功能）

- **确认转发**：[`launcher/arguments.zig`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/launcher/arguments.zig) 的 `childArgv(command, launcher_args, linux_automation)` 把 `launcher_args[1..]` 原样追加在命令之后；[`main.zig#L412-L424`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/launcher/main.zig#L412) 取全部启动参数，先试 `uninstall.parseRequest`，不是卸载请求就 `#L452` 调 `childArgv`。命令前缀：原生主进程是 `main.exe`；Bun 主进程是 `bun.exe <Resources/main.js>`，所以 **Bun 应用里 `process.argv.slice(2)` 就是 launcher 收到的参数**（上游测试 `arguments.integration.test.mjs` 对 `bun` 用偏移 2）。
- **怎么转**：不经过任何 shell，原样保留顺序、空串、Unicode；`--` 本身也交给应用。只有一个例外：Linux 上 `--` 之前的精确参数 `--automation` 被 launcher 吃掉（Windows、macOS 不吃，测试断言 Windows 上 `--automation` 原样到达）。
- **引号**：Windows 用 CreateProcessW，命令行由 [`windows_spawn.zig#L1-L43`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/launcher/windows_spawn.zig#L1) 序列化：每个参数都加双引号，按 CRT 规则把 `"` 前的反斜杠加倍再转义、结尾反斜杠加倍；含 NUL 的参数报错；只有 argv[0]（路径）里的 `"` 被拒。测试往返验证了空串、空格、制表符、`C:\dir with space\`、`slash before\"quote`、`&<>|%PATH%`。URL 参数（含 `&`、`%`、`"`）安全。
- **日志**：`Spawning:` 只打印可执行文件，不再打印第一个参数（`main.zig#L546`），参数不进启动日志。
- **stdin**：现在原样继承（U6 Windows 打包版不继承句柄），测试覆盖。
- **约束**：`--uninstall` 只在 argv[1] 且后面符合固定形状时才被 launcher 当卸载处理（`uninstall.zig#L75`），`launcher.exe "neurobook://..."` 不受影响。launcher 启动子进程的工作目录仍是 `app\bin`（`main.zig` `cwd_w = exe_dir`），README 第 30 行成立。
- **没查到**：Windows 上经 `HKCU\Software\Classes\<scheme>\shell\open\command` 启动 `launcher.exe "%1"` 的端到端实测（上游 Windows 测试在 `arguments.integration.test.mjs`，但需要 `ELECTROBUN_TEST_LAUNCHER` 环境变量指向新构建的 launcher，我没跑）。

## 8. `app.urlSchemes` 各平台状态

U6 与 U8 的 `ElectrobunConfig.ts` 注释一致：**macOS 完整支持（写 Info.plist，应用须在 /Applications）；Windows 与 Linux 均 “Not yet supported”**（U6 `#L70-L85`，U8 [`#L117-L132`](https://github.com/blackboardsh/electrobun/blob/v2.0.8/package/src/config/ElectrobunConfig.ts#L117)）。Windows 原生的 `setURLOpenHandler` 仍是空桩，注释写“Windows URL protocol handling is done via registry”（U6 `nativeWrapper.cpp#L16479`，U8 `#L16484`）。`open-url` 事件只在 macOS 触发。所以 Windows 上要自己登记注册表协议、读 `process.argv`；2.0.8 的变化只是让这条路走得通。macOS 的 `fileAssociations` 在 2.0.8 增加了 UTI 选项，与本任务无关。

## 9. Hutch 0.29.0 能否构建 2.0.8，以及该用哪个 Hutch

- **配对关系**：上游把配对写在 `npm/electrobun/bin/resolve-hutch.cjs:30`：2.0.6 配 0.29.0（U6），2.0.8 配 **0.31.0**（U8，更新日志 `v2-0-8.mdx` 首段也写“pairs with stable Hutch 0.31.0”）；2.0.7 配 0.30.0（`hutch.mdx`）。
- **Hutch 对 Electrobun 版本的约束**：Hutch 按版本号从 Electrobun 发布里取 `artifact index` 与 devkit 清单，只校验 `artifact index` 的 schema=1、devkit schema=1、核心 ABI=1、SDK ABI=1，不卡版本范围（Hutch v0.29.0 `src/electrobun_artifacts.zig#L12-L16`、`#L256-L300`，0.31.0 同值）。Electrobun 2.0.6、2.0.7、2.0.8 的 `native-devkit-manifest.ts` 里这些值都是 1，Bun 都是 1.4.4。所以按代码看 **Hutch 0.29.0 能接受 2.0.8 的 devkit**。Hutch 里没有搜到“最低 Electrobun 版本”之类的限制。**没有实际构建过，是推断。**
- **不配对的风险**：2.0.8 的安装程序元数据新增字段 `showProgress` 有缺省值（读旧元数据没问题）；2.0.8 devkit 新增 `headless-installer` 可执行文件，Hutch 0.29.0 不会打它（不用 `release.headlessInstaller` 就无影响）；Hutch 0.29.0 写的 `version.json` 没有 `updateAuthority`/`managed`，核心缺省按 `direct`。除了第 2 节的便携版问题，没看出别的不兼容。上游测试的是配对组合，不配对没有上游覆盖。
- **Hutch 0.29.0 到 0.31.0 对我们有影响的变化**（`git log v0.29.0..v0.31.0`）：
  - 提交 8ba25d9、eafad20（0.30.0）：**不再生成 `*-update-v2.json`**，只生成原形状的 `*-update.json`（不含完整性字段）加一个固定名 `*-checksum.json`（`tarSha256`、`tarSize`、`hash`）；构建时若产物目录里有旧的 `update-v2.json` 会被删（0.31.0 `src/electrobun.zig#L11796-L11818` 的测试）。0.29.0 则同时写 `update.json`（无完整性）与 `update-v2.json`（带完整性）（0.29.0 `electrobun.zig#L3250-L3262`）。
  - 因此仓库里依赖 `update-v2.json` 的发布链：`build-variant.ts:37-39,128`、`scripts/release/github-release.ts:53,67`、`scripts/release/verify-update-feed.ts:122-134,177`（含对应测试）、`desktop/scripts/smoke-update.ts:86-87`，在 Hutch 0.31.0 下都要改成读 `update.json` 与 `checksum.json`。已发布的 2.0.6 客户端遇到没有 `update-v2.json` 的发布会回退到 `update.json`（U6 `Updater.ts#L1814-L1830`，404 才回退），所以老客户端能升级，只是没有完整性核对（与它们今天走 legacy 路径一样）。
  - **留在 Hutch 0.29.0 的代价**：发布仍有 `update-v2.json` 与 `update.json`，老客户端行为不变；但 2.0.8 客户端只读 `update.json` 与 `checksum.json`，0.29.0 不产 `checksum.json`，两种名字 404 后按“无完整性数据”继续（`updater_http.zig#L67-L86`），于是 **2.0.8 客户端的更新反而没有归档摘要核对**，比 2.0.6 客户端弱。这是选 0.29.0 的实质损失。
  - 另有 `hutch.config.ts:1-2` 注释“Hutch 0.29.0 设了 HTTPS_PROXY 时下载会失败”；0.31.0 更新日志有“environment proxy support in Hutch (#533)”属“已存在行为”，是否修了该问题没查到；`scripts/portable.ts:6` 里“Hutch 0.29.0 的 stable 构建打完内层 tar 之后会清空这个目录”在 0.31.0 是否仍成立没查到。
  - 0.31.0 的其余变化（拷贝 glob、Windows CEF 去重、Windows 代码签名、跨架构、macOS expanded）我们都没用到。

## 10. 升 2.0.8 要连带改的清单

必改（行为相关）：

1. `desktop/src/bun/index.ts:127`、`:680`：`Updater.getLocalInfo()` 加 `try`，便携版或配置失败时自己读 `Resources/version.json` 或按“没有更新”走；写诊断。**先用便携包实测，确认推断。**
2. Hutch 取舍（第 9 节）：配对 0.31.0 就要同时改发布链里的 `update-v2.json` 依赖（`build-variant.ts`、`github-release.ts`、`verify-update-feed.ts` 与测试、`smoke-update.ts`、工作流里 `config.hutch`）；留 0.29.0 则接受 2.0.8 客户端无归档摘要核对。
3. 重测（已有证据文件会失效）：窗口最大化与最小尺寸、托盘、新窗口与 Ctrl 点击、自动更新全流程（含 `electrobun-update-*.exe`、结果文件、计划任务）、卸载项与快捷方式、更新检查的代理行为、安装进度框标题。

可改（注释与文档）：

4. 所有写 “2.0.6” 的注释与文字，第 1 节表里列的文件与行。其中要改内容的：
   - `win32.ts` 头注释与 `adoptCustomFrame`：说明 2.0.8 已自带样式，复测后删或保留为幂等保险；Spec `desktop-shell.md:102` 与 README 第 32 行同改。
   - `index.ts:351-362`（Ctrl 与新窗口的描述）、`preload.ts:4`、Spec `desktop-shell.md:30`（内嵌页面弹窗的已知限制可能解除）。
   - `index.ts:20`、`update-install.ts:264,281`、`install-facts.ts:5`：指向的 TS 函数（`scanNativeUpdateResults`、`validateNativeUpdateResult`、`resolveInstalledChannelRootForPlatform`、`copyUpdateHelper`）已搬到 Zig，改引 `updater_results.zig`、`updater_protocol.zig`、`updater_handoff.zig`。
   - `desktop-update.md:31`（5 分钟实测按新版重测）、`:118`（`Updater` 仍是公开 API，但内部已是原生核心，`getLocalInfo` 会抛）。
5. 新能力（本任务要用）：Windows 注册表协议处理器指向 `launcher.exe`，主进程读 `process.argv.slice(2)`；macOS 仍用 `app.urlSchemes` + `open-url`。

## 没查到 / 未验证

- 没在 Windows 上构建或运行 2.0.8；便携版启动失败是读源码推断。
- Hutch 0.29.0 + Electrobun 2.0.8 能否成功构建与打包：只核对了 ABI、schema 与元数据缺省值，未构建。
- 更新检查不走环境变量代理：只确认核心代码里没有初始化代理的调用，未抓包。
- 安装进度框标题、Setup 外观、`app-region` 是否仍回 `HTCAPTION`、托盘左右键行为、“Ctrl + 前端路由”在 2.0.6 是否曾被截住：没查到或未实测。
- 2.0.9 稳定版：到 2026-12-08 只有 beta，未评估。
