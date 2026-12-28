---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.browser-host
owners:
  - application-runtime
  - nb-host
---

# 浏览器宿主与窗口运行实例

## 目标与非目标

每个浏览器窗口在根组件挂载前建立自己的运行实例，从服务端取得有效插件集合，连上服务端的内核 RPC 端口（地址栏指定了项目时同时绑定该项目），激活 `nbook.workbench` 并恢复布局，再挂载界面。页面不再自行创建运行时。窗口只在引导接口与远程服务链路上依赖服务端，为以后外壳独立部署保留边界。

明确不承诺：

- 第一版只支持同源部署（后端同时提供页面与接口）；外壳独立部署（例如 CDN）不是第一版目标。
- 不定义第三方浏览器代码的装载与共享模块表（[`runtime.plugin-code-loading`](plugin-code-loading.md)），不定义远程服务与 RPC 协议本身（[远程服务与 RPC 协议](plugin-channel.md)）。
- 窗口一生只绑定一个项目代次或不绑定，不在页面内切换项目：切换项目即导航到新地址、整页重新加载。
- 不定义 workbench 的布局算法与视图实例模型，它们沿用 View Host 设计与 workbench 的能力 Spec。
- 浏览器卸载页面时不保证任何异步清理完成。

## 术语与参与者

- **外壳**：`index.html` 与前端入口（Vite 构建）。内置插件的浏览器入口随外壳一起构建。
- **前端入口**：`packages/neuro-book/src/web/main.ts`，在挂载根组件前建立窗口运行实例。
- **引导接口**：窗口启动时向服务端取有效插件集合与协议版本的宿主内部接口。加载鉴权插件后需要登录；壳子阶段不加载鉴权插件，服务端只监听本机（[`runtime.server-host`](server-host.md)）。
- **窗口运行实例**：每个窗口一个，彼此隔离；关闭窗口即结束该实例。
- **连接对象**：窗口与服务端之间唯一的通信出口，承载引导请求与远程服务的链路；服务端地址可配置。远程服务走内核 RPC 端口上的 WebSocket（[ADR 0024](../../adr/0024-multi-instance-runtime-topology.md)）：引导响应给出 RPC 端口与路径，窗口用页面自己的主机名与协议（`http` 对应 `ws`，`https` 对应 `wss`）拼出地址，使连接的 `Origin` 与页面一致。
- **浏览器节点**：窗口运行实例的远程节点，实例描述为 `{id: 实例 id, kind: "browser", role: "client", project: null, client: 客户端身份}`；绑定项目后描述带上服务端回复的项目代次。
- **项目绑定**：地址栏查询参数 `project`（`/?project=<短名或 id>`）指定窗口要绑定的项目，握手时交给服务端；服务端打开项目并回复 `{id, name, generation}`（[`runtime.projects`](projects.md)）。没有这个参数的窗口不绑定项目。
- **客户端身份**：存在浏览器本地存储（键 `nbook.client-identity`）里的随机标识，同一浏览器配置下跨刷新与多个窗口不变；本地存储不可用（隐私模式、被禁用）时退回本页随机值。与每次启动都换新的实例 id 区分。
- **宿主页**：窗口还没有可挂载的工作台、或已不能继续使用时显示的页面：启动中、连接失败、版本不一致、启动失败、服务端已重启、无法打开项目或项目已关闭。

## 输入与前置条件

- （planned）加载鉴权插件时用户已登录，未登录时交给鉴权插件的登录流程；缺口：鉴权插件尚未实现，当前没有登录流程。
- 服务端运行实例已就绪（请求在就绪前等待，[`runtime.server-host`](server-host.md)）。
- 浏览器不低于基线：Chrome、Edge 119，Firefox 124，Safari 17.4。基线由内核用到的 `Promise.withResolvers`、`AbortSignal.any` 决定，前端构建目标与它一致。

## 输出与可观察行为

**启动序列：**

