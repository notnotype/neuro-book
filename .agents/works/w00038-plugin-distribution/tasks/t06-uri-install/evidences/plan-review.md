# t06 实施计划审查（只读）

审查对象：.agents/works/w00038-plugin-distribution/tasks/t06-uri-install/plan.md。代码在 packages/neuro-book（master）。下面每条都已对着代码核实。

## F1 阻塞：链接订阅放在“插件页打开时才激活”的入口里，链接永远没人接

- 计划节：3.7 “links.ts 在插件管理的浏览器入口激活时订阅 onLink”
- 问题：`nbook.plugins` 的 `browser` 入口只在 `settingsPageEvent(PLUGINS_SECTION)` 时激活，也就是用户已经打开了插件分区。链接的作用恰恰是去打开插件分区，先有鸡还是先有蛋：没有订阅者，`createLinkInbox` 把链接存着，之后用户哪天手动点开插件页才会“突然”预填。
- 依据：src/plugins/plugins/web/plugin.ts 第 40 到 46 行（`activationEvents: [settingsPageEvent(PLUGINS_SECTION)]`）；同文件 `noticesEntry` 是 `onStartup`（notices.ts 第 24 行），已经是“窗口启动就要接事件”的先例。
- 建议：`links.ts` 做成第三个入口（或并进 `noticesEntry`），`activationEvents: ["onStartup"]`，依赖 `commandServiceKey`、`notificationsKey`（都 required:false，缺了就记诊断、丢弃）。计划里 3.7 写明“onStartup 入口”，并把“链接到达时入口尚未激活”的场景（inbox 存一条）写进 dom 测试。

## F2 应改：不要另造 PluginLinkIntents 仓库，设置窗口已有 focus 机制正好承载意图

- 计划节：3.7 “插件内的小仓库 PluginLinkIntents（ref，经 withRegistry 作为 prop 传给页面）”
- 问题：计划要自己解决“意图什么时候交给页面、什么时候清掉、设置窗口停在别的分区且有未保存改动时怎么办、页面还没挂载时怎么办”。这些 `nbook.settings.open` 的 `focus` 参数已经做了：Spec settings-window 输出 15 写明 `focus` 原样交给打开后那一页的上下文，页面用 `takeFocus()` 取走即清空；要离开当前页的打开先过未保存确认，取消时 `focus` 一起丢掉；没取走的在之后任何离开、切换、关窗口时作废。自造仓库会遇到的“用户在未保存确认里点了取消，意图却还留着，等用户之后手动进插件页时凭空弹出安装框”的残留，在计划里没有处理（计划只写了页面忙时丢弃，没有写意图的过期）。
- 依据：docs/specs/settings/settings-window.md 输出 15（第 195 行）；src/plugins/settings/web/settings-window.ts 第 694、732、760 行（`pendingFocus` 在离开被接受后才设置，取消时不设）；src/plugins/settings/web/contracts.ts 第 52 到 56 行。注意现在的 `withRegistry` 的 `setup: () => () => h(page, …)` 没把 `props.context` 往下传，要补。
- 建议：命令改为 `execute(OPEN_SETTINGS_COMMAND, {section: PLUGINS_SECTION, focus: <链接的规范化序列化，如 "install:github:o/r@v1" 或 "market-add:https://…">})`，页面在数据到了之后 `takeFocus()`，并用同一个 `parsePluginLink` 的严格解析再校验一遍（`focus` 别的调用方也能给）。这样不新增仓库、不新增 prop，“设置窗口已开”“页面未挂载”“未保存确认取消”三种情形直接继承现有测试。如果坚持自建仓库，至少要写意图的过期条件与测试。

## F3 应改：来源的分类与真正执行用的是两套解析，本地路径可以“后门”进来

