---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.operations
owners:
  - nb-site-server
---

# 官方站：运行与部署

## 目标与非目标

官方站的进程入口给部署的人与合同测试用：按环境变量启动一个装着账号、统计、反馈三个模块的服务，执行迁移，创建第一个管理员，回答健康检查，发官方站的网页。模块各自的行为见 [`site.accounts`](accounts.md)、[`site.telemetry-ingest`](telemetry-ingest.md) 与 [`site.feedback`](feedback.md)。

不承诺：

- 不支持同一份数据由两个进程同时服务：一个数据目录同一时间只有一个服务进程。
- 不做热重载配置：改配置要重启。
- 不回滚数据库：换回上一个版本只换程序，见输出 7。
- 备份只在本机：数据目录所在的主机丢失时，备份一起丢。
- 发网页时不压缩响应、不发校验头（`ETag`、`Last-Modified`）、不处理 `Range`：压缩与 TLS 一样由前面的反向代理做。
- 就绪检查不探测磁盘空间：磁盘写满时它仍可能回 200，写入由各模块自己的接口报错。

## 术语与参与者

- **数据目录**：放各模块的库文件与备份的目录，由配置给出。
- **模块**：账号、统计、反馈（[`site.feedback`](feedback.md)），各有自己的库文件与迁移。
- **部署的人**：能在主机上运行命令、设置环境变量的人。
- **版本相邻**：两个发布版本之间没有别的发布版本。

## 输入与前置条件

命令（由进程入口包提供的程序 `nb-site` 的子命令，下文用作用称呼）：

| 命令 | 子命令 | 作用 |
|---|---|---|
| 启动 | `serve` | 校验配置、执行迁移、监听端口 |
| 只迁移 | `migrate` | 校验配置、执行迁移后退出 |
| 创建管理员 | `create-admin` | 创建一个管理员账号，或把已有账号的密码重置；密码从标准输入读 |
| 备份 | `backup` | 把各模块库文件的一致副本写到备份目录（反馈模块的库去掉逐份答卷，见 [`site.feedback`](feedback.md)） |
| 旧站导入 | `legacy-precheck`、`legacy-import` | 预检旧站快照、把它导入账号模块的空库，见 [`site.legacy-import`](legacy-import.md) |
| 市场应急 | `market ban`、`market import-bans` | 不经网页封禁、从索引补回封禁，见 [`site.market`](market.md) |

配置只来自环境变量；程序不读工作目录里的 `.env` 文件：

| 配置 | 变量 | 必填 | 含义 |
|---|---|---|---|
| 站点地址 | `NB_SITE_URL` | 是 | 对外的 HTTPS 根地址，不带路径；用作 Cookie 的作用域与 OAuth 的签发者（签发者 planned） |
| 遥测写入口地址 | `NB_SITE_TELEMETRY_URL` | 装着统计模块的进程必填 | 三个写入口对外的 HTTPS 根地址，不带路径；主机名与站点地址不同 |
| 数据目录 | `NB_SITE_DATA_DIR` | 是 | 见术语；绝对路径，必须已经存在并可写，程序不替部署的人创建 |
| 会话密钥 | `NB_SITE_SESSION_SECRET` | 装着账号模块的进程必填 | 至少 32 个字符，按 Unicode 码点计 |
| 监听地址 | `NB_SITE_HOST` | 否 | 缺省 `127.0.0.1`，只监听本机回环；只收 IP 字面量，不收主机名 |
| 监听端口 | `NB_SITE_PORT` | 否 | 0 到 65535 的整数，缺省 8080；0 表示由系统挑一个空闲端口，实际地址见输出 2 的监听日志 |
| 可信代理 | `NB_SITE_TRUSTED_PROXIES` | 否 | 允许提供转发头的对端：IP 地址或地址段（`地址/前缀长度`），逗号分隔；缺省为空（不信任任何转发头） |
| 备份保留份数 | `NB_SITE_BACKUP_KEEP` | 否 | 至少为 1 的整数，缺省 7 |
| 停止时限 | `NB_SITE_SHUTDOWN_TIMEOUT_MS` | 否 | 停止时等在途请求的上限，1 到 2147483647 的整数，缺省 10000 毫秒 |
| 测试控制口令 | `NB_SITE_TEST_CONTROL` | 否 | 只给合同测试用：设了它，进程才提供输出 11 的测试控制入口，值是调用时要带的口令：32 到 256 个字符，只含大小写字母、数字、`-`、`_`（它要原样放进请求头）；只许在监听地址是本机回环（`127.0.0.0/8` 或 `::1`）时设。生产环境与镜像都不设 |
| 前端产物目录 | `NB_SITE_WEB_DIR` | 否 | 官方站网页的构建产物；绝对路径，必须是已经存在、里面有 `index.html` 的目录（`index.html` 经符号链接落到目录之外、或读不了，都不算有）；目录在启动时解开一次，换了指向要重启。设了才发网页（输出 12），不设时不发，未知地址照旧 404；镜像里设好 |
| 小说站地址 | `NB_SITE_NOVELS_URL` | 否 | 小说站对外的 HTTPS 根地址，不带路径，主机名不得与站点地址、遥测写入口地址相同；设了才装配 `novels` 模块与对应主机入口，未设时完全不建库、不持锁、不影响就绪检查与备份 |
| 小说站前端产物目录 | `NB_SITE_NOVELS_WEB_DIR` | 否 | 小说站网页的构建产物目录，校验规则同 `NB_SITE_WEB_DIR`；仅在设了 `NB_SITE_NOVELS_URL` 时生效 |
| 市场地址 | `NB_SITE_MARKET_URL` | 否 | 市场对外的 HTTPS 根地址，不带路径，主机名不得与站内其它入口相同；设了才装配 `market` 模块，规则同小说站地址 |
| 市场前端产物目录 | `NB_SITE_MARKET_WEB_DIR` | 否 | 校验规则同 `NB_SITE_WEB_DIR`；仅在设了 `NB_SITE_MARKET_URL` 时生效 |
| 各功能开关与时限 | `NB_SITE_<模块>_*` | 否 | 见各模块的 Spec |