1. 加载外壳：`index.html` 与前端入口；脚本运行前页面只有静态的加载页：底色上一条居中的进度条，不带文字。底色、文字与进度条的颜色取这个浏览器上一次应用的主题：宿主在主题每次写到文档根时记下明暗与这几种颜色（浏览器本地存储），`index.html` 头部的内联脚本在第一帧前读回；这个浏览器第一次打开、记录读不出（明暗或任一种颜色不合格就整条不用）或本地存储不可用时，取主题缺省配色、明暗跟随系统。记录里还可以有两个各自独立的可选字段：主题的场景图（同源路径）与进度样式（`dots`、`pulse`、`page`，缺省的 `bar` 不记），内联脚本读回后把场景图画成加载页的背景、按样式换进度指示的形状（[`theme.skins`](../theme/skins.md) 输出 19）；字段不合格（不同源、含不安全字符或编码的斜杠、过长、不认识的样式名）只丢这一项，不影响颜色，也不影响另一项。加载页的样式在 head 里直接引用，第一帧起就是这个样子；之后出现的书名与提示定位在进度条上下，不推动它。
2. 前端入口在挂载根组件前调用引导接口（地址栏带 `project` 时一并带上），取得有效插件集合（每个插件的 id 与版本：有浏览器入口的插件，加上只有顶层声明式贡献的插件，[`runtime.plugin-manifest`](plugin-manifest.md) 输出 11）、消息目录索引、集合修订号与协议版本；目录索引列出本次启动集合里写了 `l10n` 的全部第三方插件（不只是在浏览器登记的，只有服务端入口的插件也在内），每项是插件 id、源语言、语言列表、内容摘要与目录端点的地址前缀；带 `project` 且这部作品已登记时还有它的显示名（书名，没有时是目录原名，[`runtime.projects`](projects.md) 术语），加载页随即在进度条上方显示书名、下方提示“正在打开”。服务端还没就绪或作品没登记时不带，加载页只有进度条。请求失败时显示带重试的连接失败页，不渲染半个工作台；协议版本不同、或服务端启用了本外壳没有的内置插件（id 以保留发布者 `nbook.` 或内核的 `runtime.` 开头）或内置插件的版本不同时提示刷新；第三方插件不要求在外壳构建内（第 4 条）；响应结构不符合协议或缺少窗口必需的插件（`runtime.diagnostics`、`nbook.state`、`nbook.commands`、`nbook.workbench`）时显示启动失败页。
3. 首连：读取客户端身份与地址栏的 `project` 参数，建立浏览器节点，按引导给出的端口连接 RPC 端口并完成握手（[远程服务与 RPC 协议](plugin-channel.md)；带 `project` 参数时握手同时请求绑定，项目没在运行时服务端会先启动它，握手可能要等几秒），之后才建立运行实例，使插件激活时远程服务已可用。连接或握手失败显示带重试的连接失败页；握手以 `wire-version` 被拒显示版本不一致页；以 `project-unavailable` 被拒显示“无法打开项目”页。
4. 建立窗口运行实例：浏览器节点交给运行实例；按集合登记本外壳构建进去的浏览器插件，插件集合以服务端为准，浏览器不自行增减；集合里没有浏览器入口的插件只登记它描述里的顶层贡献。内置插件的浏览器定义随外壳构建，引导只给 id 与版本；第三方插件另给清单（`package.json` 的原始内容，入口只留浏览器的）与插件文件 URL 的前缀，窗口用同一个 `readPluginManifest` 读出清单，按清单登记它的浏览器入口与顶层贡献，读不了时显示版本不一致页；入口的代码在激活时经插件文件端点取回（[`runtime.plugin-code-loading`](plugin-code-loading.md) 输出 2），宿主模块表在第一个第三方入口激活时建立。清单引用了本窗口不认识的内置合同等登记不了的情况，只登记它的顶层贡献并记诊断，不挡窗口启动。有样式的第三方插件在窗口登记时就加入样式表，窗口结束时移除。
5. 激活 `nbook.workbench`，解析它交出的页面表，恢复布局，挂载根组件。窗口就绪的状态带绑定结果 `project: {id, name, title, generation} | null`（`title` 是引导给的显示名，引导时没拿到则退回短名）；宿主以本地能力把它提供给浏览器插件（例如工作台在标题栏显示 `title`），插件不经远程服务另取。整页导航同样是本地能力（`windowNavigationKey`）：`navigateDocument(href)` 整页加载到地址（例如“打开项目”），`reloadDocument()` 重新载入当前文档、地址不变，`openExternal(href)` 在新标签页打开外部地址、返回 `opened` 或被浏览器拦截时的 `blocked`（后两个用于[外壳四](../ui/workbench-shell.md)的“重新载入”与“文档”命令）；三者都只发出请求，页面已有的离开保护照常生效；另有 `currentUrl()`（当前文档的地址）与 `replaceUrl(href)`（不导航地替换地址栏，读过一次性参数后去掉它们，例如编辑器的继续写作参数）；远程服务链路的在线、离线与变化也是（`windowConnectionKey`：`state()` 与 `onChange(listener)`，例如配置插件在回到在线时重新订阅失败的层）；时钟 `clockKey` 与服务端相同。页面由工作台的贡献点 `workbench.pages` 汇集（工作台自己的 `/` 加上其它插件贡献的页面，例如开发模式的 `/lab`）；宿主按页面表建立路由，等首次导航完成（当前页面的模块已加载）才挂载，页面表之外的路径显示“页面不存在”。声明了“离开时整页加载”的页面，导航去别的路径时整页加载。
6. （planned，缺口：全仓库找不到 `onView:<id>` 触发逻辑）可见视图触发 `onView`，激活其所属入口；不可见视图的入口不加载。
7. （planned，随 [`runtime.plugin-hot-plug`](plugin-hot-plug.md) 实现）订阅插件集合变化（经远程服务）。订阅建立（含重连后重建）时，窗口核对服务端发来的集合修订号，与引导时取得的不同就重新取得集合并对齐，保证引导与订阅之间发生的变化不会丢失；此后的插件集合变化经订阅到达，按 `runtime.plugin-hot-plug` 同步。
8. **界面语言。**窗口建一个翻译引擎（[`ui/i18n`](../ui/i18n.md)），作为窗口能力 `windowTextKey`（`src/shared/window-text.ts`）交给本窗口插件，并注入宿主页、页面与启动失败页三个 Vue 根。引擎的当前语言在设置插件激活前取本地记录（键 `nbook.host-locale`，值不在宿主语言集合里当作没有），没有记录取 `zh-CN`；设置插件的 `locale` 入口激活后由它推设置里的值，值来自用户层时宿主把它写成本地记录，缺省值不写。没有翻译引擎能力的实例（只装插件的测试场地）里这个入口什么都不做。首连之后、登记插件之前，窗口按目录索引经消息目录端点（[`runtime.plugin-code-loading`](plugin-code-loading.md) 输出 10）取齐第三方插件的每种语言的目录，按 [`runtime.plugin-manifest`](plugin-manifest.md) 输出 12 检查后以插件 id 为命名空间登记进引擎；内置插件的目录随外壳构建，不经端点，同一时刻登记。某种语言的目录取不到（404 为 `not-found`，其它网络或服务端错误为 `fetch-failed`）或内容不合规则（`invalid`）时，这种语言不登记，其余语言照常登记，文字按回退链显示；每份取不到的目录在 `window.plugins.problems()` 里是一条 `catalog-unavailable` 问题（插件 id、语言、原因与详情），另记一条诊断；插件的入口与贡献照常登记与激活，窗口照常启动。失败页、找不到页面、离线横幅与加载页的文字在宿主目录 `nbook.host`（`src/web/locales/`）；加载页在脚本运行前按本地记录设 `<html lang>` 与读屏名，引擎建好后 `<html lang>` 跟随当前界面语言。

**断线与重连：** 窗口可用后 RPC 链路意外断开时，窗口转为离线：界面保留，页面根元素标注离线并显示一条离线横幅，远程调用返回 `unavailable`。窗口按退避间隔重连（0.5、1、2、4、8 秒，之后每 10 秒），每次先重新取引导（服务端重启后 RPC 端口可能已变），再连接与握手：

- 连回同一服务端进程（绑定了项目时还要是同一项目代次，即在宽限期内重连）：转回在线，横幅消失，仍有效的订阅重建并收到 `onResync`；
- 服务端已换进程（握手的 `boot` 不同）：转为“服务端已重启”宿主页，不再重连、不自动刷新，只给刷新；说好的重启除外（输出 13）；
- 绑定的项目代次已结束（握手以 `project-gone` 被拒，或服务端回复的绑定与原来的不同）：转为“项目已关闭”宿主页，不再重连，只给刷新与“回到 `/`”（不打开项目）；刷新即按地址栏重新打开项目，得到新代次；
- 握手以 `wire-version` 被拒：转为版本不一致页；
- 其它失败：继续退避。

**窗口关闭：** 按依赖逆序停止本窗口的入口，尽力而为，不等待异步完成；关闭 RPC 链路、取消重连。服务端随链路断开结算本窗口的在途请求与订阅：刷新页面时，旧页发出、仍在执行的请求收到终止信号，新页是新的实例。

**失败呈现：** 宿主页按原因给出动作：连接失败可以原地重试；无法打开项目可以原地重试，另给“不打开项目”的链接回到 `/`；版本不一致、启动失败与服务端已重启要刷新页面才可能恢复（取得与服务端同一次构建的外壳、与新服务端进程重新握手），只给刷新；项目已关闭给刷新与回到 `/`。页面的标题与提示按失败状态取自宿主目录；诊断原文（异常 message、握手被拒的说明，英文、已脱敏）不进主文案，收在页面的“详情”里，没有原文时不出现这一节（planned）。服务端已重启、项目已关闭与版本不一致页另列出浏览器插件经本地能力 `windowRescueKey`（`register(provider) → release`，提供者同步返回 `{path, text, note?}` 列表，`note` 是可选的说明，文字值，按窗口的当前语言显示）交出的未保存正文，每项给文件路径、提供者的说明（有时才有）、可选中的只读文本与“复制正文”：宿主转入这些终态时，在停止插件之前同步调用全部提供者；没有内容时页面不变（planned，第一个提供者是 [workbench.editor](../workbench/editor.md) 输出 22）。本窗口中某个浏览器入口激活失败时，只影响本窗口；插件管理把各窗口的失败与服务端状态分开显示。视图原位显示失败原因，workbench 保留其布局项；工作台经本地能力 `windowPluginsKey`（`window.plugins`，外壳二）查询入口状态、订阅变化，并对激活失败的入口执行恢复与重新激活（工作台只用于视图所属的入口，[`workbench.views`](../workbench/views.md) 输出 8）；`window.plugins.problems()` 返回本窗口的问题（入口激活失败、受阻与被拒的贡献、取不到的消息目录，前三种形状同插件管理列表里的问题，[`runtime.plugin-install`](plugin-install.md) 输出 10），插件页用它显示浏览器一侧的问题。

**宿主发起的关闭前询问：** 桌面壳（[`runtime.desktop-shell`](desktop-shell.md)）关一个窗口之前问页面能不能关。原生窗口的关闭不触发浏览器的 `beforeunload`，这条路径代替它；在普通浏览器里不会收到询问。

