# t04 实施计划：插件市场客户端

共同格式（插件包与包说明、登记表 v2 的来源记录、求最新兼容版本、下载与镜像、检查更新的调度）在 [t03 的计划](../t03-git-install/plan.md)里定，本计划只写市场这一层，引用处写“t03 的 3.x”。t04 在 t03 的切片 1 到 4、6 合入之后开工。

## 0. 已定的事

开发者 2026-12-08 答复“都按推荐走”：下面各条都按推荐做，备选不做。

先定义：**市场**是一份 JSON 索引（下称索引），列出插件与每个版本的下载地址；**市场源**是用户配置的一个市场（地址加本地名字）；**官方市场**是预先配好、不能删的那一个；**封禁**是索引里按 id 与版本范围列出的“不能再用”；**下架**是插件从索引里消失。

1. **官方市场的地址与上线前的行为。** 预置 `https://market.neurobook.net/nbook-marketplace.json`（w00037 定的主域名下留给市场的子域名；子域名按推荐先用 `market`，官方站上线前开发者可以再改）；官方站出索引之前插件页写“官方市场尚未开放”，不当作错误、不通知。审查后改为由平台档案里的开关 `live` 决定（上线随版本发布把它改成 true），上线前不发任何请求，不靠“取不到就当没开放”的试探（审查 24：试探会把代理配错、被拦截也报成“尚未开放”）。备选：先用一个 GitHub 仓库（例如 `notnotype/nbook-plugins`）当官方市场，现在就能用，但没有 w00037 的扫描与审核，以后换地址要发新版本。
2. **封禁的作用范围。** 推荐：官方市场的封禁对所有同 id 的已安装插件生效（不论从哪里装的，同 VS Code）；第三方市场的封禁只对从它装的插件生效（免得一个第三方市场能封掉别人的插件）。
3. **“立即停用”的含义。** 内核没有热卸载（第 13 条），推荐：刷新时发现封禁，下一次启动起不再加载（审查后改为启动时按市场缓存里的封禁列表判断，不往登记表写标记，见 3.4）；同时通知用户，通知的动作是 t02 的“立即重启”与“去插件页”。被封禁的版本不能强行启用；换到没被封禁的版本、或市场撤销封禁之后自动恢复；是否卸载由用户在插件页决定（第 9 条）。
4. **同一个 id 在几个市场里都有。** 按 id 安装时官方市场优先；官方没有、而第三方有两个以上时要写 `<市场>:<id>`。更新只跟装它的那个市场走。
5. **市场源存在哪。** 推荐存在 `<状态根>/plugin-sources/markets.json`，只经插件页与命令行增删（都带第三方警告），不做成普通设置项：设置窗口的通用表单会绕过警告。
6. **Agent 搜索推荐与单个 Skill 上架推到后续 Task。** 本 Task 只交出市场的 `search` 服务接口（第 11 条的基础）；Agent 工具与“Agent 提议安装、用户在确认框确认”另开 Task。单个 Skill 包成插件（第 10 条）的命令放在 w00035 的 `nbook plugin` 下，也另开 Task；第 6 节写了它们的边界。

## 1. Context

**审查后的修订（2026-12-08）**：依据 [设计审查](../t03-git-install/evidences/design-review-r1.txt) 与 [独立设计](../t03-git-install/evidences/independent-design.txt)。封禁不写进登记表，改为启动与列表时按市场缓存重算（审查 01、07、19、21）；待通知的封禁持久，窗口显示后确认才算通知过（20）；封禁范围的 semver 包含预发布（22）；官方市场里有这个 id 就不看第三方（23，依赖混淆）；市场的上线开关（24）；市场 key 防 Windows 保留名、在锁里分配（25）；确认框的发布者以清单为准（16）；索引里的地址只收 https 且不指向私网（11，t03 3.5 的 `trust: "remote"`）；来源记录的 `market` 存索引地址（19）；远程合同的版本序列（26）。


w00038 第 2、3、9、11、12 条（2026-10-30）与第 17 条（2026-12-08）、[ADR 0068](../../../../../docs/adr/0068-plugin-distribution-sources-and-marketplaces.md) 第 3、4 条：市场参照 Claude Code，一个市场就是一份索引，用户按地址添加第三方市场，官方市场是预先配好的一个，官方站以后按同一格式出索引，客户端只有一套；索引直接写出每个版本的下载地址、sha256 与 `engines.neurobook`，读一个文件就够；索引与下载地址都能配镜像；签名、发布者认证与评级先留字段，现在只校验 sha256；市场有封禁列表。

