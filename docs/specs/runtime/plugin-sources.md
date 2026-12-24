---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.plugin-sources
owners:
  - plugin-platform
---

# 插件包、安装来源与检查更新

## 目标与非目标

让用户从作者发布的插件包、GitHub Release 与别的 git 服务安装第三方插件，并让插件管理记住每个插件从哪里来：应用开着时每天检查一次更新，有更新的插件标出来、一键更新，单个插件可以固定版本。作者用 `nbooke pack` 打出插件包与包说明。安装、确认、登记表与“下一次启动生效”的规则不变，见 [`runtime.plugin-install`](plugin-install.md)；插件市场见 [`runtime.plugin-marketplace`](plugin-marketplace.md)。

不承诺：
- 在用户机器上构建插件：来源里必须是构建好的产物（[ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md) 第 2 条）。
- npm 来源；GitHub 令牌与私有仓库；git 子模块与 LFS；一个仓库或一个 Release 里放多个插件；仓库子目录里的插件。
- 自动更新；签名校验（包说明与登记表只留 `extra`）。
- 可信的镜像：经镜像取得的 sha256 只防传输损坏。

已知限制：
- GitHub 来源只看最近 10 个 Release（Atom 订阅的条数）。
- git 来源只看最新的那个 semver 标签，不往回找兼容的旧标签。
- ssh 地址的 git 不经网络出口。
- git 2.32 之前的版本不认隔离用的环境变量，仍读用户的全局 git 配置。
- git 取代码的 128 MiB 上限按间隔计数：结束前可能已多写入一个间隔的量；git 先于计数完成时，成功前再数一次。
- 地址检查只看字面：不解析域名，解析到内网地址的域名拦不住（例如 `*.nip.io`）；外部链接里的地址同样如此。
- 插件页拖入的单个插件包至多 32 MiB（上传的单文件上限），更大的用命令行或路径。
- 全局安装的旧版 `nbook` 读不了 v2 登记表，报 `registry-failed`。

## 术语与参与者

- **插件包**：`<id>-<版本>.nbook.zip`，插件目录按 `files` 规则（[`runtime.plugin-install`](plugin-install.md) 的复制范围）打成的 zip，根上就是清单。
- **包说明**：与插件包一起发布、文件名固定为 `nbook-plugin.json` 的 JSON，读它就能判断兼不兼容，不用下载整个包。
- **来源**：插件从哪里装的：本地（文件夹或插件包）、GitHub、git、市场（[`runtime.plugin-marketplace`](plugin-marketplace.md)）。
- **来源记录**：登记表里每个插件的 `origin`，记的是目标版本（`pendingVersion ?? version`）的来源。
- **来源写法**：用户在命令行或插件页输入的那串文字。
- **固定**：插件标为固定后不参与检查更新。
- **镜像表**：地址前缀替换表，对插件的一切下载与查询生效。

## 输入与前置条件

**来源写法**（按次序取第一个命中的）：

| 写法 | 来源 |
|---|---|
| 盘符或绝对路径、本机存在的相对路径：文件夹或 `.nbook.zip` 文件 | 本地 |
| `git+<url>[#ref]`、`ssh://…`、`git@host:path[#ref]`、以 `.git` 结尾的 https 地址（包括 `https://github.com/o/r.git`） | git |
| `github:o/r[@sel]`、`https://github.com/o/r[@sel]`、`o/r[@sel]`、`https://github.com/o/r/releases/tag/<标签>` | GitHub |
| `<id>[@版本]`、`<市场>:<id>[@版本]` | 市场 |

按表中从上到下的顺序认，先认出的算数：`o/r` 与相对路径撞上时存在的路径优先，以 `.git` 结尾的 GitHub 地址算 git。git 只放行 https、ssh 与显式写出的 `git+file://`；地址或主机以 `-` 开头时拒绝。`https://github.com/o/r/tree/<x>` 不安装，提示改写 `git+https://github.com/o/r#<x>`。

**包说明**（`schema: "nbook.plugin-package/v1"`）：`id`、`version`、`engines: {neurobook}`、可选的 `pluginVersions`、`hostFeatures`（抄清单的，`nbooke pack` 在清单有它时写；旧的包说明没有它，选版本时当作空，下载后安装再按清单检查）、`displayName`、`description`、`license`、`repository`、`contributes`（贡献摘要）、`file`（包的文件名）、`size`、`sha256`（十六进制小写）、`extra`（预留，原样保存、不解释）。另有可选的 `categories`、`keywords`：抄清单的（写法见 [`runtime.plugin-manifest`](plugin-manifest.md) 的字段表），`nbooke pack` 在清单有它们时写；它们只给市场的列表与筛选用，客户端选版本、安装与检查更新都不读，旧的包说明没有它们；写法不对时不让包说明不合格：不是字符串数组读成没写，数组里不合写法的项与超出个数的部分逐项丢掉、其余照留（输出 6、7 不因它们跳过一个 Release 或索引的版本项）。不认识的字段忽略。

