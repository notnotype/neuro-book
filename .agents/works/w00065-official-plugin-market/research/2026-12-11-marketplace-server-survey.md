# 各家插件与扩展市场的服务端做法调研（2026-12-11）

## 问题

NeuroBook 的客户端已支持“市场 = 一份 JSON 索引（`nbook.marketplace/v1`）”，每个版本有下载地址与 sha256，索引可带封禁列表；签名、发布者认证、评级只预留字段。要在官方站上做官方市场服务端，需要参照别家怎么做以下七件事：

1. 作者怎么发布（上传包还是从仓库拉；命令行与令牌；从 CI 发布）
2. 发布者或命名空间怎么归属、怎么防抢注
3. 自动扫描与人工审核各查什么、公开前还是公开后、大致用时
4. 签名：签什么、算法与信任根、客户端怎么校验、怎么换钥
5. 索引与查询协议：客户端拿全量还是分页搜索，规模多大
6. 下架与封禁对已安装副本怎么处理
7. 包体积上限与下载分发

## 做法

读取日为 2026-12-11。对象六家：VS Code Marketplace、Open VSX、npm、JetBrains Marketplace、Obsidian 社区插件、Chrome Web Store。读了各家官方文档页、官方博客，以及官方仓库的源码与 Wiki：本机浅克隆了 `eclipse-openvsx/openvsx`（提交 `a2dd0d02`，2026-12-10）及其 Wiki、`microsoft/vscode-vsce`、`obsidianmd/obsidian-releases`（提交 `61b22a9`），并读取 `microsoft/vscode` 主干的三份扩展管理源码。另对 open-vsx.org 与 npm 的公开端点各发了几次只读请求。第三方文章只当过线索，没有引用为证据。读不到或读到的页面没写的，一律写“未查到”。

## 证据等级

- **文档**：官方文档站页面（含官方仓库里的 Wiki 与 README）。
- **源码**：官方仓库里的代码、配置与注释，按上面的提交读取。
- **官方博客**：厂商官方博客或官方公告页。
- **实测**：对官方公开端点的只读请求结果，只证明请求当时的状态。
- **推断**：我从上面证据推出、来源没有明说的；一律标“推断”。
- **线索**：只见到搜索结果摘要、没能读到原页的内容；不作证据，正文只在脚注里说明。

来源编号（如 V1、O4）对应文末“来源清单”，每个来源标了等级。

## 总表

| 问题 | VS Code Marketplace | Open VSX | npm | JetBrains Marketplace | Obsidian 社区 | Chrome Web Store |
|---|---|---|---|---|---|---|
| 1 发布 | `vsce` 上传 vsix 或网页上传；Azure DevOps 令牌；GitHub Actions OIDC（15 分钟凭据）[V1][V4] | `ovsx publish` 上传；每环境一枚令牌；OIDC 受信发布，5 分钟单扩展令牌 [O1][O4] | `npm publish` 上传 tgz；仅细粒度令牌；OIDC 受信发布，最多 10 个发布者 [N1][N5] | 网页首传，之后 Gradle 或 REST，永久令牌；首次必须手动 [J1][J2] | 从 GitHub Release 拉；门户登录 GitHub 提交一次，之后新 Release 自动检出 [B1][B2] | 上传 zip 到面板或 API v2；API 不能建新条目 [C2][C3] |
| 2 归属与防抢注 | 发布者 ID 永久；域名 TXT 验证加 6 个月门槛；挡官方与热门名 [V1][V2] | 先到先得建命名空间，认领经公开 GitHub issue；验证状态进版本 [O2] | 先到先得；作用域即用户或组织名；仅商标争议处理 [N7] | 供应商档案；认证供应商徽章；插件名规则 [J4][J5] | GitHub 登录验证仓库所有权；id 全站唯一、不得含 obsidian [B1][B2] | 扩展 ID 是公钥哈希；发布者账号；冒充按政策处理 [C7][C5] |
| 3 审核 | 公开前多引擎扫描加沙箱动态分析；发布后复扫；人工复核被标记的 [V2][V3] | 发布时可配密钥、黑名单、近似名检查；扫描状态机含隔离；强度由运营者配置 [O3][O8] | 无文档化的发布前扫描；举报后安全团队处理 [N8] | 实时自动检查，再逐个人工审核；目标 2 个工作日但不保证 [J4][J5][J7] | 每个版本自动扫描，分钟级出结果；热门、精选、被标记的人工 [B4][B5] | 人机结合；几天到几周；新开发者与高危权限更慢 [C1] |
| 4 签名 | 市场发布时仓库签名；VS Code 安装时验；算法未公开 [V2][V3][V5] | 可选；对整个 vsix 做 Ed25519；每个注册表自己的密钥 [O7][O8][O9] | 注册表 ECDSA P-256 签 `名@版本:integrity`；另有 sigstore 溯源 [N2][N3] | 作者与市场双层 RSA 签名；IDE 信任 JetBrains CA；未签只警告 [J3] | 客户端验签未查到；文档里只有 CI 构建溯源证明 [B7] | 商店用自管密钥给全部包签名；可选“已验证上传” [C6][C7] |
| 5 索引协议 | 客户端 POST 分页查询；另有控制清单 JSON [V5] | REST 分页搜索加变更订阅；兼容 VS Code 网关；2.5 万扩展 [O6][O10] | 按包取 packument；搜索每页最多 250；无全量索引 [N10] | 自定义仓库用整份 XML；官方插件列表接口细节未查全 [J8][J10] | 全量 JSON：1.15 万条、3.6 MB；详情按需取 GitHub [B6] | 无公开索引；客户端按更新清单 XML 检查 [C8] |
| 6 下架与已安装 | 黑名单；VS Code 自动卸载已装副本；删除不可逆 [V1][V2] | 删除保留版本号永不复用；INACTIVE 与 REMOVED 进变更流；客户端处理未查到 [O5][O6] | 72 小时规则；恶意包下架换占位包加公告；已装副本不受影响（推断）[N6][N8] | 可隐藏或删版本；随时可下架；已装副本处理文档未写 [J4][J6] | 归档即停止新安装；政策列出立即移除的情形；已装副本未写 [B2][B3] | 恶意软件在所有设备自动禁用且不可重启用；其余提示用户选 [C9] |
| 7 体积与分发 | 未查到 [V1] | 默认 512 MB（站点实测 256 MiB），上限 1 GiB；可配 CDN [O7][O10] | 官方上限未查到 | 400 MB [J1] | 未查到；文件在 GitHub Release [B6] | 2 GB [C2][C3] |

