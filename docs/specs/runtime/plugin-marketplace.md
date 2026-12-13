---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.plugin-marketplace
owners:
  - plugin-platform
---

# 插件市场客户端

## 目标与非目标

让用户从插件市场浏览、搜索、安装与更新第三方插件。一个市场就是一份 JSON 索引，用户按地址添加第三方市场；官方市场预先配好。市场可以封禁已发布的版本：被封禁的版本下一次启动起不再加载，并通知用户。插件包、选版本、下载与镜像、检查更新沿用 [`runtime.plugin-sources`](plugin-sources.md)；安装与确认沿用 [`runtime.plugin-install`](plugin-install.md)。

不承诺：
- 发布者认证的校验、评级的显示：索引里的这些字段现在只保留、不解释（[ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md) 第 4 条）。签名的校验见输出 18 到 22（[ADR 0071](../../adr/0071-official-plugin-market-artifacts-and-signed-index.md)）。
- 付费插件、权限沙箱；分类浏览与排行；索引分页与增量更新；企业白名单与禁用第三方市场的策略；自动更新。
- Agent 搜索市场与提议安装（后续另定）。

已知限制：
- 索引整份读入内存，至多 8 MiB。
- 市场被移除后，从它装的插件照常使用，但不再检查更新，它的封禁也不再生效。

## 术语与参与者

- **索引**：市场的 JSON 文件，列出插件、每个版本的下载地址，以及封禁列表。
- **市场源**：用户配置的一个市场，有地址与本地名字（key）。
- **官方市场**：预先配好、不能删的那个市场，key 为 `official`。
- **封禁**：索引里按 id 与版本范围列出的“不能再用”。
- **下架**：插件从索引里消失。已安装的照常用。
- **签名文件**：与索引放在一起的 `<索引地址>.sig`，格式 `nbook.marketplace-signature/v1`，由 [`site.market`](../site/market.md) 输出 13 定义。
- **带签名的市场**：官方市场，以及添加时填了公钥的第三方市场。
- **公钥表**：应用内置的官方公钥，每把带代号（递增的整数）。钥 id 由公钥算出（[`site.market`](../site/market.md) 输出 13）。

## 输入与前置条件

**索引**：

```ts
{
  schema: "nbook.marketplace/v1",
  name: string,                    // 小写字母、数字、连字符
  displayName?: string, description?: string,
  owner?: {name: string, url?: string},
  plugins: Array<{
    id: string,                    // publisher.name
    displayName?: string, description?: string, keywords?: string[], categories?: string[],
    publisher?: {name: string, url?: string, verified?: unknown},
    repository?: string, homepage?: string, license?: string,
    rating?: unknown,
    firstIncludedAt?: string,      // RFC 3339 UTC（planned）
    versions: Array<包说明去掉 file、加上 url，可带 publishedAt>,
  }>,
  blocked?: Array<{id: string, versions: string, reason: string, at: string}>,
  signature?: unknown,
}
```

包说明见 [`runtime.plugin-sources`](plugin-sources.md)；版本项里的 `schema` 可以省略，写了就必须是包说明的格式标记。封禁项缺 `at` 时照收（封禁不因缺记账时刻而失效）。`verified`、`rating`、`signature` 是预留字段，读到时忽略；版本项的 `extra` 是包说明的预留字段，原样保留、不解释。版本项的 `hostFeatures` 同包说明：浏览、搜索、按 id 安装与检查更新都按它判断兼容，没写的只看版本。（planned）官方市场的插件条目另带 `firstIncludedAt`（首次收录时刻）与 `categories`、`keywords`，`repository` 是市场钉住的来源（[`site.market`](../site/market.md) 输出 31、32）；版本项仍是包说明的原样，官方市场不在版本项里另写 `categories`、`keywords`（第三方市场写了也只读不用）。客户端只用条目的 `keywords`（搜索匹配）与 `repository`（搜索结果交回的代码仓库，输出 14），`firstIncludedAt`、`categories` 只读不用，按输出 1 忽略，不认识它们的旧版客户端读同一份索引不受影响。

**来源写法**：`<id>[@版本]`、`<key>:<id>[@版本]`（[`runtime.plugin-sources`](plugin-sources.md) 的来源写法表）。

