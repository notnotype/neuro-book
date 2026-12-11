# VS Code 与 Claude Code 市场的信任做法调研（2026-12-11）

## 问题

NeuroBook 在设计官方插件市场：市场是一份 JSON 索引，每个版本有下载地址与 sha256，下载地址可以外链到作者的 GitHub Release。开发者有三个问题：应验证“仓库”还是“产物（插件包）”；签名签单个产物还是整份索引；第三方市场要不要允许、怎样签名；以及我们这套是否太严格。

本笔记只回答“VS Code 与 Claude Code 实际怎么做”，把它们的做法按十个子问题拆开，最后一节给推断。较宽的服务端调研见同目录 `2026-12-11-marketplace-server-survey.md`，VS Code 的发布、扫描、OIDC 等已在那里写过，本文不重复，只往签名、验证时机、发布者验证、下架与第三方信任里深挖。

## 做法

读取日 2026-12-11。浅克隆并读了三个仓库：`microsoft/vscode`（提交 `1cede91f`，2026-12-11）、`microsoft/vscode-vsce`（`92a7e532`，2026-11-29）、`anthropics/claude-plugins-official`（`60e6c443`，2026-12-10）。下载并读了 npm 包 `@vscode/vsce-sign@2.1.1` 的 JS 外壳（原生二进制没有开放源码，没有下载二进制）。Claude Code 读的是 `code.claude.com/docs/en/` 下 plugins 各页与 settings 页的 Markdown 原文，以及 `claude.com/docs/` 下的目录提交页。第三方文章没有当证据。

## 证据等级

- **文档**：官方文档站页面，含官方仓库的 README。
- **源码**：官方仓库里的代码、配置、工作流与注释，按上面的提交读取。
- **官方博客**：厂商官方博客、发布说明、官方仓库里的讨论帖（标明）。
- **推断**：我从证据推出、来源没明说的，一律标“推断”。
- **线索**：只见搜索摘要或第三方说法、没读到一手原页的，标“线索”，不当结论。
- 查不到的写“未查到”。

来源编号（V1、C1 等）见文末来源清单，每个来源已标等级。

---

## 一、VS Code

### 1. 签的是什么、文件叫什么、怎么下发

- **签整个 vsix，经签名清单间接覆盖每个条目。** 签名归档（`.sigzip`，本质是 zip）里至少要有 `.signature.p7s`，另有 `.signature.manifest`。客户端下载后检查归档里存在 `.signature.p7s` 才算有效。[V4 源码：`extensionDownloader.ts` 的 `downloadSignatureArchive` 调 `validate(location, '.signature.p7s')`]
- **清单的内容**：官方没有公开格式说明。可核实的间接证据是验证器的返回码：`PackageIntegrityCheckFailed`（整包完整性）、`SignatureManifestIsInvalid`、`EntryIsMissing`（“清单引用的条目在扩展里找不到”）、`EntryIsTampered`（“清单引用的某条目完整性检查失败”）。所以清单按条目记摘要，整包还有一道检查。[V5 源码：npm 外壳的返回码注释] 条目摘要的具体算法与字段：未查到官方说明。Open VSX 的互通实现把清单写成 JSON，含包与每个条目的大小和 sha256（线索，来自第三方 `node-ovsx-sign` 的 README [V9]；Open VSX 服务端源码的同一说法见宽调研的 O7、O8）。微软自己的格式是否完全相同：未查到。
- **签名算法与证书链**：返回码里有 `Untrusted`（“扩展签名里的某个 X.509 证书不受信”）和 `CertificateRevoked`（“……已被吊销”），说明是 X.509 证书加吊销检查；文件名 `.p7s` 暗示 PKCS#7（推断）。信任根是哪张证书、怎么轮换：未查到，验证逻辑在闭源的原生二进制 `vsce-sign` 里。[V5]
- **怎么下发**：与 vsix 分开。Marketplace 在版本资源里多挂一个资源类型 `Microsoft.VisualStudio.Services.VsixSignature`；客户端先下载 vsix，再用同一个服务单独下载签名资源。`isSigned` 就是“有没有这个资源”。[V4 源码：`extensionGalleryService.ts` 第 132、612、661、1820 行附近]
- **谁来验**：VS Code 动态加载 `@vscode/vsce-sign`，它只是个 `execFile` 调原生二进制的外壳；加载失败时验证“没有执行”（返回 `undefined`）。[V4、V5 源码]