## VS Code Marketplace

1. **发布**：`vsce` 打包并发布，也可在发布者管理页手动上传 vsix。令牌是 Azure DevOps 个人访问令牌，组织要选“所有可访问组织”，范围选 Marketplace 的 Manage。[V1] 文档称全局 PAT 于 2026-12-01 停用；Azure DevOps 官方页（2026-11-03 更新）写 2027-01-27 全部失效，两处日期不一致，迁移时以后者更新的页面为准并再核。[V1][V6] CI：GitHub Actions 用 `vsce publish --oidc`，需 `id-token: write`；OIDC 令牌换 Marketplace 会话令牌（`POST /_apis/gallery/token`），最长 15 分钟，每个 OIDC 令牌只能换一次，发布者必须在 Marketplace 上配置受信发布策略，且不回退到 PAT。Azure Pipelines 用工作负载身份联合（`--azure-credential`）。其他 CI 不支持。[V1][V4]
2. **归属**：发布者是身份，ID 创建后不可改。[V1] 已验证发布者要求域名 DNS TXT 验证，域名与发布者在市场上都满 6 个月，TXT 验证后 5 个工作日内审核，改显示名会撤销徽章。[V1] 市场不允许他人占用官方发布者名（如 Microsoft）和热门扩展名。[V2] 被移除的扩展名不能复用。[V1]
3. **审核**：每个新扩展与每次更新用多个杀毒引擎扫描，“扫描全部通过前不会公开发布”；另在沙箱“干净房间”虚拟机里做动态分析。[V2] 发布后还会很快复扫，并定期全库复扫；被标记的包由安全工程师人工复核；用户举报通常一个工作日内有人回应。[V3] 打包工具自带密钥扫描并拒绝用户提供的 SVG；官方博客称正在把密钥扫描做进市场。[V1][V3][V4] 扫描耗时：未查到。
4. **签名**：市场发布时对所有扩展做仓库签名，VS Code 安装时校验完整性与来源。[V2][V3] 客户端源码：下载 vsix 与 `.sigzip`，调用 `@vscode/vsce-sign` 校验；校验失败（被篡改、不受信、证书被撤销等）则删除下载并拒绝安装（仅限正式构建，且排除 linux armhf）；设置项 `extensions.verifySignature` 默认开启；未签名的包只有在网关清单声明 `allPublicRepositorySigned` 时才被拒。[V5] 签名文件里有 `.signature.manifest` 与 `.signature.p7s`，`vsce` 的外部签名工具接口就是这两个文件。[V4] 算法、信任根、换钥：官方文档与博客都没写；`@vscode/vsce-sign` 是微软许可证下的原生二进制，不开放源码，所以也无法从源码核对。[V7] 博客路线图是给微软自有扩展要求发布者签名并给第三方提供工具，尚未交付。[V3]
5. **协议**：客户端向 Marketplace 的查询服务发 POST（`api-version=3.0-preview.1`），带过滤条件、排序、页码与页大小，客户端缺省页大小 10；另一个控制清单 URL 返回 JSON，含 `malicious`、`deprecated`、`search`、`autoUpdate`。[V5] Marketplace 总规模：未查到。
6. **下架**：恶意扩展被移除并进黑名单，“已安装的会被 VS Code 自动卸载”；移除记录公开在 RemovedPackages 页，发布者可能被封。[V2][V3] 取消发布后不可下载，但统计保留；移除不可逆；最新版本不能删，已删除的版本号不能再发。[V1] 控制清单里的恶意项可以是扩展 ID 或发布者名。[V5]
7. **体积与分发**：vsix 上限与 CDN 在读到的官方页里都没有：未查到。

