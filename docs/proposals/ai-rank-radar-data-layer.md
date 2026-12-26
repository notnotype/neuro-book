---
schema: nbook.proposal/v1
status: accepted
created: 2026-12-26
decided: 2026-12-26
supersedes: []
superseded-by: null
specs:
  - docs/specs/radar/data-layer.md
  - docs/specs/radar/content-comments-and-corpus.md
  - docs/specs/radar/analytics-and-tools.md
adrs: []
---

# AI 扫榜系统（Phase 1）：五平台双模数据采集层、一等正文段评契约与本地时序架构

本提案定义 NeuroBook AI 扫榜能力（Radar）第一阶段的完整数据底座：覆盖**番茄小说、起点中文网、晋江文学城、七猫中文网、刺猬猫**五大网文平台的**双模采集架构（直连公开接口 + 复用作者本机 Chrome CDP + 手动快照兜底）**、零原生依赖反爬字体解码方案、应用级 SQLite 本地时序快照模型、**一等「正文段落 ↔ 段评统计 ↔ 章评 ↔ 书评」结构化契约与 StyleLab 语料导出规范（`nb-stylelab-corpus-v1`）**、确定性统计聚合引擎以及面向 Agent / Bot / MCP 的防幻觉分析工具契约。

---

## 一、问题

1. **选题与市场感知缺乏本地可追溯的时序数据底座**：
   - 网文作者在立项开书（对接 [开书体系与文风生态](book-genesis-notes-and-style-ecosystem.md)）与连载复盘时，高度依赖对各大平台阅读榜、畅销榜、新书榜及「30 万字以内近期更新书库」的横向扫榜；但手工刷榜只能看到单日局部切面，无法观察 24h / 7d / 30d 的新晋起量、飙升斜率、霸榜稳定性与掉榜规律。
   - 若直接让大模型联网搜索或盲读海量原始榜单列表，极易混淆不同平台的热度口径（如把番茄「在读人数」、起点「月票/总推荐」、晋江「收藏/营养液」、七猫「热度值」横向硬比），甚至编造平台从未公开的完读率、追读转化率等作者后台私有指标。
2. **五大平台反爬机制高度异构，单一采集通道脆弱**：
   - 不同平台乃至同一平台的不同页面混合了公开 JSON 接口、移动端 SSR、GB18030 传统页面、折行畸形 HTTP 响应头、动态 PUA / TTF 字体反爬（番茄 CFF `.woff`/`.woff2` 全文混淆、起点 `.ttf` 数字混淆）以及强 JS Cookie / 滑块验证码挑战（如起点 PC 书库、番茄书库）。
   - 纯 HTTP 采集无法覆盖强风控书库与需用户授权登录态的内容；而纯浏览器自动化（每次必起 Chrome）又过于笨重，无法在后台轻量定时静默跑日常榜单快照，且现有开源脚本（如 `oh-story` 的 `setup-cdp-chrome.js`）在复制登录态时需强杀用户全部 Chrome 窗口，在 Windows Chrome 127+ App-Bound Cookie 加密下还会频繁失效。
3. **缺少「正文段落 ↔ 段评密度 ↔ 章评 ↔ 书评」的一等联动契约**：
   - 作品不仅有榜单宏观热度，更有微观文本信号：网文里写得精彩、有巧思、伏笔呼应、张力拉满或有梗好玩的段落，往往伴随着极高的**段评（本章说 / 想法 / 间帖吐槽）数量与点赞突刺密度**。
   - 这一信号既是后续作者在 NeuroBook 内以 [`nb-reader`](../../packages/nb-reader/AGENTS.md) 沉浸阅读对标书与交由 [`nb-story`](../../packages/nb-story/AGENTS.md) 拆解剧情图谱的基础输入，更是隔壁 `neurobook-style-lab`（StyleLab）挖掘高光段落、训练文风标注与评测模型的**核心金标信号源**。若不在第一阶段将正文分段、作者的话剥离、段评章内归一化热度与零 PII 脱敏导出设计为一等契约，后续接入阅读景与 StyleLab 将面临推倒重建。
4. **跨作品全局数据与单作品 `.nbook/` 的存储边界需严格隔离**：
   - 扫榜快照、跨平台书库索引、反爬字体缓存与语料导出包属于**跨作品、应用级**的创作情报资产，体积随每日快照与章节采样增长至数十至数百 MB，绝不能混入单部作品项目的 `.nbook/` 目录污染作品 Git 仓库或拖慢项目子进程。

---

## 二、目标与非目标

### 目标

1. **五平台全集覆盖与实事求是的优雅降级**：
   - 覆盖番茄、起点、晋江、七猫、刺猬猫五大平台的核心榜单、潜力新书书库与书籍详情（数据范围取 `oh-story`、`Qbook`、`fanqie-radar`、`fanqie-rank-scout` 四个参考项目的有效并集）。
   - 建立严格的自动路由与优雅降级机制：实测直连可达的走轻量直连；遇 WAF / 登录态挑战的自动或提示切换本机 Chrome CDP；短期遇极强私有签名（如仅限原生 App 签名接口）的条目明确标记 `skipped_app_only` 或 `cdp_required` 并记录诊断原因，**绝不伪造数据、绝不卡死整批采集任务**。
2. **三模协同采集架构（Mode A 直连 + Mode B 无痛 CDP + Mode C 手动快照兜底）**：
   - **Mode A（直连 HTTP / 移动 SSR / 宽容 TLS）**：零浏览器开销、支持后台定时静默采集，内置限速、重试、条件缓存与结构漂移熔断，并在 Bun + TypeScript 下以**零原生依赖**攻克番茄 PUA 字体解码、起点 TTF 数字解码、晋江 GB18030 解码与七猫折行 HTTP 头解析。
   - **Mode B（复用作者本机 Chrome CDP）**：原生 WebSocket CDP 直连，提供**不杀主浏览器、不抢窗口焦点、不污染主 Profile** 的跨平台（Windows / macOS / Linux）附着与专用持久化登录 Profile 体验，攻克番茄/起点强风控书库页、段评/章评/书评及用户自有已购/免费章节拉取。
   - **Mode C（手动导入 / 粘贴快照）**：支持导入标准 JSON 快照、`oh-story` 兼容榜单 Markdown 或直接粘贴网页榜单文本，确保单站临时改版时业务不断流。
3. **一等「正文 ↔ 段评 ↔ 章评 ↔ 书评」数据模型与 `nb-stylelab-corpus-v1` 导出契约**：
   - 在 Provider 接口与本地 SQLite Schema 中原生建好章节正文（严苛分离 `body_text` 与 `author_ps_text`）、段落级锚点（0-based `para_index`、稳定 `para_id`、对话判定、SHA-256）、段落热度与章内归一化指标（每百字评论数、章内分位数、章内中位数倍率 `chapter_median_ratio`）、精选热评/争议评以及整书书评表。
   - 原生支持幂等导出符合 StyleLab 规范的四表 JSONL + `manifest.json` 语料包（`nb-stylelab-corpus-v1`），内置入库级零 PII 加盐哈希脱敏与本地研究权限护栏。
4. **应用级状态根隔离、确定性统计引擎与防脑补 AI 契约**：
   - 核心引擎下沉为独立工作区包 `packages/nb-radar`，产品侧由应用内置插件 `nbook.radar` 装配在 `server` 与 `browser` 实例，所有持久化落盘于 `<StateRoot>/radar/`，零侵入单作品 `.nbook/`。
   - 先由纯代码确定性引擎算出跨平台口径隔离的题材热度中位数、新书友好度、热度密度、多榜重合、24h/7d/30d 涨跌掉榜与高频标签/书名词，再经 `agent.tools`、`nbook.schedule` 与 `nbook.mcp-server` 供内置 Agent、常驻扫榜 Bot 与外部 MCP 客户端按需抽样消费。

### 非目标

- **Phase 1 不重复发明拆书流水线**：[`packages/nb-story`](../../packages/nb-story/AGENTS.md) 已具备完整的 V9 小说记忆图构建、防剧透投影与问答能力；扫榜层只负责把公开/用户已购授权的章节与段评热度标准交付给阅读景、`nb-story` 与 StyleLab，后续拆书只需补分析 Skill 与提示词。
- **官方绝不内置盗版源或绕过付费墙爬虫**：不接入任何第三方笔趣阁类盗版站点，不破解平台 VIP 付费鉴权或 App 私有加密签名；VIP 正文与需登录评论仅允许作者通过本机自有 Chrome 登录态对已购/有权限内容按需拉取，且严格限制在本机个人研究范围内，禁止自动上传公网。
- **绝不自动化破解人机验证码（CAPTCHA）**：遇到滑块、点选或人机验证页时，程序立即停止自动重试并挂起为「等待用户在已打开的 Chrome 窗口手动完成验证」，严禁调用任何打码服务或模拟轨迹绕过。
- **Phase 1 提案阶段不捆绑复杂看板 UI 定稿**：可视化扫榜看板将在 Phase 2 通过 3 套独立 UI 方案盲评拍板后再实装，Phase 1 聚焦把采集层、存储层、统计层、导出契约与 CLI / Agent 工具验证扎实。

---

## 三、当前行为与证据

### 3.1 NeuroBook 现有架构与可复用基座核查

于 2026-12-26 核查当前仓库源码与规范（[`monorepo-boundaries.md`](../modules/monorepo-boundaries.md)、[可扩展应用平台](extensible-application-platform.md)、[多实例运行时拓扑](multi-instance-runtime-topology.md)、[插件的数据与状态](plugin-data-model.md)、[`plugin-api.md`](../specs/runtime/plugin-api.md)）：

1. **运行位置与数据隔离**：服务端宿主通过 `stateRootKey`（公开 SDK 导出为 `hostStateRootKey`）提供应用级状态根 `<StateRoot>`；`location: "server"` 入口天然服务跨作品全局能力，无需启动 `location: "project"` 项目子进程，也不会触碰任何作品目录下的 `.nbook/`。
2. **网络出口、后台任务与进程锁**：
   - 应用内置插件 [`nbook.network`](../../packages/neuro-book/src/plugins/network/shared/contracts.ts) 提供 `networkKey`（`fetchFor(override?)`），统一管理跟随系统代理、自定义代理与直连选路；而第三方外部插件目前无法从 `@notnotype/nb-plugin-sdk` 取得 `networkKey`（见 `plugin-sdk/GUIDELINES.md` 第 7 节）。
   - 应用内置插件 [`nbook.tasks`](../../packages/neuro-book/src/plugins/tasks/shared/contracts.ts) 提供 `tasksKey`，支持应用级后台任务（`owner: { kind: "app" }`）进度上报、状态栏汇总、取消信号联动与等待用户处理态（`state: "waiting"`）。
   - 工作区已有 `@notnotype/nb-flock`（进程级不判旧独占锁）与 `packages/nb-workflow` 的 `./bun-sqlite` 子路径分层范式（主入口纯 TS 零运行时依赖，SQLite 仓储隔离在 `./bun-sqlite`），且仓库内并排存在个人情报工作台 `packages/cosmos`。
3. **Agent、定时日程、MCP 与阅读器衔接点**：
   - 插件向 [`agent.contributions`](../specs/agent/contributions.md) 登记带 `external: true` 的只读/幂等工具后，不仅内置对话与常驻 Bot（配合 [`bots.schedule`](../specs/bots/schedule.md) 每日定时触发）可直接调用，[`nbook.mcp-server`](../specs/agent/mcp-server.md) 也会自动将其映射为外部 Claude Code / Codex 可调用的 MCP 工具。
   - [`packages/nb-reader`](../../packages/nb-reader/src/source.ts) 的 `ReaderBlock` 以 `{ blockIndex, paragraphKey, commentable, blockType, renderedHtml }` 定位段落与段评气泡（对齐 [官方小说站设计](site-novels.md) 的稳定段落锚点模型），与本提案的章节段落表可直接同构映射。