与 Claude Code 的 marketplace 的关系：同样是“一份可托管在 git 仓库里的 JSON，用户按地址添加，有 `name` 与 `owner`，按条目列插件”；不同处是每个版本直接给构建好的包的地址与 sha256（第 3、14 条：用户机器上不构建），另有封禁列表，没有 Claude Code 那种指向别的仓库的 `source`。

## 2. 技术选型

无新的通用问题：下载、镜像、校验、解包、semver 与跨进程写文件都用 t03 的 3.4、3.5 与 `@notnotype/nb-file-lock` 的 `replaceLocked`；索引的结构校验用已有的 TypeBox（`Value.Check` 与 `Value.Errors`）。搜索在本地缓存的索引上做子串与前缀匹配，几百个插件的量不需要全文检索库（否决 `minisearch`、`fuse.js`：多一个依赖，排序规则写死几条就够）。

## 3. 关键设计

### 3.1 索引格式：`src/plugin-platform/shared/marketplace-format.ts`

```ts
{
  schema: "nbook.marketplace/v1",
  name: string,                 // 市场自报的名字（小写字母、数字、连字符）
  displayName?: string, description?: string,
  owner?: {name: string, url?: string},
  plugins: Array<{
    id: string,                 // publisher.name
    displayName?: string, description?: string, keywords?: string[], categories?: string[],
    publisher?: {name: string, url?: string, verified?: unknown},   // verified 预留
    repository?: string, homepage?: string, license?: string,
    rating?: unknown,           // 预留
    versions: Array<包说明去掉 file，加上 url: string, publishedAt?: string>,   // t03 的 3.1；signature 预留
  }>,
  blocked?: Array<{id: string, versions: string /* semver 范围，"*" 是全部 */, reason: string, at: string}>,
  signature?: unknown,          // 预留
}
```

- 读取宽容：不认识的字段与预留字段现在都忽略；单个插件条目或版本项不合格时跳过它、记进这次刷新的问题清单，不让整份索引作废；顶层不合格（`schema` 不对、`plugins` 不是数组）时这次刷新失败、沿用旧缓存。
- 版本项的 `sha256` 必填（第 4 条：有 sha256 的来源安装前校验；市场一律要有），`url` 按 t03 3.5 的 `trust: "remote"`：只许 https、主机不是字面的回环或私网地址；可以是相对地址，按索引地址解析。`repository`、`homepage` 只收 https，否则当没写。
- `blocked` 项：`versions` 不是合法的 semver 范围时跳过这一项、记进问题清单；`reason` 至多 500 字符，超出截断。id 以 `nbook.` 开头的插件条目丢弃（内置命名空间）。
- 同一个插件条目里版本重复、条目的 `id` 与版本项的 `id` 不同：跳过这一项。
- 上限：索引 8 MiB；超了刷新失败。

### 3.2 市场源与缓存：`src/plugin-platform/backend/markets/`