## Open VSX

1. **发布**：先在 eclipse.org 注册账号（GitHub 用户名要与 open-vsx.org 登录的一致）并签署发布者协议；再建命名空间（`ovsx create-namespace`），再用访问令牌 `ovsx publish`（上传现成 vsix，或从源码调用 vsce 打包后上传）。建议每个环境一枚令牌，令牌只显示一次。[O1] 受信发布：GitHub Actions 与 GitLab CI 的 OIDC；换到的令牌默认 5 分钟过期、只能发那一个扩展；注册要求命名空间所有者身份、协议已签、扩展已存在且有活跃版本（首个版本必须用令牌发）；每个扩展一个受信发布者；匹配的是仓库与所有者的数字 ID（防仓库删后重名），工作流文件按文件名匹配；私有仓库用 7 天有效、一次性的注册码（1.4.0 起）。[O4] open-vsx.org 当前版本 `v1.4.0-ef.1`，接口里已有 `trustedPublishingAudience`。[O10]
2. **归属**：新建命名空间只是贡献者，处于“未验证”；认领所有权要在 `EclipseFdn/open-vsx.org` 仓库开 issue，公开可异议，通过后变“已验证”，所有者管成员；版本只有在命名空间已验证且发布者是成员时才算“已验证”；自 2020-12-17 起不再有公共命名空间。[O2] 源码里有专门防抢注的扫描器：如果命名空间在上游（缺省 VS Code Marketplace）已被别人占用，则拦住发布，除非本地命名空间已验证。[O8] 近似名扫描器把相似名字标给管理员审核，可配置成隔离。[O7][O8] open-vsx.org 是否启用这几个扫描器：未查到。
3. **审核**：Wiki 列出三项可由运营者配置的发布时检查：密钥检测、文件 SHA256 黑名单、近似名；每项可只监测不拦截。被拦截的发布直接报错。[O3] 源码里的扫描状态机是 STARTED、VALIDATING、SCANNING 再到 PASSED 或 QUARANTINED；还有恶意 zip 结构检查（重名、中央目录不一致）与可对接的远程扫描器。[O8] 人工审核与用时：文档与源码都没写，未查到。
4. **签名**：服务端配置 `ovsx.integrity.key-pair` 为 `create` 或 `renew` 时才生成，缺省不做。签名是对整个 vsix 字节做 Ed25519（先整体读入内存再签）；`.sigzip` 里含 `.signature.sig`、`.signature.manifest`（包与每个条目的 sha256）和一个空的 `.signature.p7s`，注释写明放它是因为 VS Code 会检查它在不在。[O7][O8] 换钥：`renew` 模式启动时生成新密钥对并在后台给所有版本重签。[O7] 公钥、sha256、签名都以文件形式出现在 open-vsx.org 的搜索结果里。[O10] 官方 CLI 说明：每个 Open VSX 注册表用自己的密钥，不像 VS Code 自带的校验器那样信任一个写死的 Marketplace 密钥；CLI 提供 `ovsx verify` 与离线的 `verify-signature`。[O9]
5. **协议**：REST：`/api/-/search`（`offset`、`size`；2026-12-11 实测 `totalSize` 24780，`size=500` 被接受）、命名空间与版本分页接口，另有兼容 VS Code 的网关适配。[O10][O8] 变更订阅 `GET /api/-/version-changes`（预览接口）：只追加、游标永不过期、每页最多 1000、缓存 1 分钟，为镜像与扫描器设计；状态 ACTIVE、INACTIVE、REMOVED。[O6] 镜像模式见配置文档。[O7]
6. **下架**：`delete` 删文件但永久保留版本号，任何人包括原发布者都不能再用该版本号发布，防止“同号不同内容”；`purge` 才真正移除，仅管理员。命名空间所有者可删任意版本，普通成员只能删自己发的。[O5] 管理员可使版本 INACTIVE（如发布者协议被撤销）。[O6] 恶意扩展：夜间任务从 `open-vsx/publish-extensions` 的 `extension-control/extensions.json` 拉黑名单。[O7][O8] 对已安装副本：服务端只是不再提供与在变更流里标记；客户端怎么处理，未查到。
7. **体积与分发**：`ovsx.publishing.max-content-size` 缺省 512 MB，硬上限 1 GiB；管理员可按扩展或命名空间设覆盖值，且只给已验证命名空间；open-vsx.org 实测缺省 256 MiB。[O7][O10] 存储可接 Azure、GCP、S3，并可给每个存储配 CDN 前缀；已发布文件不可变，缓存可以很长。[O7]