**添加市场的写法**：一个地址，按 [`runtime.plugin-sources`](plugin-sources.md) 输出 4 对用户亲手输入的地址的规则收：https，或指向回环与私网地址的 http（本机与内网的市场、测试用），带用户名或口令的不收；或 GitHub 简写 `o/r`，展开成 `https://raw.githubusercontent.com/o/r/HEAD/nbook-marketplace.json`。镜像表照样生效。

## 输出与可观察行为

### 索引与市场源

1. **宽容读取。** 不认识的字段与预留字段忽略。单个插件条目、版本项或封禁项不合格时，跳过它并记进这次刷新的问题清单；顶层不合格（`schema` 不对、`plugins` 不是数组）时这次刷新失败，沿用旧缓存。下面这些都算不合格：
   - 版本项没有 `sha256`；
   - `url` 不是 https，或主机是字面的回环或私网地址（相对地址按索引地址解析）；
   - 同一插件里版本重复，或版本项的 id 与条目的 id 不同；
   - 封禁项的 `versions` 不是合法的 semver 范围；
   - 条目的 `id` 不是合法的插件 id；
   - 条目里没有一个合格的版本（整条丢弃）；
   - 同一个 `id` 的条目出现多次（只收前一条，后面的跳过）。

   索引的 `name` 不合写法只记一条问题，不让这份索引失败。另外，`repository`、`homepage` 不是 https 时当作没写；封禁的 `reason` 超过 500 字符时截断；id 以 `nbook.` 开头的条目丢弃。
2. **添加。** 先取一次索引并校验，有一处不成功就什么都不写：
   - 取不到：`market-unreachable`；
   - 不合格：`index-invalid`；
   - 地址已经添加过：`market-exists`。

   添加前先给出警告：“第三方市场里的插件没有经过 NeuroBook 审核，插件能访问你的全部作品和这台电脑。只添加你信任的市场。”命令行要 `--yes`，否则以 2 退出、码 `confirmation-required`。

   key 取索引的 `name`：
   - 是 Windows 保留名或 `official` 时加 `-m`；
   - 与已有的重名时加 `-2`、`-3`；
   - 服务端与命令行同时添加时，key 也不会撞。
3. **移除。** 删掉市场源与它的缓存。从它装的插件照常使用：检查更新时报 `market-missing`，它的封禁也不再生效。移除的确认要写明这两点。
4. **官方市场。** 不能删，可以停用；停用后不浏览、不从它安装、不刷新，但它最后一份缓存里的封禁照样生效。官方站上线之前，官方市场的状态是“尚未开放”：不发任何请求，不算错误，不通知。测试与预发布可以经环境变量换掉官方市场的地址并视为已上线，这个地址按用户自己输入的地址对待。
5. **刷新。** 经镜像表与网络出口取索引（30 秒截止，带上次的 ETag）。失败照常报出，沿用旧缓存；遇到不认识的 `schema` 时写“需要更新 NeuroBook”。刷新随 `nbook.plugins/autoCheck` 每天一次，与检查更新同一个调度：先刷新全部启用的市场，再检查更新。插件页与命令行可以手动刷新。市场源的状态有四种，各写各的文字：
   - 最新：刚刚刷新成功的写“刚刚更新”，其余写“上次更新于 <时刻>”；
   - 旧副本：写“刷新失败、用的是 <时刻> 的副本”；
   - 失败：从没刷新成功过，写“刷新失败：<原因>”；
   - 尚未开放。

### 安装与更新

6. **按 id 安装。** 只要官方市场（已开放且启用）里有这个 id，就只看官方市场，不论那里有没有兼容版本、是否被封禁。官方市场里没有时再看第三方市场：
   - 只有一个第三方市场有：装它，来源一行标“第三方市场”，命令行要 `--yes`；
   - 两个以上有：`source-ambiguous`，详情列出各市场的 key。

   `<key>:<id>` 指定市场：没有这个 key 的市场，或官方市场已停用，报 `market-missing`；官方市场尚未开放，报 `source-not-found`。按 id 与指定市场两种写法，要看的市场的缓存超过 24 小时或没有时，都先刷新它。