- 计划节：3.1 “来源必须是这三种之一…本地路径…一律拒收”、2 “复用 plugin-sources 的来源解析”
- 问题：`parseSourceSpec` 的第一步是 `options.exists(text)`：本机存在这个相对路径就按本地路径装，且排在 GitHub 与市场之前（注释里的 hint 就是为这个）。页面侧解析时 `exists` 只能给 `() => false`，于是 `source=src/plugins` 被判成 GitHub 的 `src/plugins` 放行；但用户点“获取”后服务端的 `stage` 用真实文件系统再解析一次，若服务端工作目录下恰有 `src/plugins`，实际按本地文件夹处理。裸市场 id（`acme.tts`）同理会被同名本地目录盖住。攻击者要猜中用户本机目录，利用面小，但这是“校验的和执行的不是同一个解释”的典型形状，计划声称“本地路径一律拒收”在实现上不成立。
- 依据：src/plugin-platform/backend/sources/spec.ts 第 119 到 130 行（本地先于其余，`exists` 注入）；plan 3.1 与 3.7（预填的是链接里的原始 `source` 文字）。
- 建议：链接解析成功后不把原始文字预填，而预填规范化写法：GitHub 写 `github:owner/repo[@版本]`，git 写 `git+https://…[#ref]`，市场写 `<key>:<id>[@版本]`（`github:` 前缀与带冒号的写法本机目录几乎不可能撞名；裸 id 无前缀就拒收或补上市场 key）。再在 `plugin-link.test.ts` 加“解析结果的 kind 与规范化文字再解析（`exists` 恒真）后 kind 不变”的断言。注意 `parseSourceSpec` 在 `backend/`，页面侧不能导入后端路径，计划已写“挪到 shared”，建议把纯文字部分（不含 `exists`）挪出，两边共用同一份。

## F4 应改：git 来源按解析出的 kind 判断会放进 ssh、file、scp，且没有对主机做 remote 级检查

- 计划节：3.1 install 的三种来源与拒收列表
- 问题：
  1. `parseSourceSpec` 里 kind 为 `git` 的包含 `ssh://`、`git+file://`、`git@host:path`（scp 写法）与 `git+https://`。计划的白名单是按文字写的（`git+https://` 或 `.git` 结尾 https），实现时若图省事按 `spec.kind === "git"` 放行就会漏掉 ssh 与 file。必须按 spec 的 `url` 协议再判一次（只留 https），并有 `git+ssh://`、`ssh://`、`git@github.com:o/r`、`git+file:///x`、`git+http://` 的拒收用例。
  2. `git+https://127.0.0.1:8443/x.git`、`https://192.168.1.1/x.git`：链接来自不可信网页，应按 `addressProblem(url, "remote")` 的规则（只 https、不指向回环与私网）。`market/add` 计划用了这条，install 的 git 地址没有；点“获取”时会让本机 git 去连用户内网的 https 服务。GitHub 写法无主机，不受影响。
- 依据：spec.ts 第 150 到 175 行（`accepted = https|ssh|file`）；src/plugin-platform/shared/address.ts 的 `addressProblem`；plan 3.1。
- 建议：解析后按 `spec.kind` 分支：`github`、`market` 放行；`git` 只在 `new URL(spec.url)` 为 `https:` 且 `addressProblem(url, "remote") === null` 时放行；其余 `invalid`。

## F5 应改：query 的 `+`、`#`、`&` 与百分号编码会静默改变来源，丢掉版本固定

- 计划节：3.1 “用 WHATWG URL 解析”
- 问题：
  - `URLSearchParams.get` 把 `+` 解成空格：聚合站作者最自然的写法 `source=git+https://…` 会变成 `git https://…` 被拒（可用性问题，写文档时也容易写错）。
  - 未编码的 `#`（`git+https://x/y.git#v1.2.0` 里的 ref）结束 query，成为链接的 fragment：解析到的 `source` 少了 `#v1.2.0`，**悄悄装成默认分支而不是用户以为的固定标签**。这是静默降级固定性，比报错糟糕。
  - 未编码的 `&` 把 `source` 拆成两个参数；重复的 `source=a&source=b` 取第一个。
  - `nbook://install/`（结尾斜杠，pathname 为 `/`）、大写主机（非特殊协议的主机不会被小写化）、大写 scheme `NBOOK:`（壳的粗检写成大小写敏感的 `startsWith("nbook:")` 时，Windows 上以原样传入的大写链接会被壳丢掉）。
  - 百分号解码之后的值可以含控制字符（`%0A`、`%00`）与双向控制符（U+202E 等）。计划写“不含控制字符”，没说是解码前还是后；确认框与输入框展示来源，U+202E 可以让来源文字看起来是另一个地址。