## npm

1. **发布**：`npm publish` 上传 tgz。令牌只剩细粒度令牌（经典令牌 2025-11 起已移除）；有效期至少一天，每账号最多 1000 枚，默认不绕过 2FA；文档预告 2027-01 起去掉“用细粒度令牌直接发布新版本”。令牌可设为只能暂存、不能直接发布。[N5] 受信发布：GitHub Actions、GitLab、CircleCI（云端），CLI 11.5.1 以上，每个包最多 10 个受信发布者，新配置 2 天内必须完成首次成功发布；文档建议配好后选“要求 2FA 并禁用令牌”。[N1] GitHub 的安全计划：发布只留三条路（本地 2FA、细粒度令牌、受信发布），经典令牌弃用。[N9]
2. **归属**：用户名、组织名、包名先到先得、要即时使用；占名不用违反条款，账号可被移除或改名；npm 不因“别人想要这个名字”而转让，只处理按 GitHub 流程提出的商标或知识产权争议。[N7] 抢相似名（typosquatting）的处理：该页没有提；未查到。
3. **审核**：没有文档化的发布前内容扫描。恶意包靠举报：安全团队核实后下架、换成安全占位包、发安全公告，可能封号；用时未写。[N8] GitHub 称在蠕虫事件后下架了 500 多个被入侵的包，并开始拦截含该蠕虫特征的新上传。[N9]
4. **签名**：注册表对每个版本签 `名@版本:integrity`，ECDSA P-256，签名在 packument 的 `dist.signatures`；公钥在 `/-/npm/v1/keys`；PGP 签名 2023-04-25 弃用。[N3] 客户端 `npm audit signatures`（npm 8.15 以上）校验，注册表支持签名而包没有签名时报错。[N4] 实测公钥列表有两把：一把带 `expires: 2025-01-29` 仍在列，一把无过期时间；说明换钥是“旧钥带过期时间保留、新钥并存”（推断）。[N11] 另有溯源：受信发布或加 `--provenance` 时生成 sigstore 签名的出处证明，公开仓库与公开包才有；文档明说它不保证包无恶意代码。[N1][N2] 客户端校验的信任根（密钥只从注册表取，还是另有根）：文档没写，未查到。
5. **协议**：`GET /{package}` 取整个包的 packument，`GET /-/v1/search` 分页（`size` 缺省 20、最大 250，`from` 偏移）。[N10] 没有全量索引文档。规模：未查到。
6. **下架**：新包 72 小时内可自助撤销（要无人依赖）；之后需无依赖、近一周下载少于 300、仅一个所有者；已发布版本不可变，撤销后版本号不能复用，全部撤销后 24 小时内不能重发同名包；推荐用 deprecate。[N6] 撤销与下架都只改注册表，npm 没有给客户端的远程卸载机制：已装副本不受影响，这一条是推断；官方只说会发安全公告。[N8]
7. **体积与分发**：官方文档站里没找到发布体积上限；CDN 未写。均未查到。

## JetBrains Marketplace