### 3.2 四个参考开源项目采集与统计实现深度剖析

通过只读检视四个参考项目的最新源码（2026-12 快照），横向对比如下：

| 维度 | `zenstory-ai/oh-story` (`story-long-scan`) | `QiuNova/Qbook` (`server.py`) | `WindXRan/fanqie-radar` | `xiaomomini/fanqie-rank-scout` |
|---|---|---|---|---|
| **覆盖平台** | **5 平台全集**（番茄、起点、晋江、七猫、刺猬猫） | 番茄（主力）+ 起点（移动 HTML 简版） | 番茄（男女频阅读/新书榜）+ 红果短剧 | 番茄（男女频阅读/新书全分类榜） |
| **采集通道** | 起点榜单走 `m.qidian.com` 直连 SSR；其余 4 平台与起点/番茄书库**全走 Chrome CDP**（依赖外部 `agent-browser` CLI） | 纯 Python `urllib` 直连番茄动态 JSON 接口 `/api/rank/category/list`（每类取前 30 本） | 纯 Python `urllib` 直连番茄榜单 SSR `window.__INITIAL_STATE__` | 纯 Python `urllib` 直连榜单 SSR + `/api/book/info?bookId=` 反查明文详情 |
| **反爬字体处理** | **番茄**：不解字体，绕道逐本同步 XHR 请求 `/page/{id}` 详情页取明文（数百本需分批请求）；**起点书库**：纯 JS 解析 `.ttf` 的 `cmap` + `post` v2.0 字形名（`zero..nine`） | **像素点阵匹配**：下载番茄 `.woff2` 与 16.5 MB `SourceHanSansSC-Normal.otf`，用 `Pillow` + `numpy` + `fontTools` 渲染 48×48 二值点阵按 10% 汉明距离阈值匹配 | **静态码表硬解**：硬编码 `_START_CODE = 58344`（`0xE3E8`）起 381 字符数组（表内残留 10 处 `\uFFFD` 未知槽位，且平台一旦换表会静默解出乱码） | 不解 PUA，调 `/api/book/info` 反查明文书名/作者/字数；反查失败时把 PUA 替换为 `□` 并回退静态快照 |
| **CDP 体验与缺陷** | `setup-cdp-chrome.js` 支持三平台路径探测与端口进程树归属核验，但**重建登录态时强杀用户所有运行中的 Chrome 进程**（`pkill -9` / `taskkill /F`）并暴力拷贝 `Cookies` | 无 CDP（遇强风控页无回退通道） | 无 CDP | 无 CDP |
| **确定性聚合与指标** | `aggregate-rank.js`：**跨平台热度口径严格隔离**、重复子榜签名去重、番茄等额采样上限标注（`perGenreCap`）、稀疏样本告警（`<15` 本，刺猬猫 `<10` 本）、多榜重合、书名 2-gram、按需 `--sample` 抽样 | 每日快照对比（排名升降、`±15%` 在读涨跌、`NEW` 新上榜）、效率指数 `read_count / 万字`、`jieba` TF-IDF + 防编造 AI 爆款词提取 | **非虚构/出版实操书过滤**（`is_nonfiction` 剔除运营教程/指南）、女频短书六维仿写评分与男频长连载母本评分、新书榜∩阅读榜跨榜强信号、MCP 版权字段投影 | `checkup.json` 题材体检（在读中位、`median_delta_pct`、`trend7_pct`、新书占比）、在读密度 `(在读/万) / 字数(万)`、零依赖 MCP |
| **正文与三级评论** | 无（扫榜仅到百字简介） | 仅支持用户手动上传本地 `.txt` 切章做三阶段拆书，无评论采集 | 无（安全红线明确不内置整本下载） | 无 |

### 3.3 2026-12-26 五平台真机克制连通性实测矩阵

于 2026-12-26 在当前 Linux + Bun 环境下执行单线程串行轻量探针（每次请求间隔 `≥ 950ms`，零并发轰炸，遇挑战立即停步记录；探针脚本与原始响应摘要留存本地 `.local/radar-research/`，不入库），并解包实测了番茄线上反爬字体文件。实测核心发现如下：

1. **意外惊喜一（晋江与刺猬猫榜单/详情无需 Chrome CDP 即可高速直连）**：
   - `oh-story` 将晋江与刺猬猫全部绑死在 Chrome CDP 上；本次真机实测证明：晋江 `topten.php`（`gb18030`，495ms 返回全站 18 频道 615 本书）、`onebook.php`（46ms 返回详情、免费章节正文、`作者有话说` 独立 DOM 块与本章评论）以及晋江 App CDN 公开接口 `app-cdn.jjwxc.net/androidapi/novelbasicinfo`（174ms 返回 6 KB 纯净 UTF-8 JSON，含精确字数、收藏、营养液、积分与总评数）**全部支持免登录 HTTP 直连**！
   - 刺猬猫 `rank-index`（197ms 返回月票/订阅/点击/新书/吐槽/刀片等全榜单 85 本书）与 `/book/{id}` 详情页（148ms）同样**免登录 HTTP 直连即通**；仅章节正文 `/chapter/{id}`（返回 5.8 KB 登录壳）与段落间帖吐槽需走 Mode B（CDP 登录态）。
2. **意外惊喜二（七猫在 `Bun.fetch` 下报 `Malformed_HTTP_Response` 的根因与纯 TS 攻克）**：
   - 用标准 `Bun.fetch()` 请求七猫任何页面均报错 `Malformed_HTTP_Response`——根因并非反爬封禁，而是七猫服务器返回的 HTTP 响应头含有已废弃的 RFC 7230 `obs-fold` 折行头（多行 `Content-Security-Policy` 行首带空格），被 Bun 内置严格 HTTP 解析器直接拒绝。
   - 实测改用 35 行基于 Bun 内置 `node:tls` 的宽容 HTTP/1.1 读取器（展开 `\r\n[ \t]+` 折行头）后：七猫书库筛选页 `/shuku/a-a-a-1-1-a-0-click-1/`（`3天内更新·30万以下·连载中`，HTTP 200，100.7 KB，15 本完整卡片）与排行榜 `/paihang/boy/hot/date/`（HTTP 200，107.4 KB，前 20 名书目与链接）**均无需 Chrome 直接拉通**！同时实测发现七猫排行榜 SSR 首屏不含「热度」数值（`heatMatchCount: 0`，热度数值与 20 名之后翻页由前端异步注水），因此在双模架构下：Mode A 直连直接拿名次与元数据，需精确热度值时平滑升级 Mode B 补齐。
3. **意外惊喜三（番茄反爬字体的二进制真身实证）**：
   - 实测番茄榜单页 `/rank/1_2_262`（HTTP 200，338ms）的 `@font-face` 同时下发 `.woff2`（`47,564 B`）与 **WOFF 1.0 `.woff`（`53,416 B`，`dc027189e0ba4cd.woff`）**。
   - 用 Bun 内置 `node:zlib`（`inflateSync`）零依赖解包该 `.woff` 的 `CFF ` 表后实证：其内部字体名正是 **`SourceHanSansSCNormal`（`Version 2.002; hotconv 1.0.116; makeotfexe 2.5.65601`）**，共 366 个字形（重命名为 `gid58344..gid58724`，对应 PUA `U+E3E8..U+E564`）。核对探针榜首《系统想害我，我选择上交国家》（`bookId=7650499837250522137`），动态榜单接口 `/api/rank/category/list` 返回明文数字 `read_count: "1100278"`、`wordNumber: "1419821"` 与含 PUA 书名，而 `/api/book/info`（287ms，4.1 KB）返回 100% 明文 UTF-8 JSON，`/api/reader/directory/detail`（260ms，170 KB）返回全部 646 章分卷目录，免费章 `/reader/{itemId}`（283ms，36 KB）直接在 SSR JSON 中返回 100 段正文（同样采用该套 PUA 字体编码）。
4. **明确的风控边界实证**：
   - **番茄书库** `/library/audience1-stat1-count0/page_1?sort=hottes` 直连返回 `9,499 B` 空壳（`bookLinkCount: 0`，前端依赖字节跳动 `msToken` / `a_bogus` 签名异步拉取），**必须走 Mode B（Chrome CDP）**。
   - **起点中文网**：移动端 `m.qidian.com` 直连极稳（月票榜 386ms、详情页 676ms、全目录 `/catalog/` 10 卷完整树、免费章正文与 `authorSay` 直出），但实测核明 `m.qidian.com/rank/fin/`（完本榜）返回 **HTTP 404**（移动端导航仅开放 `yuepiao`、`hotsales`、`readindex`、`newfans`、`rec`、`update`、`sign`、`newbook`、`newauthor` 九榜，且移动端 `sign` 合并了签约新书榜）；同时 PC 站 `www.qidian.com/all/...` 书库直连返回 **HTTP 202（209 B，`/C2WF946J0/probe.js` 挑战页）**。因此起点的 **PC 30 万字人气新书书库、完本榜、独立新人签约新书榜、精确收藏榜、VIP 章节以及核心金标「本章说（段评 + 章评）」均明确归入 Mode B（Chrome CDP）**。

#### 五平台「榜单 / 书库 / 详情」与「目录 / 正文 / 书评 / 章评 / 段评」实测可用性总矩阵

