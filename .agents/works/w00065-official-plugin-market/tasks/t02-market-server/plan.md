# w00065 t02 官方市场服务端模块：实施计划（修订稿）

修订：2026-12-11，按 evidences/plan-review-r1.txt 的 26 条与 evidences/design-alt.txt 的独立设计改过原草稿；逐条处理见 evidences/plan-review-r1-handling.txt。行号以分支 feat/w00065-official-plugin-market 为准。各切片的细节在 plan/S1.md 到 plan/S8.md，派子代理时只给正文与它那一片。

## 1. Context

- 为什么做：官方站还没有插件市场。应用里官方市场标着 live: false，作者只能靠 GitHub 地址传播插件，封禁也没有权威出处。提案 2026-12-11 接受。
- 依据：Spec docs/specs/site/market.md（planned）、site/operations.md 输出 16、runtime/plugin-marketplace.md、runtime/plugin-sources.md 输出 6 与 7；提案 docs/proposals/official-plugin-market.md；ADR 0071、0059、0061。
- 已定：私钥在线、只读挂载；每个账号 3 个发布者名；只收稳定版；首发、来源变了、密钥扫描命中三种转人工；默认外链，副本模式做好但缺省关。
- 起点：t03 的分支，私有包 packages/nb-plugin-format 现在只有 ./format 与 ./signature。
- 范围：新包 nb-site-market-contract、nb-site-market、nb-site-bff（两个站共用的登录与会话）；nb-plugin-format 搬入格式与解包代码；nb-site-server 接入；合同测试进 nb-site-contract-tests。网页前端在 t04。
- 本稿与草稿的主要差别：候选挑选改为“处理全部未终局的版本”加尝试表（F01、F02）；索引有了单项与总量上限（F18）；仓库改为验证后独占（F06、F07）；签名快照启动时核对（F14）；主机白名单改用包在外层的 fetch（独立设计）；发布与签名提前到骨架片（F20）；单列“Spec 要改的地方”（第 4 节）。

## 2. 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| Atom 解析 | 仓库已有的 fast-xml-parser，随 github 代码搬进 nb-plugin-format | 客户端已用，有录制样本锁格式 | 正则手解：与客户端分叉 |
| 解包 | 已有 fflate 流式解包（archive.ts） | 两端规则必须是同一份 | yauzl：重写规则 |
| semver 与封禁范围 | 已有 semver | 客户端判封禁也用它 | 无 |
| 签名 | nb-plugin-format/signature（node:crypto，Ed25519） | t03 已做，有固定向量 | 无 |
| 密钥扫描 | 手写规则表，取 gitleaks 高置信令牌规则（MIT，注明出处） | 只查已知格式；镜像里没有 Go 二进制 | secretlint：依赖多；gitleaks 二进制：要改镜像 |
| 近似名 | 手写编辑距离加“去连字符相等”，约 20 行 | 名字不超过 39 字符 | fastest-levenshtein：为 20 行引依赖 |
| 登录、会话与写复核 | 从小说站抽出 nb-site-bff | 安全代码只留一份；两份独立设计结论一致 | 复制约 750 行：每个安全修复改两处 |
| 限流 | 已有 nb-site-rate-limit，加小说站同款双维包装 | 先例在 nb-site-novels/src/rate-limit.ts | 新写 |
| 子进程 | Bun.spawn，最小环境变量，标准输入输出各一行 JSON | 镜像只有 Bun | Worker 线程：同一地址空间，私钥在内存里看得到 |
| 主机白名单 | 包在外层的 fetch，名单外抛名为 EgressError 的错误 | download 每一跳都经注入的 fetch；不配镜像时它看到的就是逻辑地址（download.ts:125-141） | 给 download 加 route、allowHost：多两个公开选项 |
| 磁盘余量 | statfsSync（照 nb-site-novels/src/storage.ts） | 已有先例 | 无 |
| 关掉进程可转储 | bun:ffi 调 prctl(PR_SET_DUMPABLE, 0) | nb-flock 已用 bun:ffi | 无 |

## 3. 关键设计

### 3.1 packages/nb-plugin-format：分发格式与不可信输入的读取

边界：包说明、市场索引、下载、解包、清单与消息目录检查、Atom 读法，以及 NeuroBook 的取值。不搬兼容判断、选版本、安装与登记、git、市场缓存与信任（这些服务端用不到）。

子路径（新增 7 个；文件清单、依赖与导入处数见 plan/S1.md）：

| 子路径 | 内容 | 运行位置 |
|---|---|---|
| ./package | 包说明、上传路径规则与上限、版本工具（isCanonicalVersion、compareVersions、versionInBanRange） | 两端 |
| ./marketplace | 索引类型、readMarketplace、MARKET_INDEX_MAX_BYTES | 两端 |
| ./fetch | download、地址规则、镜像、五个下载失败码 | 后端 |
| ./archive | unpackPackage | 后端 |
| ./manifest-file | installedManifest、missingEntries、catalogProblemsIn、清单与包说明 id 和版本一致的判断 | 后端 |
| ./github | atomUrl、releaseAssetUrl、parseAtomReleases、读包说明 | 后端 |
| ./neurobook | NeuroBook 的分发取值与清单平台 | 两端 |

- ./manifest-file 收进消息目录检查与缺入口检查：客户端安装时这两项不合格会拒装（inventory.ts:124、357），市场不查就会“收录了装不上”。Spec 输出 6.4 跟着补（4.10）。清单与包说明一致的判断现在 acquire.ts:131 与 market.ts:185 各一份，合成一份。
- 形参从 PlatformProfile 收窄成 DistributionFormat = {format, packageSchema, packageInfoFile, packageExtension, marketSchema, marketSignature}；PlatformProfile 在结构上满足它，调用方不改。
- parseAtomTags 扩成 parseAtomReleases(text) → {tag, repositoryId: number | null}[]，取条目 id 里的 Repository/<数字>；录制样本一起搬。
- download 只加一个选项 method: "HEAD"：不读正文，跳过 content-length 与上限的比较（download.ts:185-188 现在会把大文件的 HEAD 判成 too-large）。
- 照搬不了的：archive.ts:25-27 的 nbook/ 别名改相对路径；version-dir.ts 与 catalogs.ts 里的 errno（nb-file-lock）与 brief（record.ts）换成包内两行小函数。
- 旧路径怎么办见 12 的 K1。推荐直接改导入、不留转出口。