- 依据：WHATWG URLSearchParams 行为；`new URL()` 对 `nbook:` 这种非特殊协议的主机不做大小写规范化（可在 bun 里一行验证）；spec.ts `badRefText` 只检查 ref，不检查整串。
- 建议：规则写成：scheme 大小写不敏感（壳的粗检同）；有非空 fragment 一律 `invalid`（原因“请把 # 写成 %23”）；参数名只能是期望的那一个、且只出现一次；值用 `decodeURIComponent` 自己取（`+` 不当空格，文档里同时给出推荐写法 `encodeURIComponent`）；解码后再检控制字符与 Unicode 格式字符（Cc、Cf）；路径只认 `install` / `market/add`，结尾斜杠可放过但要测。把这些各写一条拒收用例。

## F6 应改：预填后焦点落在“安装”按钮，窗口被抢到前台时一个回车就发请求

- 计划节：3.7 “焦点在‘安装’按钮上”
- 问题：链接通过壳把窗口抢到前台的那一刻，用户很可能正在别的窗口打字。焦点在提交按钮时，一个回车或空格就触发 `stageAndPreview`，即联网获取来源（git clone 或下载）。“用户确认才执行”的意图是用户看清来源再点，计划自己的理由（“获取会按链接里的地址联网下载，要用户先看到它”）与这个焦点设计矛盾。
- 依据：PluginInstallDialog.vue 的 `submit()` 经表单提交、按钮即提交；PluginsPage.vue 第 513 到 527 行 `stageAndPreview` 直接 `registry.stage`。
- 建议：焦点放“取消”或来源输入框（输入框里回车同样会提交，所以更稳的是“取消”或不聚焦任何可提交控件），并让提交按钮在对话框打开后的一小段时间或首次指针/键盘交互前不响应回车（或直接用取消按钮聚焦）。市场添加框同理（`submitAdd` 会联网取索引）。dom 测试加：预填后没有任何 `stage`/`addMarket` 调用，且在对话框内按一次 Enter 的行为符合所选设计。

（F5 已用 bun 验证：`NBOOK://Install/?source=git+https://x/y.git#v1&source=b` 解出 protocol 小写、hostname 仍是 `Install`、pathname `/`、hash `#v1&source=b`、`get("source")` 为 `git https://x/y.git`。）

## F7 应改：“对旧壳的退回”这条分支在现有代码里走不到，真实行为是版本不同时整页报错、链接丢失

- 计划节：3.3 “旧壳回 unknown-request 时，退回发 open-window，链接丢弃并记日志”
- 问题：`askRunningShell` 在发任何请求之前先比版本：`found.instance.version !== version` 直接返回 `version-mismatch`，不发 `open-window`。所以“旧版本的壳不认识 open-link”这个场景根本不会产生 `unknown-request`；只有同一 `PRODUCT_VERSION` 的两个不同构建（开发版）才会。真实的跨版本情形（更新已下载、旧壳还开着，用户点了链接，新 launcher 启动）是：新进程显示 `version-mismatch-shell` 错误页，只给“退出”，链接丢失，用户不知道发生了什么。Spec 也这样写（“版本不同不发请求”，desktop-shell.md 第 315 行）。计划的“退回”对应的是一个现有代码不会走的分支，而且会诱使实现者去改 `version-mismatch` 的判断，破坏“跨版本不发请求”这条已有保证。
- 依据：src/desktop/lock.ts 第 55 到 62 行；src/desktop/shell.ts 第 379 行附近 `version-mismatch` 分支；docs/specs/runtime/desktop-shell.md 第 72、74、315 行。
- 建议：删掉“退回 open-window”，改为：同版本壳回 `unknown-request`（只可能在开发版）按 `unresponsive` 现有路径报；版本不同走现有错误页，把“这次链接丢失，请关掉旧窗口后重新点击”写进 Spec 的已知限制。如果开发者要做得更好，可以让错误页文字在带链接时多一句，但不要为此改版本判断。

