---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: radar.data-layer
owners:
  - nb-radar
  - nbook.radar
---

# 扫榜情报：可扩展数据源、三模采集与本地时序快照

## 目标与非目标

为用户提供一套跨作品、应用级的网文市场榜单与潜力新书书库数据采集及本地时序存储底座：内置数据源与第三方扩展插件都经统一的开放数据源契约接入，提供方自描述平台差异指标（`MetricDescriptor`）与各采集通道能力；采集调度器按「直连 HTTP / 移动 SSR / 宽容 TLS（Mode A）→ 复用本机独立持久化 Chrome CDP（Mode B）→ 手动快照导入（Mode C）」自动路由与优雅降级，零原生依赖还原反爬字体，并将每日快照幂等落盘至状态根下的应用级 SQLite 时序库，绝不污染任何单本作品的 `.nbook/` 目录。

不承诺：

- 不在单部作品目录（`<ProjectRoot>/.nbook/`）或项目子进程（`location: "project"`）中创建、读取或同步任何扫榜文件。
- 不绕过或自动破解任何站点的人机验证码（CAPTCHA、滑块、点选验证）；命中验证页时立即停止自动重试，挂起等待用户在已打开的 Chrome 窗口手动完成或超时标记跳过。
- 不逆向或伪造任何平台原生 App 私有加密签名；仅在原生 App 强签名接口开放的榜单或字段明确返回 `app_only_skipped`。
- 不在拉起或维护 Chrome CDP 会话时强杀用户正在运行的主浏览器进程，也不跨目录拷贝用户主浏览器的加密 Cookie 数据库。
- 晋江文学城、七猫中文网与刺猬猫三个内置平台提供方随 Phase 1B 交付；Phase 1A 交付开放数据源注册表、番茄小说与起点中文网完整三模提供方。

## 术语与参与者

- **平台标识（`PlatformId`）**：开放的可扩展字符串标识，匹配 `^[a-z][a-z0-9_-]{1,31}$`，唯一标识一个数据源平台（例如内置的 `fanqie`、`qidian`，以及后续的 `jjwxc`、`qimao`、`ciweimao`、`sfacg` 或插件自定义标识）。
- **数据源提供方（`RadarSourceProvider`）**：实现统一榜单/详情/内容采集契约并声明自身榜单目录、能力矩阵与差异指标描述的提供者；在应用内可由 `nbook.radar` 内置登记，或由任意服务端插件经贡献点 `radar.sources` 提交。
- **差异指标描述（`MetricDescriptor`）**：提供方声明的一项平台指标元数据，含字段键 `key`、显示名 `label`、单位 `unit`、格式化种类 `format`（`integer | compact | percent | ratio | decimal`）、是否主热度指标 `primary` 与同平台可比口径组 `metricGroup`。
- **三模采集通道（`AcquisitionMode`）**：
  - `direct`（Mode A）：不依赖浏览器的 HTTP / HTTPS / `node:tls` 请求；
  - `cdp`（Mode B）：连接本机 `127.0.0.1` Chrome DevTools Protocol WebSocket 端点的真实浏览器提取；
  - `manual`（Mode C）：用户导入的 JSON 快照、结构化榜单 Markdown 或网页复制纯文本。
- **本地日历日（`snapshotDate`）**：按运行实例所在时区（或调用方显式指定时区）格式化的 `YYYY-MM-DD` 日期键，作为每日榜单快照的幂等时间桶。
- **结构漂移（`schema_drift`）**：目标站点响应状态码虽然正常，但有效条目数低于该榜单最小阈值，或核心字段（书名、分类、该榜声明的必选指标）非空完整率低于 `50%`。

通用运行时术语（入口、代次、贡献点、远程服务、状态根、后台任务）见 [`runtime/glossary.md`](../runtime/glossary.md) 与 [`workbench/background-tasks.md`](../workbench/background-tasks.md)。

## 输入与前置条件

