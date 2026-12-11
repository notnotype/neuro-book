# w00065 t03 实施计划审查 r1

只读审查。路径相对 `packages/neuro-book/src`（计划行号指 plan.md）。结论来自读代码，另做了一次 Vite 最小探针（第 4 条）。

## 1. 必须改：两个新失败码在安装与更新路径上被吞成 `market-unreachable`

- 位置：计划 62 到 75 行（只改 `MarketFailureCode`、`marketAddFailureDetails`、markets 合同）；代码 `plugin-platform/backend/sources/market.ts:31-42`、`sources/failure.ts` 的 `SourceFailureCode`、`plugin-platform/shared/types.ts` 的 `sourceFailureDetails`、`plugins/plugins/web/plugin-status.ts` 的 stageErrors 表。
- 失败情形：官方市场没有可用缓存，镜像换了索引或签名。用户 `plugin install official:a.b` 或按 id 安装，`refreshStale` 拿到 `index-signature-invalid`，`asSourceFailure` 走 `default` 变成 `market-unreachable`，界面写“检查地址、网络或镜像”；`index-expired` 的“检查本机时钟”同样丢失。`default` 分支让 tsc 不会提醒。
- 改法：两个码加进 `SourceFailureCode`、`sourceFailureDetails`、`asSourceFailure` 的分支、stageErrors 与中英 locales；写明 `nbook.plugins/registry`（现版本 9）的失败码变了要不要升版本，Spec“边界与兼容”同步（现在只写了 markets 升 2）。验收映射加 `sources/market.test.ts` 一条：无缓存加坏签名时安装报 `index-signature-invalid`。

## 2. 必须改：“索引没变”的提交在锁里复核不够，换钥时还可能不记代号

- 位置：计划 52、54 到 60 行。
- 失败情形 a：“哈希与缓存相同”是对锁外读到的旧缓存判的。进程 P1 读到缓存哈希 A；P2 随后写入索引 B；服务端又撤回到 A 的内容（误封后立刻撤销，索引字节会回到原样），P1 拿到时刻更新的签名（哈希 A）。锁里只比 `generatedAt` 与代号，P1 通过；实现若照“记失败只改当前内容”的同一写法把签名叠在当前缓存上，签名（哈希 A）就写到了索引 B 上（这一支很窄，下面的 b 更要紧）。之后缓存记的哈希与索引内容不一致，若记的是 A，下次刷新一直判“没变”，B 里的封禁与版本停住。
- 失败情形 b：换钥时索引内容通常没变，走的是“没变”路径。现有代码的这条路只写缓存（`markets.ts` 的 not-modified 分支，`bans:false`）。若实现只在“下载了新索引”时写代号记录，代号 2 接受过后仍接受代号 1，正是换钥要防的旧钥。
- 改法：写明两点。锁里的“没变”提交要求 `current.url` 相同且 `current` 记的 `indexSha256 === file.indexSha256`，不满足就放弃本次（或重走一遍下载）；两条提交路径都先写代号记录。场景 12 的用例要包含“索引不变、只换钥签”。

## 3. 建议改：“缓存最后写就能自愈”不总成立；“没变”时顺手重写封禁文件

- 位置：计划 58 行。
- 失败情形：写完封禁文件（索引 B，含新封禁）、写缓存之前崩溃；之后市场撤销封禁，索引字节回到 A，与缓存哈希相同，判“没变”，封禁文件一直是 B 的，直到索引再变。另外封禁文件被删或损坏时，缓存哈希相同就永远不重写，签名市场的索引几天不变是常态，“封禁消失”会持续很久。
- 改法：“没变”提交时按缓存里的索引重写 `<key>.bans.json`（几 KB）。这样自愈不再依赖写入顺序。

## 4. 建议改：平台档案从带 `node:crypto` 的模块取值，会进浏览器模块图

- 位置：计划 19 到 41 行（包只有 `./signature`，常量与签名实现同文件；`plugin-platform-profile.ts` 取 `MARKETPLACE_SIGNATURE`）。
- 事实：`plugin-platform-profile.ts` 被 `web/host/window.ts`、`plugins/workbench/web/views/registry.ts`、`.../theme-editor/package-io.ts` 导入，文件头写明“只含常量与纯函数，窗口也能导入”。
- 失败情形：最小探针里，Vite 8 构建对“只取常量”的导入给出 `Module "node:crypto" has been externalized for browser compatibility` 并打进空模块；开发服务里是对该代理的解构取值（控制台告警）。当前不致崩，但以后模块顶层一用 crypto 窗口就起不来。架构测试按导入方目录判前后端，档案在 `src` 根，拦不住。
- 改法：分两个子路径：无内置模块依赖的 `./format`（`SignatureFormat`、`MARKETPLACE_SIGNATURE`、上限常量、类型）给档案用，`./signature` 放验签与签名。两者都登记进 `architecture.test.ts` 的 `PLATFORM_ALLOWED_PACKAGES` 与 `PACKAGE_SIDES`。

## 5. 建议改：提交时没核对市场源还是原来那个，`removeCache` 也没说进锁