7. **来源与确认。** 来源记录是 `{kind: "market", market: <索引地址>, sha256}`。指定了版本的装上即固定。确认框在 [`runtime.plugin-sources`](plugin-sources.md) 输出 11 的信息之外，再写市场的显示名、是否官方；发布者以清单的发布者段为准，索引写的发布者与它不同时另列为“市场写的发布者”。
8. **更新与下架。** 检查更新用刚刷新的缓存，不另发请求。市场按索引地址找，所以用户删掉再加、key 变了也认得：
   - 找不到这个市场：`market-missing`；
   - 插件已不在索引里：写“市场里已没有这个插件”，照常可用。

### 封禁

9. **判断。** 某个插件的某个版本是否被封禁，看全部启用市场的缓存里有没有封禁项命中它：
   - 版本在 `versions` 范围内就算命中，范围包含预发布，`"*"` 是全部；
   - 官方市场的封禁对所有同 id 的插件生效，不论从哪里装的；
   - 第三方市场的封禁只对来源是这个市场的插件生效；
   - 几个市场都封时全部列出。
10. **启动时不加载。** 将要加载的版本被封禁时不登记，不登记原因是 `banned`（带市场与原因）。所以换到没被封禁的版本、市场撤销封禁、移除封禁它的第三方市场之后，下一次启动就恢复，不需要别的操作。启用被封禁的插件照常写进登记表，但封禁期间不加载。
11. **拒装。** 选版本时跳过被封禁的版本。指定了被封禁的版本时报 `plugin-banned`。从任何来源（本地、GitHub、git）安装官方市场封禁的 id 与版本，同样报 `plugin-banned`；没有官方缓存时不拦。
12. **通知。** 刷新后，启用着的已安装插件新命中的封禁记为待通知，命令行刷新也记；窗口开着时服务端推送，窗口马上发通知。窗口发一条工作台通知（warning 色）：“<插件> 已被 <市场> 封禁：<原因>。下次启动起不再加载。”，动作在能重启时是“立即重启”（重启不成时转去插件页），否则是“去插件页”。窗口显示通知后才算通知过；在那之前，重启或别的窗口打开时会补发。封禁撤销或插件已换版本时，这一条不再通知。
13. **插件页。** 被封禁的插件在左栏排进“需处理”，详情写市场与原因（危险色），开关停用，“卸载”照常；是否卸载由用户决定。

### 搜索与界面

14. **搜索。** 只在启用市场的缓存上做，不联网。按 id、显示名、关键词、说明匹配，不区分大小写。排序依次是：id 或显示名完全相同、前缀匹配、id 或显示名里含有、关键词里含有、说明里含有；同一档里官方市场的在前，再按 id 排，同一个 id 的几项按市场的 key 排。

    每项交回：
    - id、显示名、说明；
    - 市场、发布者、代码仓库；
    - 最新兼容版本的贡献摘要；
    - 最新兼容版本，没有时给最新不兼容版本；
    - 是否已装、已装的版本。

    没有可装版本的插件不列出（版本全被封禁或只剩预发布）；部分版本被封禁时照常列出，被封的版本不参选。同一个 id 在几个市场里都有时各列一项。
15. **插件页。** 左栏顶部的“市场”打开市场页，下面是已安装的插件（见 [`runtime.plugin-sources`](plugin-sources.md) 输出 19）。市场页分两节：
    - 市场源一节：平时收成一行摘要（几个市场、几个旧副本、几个刷新失败，每个市场一枚状态点），展开后每个源一行，有名字、地址、状态、插件数与“刷新”；第三方源的“移除”与官方源的“停用/启用”在这一行的更多操作里；还有“添加市场…”。没有可用市场时自动展开。
    - 浏览：搜索框加结果列表，范围是全部市场，或选中的一个。每项写显示名与 id、发布者、市场（第三方带标记）、说明、最新兼容版本与贡献摘要，按钮是“安装”“已安装”或“更新到 <版本>”；只有不兼容版本的写“需要新版应用”，不给安装按钮；不兼容是因为缺宿主特性时写“<版本> 需要 <名字>、…，当前 NeuroBook 没有”，命令行 `plugin search` 同样。