- 市场源文件 `<状态根>/plugin-sources/markets.json`（`schema: "nbook.plugin-markets/v1"`）：`official: {enabled: boolean}`、`markets: [{key, url, addedAt}]`。服务端与命令行都写，经 `replaceLocked` 互斥，key 在 `decide` 回调里分配。`key` 是本地名字：取索引的 `name`（小写字母、数字、连字符，至多 40 字符），是 Windows 保留名（`con`、`nul`、`aux`、`prn`、`com1` 到 `com9`、`lpt1` 到 `lpt9`）或 `official` 时加 `-m`，与已有的重名时加 `-2`、`-3`。缓存文件名用 key。
- 官方市场：地址与上线开关由应用的平台档案给（`plugin-platform-profile.ts` 加 `officialMarket: {key: "official", url, live: false}`），环境变量 `NBOOK_OFFICIAL_MARKET_URL` 换掉地址并视为已上线（测试与预发布用，同 `NBOOK_NETWORK_TEST_URL` 的先例）。不能删，可以停用（`official.enabled`）。`live` 为 false 时不发请求，状态是 `unavailable`（“官方市场尚未开放”），按 id 安装时跳过它。
- 缓存 `<状态根>/plugin-sources/markets/<key>.json`：`{url, etag, fetchedAt, index, problems}`，原子替换。读缓存不联网。
- 刷新 `refreshMarket(key)`：经镜像替换与出口下载（t03 的 `download`，30 秒截止；用户添加的地址按 `trust: "user"`，官方按 `"remote"`），带 `If-None-Match`；304 只更新 `fetchedAt`。失败照常报，沿用旧缓存；未知的 `schema` 写“需要更新 NeuroBook”。刷新单飞，与检查更新共用 t03 的 `AbortSignal`。
- 添加 `addMarket(text)`：写法是 https 地址，或 GitHub 简写 `o/r`（展开成 `https://raw.githubusercontent.com/o/r/HEAD/nbook-marketplace.json`，镜像表照样生效）；先取一次并校验，取不到 `market-unreachable`、不合格 `index-invalid`，地址已在 `market-exists`，都不写文件。调用方先给用户看警告（第 8 条），命令行要 `--yes`。
- 移除 `removeMarket(key)`：删记录与缓存；从它装的插件照常使用，检查更新时报 `market-missing`。它的封禁随缓存一起消失（3.4 按缓存判断）；移除的确认框写“这个市场的封禁不再生效”。
- 刷新时机跟 t03 的检查更新同一个调度（`autoCheck` 开着时每天一次，先刷新全部启用的市场、处理封禁，再检查更新）；插件页与命令行可以手动刷新。

### 3.3 从市场安装与更新：`backend/sources/market.ts`

- 来源写法（t03 的 3.3 末尾的那一档）：`<id>[@版本]` 在启用的市场里找：官方市场（已上线且启用）的缓存里有这个 id，就只看官方，不论版本兼不兼容、是否被封禁（审查 23：否则第三方可以用同一个 id 顶替官方插件）；官方没有时看第三方，只有一个第三方有时装它，来源一行标“第三方市场”，命令行要 `--yes`；两个以上时 `source-ambiguous`，详情列出各市场的 key。`<key>:<id>[@版本]` 指定市场。缓存超过 24 小时或没有时先刷新这个市场。
- 候选是索引里这个插件的版本项；选择用 t03 的 3.4，另传入封禁判断（3.4）。下载按版本项的 `url`、`sha256` 走 t03 的下载与解包；包说明里的字段与包里清单不一致时 `package-invalid`。
- 来源记录 `{kind: "market", market: 索引地址, sha256}`（t03 3.3）；`@版本` 装上即固定（t03 第 0 节第 3 条）。
- 确认框的信息（t03 的 3.8）另带：市场的显示名与是否官方；发布者以清单的发布者段为准，索引自称的 `publisher.name` 只在与它不同时以“市场写的发布者”另列（审查 16）；第三方市场的插件在来源一行带“第三方市场”。
- 检查更新：t03 的检查器加上 `market` 这一种，用刚刷新的缓存求候选，不另发请求。按 `url` 找市场（用户删了再加、`key` 变了也认得）；找不到 `market-missing`；插件不在索引里了（下架）记 `delisted`，界面写“市场里已没有这个插件”，照常可用（第 9 条）。

### 3.4 封禁：`backend/markets/bans.ts`、`backend/startup.ts`、`backend/inventory.ts`

封禁不写进登记表。判断“某个插件的某个版本是否被封禁”只看当下的市场缓存，所以换版本、撤销封禁、移除或停用市场之后，下一次启动自然恢复，不需要清除任何标记。

