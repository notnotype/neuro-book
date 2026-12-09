# t06 实施计划：`nbook://` 唤起安装插件与添加市场

2026-12-09 经快速审查（17 条：1 阻塞、12 应改、4 建议，报告在本地 `reports/plan-review.md`）修订，下文编号 F1 到 F17 指审查条目。

## 1. Context

开发者 2026-12-09 要求：第三方插件聚合站能用链接唤起 NeuroBook，打开插件安装。

已定（Work README 第 22 条）：

- scheme 用 `nbook://`；
- 两种链接：`nbook://install?source=<来源写法>` 装插件，`nbook://market/add?url=<地址>` 添加第三方市场；
- 都先打开插件页、弹确认框，用户确认才执行，不静默安装。

开发者说“都按推荐走”，下文的推荐即为定案。第一版不提供“关闭协议注册”的开关：每个动作都要用户确认，开关以后按需要再加，写进 Spec 的不承诺（F16）。

调研见 [`evidences/uri-scheme-research.md`](evidences/uri-scheme-research.md)：

- Electrobun 只在 macOS 支持 `app.urlSchemes`（`open-url` 事件）；
- Windows 要自己写 `HKCU\Software\Classes\nbook`；
- launcher 把命令行参数转给主进程是 2.0.8 才有的，仓库固定 2.0.6（`desktop/hutch.config.ts`）；
- 链接内容一律当不可信输入。

现有机制（路径相对 `packages/neuro-book/`）：

| 机制 | 位置 | 现状 |
|---|---|---|
| 桌面锁 | `src/desktop/lock.ts` | 只登记 `open-window`；`askRunningShell` 先比版本，版本不同即 `version-mismatch` |
| 开窗入口 | `src/desktop/windows.ts` 的 `WindowCoordinator` | `openWindow`、`openWindowRequested`（停止中回 `stopping`，关闭中回 `closing`）；记 `focusedAt`；窗口经 `page-ready` 报就绪 |
| 壳通知页面 | `executeJavascript` 派发 `nbook-desktop` 事件 | 页面侧见 `src/web/host/desktop-updates.ts` |
| 插件取壳能力 | `src/shared/host.ts` 的 `windowDesktopKey` | 有 `onUpdateOutcome` |
| 打开插件页 | `nbook.settings.open {section, focus}` | `focus` 交给分区页面，页面用 `takeFocus()` 取（`docs/specs/ui/settings-window.md` 输出 15），已处理窗口已开、页面未挂载、未保存确认被取消 |
| 启动时激活的插件入口 | `src/plugins/plugins/web/notices.ts` | 封禁通知用 `onStartup` 入口 |
| 写 HKCU 的先例 | `desktop/src/bun/login-item.ts` | 经 `reg`；launcher 路径取 `dirname(process.execPath)/launcher.exe` |
| 假壳的 e2e | `e2e/desktop-*.e2e.ts` | 已有写法 |

## 2. 技术选型

- **链接解析**：用 WHATWG `URL` 取 scheme、主机、路径。查询串自己按 `&`、`=` 切，再用 `decodeURIComponent` 解码。不用 `URLSearchParams`：它把 `+` 解成空格（F5）。
- **来源写法**：复用 plugin-sources 的 `parseSourceSpec`（`src/plugin-platform/backend/sources/spec.ts`）。纯判断不在 `shared/` 时挪过去，不另写一套。
- **注册表**：照 `login-item.ts` 调 `reg`，改为异步 `spawn`（F10）。
- **Electrobun**：升到 2.0.8，按 ADR 0051 决定 1 单独提交。

## 3. 关键设计

### 3.1 链接解析：`src/plugins/plugins/shared/plugin-link.ts`（新）

`parsePluginLink(text: string): {kind: "install"; source: string} | {kind: "market-add"; url: string} | {kind: "invalid"; reason: InvalidReason}`

规则（F3、F4、F5）：