## F8 应改：`deliverLink` 在“只有启动页窗口”“窗口正在加载”“后台托盘”三种情形下规则不完整，会多开窗口或丢链接

- 计划节：3.4
- 问题：
  1. “有就绪、不在关闭中的页面窗口时派发；没有时经 openWindow 开一个”。壳刚启动、服务端还在连接时，已有的是 `kind:"startup"` 的窗口（`run()` 一开始就开了一个），它没有 `ready`；按字面规则会再开一个启动页窗口，链接挂在新窗口上，用户看到两个窗口。同样，第二个链接在第一次开的窗口还在加载时到达，也会再开一个。应写成：存在任何不在关闭中的窗口（startup 或未就绪的 page）时不开新窗，只把链接挂起（只留最后一个），等任意一个窗口 `pageReady` 时派给当时 `focusedAt` 最大的就绪窗口。
  2. 挂起的链接“等这个窗口报就绪”：这个窗口在报就绪前被用户关掉时，链接就丢了。应是“任一窗口就绪时派发”，没有窗口了才再开。
  3. 开窗规则要与 `openWindowRequested` 完全一致：`#stopping` 回 `stopping`、`#lastClose !== null || #appQuit` 回 `closing`（让第二进程现有的每秒重试与“正在确认关闭”页继续工作）、`#serverUrl === null` 时开启动页。计划只写了“停止中丢弃”。托盘后台（没有窗口、服务端是自有的）时也走 `openWindow`，别忘了 `openFromTray` 里的同样保护。
  4. “停止中丢弃”要区分两件事：锁上的请求应答 `stopping`，第二进程现有逻辑会等锁放下后自己启动，且它手里还有这条链接，所以链接不丢，计划不要在应答里吞掉它。挂起中的链接遇到停止才丢。
  5. `WindowPort` 没有置前与发消息的方法：置前现在是壳层的 `ports.focusWindow`（trayOpen 就是协调器返回 `{focus: id}`、壳再调端口）；派发要新增 `sendLink(id, link)`。计划的“置前，派发”要写清是 `deliverLink` 返回结果由壳去做，还是给端口加方法。
- 依据：src/desktop/windows.ts 第 128 到 156 行（openWindow、openWindowRequested）、第 286 到 296 行（pageReady）、第 213 到 233 行 `openFromTray`；shell.ts 第 185 到 191 行 `trayOpen`；desktop/src/bun/index.ts 第 639 到 645 行 `focusWindow`；windows.ts 第 47 到 66 行 `WindowPort`（无 focus、无 sendLink）。
- 建议：把 `deliverLink` 的状态表写进计划（四个维度：有无存活窗口、有无就绪窗口、是否 closing、是否 stopping），单测按表逐格。

## F9 建议：Windows 前台限制，窗口可能只在任务栏闪烁

- 计划节：3.4 “置前”
- 问题：转交是第二个进程经命名管道通知已运行的壳，壳再 `activate()`。Windows 的前台锁规则下，后台进程调用 SetForegroundWindow 常被降级为任务栏闪烁；用户点了浏览器里的链接却看不到确认框，会以为没反应。现有 `open-window` 转交与托盘打开有同样的限制，但那些是用户明确要“打开 NeuroBook”，这里用户等的是一个确认框。
- 依据：desktop/src/bun/index.ts 第 639 到 645 行（`unminimize()` 加 `activate()`，没有 AllowSetForegroundWindow 之类）；计划第 7 节手动验证只写“送到最近的窗口”，没有写“窗口是否真的到了前台”。
- 建议：手动验证清单加“开着且在后台时，窗口是否出现在最前面；没有的话是否至少闪烁”，结果记为已知限制，不为此加机制；同时页面收到链接时发一条工作台通知（“收到安装链接，已打开插件页”）也可以作为兜底，成本低，但与“不写解释文字”的界面规则冲突，由开发者定。

