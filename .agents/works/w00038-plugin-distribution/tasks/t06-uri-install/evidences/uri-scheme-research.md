# 自定义 URI scheme（nbook://）唤起 NeuroBook：调研

调研日期 2026-12-09，只读。凡写“推断”的是我从证据推出来的，不是来源原话；“没查到”就是在所列范围内没搜到。

## 结论摘要

1. Electrobun 只在 macOS 上支持注册 URL scheme。配置项 `app.urlSchemes` 在 Windows 与 Linux 上明确写着“尚不支持”：Windows 上没有任何人写 `HKCU\Software\Classes\<scheme>`，Linux 上没有写 `.desktop` 的 `MimeType`，`open-url` 事件也只在 macOS 接线。上游相关 issue（#465）至今 open，没有排期。
2. 所以 Windows 上要自己做三件事：注册表写入、从 argv 取 URL、转交给运行中的壳。第一版主平台是 Windows，这三件都得我们自己做。
3. argv 转发是前置条件：Electrobun 的 launcher 在 2.0.8 才开始把命令行参数转给主进程（上游 issue #483，2026-12-02 关闭，“Fixed in 2.0.8”）。本仓库固定的是 2.0.6（`hutch.config.ts`），要用得先升级（升级单独提交，见 ADR 0051 决定 1）。
4. Windows 协议注册用 HKCU 即可，不需要管理员。浏览器会弹确认框，但框里信息很少，不能当作安全边界；URL 里的空格、引号会拆出多余参数，历史上出过 RCE，处理方要把 argv 当不可信输入。
5. 参照物（VS Code、itch.io、Obsidian）的共同做法：链接只“打开页面或弹确认框”，安装由用户在应用内再点一次；VS Code 的 `vscode://extension/<id>` 甚至只打开详情页，不装。
6. 浏览器网页版没有等价办法：`registerProtocolHandler` 只能把 `web+` 前缀或白名单 scheme 指向同源 http(s) 页面，不能让第三方站的 `nbook://` 链接唤起本地服务。

## 1. Electrobun 对 URL scheme 的支持

版本：npm 最新是 2.0.8（2026-12-01 发布，来自 `registry.npmjs.org/electrobun/latest` 与 GitHub release `v2.0.8`）；`main` 上是 `v2.0.9-beta.24`（2026-12-08）；Hutch 最新 0.31.0（2026-12-01）。本仓库固定 Electrobun 2.0.6、Hutch 0.29.0（`packages/neuro-book/desktop/hutch.config.ts`、`package.json`）。下面的源码引用都是 `v2.0.9-beta.24` 的 `main`，2.0.6 里是否一样我没有逐版核对（没查到）。

### 配置项与平台

- 配置项名字是 `app.urlSchemes: string[]`。类型注释原文：“macOS: Fully supported. App must be in /Applications folder for registration to work. Windows: Not yet supported. Linux: Not yet supported.” 出处：<https://github.com/blackboardsh/electrobun/blob/main/package/src/config/ElectrobunConfig.ts>（第 118 到 132 行附近）。
- 文档同样写“Custom URL schemes are currently registered on macOS. Install the built app in `/Applications` or `~/Applications` so Launch Services can register it.” 出处：<https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/apis/cli/build-configuration.mdx>（小节 URL Schemes）。
- macOS 的实现不在 Electrobun 仓库而在 Hutch：`src/electrobun.zig` 的 `appendUrlTypes` 把 `urlSchemes` 写成 Info.plist 的 `CFBundleURLTypes`（<https://github.com/blackboardsh/hutch>，v0.31.0 提交 `647ba2d`）。

### 事件 API

- macOS：`Electrobun.events.on("open-url", (event) => { event.data.url })`。原生侧是 `application:openURLs:`（`package/src/native/macos/nativeWrapper.mm` 约第 7983 行），Bun 侧的 handler 还没注册时 URL 先缓存。文档：<https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/apis/events.mdx>（小节 Application events：“On macOS, custom schemes and associated files arrive through `open-url`”）。
- Bun 侧接线只在 `process.platform === "darwin"` 时调用 `setURLOpenHandler`（`package/src/sdks/main/proc/native.ts` 约第 3073 到 3081 行）。
- Windows 的 `setURLOpenHandler` 是空桩，注释写“Windows URL protocol handling is done via registry”（`package/src/native/win/nativeWrapper.cpp` 约第 16486 行）；Linux 同样是空桩，注释写“done via desktop file associations”（`package/src/native/linux/nativeWrapper.cpp` 约第 14013 行）。