- 位置：计划 54 到 65 行。
- 失败情形：不带公钥的市场 U 正在刷新（服务端每日检查），用户移除后带 `--key` 重新添加（Spec 给的换钥与启用验签办法），key 与地址都相同。旧刷新随后提交：缓存变成 `signed: null`，封禁文件换成未验签索引里的列表，地址对得上，`readMarketBans` 照收。即未验签数据覆盖了签名市场的封禁。换旧公钥为新公钥时同理（旧钥签的缓存 `signed` 非空，会被当作可用）。下次刷新才自愈。
- 改法：`updateCache` 在锁里重读 `markets.json`，要求这个 key 的地址与公钥和取索引时一致，否则不写；`removeCache` 持同一把锁。“可用缓存”收成一个函数（`statusOf`、`entries`、`refreshTarget` 现在各写一份 url 判断）：url 相同，签名市场另要求签名记录非空且 `keyId` 在当前钥表里（官方市场是否也按此丢弃已从表里删掉的钥签的缓存，请写明取舍）。

## 6. 建议改：写明“没给公钥”与“公钥不合格”不是一回事，免得悄悄不验签

- 位置：计划 49、65、72 行。
- 失败情形 a：`plugin market add <地址> --key "$KEY" --yes` 而变量没设，传进来的是空串。实现若按真值判断（`publicKey ? ... : 不验`），就静默添加成不验签的市场。
- 失败情形 b：`markets.json` 里的 `publicKey` 被改坏，`parsePublicKey` 返回 null，而 `trust.ts` 里 null 的含义是“不验”。
- 改法：计划写明只有字段缺省（`undefined`）才是不验；空串报 `source-invalid`；存下的公钥解析不了时整份市场源按读不懂处理（`markets-file-failed`），或按“空钥表”一律拒收。两种情形各一个用例。插件页空输入框不传字段。

## 7. 建议改：`CacheWire` 的新字段要可缺省

- 位置：计划 54 行；`plugin-platform/backend/markets/cache.ts` 的 `CacheWire`。
- 失败情形：`signed` 若写成必填的联合类型，升级前写下的缓存（含不验签的第三方市场）全部判“不符合格式”，离线用户升级后第三方市场变成“尚未取到”，并记一串诊断。
- 改法：`signed` 用 `Type.Optional`，读出缺省为 null；加一条“旧缓存照常读”的用例。另外 `signed.indexSha256` 与 `signed.file.indexSha256` 重复（过度设计，且给第 2 条那种不一致留了位置），直接存 `signed: SignatureFile | null` 即可。

## 8. 建议改：`updateCache` 的锁范围、取锁失败与“不写”时的结果没写

- 位置：计划 54 到 60 行；`packages/nb-file-lock/src/index.ts` 的 `holdLock`。
- 事实：`holdLock` 要求锁的父目录已存在（首次刷新时 `markets/` 还没有）；等锁约 3 秒后返回 `locked`；它不替调用方在改名前核对仍持有（`replaceLocked` 才做），要自己调 `stillHeld()`。计划的 `decide` 只描述了缓存文件，没说代号记录与封禁文件的读改写也在同一把锁内。
- 失败情形：取锁失败时现有的失败码没有对应项，实现可能直接抛出，`refresh()` 的 `Promise.all` 整批 reject；或锁外写代号与封禁，两个进程交错后旧封禁盖掉新封禁。
- 改法：写明 mkdir、三个文件都在锁内、写前 `stillHeld()`、取锁失败交回哪个码；因“当前更新”而不写时按成功处理并回当前缓存的数字，不报错。

## 9. 建议改：SDK README 要写清两个会让第三方签名市场必坏的操作坑

- 位置：计划 75 到 77 行。
- 失败情形：Windows 上 git `autocrlf` 开着时，`nbooke market sign` 签的是 CRLF 字节，提交与 raw 地址给出的是 LF，客户端每次都报哈希不符。另外签名 7 天过期，不每周重签的市场新用户添加不上、老用户一直“旧副本”。
- 改法：README 那一节写 `.gitattributes` 对索引与 `.sig` 设 `-text`、每周重签（给一个定时任务示例），并建议一个市场一把钥（签名不绑定市场地址，同一把钥签的两份索引可以在传输中互换）。

## 可忽略

10. 缓存损坏或删除后 `generatedAt` 基线丢失，7 天内较旧的有效签名会被接受、封禁回退。Spec 19 只要求代号不受影响；若想补，把最后接受的 `generatedAt` 一并存进代号记录即可（Spec 未要求）。
11. 代号记录读不懂当 0，下一次提交会写回较小的代号，与“只增不减”不完全一致；要攻击者同时持有旧钥且本机文件损坏，记一句已知限制即可。
12. 守卫测试除“`live` 时 `keys` 非空”外顺手断言内置每把公钥能被 `parsePublicKey` 读出，免得发版时粘错一个字符。

## 核对过、与计划相符

- `download()` 能区分计划要的失败：404、410 是 `source-not-found` 带状态码，超限是 `cause: "too-large"`，并按原始字节给出 sha256。
- 应用 `Bun.build` 只把 `SERVER_EXTERNALS` 留在外面，SDK 的 rolldown 只把 PEERS 与构建依赖留在外面，私有工作区包会内联（新包要写 `license: "AGPL-3.0-only"`，并在应用 `package.json` 与根 `workspaces` 登记）。
- 新包有 pending-confirmations 第 4 条的理由（客户端、`nbooke`、服务端、合同测试共用），不算过度设计。
- 官方市场经镜像改写不影响验签；停用再启用不动缓存与代号记录。
- e2e 已在导入工作区的 TS 包，假市场导入新包没有先例上的障碍（未实跑）。