- 判断 `banFor(id, version, origin, caches)`：逐个启用的市场缓存，找版本满足某条 `blocked` 范围的项（`"*"` 是全部；范围用 `includePrerelease: true`，审查 22）。作用范围：官方市场的封禁对所有同 id 的插件生效，不论从哪里装的；第三方市场的封禁只对 `origin.market` 等于它的地址的插件生效。命中的全部交回（多个市场都封时都列出，审查 21）。官方市场停用后，它最后一份缓存里的封禁照样生效（停用只是不浏览、不从它安装、不刷新）；第三方市场停用即移除。
- 启动：`startup.ts` 对将要加载的版本（`pendingVersion ?? version`，切换之后）调用它，命中的不登记，`NotLoaded` 加码 `banned`（详情带市场与原因）；列表、`hello` 应答的插件项与 CLI 的说明都认它。缓存每个市场只读 `blocked` 一段：刷新时另存一份 `<key>.bans.json`（几 KB），启动不读整份索引。
- 拒装：选版本时用 t03 3.4 的 `exclude` 跳过被封禁的；`@版本` 指定了被封禁的版本时 `plugin-banned`。任何来源（本地、GitHub、git）安装官方市场封禁的 id 与版本也以 `plugin-banned` 拒绝（没有官方缓存时不拦）。启用一个被封禁的插件照常写登记表，只是启动时仍不加载，插件页那一行写原因。
- 通知：刷新后对已安装的插件逐个判断，新命中的写进 `<状态根>/plugin-sources/ban-notices.json`（`{items: [{id, version, market, reason, at, ackedAt: null}]}`，`replaceLocked`），命令行刷新也写。`nbook.plugins` 另加一个浏览器入口 `notices`，`onStartup` 激活（`onStartup` 的浏览器入口 bots、canon 已有先例），经远程合同的 `notices({})` 取 `ackedAt` 为空的项，发工作台通知（[`workbench.notifications`](../../../../../docs/specs/workbench/notifications.md)，warning 色）：“<插件> 已被 <市场> 封禁：<原因>。下次启动起不再加载。”，动作“立即重启”（t02 的可重启时才有）与“去插件页”；通知显示后窗口调 `ackNotice({id, version, market})` 写 `ackedAt`。这样重启前没人看到的、命令行写的都会补发（审查 20）。对应的封禁撤销或插件已换版本时，该项删掉。
- 插件页：被封禁的行写市场与原因（危险色），开关停用，“卸载”照常。

### 3.5 搜索：`backend/markets/search.ts`

`search({query, limit})` 在启用的市场缓存上做：按 id、显示名、关键词、说明各自不区分大小写地匹配，排序是 id 或显示名完全相同 > 前缀 > 关键词 > 说明里的子串，同档按市场（官方在前）与 id；每项交回 id、显示名、说明、市场、发布者、代码仓库、贡献摘要（最新兼容版本的）、最新兼容版本（没有时给 `newestIncompatible`）、是否已装与已装版本。服务键 `pluginMarketsKey`（`src/plugins/plugins/shared/contracts.ts`）交出 `search`，给以后的 Agent 工具用；远程合同里同名方法给插件页用。

### 3.6 远程合同与服务端：`src/plugins/plugins/shared/contracts.ts`、`backend/plugin.ts`

新方法与 t03 的写方法一样 `effect: "write"`（`browse`、`search`、`list` 是读）。新合同 `nbook.plugins/markets`（版本 1，提供方服务端，调用方浏览器）：`list`（市场源、状态：`fresh`、`stale`、`failed`、`unavailable`，上次成功的时刻，插件数，这次刷新的问题数）、`add({source})`、`remove({key})`、`setOfficialEnabled({enabled})`、`refresh({key?})`、`browse({key, query?})`（一个市场里的插件，结果同 `search` 的项）、`search({query, limit})`。从市场安装用 t03 的 `stage({source: "<key>:<id>"})`，不另加方法。`nbook.plugins/registry` 从 t03 的版本 8 升到 9，加 `notices`、`ackNotice`，`list` 的项加 `banned`（命中的封禁列表，没有时为空数组）。

### 3.7 插件页：市场（外观走设计评审）

交互与可观察状态：

- 插件页分“已安装”与“市场”两处（分页签还是分节由设计评审定）。
- 市场源一节：每个源一行，名字、地址、状态（“刚刚更新”“上次更新于 <时刻>”“刷新失败：<原因>，用的是 <时刻> 的副本”“官方市场尚未开放”）、插件数、“刷新”；第三方源有“移除”（确认框写“从它装的插件保留，但不再检查更新”）；官方源有“停用/启用”。“添加市场…”打开对话框：输入地址，确认前写第三方警告（“第三方市场里的插件没有经过 NeuroBook 审核，插件能访问你的全部作品和这台电脑。只添加你信任的市场。”），确认后取索引，失败原位写原因、对话框不关。
- 浏览：搜索框加结果列表（全部启用的市场，或选中的一个）；每项写显示名与 id、发布者、市场（第三方带标记）、说明、最新兼容版本与贡献摘要，按钮“安装”（走 t03 的确认框）、“已安装”、“可更新到 x”；只有不兼容版本的写“要求更新的 NeuroBook”、没有安装按钮；被封禁的不列出。
- 已安装一节：来源一行写市场名；被封禁的行写原因（危险色），开关停用。
- 移除市场的确认框写“从它装的插件保留，但不再检查更新；这个市场的封禁不再生效”。
- 新增 `data-*`：`data-plugin-markets`、`data-plugin-market-row`（key）、`data-plugin-market-state`、`data-plugin-market-refresh`、`data-plugin-market-remove`、`data-plugin-market-add`、`data-plugin-market-warning`、`data-plugin-market-search`、`data-plugin-market-result`（id）、`data-plugin-market-install`、`data-plugin-banned`（行上，值是市场 key）。