| 平台 | 数据项 | Mode A（直连 HTTP / SSR / TLS）实测结论 | Mode B（复用本机 Chrome CDP）定位 | Phase 1 策略与降级标记 |
|---|---|---|---|---|
| **番茄小说** | 男女频阅读榜 / 新书榜 / 全分类榜 | **直连全通**（`/rank` 取 `rankVersion` + `/api/rank/category/list` 分页 JSON + PUA 解码） | 备用兜底 | **主力 Mode A**（每分类支持 Top 30+） |
| | 书库「最热」（连载 ≤30 万字） | 直连返回 9.5 KB 空壳（前端签名接口） | **CDP 稳定可读**（翻页提取 + 详情合并） | **仅 Mode B**（无 CDP 时标 `cdp_required` 跳过） |
| | 书籍详情 & 分卷章节目录 | **直连全通**（`/api/book/info` 明文 JSON + `/api/reader/directory/detail` 全目录） | 备用兜底 | **主力 Mode A** |
| | 章节正文（免费章 vs 锁章） | **免费预览章直连可达**（`/reader/{itemId}` SSR 含段落 + 同套 PUA 解码）；锁章需登录/App | 已登录 Web 端可读解锁范围章节 | 免费章 Mode A/B；锁章按用户自有 CDP 权限拉取或标 `auth_required` |
| | 书评 / 章评 / 段评（想法） | Web 直连无公开未签名段评明细接口 | Web 阅读器仅暴露有限评论入口（主力段评在番茄 App 签名接口） | Web 可见部分走 Mode B；App 专属强签名段评标 `skipped_app_only`，**绝不逆向破解** |
| **起点中文网** | 月票 / 畅销 / 签约新书 / 公众新书 / 新人 / 推荐 / 阅读指数 / 书友粉丝榜 | **直连全通**（`m.qidian.com/rank/*` 内嵌 `vite-plugin-ssr_pageContext` 明文 JSON） | PC 端可补采更细的榜单值与总推荐 | **主力 Mode A** |
| | 完本榜 / 独立新人签约榜 / 收藏榜 / ≤30 万字 3 日更新人气书库 | 移动端无完本榜（404）；PC 直连返 HTTP 202 `probe.js` JS 挑战 | **CDP 稳定可读**（含纯 TS 解码 `qd_anti_spider/*.ttf` 字数字体） | **仅 Mode B**（无 CDP 时标 `cdp_required` 跳过） |
| | 书籍详情 & 分卷章节目录 | **直连全通**（`m.qidian.com/book/{bid}/` 与 `/catalog/` 明文 `vs[].cs[]` 目录树） | 备用兜底 | **主力 Mode A** |
| | 章节正文 & 作者的话 | **免费章直连全通**（`chapterInfo.content` 与 `authorSay` 物理分离）；VIP 章需订阅登录态 | **作者已购 VIP 章经 CDP 原生可读**（无盗版风险） | 免费章 Mode A；已购 VIP 章 **Mode B（仅用户自有登录态）** |
| | **段评（本章说）& 章评 & 书评** | 直连受 WAF `probe.js` 与 `_csrfToken` 拦截 | **CDP 极高价值金标源**：Web 阅读器每段带 `data-segid`、段评气泡数 `reviewSummary` 及段内高赞/高回复热评列表 | **StyleLab 一号金标源（Mode B 重点支持）** |
| **晋江文学城** | 收入金榜 / 月榜 / 季度榜 / 完结金榜 / 新手金榜 / 千字金榜 | **直连全通**（`topten.php` `gb18030` 解码，单页覆盖 18 分频 600+ 本） | 登录态波动时兜底 | **主力 Mode A**（较 `oh-story` 省去必开 Chrome 门槛） |
| | 书籍详情（收藏/营养液/积分/总评数）& 目录 | **直连全通**（优先 `app-cdn.jjwxc.net/androidapi/novelbasicinfo` 6 KB JSON，回退 `onebook.php`） | 备用兜底 | **主力 Mode A** |
| | 章节正文 & 作者有话说 | **免费章直连全通**（`#noveltext` 正文与 `.readsmall` 作者有话说天然分离）；VIP 章加密需已购登录 | 已购 VIP 章经用户自有登录 Chrome CDP 可读 | 免费章 Mode A；已购 VIP 章 Mode B |
| | 书评 & 章评（按章盖楼）& 段评 | **免费章章评与作品长短评直连可读**（`onebook.php`）；PC 端无起点式密集段评（段评主要在晋江 App） | 登录态可翻更多评论页 | **书评 + 章评主力 Mode A/B**；段评按平台特性标 `platform_chapter_centric` |
| **七猫中文网** | 男女频大热榜（日/月）/ 新书榜 / 完结榜 / 收藏榜 + ≤30 万字 3 日更新点击书库 | **纯 TS `node:tls` 宽容折行头直连全通**（书库 100% 完整；排行榜直连拿 Top 20 名次与书目，缺动态热度数字） | **CDP 补齐排行榜精确「热度」数值**与滚动加载条目 | **Mode A 快速拿榜 + Mode B 补热度值** |
| | 详情 / 目录 / 正文 / 书评 / 段评 | 详情页 SSR 含热门书评摘要与首章入口；完整正文与段评依赖前端注水/App | CDP 可读 Web 免费阅读页正文与可见书评 | 详情/精选书评 Mode A；正文 Mode B；深层段评标 `skipped_app_only` |
| **刺猬猫** | 月票榜 / 订阅榜 / 点击榜 / 收藏榜 / 推荐榜 / 新书榜 / 吐槽榜 / 刀片榜 | **直连全通**（`rank-index` SSR 单页直出 9 榜 Top 10 及链接，197ms） | 翻更多页或遇临时风控时兜底 | **主力 Mode A** |
| | 书籍详情 & 书评区长短评 | **直连全通**（`/book/{id}` SSR 含标签、数据、书评区首页与目录链接） | 备用兜底 | **主力 Mode A** |
| | 章节正文 & **间帖（段落吐槽 `tsukkomi`）** | 直连 `/chapter/{id}` 返回 5.8 KB 登录拦截壳（正文走 `my_encrypt` 会话密钥） | **二次元高密度段评金标源**：已登录 Chrome CDP 下正文与每段间帖吐槽数、热评列表完整可读 | 详情/书评 Mode A；**正文 + 段落间帖走 Mode B** |

---

## 四、方案（含备选方案与取舍）

### 4.1 模块划分、依赖方向与状态根物理隔离

#### 备选方案对比

- **备选 A：做成纯外部第三方插件仓库（仅依赖 `@notnotype/nb-plugin-sdk`）**
  - *优点*：与主仓库完全解耦，独立发版。
  - *致命短板*：① 当前 SDK 未向第三方插件暴露 `nbook.network`（`networkKey`，导致采集请求无法遵循用户在 NeuroBook 设置页配置的代理与出口规则）与 `nbook.tasks`（`tasksKey`，无法接入统一后台任务栏与挂起等待验证码状态）；② 无法使用 `@notnotype/nb-flock`（含 `bun:ffi`，外部插件打包器 `nbooke build` 禁止多产物与原生 FFI）；③ 同仓库并排的个人情报工作台 `packages/cosmos` 以及离线 StyleLab 语料导出 CLI 无法直接复用采集与统计内核。
- **备选 B：全部代码直接塞进 `packages/neuro-book/src/plugins/radar/` 内置插件**
  - *优点*：能直接用 `networkKey`、`tasksKey`、`settingsKey` 等全部内置能力。
  - *短板*：将五平台解析器、PUA 字体解码器、CDP 协议客户端、确定性统计引擎与 SQLite 时序仓储耦合在应用包内部，违反 [`monorepo-boundaries.md`](../modules/monorepo-boundaries.md)「领域 Module 负责业务规则和数据所有权，UI / 插件负责装配编排」的分层原则，既拖慢单包测试，也阻碍 `packages/cosmos` 或独立命令行复用。
- **推荐方案 C（最终选型）：独立工作区领域包 `packages/nb-radar` + 应用内置插件 `nbook.radar`（`packages/neuro-book/src/plugins/radar/`）**
  - **分层职责**：
    1. **`packages/nb-radar`（`@notnotype/nb-radar`，`private` 工作区领域包）**：
       - 根入口 `.`（纯 TypeScript，不引 Vue / DOM / `@notnotype/neuro-book`，`fetch` 与 `clock` 由调用方注入）：五平台 `DirectHttpAdapter`（含 `node:tls` 七猫折行头传输器）、原生 WebSocket `CdpBrowserAdapter`、零原生依赖字体解码器（番茄 WOFF1 CFF 轮廓哈希 + 起点 TTF `cmap/post`）、手动快照解析器、确定性统计聚合引擎、零 PII 脱敏器与 `nb-stylelab-corpus-v1` 导出器。
       - 子路径 `./bun-sqlite`（沿用 `@notnotype/nb-workflow/bun-sqlite` 范式，仅在 Bun 后端导入）：`radar.sqlite` 迁移、WAL 时序仓储、幂等快照写入与差分查询，单写者锁依赖 `@notnotype/nb-flock`。
       - 子路径 `./contracts`（纯 TypeBox Schema 与 DTO，零 `node:*` / `bun:*`）：供插件 `shared/contracts.ts` 与前端视图安全导入，通过 `architecture.test.ts` 边界检查。
    2. **`nbook.radar`（`packages/neuro-book/src/plugins/radar/`，内置插件）**：
       - **仅声明 `server` 与 `browser` 两个运行位置入口，不声明 `project` 入口**：从拓扑根源上杜绝启动项目子进程或向单作品 `.nbook/` 写入任何字节。
       - `server` 入口依赖 `stateRootKey`、`clockKey`、`diagnosticsKey`、`networkKey`（复用应用代理选路）、`tasksKey`（在状态栏展示扫榜进度、取消按钮与「等待手动过验证码」提示）、`settingsKey`，并向 `commands.definitions`、`agent.tools`（标记 `external: true`，自动打通内置 Agent、常驻 Bot、`nbook.schedule` 周期任务与 `nbook.mcp-server`）及 `agent.skills` 贡献扫榜能力。
       - `browser` 入口（Phase 2 实装看板界面，Phase 1 先交最小状态命令与设置分区）只经 `ctx.remote.use(radarContract)` 访问服务端。

#### 状态根存储布局（严格全局隔离）

所有持久化资产统一收敛在应用状态根 `<StateRoot>/radar/` 下（并自动受 `@notnotype/nb-flock` 的 `radar.lock` 保护单写者并发）：

```text
<StateRoot>/radar/
├── radar.lock                  # nb-flock 进程级独占写锁
├── radar.sqlite                # 主时序与语料数据库（WAL 模式，含榜单快照、正文段落、脱敏评论）
├── radar.sqlite-wal
├── radar.sqlite-shm
├── salt.key                    # 本机随机生成的 32 字节评论 ID / 作者哈希脱敏盐（0600 权限，永不导出）
├── fonts/                      # 反爬字体解码映射缓存（<woff_sha256>.json，单文件 ~6 KB）
├── chrome-profile/             # 可选：NeuroBook 专用持久化扫榜 Chrome 用户目录（0700 权限，与用户主 Chrome 物理隔离）
└── exports/                    # 按需导出的 nb-stylelab-corpus-v1 语料包目录（默认 private_local_research）
    └── <export_id>/
        ├── manifest.json
        ├── works.jsonl
        ├── chapters.jsonl
        ├── para_comments.jsonl
        └── book_reviews.jsonl
```

---

### 4.2 三模采集路由与跨平台无痛 Chrome CDP 附着体验

#### 1. Mode A：直连公开接口 / 移动 SSR / 宽容 TLS 传输层

- **礼貌限速与退避预算**：按平台域名独立维护令牌桶（默认单平台并发 `= 1`，请求间隔 `800ms–1500ms` 带 `±20%` 随机抖动；批量分类扫榜支持传入 `AbortSignal` 随时秒级中止）。仅对网络瞬断与 `502/503/504` 做至多 2 次指数退避；遇 `403`、HTTP `202` 挑战壳、重定向至登录/安全页时**立即停止重试并转入降级判定**，绝不死磕触发 IP 封禁。
- **条件缓存与同日幂等**：榜单导航分类表（如番茄 70+ 分类与 `rankVersion`）缓存 6 小时；同一自然日（按本地日历日 `YYYY-MM-DD`，吸取 `oh-story` 避免 `toISOString()` UTC 跨零点覆盖昨日快照的教训）默认复用当日最新成功快照，用户显式点「强制刷新」时写入新 `run_id` 并更新当日最新快照投影。
- **结构漂移探测器（Schema Drift Detector）**：参考 `oh-story` 的数据质量门禁并结构化升级——每次解析计算核心字段完整率（如书名解析率、题材命中率、核心热度命中率）。若单榜条目数 `< 预期下限` 或某核心字段缺失率 `> 50%`，拒绝把残缺空榜静默覆盖为正常快照，自动标记 `status = "schema_drift"` 或触发 Mode B 重试，并发出 `radar.schema-drift` 诊断。

#### 2. Mode B：跨平台无痛 Chrome CDP 模式（彻底告别「强杀主浏览器」）

针对 `oh-story` `setup-cdp-chrome.js`「为复制加密 Cookie 必须 `killall` 用户全部 Chrome 窗口 + Windows Chrome 127+ App-Bound Encryption 导致跨目录复制 Cookie 失效」的两大工程痛点，NeuroBook 采用**原生 WebSocket CDP 客户端（零 `agent-browser` 二进制依赖）+ 三级非破坏附着策略**：