- 总长不超过 2048。scheme 与主机不区分大小写，路径结尾的 `/` 忽略。
- 整个链接、以及解码后的每个参数值，都不能含控制字符或双向控制字符（U+202A–U+202E、U+2066–U+2069）。
- 带 `#` 片段的拒收：没编码的 `#` 会丢掉固定的 ref，要求来源里的 `#` 写成 `%23`。
- 参数必须恰好一个，重复或多出的拒收。
- `install`：只认 `source`。按 `parseSourceSpec`（当作本机不存在任何路径）分类，只收三种：
  - GitHub；
  - git，且解析出的地址是 https，并过 `addressProblem(url, "remote")`；
  - 市场 id。

  别的一律拒收，包括本地路径、插件包、`file:`、`git+file:`、ssh、scp 写法。
- 交回规范写法，页面预填它：GitHub 写成 `github:o/r[@sel]`，git 写成 `git+https://…[#ref]`，市场照原样（`<key>:<id>[@版本]` 或 `<id>[@版本]`）。服务端解析时本地路径排在最前，规范写法不会被本机的同名目录抢走。只写 id 的市场写法理论上会撞上服务端工作目录里的同名目录，网页造不出这个目录，记为已知。
- `market/add`：只认 `url`，必须是 https 并过 `addressProblem(url, "remote")`。
- `InvalidReason` 是固定的几种码；页面按码写原因，不回显链接原文（F14）。

### 3.2 Electrobun 与 Hutch 升级：`desktop/hutch.config.ts`、`desktop/package.json`、发布链

差异调研见 [`evidences/electrobun-2.0.8-diff.md`](evidences/electrobun-2.0.8-diff.md)：

- argv 转发只有 2.0.8 有，2.0.7 没有，2.0.9 还是 beta；
- 2.0.8 配套的是 Hutch 0.31.0。

推荐两个一起升：Electrobun `2.0.6` 到 `2.0.8`，Hutch `0.29.0` 到 `0.31.0`。留在 0.29.0 时，2.0.8 客户端读不到 `checksum.json`，更新就没有归档摘要核对。按 ADR 0051 决定 1，单独成片、单独提交，先于别的片合入。连带要改：

- **便携版启动**：`desktop/src/bun/index.ts` 两处 `Updater.getLocalInfo()` 包 `try`。2.0.8 的更新器在程序不在 `%LOCALAPPDATA%\<标识>\stable\app` 下时会抛错（读源码推断，便携包实测）。
- **更新清单改名**：Hutch 0.30.0 起不再产出 `*-update-v2.json`，改产出 `*-checksum.json`。改发布链里依赖旧名的地方：
  - `desktop/scripts/build-variant.ts`；
  - `scripts/release/github-release.ts`；
  - `verify-update-feed.ts` 及其测试；
  - `desktop/scripts/smoke-update.ts`；
  - 工作流里的 `config.hutch`。

  已发布的 2.0.6 客户端会退回读 `update.json`，仍能升级，只是这一次没有摘要核对，写进发布说明。
- **注释与 Spec 里引用 2.0.6 行为的地方**：
  - 更新器结果文件的逻辑挪到了 Zig，格式没变，注释改引新位置；
  - 2.0.8 开始处理 WebView2 的新窗口请求，`desktop-shell.md` 关于内嵌页面弹窗截不到的已知限制改写；
  - `hiddenInset` 的窗口样式 2.0.8 自己补了，`win32.ts` 的补样式变成冗余但无害，注释写明；
  - `min-size.c` 仍要。
- **更新检查不再读环境变量里的代理**（推断）：写进已知限制，Windows 实测确认。

在 Windows 上验证（开发者在 pc-notype 上做）：

- 桌面 README“升级 Electrobun 时复测”的三项：`hiddenInset` 最大化落在工作区、`app-region` 拖动、最小尺寸；
- 安装包、便携包（重点是启动）与自动更新的冒烟；
- 托盘、Ctrl 点击与弹窗、安装界面标题。