9. **关闭参与方。** 本地能力 `windowCloseKey` 给本窗口的浏览器插件一个登记 `participate(participant) → release`。参与方是 `(request: {reason: "window" | "quit" | "external-server"; signal: AbortSignal}) => Promise<"allow" | "deny">`，可以在里面结算、保存、向用户询问。参与方的 `allow` 只是同意：这时还不能丢弃任何东西，窗口真的关掉时页面随之结束；询问之后被否决或取消，页面上的一切照旧。`signal` 在这次询问结束（壳那边取消关闭、强制关闭或窗口已关，或本窗口有新的询问）时 abort：参与方收起自己的对话框，不再发起新的保存，已发出的保存照常完成；它之后交回的结果不被采用。没有桌面壳时登记照常可用，只是不会被调用。
10. **回答询问。** 窗口收到壳的询问后立即告诉壳“已接下”，并在页面上盖一层“正在关闭”：询问期间页面不接受输入（编辑、点击、快捷键），参与方与宿主自己的对话框在这一层之上；窗口外框（输出 12）例外，窗口照样能最小化、最大化，再点关闭交给壳（层的遮罩盖满窗口，这时窗口不能拖动）；询问以 `deny` 结束或被壳结束时撤下，以 `allow` 结束时窗口随即关掉。然后依次：
    - **参与方**：窗口就绪时按登记顺序逐个调用参与方，前一个完成才调下一个；有一个回答 `deny` 就停下、回答 `deny`。参与方抛错或失败（不是因为 `signal` abort）时写一条诊断，页面说明“关闭前的检查出错”，诊断原文收在“详情”里，给“仍然关闭”“取消”，选“仍然关闭”就接着调下一个参与方。询问期间窗口离开就绪（服务端重启、项目已关闭）时，正在调用的参与方的 `signal` abort，改按宿主页这一支接着问。窗口还没就绪（加载页）或显示的是宿主页时没有参与方要调；宿主页列出了未保存的正文（“失败呈现”）时改为在页面上确认“关闭后这些正文会丢失”，取消则回答 `deny`；
    - **在跑的工作**：原因是 `quit` 时，不论窗口处在哪种状态（工作台、书架、宿主页），向本页面的服务端取在跑的工作（[`runtime.server-host`](server-host.md) 的“在跑的工作”）。有工作时在页面上提示“关闭后 NeuroBook 的服务会停止，下面的工作会被中断”，逐项列出（文字按窗口的当前语言显示），给“取消”（缺省）与“仍然关闭”；取不到（连接断开、服务端出错）或其中有登记方报告失败时，同样提示，并写一项“无法确认是否有工作在跑”；没有工作时不提示；
    - **外部服务端询问**：原因是 `external-server`（关掉最后一个桌面窗口，而当前连着外部命令行等启动的同版本服务端）时，参与方与宿主页未保存正文都通过后，在页面上提示外部启动的本地服务仍在后台运行，给“仅关闭窗口”（保留后台服务，回答 `allow`）、“一并停止服务”与“取消”（缺省，回答 `deny`）；选“一并停止服务”时先像 `quit` 一样取在跑的工作（有工作或无法确认时列出并二次确认），通过后回答 `allow-and-stop-server`；
    - **回答**：上面都过了才回答 `allow`（或 `external-server` 下的 `allow-and-stop-server`），否则 `deny`。
    这次询问一结束（`signal` abort），宿主立即停止：不再调用后面的参与方、不再取工作、撤下自己弹出的对话框、不再给壳回答。每一步等待之后都先核对询问是否已结束。同一窗口新的询问到来时，上一次先按结束处理；上一次以 `allow` 结束、“正在关闭”层一直没撤（其间页面不接受输入）时，新的询问不再调用参与方，从宿主页与在跑的工作两步接着问（壳以 `quit` 重问的情形，[`runtime.desktop-shell`](desktop-shell.md) 输出 16）。以 `allow` 结束后 10 秒窗口仍没关掉、也没有新的询问，撤下这一层、写一条诊断，页面恢复可用。
11. **页面与壳之间只有三类事。** 除了网页本来就有的新窗口请求（[`runtime.desktop-shell`](desktop-shell.md) 输出 12），窗口与壳之间只有关闭前询问（输出 9、10）、窗口外框（输出 12）与更新提示：宿主把壳交来的提示交给工作台用通知显示，把用户的选择交回壳，页面就绪时告诉壳以便壳重发还没处理的提示（[`runtime.desktop-update`](desktop-update.md) 输出 3）。页面里的插件拿不到壳的其它能力，`windowCloseKey` 也不暴露壳本身。另有窗口能力 `windowDesktopKey`（`{available, reportSettings(values), onLink(listener), serverOwned?(), onServerOwned?(listener), serverOwnership?(), onServerOwnership?(listener), adoptServer?(options)}`）：`available` 是窗口在不在桌面壳里（窗口启动时页面里有没有壳的发送函数，之后不变）；插件经它把桌面专属设置的有效值交给壳（[`runtime.desktop-shell`](desktop-shell.md) 的“桌面专属设置”），不在壳里时什么都不做；窗口在桌面壳里时另提供 `serverOwned()`、`onServerOwned(listener)`、`serverOwnership()`（含 `mode: "owned" | "external" | "abandoned"` 与 `targetRunId`，尚未推送时为 `null`）、`onServerOwnership(listener)` 与 `adoptServer({force?, expectedRunId?})`（请求壳在原来源温和接管指定的外部同版本服务端，见 [`runtime.desktop-shell`](desktop-shell.md) 输出 42），普通浏览器里不提供这五个方法。`windowDesktopKey` 的 `onLink(listener: (link: string) => void) → 取消订阅`：收壳送来的外部链接（[`runtime.desktop-shell`](desktop-shell.md) 输出 40），交一次：没有订阅者时存着，最多一条，新到的替换旧的；第一个订阅者拿走它，之后到的直接交给当前订阅者。只有窗口在壳里时接收（同 `available`），普通浏览器里 `onLink` 永远不调，页面里别的脚本派发同名消息也不会触发它；在壳里，页面脚本派发的同形消息与壳的分不出来，收下的链接照样要过页面的严格解析与用户确认。

**窗口外框：** 桌面窗口没有系统标题栏时（[`runtime.desktop-shell`](desktop-shell.md) 输出 10），页面自己画窗口按钮与标题栏。