1. **第一优先级｜直连已就绪调试端口（零打扰附着）**：
   - 先探测用户配置的 `127.0.0.1:<port>`（默认 `9222`，支持用户在主 Chrome 开启 Chrome 136+ `chrome://inspect/#remote-debugging` 或带调试参数启动的日常实例）。握手校验 `/json/version` 的 `webSocketDebuggerUrl` 后直接复用，**绝不关闭或重启用户任何现有标签页**。
2. **第二优先级｜一键拉起「NeuroBook 扫榜专用 Chrome 实例」（`<StateRoot>/radar/chrome-profile/`）**：
   - 若端口未监听，插件跨平台自动定位本机浏览器可执行文件（Windows 支持 Chrome / Edge `PROGRAMFILES` 与 `LOCALAPPDATA`，macOS 支持 `/Applications/Google Chrome.app` / `Microsoft Edge.app`，Linux 支持 `google-chrome-stable` / `chromium`），以独立 `--user-data-dir=<StateRoot>/radar/chrome-profile` + `--remote-debugging-address=127.0.0.1` + `--remote-debugging-port=<动态或配置端口>` 拉起独立浏览器进程，并用进程树归属校验（吸取 `oh-story` `verifyPortOwnedByLaunch` 的安全经验）确认端口归属。
   - **关键体验优势**：因为 `--user-data-dir` 独立于用户主 Chrome，**完全不需要强杀用户正在办公/查资料的主 Chrome 窗口**，也彻底绕开 Windows App-Bound Cookie 跨目录复制解密失败的问题——作者只需在首次使用时在这个专用窗口扫码登录一次起点/番茄/晋江/刺猬猫，登录态即在 `<StateRoot>/radar/chrome-profile/` 内原生持久保存，后续数月随开随用！
3. **静默后台标签页与人工过滑块协同（不抢焦点）**：
   - 采集时通过 CDP WebSocket 发送 `Target.createTarget({ url, background: true })` 在后台标签页打开目标页，注入自包含提取脚本（`Runtime.evaluate({ expression, returnByValue: true, awaitPromise: true })`），提取完毕立即 `Target.closeTarget` 回收内存，全程不抢占作者当前写作窗口焦点。
   - 若页面命中验证码/滑块特征词（如起点滑块、番茄安全验证），采集器**绝不尝试模拟点击绕过**，而是：① 将该后台标签页激活显示（`Target.activateTarget`）；② 将 `nbook.tasks` 中的任务行状态置为 `waiting`（提示文案：「起点书库遇到安全验证，请在弹出的 Chrome 窗口完成验证，完成后自动继续」）；③ 每 3 秒轻量轮询页面 DOM 是否已出现正常书目，验证通过即自动续采，超时（默认 120 秒）则优雅标为 `skipped_captcha_timeout` 并继续采集下一平台。

#### 3. Mode C：手动快照导入与粘贴兜底

- 支持三类离线输入一键入库，走同一套归一化、去重与时序差分管线：
  1. 标准 JSON 快照包（含 `fanqie-radar` / `fanqie-rank-scout` 兼容 JSON）；
  2. `oh-story` 格式的 `# {平台} · {榜单名}` Markdown 文件；
  3. 作者直接从浏览器复制粘贴的榜单网页纯文本（按行状态机提取排名、书名、作者与数字指标）。

---

### 4.3 可扩展数据源注册表、声明式差异指标与双模 Provider 核心契约

为保证未来新增任何平台（如菠萝包 `sfacg`、独阅读、次元姬、海外 RoyalRoad，或第三方插件贡献的垂类数据源）时**无需修改核心存储、统计引擎与 Phase 2 纯数据展示看板的一行代码**，在 `packages/nb-radar/src/contracts/` 与 `nbook.radar` 中建立**开放式平台扩展契约 + 声明式差异指标自描述模型**：

1. **开放式平台标识与插件贡献点 `radar.sources`**：
   - `PlatformId` 不写死为封闭联合类型，定义为开放字符串标识（规则：`^[a-z][a-z0-9_-]{1,31}$`）；内置五家平台（`fanqie`、`qidian`、`jjwxc`、`qimao`、`ciweimao`）与未来任意第三方/官方扩展插件使用同一套 `RadarSourceProvider` 契约注册进 `RadarSourceRegistry`（在 NeuroBook 插件层对应服务端贡献点 `radar.sources`）。
   - 新数据源一经注册，其平台元数据与指标描述自动同步至 `radar_platforms` 与 `radar_boards` 表，自动接入采集调度、时序快照、确定性聚合、Agent/MCP 工具以及纯数据驱动看板。
2. **统一核心字段 + 声明式平台差异指标（`MetricDescriptor` + `extraMetrics`）**：
   - 各平台独有指标（如番茄在读/听书、起点月票/总推荐、晋江收藏/营养液/积分、七猫热度、刺猬猫刀片/吐槽等）由 Provider 在注册时通过 `MetricDescriptor[]` 声明（键名 `key`、多语言标签 `label`、单位 `unit`、格式化类型 `integer | compact | percent | ratio | decimal`、是否主热度指标 `primary`、同平台内可比口径组 `metricGroup`）。
   - 作品与快照记录统一拆为「跨平台公共核心字段（名次、书名、作者、分类、标签、字数、连载状态、主热度键值）」+「结构化差异指标字典 `extraMetrics`」：看板 UI 完全依据 `MetricDescriptor` 动态渲染列头、指标卡与趋势折线，统计引擎严格按 `(platform, metricGroup)` 隔离计算中位数与涨跌差分。

```ts
/** 开放式平台标识（匹配 /^[a-z][a-z0-9_-]{1,31}$/），内置 5 家作为默认注册项，支持插件自由扩展 */
export type PlatformId = string;

export type AcquisitionMode = "direct" | "cdp" | "manual";

export type MetricFormatKind = "integer" | "compact" | "percent" | "ratio" | "decimal";

/** 声明式平台差异指标描述：供统计引擎按口径组隔离聚合、供纯数据看板零硬编码渲染列与图表 */
export interface MetricDescriptor {
    readonly key: string;                  // 如 'read_count', 'monthly_tickets', 'favorites', 'nutrition', 'blades'
    readonly label: string;                // 显示标签，如 '在读', '月票', '营养液'
    readonly unit?: string;                // 单位，如 '人', '票', '瓶', ''
    readonly format: MetricFormatKind;     // 展示格式化方式
    readonly primary?: boolean;            // 是否为该平台默认主热度指标
    readonly metricGroup: string;          // 同平台可比口径组（不同口径组严禁混算中位数）
    readonly higherIsBetter?: boolean;     // 默认 true
}

/** 单项能力在各模式下的支持度声明 */
export type CapabilitySupport =
    | "full"              // 字段完整稳定
    | "partial"           // 部分字段或仅免费范围（如七猫直连缺热度值、仅免费章可读）
    | "cdp_only"          // 直连受 WAF/签名拦截，必须走 Mode B CDP
    | "auth_cdp_only"     // 必须走带用户自有登录态的 Mode B CDP（如已购 VIP 章、刺猬猫间帖）
    | "app_only_skipped"  // 平台仅在原生 App 强签名接口开放，合规跳过
    | "unsupported";      // 平台无此产品形态

export interface PlatformCapabilities {
    readonly fetchBoards: { readonly direct: CapabilitySupport; readonly cdp: CapabilitySupport };
    readonly fetchNewBookLibrary: { readonly direct: CapabilitySupport; readonly cdp: CapabilitySupport };
    readonly fetchBookDetail: { readonly direct: CapabilitySupport; readonly cdp: CapabilitySupport };
    readonly fetchToc: { readonly direct: CapabilitySupport; readonly cdp: CapabilitySupport };
    readonly fetchChapterContent: {
        readonly freeChapter: CapabilitySupport;
        readonly vipPurchasedChapter: "auth_cdp_only" | "unsupported";
        readonly separatesAuthorNote: boolean; // 是否原生分离「作者的话」与正文
    };
    readonly fetchParagraphComments: {
        readonly support: CapabilitySupport;
        readonly hasNativeSegmentId: boolean;  // 是否有原生段落锚点（如起点 data-segid、刺猬猫间帖）
    };
    readonly fetchChapterComments: { readonly support: CapabilitySupport };
    readonly fetchBookReviews: { readonly support: CapabilitySupport };
}

export type SkipOrDegradeCode =
    | "cdp_unavailable"
    | "auth_required"
    | "captcha_timeout"
    | "app_only_skipped"
    | "platform_chapter_centric"
    | "schema_drift"
    | "rate_limited"
    | "network_error";

/** 统一结构化采集结果：允许携带 partial 数据与明确的降级/跳过诊断，绝不静默吞错 */
export type RadarFetchOutcome<T> =
    | {
          readonly status: "ok" | "partial";
          readonly modeUsed: AcquisitionMode;
          readonly degradedFrom?: "direct";
          readonly degradeReason?: SkipOrDegradeCode;
          readonly quality: {
              readonly itemCount: number;
              readonly fieldCompleteness: Readonly<Record<string, number>>; // 0..1
              readonly warnings: readonly string[];
          };
          readonly data: T;
      }
    | {
          readonly status: "skipped" | "failed";
          readonly modeAttempted: readonly AcquisitionMode[];
          readonly code: SkipOrDegradeCode;
          readonly message: string;
      };

/** 平台统一数据提供者契约（注册即接入统一存储、统计、导出与数据驱动看板） */
export interface RadarPlatformProvider {
    readonly platform: PlatformId;
    readonly displayName: string;
    readonly metrics: readonly MetricDescriptor[];
    readonly primaryHeatMetric: string;
    readonly capabilities: PlatformCapabilities;

    listBoards(): readonly RadarBoardDescriptor[];

    /** 1. 榜单与潜力新书书库采集 */
    fetchBoard(req: FetchBoardRequest, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBoardPayload>>;
    fetchBookDetail(workId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<NormalizedWorkDetail>>;

    /** 2. 一等正文与三级互动采集（供阅读景、nb-story 拆书与 StyleLab 语料挖掘共用） */
    fetchToc?(workId: string, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedTocPayload>>;
    fetchChapterContent?(req: FetchChapterRequest, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedChapterPayload>>;
    fetchParagraphComments?(req: FetchParagraphCommentsRequest, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedParagraphCommentsPayload>>;
    fetchChapterComments?(req: FetchChapterCommentsRequest, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedChapterCommentsPayload>>;
    fetchBookReviews?(req: FetchBookReviewsRequest, ctx: ProviderContext): Promise<RadarFetchOutcome<FetchedBookReviewsPayload>>;
}
```

**自动路由状态机（`RadarCoordinator`）**：
1. 请求到达时先查 `provider.capabilities`：若目标项 `direct === "full"`（或 `"partial"` 且用户未要求强制补全动态字段），优先走 `DirectHttpAdapter`；
2. 若直连返回 `schema_drift`、HTTP `202/403` 挑战壳，或目标项本身声明为 `cdp_only` / `auth_cdp_only`：
   - 检查本机 CDP 会话是否已就绪（或用户是否已授权自动拉起专用 Chrome Profile）；
   - 就绪则无缝切 `CdpBrowserAdapter` 执行，结果标记 `degradedFrom: "direct"`；
   - 未就绪且当前为后台无人值守定时任务（如 `nbook.schedule` 夜间扫榜），不弹窗阻塞，直接将该子榜记为 `{ status: "skipped", code: "cdp_unavailable" }`，其余直连榜单照常入库出报告！

---

### 4.4 零原生依赖反爬字体解码工程方案（番茄 PUA + 起点 TTF）

基于 3.3 节对番茄线上字体 `dc027189e0ba4cd.woff` / `.woff2` 的二进制解包实证，对比三种工程方案：