请求按主机名分到两处：主机名与遥测写入口地址相同的请求只到三个写入口与 [`feedback.protocol`](../feedback/protocol.md) 的两个地址，其余的到站点的接口。比较不分大小写、不看端口、忽略末尾的一个点。请求里读不出主机名（没有 `Host`，或 `Host` 不合语法）时回 400 `bad_request`，健康检查也不例外。两个健康检查在任何读得出的主机名上都可用；部署时只让本机回环访问它们：反向代理对外回 404。写入口所在的反向代理不记访问日志；它的错误日志不带客户端地址，或单独成文件并在 3 天内轮转。这两条由部署配置做到（见实现合同）。

来源地址（模块用它做限流与去重）这样取：对端不在可信代理里时就是对端的地址。对端在可信代理里时看它给的 `X-Forwarded-For`：从最右一跳往左，取第一个不在可信代理里的地址，它左边的内容不看；每一跳都可信时取最左的一跳。每一跳只认 IP 字面量，不认带端口的写法；走到的那一跳不是合法地址，或可信的对端没给这个头时，取不到来源地址。取到的地址按它的值写成一种写法：IPv4 映射的 IPv6 地址（`::ffff:1.2.3.4` 与 `::ffff:102:304` 两种写法）当作 IPv4，其余的 IPv6 用小写的压缩写法；同一个地址的不同写法因此是同一个来源。（planned）对端不在可信代理里、请求却带着 `X-Forwarded-For` 时（可信代理表漏配的典型特征），每进程每分钟至多记一条 `client_address.untrusted_forwarded` 诊断，不带地址；公开目录的限流计数在市场健康检查里可见（[`site.market`](market.md) 失败与恢复）。

## 输出与可观察行为