16. **命令行。** `plugin market list`、`plugin market add <地址或 o/r> [--yes]`、`plugin market remove <key>`、`plugin market refresh [key]`、`plugin market enable official`、`plugin market disable official`、`plugin search <词> [--limit N]`。命令格式见 [`runtime.cli`](cli.md)。
17. **外部链接：添加市场。** `nbook://market/add?url=<地址>`。格式与拒收规则同 [`runtime.plugin-sources`](plugin-sources.md) 输出 22（长度、字符、片段、参数恰好一个），参数名是 `url`；地址必须是 https、不带用户名或口令，并通过那里输出 4 对来自应答的地址的检查，所以指向回环与私网地址的 http、GitHub 简写 `o/r` 都拒收，只能手动添加；主机含非 ASCII（同形字、全角字母、国际化域名）的拒收；收下的地址按浏览器 `URL` 解析后的形式预填。收到合格的链接后：
    - 打开设置窗口的插件分区，左栏选中“市场”，打开“添加市场”对话框，地址预填；框里多一行同样的来自外部链接的提示（`data-plugin-market-add-link`），位置、寿命与关闭时清空输入同 plugin-sources 输出 23；第三方警告照常显示（输出 2）；焦点在“取消”上；
    - 用户点“添加”之前不联网、不写市场源，之后同输出 2；
    - 拒收、忙时与拿不到命令服务的处理同 plugin-sources 输出 24；市场正在刷新或写入、添加对话框开着且里面已有输入、或移除确认框开着时算忙。

### 签名

18. **刷新带签名的市场。** 签名文件的地址是索引地址的路径末尾加 `.sig`（查询串保留），与索引一样经镜像表。没有签名记录的缓存，对带签名的市场当作没有。按顺序：
    1. 取签名文件，不带缓存条件，至多 4 KiB；
    2. 验签：签名文件缺失（404）或不合格、钥 id 不认识、验签不过，都是 `index-signature-invalid`；别的原因取不到它，照取不到索引报 `market-unreachable`；
    3. 查时效（输出 20）；
    4. `indexSha256` 与缓存里索引的哈希相同时，不下载索引，只更新缓存里的签名文件与时刻（封禁文件按缓存里的索引重写，钥代号变大时照记）；不同时下载索引（不带缓存条件），在解析之前按原始字节算 sha256，对不上时再取一次，还对不上是 `index-signature-invalid`；
    5. 全部通过后，在这个市场的缓存锁里写入钥代号、封禁文件和缓存（索引与签名文件），缓存最后写；写入前再比一次 `generatedAt`，不拿较旧的一份覆盖较新的。

    任一步失败都沿用旧缓存，市场源状态按输出 5 记为“旧副本”或“失败”。官方市场开放后一律按这条刷新，没有不验签的退路。
19. **官方公钥表与代号。** 官方市场只认公钥表里的钥。钥 id 不在表里时，说明写“需要更新 NeuroBook”。客户端接受过代号为 n 的钥签出的官方索引之后，代号小于 n 的钥对官方市场不再有效，重启后也一样。记下的代号与索引地址绑定，缓存损坏或删除不影响它。
20. **时效。** 签名文件的 `generatedAt` 早于缓存里的，拒收（`index-signature-invalid`，说明写“比已有的索引旧”）；比本机时间晚 24 小时以上的，拒收（`index-expired`，说明提示检查本机时钟）；已过 `validUntil` 的，拒收（`index-expired`）。已缓存的索引过了 `validUntil` 照常使用：浏览、安装、检查更新与封禁都照旧。
21. **第三方市场的公钥。** 添加市场时可以给公钥，写法 `ed25519:<32 字节公钥的 base64>`：命令行 `plugin market add <地址> --key <公钥>`，插件页“添加市场”对话框里的可选一栏。给了公钥的市场按输出 18 刷新（输出 19 的代号规则不适用），添加时第一次取索引就要验签通过，不通过不写入；没给的照旧不验。要换钥就移除后重新添加。公钥写法不对（含空串）时报 `public-key-invalid`，不联网。外部链接添加市场（输出 17）不接受公钥参数，带了就拒收。不信索引或签名文件里自报的公钥。
22. **测试公钥。** 只有设了 `NBOOK_OFFICIAL_MARKET_URL` 时，`NBOOK_OFFICIAL_MARKET_KEYS` 给出的公钥表才生效，并替换内置的表；没设地址时这个变量被忽略；设了地址、这个变量没设或是空串时，用内置的表。写法是 JSON 数组 `[{"generation": 1, "publicKey": "ed25519:<base64>"}]`；写错时当作空表（官方市场一把钥也不认）并记诊断。
23. **签名命令。** 给维护市场的人：
    - `nbooke market keygen [--out <文件>]`：生成一对 Ed25519 钥匙。私钥以 PKCS#8 PEM 写进 `--out`（缺省 `./nbook-market.key`），只有本人可读（Windows 上沿用所在目录的权限）；文件已在时不覆盖、以失败退出。标准输出给出公钥（`ed25519:<base64>`）与钥 id。私钥就是标准的 Ed25519 PKCS#8 PEM，用别的工具生成的也能用。
    - `nbooke market sign <索引文件> --key <私钥文件>`：在索引旁边写出 `<索引文件>.sig`，格式与有效期同 [`site.market`](../site/market.md) 输出 13；索引不是 `nbook.marketplace/v1`、超过索引的大小上限或顶层不合格时拒签。