不过就停在这一片。

### 3.3 壳接收：`src/desktop/links.ts`（新，纯函数）、`desktop/src/bun/index.ts`、`src/desktop/shell.ts`、`desktop/electrobun.config.ts`

- `linkFromArgv(argv: readonly string[]): string | null`（F12）：取第一个以 `nbook:` 开头（不区分大小写）、长度不超、没有控制字符的参数。`--` 之后的参数同样看。
- Windows：`index.ts` 用 `linkFromArgv(process.argv)`。
- macOS：`electrobun.config.ts` 加 `app.urlSchemes: ["nbook"]`。`open-url` 的监听在主进程最早处装上，`shell` 建好之前收到的先缓冲，建好后交给 `shell.openLink(link)`（F12）。
- `shell.ts`：启动参数带链接时，`#takeLock` 的重试循环跨轮保留它（F12）。按取锁的结果分两种：
  - **取锁成功**：链接交给协调器的 `deliverLink`；
  - **取锁失败**：`askRunningShell` 发 `{type: "open-link", link}`。
- 版本不同的壳照现状走 `version-mismatch`，链接丢失，记已知限制（F7）。

### 3.4 送到窗口：`src/desktop/windows.ts`、`src/desktop/lock.ts`

- 桌面锁的请求表加 `open-link`，形状 `{type: "open-link", link: string}`，壳再粗检一次。应答同 `open-window`：`{ok:true}`，或 `{ok:false, code: "closing" | "stopping"}`。停止中回 `stopping`，第二个进程照现有规则等它停完后自己起来，链接不丢（F8）。

协调器 `deliverLink(link)` 的状态表（F8）：

| 状态 | 处理 |
|---|---|
| 有就绪、不在关闭中的页面窗口 | 取 `focusedAt` 最大的，置前，经 `WindowPort.sendLink` 派发 |
| 有窗口但都没就绪（启动页，或页面在加载） | 挂起，不开新窗口 |
| 没有窗口 | 经 `openWindow` 开一个，挂起 |
| 关闭中、停止中 | 回 `closing`、`stopping`，不挂起 |

挂起的规则：

- 挂起的链接不绑窗口：任一页面窗口报就绪时派发给它；
- 只留最后一个，新来的替换，被替换的记日志。

`WindowPort` 加 `focus()` 与 `sendLink(link)`。壳层的实现照现有派发 `nbook-desktop` 事件的写法。

不变量：链接只经“派发给一个已就绪的窗口”出壳，从不导航已有窗口。

### 3.5 Windows 协议注册：`src/desktop/url-scheme.ts`（新，纯）、`desktop/src/bun/url-scheme.ts`（新）

每次启动、第一个窗口显示之后，异步执行几条 `reg add … /f`，直接覆盖，不读回比较：中文系统的默认值名会显示成“(默认)”，读回按名字比会错（F10）。写这些键：

- `HKCU\Software\Classes\nbook`：默认值 `URL:NeuroBook`；`URL Protocol` 为空串；
- `DefaultIcon`：`"<launcher>",0`；
- `shell\open\command`：`"<launcher>" -- "%1"`。`--` 在 Windows 上实测它是否原样传到主进程（F11），`linkFromArgv` 对有没有 `--` 都成立。

纯函数 `urlSchemeCommands(launcher: string): string[][]` 交回参数列表，单测覆盖带空格的路径。launcher 路径取法同开机自启。

写入条件：

- 是已安装的运行（同开机自启的 `isInstalledRun`）；
- 应用标识等于正式标识。正式标识收成核心常量 `OFFICIAL_DESKTOP_IDENTIFIER`，三处散写的地方改用它（F11）；
- 不要求 `defaultStateRoot`（与开机自启不同）。

写失败只记日志。

已知限制：卸载不删这个键（Hutch 没有卸载钩子）。

### 3.6 页面：`src/shared/desktop-bridge.ts`、`src/shared/host.ts`、`src/web/boot.ts`、`src/web/host/desktop-links.ts`（新）