### 3.2 packages/nb-site-server：接入 market

- 新入口 market：Surface 加 market（module.ts:17）；config.ts 照小说站加 NB_SITE_MARKET_URL（与其余主机名两两比 same_host）与 NB_SITE_MARKET_WEB_DIR；site.ts 按主机分流。
- 只在启动时查的配置：SiteModule 加 checkServe?(config) → ConfigProblem[]，serve 在 parseSiteConfig 之后、取锁之前调，有问题按 config_invalid 退出。市场在这里读并解析私钥文件。理由：放进 parseConfig 时，module-command.ts:45 与 backup.ts:552 也跑它，私钥坏了应急封禁与备份都做不成；留在 create() 里则报 start_failed（serve.ts:117-118）并拖垮另外两站，不合 operations 输出 16。
- 模块命令支持分组与选项（D5，见 12 的 K10）：SiteCommand 加 group 与 options，cli.ts 用 commander 子命令实现，命令名按“分组 加 名字”判重。
- 内部子进程入口：SiteModule 加 workers；ModuleContext 加 workerCommand(name)，取值 [process.execPath, "--no-env-file", Bun.main, "__worker", 模块, 名字]；main.ts 在 runCli 之前分流。S3 在源码与镜像产物各验一次 Bun.main，并量 worker 的基线内存（F15）。
- 健康检查明细：ModuleInstance 加 health?()，就绪检查响应体多 details.<模块>，只放时刻与码，不放路径与密钥。与 operations 第 164 行“响应体不含内部细节”冲突，见 4.10。
- 白名单（architecture.test.ts:58-71）：合同包套 CONTRACT_RULE；nb-site-market 许自己的合同包、账号合同包、nb-site-rate-limit、nb-site-bff、nb-plugin-format；nb-site-bff 许账号合同包；nb-site-novels 加 nb-site-bff；nb-site-server 加市场与它的合同包。

### 3.3 packages/nb-site-bff（新，从小说站抽出）

- 内容：/auth 三条路由（oidc.ts 整份）、resolveSession 三种模式、requireUser、requireAdmin、assertAdminTxFresh、同源 Origin 中间件、__Host- Cookie 帮手、sanitizeNextPath、sha256Base64Url。留在小说站：evaluateWorkAccess、unlisted 票据、upsertAuthorProfile。
- 注入项列全（oidc.ts 实际用到 9 项依赖）：db、clock、log 与事件前缀、loginLimiter（必填，类型上不给缺省）、clientIp、oauthBackchannel、siteUrl（签发者）、本站 origin、配置子集（客户端 id 与密钥、内网地址、复核秒数）、Cookie 前缀、三个哈希域、错误页标题、账号投影的读写回调、失败工厂 fail(code, message)，以及 failureStatus(error)（认出模块自己的失败，回调错误页的状态码靠它）、onLogin({userId, grantId, issuedAt})（与会话插入同一事务）、onAccountInactive(userId, reason)（复核得到 banned 时、删会话之前）、firstPartyIdentity（没配内网地址时复核走进程内）。
- 失败由模块的类构造，不用包自己的类：session.ts:385、404、424、435 用 instanceof NovelsFailure 决定 consent_required、account_banned、unavailable 往外抛，包里自己的类会被吞成 not_found。
- 表：包约定 bff_sessions、oidc_states 的名字与列，建表仍在各模块自己的迁移里。resolveSession 现在 LEFT JOIN author_profiles，改成投影回调。
- 小说站保留薄适配层 auth/session.ts（签名不变），auth/ 之外的导入改 0 处。
- 不变量：小说站的 Cookie 名（__Host-nbnovels.*）、三个哈希域（session/v1、oidc-state/v1、oidc-bind/v1）、表与列、14 天与 30 分钟时限逐字不变。回归测试在抽包前先加：按旧哈希域插一行会话、带旧名 Cookie 请求 /me 得 200；再加哈希固定值断言与“登录超限仍回 429”。

### 3.4 packages/nb-site-market：数据与写库不变量

表（market.db 迁移 0001；列清单见 plan/S4.md）：bff_sessions、oidc_states、accounts（投影与最近一次 grant_id）、publishers、name_alerts、plugins、versions、check_attempts、bans、audit、market_meta。

- 发布者：名字合清单写法、不在保留名单（合同包的 MARKET_RESERVED_PUBLISHERS 与清单平台 reservedPublishers 的并集）、计数与插入在同一事务里。近似名两条规则：编辑距离不超过 1，或去掉连字符后相同。
- 登记与仓库独占（F06、F07，Spec 改动见 4.6）：
  - 插件 id 主键，前一段必须是作者的发布者名；同一账号的插件计数与插入同一事务。
  - 仓库入参只收 owner/repo，拒绝仓库名为 .、..、以 .git 结尾；repo_key 存小写。
  - 登记先是“未验证”。第一次有版本的包说明 id 与登记一致，才算“已验证”并占住仓库：唯一性只按数字仓库 id（部分唯一索引），repo_key 只用来查找与提示；读不到数字 id 时不算验证。别人的未验证登记占不住仓库；撞上已验证的登记时，这次检查记 repository-taken。
  - 未验证的登记作者可删、管理员可释放；已验证的可“改仓库地址”，走来源待批准。
- 版本状态五个：check_failed、pending、included、refused、withdrawn；后两个是终态。版本号由标签去掉前缀 v 得出，必须是规范 semver，带 - 的跳过。“用过”就是 versions 里有这一行。
- 写库只用同步的 db.transaction，事务里没有 await（单连接排队，module.ts:80-83）。
- 写检查结果的条件（F08）：结果事务里重读插件、发布者与版本行。只允许“没有行”或“check_failed”转到新状态；插件已下架或发布者已冻结时丢弃结果、记一行日志；来源在检查期间变了时按新来源判是否待批准。批准、重新检查同样先复核。
- 后台检查（登记、立即检查、重新检查触发的，不经 jobs）由模块登记成一组 Promise；onStopping 起不再开新的，close() 中止并等它们，再关库。