## 状态与转换

| 市场源状态 | 条件 |
|---|---|
| 尚未开放 | 只有官方市场：官方站还没上线 |
| 最新 | 最近一次刷新成功 |
| 旧副本 | 最近一次刷新失败，有之前成功的缓存 |
| 失败 | 从没刷新成功过 |

时序与寿命：
- 刷新是单飞的：进行中再请求，得到同一次的结果；服务端停止时中止。
- 封禁按“当下的缓存”在每次启动与每次列出时重算，登记表里不存封禁标记。
- 待通知的封禁持久保存，直到窗口确认显示过。

## 副作用与数据

- 市场源 `<状态根>/plugin-sources/markets.json`：`official: {enabled}`、`markets: [{key, url, addedAt}]`。现在写 `nbook.plugin-markets/v2`，第三方市场项多一个可选的 `publicKey`；v1 的文件照常读，第一次写入时升版。不认识的版本按读不懂处理：列出与改动都报 `markets-file-failed`，不覆盖它。服务端与命令行都写，加锁替换。不做成普通设置项：设置窗口的通用表单会绕过第三方警告。
- 缓存 `<状态根>/plugin-sources/markets/<key>.json`：内容是 `{url, etag, fetchedAt, index, problems, error}`，`error` 是最近一次刷新失败的码、说明与时刻（成功时为 null），所以服务端与命令行看到的“旧副本”状态一致。另有 `<key>.bans.json`，只存取得它的索引地址与封禁列表，启动时只读它；文件里的地址与市场源里现在的不同时，这份封禁不算数。带签名的市场，缓存另存这份索引的签名文件（其中 `indexSha256` 是索引原始字节的哈希）。缓存坏了当作没有，记一条诊断，不会因此停用插件。
- 官方市场接受过的最大钥代号单独存 `<状态根>/plugin-sources/markets/<key>.generation.json`（带索引地址）。
- 待通知 `<状态根>/plugin-sources/ban-notices.json`。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `market-unreachable` | 取不到索引 | 检查地址、网络或镜像 |
| `index-invalid` | 索引不合格 | 联系市场维护者 |
| `market-exists` | 地址已经添加过 | 无 |
| `market-missing` | 指定的市场不存在：没有这个 key，插件的来源市场已被移除，或官方市场已停用 | 用 `plugin market list` 看现有的市场；重新添加市场，改从别的来源安装，或先启用官方市场 |
| `source-ambiguous` | 几个第三方市场都有这个 id | 写成 `<key>:<id>` |
| `plugin-banned` | 要装的版本被封禁 | 换一个版本，或不装 |
| `market-official` | 试图移除官方市场 | 改用停用 |
| `index-signature-invalid` | 带签名的市场：签名文件缺失或不合格、钥不认识、验签不过、索引与签名不一致，或比已有的索引旧 | 重试；钥不认识时更新 NeuroBook；第三方市场联系维护者或重新添加 |
| `index-expired` | 带签名的市场：索引已过期，或签发时刻比本机时间晚太多 | 检查本机时钟；联系市场维护者 |
| `public-key-invalid` | 添加市场时给的公钥写法不对 | 照 `ed25519:<base64>` 改 |
| `markets-file-failed` | 市场源文件读不懂或写不进（不覆盖它）；刷新结果里带市场 key 的这个码是那个市场的缓存写不进 | 看说明，修好或移走那个文件；缓存写不进时稍后重试 |
| `source-invalid` | 添加市场时给的既不是合格的地址（见输入的“添加市场的写法”）也不是 `o/r` | 改写法 |