- `nbook-desktop` 事件加 `{type: "link", link}`，`link` 的 schema 带 `maxLength: 2048`。
- `WindowDesktop` 加 `onLink(listener: (link: string) => void): () => void`，交一次：
  - 没有订阅者时存着，最多一条，新的替换旧的；
  - 第一个订阅者拿走；之后到的直接交给当前订阅者。
- `createLinkInbox` 只在 `inDesktop` 时接消息（F14）。浏览器里 `onLink` 永远不调。

### 3.7 插件管理接链接：`src/plugins/plugins/web/links.ts`（新）、`web/plugin.ts`、`PluginsPage.vue`、`PluginInstallDialog.vue`、`PluginMarketPage.vue`

- **订阅（F1）**：在插件管理的 `onStartup` 浏览器入口（与 `notices.ts` 同一个，或并列的启动入口）订阅 `onLink`。拿不到命令服务时记诊断，丢弃。
- **解析**：`parsePluginLink`。
  - `invalid`：发工作台通知（warning），按原因码写“这个链接认不出：<原因>”，不回显原文。
  - 有效：执行 `nbook.settings.open {section: PLUGINS_SECTION, focus: {link: <解析结果>}}`（F2）。不另建意图仓库：`focus` 由设置窗口交给页面，页面用 `takeFocus()` 取一次即清；未保存确认被取消时，`focus` 随之作废。
- **`PluginsPage` 取到 `focus.link` 后**：
  - **忙时**：页面有正在进行的获取、确认、安装、全部更新或市场操作，或安装框与添加市场框正开着、里面已有输入时，不打断。发通知“正在处理别的插件操作，完成后再打开这个链接”，丢弃（F14）。
  - **install**：打开安装对话框，输入框预填规范写法。框里多一行“来自外部链接，确认来源可信再安装”（`data-plugin-install-link`）。焦点在“取消”上（F6）。用户点“安装”才 `stage`，之后照常走确认框。
  - **market-add**：左栏选中“市场”，打开添加市场对话框并预填地址（`data-plugin-market-add-link`），第三方警告照常。焦点在“取消”上。

### 3.8 网页版

没有壳就收不到链接。聚合站怎么写链接，以及给 `nbook plugin install <来源>` 作备选，写进 t05 S5 的市场与聚合站文档。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/runtime/desktop-shell.md` | 输出 2、第 74 行一带与第 315 行“请求不带地址或参数”改写；新输出（planned）：协议注册、接收（argv、open-url）、`open-link` 请求与应答、`deliverLink` 状态表、只留最后一个。已知限制：版本不同时链接丢失、卸载不删键、Linux 没有、启动时换上更新与首启向导期间到的链接会丢、Windows 前台限制下窗口可能只在任务栏闪烁（F9、F13）。不承诺：关闭注册的开关 |
| `docs/specs/runtime/browser-host.md` | 输出 11 的 `WindowDesktop` 加 `onLink` |
| `docs/specs/runtime/plugin-sources.md` | 输出 4 把“外部链接”归入来自应答的远程规则；新输出：`nbook://install` 的格式、拒收规则、规范写法预填、焦点在取消、忙时丢弃；验收场景 |
| `docs/specs/runtime/plugin-marketplace.md` | 新输出：`nbook://market/add`；验收场景 |
| `docs/specs/ui/settings-window.md` | 若 `focus` 的现有合同要补“插件分区收 `{link}`”，在插件分区那条补一句 |

## 5. 切片

1. **Electrobun 2.0.8**（3.2）：单独提交；`bun run typecheck`、`bun test src/desktop`；之后开发者在 Windows 上验证。
2. **链接解析与页面**（3.1、3.6、3.7）：
   - `plugin-link.test.ts`：收与拒各一张用例表，拒收规则逐条先变异（F16）；
   - `desktop-links.test.ts`；
   - dom 测试：预填并聚焦取消；不自动联网（`stage` 与 `market add` 的替身断言没被调，先变异，F15）；无效链接的通知不含原文；几种忙时丢弃；设置窗口已开时切分区；
   - Lab 场景“外部链接预填的安装框”；
   - `e2e/plugin-links.e2e.ts`，照 `desktop-*.e2e.ts` 的假壳写法。