1. **发布**：首次发布必须手动上传；之后可用 Gradle `publishPlugin` 加令牌，或 REST `POST /api/updates/upload`（Bearer 永久令牌，可指定通道，缺省 Stable），或 NuGet 推送。令牌在“My Tokens”建，只显示一次。[J1][J2] 非默认通道视为独立仓库，用户需手动加仓库地址。[J2]
2. **归属**：每个插件挂在一个供应商档案下（个人或组织）；“认证供应商”徽章表示 JetBrains 确认过供应商身份，不保证质量；须申报是否为交易者。[J5][J7][J4] 插件名要求唯一原创、不超 30 字符、不含 “Plugin”“IntelliJ”“JetBrains”、不侵商标；供应商不得冒充他人。[J4] 插件 ID 的占用与抢注规则：未查到。
3. **审核**：上传即做实时自动检查，随后“每个插件与每次更新逐个人工审核”，含 Plugin Verifier 兼容性检查和界面集成测试；公开前完成。[J4][J5] 用时：发布文档写“两个工作日内”，审核准则写“不保证时限，三到四个工作日没消息就联系”；可能拒绝没有历史的新插件。[J7][J4][J6] 公开后可随时复审并撤回批准。[J4]
4. **签名**：作者用自己的 RSA 4096 密钥与证书链对插件 zip 签名，市场再用 JetBrains 的密钥重签（该密钥在 AWS KMS）；IDE 信任写进 Java TrustStore 的 JetBrains CA，也可信任用户自加的公钥；未签名不阻止安装，只弹警告，证书被撤销同样警告；中间证书可在不动 CA 根私钥的情况下重新签发；文档称把作者公钥上传到市场的功能“还没有”。[J3] 自定义仓库没有市场重签。[J3]
5. **协议**：IDE 与自定义仓库用整份 `updatePlugins.xml`（`id`、`url`、`version`、`idea-version`），下载地址必须 HTTPS，请求带 `build` 参数可做服务端过滤，同一 id 一份文件里只列一次，不同 IDE 版本分文件。[J8] 市场的下载端点：`pluginManager?action=download&id=&build=` 与 `plugin/download?pluginId=&version=`。[J9] 官方 API 目录列了上传、下载、列表、详情、Maven、许可证检查等，页面说多数端点目前是 IntelliJ 平台专用；市场内部搜索接口未查到文档。[J10]
6. **下架**：作者可隐藏某更新（不出现在市场与 IDE 搜索，仅直链可达）或删版本；JetBrains 保留“随时、自行决定”移除任何插件的权利。[J6][J4] 已安装副本怎么处理，文档没写。2026-06 的恶意 AI 插件事件有搜索摘要称 JetBrains 在后端把它们标为“已损坏”，下次重启时远程禁用已装副本，但我没能读到博客与支持文章原文（博客 403，支持页无正文），只作线索，不作证据。
7. **体积与分发**：上传 API 文档写“插件最大 400 MB”。[J1] CDN：未查到。

## Obsidian 社区插件

1. **发布**：旧流程是向 `obsidian-releases` 提 PR；现行流程是社区目录门户：用 GitHub 登录，账号用来验证你拥有被提交的仓库，在门户里提交；之后只需提交一次，新发布的 GitHub Release 会被目录“定期检查”，也可手动触发检查。[B1][B2][B8] 发布物是 Release 里的 `main.js`、`manifest.json`、可选 `styles.css`，标签必须等于 `manifest.json` 的版本。[B1] 官方给了用 GitHub Actions 打标签发布并生成构建溯源证明的示例。[B7] `obsidian-releases` 仓库现在每小时从 `community.obsidian.md` 镜像出 `community-plugins.json`，并做字段、重复 id、保留比例（不低于现有条数 95%）校验。[B6]
2. **归属**：条目有所有者（可设为组织）与贡献者署名；署名不授予编辑权；只有所有者能编辑、转移或删除。[B2] id 在所有已发布插件中唯一，不得含 `obsidian`，发布后不可改（改了会清零下载并要求用户重装）。[B1][B2] 政策禁止冒充官方，fork 除非原作者书面同意或原作者失联且半年未更新否则不收。[B3] id 抢注的专门规则：未查到。
3. **审核**：官方博客与帮助页：每个版本都自动扫描策略符合度、代码质量、已知漏洞与恶意软件，结果在仪表盘与目录页“安全记分卡”里；人工审核留给热门、精选和被标记的插件；结果通常几分钟内出，通过后 24 小时内可搜索可下载；未通过的版本不可下载、也不进搜索。[B4][B5] 这是在公开前。博客页面日期未见，页面头信息显示 2026-12-09 修改。[B4]
4. **签名**：服务端、客户端的签名校验：未查到。文档只给出 CI 里生成构建溯源证明的做法，没说客户端校验。[B7]
5. **协议**：客户端读全量 `community-plugins.json`（每条 `id`、`name`、`author`、`description`、`repo`）；搜索用 name、author、description。打开详情时从作者仓库拉 `manifest.json` 与 `README.md`；安装时找与 `manifest.json` 版本同名的 GitHub Release；`versions.json` 用来选兼容版本。[B6] 本机实测该文件 11,505 条、约 3.6 MB；门户页首写“11,509 个插件”。[B6][B8]
6. **下架**：政策：违规时先联系并给合理期限；看起来恶意、开发者不配合、屡犯、长期无人维护或严重损坏时可直接移除；归档会让条目退出目录并阻止新安装。[B3][B2] 仓库里还有 `community-plugins-removed.json`（175 条，带原因）与按版本列出的 `community-plugin-deprecation.json`（7 项）。[B6] 对已安装副本的处理，政策与常见问题都没写：未查到。受限模式缺省开启。[B5]
7. **体积与分发**：体积上限未查到；发布文件全部放在作者的 GitHub Release，目录本身只做索引；想保密源码，把构建产物放公开仓库、源码放私有仓库。[B2][B6]