**贡献摘要**：`serverCode`（有 `server` 或 `project` 位置的入口）、`browserCode`，以及 `agentTools`、`views`、`skills`、`profiles` 的个数，入口下与顶层的贡献都算；另有 `botPresets`（`bots.presets` 贡献的个数）：没有预设时不写这个键，所以没有预设的插件的包说明逐字节不变；旧的包说明与旧市场索引没有它，照读，当作 0。

**设置项**（只在用户层）：

| 键 | 形状 | 缺省 | 含义 |
|---|---|---|---|
| `nbook.plugins/mirrors` | `[{from, to}]`，至多 20 条，各至多 512 字符；`to` 是 https，或回环、私网地址的 http | `[]` | 镜像表 |
| `nbook.plugins/autoCheck` | 布尔 | `true` | 每天自动检查更新；关掉后只在用户点“现在检查”时联网 |

**作者工具** `nbooke pack [构建目录] [--out <目录>]`：构建目录缺省 `./dist`，输出目录缺省 `./release`。

## 输出与可观察行为

### 打包

1. **pack。** 按安装的同一套规则核对构建目录（清单、入口文件、消息目录、复制范围），再对复制范围跑解包的路径规则与上限（文件数、单个文件、总量，同 [`runtime.plugin-install`](plugin-install.md) 的上传上限）；不合格时逐条列出问题、退出码 1，不写文件。版本号带构建元数据（含 `+`，包括开发版本）时拒绝。发布者是 `my`、`example`、`local` 时给警告、退出码 0。清单的 `categories`、`keywords` 按构建预设的同一套规则（plugin-manifest 字段表，分类按这个 SDK 带的分类表）再筛一遍抄进包说明：不合规则的项与超出个数的部分各给一条警告、不写进包说明，退出码仍是 0；市场收录时再按它当时的表筛（[`site.market`](../site/market.md) 输出 30）。通过后写出插件包与 `nbook-plugin.json`，把包解到临时目录再核对一次能否安装（按 SDK 对应的 NeuroBook 版本判断兼容，所以只兼容更新版本的包要用更新的 SDK 打），打印 sha256。
2. **可复现。** 同一个构建目录打两次，插件包的字节相同（时间戳固定、条目按路径排序）。

### 取得与校验

3. **下载。** 对外请求都经网络出口（[`network.egress`](../network/egress.md)）。先按镜像表替换前缀（最长前缀优先），重定向至多 5 跳、每一跳重新过镜像表并重新选路，同一次下载里每个前缀至多替换一次；不许从 https 跳到 http。
4. **地址的信任分级。** 用户亲手输入的地址（命令行参数、插件页输入框、镜像表的 `to`）只发 https，http 只许回环与私网地址；来自应答、Atom 或市场索引的地址只发 https，且主机不能是字面的回环或私网地址（含链路本地、运营商级 NAT 与嵌着它们的 IPv6 写法），违反时 `source-invalid`。https 与 http 地址（含 git 的 https 地址）带用户名或口令都拒绝，免得令牌写进登记表；ssh 地址里的用户名（例如 `git@`）照收。外部链接（`nbook://`，输出 22）里的地址在收链接时按“来自应答”这一档检查，不按用户亲手输入的一档。
5. **校验与上限。** 包至多 64 MiB，包说明与查询应答至多 1 MiB，超了中止；sha256 按下载到的字节算，与包说明或索引不符时 `checksum-mismatch`，下载的文件删掉。查询 30 秒截止，下载包至多 10 分钟。
6. **解包。** 任一条目的路径不合规则（`../`、绝对路径、保留名、大小写撞名）、文件数或解压后的大小超过上限（按实际解压出的字节，不信包里写的大小）、加密条目、不认识的压缩方式或包已损坏时，整包 `package-invalid`，不写任何文件。包里的清单与包说明的 id 或版本对不上时同样 `package-invalid`；包与包说明的 sha256 不符是 `checksum-mismatch`（输出 5）；包说明本身不合格（包括文件名与 id、版本对不上）时，那个 Release 按没有包说明跳过（输出 7）。
7. **GitHub。** 读 `https://github.com/o/r/releases.atom` 的标签，从新到旧取每个 Release 的 `nbook-plugin.json`，选第一个兼容的稳定版；包从同一个 Release 下载。没有包说明的 Release 跳过；10 个里一个都没有时 `source-not-found`，说明“这个仓库的 Release 里没有 nbook-plugin.json”。`@sel` 依次试标签 `sel` 与 `v<sel>`，包说明的版本必须与它一致；粘贴的 Release 页面地址按其中的标签原样取，不比对版本。仓库不存在 `source-not-found`；429 或带 `Retry-After` 的 403 为 `rate-limited`，带恢复时刻。不调用 GitHub 的 REST API。
8. **别的 git 服务。** 调用本机 `git`：不弹任何口令、主机密钥或登录窗口（没有凭据时失败为 `git-failed`）；只放行用户写的那一种协议，用户环境放不宽，不读用户的全局 git 配置（仓库的 `.gitattributes` 因此调不动那里定义的过滤器）；不执行仓库的钩子、不检出符号链接、不拉子模块与 LFS 文件；中止、超时（`ls-remote` 2 分钟，取代码 10 分钟）或取到的内容超过 128 MiB 时结束 git 及其全部子进程。https 地址经镜像表与出口的代理。候选是能读作 semver 的稳定版标签（可带前缀 `v`，预发布标签要用 `#标签` 显式指定），只取最新的一个；超时、中止与超过大小上限都是 `git-failed`；`#ref` 可以是标签、分支或 40 位提交。构建产物在仓库根（根上的 `package.json` 是构建好的清单）或 `dist/`，都不是时 `source-not-built`；找不到 `git` 时 `git-unavailable`。
9. **选版本。** 去掉预发布（用户显式指定的除外），留下兼容的（`engines.neurobook` 接受、`hostFeatures` 宿主都有），取最大的为“最新兼容版本”；比它新但不兼容的最新一个记作“最新不兼容版本”。全部不兼容时安装失败 `no-compatible-version`，详情写最新版本与它要求的范围。