1. **配置校验。** 启动、只迁移、创建管理员、备份在做任何事之前校验配置；缺必填项或取值不合格时写一行说明到标准错误、以非零码退出，不监听端口、不改数据目录。这一行是一个 JSON 对象，至少带 `code` 与 `problems`；`problems` 的每项是 `{"name": 变量名, "problem": 问题词}`，问题词见“失败与恢复”；其中不出现任何变量的取值。创建管理员只校验入口自己的配置与账号模块的配置，不要求统计模块的变量。
2. **迁移先于服务。** 启动先对每个模块执行还没执行过的迁移，全部成功后才监听端口。某一条迁移失败时进程以非零码退出、不监听端口；已经成功的迁移保留。每执行一条迁移，日志里有一行 `{"event":"migration.applied","module":模块,"migration":迁移的名字}`；开始监听时有一行 `{"event":"site.listening","url":实际监听的地址}`，地址形如 `http://127.0.0.1:43127/`。
3. **存活检查。** `GET /health/live` 在进程能响应时回 200 `{"status":"live"}`，不查数据库。
4. **就绪检查。** `GET /health/ready` 在每个模块的库都能取得写锁并读到迁移记录、且本版本带的迁移都已执行时回 200，响应体是 `{"status":"ready","modules":{<模块>:"ready"}}`；否则回 503，响应体的 `status` 是 `not_ready`、`code` 是 `not_ready`，`modules` 里逐个写明每个模块的状态（`ready`、`not_ready` 或下文的 `transaction_stuck`），不含路径与密钥。响应体可以另带 `details.<模块>`，只放时刻、码、计数与是非标记，不含路径与密钥。库里有本版本不认识的、更新的迁移时仍算就绪。检查不等锁：库被本进程之外的写者占着时立即回 503。本进程的业务连接正在事务里时算就绪（这时看不出进程外是否另有写者占着写锁）；同一个模块连续 30 秒每次检查都是这样时回 503，该模块写 `transaction_stuck`（只按每次检查看到的状态算，不区分是不是同一个事务）。同一秒内的多次检查可以得到同一个结果。
5. **创建管理员。** 参数是 `create-admin <用户名> [邮箱]`。用户名不存在时创建一个角色为管理员的账号；没给邮箱时填占位邮箱并标“邮箱待补”（写法同 [`site.legacy-import`](legacy-import.md)）。已存在时重置它的密码、把角色设为管理员、解封，并让它的全部会话失效；给的邮箱忽略。新建的管理员第一次登录后要先补交同意（[`site.accounts`](accounts.md) 输出 10）。每次成功写一条操作者为命令行的审计记录（[`site.admin`](admin.md) 输出 8）。密码只从标准输入读，不回显、不写日志，等密码时在标准错误写一行提示；标准输入是终端时密码输两次，两次不一致以 `invalid_argument` 失败，还没输入内容时按 Ctrl-D 视为取消、以 `interrupted` 结束。成功时标准输出一行日志，`event` 是 `identity.admin_upserted`，至少带 `userId`（账号 id）与 `created`（新建为 true、已存在为 false）；失败时非零码退出。还没做完就收到 `SIGTERM` 或 `SIGINT`（例如停在等密码输入的地方）时不改任何账号，以 `interrupted` 结束。
6. **备份。** 备份命令在服务运行期间可以执行；写出的每个库副本本身是可以打开的一致快照。统计模块的原始上报不在副本里。备份目录里超过保留份数（缺省 7）的旧副本被删除，刚写出的这一份不在删除之列；清理只动名字是备份时间的目录，部署的人放在备份目录里的别的东西不动。备份目录与每一份备份在新建时只让运行备份的用户读写（已有的目录不改权限）。成功时日志里有一行 `{"event":"backup.done","name":这一份的目录名,"modules":[…]}`。还没写完就收到 `SIGTERM` 或 `SIGINT` 时以 `interrupted` 结束，写到一半的那一份不算备份：失败或被打断时当场删掉；进程被强行结束而留下的，下一次备份开始时先清掉。删不掉时记一行警告、不改变这一次的结果，留到下一次备份开始时再清。
7. **相邻版本可互换。** 本版本执行过迁移之后，上一个版本的程序在同一个数据目录上仍能启动、通过就绪检查并正常读写。破坏这一点的结构改动不在同一个版本里发布。账号模块的读写要等上一个版本也有账号接口才验（planned）。
8. **日志。** 进程日志是每行一个 JSON 对象，写到标准输出；每一行在写出时即刷新，带 `time`、`level` 与 `event`。每个请求一行，`event` 是 `http.request`，另有 `requestId`、`module`（健康检查、测试控制入口与没有模块接的请求记 `site`，网页记 `web`，见输出 12）、`method`、`path`、`status`、`durationMs`，不含查询串、请求头、请求体与凭据；读不出主机名的请求 `path` 为 null。请求编号由服务生成，不取请求方给的值；响应头 `X-Request-Id` 是同一个编号。请求之外的未处理错误同样写成一行 JSON（`event` 是 `process.fatal`，带错误的类型，不带内容），随后进程按停止的步骤收口并以非零码退出。响应已经交出、响应体还没开始发送时出的错写一行 `http.response_failed`（带错误的类型），请求方得到 500 `internal`，进程照常运行。
9. **停止。** 收到 `SIGTERM` 或 `SIGINT` 后停止接新请求、不再开始新的定时任务运行，等在途请求结束（至多停止时限），再让每个模块收尾（正在跑的任务在模块收尾时收手），最后等正在跑的任务停下；每个模块的收尾与等任务停下各有至多 2 秒，然后以 0 退出。迁移期间收到时，把正在执行的那一条迁移做完、不执行后面的、不监听端口、以 0 退出。停止期间再收到一次信号时，立即断开在途请求、不再等模块收尾，以 0 退出。
10. **失败的输出。** 每个以非零码结束的命令向标准错误写一行 JSON，至少带 `code`，取值见“失败与恢复”；不属于其中任何一种的程序自身的错误，码是 `internal`。这一行不出现变量的取值与数据目录的路径。
11. **测试控制入口。** 合同测试用它验证随时间变化的行为（例如原始上报到期删除、限流的时间窗）。没设测试控制口令时下面两个地址不存在，与别的不存在的地址一样回 404。设了时，启动日志里有一行 `{"level":"warn","event":"site.test_control_enabled"}`；请求要带请求头 `Authorization: Bearer <口令>`，没带或不对同样回 404。两个地址在任何读得出的主机名上都可用，请求体是 JSON，不合格（包括带了多余的字段）时回 400 `bad_request`：
    - `POST /test-control/clock`，请求体 `{"advanceMs": 正整数}`：把模块取到的当前时间往前拨这么多毫秒，回 200 `{"now": 拨过之后的时间}`（Unix 毫秒）。几次拨动累加；只能往前拨。拨动本身不触发定时任务，定时任务仍按真实时间的间隔排。
    - `POST /test-control/jobs/run`，请求体 `{"module": 模块, "job": 任务名}`：立即跑一次这个定时任务，跑完才回 200 `{"status":"done"}`；它正在跑时，等那一次结束再跑；请求一旦受理就照常跑完，调用方断开连接不取消它。没有这个模块或任务回 404 `not_found`；任务出错回 500 `job_failed`，响应体不带错误内容；服务正在停止时回 503 `not_ready`。任务名见各模块的 Spec。