## 边界与兼容

- 索引格式 `nbook.marketplace/v1`。官方站以后按同一格式出索引，客户端只有一套。（planned）索引新加的可选字段（条目的 `firstIncludedAt`、`categories`、`keywords`）都在被签的索引正文里：签名覆盖整份索引的原始字节（签名文件的 `indexSha256`，输出 18），签名格式与覆盖范围都不变。签名文件格式 `nbook.marketplace-signature/v1` 见 [`site.market`](../site/market.md) 输出 13；第三方市场照同一格式签。远程合同 `nbook.plugins/markets` 升到版本 2：`add` 多一个可选的 `publicKey`，失败码加 `index-signature-invalid`、`index-expired` 与 `public-key-invalid`；`nbook.plugins/registry` 升到版本 10，取得与更新的失败码同样加这两个。
- 远程合同：
  - 新增 `nbook.plugins/markets`（版本 1）：`list`、`add`、`remove`、`setOfficialEnabled`、`refresh`、`browse`、`search`。其中会改东西的方法只允许插件所有者。
  - `nbook.plugins/registry` 升到版本 9：新增 `notices`、`ackNotice` 与事件 `noticesChanged`，列表项加 `banned`。
- 服务键 `pluginMarketsKey` 交出 `search`，给以后的 Agent 工具用。
- 信任：
  - 第三方市场是不可信的数据：它不能封掉别人装的插件，不能凭同一个 id 顶替官方市场的插件，也不能让本机去请求内网地址。
  - 官方市场的封禁是安全上的权威。

## 验收与 Smoke

1. **添加第三方市场。** 先给警告；取到索引并校验后才写入；重名时改 key；地址不可用时什么都不写。
2. **索引宽容。** 坏条目被跳过，预留字段被忽略；顶层坏了时沿用缓存。
3. **官方市场上线前。** 写“尚未开放”，不发请求、不通知；经环境变量接入一个假官方市场后，一切照常。
4. **从市场安装。** 覆盖下面几种情形：
   - 官方有这个 id、但没有兼容版本时，也不装第三方的；
   - 只有一个第三方市场有时，要确认才装；
   - 两个以上第三方市场有时报歧义；
   - 指定市场、指定版本；
   - sha256 不符时拒装；
   - 索引里指向私网的地址被拒。
5. **更新与下架。** 从市场更新；插件下架后照常可用；市场被删后报 `market-missing`。
6. **封禁。** 覆盖下面几种情形：
   - 刷新出封禁后先收到通知，重启后不加载；
   - 换到未封禁的版本、市场撤销封禁、移除第三方市场，三种情况下重启后都恢复；
   - 几个市场同时封禁；
   - 预发布版本被 `*` 命中；
   - 官方封禁与第三方封禁各自的作用范围；
   - 安装被封禁的版本被拒；
   - 命令行刷新出的封禁，在窗口打开时补发通知。