3. **壳**（3.3 到 3.5）：核心单测：
   - `linkFromArgv`；
   - `deliverLink` 状态表四行与“挂起后任一窗口就绪”；
   - `open-link` 对停止中、关闭中的应答；
   - 取锁失败时的转交，`#takeLock` 跨轮保留链接；
   - `urlSchemeCommands`。
4. **收口**：Spec 晋升前逐条核对；开发者在 Windows 上手动验证。

## 6. 验收映射

Spec 条目在第 4 节写进去后再编号：

| 范围 | 覆盖 |
|---|---|
| 链接格式、拒收与规范写法 | `plugin-link.test.ts` |
| 页面行为 | `PluginsPage.dom.test.ts`、`PluginMarketPage.dom.test.ts`、`e2e/plugin-links.e2e.ts` |
| `onLink` 交一次 | `desktop-links.test.ts` |
| 壳的接收、转交与送到窗口 | `src/desktop` 的 `links.test.ts`、`windows.test.ts`、`shell.test.ts` 一带 |
| 协议注册命令 | `url-scheme.test.ts` |
| Windows 上的真实行为 | 开发者手动验证，记进证据 |

## 7. 验证

- 各片的单测与 dom 测试，加 `bun run test:affected`。
- e2e：
  - 新的 `e2e/plugin-links.e2e.ts`；
  - 合入前另跑 `e2e/plugins.e2e.ts`、`e2e/plugin-marketplace.e2e.ts`；
  - 开工前在起点各跑一遍记基线。
- Windows 手动清单（pc-notype，用升到 2.0.8 后打的包）：
  1. 第 3.2 节的升级复测三项与冒烟；
  2. 在 Edge 里点 `nbook://install?source=…`：应用没开时冷启动；开着时送到最近的窗口；窗口最小化或在后台时有没有到前台，还是只在任务栏闪烁（F9）；
  3. 注册表的四个值；
  4. 带引号、空格、` --inspect` 的链接不多拆参数，有没有 `--` 都试（F11）；
  5. 版本不同的壳：错误页，链接丢失。
- 未验证的边界：
  - macOS：只是预览，没有真机；
  - 浏览器对自定义协议 URL 的长度上限；
  - Electrobun 2.0.8 的 argv 转发只读了上游的 issue 与发布说明，以第 2 步的实测为准。

## 8. 测试分工

主会话派 Sonnet coder 按片实现，e2e 由实现第 2 片的 coder 写。

e2e 用的 `data-*`：
- 安装框：`data-plugin-install-dialog`、`data-plugin-path`、`data-plugin-install-link`；
- 市场添加框：`data-plugin-market-add-dialog`、`data-plugin-market-add-input`、`data-plugin-market-add-link`；
- 取消按钮是 `ModalDialog` 的取消，或页面已有的取消属性，以实现为准写进组件说明；
- 无效链接的通知按文字断言。

## 9. 不做与风险

不做：

- Linux 的 `.desktop` 注册；
- 网页版的 `registerProtocolHandler`；
- 链接直接装；
- 本地、插件包与 ssh 来源；
- 来源白名单；
- 卸载时清理注册表；
- 关闭注册的开关；
- 版本不同时转交链接。

风险：

- **Electrobun 升级**可能牵出别的打包问题。单独提交，Windows 验证不过就停在第 1 片。
- **参数注入**：`"%1"` 加引号、命令带 `--`；壳只取第一个合格的参数；页面再严格解析。
- **多次点击**：只留最后一个；忙时丢弃并告知。
- **获取的网络请求**：只在用户点“安装”或“添加”后发出。由替身断言兜底，先变异。
