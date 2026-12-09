# t03 实施计划：插件包、安装来源记录、GitHub 与 git 安装和更新

## 0. 已定的事

开发者 2026-12-08 答复“都按推荐走”：下面各条都按推荐做，备选不做。

先定义几个词：
- **插件包**：`nbooke pack` 打出的 `<id>-<版本>.nbook.zip`，是插件目录按 `files` 规则打成的 zip，根上就是清单。
- **包说明**：与插件包同时打出、文件名固定的 `nbook-plugin.json`，写着 id、版本、`engines.neurobook`、sha256 等；读它就能判断兼不兼容，不用下载整个包。
- **来源记录**：登记表里每个插件“从哪里装的”。
- **镜像**：一张地址前缀替换表。

格式在设计审查后改过，原因见第 1 节“审查后的修订”。

1. **GitHub 上没有 Release 的仓库。** GitHub 只认 Release 附件，插件包与包说明都要有，不读提交里的构建产物；想装提交里的构建产物写 `git+https://github.com/…`，走本机 git。作者必须发 Release，模板的发布流程在 t05 给。
2. **登记表的格式迁移与命令行。** 登记表加字段，升到 `nbook.plugins/v2`，按 [`runtime/state-migrations`](../../../../../docs/specs/runtime/state-migrations.md) 加迁移 0002，只在服务端启动时跑。登记表存在且还是 v1 时，`nbook plugin` 的子命令以 1 退出，码 `state-not-migrated`，提示“先运行一次 nbook start 或打开桌面版”；没有登记表的状态根照常可用，命令行直接写 v2。
3. **指定版本即固定。** `owner/repo@1.2.0`、`git+…#v1.2.0`，以及从分支或提交装上的插件，自动标为固定，不参与检查更新；插件页与命令行可以取消固定。不写版本的跟最新。
4. **一键更新要不要弹确认框。** 点“更新”后先下载并预览。来源记录与已装的完全相同、又没有要提醒的事，就直接装。要提醒的事有：
   - 重启后会受阻的插件；
   - 本地改动；
   - 代码仓库地址变了；
   - 来源变了；
   - 新版本新增了服务端代码或 Agent 工具。

   有其中任何一项就弹框，用的是安装那个确认框。
5. **镜像的形式。** 一张前缀替换表：设置项 `nbook.plugins/mirrors`，形状 `[{from, to}]`，只能在用户层设置。它对插件的一切下载与查询地址生效（含市场索引），重定向的每一跳也过一遍；不预置任何镜像。查询也走镜像时，sha256 只防传输损坏，不防镜像作恶；插件页的镜像说明写这一点。
6. **离线插件包放进本 Task。** 命令行与插件页的路径输入收 `.nbook.zip`；插件页拖入单个插件包，现在提示“先解压”，改为直接收。
7. **自动检查的开关。** 新设置项 `nbook.plugins/autoCheck`，缺省开，只能在用户层设置。关掉后只在用户点“检查更新”时联网，同 [`network.egress`](../../../../../docs/specs/network/egress.md) 的 `catalogAutoUpdate` 先例；t04 的市场刷新也看它。
8. **Spec 的拆法。** 新建 `runtime/plugin-sources.md`（插件包、来源、检查更新）与 `runtime/plugin-marketplace.md`（t04）；`plugin-install.md` 只管登记表、安装目录与确认。

## 1. Context