### 2. 谁签

- **Marketplace 在发布时签，作者不用做任何事。** 自 2022 年 11 月起上传的扩展都由 VS Marketplace 代码签名，VS Code 验证以证明“来自 VS Marketplace 且包未被改”；发布说明明确“扩展作者不必选择加入”。[V6 官方博客：1.75 发布说明] 2025-06 官方博客重申“Marketplace 仓库签名所有扩展”。[V7]
- **作者能不能自己签**：工具链有这个入口，但服务端行为没写。`vsce publish` 有 `--sign-tool`（外部签名工具，调用为 `SIGNTOOL <manifest> <p7s>`）、`--manifestPath/--signaturePath/--sigzipPath`，生成清单后把 vsix 与 sigzip 一起上传到 `publishExtensionWithPublisherSignature` 接口。[V3 源码：`publish.ts`、`package.ts`] 但 vsce 的 README 没有提这件事，Marketplace 收到后怎么用、客户端是否验“发布者签名”：未查到。博客 2025-06 的路线图只写“对微软自有扩展要求发布者签名，并给第三方提供工具与指引”，没有日期，说明第三方发布者签名还没交付。[V7] 2023 年的官方讨论帖也写“仓库签名与发布者签名不是一回事”，并称“目前没有计划在 Marketplace 只允许已签名扩展”。[V8]
- **Open VSX 的签名 VS Code 不认**：官方 VS Code 里没有任何密钥或信任根的代码，全部委托给闭源二进制，所以“只信写死的 Marketplace 密钥”不能从 VS Code 源码里直接读出。可引用的一手出处是 Eclipse Open VSX 自己的 CLI 文档：“Open VSX 注册表各自持有签名密钥，而不是像 VS Code 自带的验证器那样信任一个写死的 Marketplace 密钥”，并说 `ovsx verify` 与 VS Code 安装时的检查“同一类”。[V10 文档：`ovsx` README 的 Verify 一节] 该句是对方的描述，微软一侧未查到对应文字。Open VSX 为让 VS Code 的检查通过，在 sigzip 里放一个空的 `.signature.p7s`（宽调研 O7）。

### 3. 客户端什么时候验、失败怎么办

全部出自 `extensionManagementService.ts` 的 `downloadExtension` 与 `extensionDownloader.ts`。[V4 源码]

- **验的时机**：从库里下载安装时（安装、更新都走同一路径，`operation` 只用于统计，不影响是否验，所以更新也验——这是读代码的结论）。**从本地 vsix 文件手装不验**：`extractVSIX` 直接解压，不经过 `downloadExtension`。官方讨论帖也说命令行装 vsix“目前不会验证签名”。[V4 源码、V8]
- **设置项**：`extensions.verifySignature`，布尔，缺省 `true`，作用域为应用级，只在桌面（native）版显示。关掉则跳过验证。[V4 源码：`extensions.contribution.ts` 第 311 行，`extensionManagementService.ts` 第 341 行]
- **验证失败**：删除已下载的 vsix，抛 `SignatureVerificationFailed`（被篡改、不受信、吊销、清单损坏、没有签名等）；验证没有执行（外壳加载失败）抛 `SignatureVerificationInternal`。
- **没有签名**：只有网关清单声明 `signing.allPublicRepositorySigned: true`（私有扩展看 `allPrivateRepositorySigned`）时才拒绝；声明缺省时放行。内置默认清单由 `product.json` 的 `extensionsGallery` 生成，写死 `allPublicRepositorySigned: true`。[V4 源码：`extensionGalleryManifestService.ts` 第 225 行、`extensionManagement.ts` 第 836 行]
- **只在正式构建里强制**：条件含 `environmentService.isBuilt`，并且排除 `linux-armhf`；开发构建不强制。[V4 源码]

### 4. 发布者验证：域名，不是仓库

