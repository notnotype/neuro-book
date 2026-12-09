# t06 实施计划：`nbook://` 唤起安装插件与添加市场

## 1. Context

开发者 2026-12-09 要求：第三方插件聚合站能用链接唤起 NeuroBook，打开插件安装。已定（Work README 第 22 条）：

- scheme 用 `nbook://`；
- 两种链接：`nbook://install?source=<来源写法>` 装插件，`nbook://market/add?url=<地址>` 添加第三方市场；
- 都先打开插件页、弹确认框，用户确认才执行，不静默安装。

开发者说“都按推荐走”，第 3 节的推荐即为定案。

调研见 [`evidences/uri-scheme-research.md`](evidences/uri-scheme-research.md)。要点：

- Electrobun 只在 macOS 支持 `app.urlSchemes`（`open-url` 事件）。
- Windows 要自己写 `HKCU\Software\Classes\nbook`。
- launcher 把命令行参数转给主进程是 2.0.8 才有的，仓库固定的是 2.0.6（`desktop/hutch.config.ts`）。
- 链接内容一律当不可信输入；浏览器弹的“要打开此应用吗”不能当安装确认。

现有机制（只读调研，路径相对 `packages/neuro-book/`）：

| 机制 | 位置 | 现状 |
|---|---|---|
| 桌面锁 | `src/desktop/lock.ts` | 只登记 `open-window`；不认识的请求回 `{ok:false, code:"unknown-request"}` |
| 第二次启动 | `src/desktop/shell.ts` 的 `askRunningShell` | 取锁失败就请运行中的壳开窗，自己退出 |
| 开窗入口 | `src/desktop/windows.ts` 的 `WindowCoordinator.openWindow` | 唯一入口；记了每个窗口的 `focusedAt` |
| 壳通知页面 | `executeJavascript` 派发 `nbook-desktop` 事件 | 页面侧见 `src/web/host/desktop-updates.ts` |
| 插件取壳能力 | `src/shared/host.ts` 的 `windowDesktopKey` | 已有 `onUpdateOutcome`（补交已收到的） |
| 打开插件页 | 命令 `nbook.settings.open`，分区 `nbook.plugins.installed` | `notices.ts` 已这样调 |
| 写 HKCU 的先例 | `desktop/src/bun/login-item.ts` | 经 `reg` 读写开机自启 |

## 2. 技术选型

- **链接解析**：用 WHATWG `URL`。不自己切字符串。
- **来源写法的判断**：复用 plugin-sources 的来源解析（`src/plugin-platform/backend/sources/spec.ts` 一带；页面侧找已有的共享判断，没有就把纯判断挪到 `shared/`）。不另写一套来源规则。
- **注册表**：照 `login-item.ts` 用 `reg`。不引入原生模块。
- **Electrobun**：升到 2.0.8，取得 Windows 上的 argv 转发。按 ADR 0051 决定 1 单独提交。

## 3. 关键设计

### 3.1 链接格式与校验：`src/plugins/plugins/shared/plugin-link.ts`（新）

`parsePluginLink(text: string): {kind: "install"; source: string} | {kind: "market-add"; url: string} | {kind: "invalid"; reason: string}`

规则：

- 总长不超过 2048，不含控制字符；scheme 是 `nbook:`。
- `install` 只认参数 `source`。来源必须是这三种之一：
  - GitHub 的几种写法；
  - `git+https://`，或以 `.git` 结尾的 https 地址；
  - 市场 id（`<id>`、`<key>:<id>`，可带 `@版本`）。
- 本地路径、插件包文件、`file:`、`git+file:`、ssh 与 `git@` 一律拒收。理由：网页不该让本机读一个它指定的路径，ssh 会用上用户的密钥。
- `market/add` 只认参数 `url`，必须是 https，且过 `addressProblem(url, "remote")`：不指向回环与私网。
- 别的路径与参数一律 `invalid`。

壳只做粗检，在 `src/shared/desktop-bridge.ts` 加常量 `PLUGIN_LINK_SCHEME = "nbook:"`、`PLUGIN_LINK_MAX = 2048`：前缀对、长度不超、没有控制字符。壳不认业务。

### 3.2 Electrobun 升级：`desktop/hutch.config.ts`

`2.0.6` 升到 `2.0.8`。Hutch 若要求，同步升，按它的发布说明定。

单独一个提交，计划里先做。打包与在 Windows 上起得来，由开发者在 pc-notype 上验证（见第 7 节）。

### 3.3 壳接收链接：`desktop/src/bun/index.ts`、`src/desktop/shell.ts`、`desktop/electrobun.config.ts`

- **Windows**：主进程从 `process.argv` 取第一个过了粗检的参数。
- **macOS**：`electrobun.config.ts` 加 `app.urlSchemes: ["nbook"]`，监听 `open-url`。
- 两条都交给核心的同一个入口 `shell.openLink(link)`。