1. **存储前置条件**：服务端宿主已提供状态根 `stateRootKey`；数据固定存放在 `<StateRoot>/radar/` 下，`radar.lock` 由进程级独占锁保护单写者访问。
2. **数据源贡献点 `radar.sources`**：
   - 拥有者：`nbook.radar`（服务端 `location: "server"`）；
   - 贡献声明形状：`{ platform: PlatformId; displayName: string; primaryHeatMetric: string | null; metrics: MetricDescriptor[]; boards: RadarBoardDescriptor[]; capabilities: PlatformCapabilities }`；
   - 贡献实现形状：`RadarSourceProvider`（其 `platform` 必须与声明严格一致）。
3. **单条标准化作品与快照输入边界**：
   - `platform`：`^[a-z][a-z0-9_-]{1,31}$`；
   - `platformWorkId`：非空单行字符串，至多 128 个字符；缺失平台 ID 的手动粘贴条目以 `manual_<sha256(normTitle + ":" + normAuthor)前16位>` 派生稳定 ID；
   - `title`：1–200 个字符，且不得残留私用区密文码点（`U+E000..U+F8FF`、`U+17000..U+18D8F`、`U+F0000..U+10FFFF`）；
   - `extraMetrics`：键值映射，键必须在所属平台声明的 `MetricDescriptor[]`（或保留扩展前缀）内，值为有限数值、布尔、长度 `≤ 200` 的字符串或 `null`，单条 JSON 编码后至多 `8 KiB`；
   - `introText`：清洗平台营销套话后的纯文本简介，入库至多保留 `2,000` 个码点。
4. **CDP 端点约束**：`cdpEndpoint` 仅接受主机为 `127.0.0.1` 或 `localhost`、端口在 `1..65535` 的回环地址；非回环地址一律在发起连接前拒绝。

## 输出与可观察行为

### 开放数据源注册表与声明式指标

1. **数据源注册与冲突拒绝。** `RadarSourceRegistry` 接受符合格式规则的 `RadarSourceProvider` 注册，并在持久库 `radar_platforms` 与 `radar_boards` 中幂等同步其显示名、能力矩阵、`MetricDescriptor[]` 与榜单定义。两个提供方注册同一 `platform` 时，后注册者被拒绝并返回 `duplicate-platform`（经插件贡献点 `radar.sources` 登记撞名时，两条冲突贡献均不生效并记诊断 `radar.source-conflict`）。
2. **数据源撤回与历史快照自描述。** 插件贡献的数据源随提供方入口停止而从活动注册表撤回，此后针对该平台发起新采集返回 `platform-unavailable`；但已写入 `radar.sqlite` 的平台 `MetricDescriptor[]`、榜单定义与历史时序快照继续保留且完整可读，数据看板与统计查询仍能按原指标描述渲染历史数据。
3. **公共字段与差异指标分离。** 所有平台采集产出的作品与榜单条目均归一化为统一核心字段（`workUid`、`platform`、`platformWorkId`、`canonicalWorkId`、`rankPos`、`title`、`authorRaw`、`authorNorm`、`genderChannel`、`mainCategory`、`subCategory`、`tags`、`serialStatus`、`wordCount`、`primaryMetricKey`、`primaryMetricValue`）加结构化 `extraMetrics` 字典；提供方声明的 `primary: true` 指标同步投影到 `primaryMetricKey` 与 `primaryMetricValue`，纯名次榜（如无热度数值的书库页）将 `primaryMetricValue` 记为 `null`。

### 三模采集路由、限速与优雅降级

4. **自动选路与按需降级。** 调度器采集某个榜单或详情时：
   - 若该项能力声明 `direct` 为 `full`（或为 `partial` 且请求未设 `requireFullMetrics: true`），优先通过 `DirectHttpAdapter` 执行；
   - 若 `direct` 声明为 `cdp_only` / `auth_cdp_only`，或 `direct` 执行遇到挑战页（HTTP `202`、`403`、安全重定向）或 `schema_drift`：在请求允许 `allowCdp: true` 且 CDP 可用时自动切换 `CdpBrowserAdapter` 重试一次，成功后结果标记 `modeUsed: "cdp"` 与 `degradedFrom: "direct"`；
   - 若 CDP 不可用或请求为无人值守静默模式（`allowCdp: false`），立即将该子项结算为 `{ status: "skipped", code: "cdp_unavailable" }`，同批次其余平台与榜单继续执行，整批任务最终状态记为 `partial`（至少一项成功时）而非崩溃中断。