### 3.5 收录流水线（细节、失败分类表与子进程协议见 plan/S5.md）

一次检查：

- 单飞：按插件，内存里 Map<pluginId, Promise>。一次检查的待办全在尝试表里：处理完一批后再读一次表，有到期的接着做，所以进行中追加的重查不会被漏掉。
- 读 Atom：主进程里读，带 atom_etag，至多 1 MiB、30 秒。规范路径取最后一跳逻辑地址的前两段（download 交回的 url）；304 时同样取，所以改名在 304 下也能发现。数字仓库 id 取条目 id；Atom 没有条目时不钉住 id、也不判版本。304 只表示发布列表和上次一样，不动来源、不判版本，所以有尝试行时不带 atom_etag（实现审查发现原写法“304 时只比路径”会让换过的仓库在第二轮自动收录）。
- 候选与待办（F01）：Atom 列出的（至多 10 个）稳定版里，versions 没有行、尝试表也没有行的，先各插一行 check_attempts(plugin_id, tag, version, attempts, crashes, first_seen_at, next_try_at, last_reason, gave_up)；之后一律从尝试表取到期的项，按 semver 从小到大，用 releaseAssetUrl(repo, tag, file) 拼地址。发现即记账，所以排队、重启、被挤出 Atom 的 10 条窗口都不会漏，atom_etag 照常写回。写出 versions 行时删掉尝试行。不“碰到已有就停”：Atom 是时间顺序，维护分支的版本会夹在中间（录制样本里 v3.5.47 在 rc.18 与 rc.17 之间）。
- 包说明 404（F02，推标签到 Release 建好之间的正常空档）：24 小时内按暂时失败重试；过后标 gave_up，作者在插件页看到“这些标签没有包说明”，不算用过。“立即检查”清掉这个插件的 gave_up，并把 first_seen_at 记为现在。
- 第 3 步读包说明（1 MiB）、核对 id 与登记一致、版本与标签一致；第 4 步交子进程：下载（32 MiB，sha256 与包说明一致）、解包、installedManifest、missingEntries、catalogProblemsIn、清单与包说明一致、密钥扫描；第 5 步按 3.4 的条件写结果，再触发一次发布。
- 失败分类按 code、cause、status 定成一张表（F25）：例如 source-unreachable 里 cause 为 too-large 或 redirects 是检查不通过，network、timeout、5xx 是暂时失败；EgressError 的码 host-not-allowed 是检查不通过、原因写主机。
- 主机白名单：传给 download 的 fetch 包一层，只放行 github.com、release-assets.githubusercontent.com、objects.githubusercontent.com，名单外抛 name 为 EgressError、code 为 host-not-allowed 的错误（请求没有发出）；市场不配镜像，所以它看到的就是逻辑地址。测试用的 NB_SITE_MARKET_TEST_GITHUB 也在这一层把三台主机换到假服务。
- 限流与队列（F10）：登录每 IP 与每账号 60 次每分钟；写操作双维限流；立即检查与重新检查共用每仓库 5 分钟一次（429 rate_limited 带 Retry-After）。全站一个检查名额，队列按账号轮转，每账号至多排 10 项，超出回 429。
- 重新检查：只对 check_failed；为版本行记的标签插一行尝试记录再触发检查，结果按 3.4 的条件替换旧行（同一事务）。

子进程（F15、F17）：

- 环境变量只给 HOME、TMPDIR、BUN_RUNTIME_TRANSPILER_CACHE_PATH=0；工作目录是空目录 market/tmp/<随机>/cwd，解包到同级的 pkg/，以后不复用目录。
- 协议：标准输入一行请求，标准输出最后一行是结果；结果至多 256 KiB，findings 至多 50 条（超出写“另有 N 处”），各字符串字段截断到 200 字符；stderr 丢弃。子进程读完请求后监听标准输入关闭，关闭即退出，主进程死了它不会残留。
- 资源：总时限 12 分钟；父进程每 500 毫秒读 VmRSS，上限按 S3 实测“基线加 160 MiB、至多 320 MiB”定；子进程启动时把自己的 oom_score_adj 写成 1000，真撞容器上限时内核先杀它。超时、超内存、异常退出都按崩溃计入尝试表，3 次后记检查不通过（worker-crashed 或 resources-exceeded，作者可重新检查）。服务正在停止时结束的子进程不计数、不写库。
- 私钥：主进程只在 checkServe 与 create() 里读，留在内存；启动时设 PR_SET_DUMPABLE=0，同用户的子进程读不到主进程的内存与 environ。子进程仍能读私钥文件、写 market.db，见 4.2。

### 3.6 发布：索引、签名与上限（细节见 plan/S4.md 与 plan/S6.md）