| 评估维度 | 方案 1：像素点阵渲染比对（`Qbook` 方案） | 方案 2：固定偏移静态码表（`fanqie-radar` 方案） | **方案 3（本提案选型）：SHA-256 指纹缓存 + `node:zlib` 直解 WOFF1 + CFF 归一化轮廓哈希查表 + 接口交叉自检** |
|---|---|---|---|
| **运行时外部依赖** | 重（Python `Pillow` + `numpy` + `fontTools` 或 Node `canvas` C++ 原生绑定 + 运行时下载 **16.5 MB** `SourceHanSansSC-Normal.otf`） | 零依赖 | **100% 纯 TypeScript + Bun 内置 `node:zlib` / `node:crypto`，零 C++ 原生模块、零 WASM、零大字体下载** |
| **跨平台稳定性（Win/macOS/Linux）** | 差（桌面打包带 FreeType / Cairo 原生库极易在 Windows 报错，且不同 OS 抗锯齿光栅化有像素误差） | 高 | **极高**（纯字节与整数运算，三端结果逐比特一致） |
| **抗平台换表（字体轮换）能力** | 强（换表后重新渲染匹配） | **极脆弱**（表内现有 10 处 `\uFFFD` 缺口；一旦番茄轮换映射顺序，不会报错而会**静默解出错误汉字**污染全库！） | **强且防静默污染**（按字体文件 SHA-256 寻址；新哈希走 CFF 几何轮廓精确还原，再与 `/api/book/info` 明文书名交叉校验） |
| **单次解码耗时与包体积增量** | 首次构建需 2–4 秒 + 16.5 MB 磁盘 | `< 0.1 ms`，`< 2 KB` | 命中哈希缓存 `< 0.1 ms`；首次遇新字体解包匹配 `< 15 ms`；随包预计算轮廓指纹表仅 **`~75 KB`** |

#### 方案 3 具体实现机制（`packages/nb-radar/src/fonts/`）

1. **利用番茄同源 `.woff`（WOFF 1.0）省去 Brotli/WOFF2 变换器**：
   - 番茄 `@font-face` 同时提供同名的 `.woff2` 与 `.woff`（或将 `.woff2` 后缀替换为 `.woff` 即达）。WOFF 1.0 格式无 WOFF2 专有 glyf/hmtx 预处理变换，每个 OpenType 表仅做标准 RFC 1950 `zlib` 压缩——用 Bun 内置 `zlib.inflateSync` 30 行代码即可无损还原出标准 OpenType `"OTTO"` 的 `cmap` 与 `CFF ` 表。
2. **构建期一次性生成思源黑体 CFF 轮廓指纹字典（`source-han-sans-v2002-fingerprints.json`）**：
   - 实证番茄字体底板为 `SourceHanSansSC-Normal (Version 2.002)`。我们在仓库开发脚本中离线对 `SourceHanSansSC-Normal` 的通用规范汉字（~8,105 字）+ ASCII 字母数字 + 常用中文标点解析 CFF Type 2 `CharStrings`（展开 Global/Local Subroutines 后提取相对移动与三次贝塞尔控制点整数序列 `(dx, dy)`），计算 SHA-256 截断 64-bit 指纹，生成一份约 **75 KB** 的静态只读映射表打入 `packages/nb-radar`。
3. **运行期三级解码与防错闭环**：
   - **L1 字体文件 SHA-256 缓存**：计算下载到的 `.woff` 字节流 SHA-256，命中内存或 `<StateRoot>/radar/fonts/<sha256>.json`（内置预置当前线上版本的完整零缺口映射表）时直接 `O(1)` 替换 PUA 码点 `U+E000..U+F8FF`。
   - **L2 CFF 轮廓精确匹配**：若番茄轮换了新 `.woff`（新 SHA-256），自动通过 `inflateSync` 解出 `cmap`（PUA 码点 → GID）与 `CFF ` `CharStrings`（GID → 展开子程序后的轮廓指令流指纹），在 75 KB 指纹字典中做精确哈希匹配。
   - **L3 明文锚点交叉自检（防底板换字体族）**：新字体映射表生成后，自动抽本批次前 2 本书调一次 `/api/book/info?bookId=`（明文 JSON），核对解码后的 `bookName` / `author` 与明文接口 100% 一致后才写入 `fonts/<sha256>.json`；若未来番茄更换底板字体（如由思源黑体换为苹方/方正导致轮廓指纹未命中），未命中码点一律输出 `\uFFFD` 并置 `radar.pua-font-changed` 告警，同时自动回退为批量调 `/api/book/info` 补全明文书名/作者/简介，**绝不把错位汉字写入数据库**。
4. **起点 PC 书库 `.ttf` 数字解码器（同包内置）**：
   - 复用并加固 `oh-story` 验证过的纯 Buffer 解析法：对 `qdfepccdn.qidian.com/gtimg/qd_anti_spider/<hash>.ttf` 直接读取 TrueType `cmap`（Format 4 / Format 12，上限保护 `≤ 70,000` 码点防畸形包）与 `post` v2.0 字形名表（`zero..nine`、`period`），将西夏文/私用区密文码点还原为精确字数，零第三方库依赖。

---

### 4.5 统一领域模型与 SQLite 本地时序库 Schema（`radar.sqlite`）

数据库开启 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;`，所有表均围绕**跨平台口径物理隔离、按日时序差分、一等正文与段评联动、以及入库级零 PII 脱敏**设计：

```sql
-- 1. 平台与榜单/书库定义表
CREATE TABLE IF NOT EXISTS radar_boards (
    board_id            TEXT PRIMARY KEY,               -- 如 'fanqie:male:read:all', 'qidian:male:yuepiao', 'qidian:male:library_new'
    platform            TEXT NOT NULL,                  -- 'fanqie' | 'qidian' | 'jjwxc' | 'qimao' | 'ciweimao' | 'sfacg'
    gender_channel      TEXT NOT NULL DEFAULT 'mixed',  -- 'male' | 'female' | 'mixed'
    board_kind          TEXT NOT NULL,                  -- 'rank' | 'new_rank' | 'library_new'
    board_slug          TEXT NOT NULL,                  -- 平台内榜单标识，如 'yuepiao', 'hotsales', '12'
    display_name        TEXT NOT NULL,                  -- 如 '番茄男频阅读榜', '起点月票榜', '晋江收入金榜'
    primary_metric_key  TEXT,                           -- 该榜核心热度键：'read_count' | 'monthly_tickets' | 'total_recommend' | 'favorites' | 'heat_score' | NULL(纯名次榜)
    per_genre_cap       INTEGER,                        -- 等额采样上限（如番茄每分类取前 30 本时记 30；全站通排榜为 NULL）
    preferred_mode      TEXT NOT NULL DEFAULT 'direct', -- 'direct' | 'cdp'
    updated_at          INTEGER NOT NULL
);

-- 2. 采集运行批次与健康度/降级审计表
CREATE TABLE IF NOT EXISTS radar_runs (
    run_id              TEXT PRIMARY KEY,               -- ULID / UUID
    trigger_source      TEXT NOT NULL,                  -- 'manual_ui' | 'agent_tool' | 'schedule_bot' | 'cli' | 'import_snapshot'
    started_at          INTEGER NOT NULL,
    finished_at         INTEGER,
    status              TEXT NOT NULL,                  -- 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled'
    boards_planned      INTEGER NOT NULL DEFAULT 0,
    boards_succeeded    INTEGER NOT NULL DEFAULT 0,
    boards_degraded     INTEGER NOT NULL DEFAULT 0,
    boards_skipped      INTEGER NOT NULL DEFAULT 0,
    summary_json        TEXT NOT NULL DEFAULT '{}'      -- 汇总诊断与跳过原因统计
);

CREATE TABLE IF NOT EXISTS radar_run_items (
    run_id              TEXT NOT NULL REFERENCES radar_runs(run_id) ON DELETE CASCADE,
    target_key          TEXT NOT NULL,                  -- board_id 或 'chapter:<platform>:<work_id>:<chapter_id>'
    mode_used           TEXT NOT NULL,                  -- 'direct' | 'cdp' | 'manual'
    degraded_from       TEXT,                           -- 'direct' | NULL
    status              TEXT NOT NULL,                  -- 'ok' | 'partial' | 'skipped' | 'failed'
    reason_code         TEXT,                           -- SkipOrDegradeCode
    item_count          INTEGER NOT NULL DEFAULT 0,
    completeness_json   TEXT NOT NULL DEFAULT '{}',     -- 各字段非空率，用于监控站点改版漂移
    elapsed_ms          INTEGER NOT NULL DEFAULT 0,
    diagnostic_detail   TEXT,
    PRIMARY KEY (run_id, target_key)
);

-- 3. 跨平台标准化作品主表（严禁把不同平台热度塞进同一数值列硬比）
CREATE TABLE IF NOT EXISTS radar_works (
    work_uid            TEXT PRIMARY KEY,               -- '<platform>:<platform_work_id>'，如 'qidian:1035420986'
    platform            TEXT NOT NULL,
    platform_work_id    TEXT NOT NULL,
    canonical_work_id   TEXT NOT NULL,                  -- 默认同 work_uid；支持人工/规则关联同名跨站母书以防切分泄漏
    title               TEXT NOT NULL,
    author_raw          TEXT NOT NULL DEFAULT '',       -- 平台展示作者名（出版/公众作者名属作品公开署名元数据）
    author_norm         TEXT NOT NULL DEFAULT '',       -- 归一化作者键（去空白/标点/大小写，供同书去重与 StyleLab 作者隔离切分）
    gender_channel      TEXT NOT NULL DEFAULT 'mixed',
    main_category       TEXT NOT NULL DEFAULT '',       -- 原生主分类（如 '仙侠', '都市脑洞', '古代言情'）
    sub_category        TEXT NOT NULL DEFAULT '',       -- 原生子分类（如 '古典仙侠'）
    tags_json           TEXT NOT NULL DEFAULT '[]',     -- 原生标签字符串数组（含番茄简介【a+b】提取标签）
    stylelab_domain     TEXT,                           -- 可选粗类附加映射，绝不覆盖 main_category / tags_json
    serial_status       TEXT NOT NULL DEFAULT 'unknown',-- 'ongoing' | 'completed' | 'hiatus' | 'unknown'
    pricing_mode        TEXT NOT NULL DEFAULT 'unknown',-- 'free' | 'vip' | 'mixed' | 'unknown'
    is_nonfiction_flag  INTEGER NOT NULL DEFAULT 0,     -- 1 = 命中出版实操/非虚构规则（聚合默认剔除）
    word_count          INTEGER,                        -- 总字数（字）
    chapter_count       INTEGER,                        -- 已知总章数
    latest_chapter_title TEXT,
    latest_published_at INTEGER,
    intro_text          TEXT NOT NULL DEFAULT '',       -- 清洗模板套话后的简介原文
    source_url          TEXT NOT NULL DEFAULT '',
    cover_url           TEXT NOT NULL DEFAULT '',
    -- 平台专属最新公开指标快照（按平台口径严格分键，无该口径保持 NULL）：
    read_count          INTEGER,                        -- 番茄：在读人数
    popularity_heat     INTEGER,                        -- 七猫：热度值
    favorites           INTEGER,                        -- 晋江 / 起点 / 刺猬猫：收藏数
    monthly_tickets     INTEGER,                        -- 起点 / 刺猬猫：月票数
    total_recommend     INTEGER,                        -- 起点：总推荐
    nutrition_count     INTEGER,                        -- 晋江：营养液数
    platform_score_pts  INTEGER,                        -- 晋江：作品积分
    rating_score        REAL,                           -- 公开评分（有公开口径时写入，否则 NULL）
    rating_count        INTEGER,                        -- 评分/评价人数
    extra_metrics_json  TEXT NOT NULL DEFAULT '{}',     -- 其余平台特有公开指标（如刺猬猫刀片/吐槽数、起点签约等级）
    rights_scope        TEXT NOT NULL DEFAULT 'private_local_research',
    allow_open_release  INTEGER NOT NULL DEFAULT 0,     -- 默认 0 (false)，严禁公网分发
    first_seen_at       INTEGER NOT NULL,
    last_captured_at    INTEGER NOT NULL,
    UNIQUE (platform, platform_work_id)
);
CREATE INDEX IF NOT EXISTS idx_radar_works_platform_cat ON radar_works(platform, main_category);
CREATE INDEX IF NOT EXISTS idx_radar_works_author_norm ON radar_works(platform, author_norm);