## F10 应改：Windows 注册表的读回在中文系统上会错，且 spawnSync 不是“后台”

- 计划节：3.5
- 问题：
  1. 计划要读回四个位置（默认值、`URL Protocol`、`DefaultIcon`、`shell\open\command`）比较。`reg query` 的输出里默认值的名字是本地化的（中文系统为“(默认)”，英文 “(Default)”，空名也可能显示为 `<NO NAME>`），按名字找默认值行在中文 Windows 上会找不到，结果要么每次启动都改写、要么把“读不出”当“不一致”。现有 `runValueOf` 是按值名匹配的，不能直接套用到默认值上。
  2. 登记点是 `reg` 外部进程的 `spawnSync`，同步阻塞主进程事件循环，不是“后台”。四个键分四次调用，每次几十毫秒，叠在启动路径上。
  3. 不存在时 `reg query /v`/`/ve` 与失败同样以非零退出（login-item.ts 的注释已记录这一点，并改成“列整个键”规避）。
- 依据：desktop/src/bun/login-item.ts 与 src/desktop/login-item.ts 第 1 到 8 行注释；plan 3.5。
- 建议：一次 `reg query HKCU\Software\Classes\nbook /s`，核心里写一个与值名无关的解析（按键路径分段，按类型字段 `REG_SZ` 取数据；默认值就是该键下没有名字或名字为本地化“默认”的那一行，实现上可取“该键下 `URL Protocol` 之外的唯一一行数据”），测试里给英文、中文两份 reg 输出样本；写入用一次 `reg import` 或几次 `reg add` 都行，但放进 `Bun.spawn` 异步，或放在窗口显示之后。也可以不读回、每次直接 `reg add … /f` 写四次（`/f` 幂等），省掉解析；代价是每次启动写注册表，登录用户级写入便宜，且 `URL Protocol` 一直被修复。更简单，建议考虑。

## F11 应改：注册命令不带 `--`，调研建议带但计划没说为什么不带；launcher 路径与“正式包”判据要落到具体常量

- 计划节：3.5、9 “参数注入”
- 问题：
  1. 调研（uri-scheme-research.md 第 2 节末与方案要点第 2 条）建议命令写成 `"<launcher>" -- "%1"`（让 URL 永远出现在 `--` 之后，不被 launcher 或 Bun 当成开关；launcher 只认第一个位置上的 `--uninstall`），并标明“需要实测”。计划改成了 `"<launcher>" "%1"`，没有解释。URL 以 `nbook:` 开头本身不会是 `--uninstall`，但 `%1` 外面的引号被 URL 里的 `"` 提前闭合时，后面的内容会成为额外参数（Electron CVE-2018-1000006 就是这个形状）；计划靠“壳只取第一个以 nbook: 开头的参数”来防，这只保护了壳读取的那一步，不保证 launcher 与 Bun 不会先把后面的 `--inspect=…` 之类当成自己的选项。第 7 节的手动验证只写“链接里带引号、空格时不多拆参数”，没有验证“多出来的参数会不会被 launcher/Bun 解释”。
  2. launcher 路径：`join(dirname(process.execPath), "launcher.exe")` 是 syncLoginItem 已在用的写法（desktop/src/bun/index.ts 第 383 行），且 install-facts.ts 的判据确认安装版里 `bun.exe` 与 `launcher.exe` 同在 `app\bin`，路径随更新不变。这一条成立；计划只说“取法同开机自启”，实现时直接复用同一个 `command`，不要再造一份。
  3. “应用标识不是正式标识”：运行时的 `localInfo.identifier` 可取，但正式标识的常量现在散在三处（electrobun.config.ts 第 14 行、desktop/scripts/smoke/app.ts 的 `OFFICIAL_IDENTIFIER`、build-variant.ts 的同名常量），核心里没有。计划要在壳里比较，就得新增一个共享常量，否则会写出第四份。另外 `isInstalledRun` 已排除便携与开发构建，登记条件应是 `installed && identifier === OFFICIAL`；开机自启还要求 `defaultStateRoot`，协议登记是机器级的，不需要这条，计划的“只在已安装的正式包上做”没写这个差别，建议写明（设了 `NBOOK_STATE_ROOT` 的安装版照样登记）。