5. **礼貌限速与中止响应。** 同一平台域名下的请求按单通道队列串行或受控令牌桶发出，相邻请求默认间隔不少于配置下限（缺省 `800ms`，测试环境可注入时钟与零延迟策略）；外部传入的 `AbortSignal` 触发时，排队中的请求在 `100ms` 内取消并以 `cancelled` 结算，已完成子榜的快照保持事务完整。
6. **结构漂移熔断。** 单次榜单抓取返回后，校验器计算有效条目数及书名、主分类与必选指标的非空比例：当条目数为 `0` 或核心字段非空率 `< 0.5` 时，判定为 `schema_drift`，拒绝覆盖当日已有正常快照，并在 `radar_run_items` 与运行时诊断中记录字段缺失明细。
7. **手动快照导入（Mode C）。** `importManualSnapshot` 接受标准 JSON 快照、`# {平台} · {榜单名}` Markdown 榜单文本及浏览器复制的纯文本榜单行，归一化写入同一套 `radar_works` 与 `radar_rank_snapshots` 表，`modeUsed` 记为 `"manual"`；格式无法解析或 `0` 条有效书目时拒绝入库并返回 `invalid-snapshot`。

### 零原生依赖反爬字体解码

8. **番茄 WOFF1 轮廓哈希解码与双书交叉自检。** 番茄提供方遇到含私用区码点（`U+E000..U+F8FF`）的响应时：
   - 优先按页面 `@font-face` 字体文件内容的 SHA-256 查询内存与 `<StateRoot>/radar/fonts/<sha256>.json` 缓存；
   - 未命中缓存时，使用内置 `node:zlib` 解压同源 `.woff`（WOFF 1.0）的 `cmap` 与 `CFF ` 表，按 CFF Type 2 归一化轮廓指纹对照内置思源黑体指纹字典生成映射表，并抽取至少 1 本上榜作品与明文详情接口交叉校验书名字符一致后才持久化该字体缓存；
   - 任何无法确定映射的私用区码点不得猜测为任意汉字：必须优先回退明文详情接口补全，仍无法还原的条目拒绝以乱码入库并记诊断 `radar.font-unmapped`。
9. **起点 TTF 数字字体解码。** 起点 PC 书库提供方提取字数密文码点与页面内联 `qd_anti_spider/*.ttf` 地址（仅允许 `qdfepccdn.qidian.com` HTTPS 白名单且体积 `≤ 2 MiB`），解析 TrueType `cmap`（Format 4 / 12，展开码点上限 `70,000`）与 `post` v2.0 字形名（仅认 `zero..nine` 与 `period`）还原精确字数；字体结构异常或码点缺失时字数字段置 `null` 并尝试移动端详情兜底，输出中绝不残留西夏文或私用区乱码字符。

### 无痛 Chrome CDP 会话管理

10. **非破坏附着与独立持久化 Profile。** `CdpBrowserManager` 获取浏览器会话时：
    - 先探测配置的回环调试端口（缺省 `127.0.0.1:9222`）`/json/version`，握手有效则直接附着复用，不重启或关闭用户现有任何标签页；
    - 端口未就绪且允许自动拉起时，定位本机 Chrome / Edge / Chromium 可执行文件，以独立 `--user-data-dir=<StateRoot>/radar/chrome-profile`（目录权限 `0700`）与 `--remote-debugging-address=127.0.0.1` 启动专用浏览器进程，并校验监听端口归属该启动进程树后才交付使用；全程绝不终止用户主浏览器进程。
11. **后台静默标签页与验证码人工协同。** CDP 采集默认以 `Target.createTarget({ url, background: true })` 创建后台标签页执行提取并在 `finally` 中关闭该标签页，不抢占当前前台焦点；一旦页面命中人机验证特征，采集器立即停止自动刷新，激活该标签页供用户查看，将关联的 `nbook.tasks` 任务行更新为 `waiting` 状态，并在验证解除后自动续采，超过等待上限（缺省 `120s`）则关闭标签页并以 `captcha_timeout` 跳过该项。

### 内置平台范围与每日时序快照