-- 4. 每日榜单时序快照表（支撑 24h / 7d / 30d 趋势、新晋、飙升、霸榜天数与掉榜差分）
CREATE TABLE IF NOT EXISTS radar_rank_snapshots (
    snapshot_date       TEXT NOT NULL,                  -- 本地日历日 'YYYY-MM-DD'
    board_id            TEXT NOT NULL REFERENCES radar_boards(board_id),
    sub_genre_key       TEXT NOT NULL DEFAULT '__all__',-- 分类子榜键（如番茄 '都市脑洞'、晋江 '古代言情'；通排榜为 '__all__'）
    work_uid            TEXT NOT NULL REFERENCES radar_works(work_uid),
    rank_pos            INTEGER NOT NULL,               -- 当日榜内名次（1-based）
    primary_metric_val  REAL,                           -- 当日该榜核心热度值（纯名次榜为 NULL）
    word_count_snap     INTEGER,                        -- 当日字数快照（用于算日更字数与在读密度变化）
    metrics_snap_json   TEXT NOT NULL DEFAULT '{}',     -- 当日完整指标字典（含收藏、月票、营养液等）
    run_id              TEXT NOT NULL REFERENCES radar_runs(run_id),
    captured_at         INTEGER NOT NULL,
    PRIMARY KEY (snapshot_date, board_id, sub_genre_key, work_uid)
);
CREATE INDEX IF NOT EXISTS idx_radar_snap_board_date ON radar_rank_snapshots(board_id, snapshot_date, sub_genre_key, rank_pos);
CREATE INDEX IF NOT EXISTS idx_radar_snap_work_history ON radar_rank_snapshots(work_uid, snapshot_date);

-- 5. 一等章节目录与正文表（严苛分离正文与作者的话，原样保留换行与引号）
CREATE TABLE IF NOT EXISTS radar_chapters (
    work_uid                TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    chapter_id              TEXT NOT NULL,              -- 平台不可变章节 ID
    volume_name             TEXT NOT NULL DEFAULT '',
    chapter_index           INTEGER NOT NULL,           -- 1-based 作品内连续章序
    chapter_title           TEXT NOT NULL,
    is_vip                  INTEGER NOT NULL DEFAULT 0, -- 0 = 免费公开章，1 = VIP 章节（仅限作者本机已购登录态拉取）
    published_at            INTEGER,
    word_count_reported     INTEGER,
    -- 正文采集后填充（仅抓目录时 body_text 为 NULL）：
    body_text               TEXT,                       -- 原样保留段落换行与原始引号（「」/“”），严禁互转或合并段落
    author_ps_text          TEXT,                       -- 平台 DOM 独立区分的「作者的话/作话/感言」，严禁混入 body_text
    is_author_note_only     INTEGER NOT NULL DEFAULT 0, -- 1 = 请假条/纯感言单章（供拆书与 StyleLab 训练一键剔除）
    char_count              INTEGER,                    -- body_text 精确字符数
    paragraph_count         INTEGER,
    chapter_comment_count   INTEGER,                    -- 章评总数
    content_sha256          TEXT,                       -- body_text UTF-8 SHA-256
    acquisition_mode        TEXT,                       -- 'direct' | 'cdp' | 'manual'
    captured_at             INTEGER,
    PRIMARY KEY (work_uid, chapter_id)
);
CREATE INDEX IF NOT EXISTS idx_radar_chapters_order ON radar_chapters(work_uid, chapter_index);

-- 6. 章节段落锚点与明细表（与 nb-reader ReaderBlock 及 StyleLab paragraphs[] 直接同构）
CREATE TABLE IF NOT EXISTS radar_chapter_paragraphs (
    work_uid            TEXT NOT NULL,
    chapter_id          TEXT NOT NULL,
    para_index          INTEGER NOT NULL,               -- 0-based 章内连续段落序号
    para_id             TEXT NOT NULL,                  -- 平台原生段 ID（如起点 data-segid）或确定性锚点 'p_<para_index>_<hash8>'
    char_start          INTEGER NOT NULL,               -- 在 body_text 中的起始码元偏移
    char_end            INTEGER NOT NULL,               -- 在 body_text 中的结束码元偏移
    para_char_len       INTEGER NOT NULL,
    is_dialogue         INTEGER NOT NULL DEFAULT 0,     -- 1 = 含对话引号段落
    text                TEXT NOT NULL,                  -- 原样段落文本
    para_sha256         TEXT NOT NULL,                  -- 段落文本 SHA-256（防改稿错挂）
    PRIMARY KEY (work_uid, chapter_id, para_index),
    FOREIGN KEY (work_uid, chapter_id) REFERENCES radar_chapters(work_uid, chapter_id) ON DELETE CASCADE
);