12. **窗口外框。** 预加载脚本定义了只读的能力标记 `__nbookDesktopFrame` 时，宿主在窗口启动之前（加载页阶段之后）画窗口外框，不随宿主页与工作台切换卸载；没有标记（普通浏览器）时什么都不画、不改任何样式。标记的值说明窗口按钮归谁：1 是页面自己画（Windows）；2 是系统的红绿灯留着（macOS，`<html>` 的 `data-desktop-frame` 值为 `native-controls`）：不画窗口按钮、不问窗口状态，窗口按钮的宽度（`--nb-window-controls-width`）是 0，改在标题栏左端让出红绿灯的宽度（`--nb-window-controls-start`，80px）：工作台标题栏的左栏开头、后备标题栏的左端；搜索仍在窗口正中，逐级让位把这段宽度算进去。以下“窗口按钮”“分隔线”几条只对值为 1 的窗口成立。
    - **窗口按钮**：右上角的最小化、最大化（或还原）、关闭，贴住窗口右缘，与页面的标题栏同高（工作台 44px，别的页面 36px），层级在模态与命令面板之上。样子与页面标题栏里的图标按钮是一套：同样的线条图标，每个按钮中间一块与标题栏按钮同样大小的“芯”，悬停与按下点亮它（关闭悬停是 Windows 的红配白色图标），不随窗口是否在前台变淡；命中区比芯大（每个宽 34px、与标题栏同高，关闭按钮一直到窗口右上角）。按钮组左边一道短分隔线，与页面标题栏右端的按钮分成两组。高对比度模式下图标仍看得见。按下时交给壳；名字随壳推来的“是不是最大化”在“最大化”“还原”之间换，外框一建立就问一次，整页导航之后按钮从一开始就对。不是 Tab 停靠点，键盘用系统菜单与 Alt+F4（磨砂窗口没有系统菜单，见 [`runtime.desktop-shell`](desktop-shell.md) 输出 32，用 Alt+F4 与 Win+方向键）。
    - **页面自己的标题栏**：页面在 `#app` 里放一个带 `data-desktop-titlebar` 的元素，表示自己画了标题栏，它要满足：在窗口顶端、高 36px（工作台是 44px）；右端留出窗口按钮的宽度（CSS 变量 `--nb-window-controls-width`）；空白处 `app-region: drag`，有点击或悬停行为的部分 `no-drag`（同时写 `-webkit-app-region`）：相邻控件放进一个带 `data-desktop-nodrag` 的容器、整组不可拖动（组内的缝也不能拖），一条标题栏至多三组；没进组的按钮、链接、输入控件与可聚焦元素由全局样式兜住。工作台的标题栏就是这样（[`ui.workbench-shell`](../ui/workbench-shell.md) 输出 28）。书架首页也自己占这一条（[`workbench.bookshelf`](../workbench/bookshelf.md)）：一条没有内容、不画底色与分隔线的透明行，窗口按钮浮在页面的底纹上，像 JetBrains 的欢迎页；属性值写 `plain`，窗口按钮左边那道分隔线随之隐去（占位不变），页面向下滚动时这一行留在顶端。
    - **后备标题栏**：页面没有自己的标题栏时（宿主页、页面不存在），宿主在顶上画一条 36px 的标题栏：图形标志与文档标题，整条是拖动区域，页面整体下移 36px。文档标题变了跟着变。
    - **磨砂窗口**：窗口以磨砂背景建出时（[`runtime.desktop-shell`](desktop-shell.md) 输出 32），预加载脚本在 `<html>` 上设 `data-window-backdrop="mica|acrylic"`（页面脚本之前），样式据此让窗体底透明；页面把文档根的明暗（`data-nb-appearance`）经 `window-appearance` 消息交给壳，变了再交。没有这个属性（普通窗口、普通浏览器）时什么都不发、不改样式。
    - **让位**：外框开着时视口不滚动，`#app` 是标题栏以下的固定盒子、自己滚动；页面根的整屏高度用 CSS 变量 `--nb-viewport-block`（缺省 `100vh` 或 `100dvh`），外框开着时它是 `#app` 的高度。页面不自己减去标题栏的高度。离线横幅不盖住窗口按钮。
    - **浮层**：经 Portal 挂到 `body` 下的浮层（对话框与遮罩、菜单、提示、浮动窗口、命令面板）都不是拖动区域，盖在标题栏上时点下去是点浮层；模态开着时整个窗口因此不能拖动。页面根里自己固定定位的浮层（通知、离线横幅）仍按登记的层级压在模态之上。
    - **区域矩形的数量**：浏览器把每个值不是 `none` 的盒子各报成一个矩形，`app-region` 又被后代继承；清单一变，WebView2 就重摆非客户区的子窗口，清单大且常变时窗口失去响应（issue #291）。所以标题栏是一个拖动矩形加至多三个不可拖动矩形，`body` 下每个浮层的根是一个不可拖动矩形，位置脱出根的面板（右键菜单的各级子菜单）另各占一个，其余后代都写 `app-region: initial`（不能写 `none`，Chromium 把它当 `no-drag`）。浮层里切页、滚动、换内容时它的根不动，矩形清单就不变。浮层根因此要是有实际尺寸的盒子：0 高的外壳套着 `position: fixed` 的内容时，内容得不到 `no-drag`。
    - **文字选择**：外框开着时，界面框架的文字（标题栏、标签、面包屑、导航、工具栏、按钮、菜单、状态栏、空态说明、书架）不能选中，像原生应用；内容可选、可复制：Markdown 正文（编辑器纸面里的不可编辑节点也算）与展示器、对话里的消息与工具输出、审批向导的命令与参数、上下文检查器与请求详情、代码块与详情对话框、设置项的名字、说明与值、批注意见、错误提示（`role="alert"`）与对话框的出错行、宿主页的文字、路径与命令输出。输入框、文本域与可编辑的正文照常能选、能编辑。通知、确认对话框与气泡面板不可选（复制原文走详情对话框）。HTML 预览的 iframe 是另一份文档，不受这条影响。没有能力标记（普通浏览器）时没有这条全局规则：框架控件自己声明不可选，内容自己声明可选，其余照浏览器默认（组件怎样声明见 [nb-ui 开发规范](../../../packages/nb-ui/docs/ui-development-spec.md)的“文字能否选中”）。
    - 静态加载页阶段还没有窗口按钮：整页是拖动区域，关闭用 Alt+F4 与任务栏。

13. **说好的重启。** 引导应答另带服务端本次运行的 `runId` 与 `restartedFrom`（[`runtime.server-host`](server-host.md) 的“重启请求”；可选字段，协议版本不变）。窗口记下首次引导的 `runId`；重连时每次重取的引导里，最近一次取到的 `restartedFrom` 等于这个 `runId`、随后的握手发现服务端已换进程时，窗口先照“失败呈现”收集未保存的正文：没有时整页重新加载当前地址，不显示“服务端已重启”页；有时照旧显示该页与正文。重新加载发出 5 秒后页面还在（页面上的离开确认被用户选了“留下”，或导航被拒）时，重新收集一次未保存的正文，转入“服务端已重启”页，不让窗口停在离线。其余情形照旧停在“服务端已重启”页：意外退出、桌面壳崩溃后的“重新启动服务”、开发模式改后端文件的重启（这几种 `restartedFrom` 为空），以及窗口来自更早的进程（连续两次重启，`restartedFrom` 对不上）。已知限制：未保存内容只认经 `windowRescueKey` 交出的，目前只有编辑器正文；Agent 输入框的草稿、填了一半的表单等在自动重新加载时丢失。

**可分离的三条边界：**

1. 浏览器与服务端之间的通信只经连接对象，服务端地址可配置；
2. 浏览器启动只依赖引导接口；
3. 共享模块的接入不依赖服务端改写 `index.html`。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 外壳已加载 | 引导成功，工作台激活并交出根界面 | 挂载界面 |
| 外壳已加载 | 引导请求失败，或 RPC 连接、握手失败 | 连接失败页；重试成功后继续启动序列 |
| 外壳已加载 | 引导协议版本、插件版本或 wire 版本不一致 | 版本不一致页，提示刷新 |
| 外壳已加载 | 响应结构错误、缺少必需插件或必需入口激活失败 | 启动失败页，原文在“详情”里，不挂载根组件 |
| 外壳已加载 | 握手以 `project-unavailable` 被拒（项目不存在、未登记、启动失败、服务端正在停止） | 无法打开项目页，原文在“详情”里；重试成功后继续启动序列 |
| 可用 | 插件集合变化 | 按依赖逆序停止、按依赖顺序启动受影响的浏览器入口 |
| 可用（在线） | RPC 链路断开 | 离线：标注离线，按退避重连 |
| 离线 | 重连到同一服务端进程 | 在线；重建订阅并 `onResync`（按当时的插件集合对齐随热插拔） |
| 离线 | 重连发现服务端已换进程 | 服务端已重启页，只给刷新，不再重连；说好的重启且没有未保存正文时整页重新加载（输出 13） |
| 离线 | 重连时 wire 版本不一致 | 版本不一致页 |
| 离线 | 重连发现绑定的项目代次已结束 | 项目已关闭页，只给刷新与回到 `/`，不再重连 |
| 可用 | 窗口关闭或刷新 | 尽力停止入口，关闭链路；服务端结算本窗口的在途请求与订阅 |
| 任何状态 | 桌面壳的关闭前询问 | 接下询问；按输出 10 调用参与方、汇总在跑的工作，回答 `allow` 或 `deny`；窗口状态不变，关不关由壳决定 |