### 3.8 命令行：`src/cli/run.ts`、`src/cli/plugin.ts`

- `plugin market list`、`plugin market add <地址或 o/r> [--yes]`（不带 `--yes` 打印警告并以 2 退出、码 `confirmation-required`）、`plugin market remove <key>`、`plugin market refresh [key]`、`plugin market enable official`、`plugin market disable official`。
- `plugin search <词> [--limit N]`；`plugin install <id>`、`<key>:<id>[@版本]`（t03 的 `install` 认这些写法）。
- 命令行刷新写缓存与 `ban-notices.json`（同一个 `replaceLocked`、与服务端同一个函数）；通知由服务端的窗口补发。

## 4. Spec 与文档改动

- 新建 `docs/specs/runtime/plugin-marketplace.md`（`runtime.plugin-marketplace`，planned）：索引格式与读取的宽容规则、预留字段、市场源的增删与警告、官方市场的预置与上线前行为、缓存与刷新、从市场安装与更新、封禁与下架、搜索、插件页与命令行的市场部分、失败码 `market-unreachable`、`index-invalid`、`market-exists`、`market-missing`、`source-ambiguous`、`plugin-banned`；`NotLoaded` 的 `banned`。
- `runtime/plugin-sources.md`（t03 新建）：来源写法加市场一档；来源记录 `market` 的语义；检查更新加市场来源、`delisted`、`market-missing`。
- `runtime/plugin-install.md`：输出 1 的不登记原因加 `banned`（判断在 plugin-marketplace）；安装的失败码加 `plugin-banned`。
- `runtime/cli.md`：子命令表加 `market …` 与 `search`，失败码随之。
- `workbench/notifications.md` 不改（只是使用方）。
- `docs/specs/README.md` 注册表加 `runtime.plugin-marketplace`。

## 5. 切片

各片一个提交，自跑 `bun run test:affected`、`bun run typecheck`。

1. **索引与市场源**（3.1、3.2）：格式与宽容读取、`markets.json`、缓存、刷新（ETag、镜像、官方上线前）、添加移除、命令行 `market …`。测试用本机假市场（`Bun.serve` 出索引，经 `NBOOK_OFFICIAL_MARKET_URL` 与镜像表接入）。
2. **从市场安装与更新**（3.3）：来源写法、选版本、`stage`、来源记录、检查器的市场来源、下架与市场被删。
3. **封禁**（3.4）：`banFor`、启动时不登记、拒装、作用范围、`ban-notices.json` 与浏览器入口的通知与确认。测试覆盖官方与第三方两种范围、多个市场同时封禁、撤销封禁后恢复、换到未封禁版本后重启即加载、移除市场后恢复、预发布被 `*` 命中、命令行写下的封禁由窗口补发。
4. **搜索与市场合同**（3.5、3.6）。
5. **插件页的市场**（3.7）：设计评审定稿后做；Lab 场景加“官方尚未开放”“刷新失败用旧副本”“添加市场的警告”“搜索结果（含不兼容与已装）”“被封禁的已安装行”。
6. **Spec 收口**：核对验收映射，晋升。

## 6. 后续 Task 的边界（不在本 Task 实现）

