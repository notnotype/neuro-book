# t03 实施计划：插件包、安装来源记录、GitHub 与 git 安装和更新

## 0. 已定的事

开发者 2026-12-08 答复“都按推荐走”：下面各条都按推荐做，备选不做。

先定义几个词：**插件包**是 `nbooke pack` 打出的 `.nbook.tgz`（插件目录按 `files` 规则打成的 tar.gz）；**包说明**是与它同时打出的 `.nbook.json`（id、版本、`engines.neurobook`、sha256 等，读它就能判断兼不兼容，不用下载整个包）；**来源记录**是登记表里每个插件“从哪里装的”；**镜像**是一张地址前缀替换表。

1. **GitHub 上没有 Release 的仓库。** 推荐 GitHub 只认 Release 附件（要同时有插件包与包说明），不去读提交里的构建产物；想装提交里的构建产物写 `git+https://github.com/…`，走本机 git。取舍：作者必须发 Release（模板的发布流程在 t05 给），换来不用为 GitHub 再写一套“下载仓库归档、找 `dist/`”的路径。备选是用 `raw.githubusercontent.com` 读 `dist/package.json`、下载仓库归档，多一条下载与解包路径。
2. **登记表的格式迁移与命令行。** 登记表加字段要升到 `nbook.plugins/v2`，按 [`runtime/state-migrations`](../../../../../docs/specs/runtime/state-migrations.md) 加迁移 0002，只在服务端启动时跑。推荐：`nbook plugin` 的每个子命令先读账本，清单里还有没做完的迁移时以 1 退出、码 `state-not-migrated`，提示“先运行一次 nbook start 或打开桌面版”。取舍：升级后没启动过就用命令行装插件的人要多走一步；备选是让命令行也认领状态根、自己跑迁移，要改 state-migrations 的“没有别的触发方式”。
3. **指定版本即固定。** `owner/repo@1.2.0`、`git+…#v1.2.0`、分支或提交装上的插件自动标为固定，不参与检查更新；插件页与命令行可以取消固定。不写版本的跟最新。
4. **一键更新要不要弹确认框。** 推荐：点“更新”后下载并预览，没有要提醒的事就直接装（同一来源、同一 id 的插件已经确认过信任）；有重启后会受阻的插件、本地改动、代码仓库地址变了时弹框，与安装同一个确认框。
5. **镜像的形式。** 一张前缀替换表（设置项 `nbook.plugins/mirrors`，`[{from, to}]`），对插件的一切下载与查询地址生效（含 `api.github.com`、市场索引），不预置任何镜像。镜像替换后 sha256 仍来自（被替换后的）查询结果：查询也走镜像时，校验只防传输损坏，不防镜像作恶；插件页的镜像说明写这一点。
6. **离线插件包放进本 Task。** 解包本来就要写，命令行与插件页的路径输入收 `.nbook.tgz`，插件页拖入单个插件包（现在提示“先解压”）改为直接收。推荐做。
7. **自动检查的开关。** 新设置项 `nbook.plugins/autoCheck`（缺省开），关掉后只在用户点“检查更新”时联网（同 [`network.egress`](../../../../../docs/specs/network/egress.md) 的 `catalogAutoUpdate` 先例）；t04 的市场刷新也看它。
8. **Spec 的拆法。** 推荐新建 `runtime/plugin-sources.md`（插件包、来源、检查更新）与 `runtime/plugin-marketplace.md`（t04），`plugin-install.md` 只管登记表、安装目录与确认；理由是 plugin-install 已近三万字节，来源与市场各有独立的格式与失败码。

## 1. Context