多个窗口互相独立：一个窗口的实例关闭或失败，不向服务端发送全局停止，不影响其它窗口。

## 副作用与数据

- 窗口运行实例的状态都在内存中；布局持久化归 workbench。
- 本能力不写服务端数据；窗口关闭不代表服务端上与该窗口相关的后台任务结束。

## 失败与恢复

- 引导接口失败（网络失败、非 2xx、正文不是 JSON）：连接失败页，“详情”带状态码与服务端错误码，原地重试；不渲染部分界面。
- 协议版本或插件版本不一致：版本不一致页，刷新页面。
- 启动必需的浏览器入口（例如 `nbook.workbench`）在本窗口激活失败：本窗口显示启动失败页，原文在“详情”里，不挂载根组件；服务端与其它窗口不受影响。
- 单个浏览器入口失败：只影响该入口；其它入口与窗口照常。
- 远程服务链路断开：界面显示离线状态并持续退避重连，用户操作经远程服务调用时返回 `unavailable`。
- 服务端已换进程：显示服务端已重启页，由用户刷新；不自动刷新，避免以后丢失页面上未保存的内容。开发模式改后端文件导致后端重启时同样出现这一页。说好的重启见输出 13。
- 无法打开项目：给重试与回到 `/`，服务端的说明在“详情”里；不回退为不绑定项目的窗口。
- 项目已关闭（宽限期满、项目子进程崩溃、服务端停止后又启动）：显示项目已关闭页，由用户刷新或回到 `/`；不把窗口改投新的项目代次。
- 页面被强制卸载：不保证清理；服务端以链路断开为准（WebSocket ping 不回应时空闲 120 秒断开）。

## 边界与兼容

- **owner**：application-runtime（浏览器宿主适配器）；内核合同沿用 [`runtime.application`](application.md)。
- **迁移**：v2 由前端入口建立窗口运行实例，页面组件不创建运行时；旧应用的 Nuxt client plugin 与页面内创建路径不迁移。
- **安全**：（planned，鉴权插件未实现前不生效）加载鉴权插件后，引导接口与插件文件需要登录；浏览器不获得状态根、安装目录等服务端内部路径，也不获得数据库对象与凭据（引导响应只有协议版本、修订号、插件 id 与版本、第三方插件的清单与文件 URL 前缀、消息目录索引、RPC 端口与路径）。用户自己登记的项目目录路径可以经 `nbook.projects` 显示给用户（[`runtime.projects`](projects.md)）。
- **现状**：宿主发起的关闭前询问（输出 9、10）已实现，输出 11 的更新提示随桌面版自动更新（[`runtime.desktop-update`](desktop-update.md)）实现、仍标 `(planned)`；按需激活（输出 6）、插件集合的订阅与热插拔联动（输出 7）、鉴权（“输入与前置条件”、本节“安全”）与第三方浏览器入口（随 [`runtime.plugin-code-loading`](plugin-code-loading.md)）标 `(planned)`；布局恢复随工作台外壳加入。
- **兼容**：引导接口是宿主内部协议，以协议版本协商（引导响应加入 RPC 端口时升为 2，带第三方插件的清单与文件 URL 前缀时升为 4，带消息目录索引时升为 5）；集合修订号由插件 id 与版本得出，第三方插件另并入版本目录的内容摘要，同版本重装后修订号也变；目录索引的每一项（插件 id、摘要、源语言与语言列表）同样并入修订号；远程服务链路以 wire 协议版本协商；外壳与服务端版本不一致时提示刷新。浏览器基线见输入与前置条件。

## 验收与 Smoke

1. **挂载前建立实例。** 页面首屏出现前，窗口运行实例已建立、`nbook.workbench` 已激活，布局从持久化中恢复。
2. **引导失败。** 外壳已经加载、但引导请求失败时（例如服务端正在重启、网络中断；同源部署下服务端完全停止时浏览器连外壳都取不到，不属于本场景），显示带重试的连接失败页，没有半个工作台；引导恢复后重试成功。
3. （planned，随输出 6 的按需激活）**懒激活。** 资源管理器视图不可见时 Files 的浏览器入口未激活；展开侧栏显示该视图时激活。
4. **多窗口隔离。** 两个窗口中一个关闭，另一个不受影响，服务端不停止；一个窗口的入口失败不影响另一个窗口。
5. （planned，随输出 7 的插件集合订阅）**插件集合变化。** 服务端启用一个插件后，两个已打开窗口都出现其视图，不刷新页面。
6. **离线与重连。** 断开 RPC 链路后窗口标注离线；重连后离线标注消失、订阅收到 `onResync` 且之后的事件到达。（planned，随输出 7）断开期间服务端禁用一个插件，重连后窗口发现修订号变化并移除该插件。
7. （planned，随输出 7 的插件集合订阅）**引导与订阅之间的变化。** 引导完成后、插件集合订阅建立前服务端启用一个插件，订阅建立后窗口出现该插件的视图。
8. **RPC 连接。** 窗口 ready 后，浏览器插件经远程服务调用服务端插件，提供方看到的调用方是本窗口的实例；客户端身份跨两次窗口启动不变；外站页面连不上 RPC 端口；首次连接失败为可重试的连接失败页；握手 `wire-version` 被拒为版本不一致页。
9. **刷新与服务端重启。** 刷新页面后，旧页发出、仍在执行的请求收到终止信号，新页是新的实例；服务端换进程后已打开的窗口显示服务端已重启页，不再重连。
10. **项目绑定**。`/?project=<短名>` 打开的窗口就绪后绑定结果带项目代次，浏览器插件经 `project` 目标调用项目实例；两个窗口绑定同一项目得到同一代次；地址栏没有 `project` 的窗口不绑定。项目未登记或启动失败时显示无法打开项目页，重试成功后继续启动；“不打开项目”回到 `/`。
11. **项目重连**。宽限期内掐断后重连：同一代次，订阅收到 `onResync`。超过宽限期或项目子进程崩溃后：窗口显示项目已关闭页，不再重连；刷新后得到新代次。
12. **加载页。**从书架打开一部没写书名、目录名是中文的作品：加载页从第一帧起是主题底色上居中的进度条，没有无样式的文字；书名（目录原名）出现在进度条上方、进度条不动；就绪后标题栏显示同一个名字，不显示短名；书房等写了 `loading` 的主题，下一次整页加载的第一帧起就按它的场景图与进度样式画（图取回之前是底色）（[`theme.skins`](../theme/skins.md) 验收 19）。
13. **加载页跟随上次的明暗。**系统与产品的明暗相反（系统深色、产品浅色，或反过来）：这个浏览器第一次打开时加载页按系统；工作台就绪后再打开（刷新），加载页从第一帧起就是产品明暗的底色。
14. **消息目录。** 写了 `l10n` 的第三方插件：窗口就绪时它的目录已按插件 id 登记进翻译引擎；只有服务端入口的插件不在浏览器登记，但它的目录照样登记。安装后某种语言的目录文件被改坏或删掉：窗口照常启动，插件的顶层声明照常登记，`window.plugins.problems()` 有一条这种语言的 `catalog-unavailable`（坏了为 `invalid`，删掉为 `not-found`），其余语言照常登记。升级到目录不同的新版本后，重启前引导给的仍是旧摘要，重启后目录索引与修订号换成新摘要。