### Windows 与 Linux 的安装产物

- Windows 安装程序（`package/src/extractor/main.zig`）只写卸载项 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<identifier>`（第 212 行附近）。在 Electrobun `package/src` 与 Hutch `src` 里搜 `Software\Classes`、`URL Protocol`、`x-scheme-handler`、`MimeType=`：没搜到任何写入。结论：Windows 协议注册表项、Linux 的 `MimeType` 都没有，需要自己写。
- Linux 的安装器会创建 `.desktop`（`main.zig` 的 `desktop_entry` 字段），但没搜到写 `MimeType=x-scheme-handler/...`。

### 上游 issue

- #465 “Single-instance lock + route custom-scheme open-url to the running instance”：open，2026-06-08 提出。评论确认 Windows 既没有注册也没有路由，“nothing writes `HKCU\Software\Classes\<scheme>`”。<https://github.com/blackboardsh/electrobun/issues/465>
- #468 “Windows: register custom URL schemes + wire open-url”：2026-06-09 以 not_planned 关闭，并入 #465。<https://github.com/blackboardsh/electrobun/issues/468>
- #483 “argv passing on Linux and Windows”：2026-12-02 关闭，维护者回复“Fixed in 2.0.8”。<https://github.com/blackboardsh/electrobun/issues/483>
- 2.0.8 更新日志：“Launchers now forward application arguments to every supported main-process runtime”。文档：<https://github.com/blackboardsh/electrobun/blob/main/docs/src/content/docs/electrobun/apis/app.mdx>（小节 Command-line arguments：保持顺序、空串、空白、Unicode 与参数边界，Bun 里读 `process.argv.slice(2)`）。2.0.8 之前 launcher 不转发 argv，Windows 上 `process.argv` 里拿不到 URL；有人用 `NtQueryInformationProcess` 读 launcher 命令行绕过（#483 评论，不推荐）。
- 没查到：Electrobun 内置的单实例锁。文档与源码里搜 `single instance`、`requestSingleInstanceLock`、`second-instance` 没有结果。我们已有的桌面锁是自己的。

## 2. Windows 的协议注册

### 标准做法

微软文档《Registering an Application to a URI Scheme》（<https://learn.microsoft.com/en-us/previous-versions/windows/internet-explorer/ie-developer/platform-apis/aa767914(v=vs.85)>，页面更新 2021-10-22）给出的结构：

```
HKEY_CLASSES_ROOT\alert
   (Default) = "URL:Alert Protocol"
   URL Protocol = ""            ; 空串，没有它处理程序不会被启动
   DefaultIcon\(Default) = "alert.exe,1"
   shell\open\command\(Default) = "C:\Program Files\Alert\alert.exe" "%1"