启动参数里带链接时，按取锁的结果分两种：

- **取锁成功**（本进程就是壳）：链接留到有页面窗口就绪后再交（见 3.4）。
- **取锁失败**：`askRunningShell` 改为发 `{type: "open-link", link}`。
  - 应答 `ok:true` 就退出；
  - 旧壳回 `unknown-request` 时，退回发 `open-window`，链接丢弃并记日志。

### 3.4 送到窗口：`src/desktop/windows.ts`、`src/desktop/lock.ts`

- 桌面锁的请求表加 `open-link`，形状 `{type:"open-link", link: string}`，壳同样粗检。
- 协调器加 `deliverLink(link)`：
  - 有就绪、不在关闭中的页面窗口时，取 `focusedAt` 最大的那个，置前，派发 `{type: "link", link}`；
  - 没有时，经 `openWindow` 开一个，链接挂起，等这个窗口报就绪再派发。
- 挂起的只留最后一个：启动或开窗期间连收几个时，前面的丢弃并记日志。
- 壳停止中不开窗，丢弃。

不变量：链接只经“开窗”与“派发给一个窗口”两条路出壳，不导航任何已有窗口，所以不会打断正在写的内容。

### 3.5 Windows 协议注册：`desktop/src/bun/url-scheme.ts`（新）、`src/desktop/url-scheme.ts`（新，纯判断）

每次启动、取得桌面锁之后，在后台核对 `HKCU\Software\Classes\nbook`：

- 默认值 `URL:NeuroBook`；
- `URL Protocol` 为空串；
- `DefaultIcon` 为 `"<launcher>",0`；
- `shell\open\command` 为 `"<launcher>" "%1"`。

规则：

- 与期望一致不写，不一致才写。
- 只在已安装的正式包上做，launcher 路径取法同开机自启。应用标识不是正式标识时（`NBOOK_DESKTOP_IDENTIFIER` 的测试包）不写，免得测试包抢走正式安装的协议。
- 写失败只记日志。

纯判断（期望值、读回的比较）放核心，有单测；`reg` 的调用在壳层。

已知限制：卸载不删这个键。Hutch 没有卸载钩子，键会指向不存在的 launcher，点链接时系统报错，重装后自动改回。

### 3.6 页面：`src/shared/desktop-bridge.ts`、`src/shared/host.ts`、`src/web/boot.ts`、`src/web/host/`

- `nbook-desktop` 事件加 `{type: "link", link}`。
- `WindowDesktop` 加 `onLink(listener: (link: string) => void): () => void`。语义与 `onUpdateOutcome` 不同，是交一次：
  - 没有订阅者时先存着，最多一条，新的替换旧的；
  - 第一个订阅者拿走；之后到的直接交给当前订阅者。
  - 理由：链接要被处理恰好一次。
- 浏览器里 `available` 为 false，永远不调。
- 照 `createUpdateOutcomes` 写一个 `createLinkInbox`，在 `boot.ts` 装配。

### 3.7 插件页接链接：`src/plugins/plugins/web/links.ts`（新）、`PluginsPage.vue`、`PluginInstallDialog.vue`、`PluginMarketPage.vue`

`links.ts` 在插件管理的浏览器入口激活时订阅 `onLink`，解析后：

- **`invalid`**：发工作台通知（warning），写“这个链接认不出：<原因>”。
- **有效**：
  - 把意图放进一个插件内的小仓库 `PluginLinkIntents`（`ref`，经 `withRegistry` 作为 prop 传给页面）；
  - 执行 `nbook.settings.open {section: PLUGINS_SECTION}`。

页面看到意图后，按种类处理：

- **install**：打开安装对话框，输入框预填来源。框里多一行“来自外部链接，确认来源可信再安装”（`data-plugin-install-link`），焦点在“安装”按钮上。
  - 不自动获取：用户点了才 `stage`，之后照常走确认框。
  - 理由：获取会按链接里的地址联网下载，要用户先看到它。
- **market-add**：左栏选中“市场”，打开添加市场对话框并预填地址（`data-plugin-market-add-link`），第三方警告照常显示。

页面正在获取、确认或安装时，新意图不打断：发通知“正在安装别的插件，完成后再打开这个链接”，意图丢弃。

处理完就清掉意图。设置窗口已经开着并停在别的分区时，照样切到插件分区。

### 3.8 网页版