## Chrome Web Store

1. **发布**：面板上传 zip 并填商店信息；也有 API v2：OAuth 2.0（范围 `chromewebstore`），支持服务账号；`upload`、`publish`、`fetchStatus`、`cancelSubmission`、`setPublishedDeployPercentage`；API 不能创建新条目，首个版本必须经面板；清单版本号不增加则上传失败；发布与更新要求账号开 2 步验证。[C2][C3] 可延迟发布，审完后 30 天内要点发布，否则回草稿。[C3] 新发布者最多发布两个扩展。[C3] CI：文档只指向服务账号，没给 CI 专页。[C2]
2. **归属**：扩展 ID 由公钥哈希生成：CRX3 头里 `crx_id` 取公钥 SHA-256 的前 128 位。[C7] 名字不是唯一键，防冒充靠政策：“不得假冒他人”，元数据不得虚称状态。[C5] 发布者身份验证（如实名）：读到的页面没写，未查到。
3. **审核**：人机结合，所有提交走同一个系统，不看开发者资历；多数几天，最长可达数周，超过三周要联系支持；新开发者、新扩展、危险权限、大改动与难读代码会更慢。[C1] 更新与新条目接近同样审核，提交更新不影响已发布版本。[C4] 公开后还有周期性审查与举报触发的复查；结果为无动作、7 到 30 天整改的警告，或立即下架，极端如恶意软件不通知开发者直接下架。[C1] 复审没通过的提交不影响线上版本。[C1]
4. **签名**：“商店里所有扩展都由 Google 签名”，密钥由商店管理，上传时自动签；2025-05-07 起可选“已验证上传”：开发者提交自己的 RSA 公钥，之后上传必须由对应私钥签名，通过后用商店原密钥重打包，所以 ID 不变；私钥丢失怎么恢复：博客没写。[C6] CRX3 格式：魔数 `Cr24`、版本 3、头长度、头、zip；头里放 RSA PSS（SHA-256）或 ECDSA P-256 的公钥证明与签名，另有 `verified_contents`；签名覆盖头里 `signed_header_data` 与压缩包。[C7] 自托管时更新必须用同一私钥。[C8]
5. **协议**：没有公开的全量索引或搜索 API 文档。客户端靠更新清单：XML 里每个 `app` 带 `appid`，`updatecheck` 带 HTTPS `codebase` 与 `version`，Chrome 每隔几小时检查，且不带 Cookie（这是自托管文档的说法）。[C8] 商店本身的更新频率：未查到。
6. **下架**：政策：移除会邮件通知，“除非提交修复版否则移除是永久的”；屡犯停账号；申诉只允许一次。[C5] 对已安装副本：被标为恶意软件的扩展会自动禁用（官方博客），帮助页说这类扩展不能重新启用；被撤回或违规下架的只在设置里提示用户选“移除”或“隐藏警告”，是否自动禁用文档没写。[C9][C10] 开发者正处于整改期时不提示。[C9]
7. **体积与分发**：包最大 2 GB。[C2][C3] CDN：未查到。

## 没查到的项

- VS Code Marketplace：包体积上限；CDN；扫描耗时；仓库签名的算法、信任根与换钥；总扩展数。
- Open VSX：人工审核与用时；open-vsx.org 启用了哪些扫描器；被下架后客户端怎么处理已装副本；官方 VS Code 对非 Marketplace 的 `.sigzip` 的行为。
- npm：包体积上限；CDN；抢相似名的处理；客户端校验签名密钥的信任根；总规模。
- JetBrains：插件 ID 占用规则；已装副本的处理（只有未能读原文的线索）；市场内部搜索接口；CDN。
- Obsidian：客户端签名校验；id 抢注规则；体积上限；已装副本的处理。
- Chrome：发布者实名验证；私钥丢失后的恢复；已装副本在非恶意下架时是否自动禁用；商店公开索引。