- **验证的是域名。** 已验证发布者要在 DNS 里加 TXT 记录证明域名所有权；域名注册满 6 个月、发布者在市场上有扩展满 6 个月；TXT 通过后 Marketplace 团队再审（域名、网站、扩展、合法性与声誉），5 个工作日内回复；改显示名会撤销徽章。不能用子域名（`*.github.io` 等）。[V1 文档：publishing-extension 的 Verify a publisher 一节、V2]
- **不验证代码仓库。** 扩展清单里的 `repository` 字段在 vsce 里只用于：缺失时警告（`--allow-missing-repository` 可跳过），以及在 GitHub、GitLab 仓库上自动改写 README 里的相对链接与 issue 引用。没有任何校验“这个仓库属于这个发布者”。[V3 源码：`package.ts` 第 239 至 254、600 行] 服务端是否校验：未查到。
- **唯一接近“验证仓库”的是发布凭据**：Marketplace 的受信发布（OIDC）要在发布者设置里建策略，填 GitHub 的“仓库所有者”“仓库名”（及工作流、环境），只有匹配的 Actions 运行才能换发布令牌。它限制“谁能发布”，不是对用户证明“包与仓库一致”。[V1 文档；细节见宽调研 V1、V4]

### 5. 下架与恶意扩展：控制清单

- **下发**：客户端从 `product.json` 的 `extensionsGallery.controlUrl` 做普通 `GET`，要求 200，读 JSON：`malicious`（扩展 ID 或发布者名的数组）、`learnMoreLinks`、`deprecated`、`migrateToPreRelease`、`search`、`autoUpdate`。**客户端代码里没有对这份清单的签名校验**，靠 HTTPS 与固定来源。[V4 源码：`extensionGalleryService.ts` 第 2021 至 2098 行]
- **处理**：启用服务启动后每 5 分钟拉一次，把清单里的项存进应用级存储；命中的已装扩展状态变为 `DisabledByMalicious`（被禁用）；新装则在 `checkAndGetCompatibleVersion` 里拒绝（“已被报告有问题”）。[V4 源码：`extensionEnablementService.ts` 第 898 至 926、472 行；`abstractExtensionManagementService.ts` 第 714 行] 文档与博客写“已装的会被 VS Code 自动卸载”“强制卸载已有实例”。[V2、V7] 我只在源码里找到“禁用加拒装”，没找到自动卸载的代码，两处说法的差别：未查清。
- **取不到清单**：`getExtensionsControlManifest` 失败只记日志；`controlUrl` 没配则返回空清单。[V4 源码] 也就是说离线或自配网关的客户端没有恶意清单保护（推断）。

### 6. 第三方或私有市场

- **默认市场写死在 `product.json`**；官方 VS Code 里换市场的入口是应用级设置 `extensions.gallery.serviceUrl`（源码里它挂了设备策略 `ExtensionGalleryServiceUrl`，最低版本 1.99），设置面板不显示。[V4 源码]
- **自定义市场的信任**：客户端按该地址取“网关清单”（资源地址、过滤与排序能力），读到的代码里只接受清单中的 `extensionQuery` 部分，`signing` 能力不从自定义网关映射（读代码，未用真实网关验证），所以自定义市场的未签名扩展多半被放行；如果它带了签名，仍按内置的 Marketplace 信任验，验不过就拒。这是推断，没有文档明说。[V4 源码：`extensionGalleryManifestService.ts`（electron-browser）第 29 至 31 行]
- **企业白名单**：`extensions.allowed`（1.96 起，可由策略 `AllowedExtensions` 下发）按发布者、扩展 ID、版本、平台放行或拦截；拦已装的会被禁用；文档特别注明对本地 vsix 只按包里声明的标识匹配，“不验证包的来源”。[V11 文档]
- **私有市场**：微软提供自托管的私有市场（要求 GitHub Enterprise 等订阅与登录，VS Code 1.99+），可“上游”公共 Marketplace、可“再托管”公共扩展。它能否让再托管的包带上微软签名、私有扩展怎么签：文档只说有该产品，细节在部署指南，未读到。[V11]

---

## 二、Claude Code

### 7. marketplace.json、插件来源、哈希与固定