```

- scheme 名必须以 ASCII 字母开头，后面是字母、数字、连字符、点、加号（Eric Lawrence 的文章，<https://textslashplain.com/2019/08/29/web-to-app-communication-app-protocols/>）。
- 浏览器弹框里的应用名取自可执行文件的“文件说明”字段（同上），即 launcher.exe 的资源信息。

### 用户级安装只写 HKCU

微软《HKEY_CLASSES_ROOT Key》（<https://learn.microsoft.com/en-us/windows/win32/sysinfo/hkey-classes-root-key>，更新 2025-03-11）：HKCR 是 `HKLM\Software\Classes` 与 `HKCU\Software\Classes` 的合并视图，用户级设置优先；“To change the settings for the interactive user, store the changes under HKEY_CURRENT_USER\Software\Classes rather than HKEY_CLASSES_ROOT.” 往 HKCR 写会落到 HKLM，需要管理员。所以第一版用户级安装写 `HKCU\Software\Classes\nbook\...` 即可。这页没有写“HKCU 写入不需要管理员”这句话本身；HKCU 是当前用户自己的配置单元是常识，我没找到专门的官方原句（没查到）。

Electrobun 自己的安装程序也只写 HKCU（卸载项），与此一致。

### 浏览器点链接时的行为

- Chrome 与 Edge 对未注册为“浏览器自己处理”的 scheme 弹“要打开此应用吗”类的确认框，需要用户手势，否则静默拦截（Chromium `external_protocol_handler.cc`，第 67 行与第 614 行附近：“because a user gesture is required”；Lawrence 文章）。
- Chrome 77 起去掉了弹框里的“始终打开”勾选，Edge 82 又加了“允许站点/scheme”勾选（Lawrence 文章）。企业策略 `AutoLaunchProtocolsFromOrigins` 可对指定来源免弹框（<https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/autolaunchprotocolsfromorigins>，搜索结果摘要，未逐字核对）。
- 弹框提供的上下文很少（Lawrence：“lost to evolution is the crucial indication to the user that they're even making a trust decision”）。推断：弹框不可当作安装确认，NeuroBook 必须自己再弹一次确认。

### URL 经 argv 传入：转义与长度

- 微软文档：IE 在交给 ShellExecute 前会百分号解码，而“运行”对话框不解码；URL 里没编码的空格、引号、反斜杠会按命令行规则被拆成多个参数。例子：`alert:"Hello%20World"` 变成 `"alert:"Hello World""`，argv 拆成 `alert:Hello` 与 `World`。建议：URL 里避免空格、引号、反斜杠；注册时给 `%1` 加引号；“avoidance doesn't completely solve the problem of quotes in the URL or a backslash at the end”。
- 微软文档还建议：协议和处理程序“不要依赖编码”，需要编码时改用 Base64 一类与 URI 语法兼容的编码，因为不同入口解码行为不同，双重百分号编码也不可靠。推断：`nbook://install?source=<https URL>` 里的 `source` 要么保证不含空格、引号、反斜杠，要么用 Base64url。
- Chromium 现在在交给系统前做转义：`base::EscapeExternalHandlerValue(url.spec())`（`external_protocol_handler.cc` 第 600 行）；Lawrence 写 Chrome 64 起转义空格与引号，Edge 18 跟进。但这只保护从这些浏览器进来的链接，其他入口（“运行”、别的应用、旧浏览器）不一定转义。
- 长度：Lawrence 写 Chromium 限制 URL 2048 字符，更长的仍弹确认框（二手来源，我没在 Chromium 源码里找到这个常量，没查到）。IEInternals 的《URL Length Limits》（<https://learn.microsoft.com/en-us/archive/blogs/ieinternals/url-length-limits>）写 WinINET 的 `INTERNET_MAX_URL_LENGTH` 是 2083，Windows 8.1 上直接给 ShellExecute 传 4k 的应用协议 URL 会被静默截断到 2083 字符，IE11 超过 507 字符的应用协议 URL 直接失败。这些是 IE 时代的数字，当前 Windows 与 Chrome 的行为我没有实测（没查到）。推断：URL 控制在 2000 字符以内，只放来源标识，不放内容。

### 已知的安全问题

- 微软文档的“Security Issues”：协议处理程序应假定命令行上的任何参数都可能来自恶意方并仔细校验；会引发危险动作的，必须先经用户确认；用超长或意外字符的 URI 测试。
- CVE-2018-1000006（Electron 的自定义协议处理程序 RCE，仅 Windows）：补丁版本 1.8.2-beta.5、1.7.12、1.6.17；临时办法是给 `setAsDefaultProtocolClient` 的参数末尾加 `--`，停止 Chromium 继续解析选项。来源：<https://www.electronjs.org/blog/protocol-handler-fix>（原文没写机理，机理是我的推断：URL 里被拆出的 `--xxx` 被 Chromium 当命令行开关）。
- CVE-2007-3896（Windows XP 与 Server 2003 装了 IE7 时，Shell32 对 URI 里无效的 `%` 序列处理出错，可执行任意程序，Firefox 等被用作演示载体；NVD：<https://nvd.nist.gov/vuln/detail/CVE-2007-3896>）。CERT VU#403150 说“安全”的协议（如 mailto:）可能被交给不安全的程序（<https://kb.cert.org/vuls/id/403150>）。Firefox 同年的 CVE-2007-3670 在 Firefox 2.0.0.5 修复，我没能确认它属于“参数注入”这一类（搜索结果没有这样描述，没查到）。
- 对 NeuroBook 的含义（推断）：launcher.exe 是 Electrobun 的 launcher，会处理 `--uninstall` 等启动器自己的参数（`app.mdx`：“The exact `--uninstall` command in the first argument position belongs to the launcher”；`--` 之后原样透传）。注册命令写成 `"...\launcher.exe" -- "%1"` 一类，让 URL 永远出现在 `--` 之后，避免被当成 launcher 或 Bun 的开关；这点要在 Windows 上用带引号与空格的 URL 实测，我没有测。