- **Agent 搜索与推荐（第 11 条）**：`nbook.plugins` 贡献 `agent.tools` 的一个只读工具，参数是查询词，结果来自 `pluginMarketsKey.search`；另一个工具“提议安装”只把来源交给用户所在窗口，打开 t03 的确认框，用户确认才装，Agent 拿到的结果只有“已安装、已取消、已拒绝”。需要的窗口通道与 [`agent.contributions`](../../../../../docs/specs/agent/contributions.md) 的前台工具（`foreground`）在那个 Task 里定。
- **单个 Skill 上架（第 10 条）**：`nbook plugin pack-skill <Skill 目录> --publisher <段> [--name <段>]` 生成只含这个 Skill 的插件（清单的 `entries` 为空、顶层声明 `agent.skills`，[`runtime.plugin-manifest`](../../../../../docs/specs/runtime/plugin-manifest.md) 允许没有入口的插件），用 SDK 的 Skill 打包规则处理脚本，再出 t03 的插件包与包说明；作者把版本项贴进市场索引。要核对的是应用包里能不能跑 Skill 打包（它依赖的打包器是否随应用发布）。

## 7. 验收映射

plugin-marketplace 的场景（新 Spec 里按这个编号写）：

| 场景 | 覆盖 |
|---|---|
| 1 添加第三方市场：警告、取到并校验、重名改 key、地址不可用时不写 | `markets/markets.test.ts`、`cli.test.ts` |
| 2 索引宽容：坏条目跳过、预留字段忽略、顶层坏了沿用缓存 | `marketplace-format.test.ts`、`markets/refresh.test.ts` |
| 3 官方市场上线前写“尚未开放”、不发请求；经环境变量接入后照常；上线后的失败照常报 | `markets/refresh.test.ts`、`PluginsPage.dom.test.ts` |
| 4 从市场安装：官方有这个 id 时不看第三方（含官方无兼容版本）、只有一个第三方时要确认、歧义、指定市场与版本、sha256 不符拒装、索引里指向私网的地址被拒 | `sources/market.test.ts`、`e2e/plugin-marketplace.e2e.ts` |
| 5 从市场更新、下架后照常可用、市场被删报 `market-missing` | `updates.test.ts`、`sources/market.test.ts` |
| 6 封禁：重启后不加载、换版本或撤销或移除市场后恢复、多个市场同时封禁、预发布、作用范围、拒装、通知到确认为止、命令行写的补发 | `markets/bans.test.ts`、`plugins.test.ts`、`e2e/plugin-marketplace.e2e.ts` |
| 7 镜像替换索引与下载地址 | `markets/refresh.test.ts` |
| 8 搜索的匹配与排序 | `markets/search.test.ts` |
| 9 命令行 `market …`、`search`、按 id 安装 | `src/cli/cli.test.ts`（真实进程） |

## 8. 验证

- 单测与真实进程：各片的测试；`bun test src/cli`。
- e2e（合入前跑一次）：新 `e2e/plugin-marketplace.e2e.ts`（假官方市场经环境变量接入：浏览与安装、重启后出现、发新版本后更新、索引加封禁后刷新出通知与重启后不加载）与 `e2e/plugins.e2e.ts`。两个文件。开工前在起点上各跑一遍记基线；实施中只重跑改到的那个。
- 手动：在一个真实 GitHub 仓库放索引，`nbook plugin market add o/r` 走 raw 地址与一个真实镜像各一次。
- 未验证边界：官方站的真实索引（w00037 还没有）；几千个插件的索引的搜索与刷新耗时（现在按几百个设计）。

## 9. 测试分工

e2e 交 Sonnet 子代理（同 t03 的第 8 节）：第一段在切片 2 之前写假市场辅助与安装用例，第二段在切片 5 之后写封禁通知与市场界面的断言，用 3.7 的 `data-*`。

第二段改为与切片 5 并行：t04 还没有 `e2e/plugin-marketplace.e2e.ts`，这一段从假官方市场的辅助函数写起，用例先写、先失败，切片 5 合入后再跑。

### 两栏版插件页里市场的 `data-*` 与可观察状态

在 t03 plan.md 第 8 节“两栏版插件页的 `data-*` 与可观察状态”之上追加；t03 那份里的属性照旧。3.7 列的属性名不变，下面写清它们挂在哪里，并补上两栏版新出现的。

左栏：
- 顶部“市场”一项 `data-plugins-market-entry`，是按钮，选中时 `aria-current="true"`；下面一条分割线，再往下是 t03 的分组。
- 被封禁的插件：条目的 `data-plugin-status="banned"`（主徽标顺序见 t03 的决定 2，封禁排在待生效之后），并进“需处理”一组。