15. **关闭前询问。** 两个参与方，第一个询问用户：取消时回答 `deny`、第二个没有被调用；同意后两个都调用、回答 `allow`；询问期间在正文里打字不生效。原因是 `quit`、服务端报出一项在跑的工作时，页面提示并列出它，“取消”回答 `deny`；取不到工作时提示“无法确认”。第一个参与方在保存时壳结束这次询问：它的 `signal` abort，保存完成后第二个参与方没有被调用，页面上没有留下这次询问的对话框，壳没有收到回答。“项目已关闭”页上以 `quit` 询问：照样取工作并提示。
16. **窗口外框。** 带能力标记打开工作台：只有窗口按钮，没有后备标题栏；标题栏空白处是拖动区域，菜单触发器、按钮、搜索、条目都不是；按钮贴住窗口右上角，右栏不压在它下面，两侧够宽时搜索在窗口正中。“页面不存在”：有后备标题栏，内容从 36px 处开始，视口没有滚动条。书架首页：没有后备标题栏，页面从窗口顶端开始，顶端 36px 的透明行是拖动区域、与窗口按钮同高，窗口按钮左边没有分隔线，滚动后这一行仍在顶端。点三个按钮，壳依次收到最小化、切换、关闭；壳推来最大化后按钮名是“还原”。关闭前询问开着时按钮照样能点。命令面板盖在标题栏上时不是拖动区域。场景与 IDE 两种模式的工作台标题栏都只有一个拖动矩形与至多三个不可拖动矩形。设置窗口整个只占一个不可拖动矩形，逐个切换分类时它不变；把窗口拖到标题栏上，按它的顶边仍不是拖窗口。不带标记时什么都不画，工作台占满视口。
17. **文字选择。** 带能力标记打开工作台：编辑器标签、面包屑、Markdown 工具栏、面板头、状态栏与会话面板的空态说明选不中；Markdown 正文与其中不可编辑的原样块、设置项的名字与说明、打不开的文件的说明、“页面不存在”的标题能选中复制，双击标题选中词；设置的搜索框照常能输入、全选。对话里的回复与停靠区里审批向导的路径能选中。没有能力标记时，会话面板的空态说明能选中，编辑器标签、面包屑、工具栏、设置导航与小组标题、书架卡片仍选不中。
18. **说好的重启。** 两个窗口打开同一个服务端，一个窗口的编辑器里有没保存的修改；When 经插件页立即重启；Then 没有未保存内容的窗口自动重新加载、进入新进程，另一个窗口停在“服务端已重启”页并列出那段正文；之后直接结束服务端进程再由托管者拉起（意外退出），两个窗口都停在“服务端已重启”页。
19. **外部链接交一次。** 壳在还没有订阅者时先后送来两条链接：第一个订阅者只拿到后一条；之后到的链接直接交给它；它取消订阅后再到的又存着，等下一个订阅者。普通浏览器里订阅 `onLink` 后，页面脚本自己派发同名消息：监听器不被调用。

Smoke：生产构建的服务端与本机 Chrome 运行场景 1、2、4、13 与协议不兼容（`bun run test:e2e`）；场景 6 的离线与重连部分、场景 8、9 由测试外壳与探针插件在本机 Chrome 上运行（`e2e/rpc.e2e.ts`）；场景 10、11 由测试外壳、探针插件的项目入口与真实项目子进程在本机 Chrome 上运行（`e2e/projects.e2e.ts`）；场景 3、5、7 与场景 6 的插件集合部分随懒激活与插件热插拔实现后补上。Electron 与 WebKitGTK 随桌面版删除，不再列入。 场景 16 由 `e2e/desktop-frame.e2e.ts` 在本机 Chrome 上运行（能力标记与壳由初始化脚本代替；拖动区域只断言计算样式，系统命中见 [`runtime.desktop-shell`](desktop-shell.md) 场景 15 的 Windows 证据）。场景 17 由 `e2e/text-selection.e2e.ts`（生产构建）与 `e2e/lab-agent-ui.e2e.ts` 的“桌面壳里的文字选择”（Lab 场景里的对话与停靠区）在本机 Chrome 上运行，判法是把含某段文案的文本节点整个选中、读用户能复制走的文字。

## 实现合同