- **结构**：`.claude-plugin/marketplace.json`，必填 `name`、`owner`、`plugins`；可选 `renames`（旧名到新名或 `null`）、`forceRemoveDeletedPlugins`、`allowCrossMarketplaceDependenciesOn` 等。每个插件条目必填 `name`、`source`。[C1 文档：marketplace-reference 的 Top-level fields]
- **来源类型**：相对路径、`github`（`repo`/`ref`/`sha`）、`url`（任意 git）、`git-subdir`（子目录稀疏检出）、`npm`（`package`/`version`/`registry`，不执行安装脚本）、`archive`（HTTPS 的 zip，字段 `url`、`sha256`）、`command`（在用户机器上执行命令产生目录）。[C1]
- **提交固定**：`github`、`url`、`git-subdir` 都可设 `sha`（40 位小写提交号）；同时设 `ref` 与 `sha` 时检出 `sha`。**只有 `archive` 有 `sha256`**，设了就在摘要不匹配时拒装；`archive` 的 `headersHelper` 没配 `sha256` 时 `validate` 报警告。`npm` 来源没有摘要字段；GitHub Release 的 tarball 链接直接被拒（“即使是 Release 下载也拒”）。[C1]
- **签名**：在读到的 plugins 各页与 settings 页里没有找到任何插件或市场签名机制（对“signature、signed、sigstore、cosign”搜了一遍，只命中无关页面）。结论是“未查到”，不是“不存在”。
- **官方市场的实际做法**（源码）：`claude-plugins-official` 的 316 条里，161 条 `url`+`sha`、99 条 `git-subdir`+`sha`、55 条相对路径、1 条 `command`；**所有远程条目都有 `sha`**。每晚的工作流 `bump-plugin-shas.yml` 把上游新提交校验后逐条开 PR 改 `sha`；`scan-plugins.yml` 用 Claude 按政策提示词扫描变更条目，扫描是主分支的必过检查（同一 (插件, sha) 只扫一次，失败的条目由 `revert-failed-bumps.yml` 剔除）；`close-external-prs.yml` 自动关外部人的 PR；主分支要求提交签名（提交由 GitHub 的 `createCommitOnBranch` 签）。[C2 源码：`.github/workflows/`、`.github/policy/prompt.md`] 提示词要求读整个交付内容，含 `.claude/` 等不自动加载的目录与隐藏目录。[C2]

### 8. 怎么信第三方市场

- **分层靠名字加来源**：官方名（`claude-plugins-official` 等 14 个）、社区名（`claude-community` 等）只有来源是 `github.com/anthropics/` 下的 `github` 或 `git` 源才能注册；别处用这些名字，`marketplace add` 拒绝，已注册的则停止加载。长得像官方的名字（`official-claude-plugins`）、含非 ASCII、仅差尾点或符号的拼写也拒。[C1 Reserved names、C3 文档：security]
- **用户添加第三方市场时**：没有单独的“添加警告”弹窗；信任警告在插件详情页（安装前）：“插件可以在你的电脑上运行代码……Anthropic 不控制插件包含什么，也无法验证它们不会改变”，管理员可用 `pluginTrustMessage` 追加文字。[C3] 用 `/plugin install --marketplace` 加新市场时，从 git 地址装可无确认直接装，本地路径或 URL 则要确认。[C4 文档：install] 官方文档页写“Anthropic 不审查第三方市场”。[C5 文档：anthropic-marketplaces]
- **自动更新差别**：官方各名字与 claude.ai 来的市场缺省开自动更新（`knowledge-work-plugins`、`first-party-plugins` 除外）；**其余所有市场缺省关**，含社区、第三方、本地开发。[C4] 社区目录对“几乎每一条”钉了提交号，Claude Code 拒装别的提交。[C3]
- **企业控制（托管设置）**：`strictKnownMarketplaces`（别名 `allowedMarketplaces`）白名单，`[]` 禁掉一切含官方；`blockedMarketplaces` 黑名单，先于白名单；`extraKnownMarketplaces` 预注册并可设 `autoUpdate`；匹配项有 `github`（可 `owner/*`）、`git`、`url`、`file`、`directory`、`hostPattern`（对主机名的正则）、`pathPattern`、`skills-dir`；`enabledPlugins` 设 `false` 在所有作用域屏蔽；`disableCommandPluginSources`、`disableSideloadFlags`、`pluginTrustMessage` 等。白名单与黑名单匹配的是**市场的来源**，不是市场里单个插件条目；会话启动时对已装插件再检查一次，不匹配就不加载。[C6 文档：org；C7 文档：settings-reference]
- **项目里的市场声明要等信任**：仓库 `.claude/settings.json` 里的 `extraKnownMarketplaces` 要等用户“信任此文件夹”后才生效。[C8 文档：settings]
- **钉市场本身**：市场来源可写 `ref` 为完整提交号（2.1.324 起），防止刷新把市场挪离已审提交；官方保留名不允许这样钉。[C1 Marketplace sources]