### 安装与来源记录

10. **安装。** 非本地来源先取得、校验、解包进安装源暂存区（与上传共用名额与淘汰规则），再走 [`runtime.plugin-install`](plugin-install.md) 的预览、确认与提交。来源记录由服务端得出，页面传来的不算。
11. **确认信息。** 预览带发布者（清单的发布者段）、显示名、来源、代码仓库、贡献摘要；摘要里有 bot 预设时写出个数，排在 Profile 之后，命令行的安装预览同样；与已装版本相比来源变了、安装目录被改过、代码仓库地址变了、新增了服务端代码或 Agent 工具时，各有一条提醒；来源与代码仓库的变化写出原来的与这次的。
12. **固定。** 指定了版本、标签、分支或提交装上的插件自动固定（粘贴 Release 页面地址算指定了标签）；没指定的不固定。取消固定之后，分支或提交来源的插件改为跟踪最新的 semver 标签。
13. **同版本只换来源。** 版本相同、来源不同时，暂存的内容与已装目录相同就只改来源记录与固定，不复制文件；内容不同仍是 `already-installed`。
14. **本地改动。** 安装目录的指纹记在登记表里；被替换的已装目录当前的指纹与记录不符时，预览提示“安装目录里的文件与安装时不同”，不挡安装。

### 检查更新

15. **时机。** `autoCheck` 开着时，插件管理在服务端激活 60 秒后、距上次检查满 24 小时才检查；运行中每小时看一次是否满 24 小时。只查来源是 GitHub、git 与市场、没有固定的插件；同一来源只查一次。失败只记进检查结果与诊断，不打扰用户；某个主机 `rate-limited` 后，这一轮不再请求它。
16. **结果。** 插件列表的每个第三方插件带检查结果：最新兼容版本、最新不兼容版本、检查时刻、失败码与说明。来源是市场的插件另有两种结论（[`runtime.plugin-marketplace`](plugin-marketplace.md) 输出 8）：插件已不在索引里，记 `delisted`、说明写“市场里已没有这个插件”，这不是失败（不记进检查失败的诊断，已装的照常使用，没有可更新的）；装它的市场已被移除或官方市场已停用，记失败码 `market-missing`。目标版本变了（装了新版、换了来源）的结果作废，等下次检查。
17. **手动检查。** 插件页的“现在检查”与命令行 `plugin outdated` 立即检查；插件页的两次手动检查至少间隔 1 分钟，间隔内交回上次的结果；固定或取消固定之后的下一次手动检查不受这个间隔限制。
18. **一键更新。** 对这个插件重新求最新兼容版本并下载，预览只会是升级。来源指向与已装的相同（同一个 GitHub 仓库、同一个 git 地址或同一个市场；标签、提交与 sha256 随版本变，不算），又没有第 11 条的提醒、也没有重启后会受阻的插件时直接安装；否则弹出确认框（命令行要 `--yes`）。安装在下一次启动生效，提示里带“现在重启”。