## 3. 应用已在运行时

### Windows：第二个进程把 argv 转交给第一个

- 通用做法是单实例：第二个进程取不到锁，就把 argv 经命名管道或套接字发给第一个，然后自己退出。Electron 的 `app.requestSingleInstanceLock(additionalData)`：第二个实例返回 false，应“immediately quit as it has sent its parameters to another instance”；第一个实例收到 `second-instance` 事件，带 `argv`、`workingDirectory`、`additionalData`；锁以 userData 目录为范围，Windows 上还与可执行文件名有关；`argv` 不一定与第二个实例的完全一致，要精确就用 `additionalData`。来源：<https://www.electronjs.org/docs/latest/api/app>（读到 100000 字符为止，够用）。
- Electron 对 Windows 的深链建议是读 `process.argv`（Windows 上没有 `open-url`）。上面的文档也说“On Windows, you have to parse `process.argv` (in the main process) to get the filepath”，这是 open-file 的说明，深链是同理（推断）。
- NeuroBook 已有这条通道：桌面锁（输出 1）与锁上的一行 JSON 协议（输出 2）、开窗转交（输出 9）。当前请求只有 `hello` 与 `open-window`，“请求不带地址或参数”，请求限 64 KB，3 秒内应答，不认识的请求回 `unknown-request`。推断：要转交 URL 得加一种新请求（例如带 `url` 的类型），并处理版本差：旧版壳在运行、新版 launcher 发来新请求时会收到 `unknown-request`，要决定是退化成普通 `open-window` 还是提示用户。Spec 说“`hello` 的字段只加不改”，没有限制新增请求类型，但改 Spec 前要读完整节。

### macOS

- 系统通过 Launch Services 把 URL 作为事件发给已运行的应用，不会再启动第二个进程。Electrobun 的 `application:openURLs:` 把 URL 交给 `open-url` 事件，Bun 侧没准备好时先缓存（见第 1 节）。Electron 对应的注意：监听要早注册，“If you register the listener in response to a `ready` event, you'll miss URLs that trigger the launch of your application”（同一份 Electron 文档）。
- Electrobun 文档要求应用装在 `/Applications` 或 `~/Applications` 才会注册；NeuroBook 的 macOS 是不签名、不公证的预览（`electrobun.config.ts` 注释），首次打开要手动放行。Electrobun issue #465 也指出：macOS“usually”会把 URL 送到已运行的实例，但 Electrobun 层面没有保证（原话“there's no Electrobun-level guarantee”）。
- macOS 上 `open-url` 来自 Launch Services，不走 argv，所以不依赖 2.0.8 的 argv 转发。

## 4. 参照：别的应用怎么处理“外部链接触发安装”

### VS Code（`vscode://`）

- `vscode://extension/<id>`：`ExtensionsWorkbenchService.handleURL` 只匹配路径 `^extension/([^/]+)$`，取到扩展 ID 后到本地或库里查，找到就聚焦窗口并打开详情页，不会直接安装，用户在详情页再点安装。出处：<https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/extensions/browser/extensionsWorkbenchService.ts>（约第 3479 到 3500 行，`main` 当前）。官方 Marketplace 文档里没搜到对 `vscode:extension/` 的说明（没查到）。
- 扩展自己的 URI 处理器（`vscode://<publisher>.<name>/...`）：`ExtensionUrlHandler` 在交给扩展前先弹确认“Allow '{0}' extension to open this URI?”，带“Do not ask me again for this extension”勾选，对话框里显示 URI 的缩略（超过 40 字符取首 30 与尾 5）；信任列表存在 `extensions.confirmedUriHandlerExtensionIds` 配置或存储里，产品配置可预置 `trustedExtensionProtocolHandlers`；扩展没装时，不会直接装，而是走 `workbench.extensions.installExtension` 并带说明“This extension wants to open a URI”，让用户在安装确认里再点一次。出处：<https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/extensions/browser/extensionUrlHandler.ts>（第 34、179 到 221、278 行附近）。
- API 面：`vscode.window.registerUriHandler`、`env.uriScheme`、`env.asExternalUri`（<https://code.visualstudio.com/api/references/vscode-api>），文档说扩展“should not make any assumptions about the resulting uri”。
- MDSec 有一篇写通过 `vscode://` 做初始入侵的文章（<https://mdsec.co.uk/2023/08/leveraging-vscode-extensions-for-initial-access>），只在搜索结果里见到标题，我没有读正文，不引用其内容。