没有壳就收不到链接，不做别的。聚合站该怎么写链接，以及没装桌面版时给 `nbook plugin install <来源>` 命令作为备选，写进作者与市场文档（t05 S5）。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/runtime/desktop-shell.md` | 新输出（planned）：协议注册（Windows、macOS）、接收（argv、open-url）、粗检、桌面锁 `open-link` 与对旧壳的退回、送到窗口的规则与只留最后一个；已知限制：卸载不删键、Linux 没有 |
| `docs/specs/runtime/browser-host.md` | 输出 11 的 `WindowDesktop` 加 `onLink`（交一次） |
| `docs/specs/runtime/plugin-sources.md` | 新输出：`nbook://install` 的格式、收哪些来源、页面预填不自动获取、忙时丢弃；新验收场景 |
| `docs/specs/runtime/plugin-marketplace.md` | 新输出：`nbook://market/add` 的格式与 https 要求、预填加警告；新验收场景 |
| `.agents/works/.../t05` 计划 S5 | 市场与聚合站文档写链接格式与命令备选 |

## 5. 切片

1. **Electrobun 2.0.8**（3.2）：单独提交；自跑 `bun run typecheck`，以及桌面壳的单测（`src/desktop`）。
2. **链接解析与页面**（3.1、3.6、3.7）：
   - 单测：`plugin-link.test.ts`，每种写法收与拒各一例；`createLinkInbox` 的交一次与替换。
   - dom 测试：安装框预填不自动获取；市场添加预填带警告；无效链接发通知；忙时丢弃；设置窗口已开时切分区。
   - Lab 场景：“外部链接预填的安装框”。
3. **壳**（3.3 到 3.5）：
   - 核心单测：`deliverLink` 的四种情形（有窗口、没窗口、启动期间连收两个、停止中）；`askRunningShell` 对新旧壳的应答；`url-scheme` 的期望值与比较。
   - 壳层 `reg` 调用只在 Windows 上跑，这里不测。
4. **收口**：Spec 晋升前逐条核对；开发者在 Windows 上手动验证。

## 6. 验收映射

Spec 条目在第 4 节写进去后再编号。映射关系：

| 范围 | 覆盖 |
|---|---|
| 链接格式与来源限制 | `plugin-link.test.ts` |
| 页面行为（预填、不自动获取、忙时丢弃、无效通知） | `PluginsPage.dom.test.ts`、`PluginMarketPage.dom.test.ts`、`e2e/plugin-links.e2e.ts` |
| `onLink` 交一次 | `desktop-links.test.ts`（照 `desktop-updates.test.ts`） |
| 壳的接收、转交与送到窗口 | `src/desktop` 的核心单测（`windows.test.ts`、`shell.test.ts` 一带） |
| 协议注册的期望值 | `url-scheme.test.ts` |
| Windows 上点链接的真实行为 | 开发者手动验证，记进证据 |

## 7. 验证

- 单测与 dom 测试：各片的文件，加 `bun run test:affected`。
- e2e，新文件 `e2e/plugin-links.e2e.ts`：
  - 用 init script 在页面装一个假的壳发送函数，让 `available` 为真（先查有没有现成的桌面 e2e 写法），再在页面派发 `nbook-desktop` 的 `link` 事件；
  - 断言设置窗口切到插件页、安装框预填、没有发出 `stage`；市场添加同样。
- 合入前另跑 `e2e/plugins.e2e.ts`、`e2e/plugin-marketplace.e2e.ts`（市场页改了）。开工前在起点各跑一遍记基线。
- 真实的 Windows 行为由开发者在 pc-notype 上验证，用升到 2.0.8 后打的包：
  - 在 Edge 里点 `nbook://install?source=…`，应用没开时冷启动、开着时送到最近的窗口；
  - 注册表的键正确；
  - 链接里带引号、空格时不多拆参数。
- 未验证的边界：
  - macOS：只是预览，没有真机；
  - 浏览器对自定义协议 URL 的长度上限没实测，2048 是保守值；
  - Electrobun 2.0.8 的 argv 转发只读了上游的 issue 与发布说明。

## 8. 测试分工

体量中等，主会话派 Sonnet coder 按片实现，e2e 由实现切片 2 的同一个 coder 写（页面行为与它绑定）。

e2e 用的 `data-*`：
- 安装框沿用 `data-plugin-install-dialog`、`data-plugin-path`，新增 `data-plugin-install-link`；
- 市场添加框沿用 `data-plugin-market-add-dialog`、`data-plugin-market-add-input`，新增 `data-plugin-market-add-link`；
- 无效链接的通知按文字断言。

## 9. 不做与风险

不做：

- Linux 的 `.desktop` 注册；
- 网页版的 `registerProtocolHandler`；
- 链接直接装（不经确认）；
- 本地与 ssh 来源；
- “来源可信”的白名单；
- 卸载时清理注册表。

风险：

- **Electrobun 升级**可能牵出别的打包问题。升级单独提交，打包验证不过就先停在这一片。
- **参数注入**：`"%1"` 加引号；壳只取第一个以 `nbook:` 开头、过了粗检的参数；页面再按 3.1 严格解析。
- **多次点击**：只留最后一个，忙时丢弃并告知，不排队。