### 插件页与命令行

19. **插件页。** 安装输入框收全部来源写法；非本地来源取得期间按钮写“正在获取…”，可以取消（中止请求、删掉暂存）。拖入单个 `.nbook.zip` 按插件包安装。“装着的插件”一个一行：名字、版本与来源、主状态的标记、启用开关、“更多”；有问题的在前、可更新的其后。内置插件收在最后一行里，只列名字与说明；出了问题的单独成行。点名字就地展开详情，一次一个：写来源；有更新时写“可更新到 <版本>”并给“更新”；只有不兼容的新版本时写“<版本> 要求更新的 NeuroBook”（已知限制：检查更新只记下最新不兼容的版本号、不记原因，不兼容是因为缺宿主特性时也这样写，命令行 `plugin outdated` 同样）；固定的在属性里写“固定在 <版本>”并给“取消固定”，固定不算状态；检查失败的写原因。“更新”一组有自动检查的开关、上次检查的时刻与“现在检查”，有可更新的插件时有“全部更新”：逐个进行，遇到要确认的停在确认框，确认后接着做剩下的，取消就停止。“更多”里有“固定在此版本”“取消固定”“卸载”。
    - “下载镜像”一组改镜像表：一条一行，写原地址的开头与换成的地址。有一条只填了一格或地址不合规时整张表先不写，并在那一行说明。列表读不到时这两组设置照样能改。
20. **命令行。** `plugin install <来源写法> [--yes]` 先打印与确认框相同的信息，执行命令即算确认，首次安装不需要 `--yes`；降级、有受阻插件或第 11 条的提醒时要 `--yes`。`plugin outdated`、`plugin update [id…] [--yes]`、`plugin pin <id>`、`plugin unpin <id>`。命令格式与输出见 [`runtime.cli`](cli.md)。
21. **登记表未迁移。** 状态根里的登记表还是 v1（升级后还没启动过服务端）时，`plugin` 的子命令以 1 退出、码 `state-not-migrated`，提示先运行一次 `nbook start`、`nbook migrate --state` 或打开桌面版；没有登记表的状态根照常可用。迁移已记为完成、登记表却仍是 v1 时是 `registry-failed`；状态根已被更新的 NeuroBook 整理过时是 `startup-failed`（原因 `newer`），见 [`runtime.cli`](cli.md)。

### 外部链接