### 9. 下架与标记

- **没有读到由 Anthropic 集中下发的恶意插件清单。** 机制全在市场作者一侧：从 `plugins` 删条目；`renames` 里把旧名映射为 `null`（用户看到“已从某市场移除”）；`forceRemoveDeletedPlugins: true` 时，用户那份市场更新后，下次会话启动就从用户、项目、本地三个作用域卸载被删的插件（仅托管设置装的留着），并列在 `/plugin` 的 Installed 页“Needs attention”下。[C9 文档：host-marketplace] 文档没有“弃用状态”：“想标弃用只能删条目”。[C9]
- **flagged-plugins.json**：文档只把它列为 `~/.claude/plugins/` 下的文件，说明为“Claude Code 因其市场下架而标为已移除的插件”，指向 host-marketplace；该页里对应的机制就是上一条。它如何生成与读取：未查到更多文字。[C10 文档：loading]
- **目录（directory）一侧**：作者在开发者门户 Delist，“请求下架，可能要时间传到各 Claude 应用，已装的停止更新，副本可能被移除”；Relist 也只是请求，可能被拒。[C11 文档：plugins/submit]
- **用户一侧**：`claude plugin uninstall`；缓存文件留 14 天。[C3]
- 除自动更新外没有读到“版本被撤回后客户端回滚”的机制（未查到）。

### 10. 有没有“验证仓库所有权”或“验证产物”

- **验证产物（有，限于固定与扫描）**：官方与社区目录用提交 `sha` 固定内容，目录对每个提交跑自动校验与安全扫描，新条目要人看；`archive` 来源可用 `sha256` 固定。[C1、C2、C11] 目录的预提交清单还要求把 MCP 启动命令钉到精确版本或锁文件，理由里写“PyPI 版本号不算固定，因为项目所有者可以在发布后往同一版本加文件”。[C12 文档：pre-submission-checklist]
- **验证仓库（有，限于提交权限与首占）**：提交到目录时，门户检查连接的 GitHub 账号对该仓库有推送权限；设置 webhook 要仓库管理员权限；“第一个提交某仓库目录的组织持有该条目，别的组织不能再提交同一目录”；插件进入公开前仓库必须公开。[C11、C13 文档：directory/publish] 这是“绑定提交者与仓库”，不是对用户出示的证明。
- **验证身份（域名）**：组织的“已验证（Verified）”状态需要付费计划与已证明的域名，由 Anthropic 的人决定；网页上可显示“Anthropic verified”。[C13、C5]
- **对用户的客户端校验**：安装时只有版本固定与 `sha256`（若条目写了）、来源与名字规则，没有签名校验。

---

## 三、两家做法的对照（摘要）

| 项 | VS Code Marketplace | Claude Code 官方与社区目录 |
| --- | --- | --- |
| 信任锚 | 微软签名（闭源验证器，信任根写死） | 来源限定在 `github.com/anthropics/`，加提交 `sha` |
| 签的对象 | 单个 vsix（清单含每个条目摘要） | 不签；钉提交或 `sha256` |
| 签名与包分开下发 | 是（单独资源） | 不适用 |
| 谁来签 | 市场代签；作者签的入口未交付 | 无 |
| 索引或黑名单是否签名 | 否（控制清单是普通 HTTPS JSON） | 否（`marketplace.json` 是普通文件） |
| 手装或第三方来源 | vsix 手装不验；自定义网关多半放行未签名 | 任何人可建市场；缺省关自动更新 |
| 仓库验证 | 否（只验域名） | 仅提交时验推送权限与首占 |
| 下架 | 控制清单，每 5 分钟拉，禁用加拒装 | 删条目，`renames` 为 `null`，`forceRemoveDeletedPlugins` |