开发者 2026-12-08 要求能从 GitHub 安装插件、经 git 与官方站更新（[w00038 README](../../README.md) 第 14、16 到 18 条，2026-10-30 的第 1、4 到 8 条），[ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 部分取代 ADR 0022 的“第一版不做在线分发”。现状只能从本地文件夹或拖入的文件夹安装（[`runtime.plugin-install`](../../../../../docs/specs/runtime/plugin-install.md)），更新要重复一遍。

期望结果：作者 `nbooke pack` 打出插件包与包说明，挂到 GitHub Release；用户在插件页或 `nbook plugin install acme/nbook-tts` 安装，确认框列出发布者、来源、代码仓库与贡献；应用开着时每天检查一次更新，有更新的插件标出来、一键更新；固定版本的不查；更新时安装目录被改过只提示一句。安装、更新之后的“立即重启”用 [t02](../t02-restart-now/plan.md) 的按钮，本 Task 不另做。

本计划同时定 t04 要用的共同格式：插件包与包说明、登记表的来源记录（含市场来源与封禁标记，一次迁移到位）、“按来源求最新兼容版本”的模型、镜像。t04 的计划引用这里。

约束：完全信任不变（ADR 0022、0068 第 5 条）；安装与更新都在下一次启动生效；用户机器上不装依赖、不跑构建（第 14 条）；对外请求都经网络出口（[`network.egress`](../../../../../docs/specs/network/egress.md)）。界面只写到交互与可观察状态，静态稿另走设计评审（`design-review`）。

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| tar.gz 的打包与读取 | `Bun.Archive`（Bun 1.4 自带，`scripts/desktop-payload.ts` 已在用）：打包用对象形式加 `compress: "gzip"`，读取先自己流式解压再交它读纯 tar | `tar`、`tar-stream`、`modern-tar`：多一个依赖，Bun 自带的够用；zip（`fflate`，表情包在用）：npm 与 GitHub 生态的插件包惯例是 tgz |
| 解压上限 | `DecompressionStream("gzip")` 边解边数，超了中止 | `Bun.gunzipSync`：没有上限，压缩炸弹会先占满内存 |
| sha256 | `node:crypto` 的 `createHash`，下载时边收边算 | 下完再算：大包要读两遍 |
| semver | 已有的 `semver`（`shared/versions.ts` 的 `compareVersions`、`engineAccepts`） | `Bun.semver`：同文件注释写了它把写错的范围当成匹配一切 |
| git | 本机 `git` 命令（第 14 条），`Bun.spawn` 带超时与中止 | `isomorphic-git`：不支持 ssh，且第 14 条已定调用本机 git |
| GitHub 查询 | REST `GET /repos/{o}/{r}/releases`，带 `If-None-Match`；资产的 `digest` 字段给 sha256 | GraphQL：要令牌；`releases/latest/download/…` 重定向：只拿得到最新的一个，选不了兼容的旧版 |
| HTTP | 网络出口的 `fetchFor()`，重定向手动跟（每一跳重新选路） | 直接 `fetch`：绕过代理设置 |
| 写文件时的跨进程互斥 | 已有的 `@notnotype/nb-file-lock`（`holdLock`、`replaceLocked`） | 新写锁 |

已实测（本机 Bun 1.4.4，2026-12-08）：`Bun.Archive#files()` 不交出符号链接条目（静默丢掉），交出 `../x` 这样的原始路径（不替你拦）；读纯 tar 可以；同样内容两次打包字节不同（时间戳取当时），所以不承诺插件包可复现。GitHub 的 releases 应答带资产 `digest: "sha256:…"` 与 `ETag`，未登录限额 60 次每小时（`curl` 实测）。304 应答不计入限额是 GitHub 文档的说法，实施时用假端点之外再真实验证一次。

## 3. 关键设计

### 3.1 插件包与包说明：`src/plugin-platform/shared/package-format.ts`、`plugin-sdk/pack-plugin.ts`、`plugin-sdk/cli.ts`

- `nbooke pack [构建目录，缺省 ./dist] [--out <目录>，缺省 ./release]`：按与安装相同的规则核对构建目录（复用 `backend/version-dir.ts` 的 `installedManifest`、`missingEntries`，`backend/catalogs.ts` 的 `catalogProblemsIn`，`backend/copy.ts` 的 `collectCopyRange`），拒绝 `+dev.` 开发版本号（开发构建不发布）；把复制范围的文件以 `package/` 为前缀打进 `<id>-<版本>.nbook.tgz`，再写 `<id>-<版本>.nbook.json`。失败码同 `nbooke build` 的退出码约定。
- 包说明 `schema: "nbook.plugin-package/v1"`：`id`、`version`、`engines`（`{neurobook}`）、可选 `pluginVersions`、`displayName`、`description`、`license`、`repository`，`contributes`（贡献摘要）、`file`（包的文件名）、`size`、`sha256`（十六进制小写）、`signature: null`（预留）。读取宽容：不认识的字段忽略，预留字段的值现在不解释。t04 的索引里每个版本就是它去掉 `file`、加上 `url`。
- 贡献摘要 `summarizeContributions(manifest)`：`serverCode`（有 `server` 或 `project` 位置的入口）、`browserCode`，以及按贡献点计数的 `agentTools`（`agent.tools`）、`views`（`workbench.views`）、`skills`（`agent.skills`）、`profiles`（`agent.profiles`），入口下与顶层的贡献都算。包说明、安装预览与 t04 的市场列表都用这一个函数。
- 清单加 `repository`：构建预设（`build/build-plugin.ts`）从作者 `package.json` 的 `repository`（npm 写法：字符串、`github:o/r`、`{type, url}`）规范成 https 地址写进清单，nb-runtime 的 `plugin-manifest/build.ts` 的 `ManifestSource` 与清单校验各加一个可选字段。

### 3.2 登记表 v2 与迁移 0002：`backend/record.ts`、`src/server/state-migrations/`

登记表升到 `nbook.plugins/v2`（`plugin-platform-profile.ts` 的 `registrySchema`）。每一项在原四个字段之外加：

```ts
origin: Origin;                     // 目标版本（pendingVersion ?? version）的来源，见 3.3
pinned: boolean;                    // 固定版本：不参与检查更新
contentHash: string | null;         // version 目录的指纹；迁移来的为 null
pendingContentHash: string | null;  // pendingVersion 目录的指纹
blocked: null | {market: string; reason: string; at: string};   // t04 写：被市场封禁
signature: null; publisherVerified: null;                        // 预留，现在只能是 null
```

- 不变量：`pendingContentHash` 与 `pendingVersion` 同为空或同不为空；启动时切换版本（`startup.ts` 的 `applyPending`）把它挪进 `contentHash`。来源只记目标版本的：从 GitHub 装了 1.0 再从文件夹装 1.1，之后按本地处理、不再查更新。
- 指纹 `fingerprintDir(dir)`（`backend/fingerprint.ts`）：按相对路径排序的 `[路径, 大小, sha256]` 列表再取 sha256。在 `inventory.ts` 的 `commit` 里对准备目录算（改名前），所以记下的是复制范围的真实内容。
- `blocked` 不为空的插件启动时不登记，`NotLoaded` 加码 `blocked`（列表、`hello` 应答的插件项、CLI 的说明都要认它）；启用、禁用照常写登记表，只是封禁期间不加载。t04 负责写与清除它，本 Task 只定字段与启动行为，这样 t04 不用再迁移一次。
- 迁移 `0002-plugin-registry-v2`：持登记表的写入锁（state-migrations 输出 7 第 7 条：`plugins/` 有外部写者），读到 `nbook.plugins/v1` 时先备份原件到 `migration-backups/0002-plugin-registry-v2/`，每项补 `origin: {kind: "local", path: null}`、`pinned: false`、两个指纹 `null`、`blocked: null` 与预留字段，原子替换；没有登记表、已经是 v2 的什么都不改；认不出的形状记“留下的数据”。旧值写死在迁移里（钉住旧格式）。
- 命令行：`src/cli/plugin.ts` 的 `inventoryFor` 之前读账本（`state-migrations/ledger.ts` 的 `readLedger` 对照 `STATE_MIGRATIONS`），有没做完的迁移时失败 `state-not-migrated`（第 0 节第 2 条）。

### 3.3 来源记录与来源写法：`shared/origin.ts`、`backend/sources/spec.ts`

```ts
type Origin =
  | {kind: "local"; path: string | null; file: boolean}       // 文件夹或插件包；拖入的为 null
  | {kind: "github"; repo: string; tag: string; asset: string; sha256: string}
  | {kind: "git"; url: string; ref: string; commit: string}   // ref 是装时解析到的标签、分支或提交
  | {kind: "market"; market: string; url: string; sha256: string};  // t04
```

`OriginSchema` 是登记表与列表共用的 TypeBox 定义。列表项新字段叫 `origin`，不用 `source`（`PluginListItem.source` 已表示内置或第三方）。

来源写法 `parseSourceSpec(text, {exists})`，按次序取第一个命中的：本机存在的路径（文件夹，或 `.nbook.tgz` 文件）→ `github:o/r[@sel]`、`https://github.com/o/r[@sel]`、`o/r[@sel]` → `git+<url>[#ref]`、`ssh://…`、`git@host:path[#ref]`、以 `.git` 结尾的 https 地址 → t04 的市场写法（`<id>[@版本]`、`<市场>:<id>`）→ 认不出，`source-invalid`。`o/r` 与相对路径撞上时存在的路径优先，命令行另提示可写 `github:`。git 只放行 https、ssh 与显式的 `file://`（作者自测与测试用）。

### 3.4 求最新兼容版本：`backend/sources/select.ts`

每种来源交出候选 `Candidate = {version, engines, pluginVersions?, prerelease, fetch: FetchPlan}`，共用一个选择：去掉预发布（用户显式指定的除外）、去掉被封禁的（t04 传入判断）、留 `engineAccepts` 的，取 `compareVersions` 最大的为 `latest`；比它新但不兼容的最新一个记作 `newestIncompatible`（界面写“1.3.0 要求更新的 NeuroBook”）。有更新当且仅当 `latest` 比目标版本新；更旧或相等都不算（不提示降级）。全部不兼容时安装失败 `no-compatible-version`，详情写最新版本与它的范围。

### 3.5 下载、镜像与解包：`backend/sources/download.ts`、`backend/sources/archive.ts`

- `download(url, {fetch, mirrors, limit, sha256?, signal})`：先按镜像表替换前缀（最长前缀优先，只替换一次）；只发 https，http 只许回环与私网地址（测试与内网镜像）；重定向 `manual`，至多 5 跳，每跳重新经出口选路，不许从 https 跳到 http；边收边算 sha256、边数字节，超限中止；给了 `sha256` 时不符以 `checksum-mismatch` 失败，文件删掉。查询 30 秒截止，包至多 10 分钟，调用方中止即取消。上限：包 64 MiB（与上传同），包说明与查询应答 1 MiB。
- `unpackPackage(bytes, into)`：流式解压到纯 tar（至多 128 MiB），`new Bun.Archive(tar).files()` 取条目；每个路径必须以 `package/` 开头，去掉前缀后按上传的路径规则（`shared/plugin-upload.ts` 的 `uploadPathProblem`、`UploadPathSet`）与上限（`UPLOAD_LIMITS` 的文件数与单个文件）检查，任一不合格整包 `package-invalid`、不写任何文件；合格后写到 `into`。包里的符号链接被 `Bun.Archive` 丢掉，结果缺入口时由安装报 `entry-missing`（已知行为，写进 Spec）。
- 包说明与包对不上（id、版本、sha256、文件名）：`package-invalid`。

### 3.6 GitHub：`backend/sources/github.ts`

- 列候选：`GET https://api.github.com/repos/{o}/{r}/releases?per_page=30`（`Accept: application/vnd.github+json`），带上次的 `ETag`。跳过草稿；每个 Release 里恰好一个 `*.nbook.json` 与同名的 `*.nbook.tgz` 才算，多个或缺一个的跳过并在诊断里写原因（一个 Release 只放一个插件，写进作者文档）。包说明按需下载（从新到旧，找到第一个兼容的就停，至多 10 个），按 `(资产 id, updated_at)` 缓存在检查状态里，每天的检查不重复下载。
- 校验：包的 sha256 取资产 `digest`；没有 `digest`（老 Release）时用包说明里的；两者都有却不一致时 `package-invalid`。
- `@sel`：先找标签等于它或等于 `v` 加它的 Release，再找包说明版本等于它的；找不到 `source-not-found`。装上即固定（第 0 节第 3 条）。
- 404 `source-not-found`；403 或 429 且 `x-ratelimit-remaining: 0` 时 `rate-limited`，详情带恢复时刻；网络与选路失败 `source-unreachable`（详情带出口的码）。仓库改名的 301 照跟。

### 3.7 别的 git 服务：`backend/sources/git.ts`

- 每次调用 `git` 都带：`GIT_TERMINAL_PROMPT=0`、空的 `GIT_ASKPASS`，`-c protocol.allow=never` 加放行 https、ssh、file，`-c core.symlinks=false`，不带 `--recurse-submodules`；https 地址的代理按出口选的路写 `-c http.proxy=<地址>` 或空串（直连时同时清掉子进程环境里的代理变量）；ssh 不受出口管（已知限制）。`ls-remote` 2 分钟、`clone` 10 分钟截止，中止或超时结束子进程。找不到 `git` 时 `git-unavailable`，说明提示改用 GitHub 或插件包。
- 列候选：`git ls-remote --tags --refs <url>`，能当 semver 读的标签（去掉前缀 `v`）从新到旧；逐个 `git clone --depth 1 --branch <标签> --single-branch` 到临时目录，读构建产物的清单判兼容，至多试 5 个，结论按 `(url, 标签, 提交)` 缓存在检查状态里。
- 构建产物的位置：仓库根的 `package.json` 是构建好的清单（有 `entries`）就用根，否则用 `dist/`；都不是 `source-not-built`（“所选提交里没有构建产物”）。`#ref` 是分支或提交时直接克隆它，装上即固定；没有可用标签又没写 `#ref` 时 `source-not-found`。
- 来源记录的 `commit` 用 `git rev-parse HEAD` 的结果。

### 3.8 暂存与安装：`backend/uploads.ts`、`backend/inventory.ts`、`src/plugins/plugins/backend/`

- 上传暂存区扩成“安装源暂存区”：`PluginUploads` 加 `adopt(origin, fill: (dir, signal) => Promise<void>)`：占一个名额（与上传共用 8 个）、建目录、`fill` 完成后登记为可用并交回 id，失败删掉；暂存项记下服务端自己得出的 `origin`（不信页面传来的）。`stop()` 也取消进行中的 `fill`。
- `inventory.install(dir, {origin?})`、`inspect(dir, {origin?})`：缺省 `origin` 为 `{kind: "local", path: 源路径, file: false}`；提交时写 `origin`、算指纹、对显式版本写 `pinned`。被同 id 不同来源的安装取代时 `origin` 跟着换。
- `InstallPreview` 加：`publisher`、`displayName`、`repository`、`contributes`（3.1 的摘要）、`origin`、`modified`（目标版本目录的指纹与记录不符；记录为 null 时 false）、`repositoryChanged`（与已装版本清单的 `repository` 不同）。确认框据此画第 8 条的信息，信任一句改为“插件能访问你的全部作品和这台电脑”。
- 远程合同 `nbook.plugins/registry` 在 t02 之后再升一版，新方法：`stage({source})`（解析写法、选版本、下载、解包进暂存区，交回 `{upload, origin}`；`effect: "write"`）、`checkUpdates({})`（立即检查，交回检查结果）、`stageUpdate({id})`（对这个插件重新求最新兼容版本并暂存，没有更新时交回 `{upToDate: true}`）、`setPinned({id, pinned})`。之后仍用已有的 `inspect({upload})`、`install({upload})`。`list` 的每个第三方项加 `origin`、`pinned`、`update`（见 3.9）、`blocked`。
- 服务端：`nbook.plugins` 的服务端入口加依赖 `networkKey` 与 `settingsKey`，把 `network.fetchFor()` 与镜像表交给来源模块。
- 命令行：`src/cli/egress.ts` 读 `<状态根>/settings.json` 的 `nbook.network/proxyMode`、`proxyUrl` 与 `nbook.plugins/mirrors`（只读，读不懂按缺省），用 nb-host 的 `createEgress` 建出口；下载到系统临时目录（`mkdtemp`），装完删掉，不碰服务端的暂存区（它首次使用时会清空整个目录）。

### 3.9 检查更新、固定与一键更新：`backend/sources/updates.ts`、`src/plugins/plugins/backend/update-schedule.ts`

- 检查状态 `<状态根>/plugin-sources/updates.json`（缓存，不是接口；丢了就重查）：`checkedAt`，每个插件的 `for`（检查时的目标版本与来源）、`latest`、`newestIncompatible`、`error`（码与说明）、GitHub 的 `etag` 与包说明缓存、git 的标签结论。只有服务端写，原子替换。
- 时机：`autoCheck` 开着时，服务端就绪后、距上次检查满 24 小时才检查；运行中每小时看一次是否满 24 小时（睡眠唤醒后不会错过）。只查来源是 github、git（t04 加 market）且没固定、没在卸载中的插件；同一来源串行，不同插件之间至多 4 个并发。失败只记进状态与诊断，不打扰用户。
- `list` 的 `update`：`{latest, newestIncompatible, checkedAt, error}` 或 null；目标版本变了（装了新版、换了来源）就作废，等下次检查。
- 一键更新：`stageUpdate` 先重新求一次（目标可能已移动），按新的结论下载；预览里 `relation` 只会是 upgrade。界面按第 0 节第 4 条决定弹不弹框。本地改动只提示，不挡更新（第 7 条）。

### 3.10 插件页：`src/plugins/plugins/web/components/PluginsPage.vue` 及新组件

交互与可观察状态（外观走设计评审，先出静态稿）：

- 安装输入框收全部写法（占位文字给三种示例）；回车后：本地文件夹照旧 `inspect`；其余先 `stage`，期间按钮写“正在获取…”并可取消（取消时中止请求、删暂存），成功后同一个确认框。拖入单个 `.nbook.tgz` 时上传后服务端解包，再走预览。
- 确认框：发布者与显示名、来源一行（“GitHub acme/nbook-tts，Release v1.2.0”“git <地址> 标签 v1.2.0”“插件包 <文件名>”“文件夹 <路径>”）、代码仓库链接（新窗口打开，没有不占位）、贡献一行（“服务端代码、3 个 Agent 工具、1 个视图、2 个 Skill”）、信任一句、已有的升级与受阻说明；本地改动与代码仓库变了各一行警告色。
- 列表行：来源一行（次要文字色）；有更新时徽标“可更新到 1.3.0”与“更新”按钮；只有不兼容的新版本时次要文字写“1.3.0 要求更新的 NeuroBook”；固定的写“已固定”；检查失败的写原因。行的更多操作里有“固定在此版本”“取消固定”。
- 页面上方一行：上次检查的时间与“检查更新”按钮（进行中写“正在检查…”）；有两个以上可更新时多一个“全部更新”（逐个暂存、逐个安装，遇到要弹框的停在那一个）。
- 安装或更新成功后的“重启后生效”提示带 t02 的“立即重启”。
- 新增 `data-*`：输入框沿用 `data-plugin-path`；暂存中的按钮 `data-plugin-staging`；确认框里 `data-plugin-confirm-publisher`、`data-plugin-confirm-origin`、`data-plugin-confirm-repository`、`data-plugin-confirm-contributes`、`data-plugin-confirm-modified`；行上 `data-plugin-origin`（种类）、`data-plugin-update`（新版本）、`data-plugin-update-run`、`data-plugin-pinned`、`data-plugin-update-error`（码）；页面的 `data-plugins-check`、`data-plugins-checked-at`、`data-plugins-update-all`。

### 3.11 命令行：`src/cli/run.ts`、`src/cli/plugin.ts`

- `plugin install <来源> [--yes]`：来源按 3.3；非本地来源先打印确认的信息（与确认框同一组），执行命令即确认；降级、有受阻插件时仍要 `--yes`。`--json` 的结果对象加 `origin`。
- `plugin outdated`：立即检查（不写服务端的检查状态），列出每个可更新的插件、只有不兼容新版本的与检查失败的；`--json` 为 `{ok, plugins: [{id, installed, latest, newestIncompatible, error}]}`。
- `plugin update [id…] [--yes]`：不给 id 时更新全部可更新的；本地改动与受阻要 `--yes`。
- `plugin pin <id>`、`plugin unpin <id>`。

## 4. Spec 与文档改动

- 新建 `docs/specs/runtime/plugin-sources.md`（`runtime.plugin-sources`，planned）：插件包与包说明的格式、来源写法、来源记录的语义、求最新兼容版本、GitHub 与 git 的解析、下载与镜像与校验、解包规则、检查更新与固定与一键更新、本地改动提示、插件页与命令行的来源与更新显示、设置项 `nbook.plugins/mirrors` 与 `nbook.plugins/autoCheck`、失败码 `source-invalid`、`source-not-found`、`source-unreachable`、`rate-limited`、`no-compatible-version`、`package-invalid`、`checksum-mismatch`、`git-unavailable`、`git-failed`、`source-not-built`、`state-not-migrated`；验收场景见第 6 节。
- `runtime/plugin-install.md`：“明确不承诺”去掉市场、在线分发与签名，改链接两份新 Spec；术语“插件登记表”加 v2 的字段与含义；安装输入加“安装源暂存区里的下载与插件包”；输出 1 的不登记原因加 `blocked`；输出 2.2 确认界面的信息改成第 8 条那一组；输出 11 的暂存区改名并写下载的 `adopt`；兼容一节写 v1 到 v2 的迁移；远程合同版本；“路径：不接受 URL”删掉。
- `runtime/plugin-manifest.md`：输入表加 `repository`（可选，构建时规范成 https 地址）。
- `runtime/plugin-api.md` 的“作者工具”：加 `nbooke pack`。
- `runtime/cli.md`：子命令表加 `outdated`、`update`、`pin`、`unpin`，`install` 的参数改为来源；“不承诺”删“不支持 tarball”；失败码加 `state-not-migrated`；场景 7 加一例从假 GitHub 安装。
- `runtime/state-migrations.md`：输出加 0002 的条目（读到什么、写成什么、留下的数据、备份）；验收加 v1 登记表升级的场景。
- `network/egress.md`：目标里的对外请求加“插件来源与市场的查询与下载”。
- `docs/specs/README.md` 注册表加一行 `runtime.plugin-sources`；`plugin-install` 行的说明随改。
- 组件文档 `PluginsPage.md` 随界面改；`plugin-sdk/README.md` 的作者文档归 t05。

## 5. 切片

每片一个提交，自跑 `bun run test:affected` 与 `bun run typecheck`（改到 SDK 时加 `bun run build:sdk`）。

1. **插件包**（3.1）：包说明与贡献摘要、`nbooke pack`、清单的 `repository`。测试：`plugin-sdk/pack-plugin.test.ts` 打示例插件 → 解包 → `inventory.install` 成功；开发版本、缺入口、`files` 漏目录被拒；包说明的 sha256 与包一致。
2. **登记表 v2 与迁移 0002**（3.2）：schema、指纹、启动切换挪指纹、`blocked` 不登记、迁移与命令行的 `state-not-migrated`。测试：`0002-plugin-registry-v2.test.ts` 用本版本之前真实产出的 v1 登记表作夹具（照 `upgrade-fixtures.test.ts`），跑两遍字节不变、持锁、备份；`plugins.test.ts` 补指纹与 `blocked`。
3. **解包与本地插件包**（3.5 的解包、3.8 的暂存）：`archive.ts`、`adopt`、`inspect`/`install` 带 `origin`、预览的新字段、命令行与路径输入收 `.nbook.tgz`、上传单个插件包。测试：路径 `../`、绝对路径、保留名、撞名、超限、压缩炸弹各一例整包拒绝且不留文件。
4. **下载与 GitHub**（3.4、3.5 的下载、3.6）：来源写法、镜像、重定向、校验、GitHub 解析、`stage` 方法、`plugin install o/r`。测试用本机假 GitHub（`Bun.serve`，应答取自真实 API 的录制样本，经镜像表把 `https://api.github.com/` 与 `https://github.com/` 指到它），覆盖兼容选择、`@sel`、ETag 304、限额、digest 不符、重定向跳到 http 被拒。
5. **别的 git 服务**（3.7）：本机 `file://` 仓库带多个标签与构建产物；协议白名单（`ext::` 被拒）、没有构建产物、分支即固定、找不到 git（把 `PATH` 设空）。
6. **检查更新、固定与一键更新**（3.9、3.11）：检查状态、调度（注入时钟）、`checkUpdates`、`stageUpdate`、`setPinned`、本地改动、命令行 `outdated`、`update`、`pin`。
7. **插件页**（3.10）：设计评审定稿之后做；Lab 场景加“获取中”“确认框（GitHub 来源、有本地改动）”“有更新”“已固定”“检查失败”；`PluginsPage.dom.test.ts` 补交互；e2e。
8. **Spec 收口**：第 4 节的改动在各片里随实现写，这片只核对验收映射与晋升。

## 6. 验收映射

plugin-sources 的场景（新 Spec 里按这个编号写）：

| 场景 | 覆盖 |
|---|---|
| 1 打包：`nbooke pack` 的产物装得上、包说明与包一致；开发版本被拒 | `plugin-sdk/pack-plugin.test.ts` |
| 2 从 GitHub 安装：选最新兼容版本、确认信息、来源记录 | `sources/github.test.ts`、`e2e/plugin-sources.e2e.ts` |
| 3 指定版本与固定 | `sources/github.test.ts`、`updates.test.ts` |
| 4 校验失败与包不合格不留文件 | `sources/download.test.ts`、`sources/archive.test.ts` |
| 5 别的 git 服务：标签、分支、没有构建产物、没有 git | `sources/git.test.ts` |
| 6 每天一次与手动检查、固定的不查、失败不打扰 | `updates.test.ts`、`update-schedule.test.ts` |
| 7 一键更新：目标移动、本地改动提示、重启后生效 | `plugins.test.ts`、`e2e/plugin-sources.e2e.ts` |
| 8 离线插件包：命令行、路径、拖入 | `cli.test.ts`、`upload-route.test.ts`、`PluginsPage.dom.test.ts` |
| 9 镜像替换与只发 https | `sources/download.test.ts` |
| 10 命令行 `install`、`outdated`、`update`、`pin` 与 `state-not-migrated` | `src/cli/cli.test.ts`（真实进程） |

state-migrations 新场景（v1 登记表升级）→ `0002-plugin-registry-v2.test.ts`、`startup-process.test.ts`；plugin-install 的输出 1（`blocked`）、2.2（确认信息）→ `plugins.test.ts`、`PluginsPage.dom.test.ts`；plugin-manifest 的 `repository` → `build-plugin.test.ts`。

## 7. 验证

- 单测与真实进程：各片的测试文件；`bun test src/cli`。
- e2e（合入前跑一次）：新 `e2e/plugin-sources.e2e.ts`（假 GitHub 经镜像表接入：安装、重启后出现、发布新版本后“检查更新”标出、一键更新、固定）、`e2e/plugins.e2e.ts`（确认框与列表行改了）、`e2e/app-package.e2e.ts`（命令行从插件包安装）。三个文件，不需 `NB_E2E_WIDE`。开工前在起点上各跑一遍记基线。实施中只重跑改到的那个文件。
- 真实网络：在作者的一个公开示例仓库（t05 建）发 Release 后，在开发服务上手动 `nbook plugin install <它>` 与插件页安装各一次，另经一个真实镜像下载一次。不进 CI。
- 未验证边界：Windows 上调用 git 的代理与路径；ssh 的 git 地址（不受出口管）；GitHub 304 不计入限额（以文档为准，实施时手测一次）。

## 8. 测试分工

体量大，按全局规则主会话写业务代码与纯逻辑单测（选择、解析、解包、迁移、指纹），e2e 交 Sonnet 子代理在自己的 worktree 写：第一段在切片 4 之前写 `plugin-sources.e2e.ts` 的安装与假 GitHub 辅助（先失败），第二段在切片 7 之后写更新、固定与界面断言。子代理用 3.10 列的 `data-*`。

## 9. 不做与风险

不做：npm 来源（第 1 条有，本 Work 不排）；GitHub 令牌与私有仓库；git 子模块与 LFS；一个仓库或一个 Release 里多个插件；仓库子目录里的插件（git 只认根或 `dist/`）；安装目录设为只读（第 7 条只做检测）；自动更新（第 6 条）；签名校验（预留字段）；可复现的插件包。

风险：

- **GitHub 未登录限额 60 次每小时**：几十个 GitHub 来源的插件同时检查可能撞上。靠 ETag 的 304 与包说明缓存；撞上时记 `rate-limited`，第二天再查。由切片 4 的限额用例兜底（假端点按真实应答头回 403）。
- **镜像也代理 `api.github.com` 时 sha256 不再独立**：第 0 节第 5 条写明，界面说明。
- **`Bun.Archive` 的行为随 Bun 升级变化**（符号链接、路径）：路径检查不依赖它，自己按上传规则查；`archive.test.ts` 用真实 `Bun.Archive` 与手工构造的恶意 tar（含 `../`、绝对路径、符号链接）锁住。
- **暂存与上传共用 8 个名额**：下载慢时占着名额；与上传同样按最久未用淘汰可用项，进行中的不淘汰。
- **迁移与命令行**：第 0 节第 2 条若改选“命令行跑迁移”，切片 2 要多改 state-migrations 的触发规则与认领。