- **实现 owner 与入口**：application-runtime。前端入口 `packages/neuro-book/src/web/main.ts`（开发构建另在 `import.meta.env.DEV` 分支里动态加载开发清单的插件），启动流程在 `src/web/boot.ts`（`bootWindowUi({builtin, definitions})`：读客户端身份、建窗口、先 `await browserWindow.start()` 再 `mountWindowUi(...)`；e2e 测试外壳 `src/web/testing/e2e-main.ts` 经同一个函数，只多一个测试插件）；挂载 `src/web/mount.ts`（窗口 ready 时建立路由、等首次导航完成后挂载 `PageOutlet.vue`；未 ready 时先挂 `HostPage.vue`，重试成功后换成页面；首次导航失败显示只能刷新的启动失败页）；路由 `src/web/router.ts`（`createPageRouter({pages, history, navigateDocument})`：router 归宿主，一个文档一个；未匹配路径给 `NotFoundPage.vue`；离开 `reloadOnLeave` 的页面时调用 `navigateDocument` 整页加载，同一路径只改查询参数时照常导航）；窗口 `src/web/host/window.ts`（`createBrowserWindow({connection, page, console, navigateDocument, project?, builtin?, definitions?, hostPlugins?, clientIdentity?, clock?}) → BrowserWindow {state, onChange(listener), start(), stop()}`，状态 `idle | starting | ready{instanceId, root, connection: online | offline, project} | connection-failed | project-unavailable | incompatible | startup-failed | server-restarted | project-gone（失败状态带 reason）| closed`；`project`、`project-unavailable`、`project-gone` 与 `navigateDocument`，窗口以本地能力 `windowProjectKey`（`src/shared/projects.ts`）把绑定交给本窗口插件，`navigateDocument` 以本地能力 `windowNavigationKey`（`src/shared/host.ts`）交出）；远程服务链路在 `@notnotype/nb-host/web`（`createRemoteSession({openRemote, refreshEndpoint, node, clock, onState, onRetryFailed?})`：首连与退避重连；每次重连前调应用的 `refreshEndpoint(signal)` 重取端点，`close()` 中止在途的那一次），NeuroBook 的 `refreshEndpoint` 在 `src/web/host/endpoint-refresh.ts`（重新取引导、核协议版本与结构：版本不同交回不兼容，结构不符与取引导失败交回重试）；客户端身份在 `@notnotype/nb-host/web`（`readClientIdentity(key, () => storage) → {id, problem}`），NeuroBook 的键 `CLIENT_IDENTITY_KEY = "nbook.client-identity"` 在 `src/web/host/client-identity.ts`；加载页的明暗提示 `src/web/host/appearance-hint.ts`（`rememberDocumentAppearance({root, storage, warn})`，键 `nbook.host-appearance`，读的一方是两份 `index.html` 头部的内联脚本）；浏览器适配器在 `@notnotype/nb-host/web`（`BrowserRuntimeHost`，见 [`runtime.application`](application.md)；窗口传 `NEUROBOOK_PLATFORM`）；连接对象 `src/web/host/connection.ts`（`createConnection(baseUrl) → {bootstrap(project?, signal?), openRemote({port, path}), catalog(path)}`，失败抛带 `status` 的 `ConnectionError`（类在 `@notnotype/nb-host/web`）；`openRemote` 调 nb-host 的 `openRpcSocket`，RPC 链路经 `@notnotype/nb-host/socket` 的套接字适配）；浏览器插件装配 `src/web/plugins.ts`（产品：普通插件的定义表 `browserPluginDefinitions` 与宿主适配器的工厂表 `browserHostPlugins`，后者只有诊断）与 `src/web/development-plugins.ts`（开发清单）；宿主页 `FailurePage.vue` 与页面根组件 `PageOutlet.vue`（离线横幅 `.nb-offline-banner`；可观察标记 `data-workbench-root`、`data-window-state`、`data-window-instance`、`data-rpc-state`、`data-page-rendered`（页面首屏画出，由页面自己标，见 PageOutlet.md）、`data-browser-host-status`、`data-page-not-found`）。协议 `src/shared/browser-bootstrap.ts`（`BROWSER_BOOTSTRAP_PATH = /api/runtime/browser-bootstrap`、`BROWSER_PROTOCOL_VERSION = 2`、TypeBox 的 `BrowserBootstrapSchema`）；后端 `src/server/browser-bootstrap.ts`（`browserBootstrap(plugins)`、`createBrowserBootstrapRoute(plugins)`，按本进程加载的清单列出有浏览器运行位置的插件）。工作台交出页面表的服务键 `workbenchRootKey`（`WorkbenchRoot {pages()}`，在 `src/plugins/workbench/web/contracts.ts`），页面贡献点 `WORKBENCH_PAGES_POINT` 与页面声明在 `src/plugins/workbench/shared/contracts.ts`；页面表与贡献校验在 `src/plugins/workbench/web/pages.ts`（贡献 id 写页面路径，同一路径的两条贡献一起被拒绝；`/api`、`/assets` 留给服务端）。 关闭前询问：页面一侧的入口是 `src/web/host/close-query.ts`（`createCloseQuery`，在窗口启动之前由 `boot.ts` 装配，桥、窗口、取工作、提问与“正在关闭”层都由装配方给出），与壳之间的消息形状与收发在 `src/shared/desktop-bridge.ts`（`DesktopBridge`、`ShellMessage`、`CloseReason`）；插件经本地能力 `windowCloseKey`（`WindowClose`、`CloseParticipant`，`src/shared/host.ts`）登记参与方，窗口按登记顺序交出（`window.closeParticipants()`，`src/web/host/window.ts`）；编辑器插件是第一个参与方（[`workbench.editor`](../workbench/editor.md) 输出 66）。
- **关键不变量**：
  - 协议版本先于结构校验：新版本服务端可能改了结构，此时应提示刷新而不是报格式错误。首连与断线重连取引导用同一判定（`src/shared/browser-bootstrap.ts` 的 `declaredProtocolVersion`）：版本号不是整数不算声明了版本，按结构不符合协议处理。
  - 窗口在解析到工作台的页面表后才是 ready，此时其它插件的页面贡献已经在表里（内核先激活全部启动入口、再执行门禁）；只在连接失败后允许原地重试，其它失败要刷新。每次启动尝试使用新的 instanceId。
  - 引导响应 `Cache-Control: no-store`，集合修订号由排序后的 `id@version` 得出，集合与版本不变时跨重启不变。
  - 前端代码不引用后端代码、Node 与 Bun 模块；跨插件的运行时导入只能指向对方的 `shared/contracts.ts`（`src/architecture.test.ts`）。
  - 首连先于建立运行实例：插件激活时远程节点已连上服务端。链路在插件全部停止之后才关闭（插件停止时还要经它释放远程门面）。每次启动尝试新建浏览器节点与连接会话，旧尝试的链路不再改写窗口状态。
  - 重连每次先重新取引导：服务端重启后 RPC 端口可能变了；连回不同的服务端进程即转入 `server-restarted`，不再重连、不自动刷新。退避计时用注入时钟。
  - 客户端身份读写都在 try 里：本地存储不可用时退回本页随机值，原因写到控制台，窗口照常启动。
  - 关闭前询问在窗口启动之前建立：启动中（加载页）来的询问也立即回 `close-ack`，没有参与方要调，原因 `window` 时直接回 `allow`（`close-query.test.ts`）。
  - 参与方按登记顺序逐个调用，前一个完成才调下一个，有一个 `deny` 就停、回 `deny`；壳结束询问（`close-end`）时正在调用的参与方的 `signal` abort、后面的不再调、不再回答（`close-query.test.ts`）。
  - 参与方都同意之后层一直盖着：期间壳以 `quit` 重问或来了新的询问，都不再调参与方，只从宿主页与在跑的工作两步接着问；`allow` 之后 10 秒窗口没关就撤层并写诊断（`close-query.test.ts`）。
  - 项目绑定：首连之后绑定已定、窗口一生不变；首连以 `project-unavailable` 被拒时与连接失败一样只允许原地重试；连接会话把 `project-gone` 与 `server-restarted` 同样当终态，窗口停止运行实例、不再重连。
- **合同测试**：`src/web/host/window-catalogs.test.ts`（真实安装流程与同进程真实后端：场景 14 的目录登记、只有服务端入口的插件、目录损坏与 404 成为问题而窗口照常、升级后重启才换摘要，内置插件随构建带的目录，以及目录端点的 200、404 与 400）、`src/web/host/window.test.ts`（同进程真实后端、真实 WebSocket：场景 1、2、4，503、协议与插件版本不一致、结构错误、缺少必需插件、工作台激活或装配失败、非必需入口失败时窗口照常、页面贡献与重复或保留路径的拒绝；场景 6 的离线与重连、8、9：远程调用的调用方身份与客户端身份、RPC 首连失败与重试、wire-version、经 TCP 转发掐断后的离线与重连、服务端换进程、卸载后服务端收到终止并不再列出旧实例）、nb-host `src/web/remote-session.test.ts`（真实服务端与 WebSocket、手动时钟：退避间隔含 8 秒与之后每 10 秒、每次重取端点、换进程转终态、`incompatible` 带应用给的原因、`close()` 中止在途的重取、重取违约抛错）、`src/web/rpc-socket.test.ts`、`src/web/client-identity.test.ts`、`src/web/browser-host.test.ts`（含清单里带的平台档案覆盖不了适配器的）；应用 `src/web/host/endpoint-refresh.test.ts`（真实 fetch：版本不同、结构不符、503 与服务端不在、中止）、`src/web/host/client-identity.dom.test.ts`（真实 localStorage 与 NeuroBook 的键）、`src/web/host/appearance-hint.dom.test.ts`（加载页的明暗提示：宿主写下的与两份 `index.html` 的内联脚本读回的一致，坏记录不认）、窗口绑定项目一组（真实服务端与项目子进程：绑定与共用代次、未登记后登记重试、宽限期内重连 onResync、宽限期满与崩溃后 `project-gone`）、`src/web/host/close-query.test.ts`（输出 9、10、验收 15 的页面一侧：先接下再盖层、参与方顺序与 deny、参与方抛错、`quit` 取在跑的工作与 8 秒取不到、壳结束询问与新的询问、启动中的询问、同意之后以 `quit` 重问、服务端中途换进程、壳的发送函数缺失或抛错）、`src/shared/desktop-bridge.test.ts`（壳与页面两个方向的消息形状校验与收发）、`src/plugins/editor/window-close.test.ts`（编辑器参与方的结算）、`src/web/router.dom.test.ts`（页面不存在、整页加载的判定）、`src/web/mount.dom.test.ts`（真实窗口：直接挂页面、连接失败后重试换成页面、页面模块加载失败给启动失败页、离线横幅与重连后收起、服务端已重启页）、`src/web/FailurePage.dom.test.ts`、`src/server/browser-bootstrap.test.ts`、`src/architecture.test.ts`。说好的重启（输出 13、场景 18）：`src/web/host/window.test.ts`（自动重新加载、有抢救正文时停在服务端已重启页、意外退出与来自更早的进程不重载、5 秒回退）、`endpoint-refresh.test.ts`，以及 `e2e/app-package.e2e.ts`（真实应用包上立即重启，与场景 18 的两个页面、真实编辑器的未保存正文）。窗口在 `refreshEndpoint` 的第三个参数里记下最近一次取到的引导（`src/web/host/endpoint-refresh.ts`），重载用 `reloadDocument()`，回退常量 `RELOAD_FALLBACK_MS`（`window.ts`）。
- **实际 smoke**：`e2e/browser-host.e2e.ts`（`bun run test:e2e`，先构建再用本机 Chrome 运行；含页面表之外的路径与生产构建没有 `/lab`）；`e2e/desktop-close.e2e.ts`（关闭前询问：真实浏览器里模拟壳的消息，验收 15）；Windows 上真实壳的关窗实测见证据；`e2e/projects.e2e.ts`（测试外壳与带探针的后端、真实项目子进程：“打开项目”、两页共用代次与重连、宽限期满后新代次、崩溃后的项目已关闭页、无法打开项目页）；`e2e/rpc.e2e.ts`（测试外壳 `bun run build:e2e` 与带探针插件的后端：远程调用、来源核对、`routeWebSocket` 掐断后的离线横幅与重连、刷新后旧请求终止、wire-version、服务端换进程）。