---

## 四、对开发者三个问题的启示（全部为推断）

1. **验证产物为主，验证仓库只作为“谁能改索引条目”的门槛。**（推断）两家在用户机器上真正检查的都是产物：VS Code 验签名，Claude Code 验固定的提交与 `archive` 的 `sha256`。“仓库”两家都只在提交一侧用：Claude Code 门户查推送权限并首占，VS Code 的发布凭据策略绑 GitHub 所有者与仓库名。两家都不校验清单里的 `repository` 字段。所以 NeuroBook 可以把“仓库”留在提交与更新审核里（谁能发起条目变更、是否首占），运行时只认索引里的 sha256。
2. **外链到 GitHub Release 必须靠索引里的哈希，不能靠“发布时审过”。**（推断）Release 资产是可变的；Claude Code 的目录清单本身也承认“发布后还能往同一版本加文件”，所以官方条目全部钉死内容。我们的 sha256 与此同类，不算过严。
3. **签单个产物，还是签整份索引：两家都没有签索引，也没有签黑名单。**（推断）VS Code 签的是产物（还是市场代签，作者没有入口），控制清单是无签名的 HTTPS JSON；Claude Code 什么都不签。照这个先例，第一阶段索引与 sha256 靠 HTTPS 与固定来源足够；若要加签名，更接近 VS Code 的是“市场对产物代签”，而不是给索引签。给索引或封禁清单签名属于超出这两家的加固，成本是密钥管理与换钥，不是此阶段必需。
4. **第三方市场：两家都没有给第三方签名的方案，都靠“来源加用户选择加企业策略”。**（推断）Claude Code 允许任何人建市场，但缺省关自动更新、保留官方名字、管理员可按来源白名单或黑名单；VS Code 的签名信任根写死，换市场（包括 Open VSX）要自己管密钥，且官方客户端不会认。所以 NeuroBook 允许第三方市场时，不必要求签名，建议做：显示来源、缺省不自动更新、保留官方名字防冒充、给管理员一个按来源的白名单。
5. **第三方市场的哈希要求可以比官方宽。**（推断）Claude Code 官方目录条目全带 `sha`，而第三方市场里的条目不强制 `sha`、`sha256` 也只有 `archive` 有。VS Code 对未签名包的拒绝取决于网关自己声明的能力，缺省放行。我们可以对官方市场要求每个版本都有 sha256，对第三方市场把它降为“缺失时警告并关自动更新”。
6. **“太严格”的判断：对官方市场不算严格，对第三方才算。**（推断）要求官方版本带 sha256 与两家官方做法一致；VS Code 对手装包完全不验，Claude Code 的第三方目录不验，可见“不验”是常态，我们只在官方市场加这一层就够。
7. **黑名单做成独立小文件，缺失时按“无封禁”处理，并保持缺省拉取周期短。**（推断）VS Code 的控制清单是独立 JSON，每 5 分钟拉一次，拉不到只记日志；Claude Code 靠删条目加 `forceRemoveDeletedPlugins`。两者都没有签名，NeuroBook 先不签也符合先例；但要留意：拉不到就没有保护。
8. **发布者身份验证用域名，不要用仓库。**（推断）VS Code 与 Claude Code 目录的“已验证”都是域名所有权加人工审核；对 NeuroBook 来说，GitHub 仓库归属适合作为提交时的校验（有推送权限、首占），不适合作为给用户看的“已验证”徽章的依据。

## 没查到的项

- VS Code：签名清单（`.signature.manifest`）的完整格式、`.p7s` 的算法与证书链、信任根与轮换；作者上传的发布者签名在服务端如何处理、客户端是否验；服务端是否校验 `repository` 字段；控制清单里“自动卸载”在客户端的具体代码位置；私有市场对再托管扩展如何签名。
- Claude Code：任何签名机制（只能说文档里没有）；集中下发的恶意插件清单；`flagged-plugins.json` 的生成与读取细节；版本撤回后的回滚。