- 单写者：serve 一直拿着本模块的独占锁（serve.ts:73）；shared 命令迁移做完就放锁（module-command.ts:59），之后只写库。对外文件只由服务进程写。
- publishNow()：排成一条链，链上已有一次在等就不再追加。库没变（PRAGMA data_version 与本连接的 total_changes 都没动）且离上次签发不到 24 小时就连索引都不重建；否则从库重建字节，与当前快照比。签发时刻 generatedAt = max(now, last + 1 秒)，now 比 last 早一天以上时拒签、记 market.sign_refused。顺序：先在事务里把 market_meta.last_generated_at 写成这次的 G（并存下公钥），再写签名文件、索引（临时文件加改名），两次改名都成功才换内存快照。last 只认库里这一份。撞 SQLITE_BUSY 退避重试。
- 启动时的快照核对（F14）：create() 读盘上两个文件，核对 sha256(索引) 等于签名文件的 indexSha256、签名能用自己的公钥验过；不一致就不当作已发布，立即重签；重签也失败时两个地址回 503（客户端当作取不到，沿用缓存），健康检查明细报出。盘上这一对验得过而重签失败时照发这一对（离线加的封禁这时还不在里面），lastPublishError 报出，定时任务接着试；有单测。
- 库被回滚的识别：签发时刻先写库、后写文件，所以盘上签名的 generatedAt 比库里的新只可能是库恢复到了旧备份。这时只发盘上这一对、不从库重建不重签，健康检查报 restorePending，直到 import-bans --apply 对齐（它把 last_generated_at 推到文件的时刻）。
- create() 的顺序都在监听之前（serve.ts:103 与 173）：清空 market/tmp；读并核对快照；try/catch 里跑一次 publishNow，失败只记日志、不抛；登记定时任务。
- 索引上限（F18，Spec 改动见 4.4）：
  - 收录时：单个版本项（包说明去掉 file、schema，加 url 与 publishedAt）序列化后至多 8 KiB，超出记检查不通过 info-too-large，原因写最长的字段。extra 原样保留（plugin-marketplace 第 52、59 行）。插件条目自己的字段取 semver 最高的已收录版本。封禁的版本范围串至多 256 字符。
  - 封禁预算：生效中的封禁按写进索引的形状合计至多 2 MiB，新增时在同一事务里核对（管理接口与 market ban 共用一个写入函数），超出回 409 ban_limit；从索引补回的不核对。版本项全部略去后因此总放得下。万一连这样也超过客户端的 8 MiB，拒签、保留原来那一对、lastPublishError 记 index_too_large。
  - 发布时：生效中的封禁全部放入、永不裁剪。总字节到 6 MiB 记告警 market.index_large。超过 7.5 MiB 时给每个插件的版本项一个字节预算，依次取 64、32、16、8 KiB 直到放得下，从 semver 高的放起、至少留一个；被裁的插件条目带 olderVersionsOmitted: true。仍放不下时按首次收录从新到旧略去整个插件，索引顶层写 pluginsOmitted 与个数，记 market.index_too_large。不停发。
- 索引字节稳定：插件按 id 排，版本按 semver 从高到低，封禁按 (id, at, 行号)；publishedAt 与 at 取库里存的时刻；不缩进，末尾一个换行。理由在入参处限 500 字符。
- 对外提供：两个文件从内存快照发，ETag 取 sha256 前 32 位，支持 If-None-Match，Cache-Control: no-cache。/packages/<id>/<version>/<文件名> 只发当前快照里出现的副本地址（F26；地址表由快照派生，启动时读盘上快照也建），其余 404，用 Bun.file 流式发。
- 健康检查明细 details.market：lastSignedAt、lastPublishError（码）、indexBytes、trimmed（预算与略去的插件数，或 null）、restorePending。

### 3.7 处置、账号、来源与恢复（批准与来源项见 plan/S5.md，其余见 plan/S6.md）

- 批准（F22，见 12 的 K8）：请求带本次一并收录的版本清单，每个版本各记一条审计；清单外的仍待批准。批准后插件的 first_included_at 写上，之后的新版本按规则自动收录。
- 来源（F09）：
  - 版本行记检查时的 repo_id 与规范路径。
  - 自动探测到的来源变化（source_pending_*）与作者提的“改仓库地址”（requested_repo）分两处存。有 requested_repo 时轮询读它的 Atom；“又和钉住的一致就清掉”只作用于自动探测的那一份。读不到数字 id 的来源不进批准队列。
  - 来源待批准是队列里单独的一项，带新旧来源；批准请求带期望来源，与库里的不一致回 409 review_stale。批准在同一事务里更新钉住的来源与 repo_key，并从检查时来源等于新来源的版本里去掉 source 原因，原因空了的改为收录。
  - 版本的待批准原因里有 source 时，要先批来源才能批版本。来源回到钉住值时，分歧期间检查出的待批准版本删掉重查。
- 冻结与解冻（F05，见 12 的 K6）：任一次复核得到 banned 就冻结（原因 account_banned）；管理员可冻结、解冻；转让同时解冻，目标必须登录过市场、最近一次复核未被封禁、受 3 个发布者名的上限约束。冻结与下架的插件，check、recheck、approve 回 409 publisher_frozen。
- accounts 任务（F04）：accounts 表另存每个账号最近一次登录得到的 grant_id 与到期时刻；退出、清会话都不删它，备份副本里清掉。每小时对每个发布者的属主用它复核一次。账号侧先判 banned 再判 revoked 与 expired（first-party.ts:186-188），到期后再过 1 天才清掉凭证（revoke.ts:43），所以覆盖到最近一次登录后约 15 天。限制见 4.1。
- 撤下、下架、恢复、封禁、撤销封禁：每条管理员操作在同一事务写审计；管理员实时复核，并用 assertAdminTxFresh 卡住进事务前的 2 秒。
- 应急命令（都是 shared，只写库，不读私钥）：
  - market ban <id> <range> --reason <理由> [--note <备注>]：成功时标准输出 market.ban_added，并写“已入库，对外文件在服务下次签名后更新，见健康检查”（F23）。
  - market import-bans <索引文件> [--apply]（F12、F13）：同目录要有 <索引文件>.sig，用库里存的本站公钥验签，且签发时刻不早于库里的 last_generated_at（挡住别的环境、被改过、比备份还旧的文件）。缺省只补回封禁并打印差异。--apply 不做任何不可逆的事：库里收录而索引里没有的版本退回待批准（原因 restore），整个插件不在索引里的下架；索引里被裁掉的（olderVersionsOmitted、pluginsOmitted）不当作缺。索引里有、库里没有行的版本插进尝试表重查。库里生效而索引里没有的封禁只列出，不自动撤销。
  - busy_timeout 250 毫秒（db/open.ts:39），撞写锁时退避重试至多 5 次。
- 备份：prepareBackupCopy 清掉 bff_sessions、oidc_states 与 accounts 的 grant_id；backupBlobs 列各版本的 hosted_sha256。恢复步骤是“停服、只换回库文件（保留 market/public）、启动、对 market/public 里那一对跑 import-bans --apply”；整个数据目录丢了时用事先下载的线上索引与签名，**启动前**先放进 market/public，服务才不会拿备份里的内容抢先重签。写进运维手册。