12. **Phase 1A 内置双主力平台。**
    - **番茄小说（`fanqie`）**：默认登记男女频阅读榜、男女频新书榜（Mode A 动态分类分页接口 + PUA 解码，标记 `perGenreCap`）、男女频「连载中 ≤30 万字最热书库」（Mode B CDP），以及书籍详情与分卷目录（Mode A）；声明指标含 `read_count`（主热度，在读人数）。
    - **起点中文网（`qidian`）**：默认登记月票榜、畅销榜、签约新书榜、公众新书榜、新人新书榜、推荐榜、阅读指数榜、书友粉丝榜（Mode A `m.qidian.com` SSR JSON），以及完本榜、独立新人签约新书榜、收藏榜与「连载中 · 3 日内更新 · ≤30 万字人气书库」（Mode B PC 页面 + TTF 字数解码）；声明指标含 `monthly_tickets`、`total_recommend`、`favorites`、`rank_value`（按榜单绑定对应 `metricGroup`）。
13. **Phase 1B 内置扩展平台（planned）。** 晋江文学城（`jjwxc`，Mode A `gb18030` 金榜/月榜/新手金榜 + `app-cdn` 详情 JSON）、七猫中文网（`qimao`，Mode A `node:tls` 展开折行响应头直连 30 万字点击书库与前 20 名排行榜 + Mode B 补全动态热度数值）、刺猬猫（`ciweimao`，Mode A `rank-index` 九榜与详情）按同一 `RadarSourceProvider` 契约注册接入。
14. **按本地日历日幂等写入与保留清理。** 同一 `(snapshot_date, board_id, sub_genre_key, work_uid)` 在同一日历日内重复采集时，以最新有效运行覆盖当日快照行并保留 `radar_runs` 审计历史，不产生同日重复排名行；支持按保留天数清理过期快照并回收空间。

## 状态与转换

1. **采集批次（`RadarRun`）状态机**：
   - `running` → `succeeded`（所有计划项均为 `ok`）
   - `running` → `partial`（至少一项 `ok` 或 `partial`，其余存在 `skipped` / `failed` / `degraded`）
   - `running` → `failed`（所有计划项均失败或被跳过，0 条有效数据入库）
   - `running` → `cancelled`（收到中止信号提前收口）
2. **时序与寿命（交互合同）**：
   - **单写者互斥**：打开 `radar.sqlite` 写入前必须持有 `<StateRoot>/radar/radar.lock` 独占锁；另一进程正在写入时立即返回 `database-locked`，不破坏 WAL 一致性。
   - **启动零阻塞**：`nbook.radar` 服务端入口激活时不联网、不启动 Chrome、不阻塞宿主启动门禁；`radar.sqlite` 在首次工具/远程调用或后台采集触发时懒初始化并执行 schema 版本核对（不认识的高版本库拒绝改写并返回 `unsupported-db-version`）。
   - **停止收口**：插件入口或服务端宿主停止时，立即触发所有在途采集批次与 CDP 标签页的中止信号，关闭自己拉起的后台采集标签页（保留用户正在登录的专用 Chrome 窗口或按托管策略有序释放），关闭 SQLite 连接并释放 `radar.lock`。

## 副作用与数据

- **状态根落点**：所有文件严格限制在 `<StateRoot>/radar/` 下：
  - `radar.lock`：进程级文件锁（永久保留 inode，释放时不删除文件）；
  - `radar.sqlite`（及 `-wal`、`-shm`）：schema 版本由 `PRAGMA user_version` 管理（当前版本 `1`）；
  - `fonts/<sha256>.json`：经交叉校验通过的反爬字体码点映射缓存（单文件上限 `64 KiB`，超出上限的旧缓存按最近最少使用清理，最多保留 `32` 份）；
  - `chrome-profile/`：独立持久化扫榜浏览器用户目录（仅在拉起专用 Chrome 时创建，权限 `0700`）。