右栏的市场页：
- 根 `data-plugin-market-page`，左栏选中“市场”时出现。打开市场页不自动刷新（市场只在每天的检查与手动刷新时联网，plugin-marketplace 输出 5）。
- 市场源一节 `data-plugin-markets`：
  - 每个源一行 `data-plugin-market-row="<key>"`；
  - 行上 `data-plugin-market-state`，取值 `fresh`、`stale`、`failed`、`unavailable`，与合同的状态同名；
  - 行里的按钮：`data-plugin-market-refresh`、`data-plugin-market-remove`（只有第三方）、`data-plugin-market-toggle`（只有官方，停用或启用）。
- 移除的确认框：根 `data-plugin-market-remove-dialog`，用 `AlertDialog` 加 `run`；确认按钮是它自带的 `data-alert-confirm`（`[data-plugin-market-remove-dialog] [data-alert-confirm]`），见 t03 plan.md 第 8 节弹窗一条，框里写明“从它装的插件保留，但不再检查更新；这个市场的封禁不再生效”。
- 添加市场：
  - 打开对话框的按钮 `data-plugin-market-add`；对话框 `data-plugin-market-add-dialog`；
  - 框里依次是：地址输入 `data-plugin-market-add-input`、第三方警告 `data-plugin-market-warning`（框打开就在）、确认按钮 `data-plugin-market-add-confirm`；
  - 失败时原因写在 `data-plugin-market-add-error`，框不关。
- 浏览一节：
  - 搜索框 `data-plugin-market-search`；
  - 有两个以上可用市场时才有的范围选择 `data-plugin-market-scope`；
  - 每个结果 `data-plugin-market-result="<id>"`，同一行上 `data-plugin-market-result-market="<key>"`；
  - 结果里按状态出现其中一个：
    - 安装按钮 `data-plugin-market-install`，点了走 t03 的确认框（`data-plugin-confirm-dialog`）；
    - `data-plugin-market-installed`（已装同版本）；
    - `data-plugin-market-updatable="<版本>"`；
    - `data-plugin-market-incompatible`（只有不兼容版本，没有安装按钮）；
  - 没有结果时 `data-plugin-market-empty`。

右栏的插件详情：
- 被封禁时，详情上 `data-plugin-banned="<市场 key>"`，写市场与原因（危险色）；开关停用，卸载照常。
- 来源是市场时，`data-plugin-origin="market"`，来源一行写市场名。

两个输入框的属性挂在 nb-ui 的 `Input` 上：带图标或清除按钮时它落在外层容器上，不带时落在 input 本身。e2e 用 `[data-plugin-market-search] input, input[data-plugin-market-search]` 这类写法两种都认；不为了让属性落在 input 上而去掉原型里的图标与清除按钮。

市场在界面上的名字（市场源一行、搜索结果、详情的来源与封禁、封禁通知都一样）：官方写“官方市场”，第三方写索引里的名字，没有名字时写 key。

封禁通知：工作台通知，e2e 按通知里的文字断言（“<插件> 已被 <市场名> 封禁”），动作按钮按名字找。

## 10. 不做与风险

不做：签名与发布者认证的校验、评级的显示（只留字段）；付费插件、权限沙箱（第 12 条）；市场的分类浏览与排行；索引分页或增量更新；企业白名单与禁用第三方市场的策略；自动更新。

风险：

- **一个第三方市场可以给出别人的插件 id**：作用范围（第 0 节第 2 条）让它封不掉别人的插件；官方有这个 id 时按 id 安装只看官方，同 id 的第三方条目要用户显式写市场名才装。由 `bans.test.ts` 与 `market.test.ts` 的跨市场用例兜底。
- **启动读封禁**：每个启用的市场读一个几 KB 的 `<key>.bans.json`；文件坏了当没有封禁并记诊断（不因为缓存坏了停用插件）。
- **官方市场地址一旦发布不能改**：第 0 节第 1 条定下后写进平台档案；以后要搬，靠索引里加“已搬到”的字段（预留，不在本 Task 实现）。
- **封禁的“立即”实际是下一次启动**：通知必须带“立即重启”，t02 不可重启时（没有托管宿主）只能提示手动重启；`e2e` 覆盖可重启的那一种。
- **索引变大**：8 MiB 上限与整份读入内存；超过时再做分片，现在记已知限制。