- 依据：uri-scheme-research.md；desktop/src/bun/index.ts 第 375 到 391、681 到 685 行；src/desktop/install-facts.ts；desktop/electrobun.config.ts 第 14 行。
- 建议：先在 Windows 上实测 `--` 版本与无 `--` 版本，对 URL 为 `nbook://x" --inspect=9229 "` 的情形各看一次 bun 是否开了调试端口；没有证据说明无 `--` 安全就按调研的写法带 `--`，并在 2.0.8 的 launcher 上确认 `--` 之后的参数原样进 `process.argv.slice(2)`（调研说“`--` 之后原样透传”，但 argv 里 `--` 本身是否保留要看）。壳取参数时遇到 `--` 要跳过。把验证结果写进证据。

## F12 应改：argv 取链接的逻辑放在无法单测的壳层；macOS 的 open-url 要早于 shell 创建就缓冲

- 计划节：3.3、5 切片 3
- 问题：
  1. “从 process.argv 取第一个过了粗检的参数”写在 desktop/src/bun/index.ts；该文件没有单测（桌面核心单测都在 src/desktop）。粗检恰是安全边界，应是核心里的纯函数 `linkFromArgv(argv)`，覆盖：没有参数、第一个是 `--`、多个参数只取第一个合格的、超长、含控制字符、大小写 scheme、被引号拆开后的多余参数。
  2. macOS 的 `open-url` 在应用冷启动时可能先于主进程里 `shell` 创建；index.ts 里 `shell` 是 `let shell!: DesktopShell` 且在多个 `await`（状态根、更新器、`getLocalInfo`）之后才赋值，监听里直接 `shell.openLink` 会在冷启动时访问未赋值变量。需要像现有写法那样在 index.ts 里先存下（只留最后一个），`shell` 就绪后交给 `shell.openLink`。Electrobun 自己对没注册 handler 时的 URL 有缓存，但这里监听是早注册的，缓存帮不上。
  3. 取锁阶段链接要跨循环保留：`#takeLock` 是 `for(;;)` 循环，经 `closing`、`stopping` 多轮后可能自己取到锁，链接此时要转为本进程挂起的链接；计划只写了“取锁成功就留着”和“取锁失败就发”，没写循环里的跨轮保留与各分支（`version-mismatch`、`unresponsive`、`handed-off`）对链接的处理。
- 依据：desktop/src/bun/index.ts 第 249 行（`let shell!`）与第 679 到 700 行；src/desktop/shell.ts 第 307 到 392 行 `#takeLock`。
- 建议：核心加 `linkFromArgv`、`DesktopShellOptions.initialLink`、`shell.openLink`，单测按上面三项各列场景；macOS 路径标“无真机，未验证”（计划已承认）。

## F13 建议：升级换上与首启向导会吞链接；写进已知限制

- 计划节：3.3、9
- 问题：`run()` 的顺序是 `#prepareInstall`（可能在启动时换上新版本并重启）、`#takeLock`。带链接的进程若走了“启动时换上”，新进程是由更新器拉起的，不带 argv，链接丢失。首次启动向导（desktop-first-run）开着时链接送到的是向导页，页面未就绪或落在向导路由里，`nbook.settings.open` 能否生效计划没提。这两个都是低概率边角。
- 依据：src/desktop/shell.ts 第 262 到 296 行 `run()`；Spec desktop-shell 输出 34 的向导。
- 建议：Spec 已知限制各写一句即可，不加机制；首启向导期间收到链接时是否挂起到向导结束，由开发者在手动验证里看一眼。