- **后台任务与诊断**：每次批量采集在 `nbook.tasks` 登记一条 `owner: { kind: "app" }` 的可取消任务行；降级、结构漂移、字体未命中与数据源冲突均经 `diagnosticsKey` 记录英文诊断消息与脱敏结构化字段。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `duplicate-platform` | 注册的 `platform` ID 已被另一个活动提供方占用 | 更换唯一平台 ID 或停用冲突插件 |
| 2 | `platform-unavailable` | 请求的 `platform` 未注册或所属插件已停用 | 先调用数据源列表确认可用平台 |
| 3 | `invalid-endpoint` | CDP 地址不是 `127.0.0.1` / `localhost` 回环地址或端口非法 | 改为本机回环地址与合法端口 |
| 4 | `cdp-unavailable` | 目标榜必须走 CDP，但本机无可用调试端口且未找到/未允许拉起浏览器 | 开启本机 Chrome 调试或安装 Chrome/Edge 后重试 |
| 5 | `captcha-timeout` | 页面命中人机验证，等待用户手动验证超时 | 在专用 Chrome 窗口完成登录/验证后重采该榜 |
| 6 | `schema-drift` | 站点改版或返回空壳，核心字段完整率低于 50% | 当日旧正常快照保留；切换 CDP 模式或用手动快照导入兜底 |
| 7 | `invalid-snapshot` | 手动导入的 JSON/文本格式不合法或不含任何有效书目 | 核对榜单标题与书目行格式后重导 |
| 8 | `database-locked` | 另一个进程正持有 `radar.lock` | 等待并发采集进程结束后重试 |
| 9 | `unsupported-db-version` | `radar.sqlite` 的 `user_version` 高于当前代码支持版本 | 升级应用版本，旧代码保持 fail-closed 不改写数据库 |

## 边界与兼容

- **公开接口**：`@notnotype/nb-radar/contracts`（开放式 `PlatformId`、`MetricDescriptor`、`PlatformCapabilities`、`RadarBoardDescriptor`、`RadarFetchOutcome`、TypeBox Schema）、`@notnotype/nb-radar`（`RadarSourceRegistry`、适配器、字体解码器、采集协调器）、`@notnotype/nb-radar/bun-sqlite`（`openRadarStore`）、以及内置插件 `nbook.radar` 的 `shared/contracts.ts`（贡献点 `radar.sources`、服务键与远程合同 `nbook.radar/radar` 版本 1）。
- **信任边界**：所有外部站点响应 HTML/JSON/字体二进制与用户粘贴文本均视为不可信输入——禁止拼入动态代码执行，HTML 文本提取必须彻底剥离标签与注释，字体解析对表偏移与 `cmap` 展开条数执行硬上限检查，外部 URL 重定向校验目标域名白名单。

## 验收与 Smoke

1. **第三方平台热接入与自描述快照。** 注册一个自定义平台 `mock_sfacg`（声明专属差异指标 `fire_coins` 与 `bookmarks`）并执行一次采集：`radar_platforms`、`radar_boards`、`radar_works` 与 `radar_rank_snapshots` 完整写入 `extraMetrics`；注销该提供方后，历史快照及 `MetricDescriptor` 仍可完整查询，再次注册同名平台冲突被拒绝。
2. **直连挑战自动降级 CDP 与无人值守跳过。** 模拟某平台直连返回 HTTP `202` 挑战壳：当注入的 CDP 适配器就绪时自动降级为 `modeUsed: "cdp"` 并标记 `degradedFrom: "direct"`；当 `allowCdp: false` 时该榜标记 `skipped (cdp_unavailable)`，同批次另一正常平台的数据照常落盘，批次状态为 `partial`。
3. **零原生依赖双字体解码与乱码熔断。** 用真实格式的 WOFF1 CFF 子集字体样本与起点 `cmap + post v2.0` TTF 样本离线测试解码器：PUA 书名与密文字数 100% 还原；构造未知字形且明文兜底也失败的畸形样本时，拒绝将私用区密文写入 `radar_works.title` 并记诊断。
4. **同日幂等与跨进程写锁排他。** 同一本地日历日连续两次采集同一榜单，更新名次与指标而不产生重复快照行；子进程持有 `radar.lock` 期间，主进程尝试以写模式打开同一状态根得到 `database-locked`。
5. **物理隔离校验。** 执行完整的榜单采集、手动导入与快照查询后，断言工作区与样例作品 `.nbook/` 目录零文件新增或改动，所有产物均位于 `<StateRoot>/radar/` 内。