### itch.io（`itch://`）

官方文档（<https://itch.io/docs/itch/integrating/protocol-urls.html>）：`itch://install?game_id=<id>` 打开安装对话框，由用户选上传文件与安装位置；“No URL performs an action on its own: each one either opens a page, or opens a dialog that the user confirms.” “Nothing is downloaded without the user confirming.” 未登录时 URL 先保存，登录完成后再处理；URL 不能做无人值守安装（那要用 `itch-setup` 命令行）。这是最接近我们场景的写法。

### Obsidian（`obsidian://`）

- 官方 URI 文档（<https://obsidian.md/help/Extending+Obsidian/Obsidian+URI>）列出的动作是 `open`、`new`、`daily`、`unique`、`search`、`choose-vault`、`hook-get-address`，没有任何安装插件的动作；强调值要正确 URI 编码；Linux 上注册协议“a much more involved process”。
- 社区目录网站的“Add to Obsidian”按钮链接是 `obsidian://show-plugin?id=<id>`（我直接下载了 <https://community.obsidian.md/plugins/hotkey-helper> 的页面，源码里是 `href="obsidian://show-plugin?id=hotkey-helper"`）。这个动作没有写在官方 URI 文档里。目录页说点它会“open the entry directly in Obsidian and install it”（<https://obsidian.md/help/community-directory>，Obsidian 是否在安装前再弹确认，没查到）。受限模式需要先关闭才能装社区插件（搜索结果摘要，未核对原文）。可确认的是：ID 来自官方目录，不接受本地路径或任意 URL。

### Steam（`steam://`）

- Valve 开发者维基（`developer.valvesoftware.com/wiki/Steam_browser_protocol`）对本机抓取返回 403，没读到原文。搜索结果摘要称 `steam://install/<appid>` 用于安装（没查到维基里关于确认框的描述）。
- 2012 年 ReVuln 的研究（<https://www.pcworld.com/article/461663/researchers-steam-url-protocol-can-be-abused-to-exploit-game-vulnerabilities.html>）：`steam://` 链接可安装、更新、启动游戏并带参数，浏览器若不确认就能被利用（当时 IE9、Chrome、Opera 会警告并显示 URL，Firefox 确认但不显示 URL，Safari 不确认）；利用手法是通过游戏启动参数写启动项等。文章没说 Valve 是否修复（没查到）。教训：协议能带“启动参数”这类自由文本时，风险在参数而不是安装本身。

### 对 NeuroBook 的共同点（推断）

1. 链接只带来源标识，不带本地路径、不带命令行开关。
2. 打开后一律进应用内的确认界面，展示来源、插件名、权限，用户再点安装；不依赖浏览器弹框。
3. 允许的来源受限（官方目录 ID、白名单域名、或要求 https 且校验签名与哈希），否则确认界面要明确标出“来源未验证”。
4. 未就绪（未登录、服务启动中）时把 URL 排队，就绪后处理，不丢。

## 5. 浏览器网页版（`nbook start` 起的本地服务）

### `navigator.registerProtocolHandler` 的限制