12. **网页与单页回退。** 设了前端产物目录时，站点主机名上的 `GET`、`HEAD` 请求，在健康检查、测试控制入口与各模块的接口都没接的情况下才到这里；遥测写入口的主机名上不发网页。
    - **文件**：路径指的是按 URL 标准规范化之后的路径（点段已消解、反斜杠已当作斜杠，所以 `/../x` 就是 `/x`）。它对应产物目录里的一个普通文件时发这个文件，`Content-Type` 按请求路径最后一段的扩展名；目录不算文件，以 `/` 结尾的路径也不对应文件（这样的路径按下面的单页回退处理，所以 `/x.js/` 回 `index.html`）。路径的某一段解码后是 `.`、`..`，以 `.` 开头，或含 `/`、`\`、空字节（后几种只能来自 `..%2f`、`%5c`、`%00` 这类编码在一段里的写法），某一段编码不合法，或除结尾之外有空段（`//`，含开头的 `//x`）时回 404，不论拼出来的位置在不在目录里；文件经符号链接落到产物目录之外、或读不出（含路径上的目录没有权限）时同样回 404，不论带不带扩展名、不再回退；除了不存在，这些原因都另记一行警告，`event` 是 `web.file_unreadable`，不带路径。不读目录外的任何文件。这一条的 404 只对不在下面四个前缀下的路径：前缀先判。
    - **单页回退**：没有对应文件、最后一段不带扩展名、且路径的第一段（只解码这一段来比）不是 `api`、`.well-known`、`health`、`test-control` 的，回 200 与 `index.html` 的内容，地址不变；带扩展名而没有这个文件的回 404。运行中 `index.html` 不见了时，该回退的地址回 404，同样记一行 `web.file_unreadable`。第一段是这四者之一的地址不归网页管，后面的段写成什么（包括编码不合法）都一样：这几个前缀下没人接的地址（例如 [`site.oauth-provider`](oauth-provider.md) 输出 1 说的身份库的其它地址、没设口令时的测试控制入口）仍与没有网页时一样回 404，日志的 `module` 也照旧。
    - **缓存**：`/assets/` 下的文件（前端构建把带内容哈希的产物放在这里）带 `Cache-Control: public, max-age=31536000, immutable`；`index.html`（含回退）与别的文件带 `Cache-Control: no-cache`。
    - **安全头**：所有网页响应（含网页自己回的 404）带 `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src <见下>; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`、`X-Content-Type-Options: nosniff` 与 `Referrer-Policy: same-origin`。`img-src` 按站点分：账号站是 `'self' data: https:`（资料页的头像地址是用户填的 `https://` 地址，[`site.accounts`](accounts.md) 输出 26），小说站是 `'self' data:`。HSTS 由终结 TLS 的反向代理加。
    - **日志**：每个请求照输出 8 记一行，`module` 是 `web`。