Smoke：`bun run --cwd packages/nb-radar test` 与 `packages/neuro-book/src/plugins/radar/radar.test.ts`。

## 实现合同

- 公开入口：
  - `@notnotype/nb-radar/contracts`：纯 TypeBox 中立数据合同（`PlatformIdSchema`、`MetricDescriptorSchema`、`PlatformCapabilitiesSchema`、`RadarBoardDescriptorSchema`、`RadarSourceDeclarationSchema`、`RADAR_ERROR_CODES` 等，零 `node:*`/`bun:*` 依赖）；
  - `@notnotype/nb-radar`：`RadarSourceRegistry`、`RadarCoordinator`、`DirectHttpClient`、`evaluateBoardQuality`、`CdpBrowserManager`、`decodeFanqieWoff1Font`、`decodeQidianWordCount`、`parseManualSnapshot`、`createFanqieProvider`、`createQidianProvider`；
  - `@notnotype/nb-radar/bun-sqlite`：`openRadarStore`（封装 `bun:sqlite` WAL 与 `@notnotype/nb-flock` 独占写锁）；
  - `nbook/plugins/radar/shared/contracts`：插件贡献点 `RADAR_SOURCES_POINT`（`radar.sources`）、`radarServiceKey`、`radarBrowserClientKey` 与远程服务合同 `radarContract`（`nbook.radar/radar` 版本 1）。
- owner 与依赖方向：`nb-radar` 拥有领域协议、解码器与存储实现，仅 `./bun-sqlite` 子路径依赖 `bun:sqlite` 与 `@notnotype/nb-flock`；内置插件 `nbook.radar` 仅声明 `server` 与 `browser` 两个运行位置（不声明 `project` 入口），依赖 `diagnosticsKey`、`settingsKey`、`stateRootKey`、`clockKey`、`networkKey` 与可选 `tasksKey`。
- 不变量：
  1. 启动零阻塞且作品零触碰：`nbook.radar` 激活时不打开 `radar.sqlite`、不联网、不拉起浏览器，首次调用才在 `<StateRoot>/radar/` 下建库，绝不向任何作品 `.nbook/` 写入文件（`radar.test.ts`）。
  2. 平台标识开放且撞名隔离：`radar.sources` 检测到与内置平台或另一扩展插件重复声明同一 `platform` 时拒绝冲突项并记 `radar.source-conflict`；插件停用后历史快照与 `radar_platforms` 中的 `MetricDescriptor[]` 仍自描述可读（`corpus-and-sqlite.test.ts`、`radar.test.ts`）。
  3. 写锁互斥与幂等覆盖：`openRadarStore` 写模式以非阻塞进程锁持有 `<StateRoot>/radar/radar.lock`（锁文件永久保留 inode），并发写者立即得 `database-locked`；同日同榜同书采集按本地日历日幂等覆盖（`corpus-and-sqlite.test.ts`）。
  4. 反爬字体零盲猜：番茄 WOFF1 CFF 轮廓哈希映射须经明文交叉核对才写入缓存，未知私用区码点回退详情接口仍无法还原时拒绝乱码入库（`fonts.test.ts`）。
  5. CDP 严格回环与被动等验证：`cdpEndpoint` 非 `127.0.0.1`/`localhost` 一律拒绝；命中人机验证时挂起标签页并将 `nbook.tasks` 行置为 `waiting`，绝不自动绕过验证码（`http-and-cdp.test.ts`、`radar.test.ts`）。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）
- 实现入口：[`packages/nb-radar/src/index.ts`](../../../packages/nb-radar/src/index.ts)、[`packages/nb-radar/src/bun-sqlite/index.ts`](../../../packages/nb-radar/src/bun-sqlite/index.ts)、[`packages/neuro-book/src/plugins/radar/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/radar/backend/plugin.ts)
- 合同测试：[`packages/nb-radar/src/fonts/fonts.test.ts`](../../../packages/nb-radar/src/fonts/fonts.test.ts)、[`packages/nb-radar/src/http/http-and-cdp.test.ts`](../../../packages/nb-radar/src/http/http-and-cdp.test.ts)、[`packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)
- Smoke：[`packages/neuro-book/src/plugins/radar/radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)