- scheme 只能是白名单（`bitcoin ftp ftps geo im irc ircs magnet mailto matrix mms news nntp openpgp4fpr sftp sip sms smsto ssh tel urn webcal wtai xmpp`）或 `web+` 加至少一个小写 ASCII 字母；`nbook:` 不在其内，必须写 `web+nbook:`。来源：MDN <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/registerProtocolHandler>；HTML 规范 <https://html.spec.whatwg.org/multipage/system-state.html#custom-handlers>。
- 处理器 URL 必须含 `%s`，必须与调用页面同源，必须是 http 或 https；调用要求安全上下文；浏览器可以在注册或点击时询问用户。MDN 标注“Limited availability”，并没有列出各浏览器的支持表（没查到逐浏览器的结论）。
- Chromium 实现（`third_party/blink/renderer/modules/navigatorcontentutils/navigator_content_utils.cc`，`third_party/blink/common/custom_handlers/protocol_handler_utils.cc` 的 `IsAllowedCustomHandlerURL`）：URL 必须是 http(s) 且“potentially trustworthy”，错误信息“Can only register custom handler in the document's origin.”。
- localhost：规范与 MDN 没写 localhost。Chromium 的判据是 `IsUrlPotentiallyTrustworthy`，我没有运行验证 `http://127.0.0.1:<port>` 是否通过（`http://localhost` 与回环地址通常属于“潜在可信”，这是从代码和通用约定推断，未实测）。
- 即使 localhost 可用，也有三个问题（推断）：
  1. 链接必须写成 `web+nbook:`，第三方聚合站要为网页版与桌面版放两种链接。
  2. 注册绑定来源（含端口）。`nbook start` 的端口若会顺延（Spec 输出 288：“一方的端口顺延”），换一次端口就要重新注册；而且需要用户先在那个页面上点一次允许。
  3. 它只能把链接导航到那个 http 页面，聚合站点击后看到的是“已注册才有效，否则什么都不发生”，没有桌面版那种“没安装就提示”的回退。
- 所以聚合站的 `nbook://` 无法唤起网页版。可考虑的替代（都没有在本次调研中验证，也不是本题范围）：在安装页提供“复制命令”（如 `nbook plugin install <来源>`），或让网页版在本地页面里粘贴来源地址。

## 对第一版的方案要点（推断，供开发者取舍）

1. 前置：升级到 Electrobun 2.0.8 或更高（带 argv 转发），单独提交；升级后要重跑 Windows 打包的冒烟。
2. Windows：安装或首次运行时写 `HKCU\Software\Classes\nbook`，命令 `"<launcher.exe>" -- "%1"`（`--` 的必要性待实测）；卸载时清理。写入点放哪里（安装程序 hook 还是壳首次启动）需要看 Hutch 是否有安装钩子，本次没查（没查到）。
3. 壳主进程：从 `process.argv.slice(2)` 找 `nbook://` 开头的参数，严格校验（scheme、总长、字符集、无控制字符），再经桌面锁新增的请求类型转交给运行中的壳，或自己启动后作为首次打开的目标。
4. macOS 预览：在 `electrobun.config.ts` 加 `app.urlSchemes: ["nbook"]`，监听 `open-url`；未签名应用需手动放行，且要装在 `/Applications`。
5. 确认界面在 NeuroBook 内自己做：显示来源、校验结果，用户确认才安装；不依赖浏览器弹框，也不放过“来源未验证”的情况。
6. Linux 以后做：自己写 `.desktop` 的 `MimeType=x-scheme-handler/nbook;` 与 `Exec=... %u`（freedesktop 规范，本次没抓取原文）。
7. 网页版：不承诺 `nbook://` 唤起，安装页给替代入口。

## 没查到的清单

- Electrobun 2.0.6 与 `main` 之间 `urlSchemes` 的差异。
- Hutch 是否有安装钩子或自定义注册表写入的入口。
- Windows 上 Chrome 与 Edge 当前版本对自定义协议 URL 的实际长度上限；ShellExecute 在 Windows 10/11 上的截断长度。
- Steam 维基原文；Obsidian `show-plugin` 是否安装前再确认。
- `registerProtocolHandler` 在 `http://localhost` 上的实测结果，以及 Safari 与 Firefox 的支持细节。
- 用带引号、空格、反斜杠的 URL 对 launcher.exe 的实测。

## 出处汇总

- Electrobun 源码与文档：<https://github.com/blackboardsh/electrobun>（`main`，`v2.0.9-beta.24`，提交 `ee5c34b`）；release `v2.0.8`；Hutch：<https://github.com/blackboardsh/hutch>（`v0.31.0`，提交 `647ba2d`）。
- 微软：URI scheme 注册、HKEY_CLASSES_ROOT（链接见上）。
- Eric Lawrence：<https://textslashplain.com/2019/08/29/web-to-app-communication-app-protocols/>。
- Electron：<https://www.electronjs.org/docs/latest/api/app>、<https://www.electronjs.org/blog/protocol-handler-fix>。
- VS Code 源码、itch.io 文档、Obsidian 文档、PCWorld 对 Steam 的报道、MDN 与 HTML 规范、Chromium 源码（链接见上）。