### 3.8 合同包与合同测试夹具（路由草案见 plan/S4.md）

- nb-site-market-contract：MARKET_API_PREFIX = "/api/market/v1"、MARKET_AUTH_PREFIX = "/auth"；路径函数、请求与响应 schema、失败码表（新增 review_stale）；./constants 放上限、理由长度、MARKET_RESERVED_PUBLISHERS（t04 也读）。发布者名的写法规则由模块用 ./neurobook 转出的 isIdSegment 判断，合同包只限长度。
- 合同测试新写假 GitHub（Bun.serve）：多个仓库可指定数字 id、改名回 301、附件 302 到 release-assets、跳到名单外主机、HEAD 开关 404、5xx 与 429、“有标签无 Release、稍后补上”。应用里的 FakeGithub 用不上：合同测试包导入不了应用，且它只有一个录制仓库、没有 HEAD。
- NB_SITE_MARKET_TEST_GITHUB 只在设了 NB_SITE_TEST_CONTROL 时生效，否则 config_invalid（test_only）。测试包用 fflate 现场打包、用 node:crypto 按 Spec 输出 13 自己验签，不导入被测实现。

## 4. Spec 要改的地方（供开发者拍板，不读代码也能看懂）

先定义几个词：
- 主进程：官方站的服务本身，管登录、写库、签名，手里有签名私钥。
- 子进程：主进程为下载并解开作者的插件包而另起的程序，跑完就退出；包有问题顶多把它弄崩，不连累主进程。
- 同一用户：两个进程在 Linux 里用同一个系统账号运行，文件权限对它们一视同仁。现在镜像里所有进程都是 bun 这个账号。
- 复核凭证（grantId）：作者登录市场时账号站发给市场的一张凭证，市场拿它问账号站“这个人现在还正常吗”，14 天有效。
- 冻结：一个发布者名下的插件不再收录新版本，已收录的不动。
- 钉住的来源：市场第一次读到仓库时记下的数字仓库 id 与 owner/repo 路径，之后每次比对。
- 索引与签名文件：市场发给应用的插件清单，以及证明它出自官方的签名。应用最多读 8 MiB 的索引。

### 4.1 输出 4：作者被封后冻结发布者

- 现状：市场只能拿复核凭证去问；账号站没有“按用户查状态”的接口。
- 能做到：作者最近一次登录市场后约 15 天内被封的，一小时内冻结（凭证 14 天有效，过期后账号站再留 1 天）。更晚被封、又不来登录的，市场不知道，他的新 Release 照常自动收录。账号库从备份恢复后凭证全部失效，要等作者重新登录市场才恢复这项能力。
- 真做到的代价：甲，账号模块加一个只给自家站点用的“按用户查状态”接口，另开一个小 Task（改 site.oauth-provider 的合同、账号模块加接口与测试）；乙，不改账号站，改成“15 天没登录市场的作者，新版本一律转待批准”，代价是不常登录的作者每次发版都要等管理员。
- 推荐：本 Task 做到 15 天，Spec 写明这条限制；运维手册写“在账号站封作者时，同时在市场冻结他的发布者”；另开 Task 做甲。

### 4.2 “子进程读不到签名私钥”（时序与寿命一节）

- 现状：子进程与主进程是同一用户。只读挂载的私钥文件它照样能读；它还能直接改 market.db（插一条“已收录”，主进程 15 秒内就会替它签进官方索引），能读账号库。所以子进程现在只隔离“资源耗尽与崩溃”，不是安全边界。前提是坏包先得在子进程里执行代码：子进程只解包、不运行包里的代码，要攻破得靠解包库或 Bun 本身的漏洞。
- 能做到：子进程从环境变量、参数、继承的文件描述符都拿不到私钥；主进程启动时设“不可转储”，子进程读不到主进程的内存。
- 真做到的代价：甲，Landlock（Linux 自带的自我限制）：子进程启动后只许自己读写临时目录，约 150 行加测试；要求服务器内核 5.13 以上且容器放行相关系统调用，部署机没验证过。乙，容器以 root 启动、给子进程换一个用户：要改镜像与启动流程，Bun 能否给子进程设用户没验证过。
- 推荐：Spec 改为“子进程不经环境变量、参数或继承的描述符得到私钥；同一用户下的任意代码执行不在防范之内”，并写进“不承诺”；另开 Task 做甲，优先级中等：解包库一旦出漏洞，就等于能签任意索引。

### 4.3 输出 16：“不论服务进程当时是否在运行，一分钟内体现”

- 现状：对外文件只由服务进程发；服务没在运行时，没有人发文件。
- 能做到：服务不在时命令行照样写进库，下次启动、开始受理请求之前签进去。签名被拒（本机时钟回退一天以上）期间，新封禁发不出去。
- 真做到的代价：命令行自己签名并改写对外文件，于是命令要读私钥，“只有服务进程写对外文件”的单写者保证也没了；而且服务不在时要有别的程序对外发文件，例如改由 Nginx 直接从数据卷发，要改部署。
- 推荐：改为“服务运行且签名成功时一分钟内体现；服务没在运行时，在下次启动、受理请求之前体现”。

### 4.4 索引大小（上限表与输出 12）

- 现状：Spec 没有限。包说明的显示名、说明、extra 等字段没有长度上限，一份可近 1 MiB，原样进索引；9 个这样的版本就超过应用的 8 MiB。超了之后所有应用刷新失败、沿用旧缓存，新封禁发不出去，服务端自己还照常签名。正常增长（版本只增不减）也会慢慢逼近。
- 能做到：单个版本项至多 8 KiB，超出记检查不通过；封禁总在、永不裁剪；索引到 6 MiB 告警，超过 7.5 MiB 时按每个插件的字节预算裁掉较老的版本，版本最多、最大的插件先受影响；每个插件只剩一个版本仍放不下时（约几百个以上插件）按收录从新到旧略去整个插件，索引照发。
- 代价：被裁后，用旧版 NeuroBook 的人可能找不到能装的老版本；被整个略去的插件，应用会写“市场里已没有这个插件”。
- 定下：上限表加“单个版本项 8 KiB”“封禁范围串 256 字符”“索引告警 6 MiB、超过 7.5 MiB 裁剪”；输出 12 加一句“放不下时裁掉较老的版本、再略去较新收录的插件，封禁总在”。