22. **外部链接：格式与拒收。** `nbook://install?source=<来源写法>`（另一种链接见 [`runtime.plugin-marketplace`](plugin-marketplace.md) 输出 17）。壳把它原样交给页面（[`runtime.desktop-shell`](desktop-shell.md) 输出 38、40），解析与拒收在页面一侧，规则如下：
    - 总长不超过 2048 个字符；scheme 与主机不区分大小写，路径末尾的 `/` 忽略；查询串按 `&`、`=` 切分后逐个 URL 解码，`+` 不当作空格。
    - 参数必须恰好一个，名字是 `source`；缺少、重复或多出别的参数的拒收。
    - 整个链接、以及解码后的参数值里有控制字符、双向控制字符（U+202A 到 U+202E、U+2066 到 U+2069）、空白、格式字符（零宽空格、软连字符等）或行与段分隔符的拒收。
    - 带 `#` 片段的拒收：来源里的 `#`（例如 git 的 ref）要写成 `%23`。
    - 来源按“输入与前置条件”的来源写法表分类，分类时当作本机不存在任何路径，只收三种：GitHub；git，且地址是 https、并通过输出 4 对来自应答的地址的检查；市场。其它一律拒收，包括本地路径、插件包、`file:`、`git+file:`、ssh 与 scp 写法、`git+http:`。
    - git 地址的主机必须全是 ASCII：含同形字、全角字母或国际化域名的拒收（原因是地址）。
    - 收下的来源交回规范写法：GitHub 写成 `github:o/r[@sel]`（Release 页面地址 `https://github.com/o/r/releases/tag/<标签>` 原样交回：它按这个标签原样取，改写成 `@<标签>` 会变成另一种试法），git 写成 `git+https://…[#ref]`，其中地址取浏览器 `URL` 解析后的形式（协议与主机小写、`\` 变成 `/`、没有路径补 `/`、去掉默认端口），市场照原样（`<市场>:<id>[@版本]` 或 `<id>[@版本]`）。规范写法带来源种类的前缀，用来避免服务端按“本地路径排在最前”的规则把它当成本机同名的相对路径。已知限制：只写 `<id>` 的市场写法，在服务端工作目录里恰有同名文件夹时会被当作本地路径，网页造不出这样的文件夹。
    - 拒收的原因是固定的几种（不是 NeuroBook 链接、长度、字符、片段、不认识的动作、参数、来源种类、地址）；页面按原因写提示，不回显链接里的任何文字。
23. **外部链接：打开安装框。** 页面收到合格的安装链接后（窗口启动时就接着，不必先打开过插件页）：
    - 打开设置窗口的插件分区：窗口已开着时只切到这一分区；要离开的当前页有未保存的改动时先过确认，取消则这条链接作废（同 [`settings.window`](../settings/settings-window.md) 输出 15 的 `focus`）。
    - 打开安装对话框，输入框预填规范写法；框里多一行“来自外部链接，确认来源可信再安装”（`data-plugin-install-link`），放在框里预留的位置，出现时不推动别的内容；用户改了输入它仍在，框关闭才收回；焦点在“取消”上，回车不会直接安装。框已开着时来链接，焦点同样移到“取消”。
    - 用户自己关闭或取消安装框时，输入框里的来源一并清空（不论是链接预填的还是手输的），下次打开是空框；转入确认框的那次关闭不清。
    - 用户点“安装”之前不联网：不取得来源、不暂存、不读索引。点“安装”之后同输出 10、11：取得、预览、确认框、安装。
    - 没有壳的浏览器里收不到链接。
24. **外部链接：拒收与忙时。**
    - 拒收的链接（输出 22）：不打开设置窗口，发一条工作台通知（warning 色）“这个链接认不出：<原因>”，原因取自输出 22 末条的固定几种，不含链接里的任何文字。
    - 页面正忙时不打断：有正在进行的获取、确认、安装、全部更新或市场操作，安装对话框、添加市场对话框开着且里面已有输入，或市场页的移除确认框开着时，这条链接被丢弃，并发通知“正在处理别的插件操作，完成后再打开这个链接”。对话框开着但里面没有输入时，照常预填。
    - 窗口里拿不到命令服务（例如测试窗口）时，丢弃这条链接并记诊断，不通知。

## 状态与转换

| 插件的更新状态 | 条件 |
|---|---|
| 不检查 | 来源是本地，或已固定，或正在卸载 |
| 未检查 | 还没有与当前目标版本对应的检查结果 |
| 最新 | 没有更新的兼容版本 |
| 可更新 | 有更新的兼容版本 |
| 只有不兼容的新版本 | 没有更新的兼容版本，但有更新的不兼容版本 |
| 检查失败 | 最近一次检查失败，带失败码 |

时序与寿命：
- 暂存的下载在服务端停止时取消；停止时进行中的检查与下载全部中止，停止不等它们自然结束。
- 自动检查与手动检查不会同时进行：检查进行中再请求，得到同一次检查的结果。
- 检查结果是缓存：丢失或损坏时当作未检查，下一次检查重写。

## 副作用与数据

- 登记表 `nbook.plugins/v2`（[`runtime.plugin-install`](plugin-install.md) 的“插件登记表”）每项多出 `origin`、`pinned`、`contentHash`、`pendingContentHash`、`extra`。v1 由状态迁移 0002 升级（[`runtime.state-migrations`](state-migrations.md)）。
- 检查结果 `<状态根>/plugin-sources/updates.json`：只有服务端写，原子替换；命令行只读。包说明按 `(仓库, 标签)` 缓存在里面，每天的检查只为新出现的标签发请求。
- 命令行的下载放在系统临时目录，装完删掉。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `source-invalid` | 来源写法认不出，或地址违反信任分级；一键更新时插件已固定、来源是本地或正在卸载 | 按说明改写法；固定的先取消固定 |
| `source-not-found` | 仓库、Release、标签或包说明不存在 | 检查地址与版本 |
| `source-unreachable` | 网络、选路或应答解析失败，应答超过大小上限、超时或被取消（详情带出口的码与原因） | 检查网络与代理，或配镜像 |
| `rate-limited` | 被限流（详情带恢复时刻） | 到时再试 |
| `market-missing` | 来源是市场的插件检查更新时，装它的市场已被移除，或官方市场已停用；其余市场的失败码见 [`runtime.plugin-marketplace`](plugin-marketplace.md) | 重新添加市场、启用官方市场，或改从别的来源安装 |
| `no-compatible-version` | 没有当前 NeuroBook 能用的版本 | 更新 NeuroBook，或指定旧版本 |
| `package-invalid` | 插件包或包说明不合格 | 联系作者 |
| `checksum-mismatch` | 下载的包与 sha256 不符 | 重试；经镜像时换镜像 |
| `git-unavailable` | 本机没有 git | 装 git，或改用 GitHub、插件包 |
| `git-failed` | git 命令失败（含需要凭据、服务不允许按提交取） | 看说明 |
| `source-not-built` | 所选提交里没有构建产物 | 请作者提交构建产物或发 Release |
| `state-not-migrated` | 登记表还是 v1 | 先启动一次服务端，或运行 `nbook migrate --state` |
| `upload-busy`、`upload-failed` | 暂存时上传暂存区已满或写盘失败（码的含义见 [`runtime.plugin-install`](plugin-install.md)） | 稍后再试，或排除原因后重试 |

## 边界与兼容

- 包说明的 `schema` 是 `nbook.plugin-package/v1`；市场索引的版本项与它同一个形状（去掉 `file`、加上 `url`）。
- 远程合同 `nbook.plugins/registry` 升到版本 8（市场部分再升到 9，见 [`runtime.plugin-marketplace`](plugin-marketplace.md)）：新增 `stage`、`checkUpdates`、`stageUpdate`、`setPinned`，都与 `install` 一样只允许插件所有者；`list` 的第三方项加 `origin`、`pinned`、`update`。
- 信任不变：完全信任（ADR 0022、ADR 0068 第 5 条）。镜像表与自动检查只在用户层：作品目录里的设置改不了插件从哪里下载。
- 旧版 `nbook` 读不了 v2 登记表（已知限制，写进发布说明）。

## 验收与 Smoke

1. **打包。** `nbooke pack` 的产物装得上，包说明与包一致，两次打包字节相同；开发版本与超限被拒。
2. **从 GitHub 安装。** 经镜像表接入的假 GitHub 上有三个 Release（最新的不兼容）：`install o/r` 装上最新兼容的那个，确认信息与来源记录正确；粘贴 Release 页面地址等于 `@标签`。
3. **指定版本与固定。** `o/r@1.0.0` 装上后为固定、不参与检查；取消固定后检查出更新。
4. **不合格不留文件。** sha256 不符、路径越界、压缩炸弹各一例：安装失败，状态根与暂存区里不留文件。
5. **别的 git 服务。** 本机仓库：最新标签、分支（固定）、提交、没有构建产物、没有 git、`ext::` 地址被拒、超过大小上限被结束且不留子进程。
6. **检查更新。** 注入时钟：就绪 60 秒后检查一次、24 小时内不再查、满 24 小时再查；固定的不查；失败不通知；`autoCheck` 关闭后只在手动时联网；限流后这一轮不再请求那个主机。
7. **一键更新。** 发布新版本后检查标出“可更新”；更新时目标又移动，装的是最新的；没有提醒时不弹框；来源变了、本地改动、新增服务端代码各弹一次；重启后是新版本。
8. **离线插件包。** 命令行、路径输入、拖入各装一次。
9. **镜像与地址。** 镜像替换重定向的每一跳；来自应答的地址指向私网被拒；项目层写的镜像表不生效。
10. **命令行。** `install`、`outdated`、`update`、`pin` 的真实进程；v1 登记表时 `state-not-migrated`，没有登记表时照常。
11. **同版本只换来源。** 内容相同只改来源，内容不同仍拒绝。

12. **外部链接装插件。** 假壳向窗口派发链接：
    - `nbook://install?source=github:o/r@1.0.0`：设置窗口打开到插件分区，安装框里是 `github:o/r@1.0.0`，提示行在、焦点在“取消”，此刻没有任何网络请求；改了输入提示行仍在、对话框尺寸不变；取消后再手动打开是空框、没有提示行；点“安装”后才取得并出确认框。设置窗口已开在别的分区、或这个窗口没打开过插件页，同样成立；离开别的分区的未保存确认里点取消，链接作废，之后手动进插件页不出现安装框。
    - 来源写 `o/r` 或 `https://github.com/o/r` 时预填规范写法 `github:o/r`；市场写法 `acme:acme.tts@1.2.0` 原样预填。
    - 拒收各一例：本地路径、`file:`、`git+file:`、`git+ssh:`、`git@host:p`、`git+http:`、http 地址、主机含非 ASCII 的地址、带 `#` 的、重复的 `source`、多出的参数、控制字符、双向控制字符、超长：都不打开设置窗口，发“这个链接认不出”的通知，通知里没有链接原文。
    - 安装框开着且里面有输入、或正在获取时又来一条：框里的字不变，发“正在处理别的插件操作”的通知。