13. **按配置装配小说站入口与停止前中断钩子。** 设了 `NB_SITE_NOVELS_URL` 时，`novels` 模块加入 `serve`、`migrate` 与 `backup` 的活动模块清单：请求按主机名分到 `site`、`ingest`、`novels` 三处（彼此路由隔离，未知主机名仍到 `site`）；`GET /health/ready` 逐个报告活动模块（含 `novels`）；收到 `SIGTERM` 或 `SIGINT` 后在等待在途请求排空之前先通知模块中止长耗时在途上传。未设 `NB_SITE_NOVELS_URL` 时，`serve`、`migrate`、`backup` 与 `/health/ready` 的行为与仅装原三个模块时完全一致。
14. **跨库顺序备份与库外 Blob 自包含恢复。** 启用了含库外对象存储的业务模块（如 `novels`）时，`nb-site backup` 严格先备份业务模块库、最后备份 `identity.db`，保证同一份快照中账号库时间点不早于业务库；快照目录内附带对象引用清单（如 `novels.blobs.json`），并通过同盘去重备份对象池 `<数据目录>/backups/_blobs/` 硬链接保护所引用的不可变文件（跨文件系统退回复制），在校验全部清单对象就绪后才原子发布快照；清理过期快照时同步回收不再被任何留存快照引用的备份池对象。
15. **法律条款构建版本与运行版本一致性。** 前端构建产物根目录附带 `legal-manifest.json`（`schema: "nbook.site-legal-manifest/v1"`、`termsVersion`），`nb-site serve` 启动核对配置时若该清单存在，确认其格式合法且 `termsVersion` 与 `NB_SITE_IDENTITY_TERMS_VERSION` 一致，不一致报 `config_invalid`（`legal_version_mismatch`），格式损坏或路径越界报 `bad_format`；`migrate`、`backup` 与模块命令不受此限。
16. **按配置装配市场模块。** 设了 `NB_SITE_MARKET_URL` 时，`market` 模块按输出 13 的同一套规则加入活动模块清单与主机分流（多一处 `market`），并参加输出 14 的顺序备份：`market.db` 与小说站的库一样先于 `identity.db`；`hosted` 模式下 `blobs/market/` 的副本按同一个对象池保护。签名私钥文件与市场的临时目录不进备份。市场的签名私钥缺失或读不了时启动服务失败（`config_invalid`，问题词 `unreadable`、`invalid`），只迁移、备份与模块命令不读它。模块命令可以分组、带选项。停止时限的推荐值按活动模块数重算。数据目录另有 `market.lock`、`market.db`、`market/public/`（对外的索引与签名文件）、`market/tmp/`，`hosted` 模式下 `blobs/market/`。

## 状态与转换

| 状态 | 进入 | 离开 |
|---|---|---|
| 校验中 | 进程启动 | 配置合格 → 迁移中；不合格 → 退出 |
| 迁移中 | 配置合格 | 全部成功 → 服务中；任一失败 → 退出 |
| 服务中 | 开始监听 | 收到终止信号 → 停止中 |
| 停止中 | 收到终止信号 | 在途请求结束或满停止时限、模块收尾与定时任务停下之后（输出 9）→ 退出 |

时序与寿命：

- 端口在迁移全部成功之前不可连。
- 存活检查从开始监听起可用；就绪检查在库不可读写期间回 503，恢复后回 200，不需要重启。
- 两个启动命令同时对同一个数据目录执行时，后到的以非零码退出，不执行迁移。服务运行期间执行只迁移，同样以 `data_dir_busy` 退出。
- 创建管理员在服务运行期间可以执行；服务没在运行时，它先执行还没执行过的迁移，迁移做完就放开对库的占用再往下做，所以它等密码输入时不挡启动。只迁移正在执行、迁移还没做完时，创建管理员以 `not_ready` 退出。
- 备份不与服务争数据目录的占用；两个备份同时执行时，后到的以 `backup_failed` 退出。