7. **镜像。** 索引地址与下载地址都被镜像替换。
8. **搜索。** 匹配与排序正确。
9. **命令行。** 用真实进程跑 `market …`、`search`，以及按 id 安装。
10. **外部链接添加市场。** 假壳派发 `nbook://market/add?url=https://example.com/index.json`：插件分区的市场页打开，添加框预填这个地址，有第三方警告与外部链接的提示，焦点在“取消”；此刻没有网络请求、没有写市场源；点“添加”后取索引、校验、写入。`http://127.0.0.1/…`、`o/r`、带口令的地址、重复的 `url`、带 `#` 的各拒收并通知；市场正在刷新时来的链接被丢弃并通知。
11. **官方索引验签。** 假官方市场经环境变量与测试公钥接入：签好的索引能浏览与安装；签名被改一个字节、钥 id 不认识、签名文件缺失、索引与签名不一致，各报 `index-signature-invalid` 并沿用旧缓存；回放一份更旧的签名文件被拒；索引未变时只取签名文件、不重下索引；缓存过期后照常浏览与安装。
12. **换钥。** 假官方市场先用代号 1 的钥、再用代号 2 的钥签；之后再给代号 1 签的索引被拒，重启后仍被拒。
13. **第三方市场的公钥。** 带 `--key` 添加的市场按签名刷新，钥不对时添加失败、不写入；不带公钥的照旧；外部链接带公钥参数被拒收；v1 的市场源文件照常读，第一次写入时升到 v2。
14. **签名命令。** `nbooke market keygen` 出的钥给一份本机索引签名；按那个公钥添加这个市场成功。改动索引后不重签：已添加的刷新后仍是旧内容（签名没变，不重下索引，见输出 18），新添加报 `index-signature-invalid`；重签后刷新取到新内容。

Smoke：`e2e/plugin-marketplace.e2e.ts` 用环境变量与测试公钥接入一个假官方市场，几个用例各起各的：浏览、搜索与安装（重启后插件出现）、发布新版本后更新、索引里加封禁后刷新出通知与重启后不加载、官方索引签名对不上时沿用旧副本、官方市场上线前、市场源的添加与移除。

## 实现合同

- **公开入口**：远程合同 `nbook.plugins/markets`（版本 2）与 `nbook.plugins/registry`（版本 10）的市场与封禁部分、服务键 `pluginMarketsKey`（`search`），都在 `packages/neuro-book/src/plugins/plugins/shared/contracts.ts`；命令行 `nbook plugin market …`（`add` 带 `--key`）、`nbook plugin search`（[`runtime.cli`](cli.md)）与作者工具 `nbooke market keygen`、`sign`；签名文件的读、验与签在 `@notnotype/nb-plugin-format` 的 `./format`、`./signature`；环境变量 `NBOOK_OFFICIAL_MARKET_URL` 与 `NBOOK_OFFICIAL_MARKET_KEYS`；状态根 `plugin-sources/` 下的 `markets.json`、`markets/<key>.json`、`markets/<key>.bans.json`、`markets/<key>.generation.json`、`ban-notices.json`。插件平台里的 `createMarkets`、`createMarketSearch`、`readMarketBans`、`banFor`、`syncNoticesFromRegistry` 是应用内的装配点，不是包的公开接口。
- **owner 与依赖方向**：owner 是 `plugin-platform`。平台层（`src/plugin-platform/backend/markets/`、`backend/sources/market.ts`、`shared/marketplace-format.ts`）只依赖平台档案、下载与镜像（[`runtime.plugin-sources`](plugin-sources.md)）、`@notnotype/nb-file-lock` 与 `@notnotype/nb-plugin-format`（`./signature` 只在后端，`src/architecture.test.ts` 锁定），不依赖插件管理插件与命令行；服务端由内置插件 `nbook.plugins` 装配（网络出口、镜像设置、时钟、停止信号），命令行在 `src/cli/plugin.ts` 用同一个 `createMarkets` 装配，两边读写同一批文件。启动时的封禁判断只读 `.bans.json`（`src/plugin-platform/backend/startup.ts`），不读整份索引。
- **关键不变量**（各有测试锁定）：
  - 封禁不写进登记表：启动、列表、拒装、待通知都经 `readMarketBans` 读当下的封禁文件；官方市场不论启停都读，第三方市场只读仍在市场源里、且封禁文件取自同一地址的（`markets/bans.test.ts`、插件平台 `plugins.test.ts`）。
  - 市场源文件只在 `replaceLocked` 里改，key 在锁内按当前内容分配；读不懂时报 `markets-file-failed`、不覆盖（`markets/markets.test.ts`）。
  - 添加先取索引并校验（带签名的市场还要验签），通过才写市场源与缓存；刷新失败只在旧缓存上记 `error`，不换内容。带签名的市场，缓存只在市场缓存锁里写，签发时刻较旧、钥代号低于已接受代号的不覆盖；代号记录按索引地址只增，删缓存不删它（`markets/markets.test.ts`、`markets/refresh.test.ts`、`markets/signed.test.ts`）。
  - 只写 id 安装时，已开放且启用的官方市场缓存里有这个 id 就不看第三方，即使官方没有可装的版本（`sources/market.test.ts`）。
  - 待通知按（id、版本、市场 key）记一条，只有窗口调 `ackNotice` 才算通知过；封禁撤销或插件换了版本时每次同步都删掉这一条（`markets/bans.test.ts`、插件管理 `plugins.test.ts`）。