13. **摘要里的 bot 预设。** 带一个 bot 预设的插件包：包说明的贡献摘要有 `botPresets: 1`，命令行的安装预览与插件页的确认框、详情页、市场行都写“1 个 bot 预设”（英文单复数各一例），排在 Profile 的个数之后；没有预设的插件的包说明没有这个键；旧形状的包说明与市场索引读得进。

14. **包说明里的分类与标签。** 清单带 `categories: ["writing"]`、`keywords: ["fantasy"]` 时，`nbooke pack` 写出的包说明带同样的两个字段；清单手改成 `keywords: ["A B"]` 时 pack 给一条警告、包说明里没有 `keywords`；不带这两个字段的插件打出的包说明逐字节不变；带它们的包说明照常被插件页与命令行读进来安装。

Smoke：`e2e/plugin-sources.e2e.ts` 用假 GitHub 走安装、重启、检查更新、一键更新与固定。真实 GitHub 仓库与真实镜像的手动安装要等公开的示例仓库发 Release，还没做。

## 实现合同

- **公开入口**：插件管理的远程合同 `nbook.plugins/registry` 的 `stage`、`checkUpdates`、`stageUpdate`、`setPinned` 与列表项的 `origin`、`pinned`、`update`（`packages/neuro-book/src/plugins/plugins/shared/contracts.ts`）；设置项 `nbook.plugins/mirrors`、`nbook.plugins/autoCheck`（`src/plugins/plugins/shared/settings.ts`）；命令行 `nbook plugin install|outdated|update|pin|unpin`（`src/cli/plugin.ts`）；作者命令 `nbooke pack`（`plugin-sdk/plugin-package.ts` 的 `packPlugin`）；包说明与来源记录的格式 `parsePackageInfo`、`PackageInfo`、`OriginSchema`（`src/plugin-platform/shared/package-format.ts`、`shared/origin.ts`）。
- **owner 与依赖方向**：plugin-platform。来源模块 `src/plugin-platform/backend/sources/` 只回答“取什么、取到了什么”，不认识插件管理、暂存区与界面；插件管理插件（`src/plugins/plugins/backend/`）与命令行各自把它接到暂存区或系统临时目录。网络经调用方注入的 `fetch` 与选路（服务端 `nbook.network` 的出口，命令行 `src/cli/egress.ts`），来源模块不引用出口的包；git 子进程归 `@notnotype/owned-process`。`shared/` 不用 Node 的文件与网络接口，浏览器一侧也能读包说明与来源记录。
- **关键不变量**（各有测试锁定）：
  - 来源模块的一切 HTTP 请求都经 `download`：每一跳重新按信任分级检查、重新过镜像表、重新选路，重定向来的地址一律按“来自应答”检查，https 不跳 http（`download.test.ts`、`github.test.ts`）。
  - 解包先读中央目录、用打包与上传同一套 `checkPackageRange` 查名单，按实际解压的字节计上限，解到同级临时目录、全部合格才改名：调用方看到的目标目录要么完整、要么不存在（`archive.test.ts`、`plugin-package.test.ts`）。
  - 来源记录与是否固定由服务端在取得时得出、记在暂存项上，预览与安装只读暂存项上的，不收页面传来的（插件管理 `plugins.test.ts` 的 stage 组）。
  - 调用 git 时子进程环境里放行的协议只由本模块设（继承来的 `GIT_ALLOW_PROTOCOL`、`GIT_CONFIG_*`、`GIT_SSH*` 等先删光），全局配置指向空文件、钩子目录指向空目录；中止、超时与超限时整棵进程树结束（`git.test.ts` 的“安全”“结束与限额”）。
  - 检查结果按“目标版本与来源指向的地方”作废；检查状态只有服务端写（原子替换），命令行只读打开、自己的结果不落盘（`updates.test.ts`）。