开发者 2026-12-08 要求能从 GitHub 安装插件、经 git 与官方站更新：[w00038 README](../../README.md) 第 14、16 到 18 条，以及 2026-10-30 的第 1、4 到 8 条。[ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 部分取代 ADR 0022 的“第一版不做在线分发”。现在只能从本地文件夹或拖入的文件夹安装（[`runtime.plugin-install`](../../../../../docs/specs/runtime/plugin-install.md)），更新要把安装再做一遍。

期望结果：
- 作者用 `nbooke pack` 打出插件包与包说明，挂到 GitHub Release。
- 用户在插件页或用 `nbook plugin install acme/nbook-tts` 安装；确认框列出发布者、来源、代码仓库与贡献。
- 应用开着时每天检查一次更新，有更新的插件标出来，可以一键更新；固定版本的不查。
- 更新时发现安装目录被改过，只提示一句。
- 安装、更新之后的“立即重启”用 [t02](../t02-restart-now/plan.md) 的按钮，本 Task 不另做。

本计划同时定 t04 要用的共同格式：插件包与包说明、登记表的来源记录、“按来源求最新兼容版本”的模型、下载与镜像。t04 的计划引用这里。封禁不进登记表：t04 在启动时按市场缓存里的封禁列表判断（见 t04 的计划），所以本 Task 不为它留字段。

约束：
- 完全信任不变（ADR 0022、ADR 0068 第 5 条）。
- 安装与更新都在下一次启动生效。
- 用户机器上不装依赖、不跑构建（第 14 条）。
- 对外请求都经网络出口（[`network.egress`](../../../../../docs/specs/network/egress.md)）。
- 界面只写到交互与可观察状态，静态稿另走设计评审（`design-review`）。

### 审查后的修订（2026-12-08）

依据三份证据：
- 设计审查 [`evidences/design-review-r1.txt`](evidences/design-review-r1.txt)，42 条，其中阻塞 2、应改 21；
- 独立设计 [`evidences/independent-design.txt`](evidences/independent-design.txt)；
- 实测 [`evidences/github-304-rate-limit.txt`](evidences/github-304-rate-limit.txt)。

主要改动：
- **GitHub 不走 REST API。** 未登录时 304 照样计入每小时 60 次的限额（实测），ETag 救不了。改为读 `releases.atom` 取最近 10 个 Release 的标签，再按固定文件名从 Release 下载地址取包说明。这两种地址都不计 API 限额（实测）。所以包说明的文件名固定为 `nbook-plugin.json`（来自独立设计）。
- **插件包从 tgz 改成 zip**（fflate，应用已依赖）。原因有四：
  - 同样内容打两次字节相同（实测），作者的 CI 能对出同一个 sha256；
  - 流式解压时先拿到文件名，才开始解压；
  - 不受 `Bun.Archive#files()` 两个毛病的影响：同一路径的两条会合并成一条（审查 10），链接条目被静默丢掉；
  - 包被当成 `Content-Encoding: gzip` 下发、校验对不上的问题也没有了（审查 13）。

  Windows 与 macOS 用户可以直接打开看。
- **封禁不进登记表**，由 t04 在启动时按市场缓存判断。审查 01、07、19、21 的四个问题都因为“只写一份标记、靠刷新清除”而起，改成每次启动按当下的缓存重算后，这些问题都不存在了。
- **迁移与命令行。** 只有登记表存在且为 v1 时才报 `state-not-migrated`（审查 02）。迁移写全字段（03），锁路径写死在迁移里，并用测试核对它与 `record.ts` 一致（04）。预留字段宽读窄写（07）。指纹复用 `directoryDigest`（05）。
- **git 子进程加固与限额**（审查 28 到 31）：
  - 显式设 `GIT_ALLOW_PROTOCOL`，清掉 `GIT_*` 配置变量；
  - 用 BatchMode 的 ssh，关掉凭据助手，跳过 LFS；
  - URL 前加 `--`；
  - 按提交安装时改用 `fetch`；
  - 克隆大小有上限；
  - 子进程交给 `owned-process` 管，整棵子进程树一起结束。

  对 git 来源，只看最新的那个 semver 标签，不再往回逐个克隆（来自独立设计）。
- **安全**（审查 11、15、16、17、18、34）：
  - 应答与索引里出现的地址只收 https，且主机不能是字面的回环或私网地址；
  - `repository` 只收 https；
  - 预览显示来源变了；
  - 新增服务端代码、新增 Agent 工具要提醒；
  - 镜像与自动检查两个设置项只在用户层。
- **其余**：
  - 打包与解包共用同一套路径与上限检查（审查 09）；
  - 解压一次只做一个（14）；
  - 检查与暂存单飞（35）；
  - 同版本只换来源时，内容一致就只改登记表（37）；
  - 打包文件改名为 `plugin-package.ts`，不与 SDK 的 `pack.ts` 混淆（39）；
  - 补全来源写法的几处边角（42）；
  - 验收映射补齐（41）。

## 2. 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 插件包的容器 | zip，用 `fflate`（应用已依赖）：打包用 `zipSync`，固定时间戳、条目按路径排序；解包用流式的 `Unzip`，先按文件名过滤再逐块解压、自己数字节 | tgz（`Bun.Archive`）：同路径条目合并、链接条目静默丢掉、不可复现，校验还会被 `Content-Encoding` 搅乱；`tar`、`tar-stream`：多一个依赖 |
| 解压上限 | 解压时逐块数实际字节（不信 zip 里写的大小），超过单个文件或总量的上限就中止 | `unzipSync`：没有上限，压缩炸弹会先占满内存 |
| sha256 | `node:crypto` 的 `createHash`，边下载边算 | 下完再算：大包要读两遍 |
| semver | 已有的 `semver`（`shared/versions.ts` 的 `compareVersions`、`engineAccepts`） | `Bun.semver`：同文件注释写了它把写错的范围当成匹配一切 |
| GitHub 取候选 | `https://github.com/o/r/releases.atom`，用 `fast-xml-parser`（应用已依赖）解析；包说明从 `releases/download/<标签>/nbook-plugin.json` 取 | REST API：未登录时每小时 60 次，304 也计数（实测）；解析 HTML 页面：太脆弱 |
| git | 本机 `git` 命令（第 14 条），经 `@notnotype/owned-process` 起子进程（POSIX 进程组、Windows Job Object，整棵子进程树一起结束） | `isomorphic-git`：不支持 ssh，而且第 14 条已定调用本机 git；裸 `Bun.spawn`：只结束 git 本身，留下 `git-remote-https` 孤儿 |
| HTTP | 网络出口的 `fetchFor()`，重定向手动跟，每一跳重新过镜像表、重新选路 | 直接 `fetch`：绕过代理设置 |
| 写文件时的跨进程互斥 | 已有的 `@notnotype/nb-file-lock`（`holdLock`、`replaceLocked`） | 新写锁 |
| 目录指纹 | 已有的 `version-dir.ts` 的 `directoryDigest` | 新写一个口径不同的指纹函数 |

已实测（本机 Bun 1.4.4，2026-12-08）：
- `fflate` 用固定 `mtime` 打包，两次结果字节相同；`Unzip` 先交出文件名与写在包里的大小，`start()` 之后才逐块解压，`../x` 原样交出、不替你拦。
- `releases.atom` 有最近 10 个条目，标题是标签名，含预发布，没有附件列表；Release 下载地址 302 到 `release-assets.githubusercontent.com`。这两种都不计 API 限额。

## 3. 关键设计

### 3.1 插件包与包说明

涉及文件：`src/plugin-platform/shared/package-format.ts`、`plugin-sdk/plugin-package.ts`、`plugin-sdk/cli.ts`。

**`nbooke pack [构建目录，缺省 ./dist] [--out <目录>，缺省 ./release]`**

1. 核对构建目录，规则与安装相同，复用这几个函数：
   - `backend/version-dir.ts` 的 `installedManifest`、`missingEntries`；
   - `backend/catalogs.ts` 的 `catalogProblemsIn`；
   - `backend/copy.ts` 的 `collectCopyRange`。
2. 对复制范围跑解包时同一套路径与上限检查：`shared/plugin-upload.ts` 的 `UploadPathSet`、`UPLOAD_LIMITS`。这一步做成共用函数 `checkPackageRange`，打包、解包与 `inventory.prepare` 都调用它。
3. 拒绝带构建元数据的版本号，也就是含 `+` 的，包括 `+dev.` 开发版本：开发构建不发布，而且 GitHub 会改写附件名里的 `+`。
4. 发布者是 `my`、`example`、`local` 时给警告（t05 的 3.7）。
5. 把复制范围的文件打进 `<id>-<版本>.nbook.zip`：根上就是清单，时间戳固定为 1980-01-01，条目按路径排序。
6. 写出 `nbook-plugin.json`。
7. 把刚打好的包解到临时目录，再跑一次 `inspect`，确认这个包装得上。
8. 打印包的 sha256。

失败码同 `nbooke build` 的退出码约定。

**包说明**

`schema: "nbook.plugin-package/v1"`，字段有：
- `id`、`version`、`engines`（`{neurobook}`）、可选的 `pluginVersions`；
- `displayName`、`description`、`license`、`repository`；
- `contributes`：贡献摘要；
- `file`：包的文件名；
- `size`、`sha256`（十六进制小写）；
- `extra`：预留对象，以后放签名、发布者认证等，客户端原样保存、不解释。

读取宽容：不认识的字段忽略。t04 的索引里，每个版本就是它去掉 `file`、加上 `url`，用同一个 TypeBox 定义。

**贡献摘要 `summarizeContributions(manifest)`**

- `serverCode`：有 `server` 或 `project` 位置的入口；
- `browserCode`；
- 按贡献点计数：`agentTools`（`agent.tools`）、`views`（`workbench.views`）、`skills`（`agent.skills`）、`profiles`（`agent.profiles`）。入口下的贡献与顶层的贡献都算。

包说明、安装预览、更新时“新增了什么”的比较，以及 t04 的市场列表，都用这一个函数。

**清单加 `repository`**

- 构建预设（`build/build-plugin.ts`）读作者 `package.json` 的 `repository`，接受 npm 的几种写法（字符串、`github:o/r`、`{type, url}`），规范成 https 地址写进清单。
- nb-runtime 的 `plugin-manifest/build.ts` 的 `ManifestSource` 与清单校验各加一个可选字段：只收至多 512 字符的 https URL，不合格的当没写，不让安装失败。
- 界面显示时链接带 `target=_blank rel="noopener noreferrer"`，文字是主机名加路径。

### 3.2 登记表 v2 与迁移 0002

涉及文件：`backend/record.ts`、`src/server/state-migrations/`。

登记表升到 `nbook.plugins/v2`（`plugin-platform-profile.ts` 的 `registrySchema`）。每一项在原来四个字段之外加：

```ts
origin: Origin;                     // 目标版本（pendingVersion ?? version）的来源，见 3.3
pinned: boolean;                    // 固定版本：不参与检查更新
contentHash: string | null;         // version 目录的 directoryDigest；迁移来的为 null
pendingContentHash: string | null;  // pendingVersion 目录的 directoryDigest
extra: unknown;                     // 预留；读时任何值都收，写时原样带回，新写的为 null
```

- **不变量**：`pendingContentHash` 与 `pendingVersion` 要么同为空，要么同不为空。启动时切换版本（`startup.ts` 的 `applyPending`）把它挪进 `contentHash`。
- **来源只记目标版本的**：从 GitHub 装了 1.0，再从文件夹装 1.1，之后按本地处理，不再查更新。
- **指纹**：在 `inventory.ts` 的 `commit` 里对准备目录算（改名之前），所以记下的是复制范围的真实内容。
- **迁移 `0002-plugin-registry-origin`**：
  - 不 import 插件平台代码，只依赖 Node 文件系统与 `nb-file-lock`（state-migrations 的实现合同）。
  - 自己写死锁路径 `<状态根>/plugins/.plugins.json.lock` 与 `holdLock`，用测试核对它与 `record.ts` 的 `LOCK_NAME` 一致。
  - 拿不到锁（命令行正在写）时多等，至多 30 秒，再按 `io-failed` 失败。
  - 读到 `nbook.plugins/v1` 时，先备份原件到 `migration-backups/0002-plugin-registry-origin/plugins.json`。备份用 `wx` 写；文件已存在、内容又与原件相同就跳过，内容不同就失败，不覆盖。
  - 每项补 `origin: {kind: "local", path: null, file: false}`、`pinned: false`、两个指纹 `null`、`extra: null`，然后原子替换。
  - 没有登记表的、已经是 v2 的，什么都不改。认不出的形状记进“留下的数据”，说明写清要改成什么样。
  - 旧值写死在迁移里，钉住旧格式。
- **命令行**：在 `src/cli/plugin.ts` 的 `inventoryFor` 之前读登记表的 `schema`：
  - 是 v1 时失败，码 `state-not-migrated`；
  - 账本是 `newer` 时沿用 `start` 的码与说明；
  - 没有登记表时照常，写入时直接写 v2。
- **已知限制**：全局装着的旧 `nbook` 读到 v2 登记表时报 `registry-failed`，写进 Spec 的“边界与兼容”和发布说明。

### 3.3 来源记录与来源写法

涉及文件：`shared/origin.ts`、`backend/sources/spec.ts`。

```ts
type Origin =
  | {kind: "local"; path: string | null; file: boolean}        // 文件夹或插件包；拖入的为 null
  | {kind: "github"; repo: string; tag: string; sha256: string}
  | {kind: "git"; url: string; ref: string; commit: string}    // ref 是装时解析到的标签、分支或提交
  | {kind: "market"; market: string; sha256: string};          // t04；market 是索引地址
```

`OriginSchema` 是登记表与列表共用的 TypeBox 定义，读时宽容：认不出的 `kind` 按本地处理，不让整表作废。列表项的新字段叫 `origin`，不叫 `source`，因为 `PluginListItem.source` 已经表示内置或第三方。

**来源写法 `parseSourceSpec(text, {exists})`**，按下面的次序取第一个命中的：
1. 盘符或绝对路径、本机存在的相对路径：文件夹，或 `.nbook.zip` 文件。路径不存在、又是盘符或绝对路径写法时，直接报“找不到路径”。
2. GitHub：`github:o/r[@sel]`、`https://github.com/o/r[@sel]`、`o/r[@sel]`。用户常粘贴的页面地址也认：`https://github.com/o/r/releases/tag/<t>` 等于 `@<t>`；`…/tree/<x>` 提示“GitHub 只认 Release，要装某个分支请写 git+https://github.com/o/r#<x>”。
3. git：`git+<url>[#ref]`、`ssh://…`、`git@host:path[#ref]`、以 `.git` 结尾的 https 地址。
4. t04 的市场写法：`<id>[@版本]`、`<市场>:<id>`。
5. 认不出：`source-invalid`。

补充规则：
- `o/r` 与相对路径撞上时，存在的路径优先，命令行另提示可以写 `github:`。
- git 只放行 https、ssh，以及显式写出的 `git+file://`（作者自测与测试用）。
- URL 或 scp 写法里的主机以 `-` 开头时拒绝。

### 3.4 求最新兼容版本

涉及文件：`backend/sources/select.ts`。

每种来源交出候选 `Candidate = {version, engines, pluginVersions?, fetch: FetchPlan}`，然后共用同一个选择 `pickVersion(candidates, {current, exclude?})`：
1. 去掉预发布，用户显式指定的除外。
2. 去掉 `exclude` 判为排除的；t04 用它传入封禁判断。
3. 留下 `engineAccepts` 的，取 `compareVersions` 最大的一个作为 `latest`。
4. 比它新、但不兼容的最新一个，记作 `newestIncompatible`；界面写“1.3.0 要求更新的 NeuroBook”。

判定规则：
- 有更新，当且仅当 `latest` 比目标版本新；更旧或相等都不算（不提示降级）。
- 全部不兼容时，安装失败 `no-compatible-version`，详情写最新版本与它的范围。
- 选择只看包说明里的版本，不看 Release 或标签的先后。

### 3.5 下载、镜像与解包

涉及文件：`backend/sources/download.ts`、`backend/sources/archive.ts`。

**`download(url, {fetch, mirrors, limit, sha256?, signal, trust})`**

- 镜像：先按镜像表替换前缀，最长前缀优先。重定向的每一跳也过一遍镜像表；同一次下载里，每个前缀至多替换一次。
- 协议与主机，看 `trust`：
  - `"user"`：用户亲手输入的地址，包括命令行参数、插件页输入框与镜像表的 `to`。只发 https；http 只许回环与私网地址，供测试与内网镜像用。
  - `"remote"`：来自应答、索引或 Atom 的地址。只发 https，且主机不能是字面的回环或私网地址。

  测试经环境变量 `NBOOK_PLUGIN_SOURCES_TEST=1` 放宽为 `"user"` 的规则，同 `NBOOK_NETWORK_TEST_URL` 的先例。
- 重定向：设成 `manual`，至多跟 5 跳，每跳重新经出口选路；从 https 跳到 http 不许。
- 校验与上限：边收边算 sha256、边数字节，超过上限就中止。sha256 按 `fetch` 交出的字节算，也就是传输层解码之后的字节；不符时以 `checksum-mismatch` 失败，文件删掉。应答带 `Content-Encoding` 而校验不符时，说明里写出来。
- 截止：查询 30 秒，下载包至多 10 分钟；调用方中止就取消。
- 上限：包 64 MiB，包说明与查询应答 1 MiB。

**`unpackPackage(bytes, into)`**

- 用 `fflate` 的 `Unzip` 流式解压。每个条目的文件名先过 `checkPackageRange`，即上传的路径规则与 `UPLOAD_LIMITS` 的文件数；名字不合格的不解压。解压时数实际字节，单个文件与总量超过上限就中止。
- 目录条目跳过。不是“存储”或“deflate”的压缩方式、加密条目、损坏的包，都按 `package-invalid`。
- 任一条目不合格，整包 `package-invalid`，不写任何文件；全部合格后才写到 `into`。
- 解压与落盘在进程里一次只做一个，其余排队。
- 包说明与包对不上（id、版本、sha256、文件名）时也是 `package-invalid`。

### 3.6 GitHub

涉及文件：`backend/sources/github.ts`。

**列候选**

1. `GET https://github.com/{o}/{r}/releases.atom`，带上次的 `ETag`。从条目的链接 `/releases/tag/<标签>` 取标签，至多 10 个，按 Atom 的先后。
2. 每个标签取 `https://github.com/{o}/{r}/releases/download/<标签>/nbook-plugin.json`，从新到旧取，找到第一个兼容的稳定版就停。
3. 包说明按 `(仓库, 标签)` 缓存在检查状态里：Release 发出后不应再改动，所以每天的检查只为新出现的标签发请求。
4. 包的地址是 `releases/download/<标签>/<file>`。

**特殊情况**

- 没有包说明的标签（404）跳过。10 个里一个都没有时报 `source-not-found`，说明写“这个仓库的 Release 里没有 nbook-plugin.json”，并提示可以改用 `git+https`。
- 已知限制：只看最近 10 个 Release。
- `@sel`：先试标签 `<sel>`，再试 `v<sel>`，取到的包说明的版本必须等于 `sel` 或去掉 `v` 的 `sel`。都没有就 `source-not-found`。装上即固定（第 0 节第 3 条）。

**校验与失败**

- sha256 取包说明里的；包说明与包来自同一个 Release，所以只防传输损坏，与 ADR 0068 第 4 条一致。
- 仓库不存在（Atom 404）：`source-not-found`。
- 429 或 403 带 `Retry-After`：`rate-limited`，详情带恢复时刻。
- 网络与选路失败：`source-unreachable`，详情带出口的码。
- 仓库改名的 301 照跟，按上面的重定向规则。

### 3.7 别的 git 服务

涉及文件：`backend/sources/git.ts`。

**每次调用 git 都带的设置**

- 子进程经 `owned-process` 起，中止或超时时整棵子进程树一起结束。
- 参数里 URL 前面加 `--`。
- 环境变量：
  - `GIT_ALLOW_PROTOCOL` 设成这次用户写的那一种协议（`https`、`ssh` 或 `file`）；
  - `GIT_TERMINAL_PROMPT=0`、`GCM_INTERACTIVE=never`；
  - `GIT_SSH_COMMAND="ssh -o BatchMode=yes"`，保留用户 `~/.ssh/config` 里的配置；
  - `GIT_LFS_SKIP_SMUDGE=1`、`GIT_CONFIG_NOSYSTEM=1`；
  - 删掉继承来的 `GIT_CONFIG_*`、`GIT_SSH`、`GIT_PROXY_COMMAND`、`GIT_ASKPASS`、`GIT_DIR`、`GIT_WORK_TREE`。
- `-c` 选项：`credential.helper=`、`core.hooksPath=<空目录>`、`core.symlinks=false`、`filter.lfs.smudge=`、`filter.lfs.process=`、`filter.lfs.required=false`、`transfer.fsckObjects=true`。
- 不带 `--recurse-submodules`。
- https 地址先经镜像改写；代理按出口选的路写 `-c http.proxy=<地址>`，直连时写空串，同时清掉子进程环境里的代理变量。
- ssh 不受出口管（已知限制）。
- 截止：`ls-remote` 2 分钟，取代码 10 分钟。
- 克隆中每秒数一次临时目录的大小，超过 128 MiB 就结束。
- 找不到 `git` 时报 `git-unavailable`，说明提示改用 GitHub 或插件包。

**列候选**

- 用 `git ls-remote --tags --refs -- <url>`，一次往返，不克隆。去掉前缀 `v` 后是规范 semver 的标签才算候选。
- 只克隆最新的那个：`git clone --depth 1 --branch <标签> --single-branch --no-tags -- <url>`，克隆到临时目录。
- 读到的清单不兼容时：检查更新记 `newestIncompatible`；安装报 `no-compatible-version`，提示可以写 `#<旧标签>`。不往回逐个克隆。
- 结论按 `(url, 标签, 提交)` 缓存。

**`#ref`**

- 标签：直接克隆它。
- 分支：克隆这个分支。
- 40 位提交：`git init`，然后 `git fetch --depth 1 origin <提交>`，再 `git checkout FETCH_HEAD`。服务不允许按提交取时报 `git-failed`。
- 分支与提交装上即固定。取消固定后改为跟踪最新的 semver 标签，取消固定的确认里写这一点。

**构建产物的位置**

- 仓库根的 `package.json` 是构建好的清单（有 `entries`），就用根，否则用 `dist/`。
- 都不是：`source-not-built`，说明“所选提交里没有构建产物”。
- 没有可用标签、又没写 `#ref`：`source-not-found`。

来源记录的 `commit` 取 `git rev-parse HEAD` 的结果。克隆出的目录同样要过 `checkPackageRange`（见 3.8）。

### 3.8 暂存与安装

涉及文件：`backend/uploads.ts`、`backend/inventory.ts`、`src/plugins/plugins/backend/`。

**暂存区**

上传暂存区扩成“安装源暂存区”，`PluginUploads` 加 `adopt(origin, fill: (dir, signal) => Promise<void>)`：
1. 先等 `ensureCleared`，免得第一次暂存的目录被“首次使用时清空”清掉。
2. 占一个名额，与上传共用 8 个。
3. 建目录，调 `fill`；完成后登记为可用并交回 id，失败就删掉。
4. 暂存项记下服务端自己得出的 `origin`，不信页面传来的。

`stop()` 也取消进行中的 `fill`。

**安装**

- `inventory.install(dir, {origin?})`、`inspect(dir, {origin?})`：
  - `origin` 缺省为 `{kind: "local", path: 源路径, file: false}`；
  - 提交时写 `origin`、算指纹，对显式指定的版本写 `pinned`；
  - 被同 id、不同来源的安装取代时，`origin` 跟着换。
- `inventory.prepare` 对复制范围跑 `checkPackageRange`。对所有来源一致，本地文件夹也受这个上限管。
- **同版本只换来源**：版本相同、来源不同时，比较暂存内容与已装目录的 `directoryDigest`。相同就只改登记表的 `origin` 与 `pinned`，预览的关系是 `same-content`；不同仍是 `already-installed`。

**安装预览 `InstallPreview` 加的字段**

| 字段 | 含义 |
|---|---|
| `publisher` | 清单的发布者段 |
| `displayName` | |
| `repository` | |
| `contributes` | 3.1 的贡献摘要 |
| `origin` | 这次的来源 |
| `originFrom` | 已装的来源 |
| `modified` | 被替换的已装目录（`pendingVersion ?? version`）当前的 `directoryDigest` 与登记的指纹不符；登记的是 null 时为 false |
| `repositoryChanged` | 代码仓库地址变了 |
| `addedContributions` | 比已装版本新增了服务端代码、或新增了 Agent 工具 |

确认框据此画第 8 条的那组信息，信任一句改为“插件能访问你的全部作品和这台电脑”。来源变了、本地改动、新增服务端代码或 Agent 工具，各占一行警告。

**远程合同 `nbook.plugins/registry` 升到版本 8**

新方法都与 `install` 一样是 `effect: "write"`，走同一道检查：

| 方法 | 做什么 |
|---|---|
| `stage({source})` | 解析写法、选版本、下载、解包进暂存区，交回 `{upload, origin}` |
| `checkUpdates({})` | 立即检查，交回检查结果 |
| `stageUpdate({id})` | 对这个插件重新求最新兼容版本并暂存；没有更新时交回 `{upToDate: true}` |
| `setPinned({id, pinned})` | 固定或取消固定 |

之后仍用已有的 `inspect({upload})`、`install({upload})`。`list` 的每个第三方项加 `origin`、`pinned`、`update`（见 3.9）。t04 再升到 9。

**接线**

- 服务端：`nbook.plugins` 的服务端入口加依赖 `networkKey` 与 `settingsKey`，把 `network.fetchFor()` 与镜像表交给来源模块。
- 命令行：`src/cli/egress.ts` 只读 `<状态根>/settings.json`（用户层），取 `nbook.network/proxyMode`、`proxyUrl` 与 `nbook.plugins/mirrors`，用与服务端同一份 schema 校验，读不懂的按缺省；再用 nb-host 的 `createEgress` 建出口。下载到系统临时目录（`mkdtemp`），装完就删，不碰服务端的暂存区。

### 3.9 检查更新、固定与一键更新

涉及文件：`backend/sources/updates.ts`、`src/plugins/plugins/backend/update-schedule.ts`。

**检查状态** `<状态根>/plugin-sources/updates.json`

这是缓存，不是接口，丢了就重查。内容：
- `checkedAt`；
- 每个插件的 `for`（检查时的目标版本与来源）、`latest`、`newestIncompatible`、`error`（码与说明）；
- 每个仓库的 Atom `etag` 与包说明缓存；
- git 的标签结论。

只有服务端写，原子替换。命令行只读它当缓存，不写。

**时机**

- `autoCheck` 开着时，服务端就绪 60 秒后，距上次检查满 24 小时才检查。
- 运行中每小时看一次是否满 24 小时，所以睡眠唤醒后不会错过。
- 时钟注入，测试可以手动推进。

**范围**

- 只查来源是 github、git（t04 加 market）、没有固定、不在卸载中的插件。
- 按来源去重：同一个仓库只取一次 Atom。
- 不同来源之间至多 4 个并发。
- 同一主机遇到 `rate-limited` 时，这一轮对它立即停止，记下恢复时刻。
- 失败只记进状态与诊断，不打扰用户。

**收尾与单飞**

- 调度器、手动检查、`stageUpdate` 与 `stage` 共用服务端的一个 `AbortSignal`，`stop()` 取消它并等收尾。
- 检查是单飞的：进行中再请求，复用同一个 Promise。
- 手动“检查更新”至少间隔 1 分钟，间隔内再点直接交回上次的结果。

**`list` 的 `update` 字段**

`{latest, newestIncompatible, checkedAt, error}` 或 null。目标版本变了（装了新版、换了来源）就作废，等下次检查。

**一键更新**

`stageUpdate` 先重新求一次（目标可能已经移动），按新的结论下载；预览里的 `relation` 只会是 upgrade。界面按第 0 节第 4 条决定弹不弹框。本地改动只提示，不挡更新（第 7 条）。

### 3.10 设置项

涉及文件：`src/plugins/plugins/shared/settings.ts`、`backend/plugin.ts`。

- 声明 `nbook.plugins/mirrors`（`[{from, to}]`）与 `nbook.plugins/autoCheck`，都是 `layers: ["user"]`。
- `mirrors` 的规则：
  - 至多 20 条；
  - `from` 与 `to` 各至多 512 字符；
  - `to` 只收 https，或回环、私网地址的 http；
  - 不合格的项忽略，并记一条诊断。
- 编辑入口用设置窗口的通用表单。表单不支持对象数组时，改为插件页的“下载镜像”一节，在切片 4 里定，不另做设计评审。

### 3.11 插件页

涉及文件：`src/plugins/plugins/web/components/PluginsPage.vue` 及新组件。

交互与可观察状态如下；外观走设计评审，先出静态稿。

**安装输入框**

- 收全部写法，占位文字给三种示例。
- 回车后，本地文件夹照旧走 `inspect`；其余先 `stage`。暂存期间按钮写“正在获取…”，可以取消，取消时中止请求、删掉暂存。成功后进入同一个确认框。
- 拖入单个 `.nbook.zip`：上传后服务端解包，再走预览。判据是这次上传只有一个顶层文件、扩展名是 `.nbook.zip`。上传的单个文件上限是 32 MiB，更大的包请用命令行或输入路径（已知限制）。

**确认框**

- 发布者与显示名。
- 来源一行，例如：
  - “GitHub acme/nbook-tts，Release v1.2.0”
  - “git <地址> 标签 v1.2.0”
  - “插件包 <文件名>”
  - “文件夹 <路径>”
- 代码仓库链接：新窗口打开，显示主机名；没有时不占位。
- 贡献一行，例如“服务端代码、3 个 Agent 工具、1 个视图、2 个 Skill”。
- 信任一句。
- 已有的升级与受阻说明。
- 来源变了、本地改动、代码仓库变了、新增了服务端代码或 Agent 工具，各占一行警告色。

**列表行**

- 来源一行，用次要文字色。
- 有更新时显示徽标“可更新到 1.3.0”和“更新”按钮。
- 只有不兼容的新版本时，次要文字写“1.3.0 要求更新的 NeuroBook”。
- 固定的写“已固定”；检查失败的写原因。
- 行的更多操作里有“固定在此版本”“取消固定”。

**页面上方一行**

- 上次检查的时间，以及“检查更新”按钮，进行中写“正在检查…”。
- 有两个以上可更新时，多一个“全部更新”：逐个暂存、逐个安装，遇到要弹框的就停在那一个。

**其它**

- 安装或更新成功后，“重启后生效”的提示带 t02 的“立即重启”。
- 新增的 `data-*`：
  - 输入框沿用 `data-plugin-path`；暂存中的按钮 `data-plugin-staging`。
  - 确认框里：`data-plugin-confirm-publisher`、`data-plugin-confirm-origin`、`data-plugin-confirm-repository`、`data-plugin-confirm-contributes`、`data-plugin-confirm-modified`、`data-plugin-confirm-origin-changed`、`data-plugin-confirm-added`。
  - 列表行上：`data-plugin-origin`（来源种类）、`data-plugin-update`（新版本）、`data-plugin-update-run`、`data-plugin-pinned`、`data-plugin-update-error`（失败码）。
  - 页面上：`data-plugins-check`、`data-plugins-checked-at`、`data-plugins-update-all`。

### 3.12 命令行

涉及文件：`src/cli/run.ts`、`src/cli/plugin.ts`。

- `plugin install <来源> [--yes]`：来源的写法见 3.3。非本地来源先打印确认的信息，与确认框同一组，执行命令就算确认。降级、有受阻插件、来源变了、新增服务端代码或 Agent 工具时，仍要 `--yes`。`--json` 的结果对象加 `origin`。
- `plugin outdated`：立即检查，读服务端的检查状态当缓存，但不写它；列出每个可更新的插件、只有不兼容新版本的，以及检查失败的。`--json` 时输出 `{ok, plugins: [{id, installed, latest, newestIncompatible, error}]}`。
- `plugin update [id…] [--yes]`：不给 id 时更新全部可更新的；有要提醒的事（第 0 节第 4 条）时要 `--yes`。
- `plugin pin <id>`、`plugin unpin <id>`。

## 4. Spec 与文档改动

- **新建 `docs/specs/runtime/plugin-sources.md`**（`runtime.plugin-sources`，planned），内容：
  - 插件包与包说明的格式；
  - 来源写法、来源记录的语义、求最新兼容版本；
  - GitHub（Atom 与包说明）与 git 的解析，git 子进程的约束；
  - 下载、镜像与校验，地址的信任分级，解包规则与上限；
  - 检查更新、固定与一键更新，本地改动与“要提醒的事”；
  - 插件页与命令行的来源与更新显示；
  - 设置项 `nbook.plugins/mirrors` 与 `nbook.plugins/autoCheck`（只在用户层）；
  - 失败码 `source-invalid`、`source-not-found`、`source-unreachable`、`rate-limited`、`no-compatible-version`、`package-invalid`、`checksum-mismatch`、`git-unavailable`、`git-failed`、`source-not-built`、`state-not-migrated`；
  - 已知限制：只看最近 10 个 Release；git 只看最新标签；ssh 不经出口；上传单个包的上限是 32 MiB；旧版 `nbook` 读不了 v2 登记表；
  - 验收场景见第 6 节。
- **`runtime/plugin-install.md`**：
  - “明确不承诺”去掉市场、在线分发与签名，改为链接两份新 Spec；
  - 术语“插件登记表”加 v2 的字段与含义；
  - 安装输入加“安装源暂存区里的下载与插件包”；
  - 输出 2.2 确认界面的信息改成第 8 条那一组，加“来源变了”和“新增的贡献”；
  - 输出 11 的暂存区改名，并写下载的 `adopt`；
  - 加“同版本只换来源”；
  - 复制范围受 `checkPackageRange` 的上限管；
  - 兼容一节写 v1 到 v2 的迁移；
  - 远程合同版本 8；
  - 删掉“路径：不接受 URL”。
- **`runtime/plugin-manifest.md`**：输入表加 `repository`（可选，只收 https，构建时规范）。
- **`runtime/plugin-api.md` 的“作者工具”**：加 `nbooke pack`。
- **`runtime/cli.md`**：
  - 子命令表加 `outdated`、`update`、`pin`、`unpin`，`install` 的参数改为来源；
  - “不承诺”里删掉“不支持 tarball”；
  - 失败码加 `state-not-migrated`；
  - 场景 7 加一例从假 GitHub 安装。
- **`runtime/state-migrations.md`**：输出加 0002 的条目（读到什么、写成什么、留下的数据、备份、锁）；验收加 v1 登记表升级的场景。
- **`network/egress.md`**：目标里的对外请求加“插件来源与市场的查询与下载”，以及插件镜像表。
- **`docs/specs/README.md`**：注册表加一行 `runtime.plugin-sources`，`plugin-install` 那一行的说明随着改。
- **组件文档 `PluginsPage.md`**：随界面改。`plugin-sdk/README.md` 的作者文档归 t05。

## 5. 切片

每片一个提交，自己跑 `bun run test:affected` 与 `bun run typecheck`；改到 SDK 时加跑 `bun run build:sdk`。

1. **插件包**（3.1）
   - 内容：包说明与贡献摘要、`checkPackageRange`、`nbooke pack`（含自检）、清单的 `repository`。
   - 测试：`plugin-sdk/plugin-package.test.ts`：
     - 打示例插件，解包后 `inventory.install` 成功；
     - 两次打包 sha256 相同；
     - 开发版本、带 `+` 的版本、缺入口、`files` 漏目录、超限、Windows 保留名都被拒；
     - 包说明的 sha256 与包一致。
2. **登记表 v2 与迁移 0002**（3.2）
   - 内容：schema、指纹、启动切换时挪指纹、迁移、命令行的 `state-not-migrated`。
   - 测试：`0002-plugin-registry-origin.test.ts`：
     - 用本版本之前真实产出的 v1 登记表作夹具，照 `upgrade-fixtures.test.ts` 的做法；
     - 迁移产物用 `readRecord` 读回；
     - 跑两遍字节不变；
     - 持锁时与命令行安装并发；
     - 备份已存在时重跑；
     - 锁路径与 `record.ts` 一致。
   - 命令行反例：没有登记表、状态根不存在时照常可用。
   - 另给 `scripts/smoke-server.ts` 的升级夹具加一份带 v1 登记表与已装插件的状态根。
3. **解包与本地插件包**（3.5 的解包、3.8 的暂存与安装）
   - 内容：`archive.ts`、`adopt`、带 `origin` 的 `inspect`/`install`、预览的新字段、同版本换来源、命令行与路径输入收 `.nbook.zip`、上传单个插件包。
   - 测试：每种恶意包各一例，都要整包拒绝且不留文件：路径 `../`、绝对路径、保留名、大小写撞名、超限、压缩炸弹（写在包里的大小说谎）、加密条目、损坏的包。
4. **下载、GitHub 与设置项**（3.4、3.5 的下载、3.6、3.10）
   - 内容：来源写法、镜像、地址的信任分级、重定向、校验、GitHub 解析、`stage` 方法、`plugin install o/r`、两个设置项。
   - 测试用本机假 GitHub：`Bun.serve` 出 Atom 与 Release 下载；Atom 应答取自真实 `releases.atom` 的录制样本；经镜像表把 `https://github.com/` 指到它。覆盖：
     - 兼容选择、`@sel`、页面地址；
     - Atom 的 ETag 304、429；
     - sha256 不符；
     - 重定向跳到 http 被拒；
     - 索引类地址指向私网被拒；
     - 镜像表只在用户层生效。
5. **别的 git 服务**（3.7）
   - 用本机 `file://` 仓库，带多个标签与构建产物。
   - 覆盖：协议白名单（`ext::` 被拒，环境里的 `GIT_ALLOW_PROTOCOL` 放不开）、URL 以 `-` 开头被拒、按提交安装、没有构建产物、分支即固定、超过大小上限被结束且不留孤儿进程、找不到 git（把 `PATH` 设空）。
6. **检查更新、固定与一键更新**（3.9、3.12）
   - 内容：检查状态、调度（注入时钟）、单飞、`stop()` 收尾、`checkUpdates`、`stageUpdate`、`setPinned`、本地改动、要提醒的事，以及命令行 `outdated`、`update`、`pin`。
7. **插件页**（3.11）
   - 设计评审定稿之后做。
   - Lab 场景加：“获取中”“确认框（GitHub 来源、有本地改动、来源变了）”“有更新”“已固定”“检查失败”。
   - `PluginsPage.dom.test.ts` 补交互；写 e2e。
8. **Spec 收口**：第 4 节的改动在各片里随实现写，这一片只核对验收映射，然后晋升。

## 6. 验收映射

plugin-sources 的场景，新 Spec 里按这个编号写：

| 场景 | 覆盖 |
|---|---|
| 1 打包：`nbooke pack` 的产物装得上，包说明与包一致，两次打包字节相同；开发版本与超限被拒 | `plugin-sdk/plugin-package.test.ts` |
| 2 从 GitHub 安装：选最新兼容版本、确认信息、来源记录；粘贴 Release 页面地址 | `sources/github.test.ts`、`e2e/plugin-sources.e2e.ts` |
| 3 指定版本与固定、取消固定 | `sources/github.test.ts`、`updates.test.ts` |
| 4 校验失败与包不合格不留文件 | `sources/download.test.ts`、`sources/archive.test.ts` |
| 5 别的 git 服务：标签、分支、提交、没有构建产物、没有 git、协议白名单、大小上限 | `sources/git.test.ts` |
| 6 每天一次与手动检查、固定的不查、失败不打扰、`autoCheck` 关闭后只在手动时联网、限额后停查这个主机 | `updates.test.ts`、`update-schedule.test.ts` |
| 7 一键更新：目标移动；不弹框的条件；弹框的五种情形（受阻、本地改动、仓库变了、来源变了、新增服务端代码或 Agent 工具）；重启后生效 | `plugins.test.ts`、`e2e/plugin-sources.e2e.ts` |
| 8 离线插件包：命令行、路径、拖入 | `cli.test.ts`、`upload-route.test.ts`、`PluginsPage.dom.test.ts` |
| 9 镜像替换（含重定向的每一跳）、只发 https、来自应答的地址不能指向私网、镜像只在用户层 | `sources/download.test.ts` |
| 10 命令行 `install`、`outdated`、`update`、`pin`，`state-not-migrated` 与它的反例（没有登记表） | `src/cli/cli.test.ts`（真实进程） |
| 11 同版本只换来源：内容相同只改来源，不同仍拒绝 | `plugins.test.ts` |

其它 Spec 的条目：

| 条目 | 覆盖 |
|---|---|
| state-migrations 新场景：v1 登记表升级、读回、重跑、与命令行并发 | `0002-plugin-registry-origin.test.ts`、`startup-process.test.ts` |
| plugin-install 输出 2.2：确认信息 | `plugins.test.ts`、`PluginsPage.dom.test.ts` |
| plugin-manifest 的 `repository`：只收 https | `build-plugin.test.ts`，nb-runtime 的清单测试 |

## 7. 验证

- 单测与真实进程：各片的测试文件，以及 `bun test src/cli`。
- e2e，合入前跑一次，共三个文件，不需要 `NB_E2E_WIDE`：
  - 新的 `e2e/plugin-sources.e2e.ts`：假 GitHub 经镜像表接入，走安装、重启后出现、发布新版本后“检查更新”标出、一键更新、固定；
  - `e2e/plugins.e2e.ts`：确认框与列表行改了；
  - `e2e/app-package.e2e.ts`：命令行从插件包安装；这个文件要用 `prox` 跑。

  开工前在起点上各跑一遍记基线；实施中只重跑改到的那个文件。
- 真实网络：t05 建的公开示例仓库发 Release 之后，在开发服务上手动 `nbook plugin install <它>`、在插件页安装，各一次；另经一个真实镜像下载一次。这些不进 CI。
- 未验证的边界：Windows 上调用 git 的代理与路径，以及 Job Object 结束 git 子进程；ssh 的 git 地址（不经出口）；github.com 对 Atom 的限流阈值（没有官方承诺）。

## 8. 测试分工

体量大，按全局规则分工：
- 主会话：审子代理的 diff，写跟设计绑在一起的单测（选择、解析、解包、迁移）。
- 编码按“编排模式”派 Sonnet coder，一次一片。
- e2e 交 Sonnet 子代理，在自己的 worktree 里写，分两段：
  1. 切片 4 之前，写 `plugin-sources.e2e.ts` 的安装用例与假 GitHub 辅助，先让它失败；
  2. 切片 7 之后，写更新、固定与界面断言。

  第二段改为与切片 7 并行：用例先写、先失败，切片 7 合入后再跑。

### 两栏版插件页的 `data-*` 与可观察状态

设计评审第 2 轮把插件页改成左右两栏（Task README 决定 4），3.11 里挂在“列表行”上的属性改挂到右栏详情上。编码与 e2e 两边都照这一份写；t04 的市场在这份上追加。

左栏：
- 页面根 `data-plugins-page`；拖入区仍是 `data-plugin-drop`（整个页面）。
- 左栏 `data-plugins-rail`；分组 `data-plugin-group`，取值 `attention`（需处理，没有时不出现）、`third-party`、`builtin`。
- 条目 `data-plugin-row="<id>"`，是按钮，点了选中；选中的带 `aria-current="true"`。同一个插件在“需处理”与“第三方”里各出现一次时，两处都带同一个 `data-plugin-row`，e2e 取 `[data-plugin-group="third-party"] [data-plugin-row="<id>"]`。
- 条目上 `data-plugin-status="<主徽标>"`：`pending`、`problem`、`update`、`pinned`、`check-failed`、`incompatible`，按决定 2 的顺序取第一个；没有时不写这个属性（t04 加 `banned`）。
- 左栏底部：
  - `data-plugins-install-open`：打开安装对话框；
  - `data-plugins-check`：检查更新，进行中带 `aria-busy="true"`、文字“正在检查…”；
  - `data-plugins-checked-at`：上次检查时间的文字，一次也没查过时写“还没检查过”；每次检查完成都更新，没有要查的插件（例如全都固定了）也算完成；
  - `data-plugins-update-all`：有可更新的插件时出现。

右栏详情：
- 根 `data-plugin-detail="<id>"`，选中哪个插件就是哪个。
- 原有的子属性搬到这里，名字不变：`data-plugin-display-name`、`data-plugin-description`、`data-plugin-toggle`（内置插件没有）、`data-plugin-pending`、`data-plugin-problems`、`data-plugin-problem-line`、`data-plugin-not-loaded`、`data-plugin-source`。
- 新增：
  - `data-plugin-origin="<github|git|local|market>"`：来源一行；
  - `data-plugin-update="<新版本>"`：有更新时；
  - `data-plugin-update-run`：“更新”按钮；
  - `data-plugin-pinned`：已固定时；
  - `data-plugin-update-error="<失败码>"`：检查失败时；
  - `data-plugin-incompatible="<版本>"`：只有不兼容的新版本时。
- 更多菜单的触发按钮 `data-plugin-more`；菜单项 `data-plugin-pin`、`data-plugin-unpin`、`data-plugin-uninstall`；卸载确认 `data-plugin-uninstall-confirm`。
- 卸载后选中同一组的下一个插件（没有就选上一个，再没有就选左栏第一项），焦点落在它的左栏条目上。

安装对话框与确认框：
- 安装对话框 `data-plugin-install-dialog`，里面：
  - 输入框 `data-plugin-path`，提交按钮 `data-plugin-install`；
  - 获取中提交按钮换成 `data-plugin-staging`，点它取消；
  - 选文件夹 `data-plugin-choose-folder` 与 `data-plugin-folder-input`。
- 安装相关的错误（输入不对、拖入的东西不对、获取失败）都显示在 `data-plugin-problem`。
- 确认框（安装、升级、一键更新与全部更新停下时是同一个）：框的根 `data-plugin-confirm-dialog`，确认按钮 `data-plugin-install-confirm`，取消按钮 `data-plugin-install-cancel`。
- 卸载确认框：根 `data-plugin-uninstall-dialog`。
- 弹窗组件按 nb-ui 的弹窗规范选（收不回的确认用 `AlertDialog` 加 `run`，w00063 已把插件页的确认迁过去），不为挂 `data-*` 改用别的组件。用 `AlertDialog` 时，确认与取消按钮用它自带的 `data-alert-confirm`、`data-alert-cancel`，在框的根属性下找，例如 `[data-plugin-uninstall-dialog] [data-alert-confirm]`；上面写的按钮属性只在框不是 `AlertDialog` 时才有。
- 确认框沿用原有属性；新增 `data-plugin-confirm-publisher`、`data-plugin-confirm-origin`、`data-plugin-confirm-repository`、`data-plugin-confirm-contributes`，以及各一行的警告：`data-plugin-confirm-modified`、`data-plugin-confirm-origin-changed`、`data-plugin-confirm-repository-changed`、`data-plugin-confirm-added`。

其它：
- 重启提示栏的 `data-plugins-restart*` 不变，位置在右栏底部。
- 固定或取消固定之后的下一次手动检查不受 1 分钟间隔限制（plugin-sources 输出 17），e2e 取消固定后点一次“检查更新”就该看到可更新。
- e2e 的视口（1280 宽）下设置页是两栏；容器窄于 600 像素时收成下拉，不在 e2e 里测。

## 9. 不做与风险

**不做**
- npm 来源（第 1 条有，本 Work 不排）；
- GitHub 令牌与私有仓库；
- git 子模块与 LFS；
- 一个仓库或一个 Release 里放多个插件；
- 仓库子目录里的插件（git 只认根或 `dist/`）；
- 把安装目录设为只读（第 7 条只做检测）；
- 自动更新（第 6 条）；
- 签名校验（只留 `extra`）。

**风险**
- **Atom 不是 GitHub 承诺的 API。** 格式变了或被限流时，GitHub 来源的检查会失败。`github.test.ts` 用录制的真实样本锁住解析；解析失败时报 `source-unreachable` 并写明原因。退路是加上带令牌的 REST API，那要先有凭据存储，已列在 Work README 的后续。
- **镜像也代理 `github.com` 时，sha256 不再独立。** 第 0 节第 5 条写明，界面也有说明。
- **暂存与上传共用 8 个名额**：下载慢时一直占着名额。与上传一样，按最久未用淘汰可用项，进行中的不淘汰。
- **zip 的边角**：Zip64、按数据描述符写大小的条目。`fflate` 的流式 `Unzip` 支持后者；前者在 64 MiB 的上限内用不到。`archive.test.ts` 用 Python `zipfile` 造的包与 `fflate` 自己打的包各测一遍。