## 副作用与数据

- 数据目录下每个模块一个库文件，另有备份目录。库文件的格式版本由各模块的迁移决定。布局是公开合同的一部分：

  ```text
  <数据目录>/
  ├── identity.lock    # 占用账号模块的库时持有的锁
  ├── identity.db      # 账号模块的库（另有同名的 -wal、-shm）
  ├── telemetry.lock   # 占用统计模块的库时持有的锁
  ├── telemetry.db     # 统计模块的库
  ├── feedback.lock    # 占用反馈模块的库时持有的锁
  ├── feedback.db      # 反馈模块的库
  └── backups/
      ├── backup.lock          # 写备份时持有的锁
      ├── <UTC 时间>/          # 一次完整的备份：identity.db、telemetry.db；目录名形如 20261124T031500123Z
      └── <UTC 时间>.partial/  # 没写完的备份，下一次备份时清掉
  ```
- 不往数据目录之外写文件；日志只写标准输出。

## 失败与恢复

| 码 | 含义 | 部署的人怎么办 |
|---|---|---|
| `config_invalid` | 配置缺失或不合格 | 按说明修正环境变量 |
| `migration_failed` | 某条迁移失败，或库里的迁移记录与本版本对不上；这一行另带 `module`、`migration`（失败不在某一条迁移上时为 null）、`reason`，数据库报了错时还有它的错误码 `dbCode` 与说明 `dbMessage` | 看模块、迁移名与原因；修好后重新启动。原因是 `checksum_mismatch` 或 `out_of_order` 时，说明这个数据目录被别的程序版本迁移过，换回那个版本 |
| `data_dir_busy` | 数据目录已被另一个服务进程占用 | 停掉另一个进程 |
| `data_dir_unusable` | 数据目录里某个模块的锁文件或库文件用不了：不是普通文件、没有权限，或所在的文件系统不支持库要用的日志方式；这一行另带 `module`，系统给了错误码时还有 `errorCode` | 看模块与错误码，修目录里的文件与权限，或换一个文件系统 |
| `not_ready` | 就绪检查不过 | 看响应体里没就绪的模块 |
| `backup_failed` | 库文件不存在或打不开、副本校验不过、另一个备份正在写；这一行另带 `reason`，有关某个模块时带 `module` | 看原因；没写完的备份不算数，重跑即可。原因是 `prune_failed` 时这一份已经写好，只是旧备份没删掉 |
| `listen_failed` | 监听地址与端口绑不上；系统给了错误码时这一行另带 `errorCode`（例如 `EADDRINUSE`） | 换端口或停掉占用它的进程 |
| `start_failed` | 某个模块初始化失败；这一行另带 `module` 与 `errorType` | 看模块名与错误类型，多半是那个模块的配置 |
| `interrupted` | 创建管理员、备份这类“做一件事就退出”的命令在做完之前被停止信号打断；启动与只迁移被停止属于正常退出，不报这个码 | 重新执行 |
| `internal` | 程序自身的错误 | 看日志里同一时刻的 `process.fatal` 行，按缺陷报告 |
| `bad_request` | HTTP 400：请求里读不出主机名；测试控制入口的请求体不合格 | 请求方改请求 |
| `not_found` | HTTP 404：测试控制入口里没有这个模块或任务 | 测试改模块名或任务名 |
| `job_failed` | HTTP 500：经测试控制入口跑的定时任务出错；这一行另带 `module` 与 `job` | 看日志里同一时刻的 `job.failed` 行：定时任务不论按间隔跑还是经测试控制入口跑，出错都记这一行，带 `module` 与 `job` |
| `invalid_argument` | 创建管理员的用户名、邮箱或密码不合规则；这一行另带 `name`（`username`、`email`、`password` 之一）与 `problem`：`missing`（没给）、`invalid`（不合字段规则）、`mismatch`（两次输入的密码不一致） | 按说明改参数或重新输入密码 |
| `email_taken` | 创建管理员时给的邮箱已被别的账号占用 | 换一个邮箱 |
| `unavailable` | 创建管理员时账号模块的库一直被别的进程占着写锁，等了一阵仍写不进 | 稍后重新执行 |
| `module_disabled` | 调用了当前环境未启用模块的专属子命令（带 `module`） | 按该模块要求启用对应配置后再执行 |