## 证据

- 批准依据：开发者 2026-12-08 的决定（[w00038 README](../../../.agents/works/w00038-plugin-distribution/README.md) 第 14、16 到 18、20 条，2026-10-30 的第 1、4 到 8 条；外部链接（输出 22 到 24、场景 12）依据 2026-12-09 的第 22 条与 [t06 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t06-uri-install/plan.md)）；包说明的 `categories`、`keywords`依据开发者 2026-12-12 在 [w00065 t04](../../../.agents/works/w00065-official-plugin-market/tasks/t04-market-site-frontend/README.md) 第 1 轮评审里的决定；[ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md)；[t03 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t03-git-install/plan.md)。
- 贡献摘要的 `botPresets`（输出 11 的这一句、验收 13，w00043 t37 晋升）：实现在 [`nb-plugin-format` 的 `package-format.ts`](../../../packages/nb-plugin-format/src/package-format.ts)、[`cli/plugin.ts`](../../../packages/neuro-book/src/cli/plugin.ts)、[`plugin-status.ts`](../../../packages/neuro-book/src/plugins/plugins/web/plugin-status.ts)；测试在 [`package-format.test.ts`](../../../packages/nb-plugin-format/src/package-format.test.ts)、[`marketplace-format.test.ts`](../../../packages/nb-plugin-format/src/marketplace-format.test.ts)、[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)、[`PluginsPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginsPage.dom.test.ts)、[`PluginMarketPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginMarketPage.dom.test.ts)；[核对记录](../../../.agents/works/w00043-neurobot/tasks/t37-plugin-author-bots/evidences/promotion-check.txt)。
- 实现入口：[`source-spec.ts`](../../../packages/neuro-book/src/plugin-platform/shared/source-spec.ts)、[`plugin-link.ts`](../../../packages/neuro-book/src/plugins/plugins/shared/plugin-link.ts)、[`插件管理 links.ts`](../../../packages/neuro-book/src/plugins/plugins/web/links.ts)、[`download.ts`](../../../packages/nb-plugin-format/src/download.ts)、[`archive.ts`](../../../packages/nb-plugin-format/src/archive.ts)、[`github.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/github.ts)、[`git.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/git.ts)、[`select.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/select.ts)、[`acquire.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/acquire.ts)、[`updates.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/updates.ts)、[`address.ts`](../../../packages/nb-plugin-format/src/address.ts)、[`mirrors.ts`](../../../packages/nb-plugin-format/src/mirrors.ts)、[`package-format.ts`](../../../packages/nb-plugin-format/src/package-format.ts)、[`origin.ts`](../../../packages/neuro-book/src/plugin-platform/shared/origin.ts)、[`update-reminders.ts`](../../../packages/neuro-book/src/plugin-platform/shared/update-reminders.ts)、[`inventory.ts`](../../../packages/neuro-book/src/plugin-platform/backend/inventory.ts)、[`插件管理 stage.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/stage.ts)、[`update-schedule.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/update-schedule.ts)、[`update-service.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/update-service.ts)、[`插件管理 plugin.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/plugin.ts)、[`settings.ts`](../../../packages/neuro-book/src/plugins/plugins/shared/settings.ts)、[`PluginsPage.vue`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginsPage.vue)、[`命令行 plugin.ts`](../../../packages/neuro-book/src/cli/plugin.ts)、[`egress.ts`](../../../packages/neuro-book/src/cli/egress.ts)、[`plugin-package.ts`](../../../packages/neuro-book/plugin-sdk/plugin-package.ts)
- 合同测试：[`source-spec.test.ts`](../../../packages/neuro-book/src/plugin-platform/shared/source-spec.test.ts)、[`plugin-link.test.ts`](../../../packages/neuro-book/src/plugins/plugins/shared/plugin-link.test.ts)、[`插件管理 links.test.ts`](../../../packages/neuro-book/src/plugins/plugins/web/links.test.ts)、[`download.test.ts`](../../../packages/nb-plugin-format/src/download.test.ts)、[`archive.test.ts`](../../../packages/nb-plugin-format/src/archive.test.ts)、[`github.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/github.test.ts)、[`git.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/git.test.ts)、[`select.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/select.test.ts)、[`updates.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/updates.test.ts)、[`address.test.ts`](../../../packages/nb-plugin-format/src/address.test.ts)、[`mirrors.test.ts`](../../../packages/nb-plugin-format/src/mirrors.test.ts)、[`package-format.test.ts`](../../../packages/nb-plugin-format/src/package-format.test.ts)、[`update-reminders.test.ts`](../../../packages/neuro-book/src/plugin-platform/shared/update-reminders.test.ts)、[`插件平台 plugins.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/plugins.test.ts)、[`插件管理 plugins.test.ts`](../../../packages/neuro-book/src/plugins/plugins/plugins.test.ts)、[`update-schedule.test.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/update-schedule.test.ts)、[`update-service.test.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/update-service.test.ts)、[`settings.test.ts`](../../../packages/neuro-book/src/plugins/plugins/shared/settings.test.ts)、[`upload-route.test.ts`](../../../packages/neuro-book/src/plugins/plugins/upload-route.test.ts)、[`PluginsPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginsPage.dom.test.ts)、[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)、[`plugin-package.test.ts`](../../../packages/neuro-book/plugin-sdk/plugin-package.test.ts)
- Smoke：[`plugin-links.e2e.ts`](../../../packages/neuro-book/e2e/plugin-links.e2e.ts)（假壳派发外部链接，场景 12）、[`plugin-sources.e2e.ts`](../../../packages/neuro-book/e2e/plugin-sources.e2e.ts)（假 GitHub 经镜像表接入：安装、重启后出现、检查更新、单个与全部更新、固定）；真实 GitHub 仓库与真实镜像的手动安装未验证（等公开的示例仓库发 Release）。