### 4.5 输出 5：读 Release

- “Release 标为预发布”从 releases.atom 读不出来（录制样本里没有结构化标记）。真做到只能调 GitHub 的 REST API（Spec 不许，匿名每小时 60 次）或解析 Release 网页（GitHub 一改版就坏）。推荐删去，只按版本号带“-”判断，与应用一致；作者文档写明“手动勾了预发布、版本号却不带 - 的会被收录”。
- “从新到旧，碰到已处理过的就停”会让暂时失败的旧版本永远漏掉（新版本先成功、旧版本超时，下一轮一碰到新版本就停）。推荐改为“atom 列出的版本里，没有记录的都处理；暂时失败的按尝试记录下一轮再试”。
- 没有 nbook-plugin.json 的标签（作者推了标签、Release 还在构建）：推荐 24 小时内反复再试，之后按应用的口径跳过，不算“用过”。

### 4.6 输出 2：同一个仓库只能登记一次

- 现状：登记时不验证仓库归属。任何人用自己的发布者名登记别人的仓库，原作者就报 already_registered，而且 Spec 里没有删除或释放登记的操作；作者打错仓库名也会把自己的插件 id 烧掉。仓库改名后用新路径还能再登记一次。
- 推荐：改为“第一次有版本的包说明 id 与登记一致时，登记才算验证过并独占这个仓库（按数字仓库 id）”；没验证过的登记作者可删、管理员可释放；验证过的可以“改仓库地址”，走来源待批准。代价：两个没验证的登记可以同时指向一个仓库，但只有包说明 id 对得上的那个能收录。

### 4.7 输出 20 与已知限制：从备份恢复

- 现状：恢复到旧库后，备份之后做的撤下、下架、撤销封禁、冻结、转让、拒绝都回滚了；服务一启动就把撤下过的版本重新签进官方索引。Spec 只提了补回封禁。
- 能做到：服务发现盘上已签出的索引比库新时不重签（继续发原来那份）；import-bans 用带签名的线上索引补回封禁，加 --apply 时把缺的版本退回待批准、缺的插件下架。撤销过的封禁、冻结、转让、拒绝仍会回滚，只列出或靠人工。
- 真做到的代价：要一份不随备份回滚的处置日志，恢复后重放；这是新的数据路径，还要定它自己的备份与损坏处理。
- 定下：输出 20 改为上面的行为（命令多要一个签名文件）；已知限制写明其余会回滚；运维手册写恢复步骤。

### 4.8 输出 1：冻结与转让

- 现状：只写了“冻结，只有管理员能转让”。误封或解封之后发布者永远冻结，没有操作能解开。
- 推荐：管理员可解冻；转让同时解冻；转让目标必须登录过市场（市场不读账号库）、没被封、没超过 3 个发布者名。

### 4.9 输出 3 与 7：批准看到的和批准生效的要一致

- 来源变化成为队列里单独的一项，批准时核对管理员看到的新来源，库里已经又变了就回 409 review_stale（失败表加这一码）。
- 批准一个首发版本时，一并收录管理员在队列里看到的那些版本，清单外的仍待批准（见 12 的 K8）。

### 4.10 其余补缺（照改，不需拍板）

- market 输出 15 要健康检查报签名时刻，operations 边界一节说响应体不含内部细节：operations 改成“不含路径、密钥与请求内容”，details 只放时刻、码与计数。
- 输出 6.4 补“入口文件齐全、消息目录合格”，与应用安装一致。
- 输出 10 与验收 7 的“通知作者”改成“作者在控制台看到撤下与原因”（市场没有发信能力，D6）。
- hosted 模式补副本时 sha256 对不上（作者覆盖过附件）：继续用外链，记 hosted_problem，管理页可见，不自动撤下，也不再重下（D4）。
- 配置表补 NB_SITE_MARKET_OIDC_INTERNAL_URL（同小说站）与只给测试用的 NB_SITE_MARKET_TEST_GITHUB；新增“定时任务”一节列 poll、publish、links、hosted、accounts、purge。
- 版本状态表补“收录退回待批准”（只由恢复后的 import-bans --apply 触发，原因 restore）。
- 失败码：publisher_frozen 的含义加“发布者冻结或插件下架时检查、批准也回它”。

## 5. 其余 Spec 与文档改动

- site/market.md 与 site/operations.md 在 S0 改（主工作区 master，不在分支上提交）：第 4 节各项按开发者的决定写入。
- site/operations.md：输出 4 就绪检查加 details；输出 16 市场为第五个模块，停止宽限比停止时限多 13 秒；命令表写模块命令可分组、带选项；数据目录布局加 market.lock、market.db、market/（public、tmp）、blobs/market/；问题词加 test_only；serve 另查只在启动时要的配置（checkServe）。
- packages/nb-site-server/AGENTS.md：包数十四改十七，依赖表、停止宽限、镜像环境变量；根目录 AGENTS.md、packages/AGENTS.md、docs/modules/monorepo-boundaries.md 加三个新包；nb-plugin-format 的 AGENTS.md 写子路径表与 ./neurobook 的规则。
- 运维手册：恢复顺序、封号时同时冻结、签发时钟卡死的处置、私钥文件要让容器里的 bun 用户可读。
- 作者文档：plugin-sdk README 加“上架官方市场”，含预发布判断与“推标签到 Release 建好之间不算失败”。
- 不改：ADR；runtime 的 plugin-marketplace 与 plugin-sources（客户端读法不变）。

## 6. 切片（每片单独提交，细节与自跑验证见 plan/<切片>.md）