## 证据

- 实现入口：[`web/main.ts`](../../../packages/neuro-book/src/web/main.ts)、[`web/host/desktop-links.ts`](../../../packages/neuro-book/src/web/host/desktop-links.ts)、[`web/boot.ts`](../../../packages/neuro-book/src/web/boot.ts)、[`web/mount.ts`](../../../packages/neuro-book/src/web/mount.ts)、[`web/router.ts`](../../../packages/neuro-book/src/web/router.ts)、[`web/host/window.ts`](../../../packages/neuro-book/src/web/host/window.ts)、[`web/host/endpoint-refresh.ts`](../../../packages/neuro-book/src/web/host/endpoint-refresh.ts)、[`web/host/connection.ts`](../../../packages/neuro-book/src/web/host/connection.ts)、[`web/host/close-query.ts`](../../../packages/neuro-book/src/web/host/close-query.ts)、[`shared/desktop-bridge.ts`](../../../packages/neuro-book/src/shared/desktop-bridge.ts)、nb-host [`web/remote-session.ts`](../../../packages/nb-host/src/web/remote-session.ts)、[`web/browser-host.ts`](../../../packages/nb-host/src/web/browser-host.ts)、[`web/rpc-socket.ts`](../../../packages/nb-host/src/web/rpc-socket.ts)、[`web/plugins.ts`](../../../packages/neuro-book/src/web/plugins.ts)、[`shared/browser-bootstrap.ts`](../../../packages/neuro-book/src/shared/browser-bootstrap.ts)、[`server/browser-bootstrap.ts`](../../../packages/neuro-book/src/server/browser-bootstrap.ts)
- 合同测试：[`web/host/window-catalogs.test.ts`](../../../packages/neuro-book/src/web/host/window-catalogs.test.ts)、[`web/host/window.test.ts`](../../../packages/neuro-book/src/web/host/window.test.ts)、[`web/host/desktop-links.test.ts`](../../../packages/neuro-book/src/web/host/desktop-links.test.ts)、[`web/host/close-query.test.ts`](../../../packages/neuro-book/src/web/host/close-query.test.ts)、[`shared/desktop-bridge.test.ts`](../../../packages/neuro-book/src/shared/desktop-bridge.test.ts)、[`plugins/editor/window-close.test.ts`](../../../packages/neuro-book/src/plugins/editor/window-close.test.ts)、[`web/host/endpoint-refresh.test.ts`](../../../packages/neuro-book/src/web/host/endpoint-refresh.test.ts)、[`web/host/client-identity.dom.test.ts`](../../../packages/neuro-book/src/web/host/client-identity.dom.test.ts)、nb-host [`web/remote-session.test.ts`](../../../packages/nb-host/src/web/remote-session.test.ts)、[`web/rpc-socket.test.ts`](../../../packages/nb-host/src/web/rpc-socket.test.ts)、[`web/client-identity.test.ts`](../../../packages/nb-host/src/web/client-identity.test.ts)、[`web/browser-host.test.ts`](../../../packages/nb-host/src/web/browser-host.test.ts)、[`web/host/appearance-hint.dom.test.ts`](../../../packages/neuro-book/src/web/host/appearance-hint.dom.test.ts)、[`web/router.dom.test.ts`](../../../packages/neuro-book/src/web/router.dom.test.ts)、[`web/mount.dom.test.ts`](../../../packages/neuro-book/src/web/mount.dom.test.ts)、[`web/FailurePage.dom.test.ts`](../../../packages/neuro-book/src/web/FailurePage.dom.test.ts)、[`server/browser-bootstrap.test.ts`](../../../packages/neuro-book/src/server/browser-bootstrap.test.ts)、[`architecture.test.ts`](../../../packages/neuro-book/src/architecture.test.ts)
- Smoke：[`e2e/browser-host.e2e.ts`](../../../packages/neuro-book/e2e/browser-host.e2e.ts)、[`e2e/projects.e2e.ts`](../../../packages/neuro-book/e2e/projects.e2e.ts)、[`e2e/rpc.e2e.ts`](../../../packages/neuro-book/e2e/rpc.e2e.ts)、[`e2e/desktop-close.e2e.ts`](../../../packages/neuro-book/e2e/desktop-close.e2e.ts)；Windows 实测：[`windows-shell-r2.txt`](../../../.agents/works/w00046-desktop-release/tasks/t08-desktop-shell/evidences/windows-shell-r2.txt)；说好的重启：[`e2e/app-package.e2e.ts`](../../../packages/neuro-book/e2e/app-package.e2e.ts)（跑它前面加 `prox`：`beforeAll` 要 `bun add -g`）
- 批准依据：消息目录索引、窗口取目录与 `catalog-unavailable` 依据[《界面文字的消息目录》](../../proposals/i18n-message-catalogs.md)（2026-10-27 接受）；[可扩展应用平台设计](../../proposals/extensible-application-platform.md) P7 与 P11（2026-09-28 启动流程走查批准同源部署加可分离边界与浏览器启动序列，风险门验证见 [G1 报告](../../../.agents/works/w00017-application-runtime-architecture/tasks/t27-platform-risk-gates/evidences/g1/REPORT.md)）；v2 的前端入口见 [NeuroBook v2：并排重建应用](../../proposals/neuro-book-v2-rebuild.md) 方案第 4 节与 [ADR 0023](../../adr/0023-v2-frontend-backend-stack.md)；项目绑定、无法打开项目页与项目已关闭页依据 [多实例运行时拓扑](../../proposals/multi-instance-runtime-topology.md) 第 3 节与开发者 2026-10-07 在 [t54 实施计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t54-project-child-process/plan.md) 中的确认；加载页跟随上次的明暗（启动序列第 1 步、场景 13）为 [t79 计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t79-workbench-polish/plan.md)第二轮第 7 节，开发者 2026-10-12 确认；浏览器宿主中与应用无关的部分抽进 nb-host 依据 [ADR 0045](../../adr/0045-shared-host-packages-for-second-app.md)（开发者 2026-11-10 同意）。；说好的重启（输出 13、场景 18）依据 [ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md) 决策 6 与开发者 2026-12-08 确认的 [w00038 t02 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t02-restart-now/plan.md)。