## F14 应改：页面侧几处没说清或会误用

- 计划节：3.6、3.7
- 问题：
  1. `createLinkInbox` 的监听挂在 `bridge.listen` 上，而 `bridge.listen` 在普通浏览器里照样工作：`parseShellMessage` 的注释就承认“页面里别的脚本也能派发同名事件”。计划写“浏览器里 available 为 false，永远不调”，但 inbox 本身没有按 `inDesktop` 门控，浏览器页里的任何脚本（含第三方插件）派发 `nbook-desktop` 的 `link` 事件就能触发预填。插件在 ADR 0022 下完全信任，所以影响不大，但“永远不调”不成立。建议 `createLinkInbox` 只在 `inDesktop` 时接线（与 `desktop.available` 同源），并在 `ShellMessageSchema` 的 `link` 加 `maxLength: PLUGIN_LINK_MAX`。
  2. 无效链接通知写“这个链接认不出：<原因>”。`parseSourceSpec` 的 `detail` 会回显用户输入的原文（`找不到路径：${text}`、`不是合法的地址：${text}` 等，最长 2048 字符）。外部网页因此可以让应用弹出一条内容由它定的通知，用来伪装提示。建议通知只用固定的原因代码文案，不回显链接文字（或截断到几十字符并转义）。
  3. “页面忙”只覆盖获取、确认、安装：`working` 之外还有三个会让新意图落空的状态：安装对话框已开着且用户输入了别的来源（预填会覆盖用户正在写的字，没提）、`market.writing`/`market.refreshing`（`openAdd` 在 `blocked` 时直接 return，意图被吞且没有通知）、升级进行中（`updatingAll`）。计划“忙时丢弃并通知”应对这三种各给结论。
  4. `commandServiceKey` 在 `notices.ts` 里是 `required:false`；拿不到命令服务时（如测试窗口、没有设置窗口的窗口）整条链路要有明确结果：丢弃并记诊断。计划没写。
  5. 窗口选择：壳把链接派给 `focusedAt` 最大的就绪窗口，书架窗口（没有绑定作品）里设置窗口仍是 `onStartup` 的窗口入口，应当可用，但计划没验证书架窗口能否打开插件分区（“layers: user”只用户层，应无问题）。写进 e2e：在书架窗口派发。
- 依据：src/shared/desktop-bridge.ts 第 154 到 160 行与第 189 行；spec.ts 的 `fail(...)` 文案；PluginMarketPage.vue 第 132 到 137 行（`blocked` 时 `openAdd` 直接返回）；PluginsPage.vue 第 119、124 行。
- 建议：按上面逐项补进 3.6 与 3.7，并各配一条 dom 测试。

## F15 建议：“不自动获取”的核对结论与要补的测试

- 核对结论（成立）：PluginInstallDialog.vue 与 PluginMarketPage.vue 的添加框都只在表单 submit 时才发请求（`stageAndPreview`、`addMarket`）；打开对话框、改输入框没有 watch 触发网络。所以“预填不联网”只要不额外加自动提交就成立，前提是 F6 的焦点问题处理掉。
- 建议补的测试：dom 测试里 spy `registry.stage`/`markets.add` 的调用次数，断言“收到链接后为 0”；e2e 里监听 `/api` 的 RPC 请求，断言没有 stage 与 market add。计划第 7 节已写“没有发出 stage”，要把市场添加也写上；两个断言都要先变异（把预填后的自动提交加回去，看测试变红）才算数。

## F16 应改：Spec 与测试清单漏项