- S0 改 Spec：开发者答复第 12 节之后。不碰代码，与 S1、S3 互不阻塞。
- S1 nb-plugin-format 搬入（3.1）：规则写死、有测试兜底，交 Sonnet coder，先 dry run。
- S2 抽出 nb-site-bff（3.3）：先加小说站会话回归测试，再抽包；单独一个提交，小说站合同测试通过后再往下。主会话做。
- S3 入口（3.2）：market 入口与配置、checkServe、命令分组与选项、worker 分流、健康检查明细、白名单；用夹具模块测通；量 worker 基线内存。
- S4 合同包与骨架（3.4、3.6 的发布部分、3.8）：配置、迁移、登录、发布者、登记、只读视图、审计、备份钩子、publishNow 与签名（先签空索引）、快照核对、对外文件。
- S5 收录流水线（3.5）：Atom、候选与尝试表、子进程、状态机、批准队列（含来源项）、重新检查、单飞、限流与队列、白名单、密钥扫描、索引上限。
- S6 处置与命令（3.7）：撤下、下架、恢复、封禁、撤销、转让、冻结与解冻、两条命令、accounts 任务。
- S7 副本与外链：hosted、links 两个任务与磁盘余量。
- S8 收口：文档、镜像冒烟加一轮启用市场的启动、合入前验证。
- 顺序：S1 与 S3 并行（S1 在 coder 自己的 worktree）；S2 在 S4 前；S4 到 S7 依次。

## 7. 验收映射（site.market）

| Spec 编号 | 覆盖 |
|---|---|
| 输出 1、2；401、403 与 publisher_taken、publisher_limit、plugin_limit、already_registered | contract market-accounts.test.ts（S4 后转绿）；模块 publishers.test.ts（近似名两条规则、保留名、计数并发） |
| 输出 3，验收 3 | contract market-source.test.ts（含 review_stale） |
| 输出 4、18、21 | contract market-moderation.test.ts（S6 后转绿；账号站真实管理员接口封号，含“封禁后先退出”）；模块 accounts.test.ts |
| 输出 5 到 9、11，验收 1、2、8 | contract market-publish.test.ts；模块 check.test.ts（尝试表、旧版本暂时失败后仍处理、包说明 404 宽限、写结果条件、子进程各结局） |
| 输出 10，验收 7 | contract market-distribution.test.ts |
| 输出 12 到 16，验收 5 | contract market-signing.test.ts；模块 index.test.ts（字节稳定、上限与裁剪、快照核对） |
| 输出 17，验收 6 | contract market-distribution.test.ts |
| 输出 19、20，验收 4、9 | contract market-moderation.test.ts（含一条不用 jobs/run、实等 60 秒内封禁进索引）；模块 import-bans.test.ts（撤销后重封、--apply） |
| 配置 config_invalid | contract market-config.test.ts（含私钥读不了、test_only） |
| operations 输出 16 | contract operations.test.ts 启用与不启用两轮，含备份 |
| plugin-marketplace 输出 18 | 模块 index.test.ts：用客户端同一份 verifySignature 与 readMarketplace 读服务端写出的文件 |

## 8. 验证

- 每片：bun run test:affected --package <改动的包> --with-consumers --typecheck；各片另跑的见 plan/<切片>.md。
- 开工前记基线：起点上跑 novels.test.ts、oauth-first-party.test.ts、operations.test.ts。
- 合入前一次：nb-site-contract-tests 下全部 market-*.test.ts 加 operations.test.ts、novels.test.ts，共 9 个文件。超过 8 个的理由：要消除“抽出 BFF 包与新入口有没有碰坏小说站和装配”的不确定。这是 bun test，不经 Playwright 的 NB_E2E_WIDE 门，汇报里照样写明理由。
- 镜像：干净克隆里 build:image --no-docker，用 server.js 跑合同测试与 smoke:image；确认 Bun.main 分流到 worker，量 worker 处理 32 MiB 包时的峰值内存与主进程内存之和低于 768 MiB 留 25% 余量。
- 改动后只重跑受影响的 market-*.test.ts 与失败用例。
- 不验：真实 GitHub 只在 S5 跑一次只读探针（Atom 的 id、301、附件跳转、HEAD），结果进 evidences；与预发布环境的应用联调放上线步骤。

## 9. 测试分工

- 主会话写：模块单测（候选与尝试表、写结果条件、索引字节与上限、签发时刻、快照核对、子进程各结局、import-bans 差异）与 BFF 回归测试。
- Sonnet 子代理写合同测试：自己的 worktree，只改 nb-site-contract-tests，照 Spec 与合同包写、不读实现。用例先于实现：上一片合入后写下一片的用例，先失败，下一片做完转绿。
  1. S3 合入后：假 GitHub、造包工具、market-config、market-accounts（对应 S4）；
  2. S4 合入后：market-publish、market-source（对应 S5）；
  3. S5 合入后：market-moderation、market-signing（对应 S6）；
  4. S6 合入后：market-distribution（对应 S7）。
- 共同照着写的可观察状态（写进合同包或 Spec）：版本的 state、failure.code、failure.host、checkedSource；插件的 verified、transientReason、checkError、lastCheckAt、checking、sourcePending、waitingTags（没有包说明的标签）；就绪检查的 details.market 四项；日志事件 market.sign_refused、market.sign_stale、market.index_large、market.index_too_large、market.ban_added。

## 10. 不做与风险

- 不做：网页（t04）；账号模块按用户查状态（4.1 甲）；Landlock 或换用户（4.2 甲、乙）；杀毒；换钥工具。
- 签发时钟卡死：本机时间跳到未来并签过一次后会一直拒签到时间追上。运维手册写处置：核对时间后清掉 last_generated_at 与盘上签名文件，接受客户端把这份当回放拒收。不做命令。
- 小说站会话回归：兜底是 S2 先加的“旧哈希域插行、旧 Cookie 请求 200”回归测试（真实进程）加哈希固定值断言。
- 子进程内存：S3 量基线；基线超过 150 MiB 就改成打包时另出一个只含 nb-plugin-format 与扫描代码的入口文件。
- 合同测试拨钟：测试控制只能往前拨（test-control.ts:75）。验收 5 的“拨回”：往前拨一天多签一次，再重启 serve，偏移归零；用例先后排好，免得前面拨过的钟让后面的签名被拒。
- 镜像打包：nb-plugin-format 新的三方依赖要能打进单个 server.js，S1 与 S8 各验一次。
- 重建索引的耗时：S4 造 1 万个版本实测一次；超过 200 毫秒再考虑分帧。