## 来源清单

读取日均为 2026-12-11。

### VS Code

- V1：Publishing Extensions（文档）https://code.visualstudio.com/api/working-with-extensions/publishing-extension
- V2：Extension runtime security（文档）https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security
- V3：`microsoft/vscode-vsce`，提交 `92a7e532`（源码）https://github.com/microsoft/vscode-vsce 文件 `src/publish.ts`、`src/package.ts`、`src/main.ts`
- V4：`microsoft/vscode`，提交 `1cede91f`（源码）https://github.com/microsoft/vscode 目录 `src/vs/platform/extensionManagement/` 下的 `node/extensionManagementService.ts`、`node/extensionDownloader.ts`、`node/extensionSignatureVerificationService.ts`、`common/extensionGalleryService.ts`、`common/extensionGalleryManifestService.ts`、`common/extensionGalleryManifest.ts`、`common/extensionManagement.ts`，以及 `src/vs/workbench/services/extensionManagement/browser/extensionEnablementService.ts`、`src/vs/workbench/services/extensionManagement/electron-browser/extensionGalleryManifestService.ts`、`src/vs/workbench/contrib/extensions/browser/extensions.contribution.ts`
- V5：`@vscode/vsce-sign@2.1.1` 的 JS 外壳 `src/main.js`（源码；原生二进制闭源，未读）https://www.npmjs.com/package/@vscode/vsce-sign ，仓库主页 https://github.com/microsoft/node-vsce-sign
- V6：VS Code 1.75 发布说明，Extensions 一节（官方博客）https://code.visualstudio.com/updates/v1_75
- V7：Security and trust in Visual Studio Marketplace，2025-06-11（官方博客）https://developer.microsoft.com/blog/security-and-trust-in-visual-studio-marketplace/
- V8：Extension Publisher Signing，`microsoft/vscode-discussions` 第 137 号讨论（官方仓库讨论帖）https://github.com/microsoft/vscode-discussions/discussions/137
- V9：`node-ovsx-sign` README（第三方，仅作线索）https://github.com/filiptronicek/node-ovsx-sign
- V10：`ovsx` CLI README，Verify a Downloaded Package 一节（文档，Eclipse Open VSX 官方）https://github.com/eclipse/openvsx/blob/master/cli/README.md
- V11：Enterprise extensions（文档）https://code.visualstudio.com/docs/enterprise/extensions

### Claude Code

- C1：Marketplace reference（文档）https://code.claude.com/docs/en/plugins/marketplace-reference.md
- C2：`anthropics/claude-plugins-official`，提交 `60e6c443`（源码）https://github.com/anthropics/claude-plugins-official ，文件 `.claude-plugin/marketplace.json`、`.github/workflows/*.yml`、`.github/policy/prompt.md`、`README.md`
- C3：Plugin security and trust（文档）https://code.claude.com/docs/en/plugins/security.md
- C4：Install and manage plugins（文档）https://code.claude.com/docs/en/discover-plugins ，新址 https://code.claude.com/docs/en/plugins/install.md
- C5：Anthropic's marketplaces（文档）https://code.claude.com/docs/en/plugins/anthropic-marketplaces.md
- C6：Manage plugins for your organization（文档）https://code.claude.com/docs/en/plugins/org.md
- C7：Settings reference（文档）https://code.claude.com/docs/en/settings-reference.md
- C8：Settings files and precedence（文档）https://code.claude.com/docs/en/settings
- C9：Host and maintain a marketplace（文档）https://code.claude.com/docs/en/plugins/host-marketplace.md
- C10：Plugin loading reference（文档）https://code.claude.com/docs/en/plugins/loading.md
- C11：Submit a plugin，claude.com（文档）https://claude.com/docs/plugins/submit.md
- C12：Plugin pre-submission checklist（文档）https://claude.com/docs/plugins/pre-submission-checklist.md
- C13：Publish to the directory（文档）https://claude.com/docs/directory/publish.md