- 计划节：4、5、6
- 问题与建议：
  1. docs/specs/runtime/desktop-shell.md 输出 2 的原文含“请求不带地址或参数”（第 72 行），新请求带 `link`，这句要改；第 74 行与第 315 行关于“版本不同不发请求”的描述要与 F7 的结论对齐；第 271 行“公开接口：桌面锁的协议”要注明新增请求类型。计划第 4 节只写了“新输出”，没写要改这两句。
  2. runtime/plugin-sources.md 输出 4 是地址信任分级（`user` 与 `remote`）；链接来源既不是用户亲手写的，也不是应答里的，是第三种“外部链接”，按 F4 应归 `remote` 规则。Spec 要写明这个归类，不然读者以为链接来源走 `user` 规则（允许 http 回环）。
  3. 没有 ADR 或 Spec 条目说明“应用在每次启动时静默写 HKCU\Software\Classes\nbook，且没有设置项可以关掉”。开机自启与桌面快捷方式都是用户设置项，协议注册不是；应用接管 `nbook:` 虽然是预期，但属于系统级副作用，建议在 Spec 里明说“不提供关闭开关”，开发者拍板（“待确认默认追认”规则下也要列出）。
  4. 测试漏项：(a) `linkFromArgv`（F12）；(b) `plugin-link.test.ts` 的拒收清单只写了“每种写法收与拒各一例”，要加 F3、F4、F5 列的具体用例（`+`、`#`、重复参数、`%0A`、U+202E、大写 scheme、结尾斜杠、`git+ssh`、`git@`、`git+file`、`git+http`、回环与私网 https、凭据 `user:pw@`）；(c) 版本不同的壳对链接的处理（F7）单测；(d) `deliverLink` 状态表单测（F8）；(e) reg 输出的英文与中文样本解析（F10）。
  5. 变异检查：第 7 节没有提；粗检与严格解析是安全边界，建议每条拒收规则变异一次（去掉规则，对应用例应变红），按仓库“否定断言要先变异”的惯例写进切片 2、3 的完成条件。
  6. e2e 里“用 init script 装假壳”：仓库已有 desktop-*.e2e.ts（desktop-update、desktop-settings、desktop-close、desktop-frame、desktop-first-run），写法现成，不用“先查”，直接参照 desktop-update.e2e.ts。

## F17 建议：更简单的做法

- 去掉 `PluginLinkIntents` 与 prop 传递，改用设置窗口的 `focus`（见 F2）。
- Windows 注册去掉读回比较，每次启动直接 `reg add … /f` 写（见 F10 末）：省掉解析与中文系统的坑，也省一组核心单测与 `url-scheme.ts` 纯判断模块。留下的是“写还是不写”（安装版、正式标识）的判断，一个很小的纯函数。
- 第二次启动的链接转交不新增请求类型也行吗：不行。`open-window` 不带参数，且 Spec 写明如此，新增 `open-link` 是对的。

## 已核对、与计划所述一致的现有机制

- 桌面锁只登记 `open-window`，其余回 `unknown-request`，请求限 64 KB、处理器同步应答：lock.ts 第 1 到 36 行，claim.ts 第 117 到 120、225 行（处理器收到完整请求对象，能取 `link`）。
- `focusedAt` 由窗口的 `focus` 事件更新（index.ts 第 345 行），`#deliverHint` 已有“最近焦点的就绪窗口”的现成写法，可直接参照（windows.ts 第 450 到 465 行）。
- 页面就绪信号是 `page-ready`，在 `browserWindow.start()` 与 `mountWindowUi` 之后才报（boot.ts 第 144、161 行；desktop-updates.ts 的 `ready()`），onStartup 入口此时已激活。因此 inbox“先存、订阅者来了再交”的语义对 onStartup 入口足够；对按需激活的入口不够（F1）。
- 设置窗口是页面内的覆盖层（`WORKBENCH_OVERLAYS_POINT`），不是单独的壳窗口，所以“设置窗口已开”只涉及页面内状态，不涉及壳的多窗口选择。
- `launcher.exe` 路径与 `isInstalledRun` 判据成立（F11 第 2 点）。