`config_invalid` 的问题词：`missing`（没给）、`not_https`、`has_path`（地址带了路径、查询串或片段）、`same_host`（两个地址的主机名相同）、`not_absolute`、`not_directory`、`not_writable`、`too_short`、`not_integer`、`out_of_range`、`bad_subnet`、`not_ip`（监听地址不是 IP 字面量）、`not_loopback`（设了测试控制口令而监听地址不是本机回环，记在监听地址上）、`bad_format`（测试控制口令过长或含不许出现的字符；取值不是规定的写法，例如条款版本不是日期、开关不是 `true` 或 `false`；或前端产物里的 `legal-manifest.json` 损坏/越界）、`not_allowed`（不许出现的环境变量，见 [`site.accounts`](accounts.md) 的配置）、`no_index`（前端产物目录里没有 `index.html`）、`legal_version_mismatch`（前端产物里的 `legal-manifest.json` 条款版本与 `NB_SITE_IDENTITY_TERMS_VERSION` 不一致）、`test_only`（只给测试用的变量出现在没设测试控制口令的环境里）、`unreadable`、`invalid`（要读的文件读不了、内容不是要的格式）。只追加，不改含义。

`migration_failed` 的 `reason`：`invalid_list`（程序带的迁移清单本身不合规则）、`checksum_mismatch`（已执行的迁移被改过）、`out_of_order`（库里的记录与清单对不上：有缺口、乱序或改了编号）、`transaction_ended`（迁移自己结束了事务）、`foreign_key_violation`（迁移做完后留下悬空的外键引用）、`sql_error`（其余的数据库错误）。只追加，不改含义。

`backup_failed` 的 `reason`：`busy`（另一个备份正在写）、`io_failed`（备份目录里建不了或改不了名）、`db_missing`（某个模块的库文件还不存在）、`db_unreadable`（库文件打不开）、`copy_failed`（写副本失败，或刚写出的副本打不开；库文件不是 SQLite 库时也归这一类：只读打开要到第一次读才发现）、`prepare_failed`（从副本里去掉不该备份的内容时失败）、`check_failed`（副本校验不过，或校验时打不开它）、`blob_failed`（模块对象清单非法、对象缺失或为符号链接、入池链接或原子复制与校验失败）、`prune_failed`（这一份已写好，删旧备份或回收 `_blobs/` 对象池失败，含保留清单损坏中止回收；这一行另带 `name`）。只追加，不改含义。

## 边界与兼容

- 公开接口是上面四个命令、配置表、数据目录的布局、输出 1 与输出 2 写明的几行输出、两个健康检查地址，以及输出 12 的回退规则与响应头。新增可选配置不算破坏；改名或改含义要在发布说明里写明。
- 输出 12 不回退的四个前缀是给模块与入口留的地址空间：新模块的接口挂在其中之一下面，不必改回退规则。
- 健康检查不需要登录，响应体不含路径、密钥与请求内容。
- 命令行用法写错（没有这个子命令、缺参数）时的输出不属于公开接口，只保证以非零码退出。
- 测试控制入口是合同测试与被测程序之间的约定，不给部署的人用；换一种实现重写服务时要一并提供，合同测试才能照旧跑。它能改动服务看到的时间，所以有三道限制：不设口令就不存在、设了口令也只许监听本机回环、每个请求都要带口令。

## 验收与 Smoke

1. 从空的数据目录启动：迁移执行、端口可连、就绪检查 200；再次启动不重复执行迁移。
2. 用上一个版本的程序接管本版本迁移过的数据目录：启动成功、就绪检查 200、每日上报可用；登录可用（planned）。持续集成里“上一个版本”取基准提交的程序（planned）；上一个版本还没有的接口不在此列。
3. 服务运行期间执行备份，再用备份的副本单独启动一个服务：账号能登录，副本里找不到原始上报的内容（例如它的上报编号）。
4. 去掉会话密钥启动：非零码退出，端口不可连，标准错误里没有其它密钥的值。
5. 测试控制入口：没设口令时两个地址回 404；设了口令，不带或带错口令时回 404，带对时拨时间得到往前走了的 `now`；设了口令而监听地址不是本机回环时以 `config_invalid` 退出、端口不可连。
6. 网页：设了前端产物目录启动，`/`、`/account` 回 `index.html` 与安全头，`/assets/` 下的文件带长缓存头；`/api/identity/nope`（不在任何模块的挂载下）、`/.well-known/nope`、`/test-control/clock`（没设口令）与 `/x.js` 回 404；账号站的 `Content-Security-Policy` 含 `img-src 'self' data: https:`，小说站的是 `img-src 'self' data:`；`/..%2fpackage.json` 这类编码在一段里的分隔符回 404；遥测写入口的主机名上 `/` 回 404。不设前端产物目录时 `/` 回 404。
7. **小说站按配置启停与三主机隔离**：未设 `NB_SITE_NOVELS_URL` 启动，就绪检查仅含原三个模块、数据目录不生成 `novels.db`；设了 `NB_SITE_NOVELS_URL` 与必填配置启动，三个主机名路由互不串站，备份快照含 `novels.db` 与 `novels.blobs.json` 且还原至空目录后封面完整可读。