## 对 NeuroBook 的启示（均为我的推断）

1. 索引保持“一份 JSON 加每版本 sha256”即可：Obsidian 全量 JSON 在 1.15 万条时只有 3.6 MB，客户端规模远小于它时不必先做分页搜索；要分页再学 Open VSX 的 `offset` 与 `size`。
2. 封禁列表建议做成独立的小文件，条目支持“扩展 ID 或发布者”两种粒度，并带说明链接，照 VS Code 控制清单的写法。
3. 命名空间采用“先到先得为未验证、认领经公开记录后为已验证”的两态，并把验证状态写进每个版本，Open VSX 的做法成本最低。
4. 版本号一旦发布永不复用，删除只清文件、保留版本号，这条在 Open VSX 与 npm 里都能防“同号不同内容”，可直接定为协议规则。
5. 发布入口优先做 OIDC 受信发布（GitHub Actions 起步），令牌短时、单扩展、按仓库数字 ID 匹配，而不是先做长期令牌；Open VSX 受信发布的匹配细节可直接借用。
6. 签名先签索引：Open VSX 与 npm 都是“服务端自有密钥签整个包”，客户端只信自己的密钥；NeuroBook 是单一官方市场，用一把写死的公钥加换钥时多钥并存（参考 npm 公钥带 `expires` 的做法）即可。
7. 审核时序上，先做自动检查（密钥、已知坏文件哈希、近似名、zip 结构）再公开，人工只留给高风险与被举报的，Obsidian 与 Open VSX 的分层比 JetBrains 逐个人工更省人力。
8. 近似名与抢注：Open VSX 的“命名空间已在别处被占则拦截”和近似名扫描都可以只做“标记给管理员”，不必一开始强制拦截。
9. 下架要区分“恶意”与“普通撤回”两档：恶意让客户端在下次拉到封禁列表时自动禁用，普通撤回只阻止新安装并提示用户（Chrome 的分法），这样封禁列表语义清楚。
10. 体积上限与下载分发：各家公开的上限从 400 MB 到 2 GB 不等，写作类插件通常很小，可先定一个远低于这些值的上限，并像 Open VSX 那样允许对已验证命名空间单独放宽；CDN 前缀做成可配置项即可。

## 来源清单

读取日均为 2026-12-11。括号内为证据等级。

### VS Code Marketplace

- V1：Publishing Extensions（文档）https://code.visualstudio.com/api/working-with-extensions/publishing-extension
- V2：Extension runtime security（文档）https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security
- V3：Security and trust in Visual Studio Marketplace，2025-06-11（官方博客）https://developer.microsoft.com/blog/security-and-trust-in-visual-studio-marketplace/
- V4：`microsoft/vscode-vsce` 的 README 与 `src/main.ts`、`src/publish.ts`、`src/secretLint.ts`，主干提交日 2026-11-29（源码）https://github.com/microsoft/vscode-vsce
- V5：`microsoft/vscode` 主干 `src/vs/platform/extensionManagement/` 下的 `node/extensionManagementService.ts`、`node/extensionDownloader.ts`、`node/extensionSignatureVerificationService.ts`、`common/extensionGalleryService.ts`、`common/extensionManagement.ts`（源码）https://github.com/microsoft/vscode
- V6：Use personal access tokens，Azure DevOps，页面更新于 2026-11-03（文档）https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate
- V7：`@vscode/vsce-sign` 的 npm 元数据（许可证为 “SEE LICENSE IN LICENSE.txt”，README 称“Microsoft 软件许可证”）（文档）https://www.npmjs.com/package/@vscode/vsce-sign

### Open VSX（Wiki 与 doc 均在官方仓库内）

- O1：Publishing Extensions（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions
- O2：Namespace Access（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Namespace-Access
- O3：Extension Scanning（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Extension-Scanning
- O4：Trusted Publishing（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing
- O5：Deleting Extensions（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Deleting-Extensions
- O6：Registry Changes Feed（文档）https://github.com/eclipse-openvsx/openvsx/wiki/Registry-Changes-Feed
- O7：`doc/configuration.md`，提交 `a2dd0d02`（文档）https://github.com/eclipse-openvsx/openvsx/blob/master/doc/configuration.md
- O8：`server/src/main/java/org/eclipse/openvsx/` 下的 `publish/ExtensionVersionIntegrityService.java`、`scanning/*`、`extension_control/*`，同一提交（源码）https://github.com/eclipse-openvsx/openvsx
- O9：`cli/README.md`，同一提交（文档）https://github.com/eclipse-openvsx/openvsx/blob/master/cli/README.md
- O10：open-vsx.org 的 `/api/version` 与 `/api/-/search`（实测）https://open-vsx.org/api/version