## 证据

- 批准依据：开发者 2026-10-30 定的第 2、3、9、11、12 条与 2026-12-08 定的第 17、20 条（[w00038 README](../../../.agents/works/w00038-plugin-distribution/README.md)），外部链接（输出 17、场景 10）依据 2026-12-09 的第 22 条与 [t06 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t06-uri-install/plan.md)；[ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md)；[t04 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t04-marketplace-client/plan.md)；签名（输出 18 到 23、场景 11 到 14）依据 [ADR 0071](../../adr/0071-official-plugin-market-artifacts-and-signed-index.md) 与 [w00065 t03 计划](../../../.agents/works/w00065-official-plugin-market/tasks/t03-client-index-signature/plan.md)。
- 实现入口：[`marketplace-format.ts`](../../../packages/nb-plugin-format/src/marketplace-format.ts)、[`markets.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/markets.ts)、[`refresh.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/refresh.ts)、[`cache.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/cache.ts)、[`bans.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/bans.ts)、[`notices.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/notices.ts)、[`search.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/search.ts)、[`trust.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/trust.ts)、[`signature.ts`](../../../packages/nb-plugin-format/src/signature.ts)、[`market-sign.ts`](../../../packages/neuro-book/plugin-sdk/market-sign.ts)、[`market.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/market.ts)、[`插件管理 plugin.ts`](../../../packages/neuro-book/src/plugins/plugins/backend/plugin.ts)、[`notices.ts`](../../../packages/neuro-book/src/plugins/plugins/web/notices.ts)、[`PluginMarketPage.vue`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginMarketPage.vue)、[`命令行 plugin.ts`](../../../packages/neuro-book/src/cli/plugin.ts)
- 合同测试：[`marketplace-format.test.ts`](../../../packages/nb-plugin-format/src/marketplace-format.test.ts)、[`markets.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/markets.test.ts)、[`refresh.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/refresh.test.ts)、[`bans.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/bans.test.ts)、[`search.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/search.test.ts)、[`signed.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/markets/signed.test.ts)、[`signature.test.ts`](../../../packages/nb-plugin-format/src/signature.test.ts)、[`market-sign.test.ts`](../../../packages/neuro-book/plugin-sdk/market-sign.test.ts)、[`plugin-platform-profile.test.ts`](../../../packages/neuro-book/src/plugin-platform-profile.test.ts)、[`plugin-link.test.ts`](../../../packages/neuro-book/src/plugins/plugins/shared/plugin-link.test.ts)、[`market.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/market.test.ts)、[`updates.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/sources/updates.test.ts)、[`插件平台 plugins.test.ts`](../../../packages/neuro-book/src/plugin-platform/backend/plugins.test.ts)、[`插件管理 plugins.test.ts`](../../../packages/neuro-book/src/plugins/plugins/plugins.test.ts)、[`PluginMarketPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/plugins/web/components/PluginMarketPage.dom.test.ts)、[`cli.test.ts`](../../../packages/neuro-book/src/cli/cli.test.ts)
- Smoke：[`plugin-links.e2e.ts`](../../../packages/neuro-book/e2e/plugin-links.e2e.ts)（假壳派发添加市场的链接，场景 10）、[`plugin-marketplace.e2e.ts`](../../../packages/neuro-book/e2e/plugin-marketplace.e2e.ts)（假官方市场经 `NBOOK_OFFICIAL_MARKET_URL` 接入：浏览与安装、重启后出现、发布新版本后更新、加封禁后刷新出通知与重启后不加载、官方索引经测试公钥验签与签名对不上时沿用旧副本、上线前、市场源的添加与移除）。