Smoke：合同测试包里起真实进程的启动与健康检查用例。

## 实现合同

- 公开入口：程序 `nb-site`（`@notnotype/nb-site-server` 的 bin，以 `bun --no-env-file` 启动；镜像的入口同一个程序），子命令 `serve`、`migrate`、`backup` 与模块登记的命令（`create-admin`）。包不导出代码；模块接进入口的形状是包内的 `SiteModule`。
- owner 是 `nb-site-server`；它依赖两个模块包、两个合同包与 `nb-flock`。模块包只依赖自己的合同包，不反向依赖入口；合同测试包运行时只依赖两个合同包（入口与合同测试包各自的架构用例守着）。
- 就绪检查只在每个库另开的一条不等锁的探测连接上开事务；入口在模块建好之后不在模块的业务连接上执行任何语句。
- 每条迁移在自己的 `BEGIN IMMEDIATE` 里先重读迁移记录再执行；停止时先不再开始新的任务运行，排空后按创建的相反顺序让模块收尾，再等正在跑的任务，最后关库、放锁。
- 备份先写进 `<名字>.partial/`，全部模块写好并校验过才改名；失败行与日志的字段只来自变量名、码、原因词与错误类型，不带取值、路径与说明文字。
- 网页（`src/web.ts`）接在站点子应用的 `notFound` 里，所以模块、健康检查与测试控制入口总是先匹配；文件在给出响应之前整份读进内存，读不出时在这一步就回 404，所以不处理 `Range`，产物里有大文件时要改成流式发。`Bun.serve` 设 `development: false` 并挂 `error` 回调（`site.ts` 的 `responseFailed`）：不设时 Bun 给出带路径的开发版错误页、往标准错误写不是 JSON 的说明；响应体发到一半出错时回调不触发，连接直接断开。
- 生产部署的配置在 [`packages/nb-site-server/deploy/`](../../../packages/nb-site-server/deploy/README.md)：健康检查对外回 404、两个主机名都不记访问日志、错误日志留至多 3 天，由那里的 Nginx 配置与 logrotate 做到。

## 证据

- 批准依据：[官方站重写](../../proposals/official-site-rewrite.md)、[ADR 0059](../../adr/0059-official-site-one-process-split-ready-modules.md)、[ADR 0061](../../adr/0061-official-site-sqlite-file-per-module.md)、[官方站扩展蓝图与官方小说站](../../proposals/site-novels.md)、[ADR 0065](../../adr/0065-official-site-subdomain-expansion-and-first-party-auth.md)
- 实现入口：[`packages/nb-site-server/src/main.ts`](../../../packages/nb-site-server/src/main.ts)、网页 [`src/web.ts`](../../../packages/nb-site-server/src/web.ts)
- 合同测试：[`operations.test.ts`](../../../packages/nb-site-contract-tests/src/operations.test.ts)（含验收 6）、[`web.test.ts`](../../../packages/nb-site-server/src/web.test.ts)、[`site.test.ts`](../../../packages/nb-site-server/src/site.test.ts)、[`foundation.test.ts`](../../../packages/nb-site-server/src/foundation.test.ts)、真实浏览器冒烟 [`e2e/real/site.e2e.ts`](../../../packages/nb-site-web/e2e/real/site.e2e.ts)、[`adjacent-version.test.ts`](../../../packages/nb-site-contract-tests/src/adjacent-version.test.ts)
- Smoke：[`operations.test.ts`](../../../packages/nb-site-contract-tests/src/operations.test.ts)、[`image/smoke.ts`](../../../packages/nb-site-server/image/smoke.ts)