### npm

- N1：Trusted publishing（文档）https://docs.npmjs.com/trusted-publishers
- N2：Generating provenance statements（文档）https://docs.npmjs.com/generating-provenance-statements
- N3：About registry signatures（文档）https://docs.npmjs.com/about-registry-signatures
- N4：Verifying registry signatures（文档）https://docs.npmjs.com/verifying-registry-signatures
- N5：About access tokens（文档）https://docs.npmjs.com/about-access-tokens
- N6：Unpublish policy（文档）https://docs.npmjs.com/policies/unpublish
- N7：Package name disputes（文档）https://docs.npmjs.com/policies/disputes
- N8：Reporting malware in an npm package（文档）https://docs.npmjs.com/reporting-malware-in-an-npm-package
- N9：Our plan for a more secure npm supply chain（官方博客）https://github.blog/security/supply-chain-security/our-plan-for-a-more-secure-npm-supply-chain/
- N10：Registry API（文档，仓库内）https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md
- N11：`https://registry.npmjs.org/-/npm/v1/keys`（实测）

### JetBrains Marketplace

- J1：Plugin upload API（文档）https://plugins.jetbrains.com/docs/marketplace/plugin-upload.html
- J2：Publishing a plugin（文档）https://plugins.jetbrains.com/docs/intellij/publishing-plugin.html
- J3：Plugin signing（文档）https://plugins.jetbrains.com/docs/intellij/plugin-signing.html
- J4：Marketplace Approval Guidelines（文档）https://plugins.jetbrains.com/docs/marketplace/jetbrains-marketplace-approval-guidelines.html
- J5：Understanding plugin security（文档）https://plugins.jetbrains.com/docs/marketplace/understanding-plugin-security.html
- J6：Plugin updates（文档）https://plugins.jetbrains.com/docs/marketplace/plugin-updates.html
- J7：Release the plugin（文档）https://plugins.jetbrains.com/docs/marketplace/release-plugin.html
- J8：Custom plugin repository（文档）https://plugins.jetbrains.com/docs/intellij/custom-plugin-repository.html
- J9：Plugin update download API（文档）https://plugins.jetbrains.com/docs/marketplace/plugin-update-download.html
- J10：API reference（文档）https://plugins.jetbrains.com/docs/marketplace/api-reference.html

### Obsidian

- B1：Submit your plugin（文档）https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin
- B2：Community directory 常见问题（文档）https://docs.obsidian.md/community-directory/faq
- B3：Developer policies（文档）https://docs.obsidian.md/community-directory/developer-policies
- B4：The future of Obsidian plugins（官方博客，页面头信息 2026-12-09 修改）https://obsidian.md/blog/future-of-plugins/
- B5：Plugin security（帮助中心，文档）https://obsidian.md/help/plugin-security
- B6：`obsidianmd/obsidian-releases` 的 README、`community-plugins*.json`、`.github/workflows/mirror-community-json.yml`，提交 `61b22a9`（源码）https://github.com/obsidianmd/obsidian-releases
- B7：Release your plugin with GitHub Actions（文档）https://docs.obsidian.md/Plugins/Releasing/Release+your+plugin+with+GitHub+Actions
- B8：社区目录首页（文档）https://community.obsidian.md

### Chrome Web Store

- C1：Review process（文档）https://developer.chrome.com/docs/webstore/review-process
- C2：Using the Chrome Web Store API（文档）https://developer.chrome.com/docs/webstore/using-api
- C3：Publish in the Chrome Web Store（文档）https://developer.chrome.com/docs/webstore/publish
- C4：Update your item（文档）https://developer.chrome.com/docs/webstore/update
- C5：Program policies（文档）https://developer.chrome.com/docs/webstore/program-policies/policies
- C6：Verified uploads in the Chrome Web Store（官方博客）https://developer.chrome.com/blog/verified-uploads-cws
- C7：`components/crx_file/crx3.proto`（源码，Chromium）https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto
- C8：Self-host for Linux（文档）https://developer.chrome.com/docs/extensions/how-to/distribute/host-on-linux
- C9：Bringing Safety check to the chrome://extensions page（官方博客）https://developer.chrome.com/blog/extension-safety-hub
- C10：Manage extensions disabled by Chrome（帮助中心，文档）https://support.google.com/chrome_webstore/answer/2811969
