# t03 实施计划：客户端校验市场索引的签名

## Context

官方市场默认用外链分发插件包，客户端要能认出索引确实出自官方站，所以第一版就要验签（开发者 2026-12-11）。依据：[`runtime.plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md) 输出 18 到 23 与场景 11 到 14、[`site.market`](../../../../../docs/specs/site/market.md) 输出 13、[ADR 0071](../../../../../docs/adr/0071-official-plugin-market-artifacts-and-signed-index.md)、[提案](../../../../../docs/proposals/official-plugin-market.md) 4.6 与 4.7。

约束：代码在分支 `feat/w00065-official-plugin-market`；不改 `officialMarket.live`，内置公钥表留空，随发版填（[待确认](../../pending-confirmations.md) 第 2 条）。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| Ed25519 | `node:crypto`（Bun 1.4.4 实测：JWK 裸公钥导入、PKCS#8 PEM、改一字节验不过） | WebCrypto（异步，没有浏览器使用方）、第三方库 |
| 跨进程写缓存 | `@notnotype/nb-file-lock` 的 `holdLock` | 自写锁 |
| 文件形状校验 | TypeBox | |

## 关键设计

### `packages/nb-plugin-format/`（新私有包）

零应用依赖。分两个子路径：`./format` 只有类型与常量（格式标记、上限），不引任何内置模块，平台档案从它取值（档案会进浏览器模块图）；`./signature` 是解析、验签与签名（TypeBox、`node:crypto`）。两个都登记进应用架构测试的白名单。格式标记作为参数传入，通用插件平台因此不写应用名。

```ts
interface SignatureFormat {schema: string; context: string}   // context 是被签文字的第一行，与 schema 分开写，不互相推导
const MARKETPLACE_SIGNATURE: SignatureFormat
const SIGNATURE_FILE_MAX_BYTES = 4096, SIGNATURE_LIFETIME_MS = 7 天
interface SignatureFile {schema, keyId, indexSha256, generatedAt, validUntil, signature}
interface PublicKey {text: string /* ed25519:<base64> */; keyId: string /* sha256(裸公钥) 前 16 位 */}
parsePublicKey(text): PublicKey | null
parseSignatureFile(format, bytes): {ok, file} | {ok: false, detail}
verifySignature(format, file, publicKey): boolean
signIndex(format, {indexBytes, privateKeyPem, generatedAtMs}): SignatureFile
generateSigningKey(): {privateKeyPem, publicKey}
signatureTime(text): number | null          // 只认 RFC 3339 UTC
```

测试里放一条固定向量（固定私钥、固定输入、期望的签名字节）：Ed25519 签名是确定的，它锁住被签文字的拼法。

### `plugin-platform-profile.ts`、`plugin-platform/shared/profile.ts`、`testing/profile.ts`

- `marketSignature: SignatureFormat`；
- `officialMarket.keys: ReadonlyArray<{generation, publicKey}>`（NeuroBook 现在是 `[]`）、`officialMarket.keysEnv`；
- `marketSourcesSchema` 升 v2，另加 `marketSourcesLegacySchema`（v1）。
- 守卫测试：NeuroBook 档案 `live` 为 true 时 `keys` 不能为空；内置的每把公钥都解析得出。

### `plugin-platform/backend/markets/`

**`trust.ts`（新）**：纯函数。
- 这个市场认哪些钥：官方市场认公钥表（设了地址环境变量且设了钥环境变量时换成后者，写错当空表并记诊断）；第三方市场有 `publicKey` 时只认它（代号规则不适用），没有时为 null（不验）。
- 判一份签名文件：钥 id 在不在表里、验签、代号不低于记下的、`generatedAt` 不早于缓存、不比现在晚 24 小时以上、`validUntil` 未过。交回失败码与说明。钥不认识时官方市场写“需要更新 <产品名>”。

**`refresh.ts`**：现有 `fetchIndex` 给不验签的市场不变。新增带签名的取法，按 Spec 输出 18：取 `<索引路径>.sig`（4 KiB；404、410、超限、不合格是 `index-signature-invalid`，别的取不到是 `market-unreachable`）→ 判签名 → 哈希与缓存相同则交回“没变” → 否则不带 ETag 取索引、比原始字节的 sha256、不符再取一次 → 解析。

**`cache.ts`**：`MarketCache` 加 `signed: SignatureFile | null`（文件里可缺省，升级前的缓存照常读）。“可用缓存”收成一个函数：地址相同；带签名的市场另要求 `signed` 非空且 `keyId` 在当前钥表里。

写缓存只有一个入口 `updateCache(root, key, expected, decide)`：
- 建好 `markets/`，持 `markets/<key>.lock`；缓存、封禁文件、代号记录的读改写都在锁里，写前 `stillHeld()`；
- 锁里重读市场源，这个 key 的地址与公钥和取索引时一致才写（官方市场只看地址不变）。移除后带钥重加时，旧的刷新写不进来；`removeCache` 持同一把锁；
- `decide(current)` 交回要写的内容或不写。不写按成功处理，返回当前缓存的数字；
- 取锁失败交回 `markets-file-failed`，不抛出。

带签名的两种提交：
- **换了索引**：当前缓存的 `generatedAt` 更新、或代号记录更高时不写；
- **索引没变**：另要求当前缓存的地址相同、`signed.indexSha256` 与这份签名相同，否则放弃本次；通过时只换签名与时刻，并按缓存里的索引重写封禁文件。

两种提交都先写代号记录（换钥时索引通常没变）。记刷新失败只改当前内容的 `error`。写入顺序固定：代号记录，封禁文件，缓存。

代号记录 `markets/<key>.generation.json` 是“索引地址到最大代号”的对象，只增不减；读不懂当 0 并记诊断。`removeCache` 不删它。

**`store.ts`**：读 v1 与 v2，写 v2；市场项加可选 `publicKey`，解析不出时整份按读不懂处理。读到别的版本照旧是“读不懂、不覆盖”。

**`markets.ts`**：
- `add(text, publicKey?)`：只有没给（`undefined`）才是不验签，空串与写法不对在联网前报 `source-invalid`；有公钥时按签名取法取，通过才写市场源，缓存直接替换（不与残留缓存比时刻）。
- `MarketFailureCode` 加 `index-signature-invalid`、`index-expired`。

**`sources/failure.ts`、`sources/market.ts`、`shared/types.ts`**：两个新码加进 `SourceFailureCode`、`sourceFailureDetails` 与 `asSourceFailure` 的分支（现在的默认分支会把它们写成 `market-unreachable`）。

### 远程合同、命令行、插件页

- `nbook.plugins/markets` 版本 2：`add` 入参加可选 `publicKey`；`marketAddFailureDetails` 加两个码。
- `nbook.plugins/registry` 版本 9 到 10：`stage`、`stageUpdate` 的失败码多两个；`plugin-status.ts` 的原因表与中英文案跟着加。
- `nbook plugin market add <地址> --key <公钥>`。
- 添加框在地址下面加一栏可选的公钥（`data-plugin-market-add-key`），随打开、关闭与链接预填清空；有内容也算“添加框里已有输入”（输出 17 的忙）。两个新失败码在插件页的原因文字里各一句（中英）。同步 `PluginMarketPage.md`。

### `plugin-sdk/market-sign.ts`（新）与 `cli.ts`

`nbooke market keygen`、`nbooke market sign`（Spec 输出 23）。私钥以 `wx`、0600 写；签名文件临时文件改名。SDK README 加一节“自己维护市场时给索引签名”，写明三件事：git 的换行转换会让哈希不符（给 `.gitattributes` 写法）；签名 7 天过期，要至少每周重签；一个市场一把钥（签名不绑定市场地址）。

### 测试用的假市场

`plugin-platform/testing/fake-market.ts` 与 `e2e/support/fake-market.ts` 加“这个路径要签名”：请求 `<路径>.sig` 时按当前正文现签（时钟可注入），用例仍能放一份显式的 `.sig` 覆盖它。官方市场的现有用例改成带测试公钥的环境变量。

## Spec 与文档改动

- 实现并审查后，把 `plugin-marketplace` 输出 18 到 23、场景 11 到 14、`cli` 输出 17 的 planned 去掉，补实现合同与证据。
- `docs/modules/monorepo-boundaries.md`、`packages/AGENTS.md` 的包表、根 `AGENTS.md` 的仓库结构加 `nb-plugin-format`。
- `packages/neuro-book/CHANGELOG.md` 的 Unreleased 一条。

## 切片

1. 新包与签名层、固定向量；应用的架构测试白名单。
2. 平台客户端（档案、trust、refresh、cache、store、markets）与假市场签名，现有用例迁移。
3. 命令行、远程合同、插件页。
4. `nbooke` 命令与 README、e2e、CHANGELOG。

## 验收映射

| 条目 | 覆盖 |
|---|---|
| 输出 13（格式，site.market） | `nb-plugin-format` 单测与固定向量 |
| 输出 18、20，场景 11 | `markets/signed.test.ts`（真实本机假市场） |
| 输出 19，场景 12 | 同上：换钥、重启（新实例）与删缓存后仍拒旧钥 |
| 并发写缓存 | 同上：两个 `Markets` 实例指同一目录，慢的旧刷新用应答闸门压后提交；移除后带钥重加时旧刷新写不进 |
| 换钥且索引没变 | 同上 |
| 安装路径上的新失败码 | `sources/market.test.ts`：没有缓存、签名坏时按 id 安装报 `index-signature-invalid` |
| 输出 21，场景 13 | `markets/markets.test.ts`、`cli.test.ts`、`plugins.test.ts`、`PluginMarketPage.dom.test.ts`、`plugin-link.test.ts` |
| 输出 22 | `markets/signed.test.ts` |
| 输出 23，场景 14 | `plugin-sdk/market-sign.test.ts` |
| Smoke | `e2e/plugin-marketplace.e2e.ts`（假官方市场带签名；坏签名时是旧副本） |

## 验证

- 改动中：受影响目录的 `bun test`、应用 `bun run typecheck`、`src/architecture.test.ts`。
- 收口一次：`bun run test:affected`；e2e `plugin-marketplace.e2e.ts`、`plugin-links.e2e.ts`；因为新增了工作区包并进入已发布产物，跑一次 `bun run release:smoke`（应用与 SDK 打包后在仓库外安装）。

## 不做与风险

- 不做：每个产物单独签名；“已签名”的界面标记；第三方市场的代号与换钥。
- 已知限制：缓存损坏或被删后，7 天内仍有效的较旧签名会被接受（代号照样不能倒退）；代号记录文件损坏时代号从 0 记起。两者都要先能改本机文件。
- 风险：官方市场经环境变量接入从此必须带签名，别处用它接假市场的脚本会失败（仓库内只有上面列的测试在用）。