## 11. 与独立设计（evidences/design-alt.txt）的对照

| 点 | 草稿 | 独立设计 | 结论 |
|---|---|---|---|
| 抽登录代码 | 抽包 | 抽包、留薄适配层 | 一致，采纳适配层（auth/ 外改 0 处） |
| BFF 的失败 | 包里自己的类 | 模块注入失败工厂 | 采纳独立设计：已核实 instanceof NovelsFailure 会把包的类吞成 404 |
| 会话回归测试 | 写死常量的单测 | 旧哈希域插行请求 200 | 采纳独立设计，常量断言也留 |
| 消息目录与缺入口检查 | 没有 | 搬进来 | 采纳：已核实客户端安装会拒（inventory.ts:124、357） |
| 主机白名单 | download 加 route、allowHost | 包在外层的 fetch | 采纳独立设计：已核实不配镜像时 fetch 看到的就是逻辑地址 |
| 子路径粒度 | 6 个 | 11 个 | 推荐 7 个，分歧见 K1 |
| 旧路径 | 留转出口，导入改 0 处 | 直接改，约 114 处、55 个文件 | 分歧，见 K1 |

## 12. 待开发者决定

开发者 2026-12-11 定：K2 到 K9、K11 都按推荐（原话“可以合并，都按照推荐”）；K1、K10 此前已照推荐定、同日追认。K2、K3 里“另开任务”的两件是 t06、t07。下面各项保留当时的候选与理由。深入审查之后 K5、K9 的做法按 4.4、4.7 改过（待确认清单第 12、13 行），以第 3、4 节为准。

每项给推荐与理由；第 4 节有背景的只写结论。

- K1 （已照推荐定，待确认清单第 10 行，可改判）共用代码搬走后应用里的旧路径。甲，直接改全部导入：约 114 处、55 个文件（含测试与 plugin-sdk），一个机械提交。乙，旧路径留一行转出口：导入改 0 处，但同一份代码有两条导入路径，以后要记着清。推荐甲：t05（插件页重做）排在 t02 之后、还没开工，现在改冲突最少；转出口是要另记的债。乙只在届时撞上并行分支时用。导入处数取自独立设计，S1 的 dry run 会给出实数。同一项里还有子路径粒度：草稿 6 个（按用途粗分）、独立设计 11 个（每个源文件一个，导入最直观）、本稿 7 个（按使用方分组，比 11 个少 4 个公开入口，比 6 个多出 ./manifest-file 以收进消息目录检查）；推荐 7 个。
- K2 输出 4 封号冻结（4.1）。推荐本 Task 做到“最近一次登录后约 15 天”，Spec 写明限制，另开 Task 给账号模块加按用户查状态的接口。理由：不改账号站的合同就能上线，且不让不常登录的作者每次发版都等审批。
- K3 子进程隔离（4.2）。推荐 Spec 改口为“不经环境变量、参数、描述符拿到私钥”，本 Task 加“不可转储”，另开 Task 做 Landlock。理由：真隔离依赖部署机内核与容器设置，都还没验证；现状要如实告诉 Spec 的读者。
- K4 输出 16 服务不运行时（4.3）。推荐改成“下次启动、受理请求之前”。理由：服务不在时没有人发文件，原话做不到。
- K5 索引上限（4.4）。推荐单项 8 KiB、6 MiB 告警、7.5 MiB 起每插件只列最近 10 个并逐级降。理由：保证封禁总能发出去；代价只落在版本极多时的老版本用户。
- K6 冻结与转让（4.8）。推荐加“解冻”，转让同时解冻，目标须登录过市场、没被封、没超 3 个名字。理由：自动任务触发的冻结不能只能靠改库解开。
- K7 仓库独占（4.6）。推荐改为“包说明 id 对上之后才独占仓库”，未验证的登记可删可释放，加“改仓库地址”。理由：现在谁都能用一次登记永久占住别人的仓库。
- K8 批准的范围。甲，批准请求带管理员看到的版本清单，只收这些，各记一条审计；乙，批准一个即收这个插件全部只因首发待批准的版本。推荐甲。理由：首发审核是唯一的人工关口，管理员看队列到点批准之间新到的版本不该一起进。
- K9 从备份恢复（4.7）。推荐 import-bans 加 --apply，按恢复前的线上索引对齐撤下、下架与封禁，运维手册固定顺序。理由：撤下的版本多半是出事的版本，不能随恢复重新签进官方索引。
- K10 （已照推荐定，待确认清单第 11 行，可改判）应急命令写法（D5）。甲，入口加分组与选项，Spec 不改，写法是 nb-site market ban <id> <范围> --reason <理由>；乙，Spec 改成平铺的 nb-site market-ban <id> <范围> <理由>。推荐甲：入口本来就要为市场改，import-bans 的 --apply 也要选项。
- K11 输出 5 读 Release（4.5）。推荐删“标为预发布”、改“碰到已处理就停”、没有包说明的标签宽限 24 小时。理由：前者读不出来，后者会永久漏版本。

上线前要开发者亲自做（不挡开发）：
- 账号站登记 OIDC 机密客户端，回调 https://market.neurobook.net/auth/callback，开 firstPartySessionIntrospect。
- 服务器上用 nbooke market keygen 生成代号 1 的钥：私钥只读挂载并让容器里的 bun 用户可读；公钥交给发布 live: true 的应用版本；备用钥离线生成、离线保存。
- market.neurobook.net 的 DNS、证书、Nginx 虚拟主机；Compose 加 NB_SITE_MARKET_* 与私钥挂载，stop_grace_period 改成停止时限加 13 秒。

自主决定（实现层，可改判；待确认清单第 10 行指到这里）：抽出 nb-site-bff；nb-plugin-format 加 ./neurobook 与 ./manifest-file；就绪检查加 details；入口加 checkServe；poll 60 秒、publish 15 秒；子进程崩溃 3 次记检查不通过、内存上限按实测定；索引不缩进、ETag 取 sha256 前 32 位；全站检查队列每账号至多 10 项。