-- 7. 段落级互动热度与章内归一化信号表（StyleLab 高光段落挖掘核心表）
CREATE TABLE IF NOT EXISTS radar_paragraph_comment_stats (
    work_uid                TEXT NOT NULL,
    chapter_id              TEXT NOT NULL,
    para_index              INTEGER NOT NULL,
    para_id                 TEXT NOT NULL,
    para_sha256             TEXT NOT NULL,
    -- 原始热度信号：
    comment_count           INTEGER NOT NULL DEFAULT 0,
    total_likes             INTEGER NOT NULL DEFAULT 0,
    top1_likes              INTEGER NOT NULL DEFAULT 0,
    top3_likes_sum          INTEGER NOT NULL DEFAULT 0,
    reply_count_sum         INTEGER NOT NULL DEFAULT 0,
    has_author_reply        INTEGER NOT NULL DEFAULT 0,
    -- 章内归一化热度（消除老书与新书、第一章与第三百章的基线流量差！）：
    para_char_len           INTEGER NOT NULL,
    comments_per_100_chars  REAL NOT NULL DEFAULT 0,    -- comment_count / max(1, para_char_len) * 100
    chapter_para_percentile REAL NOT NULL DEFAULT 0,    -- 0.0 .. 1.0 章内段落评论数分位值
    chapter_median_ratio    REAL NOT NULL DEFAULT 0,    -- comment_count / max(1, 本章全部段落评论数中位数)
    captured_at             INTEGER NOT NULL,
    PRIMARY KEY (work_uid, chapter_id, para_index),
    FOREIGN KEY (work_uid, chapter_id, para_index) REFERENCES radar_chapter_paragraphs(work_uid, chapter_id, para_index) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_radar_para_hot ON radar_paragraph_comment_stats(chapter_median_ratio DESC, top1_likes DESC);

-- 8. 统一零 PII 脱敏评论采样表（同时承载段评精选、章评精选与整书书评）
CREATE TABLE IF NOT EXISTS radar_comments (
    comment_uid_hash        TEXT PRIMARY KEY,           -- HMAC-SHA256(local_salt, platform || ':' || raw_comment_id) 前 24 位 hex
    work_uid                TEXT NOT NULL REFERENCES radar_works(work_uid) ON DELETE CASCADE,
    target_kind             TEXT NOT NULL,              -- 'paragraph' | 'chapter' | 'book_review'
    chapter_id              TEXT,                       -- book_review 时可为 NULL
    para_index              INTEGER,                    -- 仅 target_kind = 'paragraph' 时非空
    sample_bucket           TEXT NOT NULL DEFAULT 'top_liked', -- 'top_liked' (按赞 Top 5-10) | 'high_reply_controversial' (高回复争议 2-3 条) | 'recent'
    text_redacted           TEXT NOT NULL,              -- 入库即完成 @用户名 -> @读者 与手机号/QQ/微信号/邮箱正则脱敏的纯文本
    like_count              INTEGER NOT NULL DEFAULT 0,
    reply_count             INTEGER NOT NULL DEFAULT 0,
    is_author_reply         INTEGER NOT NULL DEFAULT 0, -- 是否含作品作者本人回复/置顶翻牌
    -- 整书书评专属字段（段评/章评为 NULL）：
    rating                  REAL,                       -- 读者打分（归一化或原生星级）
    sentiment_bucket        TEXT,                       -- 'positive' | 'mixed' | 'negative' | NULL（如起点好评/中评/差评标签）
    reader_progress_chapters INTEGER,                   -- 写书评时平台显示的「已读至第 N 章 / 阅读进度」（辨别弃书点神级信号！）
    created_at_bucket       TEXT,                       -- 精确到天 'YYYY-MM-DD'，抹除秒级时间戳防重识别
    captured_at             INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_radar_comments_para ON radar_comments(work_uid, chapter_id, para_index) WHERE target_kind = 'paragraph';
CREATE INDEX IF NOT EXISTS idx_radar_comments_work ON radar_comments(work_uid, target_kind, like_count DESC);
```

---

### 4.6 StyleLab 语料导出契约（`nb-stylelab-corpus-v1`）与五平台评论对齐

#### 1. 五平台正文与三级评论结构对齐映射

| 平台 | 正文 vs 作者的话（`author_ps_text`）物理分离规则 | 请假条识别（`is_author_note_only`） | 段评 / 章评 / 书评采集映射 |
|---|---|---|---|
| **起点中文网** | SSR 与阅读器 DOM 天然分离：`chapterInfo.content` 为纯正文，`chapterInfo.authorSay`（或 `.author-say`）为作者的话，**绝不混拼** | `char_count < 300` 且标题含「请假/感言/通知/推迟/上架」或 `wordsCnt` 极低且 `authorSay` 占比高 | **段评**：`<p data-segid="0..N-1">` 对应 `para_index`，`segmentId = -1` 归入**章评**（`chapter_comments`）；**书评**：书友圈精华/长评（含读者粉丝值/已读章数标签） |
| **番茄小说** | 正文 `<p>` 序列进 `body_text`（经 PUA 解码后原样保留引号与分段）；无独立作话块时 `author_ps_text = null` | 标题匹配请假/完结感言且正文字数 `< 300` | 目录与免费正文直连；已解锁章与 Web 可见段评走 CDP，App 私有强签名段评标 `skipped_app_only` |
| **晋江文学城** | `#noveltext`（剔除首尾站方提示脚本）进 `body_text`；**`.readsmall`（`作者有话说`）** 独立提取进 `author_ps_text` | 晋江章节锁章或字数 `< 300` 的更新说明章 | **章评**（`onebook.php` 章末评论楼，含营养液浇灌与章节号）与**书评**（长评区）一等支持；段评不强造 |
| **刺猬猫** | CDP 阅读页 `.J_BookRead` 正文段落 `<p class="chapter">` 进 `body_text`；`.author_say` 独立进 `author_ps_text` | 标题含请假/单章感言且字数 `< 300` | **段评（间帖 `tsukkomi`）**：每段带 `data-paragraph-id` 与气泡吐槽计数及热评列表，高密度二次元梗与情绪反馈金矿；**书评**：详情页书评区 |
| **七猫中文网** | 阅读页正文 `<p>` 序列进 `body_text` | 同通用启发式判据 | 详情页热门**书评**（含评分星级与阅读时长/进度文案）Mode A/B 可取；深层段评标 `skipped_app_only` |

#### 2. 四表分拆 JSONL + `manifest.json` 标准导出包（`nb-stylelab-corpus-v1`）

导出器 `exportStyleLabCorpus(db, options)` 以只读快照事务从 `radar.sqlite` 生成确定性、UTF-8、LF 换行、按主键排序幂等去重的标准目录包：

1. **`manifest.json`**：
   - `schema_version`: `"nb-stylelab-corpus-v1"`
   - `exported_at`: UTC ISO-8601 时间戳
   - `rights_scope`: `"private_local_research"`（默认硬锁定）
   - `allow_open_release`: `false`
   - `redaction_applied`: `true`
   - `row_counts`: `{ works, chapters, para_comments, book_reviews }`
   - `files_sha256`: 四个 `.jsonl` 文件各自的 SHA-256 校验和。
2. **`works.jsonl`**：
   - 每行一部作品：`platform`（`fanqie|qidian|jjwxc|qimao|ciweimao|sfacg`）、`platform_work_id`、`canonical_work_id`、`title`、`author_raw`、`author_norm`（供下游训练/评测集按「母书 + 作者」严格隔离切分防数据泄漏）、`main_category`、`sub_category`、`tags[]`、`stylelab_domain`（可选粗类附加字段，绝不覆盖原生分类与标签）、`gender_channel`、`status`、`word_count`、`favorites`、`monthly_tickets`、`rating_score`、`rating_count`、`rank_snapshots[]`（近期上榜历史摘要）、`rights_scope`、`allow_open_release`、`captured_at`。
3. **`chapters.jsonl`**：
   - 每行一章：`platform`、`platform_work_id`、`chapter_id`、`volume_name`、`chapter_index`（1-based 连续章序）、`chapter_title`、`is_vip`、`published_at`、`body_text`（**原样保留换行分段与原始引号「」/“”，严禁做直角/弯引号互转或跨段合并**）、`author_ps_text`（与 `body_text` 严格分离）、`is_author_note_only`、`paragraphs[]`（`{ para_index, para_id, char_start, char_end, text, is_dialogue }`）、`char_count`、`chapter_comment_count`、`top_chapter_comments[]`、`content_sha256`。
4. **`para_comments.jsonl`**：
   - 每行对应一个有互动（或全量已采样章内）的段落：`platform`、`platform_work_id`、`chapter_id`、`para_index`、`para_id`、`para_sha256`；
   - **原始热度**：`comment_count`、`total_likes`、`top1_likes`、`top3_likes_sum`、`reply_count_sum`、`has_author_reply`；
   - **章内归一化热度**：`para_char_len`、`comments_per_100_chars`、`chapter_para_percentile`（`0..1`）、`chapter_median_ratio`（`= comment_count / max(1, 本章段落评论中位数)`，直接把某章突然引爆读者的神来之笔从流量基线中凸显出来）；
   - **采样热评 `top_comments[]`**：按赞 Top 5–10 条 + 可选 2–3 条高回复争议评（`reply_count` 高而点赞比偏低），每条仅含 `{ comment_id_hash, text_redacted, like_count, reply_count, is_author_reply, created_at_bucket }`。
5. **`book_reviews.jsonl`**：
   - 每行一条整书书评：`platform`、`platform_work_id`、`review_id_hash`、`rating`、`sentiment_bucket`、`like_count`、`reply_count`、`reader_progress_chapters`（写评时已读章数/进度）、`text_redacted`、`created_at_bucket`、`captured_at`。

#### 3. 三条不可妥协的语料合规与质量硬约束

1. **绝不伪造下游控标**：采集与导出层只忠实交付平台原生分类、标签、文本与互动统计信号，**绝不在导出层硬编码或猜测 StyleLab `contract-v1` 的细粒度文风/节奏控标**（交由下游 StyleLab Tagger 统一派生）。
2. **入库即零 PII（Zero-PII by Construction）**：评论采集器在内存解析阶段即丢弃评论者真实昵称、平台 UID、头像 URL、IP 属地与设备信息，只用本机 `<StateRoot>/radar/salt.key` 计算截断 HMAC 作为唯一去重键；评论正文经脱敏管线将 `@任意昵称` 统一替换为 `@读者`，并掩码擦除连续数字（疑似手机号/QQ号）、微信号与邮箱字符串后才写入 SQLite 与导出包。
3. **本地物理隔离**：所有语料记录默认标记 `rights_scope: "private_local_research"`、`allow_open_release: false`；导出目录默认位于应用状态根 `<StateRoot>/radar/exports/`（不在任何作品目录内），若用户自定义导出路径落入任何含 `.git` 的仓库工作树内，导出器默认拒绝或强制检查 `.gitignore` 覆盖，防止版权文本误提交至远端仓库。

---

### 4.7 确定性指标计算层（零 LLM 统计聚合引擎）

吸取 `oh-story` `aggregate-rank.js`、`Qbook`、`fanqie-radar` 与 `fanqie-rank-scout` 的精华，`packages/nb-radar` 内置纯函数统计引擎，所有数值结论由确定性代码算出，绝不让大模型心算中位数或涨跌幅：

1. **跨平台口径物理隔离与去重预处理**：
   - 聚合报表严格按平台分表输出各自的核心热度口径（番茄=`在读人数`，起点=`月票 / 总推荐`，晋江=`收藏 / 营养液 / 积分`，七猫=`热度值`，刺猬猫=`各榜单项榜单值`），**禁止跨平台对热度数值求均值或混排**。
   - 同一平台内优先按 `platform_work_id` 去重（缺失 ID 的手动粘贴榜按 `norm(title) + norm(author)` 去重），并自动识别条目完全重合的镜像子榜（如起点移动端 `signnewbook` 与 `newsign` 同源页），避免多榜重合度虚高。
   - 默认启用**非虚构/出版书识别过滤器**：自动排除七猫 `channelId === "3"` 及命中 `is_nonfiction` 加权规则（书名/简介/机构作者含“一本通/实战教程/运营指南/出版社”且无小说叙事特征）的条目，并在摘要中注明排除本数。
2. **七大核心确定性指标集**：
   - **题材热度分布与高位线**：按原生主分类输出上榜本数、热度 `P25 / P50（中位数）/ P75（高位线）/ Max`、字数中位数与稀疏样本标记（默认 `< 15` 本标 `sparse`，刺猬猫 `< 10` 本标 `sparse`）。对带 `per_genre_cap`（如番茄每类等额取 Top 30）的榜单，显式标记 `is_equal_capped: true`，指引 UI 与 AI **以各题材热度中位数和 P75 判冷热，不把等额采样本数当题材大盘占比**。
   - **新书友好度（Newcomer Friendliness Index）**：
     $$\text{NewBookRatio}(g) = \frac{\text{MedianHeat}_{\text{new\_board}}(g)}{\max(1,\ \text{MedianHeat}_{\text{main\_board}}(g))}$$
     同时输出该题材在新书榜/30万字书库中的本数占比 `new_share_pct` 以及「新书榜 ∩ 阅读/畅销大盘榜」的**新书即爆款双榜重合书单**（`cross_board_breakouts`）。当某题材大盘热度极高但新书榜 0 本且全被 300 万字以上连载老书垄断时，自动标出 `veteran_monopoly`（老书垄断预警）。
   - **热度/在读密度（Heat Efficiency per 10k Words）**：
     $$\text{Density} = \frac{\text{PrimaryHeat}}{\max(1,\ \text{WordCount} / 10000)}$$
     直接识别「20 万字即撬动 50 万在读 / 高收藏」的高转化新锐母本，消除几百万字老书的体量累积幻觉。
   - **平台深度粘性比（仅当平台有对应公开字段时计算）**：如晋江 `营养液 ÷ 收藏数`（读者氪金/追更粘性代理指标）、起点新书 `总推荐 ÷ 万字`。
   - **时序趋势差分（24h / 7d / 30d Delta）**：对比 `radar_rank_snapshots` 历史日期快照，输出 `entered`（新晋上榜）、`surging`（名次跃升 `≥ 5` 名或核心热度增长 `≥ +15%`）、`streaking`（连续在榜天数 `days_on_board`）、`slumping`（热度跌 `≤ -15%`）与 `dropped`（掉出榜单及掉榜前名次/热度）。
   - **高频标签、套路金手指命中与书名构词模式**：统计原生标签词频、书名高频 2-gram / 3-gram 构词以及简介中的高频设定要素词（必须 100% 源自真实上榜文本计数）。
   - **高光段落突刺榜（当已采集章节与段评时）**：按 `chapter_median_ratio` 与 `comments_per_100_chars` 输出单书/同题材 Top 高互动段落锚点及热评高频情绪词（如“伏笔回收”“笑死”“刀死我了”“反转”）。

---

### 4.8 AI 分析工具面与防脑补提示词契约

对接 NeuroBook 内置 Agent、常驻扫榜 Bot（`nbook.bots` + `nbook.schedule` 每日定时扫榜推简报）以及外部 MCP 客户端（`nbook.mcp-server`），遵循**「先读确定性聚合短表，再按候选方向小批量抽样原文，严禁脑补未公开后台指标」**的三步协议：

#### 1. 暴露给 Agent / Bot / MCP 的标准工具集（均标 `external: true`）

| 工具 ID（MCP 自动映射为 `_`） | 读写属性 | 核心输入参数 | 返回内容与 Token 预算控制 |
|---|---|---|---|
| `nbook.radar.status` | `read` | `{ platform? }` | 各平台榜单最新快照日期、CDP 连接就绪度、最近一次运行健康度与降级/跳过清单 |
| `nbook.radar.collect` | `write` (`external: "once"`) | `{ platforms?, boardKinds?, allowCdp? }` | 触发增量扫榜采集任务（接入 `nbook.tasks`），返回本次成功/降级/跳过的结构化摘要 |
| `nbook.radar.overview` | `read` | `{ platform, gender?, boardKind?, compareDays?: 1\|7\|30 }` | **主入口（≤ 2500 tok）**：返回 4.7 节确定性聚合表（题材热度中位、新书友好度、老书垄断预警、24h/7d 飙升与新晋榜、Top 标签与书名词），**不倾倒几百本原始简介** |
| `nbook.radar.sample_works` | `read` | `{ platform, genre?, tag?, keyword?, onlyNewBooks?, sortBy?, limit?: 1..15 }` | 按候选题材/标签/关键词精准抽样代表作（返回名次、在读密度、多榜轨迹与截断简介；对外 MCP 可选开启版权安全投影仅返元数据与链接） |
| `nbook.radar.work_timeline` | `read` | `{ workUid, days?: 30 }` | 单本书在各榜单上的历史名次曲线、字数日更推算与热度密度变化 |
| `nbook.radar.collect_chapters` | `write` (`external: "once"`) | `{ workUid, chapterRange, includeComments?: boolean }` | 按用户指定范围（如黄金前 5 章 + 高潮抽样章）拉取授权正文与段评/章评/书评并落库 |
| `nbook.radar.hot_paragraphs` | `read` | `{ workUid, topK?: 10 }` | 返回该书 `chapter_median_ratio` 最高的爆点段落、前后各 1 段上下文及脱敏热评精选，供拆书与开篇对标举证 |
| `nbook.radar.export_stylelab` | `write` (`external: "once"`) | `{ filter, outDir? }` | 触发导出 `nb-stylelab-corpus-v1` 标准四表 JSONL + `manifest.json` 语料包 |

#### 2. 扫榜 Skill 与 Bot 分析提示词硬护栏

在随插件分发的内置 Skill（`radar-market-analyst`）与常驻扫榜 Bot 预设中写死四条硬规则：
1. **调用顺序强制**：必须先调 `radar_overview` 获取确定性统计表；分析具体人设、切入钩子与新桥段前，必须调 `radar_sample_works`（或对已采章节调 `radar_hot_paragraphs`）拿真实样本举证，不得凭模型预训练旧印象空谈“最近什么火”。
2. **口径诚实红线**：番茄只谈在读与在读密度，起点只谈上榜构成与月票/总推荐，晋江只谈收藏/营养液/积分，七猫只谈热度与书库点击页序，刺猬猫只谈单榜值；**凡完读率、追读率、首订转化率、千字收益等作者后台未提供的指标，一律明确标注「平台未公开」，严禁编造具体百分比**。
3. **区分存量老书与新书窗口**：月票榜/阅读榜上 200 万字以上的多年老书只代表平台存量读者底盘，**判断“现在开新书能不能起量”必须以新书榜、30 万字以内书库及 `NewBookRatio` 为准**。
4. **缺榜透明披露**：若 `radar_overview` 中某子榜状态为 `skipped`（如无 CDP 跳过了番茄/起点书库）或 `sparse`（样本不足 15 本），报告开头必须如实说明「结论不含 XX 榜（原因）」或「样本较少仅作线索」，绝不静默掩盖缺口。

---

### 4.9 分期实施路线图与风险缓解

- **Phase 1A｜采集核心底座 + 番茄/起点双模闭环 + StyleLab 导出 v1**：
  - 建立 `packages/nb-radar`（含 `./contracts`、`./bun-sqlite`）与内置插件 `nbook.radar` 服务端骨架（状态根 `<StateRoot>/radar/`、`nb-flock` 锁、`nbook.network` 与 `nbook.tasks` 接线）；
  - 落地番茄 Mode A（动态分类榜 + WOFF1 `node:zlib` CFF 轮廓哈希解码器 + `/api/book/info` + 目录/免费章）+ Mode B（专用持久化 Chrome Profile 无痛 CDP 采番茄书库）+ Mode C（JSON/Markdown 手动导入）；
  - 落地起点 Mode A（`m.qidian.com` 9 大移动 SSR 榜 + 详情 + 目录 + 免费章）+ Mode B（PC 30 万字书库 TTF 解码 + 完本/收藏榜 + **起点「本章说」段评/章评与已购正文采集**）；
  - 落地确定性统计引擎、Agent / MCP 工具集与 `nb-stylelab-corpus-v1` 四表导出器及完整合同测试。
- **Phase 1B｜晋江 / 七猫 / 刺猬猫全量补齐 + 常驻定时快照**：
  - 落地晋江 Mode A（`topten.php` GB18030 + `app-cdn` JSON + 免费章正文/作话分离 + 书评/章评）与 Mode B 兜底；
  - 落地七猫 Mode A（`node:tls` 折行头宽容客户端采书库与 Top 20 榜 + 精选书评）与 Mode B 热度数值补全；
  - 落地刺猬猫 Mode A（`rank-index` 9 榜 + 详情/书评）与 Mode B（阅读页正文 + 二次元段落间帖 `tsukkomi` 采集）；
  - 对接 `nbook.schedule` 与常驻扫榜 Bot 预设（支持如「每日 15:30 自动静默跑五平台直连快照并汇总异动简报」），积累 7d/30d 真实时序差分。
- **Phase 2｜扫榜情报看板 UI（3 套独立视觉方案盲评与实装）**：
  - 按 `design-review` 流程在 Lab 产出 3 套差异化静态稿交主人盲评拍板后，实装工作台扫榜视图（多平台赛道气泡/热力对比、新书飙升雷达、书名/标签词频、单书历史曲线与 CDP 登录向导面板），并衔接「一键以此题材/对标灵感进入开书表单」（对接 [开书体系提案](book-genesis-notes-and-style-ecosystem.md)）。
- **Phase 3｜沉浸阅读景联动与 `nb-story` 深度拆书协同**：
  - 将 `radar_chapters` + `radar_chapter_paragraphs` + `radar_paragraph_comment_stats` 无缝喂给 [`nb-reader`](../../packages/nb-reader/AGENTS.md)（作者在 NeuroBook 内阅读对标样本章时，段尾直接渲染真实段评热度气泡与脱敏热评抽屉，直观感受读者在哪个转折点嗨了或弃了）；
  - 支持一键将本地已采集样本书送入 `nb-story` 抽取剧情图谱，并把 `hot_paragraphs` 段评突刺锚点叠加到剧情拍点复盘上。

---

## 五、影响

- **数据与磁盘空间预算**：
  - 全部数据落于 `<StateRoot>/radar/`，单本作品 `.nbook/` **零新增文件、零体积增长**。
  - 容量测算：每日五平台全量榜单快照（约 1,500–2,500 条记录）仅占 `~400 KB/天`，连续扫榜一整年仅约 `145 MB`；按需采样的章节正文与脱敏 Top 热评按每本 20 章计约 `180 KB/本`。数据库支持在设置页按保留策略（如清理 180 天前的非收藏书明细快照或清理已导出的缓存章节正文）一键 `VACUUM` 回收空间。
- **包边界与构建打包**：
  - 新增 `private` 工作区包 `packages/nb-radar`（零原生 C++ / Python 依赖，`pack-app` 可随 `packages/neuro-book` 服务端产物无痛打入单文件 bundle，主桌面安装包增量 `< 150 KB`）。
  - 同步更新 `packages/neuro-book/src/server/dev/watch.test.ts` 的监视根列表与 `packages/neuro-book/src/server/server.test.ts` 的内置插件启停清单。
- **安全与法律合规护栏**：
  1. **零盗版源、严守用户自有权限**：只访问五大平台官方公开 URL，VIP 章节与需登录评论仅在作者本机独立 Chrome Profile 已登录且拥有阅读权限时按需拉取，不绕过任何付费鉴权。
  2. **零 PII 持久化**：入库前即完成 HMAC 加盐哈希与 `@读者` / 联系方式正则脱敏，本地 SQLite 与 `nb-stylelab-corpus-v1` 导出包均不含任何读者身份隐私。
  3. **CDP 安全隔离**：Chrome 调试端口硬绑定 `127.0.0.1`（禁止 `0.0.0.0` 暴露局域网），专用 Profile 目录权限设为 `0700`，启动时校验进程树与命令行归属。
  4. **外部 MCP 版权保护**：对外经 `nbook.mcp-server` 暴露 `radar_sample_works` 时，默认截断简介（`≤ 100` 字）且不通过 MCP 批量吐出整章正文全文（正文消费走本地 `nb-reader`、`nb-story` 或显式落盘于本机状态根的 `nb-stylelab-corpus-v1` 导出包）。
- **回滚**：`packages/nb-radar` 与 `nbook.radar` 与核心写作、世界引擎、编辑器完全解耦；停用或移除 `nbook.radar` 不影响任何既有作品的打开、编辑与同步，`<StateRoot>/radar/` 可直接清理。

---

## 六、对 Spec 的预期改动

本提案已获接受（`accepted`），对应新建与更新以下正式 Spec 及模块边界：

1. 新建 [`docs/specs/radar/data-layer.md`](../specs/radar/data-layer.md)（capability: `radar.data-layer`）：定义开放式数据源注册表与插件贡献点 `radar.sources`、声明式差异指标 `MetricDescriptor`、五平台榜单与书库登记表、Mode A/B/C 自动路由与降级错误码、礼貌限速与结构漂移熔断合同、反爬字体解码自检不变量、以及 `radar.sqlite` 时序快照读写与清理合同。
2. 新建 [`docs/specs/radar/content-comments-and-corpus.md`](../specs/radar/content-comments-and-corpus.md)（capability: `radar.corpus`）：定义章节正文与 `author_ps_text` 分离规则、段落锚点与章内归一化段评热度计算公式、入库级零 PII 脱敏规则、以及 `nb-stylelab-corpus-v1` 四表 JSONL + `manifest.json` 导出校验合同。
3. 新建 [`docs/specs/radar/analytics-and-tools.md`](../specs/radar/analytics-and-tools.md)（capability: `radar.analytics`）：定义跨平台口径隔离聚合公式（题材中位数、等额采样标记、新书友好度、热度密度、24h/7d/30d 差分、非虚构过滤）及 `nbook.radar.*` Agent / MCP 工具输入输出合同。
4. 更新 [`docs/modules/monorepo-boundaries.md`](../modules/monorepo-boundaries.md)：登记 `packages/nb-radar` 的 Owner、公开子路径（`.`、`./contracts`、`./bun-sqlite`）与允许的依赖方向。

---

## 七、待定项

无（原 4 项待定取舍已于 2026-12-26 由开发者全部拍板采用推荐选项 A，见下节决策记录）。

---

## 八、决策记录

| 日期 | 决策者 | 结论 |
|---|---|---|
| 2026-12-26 | 开发者（任务立项前置边界） | 第一阶段先集中攻克并验证「五平台数据采集层、本地时序库与确定性统计底座」，拆书暂缓（后续复用 `nb-story` 补分析 Skill）；覆盖番茄、起点、晋江、七猫、刺猬猫五平台全集，实测高风控/强签名难拿项允许明确标跳过或仅 CDP 支持，绝不伪造数据；确立「直连公开接口 + 复用作者本机 Chrome CDP + 手动导入兜底」架构。 |
| 2026-12-26 | 开发者 & StyleLab 架构协同 | 将「章节正文、段评（本章说/间帖）、章评与书评」上调为一等数据契约，作为后续阅读景、`nb-story` 拆书与 StyleLab 高质量段落挖掘的核心金标信号源；直接纳入 `nb-stylelab-corpus-v1` 四表分拆 JSONL + `manifest.json` 导出契约（严格分离 `body_text` 与 `author_ps_text`、保留原始引号与分段、章内归一化段评热度 `chapter_median_ratio`、入库级零 PII 脱敏与 `private_local_research` 物理隔离）。 |
| 2026-12-26 | 开发者（提案定稿拍板） | 原第七节 4 项取舍全部按推荐选项 A 定案并进入 Phase 1A 实施：① 采用 `packages/nb-radar`（独立工作区领域包）+ `nbook.radar`（应用内置插件，仅设 `server` 与 `browser` 入口，数据全部落 `<StateRoot>/radar/`）；② Mode B 优先附着已有调试端口，未开启时支持一键拉起 `<StateRoot>/radar/chrome-profile/` 独立持久化扫榜 Chrome，不强杀用户主浏览器；③ 榜单快照可定时全扫，章节正文与段评仅按需定向礼貌深采；④ 七猫排行榜默认走 Mode A（`node:tls`）快速取名次与元数据，CDP 就绪或用户勾选时再切 Mode B 补动态热度值。 |
| 2026-12-26 | 开发者（可扩展架构追加决定） | `PlatformId` 改为开放可扩展字符串标识，在 `packages/nb-radar` 与 `nbook.radar` 提供标准数据源注册表与插件贡献点 `radar.sources`（内置五家作为默认注册项，支持未来任意插件免改核心代码接入新平台）；各平台独有指标一律通过声明式 `MetricDescriptor` 自描述并存入结构化 `extraMetrics` 映射，确保后续 Phase 2 看板纯数据驱动渲染。 |
