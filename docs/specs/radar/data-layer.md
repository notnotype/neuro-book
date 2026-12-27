---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: radar.data-layer
owners:
  - nb-radar
  - nbook.radar
---

# 扫榜情报：可扩展数据源、三模采集与整榜版本切片时序库

## 目标与非目标

为用户提供一套跨作品、应用级的网文市场榜单与潜力新书书库数据采集及本地时序存储底座：内置数据源与第三方扩展插件均经统一的开放数据源契约（`@notnotype/nb-plugin-sdk/radar` 与贡献点 `radar.sources`）接入，逐榜声明口径、周期重置规则与分通道能力矩阵（`RadarBoardDescriptor`、`MetricDescriptor`）；采集协调器按「直连 HTTP / 移动 SSR / 宽容 TLS（Mode A）→ 复用本机回环 Chrome CDP（Mode B）→ 带预览确认的确定性快照导入（Mode C）」受控路由，零原生依赖还原反爬字体，并以**完整榜单版本切片（`BoardSlice`）**为原子单位发布至状态根 `<StateRoot>/radar/` 下的应用级 SQLite 时序库，绝不污染任何单部作品的 `.nbook/` 目录。

不承诺：

- 不在单部作品目录（`<ProjectRoot>/.nbook/`）或项目子进程（`location: "project"`）中创建、读取或同步任何扫榜文件；只读查询在数据库尚未初始化时不建库、不写盘、不起浏览器。
- 不绕过或自动破解任何站点的人机验证码（CAPTCHA、滑块、点选验证）；有人值守交互采集命中验证页时立即停止自动刷新并挂起等待人工完成（同批次单平台超时 1 次即熔断短路该站剩余 CDP 项），后台定时与无人值守采集遇验证页以 `0s` 立即跳过、不开窗、不抢焦点。
- 不逆向或伪造任何平台原生 App 私有加密签名；仅在原生 App 强签名接口开放的榜单、字段或评论（如番茄、七猫 Web 端深层段评）明确返回 `app-only-skipped`。
- 不在拉起或维护 Chrome CDP 会话时终止用户正在运行的主浏览器进程，也不跨目录拷贝用户主浏览器的加密 Cookie 数据库。
- 不维护五平台任意网页全选（`Ctrl+A`）自由纯文本猜测状态机，也不支持在 `MetricDescriptor` 中编写或执行任意脚本公式语言。
- 晋江文学城、七猫中文网、刺猬猫三个内置提供方与无模型确定性定时直采随 Phase 1B 交付；Phase 1A 交付开放数据源注册表与公开 SDK 子路径、番茄小说与起点中文网完整三模提供方。

## 术语与参与者

- **平台标识（`PlatformId`）**：开放的可扩展字符串标识，匹配 `^[a-z][a-z0-9_-]{1,31}$`，唯一标识一个数据源平台（如内置 `fanqie`、`qidian`、`jjwxc`、`qimao`、`ciweimao`，或扩展插件登记的自定义标识）。
- **数据源提供方（`RadarSourceProvider`）**：实现统一榜单、详情与内容采集契约并声明自身榜单目录、指标描述与分通道能力矩阵的服务端提供者；可由 `nbook.radar` 内置登记，或由任意服务端插件经贡献点 `radar.sources` 提交。
- **榜单目录描述（`RadarBoardDescriptor`）**：提供方对单个原生榜单或新书书库的结构化定义，明确绑定该榜主指标（或显式声明纯名次榜）、角色种类、周期重置规则、入选资格、最小预期条目阈值 `minExpectedItems` 与分类采样封顶 `perGenreCap`。平台级 `primaryHeatMetric` 仅作缺省参考，榜单自身绑定优先。
- **差异指标描述（`MetricDescriptor`）**：提供方声明的一项指标元数据，含稳定键 `key`、显示名与单位快照、值种类 `valueKind`、时间语义 `temporalKind`、优劣方向 `higherIsBetter`、精度种类 `precisionKind`、同平台可比口径组 `metricGroup`、允许的聚合运算集合，以及可选的纯声明式安全派生比率 `derivedRatio`。
- **榜单版本切片（`BoardSlice` / `sliceId`）**：一次完整榜单（或分类子榜）采集校验通过后原子发布的不可变快照集合，携带 `sliceId`、提供方插件与代次、原生榜/子类/频道/源站榜期/口径版本、计划与实际覆盖深度（`plannedDepth` / `coveredDepth`）、观测基准时刻与时区、采集通道、数据质量摘要，以及切片观测当时的作品元数据快照（书名、分类、标签、字数、连载状态）。
- **三模采集通道（`AcquisitionMode`）**：
  - `direct`（Mode A）：不依赖浏览器的受控 HTTP / HTTPS / `node:tls` 请求；
  - `cdp`（Mode B）：连接本机回环 Chrome DevTools Protocol WebSocket 端点的后台标签页提取；
  - `manual`（Mode C）：用户显式发起并经表格预览确认的结构化离线快照导入（非网络失败后自动切换的执行分支）。
- **本地日历日（`snapshotDate`）与源站榜期（`sourcePeriodKey`）**：`snapshotDate` 按该榜实际观测基准时刻在运行实例时区（或请求显式指定时区）格式化为 `YYYY-MM-DD`；`sourcePeriodKey` 按 `RadarBoardDescriptor.resetRule` 声明的源站时区与周期规则独立计算（如月票榜 `2027-01`），严禁用本机本地午夜推断源站周期清零边界。
- **结构漂移（`schema-drift`）**：目标站点响应虽返回，但有效条目数为 `0`（且非源站显式声明的合法空分类）、有效条目数低于该榜 `minExpectedItems`，或该榜声明的 `requiredFields` 非空完整率低于 `0.5`。

通用运行时术语（入口、代次、贡献点、远程服务、状态根、后台任务、网络出口）见 [`runtime/glossary.md`](../runtime/glossary.md)、[`workbench/background-tasks.md`](../workbench/background-tasks.md) 与 [`network/egress.md`](../network/egress.md)。

## 输入与前置条件

1. **存储与锁前置条件**：服务端宿主提供状态根 `stateRootKey`；持久化文件固定位于 `<StateRoot>/radar/` 下，一切写入与迁移操作必须先取得 `<StateRoot>/radar/radar.lock` 进程级独占锁。
2. **公开 SDK 子路径 `@notnotype/nb-plugin-sdk/radar` 与贡献点 `radar.sources`**：
   - 拥有者：`nbook.radar`（服务端入口 `location: "server"`）；
   - SDK 子路径 `@notnotype/nb-plugin-sdk/radar`（服务端专用，列入服务端宿主模块表，见 [`runtime/plugin-api.md`](../runtime/plugin-api.md)）公开导出贡献点常量 `RADAR_SOURCES_POINT`、作者贡献助手 `radarSource(plugin, declaration)` 以及下列完整契约类型，外部插件无需引用私有包 `@notnotype/nb-radar` 即可经 `nbooke build` 独立打包分发：

   ```ts
   type MetricTemporalKind =
       | "rolling_gauge"      // 滑动实时存量/活跃水位（如番茄在读人数、七猫热度）
       | "cumulative"         // 单调累加总量（如总推荐、历史总点击、总积分）
       | "periodic_monthly"   // 按月定期清零重计（如起点月票、刺猬猫月票、晋江月榜）
       | "periodic_weekly"    // 按周定期清零重计
       | "rank_only";         // 纯名次无公开数值

   type MetricPrecisionKind = "exact" | "estimated" | "lower_bound" | "range";

   type MetricAllowedOp = "sort" | "median" | "quantile" | "delta_abs" | "delta_pct";

   interface MetricDescriptor {
       readonly key: string;
       readonly label: Text;
       readonly unit?: string;
       readonly valueKind?: "number" | "enum" | "boolean" | "text"; // 缺省 "number"
       readonly format: "integer" | "compact" | "percent" | "ratio" | "decimal" | "text";
       readonly percentScale?: 1 | 100;                             // format 为 percent 时明示 0.2 还是 20
       readonly temporalKind: MetricTemporalKind;
       readonly higherIsBetter?: boolean;                           // 缺省 true；支持倒序指标
       readonly precisionKind?: MetricPrecisionKind;                // 缺省 "exact"；如 "1万+" 标 "lower_bound"
       readonly primary?: boolean;                                  // 平台默认主指标（具体榜单绑定优先）
       readonly metricGroup: string;                                // 同平台可比口径组
       readonly allowedOps?: readonly MetricAllowedOp[];
       /** 纯声明式安全数值比率（禁止任意脚本表达式）；分母缺失或 <= 0 时计算结果为 null */
       readonly derivedRatio?: {
           readonly numerator: string;
           readonly denominator: string | "word_count_10k";
           readonly scale?: number;                                 // 缺省 1（如千字比或百分比显式给倍率）
       };
   }

   interface RadarBoardDescriptor {
       readonly boardId: string;                                    // 稳定原生榜标识，如 "qidian:male:yuepiao"
       readonly aliases?: readonly string[];                        // 同源路由或历史别名
       readonly displayName: Text;
       readonly endpointKind: "mobile" | "pc" | "api" | "app_cdn" | "hybrid";
       readonly boardKind: "rank" | "new_rank" | "rookie_author_rank" | "library_new" | "finished_rank";
       readonly referenceMainBoardId?: string;                      // 新书榜/书库对应的同频道参照主榜 ID
       readonly genderChannel: "male" | "female" | "mixed";
       readonly primaryMetricKey: string | null;                    // 逐榜绑定主指标；纯名次榜显式为 null
       readonly requiredFields: readonly string[];                  // 漂移核验必选字段
       readonly optionalFields?: readonly string[];                 // partial 模式下允许缺失的可选字段
       readonly periodKind: "daily_rolling" | "monthly_reset" | "weekly_reset" | "quarterly_reset" | "all_time";
       readonly resetRule?: {
           readonly timezone: string;                               // IANA 时区，如 "Asia/Shanghai"
           readonly dayOfMonth?: number;
           readonly dayOfWeek?: number;
           readonly hour?: number;
       };
       readonly minExpectedItems: number;                           // 最小有效覆盖条目数
       readonly plannedDepth?: number;                              // 标准计划抓取深度
       readonly perGenreCap?: number;                               // 分类等额截断上限（如番茄 30）
       readonly eligibilityNote?: string;                           // 入选资格说明（如 "连载中·3日内更新·≤30万字"）
       readonly preferredMode: "direct" | "cdp";
       readonly authLoginUrl?: string;                              // Mode B 专用窗口登录引导地址
       readonly descriptorVersion: number;
   }

   interface ProviderContext {
       /** 走 nbook.network 应用代理选路与每域名礼貌令牌桶的受控请求器 */
       readonly http: RadarHttpExecutor;
       /** 受管后台标签页执行器（仅在 allowCdp 为真且该站未熔断时可用） */
       readonly cdp?: RadarCdpPageExecutor;
       readonly clock: { now(): number; timezone(): string };
       readonly signal: AbortSignal;
       readonly budget: { readonly maxPages: number; readonly maxItems: number; readonly timeoutMs: number };
       reportDiagnostic(code: string, detail?: Readonly<Record<string, unknown>>): void;
   }
   ```

3. **作品身份与单条输入边界**：
   - `platform`：`^[a-z][a-z0-9_-]{1,31}$`；
   - `platformWorkId`：非空单行精确字符串（至多 128 个字符，长整型 ID 严禁经浮点数转换截断）；作品唯一键 `workUid` 为 `<platform>:<platformWorkId>`；
   - `canonicalWorkId`：缺省自指 `workUid`；跨平台母书关联单独记录关联依据（`manual-confirmed` 或 `rule-candidate`）、版本与确认状态，支持随时撤销，不自动强合并跨站热度或内容权限；
   - 手动导入缺失平台原书 ID 的条目：派生临时 ID `manual_<sha256(normTitle + ":" + normAuthor)前16位>` 并标记 `isTemporaryManual: true`；当作者署名缺失、同平台存在同名异书碰撞或别名歧义时置为 `pending-claim`（待认领），不自动合并入正式榜作品；
   - `title`：1–200 个字符，不得残留私用区或反爬密文码点（`U+E000..U+F8FF`、`U+17000..U+18D8F`、`U+F0000..U+10FFFF`）；
   - `metricsJson`（`extraMetrics`）：键值映射，键须属于该平台已声明的 `MetricDescriptor[]`（不依赖硬编码平台专属物理列），值为有限数值、布尔、长度 `≤ 200` 的字符串或 `null`，单条 JSON 编码后至多 `8 KiB`；
   - `introText`：剥离平台营销套话后的纯文本简介，入库上限 `2,000` 个码点；
   - 公开扩展元数据（均为有公开源站证据时填入，未知为 `null`，不伪造）：`firstPublishedAt`（公开首发或目录最早可见章毫秒时间戳，严格区别于本机首次入库 `firstSeenAt`）、`vipStartChapter`（目录首个 `isVip = true` 的 1-based 章序）、`honorBadges`（平台公开徽章字符串数组，至多 16 项）、`platformAuthorId`（平台原生作者 ID；空署名保持 `null`，严禁将所有空署名合并为同一作者）、`authorTier`（平台明示作者等级标签）、`authorWorkCount`（附来源口径 `"platform-reported" | "local-observed"`，标明平台公开数还是本机库内已见上榜数）。
4. **CDP 回环端点约束**：`cdpEndpoint` 仅接受主机为 `127.0.0.1` 或 `localhost`、端口在 `1..65535` 的回环地址；非回环地址在发起任何套接字连接前直接以 `invalid-endpoint` 拒绝。
5. **三层统一 `kebab-case` 枚举约束**：
   - 通道能力声明（`CapabilitySupport`）：`"full" | "partial" | "cdp-only" | "auth-cdp-only" | "app-only-skipped" | "platform-chapter-centric" | "unsupported"`；
   - 运行子项状态（`ItemStatus`）：`"ok" | "partial" | "skipped" | "failed" | "cancelled"`（降级路径通过 `degradedFrom: "direct"` 记录，不设第五种成功态）；
   - 子项跳过或失败原因码（`ReasonCode`）：统一 `kebab-case`，限 `"cdp-unavailable" | "auth-required" | "auth-expired" | "captcha-timeout" | "circuit-open" | "app-only-skipped" | "platform-chapter-centric" | "schema-drift" | "rate-limited" | "proxy-unsupported" | "network-error" | "budget-exceeded" | "source-revoked"`。

## 输出与可观察行为

### 开放数据源注册表、身份归属与声明式指标

1. **数据源注册、两层冲突裁决与同主重装。** `RadarSourceRegistry` 校验并登记 `RadarSourceProvider`，在 `radar_platforms` 与 `radar_boards` 中同步其能力矩阵、`MetricDescriptor[]` 与 `RadarBoardDescriptor[]`，同时记录绑定所有者插件 ID 与激活代次：
   - 相同贡献 ID 由插件宿主按 `duplicate-contribution` 拒绝；两个不同贡献声明同一 `platform` 时，两条冲突贡献均不生效并记诊断 `radar.source-conflict`（运行期迟到发现的平台冲突立即冻结该平台新采集并明示冲突双方）；直接向注册表重复注册活动 `platform` 返回 `duplicate-platform`；
   - 同一所有者插件停用、升级后重新启用同一 `platform` 时无缝续读既有历史快照与配置；**不同所有者插件尝试接管已有历史数据的 `platform` ID 时被拒绝并返回 `platform-owner-mismatch`**，严禁异主插件静默覆写或继承原平台历史；
   - 激活前清单中的 `boards` 为稳定基础目录，激活后拉取的动态子分类（如番茄分类表）作为带版本号的目录补充写入；提供方实际返回能力与声明冲突时记诊断 `radar.capability-mismatch`，不静默改写既有榜单口径。
2. **数据源撤回、在途收口与独立文字快照。** 提供方插件入口停止时，立即中止该平台所有在途采集请求（未结子项以 `skipped`、`reasonCode: "source-revoked"` 收口，不发布半截切片）并从活动注册表撤回，此后新采集请求返回 `platform-unavailable`；入库时已同步保存平台显示名、榜单名及每个 `MetricDescriptor` 的可读文字与单位字面快照，源停用或卸载后，历史切片、统计与看板无需加载原插件代码即可完整渲染，不退化为裸翻译键。
3. **零专属硬编码列、作品扩展档案与曾用名追踪。** `radar_works` 废除五站硬编码专属指标列，统一以 `primary_metric_key`、`primary_metric_value` 与 `metrics_json` 承载任意平台的最新公开指标，并完整维护 `first_published_at`、`vip_start_chapter`、`honor_badges_json`、`platform_author_id`、`author_tier`、`author_work_count`（含口径标记）与个人盯盘标记 `is_starred`（布尔，缺省 `0`）：
   - 同一 `work_uid` 观测到书名变更时，自动将旧书名与观测时点追加至 `former_titles_json`（去重保序，上限 20 条）；
   - Mode A/B 写入真实 `platformWorkId` 时，仅当同平台下存在 `(normTitle, authorNorm)` 均非空且**唯一精确无歧义匹配**的 `manual_*` 临时记录时才在同事务内归并其历史引用（并保留归并记录供人工撤销）；存在重名碰撞、空作者或歧义时保持 `pending-claim` 待人工确认认领。

### 三模采集路由、限速、代理与收窄导入

4. **三模受控选路与子项终态结算。** 调度器采集榜单或详情时严格按能力矩阵与授权选路：
   - 目标项 `direct` 为 `full`（或为 `partial` 且请求未设 `requireFullMetrics: true`）时走 `DirectHttpAdapter`；若 `direct` 为 `partial` 且请求要求补全动态指标，在 `allowCdp: true` 且 CDP 可用时补跑 Mode B，**补采失败时仍保留并发布 Mode A 已取得的可用名次与元数据切片（状态记 `partial` 并列明未满足字段），绝不丢弃已得名次**；
   - 目标项原生声明为 `cdp-only` / `auth-cdp-only` 时直接走 Mode B（不标记 `degradedFrom: "direct"`）；仅当 `direct` 遭遇 HTTP `202/403` 挑战壳或 `schema-drift` 而自动切 Mode B 成功时，才标记 `modeUsed: "cdp"` 与 `degradedFrom: "direct"`；
   - 网络瞬断与 `502/503/504` 至多执行 2 次指数退避；命中站点 `429` 或显式限流时按站点要求停止或延后，**严禁改换另一通道继续加压**；
   - 当 CDP 未就绪、该站本批已触发熔断，或当前为后台定时/无人值守模式（`unattended: true` 或 `allowCdp: false`）时，不开窗、不抢焦点，立即将该子项结算为 `skipped`（附具体 `ReasonCode`），同批其余平台照常执行入库；Mode C 永不作为网络失败后的自动执行分支。
5. **每域名礼貌限速、代理一致性与秒级中止。** 同一平台域名下的请求按单通道限速队列发出（缺省间隔 `800ms–1500ms` 带抖动，测试可注入时钟与零延迟）；所有 `ProviderContext.http` 请求遵循 `nbook.network` 当前生效的代理选路——当 `node:tls` 等特殊传输不支持用户所选自定义代理类型时，显式以 `proxy-unsupported` 失败，**绝不暗自绕过代理直连目标站点**（Mode B 浏览器进程自身的网络出口与宿主出口在状态浮层中分开说明）。`AbortSignal` 触发时排队请求在 `100ms` 内以 `cancelled` 离队，已原子发布的切片保持完整。
6. **结构漂移分级门禁。** 每次榜单页面提取完成后，结合该榜 `RadarBoardDescriptor` 校验：
   - 有效条目数为 `0`（除非源站响应显式标明该分类当前为空榜）、有效条目数 `< minExpectedItems`（或分页中途异常截断且未达预期最小深度），或 `requiredFields` 中任一核心字段非空完整率 `< 0.5` 时，一律判为 `schema-drift`；
   - `optionalFields`（如七猫 Mode A 直连前 20 名缺失动态热度值）全空时按 `partial` 合法发布名次切片，不误触发 `schema-drift`；
   - 判定为 `schema-drift` 的结果写入 `radar_run_items` 与运行时诊断，**严禁覆盖当日已有的有效榜单切片**。
7. **带入库前预览确认的确定性快照导入（Mode C）。** 收窄为三种确定性输入格式：① 标准 JSON 快照（含兼容 JSON）；② `# {平台} · {榜单名}` 结构化 Markdown / TSV 表格；③ 通用单行/多行标准三元组（名次 + 《书名》 + 作者/指标）行提取。普通小说正文文本粘贴至该入口时明确以 `not-a-board-snapshot` 拒绝并提示分流，不误识别为榜单或授权章节：
   - 导入强制分「预演（`previewManualSnapshot`）→ 确认写入（`commitManualSnapshot`）」两步：预演先要求指定平台、榜单、频道、观测日期/时区与覆盖深度（完整榜 `full_board` 或局部节选 `manual_excerpt`），返回解析出的有效行、重复行、拒绝行及原因、数值单位换算结果与作品匹配预览，确认前零写库；
   - 仅含部分条目的手动粘贴（如 30 名榜单只粘了 7 行有效书目）以 `coverageKind: "manual_excerpt"` 独立存储展示，**绝不替换或冲掉当日正式完整榜单切片**，也不触发其余未粘贴书目的掉榜判定；重复导入同一内容幂等去重不叠加。

### 零原生依赖反爬字体解码

8. **番茄 WOFF1 轮廓哈希解码与双书含署名交叉自检。** 番茄提供方遇到含私用区码点（`U+E000..U+F8FF`）的响应时：
   - 优先按同源 `.woff`（WOFF 1.0）字节流的 SHA-256 查询内存与 `<StateRoot>/radar/fonts/<sha256>.json` 已验证缓存；
   - 未命中缓存时，以内置 `node:zlib` 解压 WOFF1 `cmap` 与 `CFF ` 表，按归一化 CFF Type 2 轮廓指纹匹配内置思源黑体指纹表，并抽取**本批至少 2 本独立上榜作品**请求明文详情接口，同时核对解码后的**书名与作者署名** 100% 一致后，才将映射表标为已验证持久化至 `fonts/<sha256>.json`（可核对明文锚点不足 2 本时仅作单次待验证内存结果，不写持久缓存）；
   - 任何未命中轮廓或交叉自检不一致的码点严禁猜测汉字：优先回退明文详情接口补全作品字段，章节正文存在未解私用区码点时拒绝作为完整正文入语料库并记诊断 `radar.font-unmapped`。
9. **起点 TTF 数字字体解码。** 起点 PC 书库提供方仅从 `qdfepccdn.qidian.com` HTTPS 白名单拉取体积 `≤ 2 MiB` 的 `qd_anti_spider/*.ttf`，解析 TrueType `cmap`（Format 4 / 12，展开码点硬上限 `70,000`）与 `post` v2.0 字形名（仅认 `zero..nine` 与 `period`）还原精确字数；字体超限、畸形或码点缺失时字数字段置 `null` 并尝试移动端详情兜底，绝不残留西夏文或私用区乱码。

### 无痛 Chrome CDP 会话管理、任务投影与单站熔断

10. **双轨端口分离、首次附着归属确认与独立持久化 Profile。** `CdpBrowserManager` 管理浏览器会话时严格分离“附着已有端口”与“托管拉起专用实例”两条轨道：
    - **附着已有调试端口**：探测用户显式配置的回环端口 `/json/version`，**首次连接新目标浏览器实例时必须向用户展示浏览器标识与将访问的站点列表并经用户确认归属**后才建立复用记录（归属未确认时转走专用实例或取消），附着期间绝不重启浏览器或关闭用户既有标签页；
    - **托管拉起专用实例**：使用独立 `--user-data-dir=<StateRoot>/radar/chrome-profile`（目录权限 `0700`）、`--remote-debugging-address=127.0.0.1` 与 **`--remote-debugging-port=0`** 启动本机 Chrome / Edge / Chromium，直接读取 Chromium 在 `<chrome-profile>/DevToolsActivePort` 写出的动态随机回环端口与 WebSocket 路径并核验进程树归属，**100% 避免固定 `9222` 端口与其他开发/MCP 工具冲突**；
    - 状态查询将「CDP 端口连接就绪」「目标站点已登录」「当前账号拥有目标内容阅读权限」「当前命中人机验证」作为四项独立状态返回，不把“端口已连上”等同于“已登录或已购买”。
11. **应用级 `TaskProvider` 行投影、验证码协同与同批单站熔断。**
    - `nbook.radar` 服务端通过 [`workbench/background-tasks.md`](../workbench/background-tasks.md) 的 **`tasksKey.provide(TaskProvider)`**（而非无等待态的 `tasks.start`）提供应用级采集任务行（`owner: { kind: "app" }`，`kind: "collect"`，`stoppable: true`）：采集中状态为 `running`；部分完成结束时在摘要进展中明确标明“部分完成（成功 M / 跳过 K）”，挂载 `open: { command: "nbook.radar.open-run-status", args: { runId } }` 供用户一键回看板状态浮层查看分项原因并仅重试失败项；
    - 有人值守会话下后台标签页（`Target.createTarget({ url, background: true })`）命中人机验证时，采集器停止自动刷新、激活该标签页，将该 `ProvidedRow` 状态切换为 **`state: "waiting"`**（`open` 指向唤起验证窗口与继续采集命令），且**等待期间不阻塞同批次其他平台的采集与 SQLite 入库**；验证解除后自动续采，超过等待上限（缺省 `120s`）关闭该后台标签页并以 `captcha-timeout` 结算；
    - **同批次单站熔断器（Circuit Breaker）**：同一 `RadarRun` 内单个平台一旦发生 **1 次** `captcha-timeout` 或 `auth-expired`，立即开启该站本批熔断，将该平台在本批次内剩余尚未执行的全部 `cdp-only` / `auth-cdp-only` 子项直接短路结算为 `skipped`（`reasonCode: "circuit-open"`），绝不连续多次切前台抢焦点或重复挂起多个 `120s`。

### 五平台分期榜单口径清单、整榜切片原子发布与无模型定时直采

12. **Phase 1A 内置双主力平台与核定榜单清单。**
    - **番茄小说（`fanqie`）**：
      - Mode A 直连：男/女频阅读榜（`boardKind: "rank"`）、男/女频新书榜（`boardKind: "new_rank"`），均标注 `perGenreCap: 30`、记录当次 `rankVersion` 与各分类实际覆盖深度，绑定主指标 `read_count`（`temporalKind: "rolling_gauge"`），另登记书籍详情与分卷目录；
      - Mode B（`cdp-only`）：男/女频「连载中 · ≤30 万字最热书库」（`boardKind: "library_new"`）；Web 段评能力固定声明为 `app-only-skipped`。
    - **起点中文网（`qidian`）**：统一核定移动端与 PC 端榜单映射与口径边界——
      - Mode A（`m.qidian.com` SSR）：登记 **8 个核心排行子榜**——月票榜 `yuepiao`（绑定 `monthly_tickets`，`temporalKind: "periodic_monthly"`，`Asia/Shanghai` 每月 1 日 00:00 重置）、畅销榜 `hotsales`（移动端 SSR 为纯名次榜 `primaryMetricKey: null`）、阅读指数榜 `readindex`、书友粉丝榜 `newfans`、推荐榜 `rec`（绑定对应推荐票口径组）、签约新书榜 `sign`（`boardKind: "new_rank"`）、公众新书榜 `newbook`（`boardKind: "new_rank"`）、新人新书榜 `newauthor`（`boardKind: "rookie_author_rank"`）；移动端导航第 9 项更新榜 `update` 属于实时更新流而非热度排行，单独标为可选更新流目录、默认不混入热度排行榜聚合；书籍详情、分卷目录与免费章正文/作话走 Mode A；
      - Mode B（PC 端 + TTF 字数解码）：完本榜 `fin`（`finished_rank`）、PC 独立新人签约新书榜（显式记录端别与移动合并 `sign` 榜的关联别名，防止多榜重合双计）、收藏榜 `collect`（绑定 `favorites`，`rolling_gauge`）、以及「连载中 · 3 日内更新 · ≤30 万字人气书库」（`library_new`）；已购 VIP 章节正文与「本章说」段评/章评/书评走带用户登录态的 Mode B（`auth-cdp-only`）。
13. **Phase 1B 内置三扩展平台与核定榜单清单。**
    - **晋江文学城（`jjwxc`）**：Mode A（`topten.php` `gb18030` 解码）冻结分频×榜期清单，登记收入金榜、月榜（`periodic_monthly`）、季度榜（`quarterly_reset`）、完结金榜、新手金榜（`rookie_author_rank`）与千字金榜（金榜名次按 `rank_only` 或站方公开积分指标绑定，严禁反推作者收入）；书籍详情与目录优先走 `app-cdn.jjwxc.net` UTF-8 JSON（回退 `onebook.php`），声明指标 `favorites`、`nutrition_count`、`platform_score_pts` 及声明式比率 `nutrition_per_fav`（`nutrition_count / favorites`）；免费正文、`.readsmall` 作话、按章盖楼章评与作品长短评走 Mode A/B，段评声明为 `platform-chapter-centric`。
    - **七猫中文网（`qimao`）**：Mode A（`node:tls` 展开 `obs-fold` 折行响应头）直连男/女频大热榜（日榜、月榜分独立 `boardId` 系列）、新书榜、完结榜、收藏榜前 20 名（`partial` 纯名次，可选热度缺失不触发漂移）以及「3 日内更新 · ≤30 万字 · 连载中点击书库」（`library_new`，与大热榜分列）；Mode B 补采排行榜精确动态热度 `popularity_heat`（`rolling_gauge`）与 20 名后翻页深度、免费章正文及可见精选书评；Web 深层段评固定声明为 `app-only-skipped`。
    - **刺猬猫（`ciweimao`）**：统一核定 `rank-index` 口径——Mode A 直连登记 **8 个独立原生单项榜**（月票榜［`periodic_monthly`］、畅销订阅榜、点击榜、收藏榜、推荐榜、新书榜、吐槽榜、刀片榜；站方页面同屏聚合块按独立 `board_slug` 去重拆出，不虚凑第九榜；各榜绑定各自独立 `metricGroup`，单榜默认容量 Top 10）及 `/book/{id}` 详情与书评区首页；Mode B（`auth-cdp-only`）采集阅读页正文、`.author_say` 作话与高密度段落间帖吐槽 `tsukkomi`。
14. **整榜版本切片（`BoardSlice`）原子发布、深浅覆盖保护与历史元数据防回填。**
    - 榜单采集严禁按单书主键逐行覆盖拼榜：每次子榜抓取先在写事务内校验分页无重复、无缺页断档、无循环游标、跨页未换榜期且满足 `minExpectedItems`，校验通过后生成全局唯一 `sliceId` **一次性原子发布整份切片**，并将该 `(snapshot_date, board_id, sub_genre_key)` 的当前有效切片指针切换至新 `sliceId`；
    - 同日重采发布新的完整切片后，旧切片转为 `superseded`（保留供运行审计与已引用报告回放），此前在榜但本次落榜的旧成员随切片切换自然退出当前有效榜，绝不残留产生“同日多出一本书”或“两个并列第 3 名”；
    - 失败、取消、缺页残榜或 Mode C `manual_excerpt` 节选绝不替换已有完整有效切片：实时采集里，残缺结果不顶掉当日已有的完整榜或条目更多、覆盖更深的榜；完整结果只在请求深度（`plannedDepth`）低于既有完整榜的八成时不生效。不生效的切片照常落库留痕、记为 `superseded`，运行项记 `partial` 与原因码 `kept-fuller-slice`。手工导入总是生效。实时采集（直连与 CDP）只能记在今天，重试不带原运行日期；当同日或跨日两次采集覆盖深度不同（如昨日 Mode B 覆盖 `coveredDepth: 50`，今日仅 Mode A 直连覆盖 `coveredDepth: 20`）时，两份切片各自精确记录 `coveredDepth`；名次完整但动态热度缺失的 `partial` 切片发布真实名次，**严禁拿昨日或早先的旧热度数值静默填补今日切片的热度列**（仅在同一 `snapshotDate` 与同一 `sourcePeriodKey` 内经 Mode B 补采核对同书同榜后，方可发布带补采时点的新切片）；
    - 每条切片成员记录同步冻结**采集当时的书名、作者名、原生主/子分类、标签、连载状态与字数快照**，历史榜单回放与历史题材统计一律读取切片冻结快照，严禁拿今日 `radar_works` 最新主表倒填改写历史切片；跨午夜运行的批次按每份榜单自身的实际观测基准时刻归入对应 `snapshotDate`，跨越源站 `sourcePeriodKey` 重置瞬间的跨期混合分页拒绝发布。
15. **无模型确定性定时直采与可选 AI 简报物理拆离。**
    - 定时积累时序快照**不依赖** `bots.schedule` 向会话发消息再指望大模型恰好调对 `radar_collect`：`nbook.radar` 服务端内置轻量非模型周期直采计划执行器（用户显式开启并确认公开榜范围、时刻与时区后生效），在应用服务运行期间到点直接触发确定性 Mode A 公开榜采集（默认 `unattended: true, allowCdp: false`），**全程零模型调用**，不受 Bot 会话正忙、上下文压缩或模型费用上限阻碍；
    - 每次周期触发按 `(scheduleId, plannedAt, targetBoardsHash)` 幂等去重，分别记录 `plannedAt`、`startedAt`、`observedAt`、`publishedAt` 四个时间戳；机器休眠多日后唤醒、重复唤醒或跨午夜恢复时，**至多补采一份当前真实观测时刻（`observedAt`）对应的当日切片**，错过的历史日历日保持真实缺口，**严禁将今日采集结果伪造回填至昨日或更早的 `snapshotDate`**；
    - 常驻扫榜 Bot 的周期简报任务（见 [`bots/schedule.md`](../bots/schedule.md)）只读取已结算发布的 `BoardSlice` 数据生成分析文字；若用户未开启确定性定时直采而仅排了 Bot 聊天提醒，界面明确标识其为“对话提醒（非保证日更快照）”。
16. **SQLite 增量空间回收、分项真实计量与盯盘保护清理预演。**
    - `radar.sqlite` 在首次初始化空库的首个事务中固定设置 **`PRAGMA auto_vacuum = INCREMENTAL;`**（后续连接启用 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;`），日常删除过期数据后以有界 `PRAGMA incremental_vacuum(pages)` 分批回收空闲页，避免全库重写 `VACUUM` 造成双倍磁盘占用与长时锁阻塞；
    - 存储状态接口分项返回真实磁盘字节数：榜单切片历史、章节正文与段落索引、脱敏评论样本、`exports/` 已导出语料包、`chrome-profile/` 专用浏览器目录与 `fonts/` 字体缓存；
    - 清理采用「只读预演 → 用户确认 → 分批删除」两阶段：榜单轻量摘要长留，可按策略清理超期非盯盘书明细或重型章节正文缓存；**`is_starred = 1`（个人盯盘池）作品与被研究手记显式锁定的切片豁免自动过期清理**，且自动/一键数据库清理**绝不默认删除用户已导出的 `exports/` 语料包、`chrome-profile/` 登录资料或 `salt.key`**；预演如实列出受影响的历史切片引用与预计释放字节；检测到可用磁盘空间低于安全阈值（缺省 `256 MiB`）时自动拒绝新的章节深采与语料包导出，优先保障既有快照只读可用。

## 状态与转换

1. **采集批次（`RadarRun`）与子项状态机**：
   - 批次态：`running` → `succeeded`（全部计划项为 `ok`）| `partial`（至少一项 `ok` 或 `partial`，其余含 `partial` / `skipped` / `failed`）| `failed`（0 项产出有效切片，并区分“全部因前置条件跳过 `all-skipped`”与“执行出错”）| `cancelled`（收到中止信号提前收口，已原子发布的子榜切片保留）| `interrupted`（服务端进程崩溃或重启恢复时，启动扫描将残留的 `running` 批次统一结算为 `interrupted`，任何迟到残留任务不得再向库内发布切片）。
   - 单站熔断态：`closed`（正常）→ 同批该站首次出现 `captcha-timeout` 或 `auth-expired` → `open`（本批该站后续 CDP 子项立即结算为 `skipped` + `circuit-open`，不影响其他平台与下一批次）。
2. **榜单切片（`BoardSlice`）状态转换**：
   - `staging`（事务内校验分页与漂移门禁）→ `active`（校验通过，成为该日该榜当前有效切片；同日同榜此前 `active` 的切片原子转为 `superseded`）；Mode C 局部粘贴直接记为独立的 `excerpt_only`，不改变同日 `active` 完整切片。
3. **时序与寿命（交互合同）**：
   - **空库只读零副作用**：`<StateRoot>/radar/radar.sqlite` 尚未创建时，一切只读查询（状态、目录、看板打开、只读 Agent 工具）直接返回空库未初始化视图，不创建数据库文件、不获取写锁、不启动 Chrome。
   - **单写者互斥**：首次写操作（采集、手动导入确认、星标修改、清理）按需建库并持有 `radar.lock`；另一进程正持有写锁时立即返回 `database-locked`（读查询在 WAL 下不受影响，不丢既有可读结果）。
   - **启动零阻塞与停止收口**：`nbook.radar` 服务端入口激活时不联网、不拉起 Chrome、不阻塞宿主启动门禁；入口或宿主停止时立即 abort 所有在途批次与 `TaskProvider` 停止信号，关闭本进程创建的后台采集标签页，关闭 SQLite 连接并释放 `radar.lock`。

## 副作用与数据

- **状态根物理落点**：全部文件严格收敛于 `<StateRoot>/radar/`：
  - `radar.lock`：`@notnotype/nb-flock` 进程级独占写锁（保留 inode，释放不删文件）；
  - `radar.sqlite`（及 `-wal`、`-shm`）：schema 版本由 `PRAGMA user_version` 管理（版本 `1`，首事务固定 `PRAGMA auto_vacuum = INCREMENTAL`；遇到高于当前代码支持的 `user_version` 时保持 fail-closed 只读拒绝改写）；
  - `fonts/<sha256>.json`：经双书含署名交叉校验通过的反爬字体映射缓存（单文件上限 `64 KiB`，LRU 最多保留 `32` 份）；
  - `chrome-profile/`：独立持久化扫榜浏览器用户目录（权限 `0700`，仅在拉起专用 Chrome 时创建，`DevToolsActivePort` 由此目录读取）。
- **后台任务提供方与运行时诊断**：经 `tasksKey.provide` 向后台任务清单投影应用级在跑/等待/刚结束运行行（内存态，不重复发明持久任务中心）；结构漂移、字体未映射、数据源冲突、能力失配与熔断均经 `diagnosticsKey` 记录脱敏结构化英文诊断。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `duplicate-platform` | 注册的 `platform` ID 已被另一个活动提供方占用 | 更换唯一平台 ID 或停用冲突插件 |
| 2 | `platform-owner-mismatch` | 另一插件尝试复用已有历史数据但归属不同插件的 `platform` ID | 使用插件自有新 `platform` ID，或由用户显式清理原源数据 |
| 3 | `platform-unavailable` | 请求的 `platform` 未注册或所属插件已停用（历史只读不受限） | 查询数据源状态确认已启用平台，或到插件管理重新启用该源 |
| 4 | `invalid-endpoint` | 配置的 CDP 地址不是 `127.0.0.1` / `localhost` 回环地址或端口越界 | 修正为本机回环地址与 `1..65535` 合法端口 |
| 5 | `cdp-unconfirmed-target` | 首次附着外部已开启调试端口的浏览器，尚未经用户确认实例归属 | 在看板通道浮层确认复用该浏览器，或改用专用扫榜 Chrome |
| 6 | `cdp-unavailable` | 目标项必须走 CDP，但无已确认调试端口且未找到/未允许拉起浏览器 | 开启本机 Chrome 调试或允许拉起专用扫榜 Chrome 后重试 |
| 7 | `auth-required` | 目标榜单或页面需要站点登录态（或登录 Cookie 已失效 `auth-expired`） | 点击打开扫榜专用 Chrome 完成站点登录后重试失败项 |
| 8 | `captcha-timeout` | 有人值守等待人工完成人机验证超时（或无人值守 `0s` 跳过） | 在专用 Chrome 窗口完成验证后单点重试该平台 |
| 9 | `proxy-unsupported` | 当前特殊传输层不支持 `nbook.network` 所选的自定义代理协议 | 切换为兼容代理配置或改走 Mode B 浏览器通道（不暗转直连） |
| 10 | `schema-drift` | 站点改版、缺页或返回空壳，未达 `minExpectedItems` 或必选字段完整率 `< 0.5` | 当日既有完整有效切片保留；切换 Mode B 或用 Mode C 快照导入兜底 |
| 11 | `invalid-snapshot` | Mode C 导入格式无法解析、0 条有效书目或误贴了普通小说正文（`not-a-board-snapshot`） | 在导入预览表核对榜单格式，小说正文改走写作或样章入口 |
| 12 | `database-locked` | 另一进程正持有 `radar.lock` 执行写入 | 既有快照仍可只读浏览，等待并发写任务完成后重试 |
| 13 | `unsupported-db-version` | `radar.sqlite` 的 `user_version` 高于当前代码支持版本 | 升级 NeuroBook 版本；旧版保持 fail-closed 不改写数据库 |
| 14 | `insufficient-disk` | 状态根所在磁盘可用空间低于安全下限 | 执行存储清理预演释放空间后再发起采集 |

**三层状态与界面恢复动作映射约束**：能力声明为 `app-only-skipped` / `platform-chapter-centric` / `unsupported` 的子项属于平台客观形态边界，界面只展示诚实原因说明，**严禁渲染无效的「重试」或「去登录」按钮**；`auth-required` / `auth-expired` 引导「打开专用 Chrome 登录」；`captcha-timeout` / `circuit-open` 引导「人工验证后重试该站」；`network-error` / `rate-limited` 支持延后单点重试。

## 边界与兼容

- **公开接口**：
  - 外部插件 SDK：`@notnotype/nb-plugin-sdk/radar`（`RADAR_SOURCES_POINT`、`radarSource`、`MetricDescriptor`、`RadarBoardDescriptor`、`PlatformCapabilities`、`RadarSourceProvider`、`ProviderContext`、`RadarFetchOutcome`）；
  - 工作区内部领域包：`@notnotype/nb-radar/contracts`（纯 TypeBox Schema 与前后端共享 DTO）、`@notnotype/nb-radar`（注册表、三模适配器、WOFF1/TTF 解码器、切片协调器）、`@notnotype/nb-radar/bun-sqlite`（`openRadarStore`）；
  - 内置插件：`nbook.radar` 的贡献点 `radar.sources` 与远程服务合同 `nbook.radar/radar`（版本 1，`provider: "server"`，`callers: ["browser"]`）。
- **信任边界**：一切外部站点响应（HTML、SSR JSON、字体二进制）与用户粘贴文本均视为不可信输入——禁止任何动态代码求值（含禁止任意公式脚本语言），HTML 提取彻底剥离标签与脚本节点，WOFF1/TTF 解析对表偏移、解压体积与 `cmap` 展开条数执行硬上限熔断，重定向严格校验平台域名白名单。
- **P2 演进预留锚点**：作品与切片存储层预留带明确出处的轻量阶段事件记录口（观测时点、事件种类如首次见于新榜/首次见于主榜/首次出现 VIP 章、来源切片 ID），供后续满观察窗后构建榜间迁移事实队列，现阶段不合成虚构转化漏斗。

## 验收与 Smoke

1. **异构第六源经公开 SDK 打包接入、冲突裁决、同主重装与停源回读。** 按外部插件规范仅导入 `@notnotype/nb-plugin-sdk/radar` 构建第六数据源插件（同时声明两个榜单、一个 `higherIsBetter: false` 倒序指标、一个 `primaryMetricKey: null` 纯名次榜、一项 `lower_bound` 估计指标与 `percentScale` 百分比指标、一组枚举等级标签、一项 `derivedRatio` 派生效率列、一次可选字段缺失及分页 `budget-exceeded` 中止）：
   - 首次启用采集成功写入切片与可读文字快照；另一插件声明同一 `platform` 触发 `radar.source-conflict`（或异主复用历史 ID 被 `platform-owner-mismatch` 拒绝）；
   - 原插件停用期间在途请求以 `source-revoked` 收口，停源后不加载原插件代码仍能完整回读其历史榜单、文字标签、单位与派生比率；原插件升级重新启用后无缝续读历史。
2. **三模路由、部分完成、单站验证码熔断、跨站并行与崩溃重启收口。** 构造一批同时采集三站的任务：站 A（七猫模式）直连仅返回前 20 名无热度，合法发布 `partial` 名次切片且不填旧热度；站 B 第 1 个 CDP 榜命中人机验证，`TaskProvider` 行变为 `state: "waiting"`（带 `open` 命令），此时站 C 照常并发完成入库不受阻塞；站 B 等待超时触发 `captcha-timeout` 后，同批站 B 剩余 3 个 CDP 榜立即以 `circuit-open` 熔断跳过不再弹窗；模拟服务重启恢复后，任何未结残留 `running` 批次被结算为 `interrupted` 且迟到结果无法再发布切片。
3. **零原生依赖双字体解码与双书含署名交叉自检。** 使用真实结构的番茄 WOFF1 CFF 子集字体样本与起点 `cmap + post v2.0` TTF 样本离线测试：仅 1 本明文锚点时不写入持久字体缓存，2 本独立作品同时核对书名与作者署名 100% 一致后才落盘 `fonts/<sha256>.json` 并还原 PUA 文本；构造未知字形且明文兜底不可用时拒绝将私用区乱码写入 `radar_works.title` 并记 `radar.font-unmapped`。
4. **整榜版本切片原子替换、深浅覆盖保护、曾用名追踪与 Mode C 节选隔离。**
   - 同日先发布含 `甲、乙、丙` 的完整切片，再重采发布含 `甲、乙、丁` 的完整切片：查询当日有效榜精确为 3 本（`甲、乙、丁`），旧 `丙` 自然退出不残留，且历史审计仍可回查首版切片；
   - 次日 `甲` 改名为 `甲·新名`：查询今日榜显示新名且 `former_titles_json` 记录旧名，回查昨日切片仍忠实显示昨日原书名 `甲`；
   - 用 Mode C 粘贴 10 行文本（7 行有效、3 行格式错误，另试贴一段小说正文被 `not-a-board-snapshot` 拒绝）：预览表准确列出 7 有效 / 3 拒绝，确认作为 `manual_excerpt` 入库后独立可查，当日既有 Top 30 完整好榜未被覆盖。
5. **物理隔离与空库只读零写盘校验。** 在全新空状态根下执行全部只读查询与看板首开探测，断言 `<StateRoot>/radar/radar.sqlite` 未被创建、未拉起浏览器；随后执行完整采集、导入与查询，断言工作区与样例作品 `.nbook/` 目录零文件新增或改动。
6. **无模型确定性定时直采与休眠多日防伪补。** 在未配置任何大模型凭据、或常驻 Bot 会话正处于繁忙/费用守卫暂停的状态下，推进注入时钟触发已授权公开榜定时直采：采集照常无模型独立完成并发布切片；将时钟一次性跳过 3 个日历日模拟电脑休眠唤醒，断言最多仅补采唤醒当日的 1 份真实观测切片，中间休眠的 3 天保持真实历史缺口、零伪造回填。
7. **托管 Chrome 动态 `0` 端口防冲突、增量空间回收与盯盘保护清理预演。** 先在测试回环上占住 `9222` 端口，验证托管模式以 `--remote-debugging-port=0` 经 `DevToolsActivePort` 零冲突拉起专用实例；核验新建 `radar.sqlite` 的 `PRAGMA auto_vacuum` 返回 `2`（`INCREMENTAL`）；将某作品标为 `is_starred = 1` 并创建一份 `exports/` 语料包后执行过期清理预演与确认清理，断言盯盘作品、`exports/` 目录与 `salt.key` 完整保留且空闲页经增量回收释放。

Smoke：`bun run --cwd packages/nb-radar test` 与 `packages/neuro-book/src/plugins/radar/radar.test.ts`。

## 实现合同

- 公开入口：外部插件 SDK 子路径 `@notnotype/nb-plugin-sdk/radar`（`RADAR_SOURCES_POINT`、`radarSource`、`MetricDescriptor`、`RadarBoardDescriptor`、`PlatformCapabilities`、`RadarSourceProvider`、`ProviderContext`、`RadarFetchOutcome`）；领域包 `@notnotype/nb-radar/contracts`、`@notnotype/nb-radar`（`RadarSourceRegistry`、`RadarCoordinator`、`RadarDirectScheduler`、`CdpBrowserManager`、`DirectHttpClient` 及五站内置提供方）、`@notnotype/nb-radar/bun-sqlite`（`openRadarStore`）；内置插件 `nbook.radar` 的贡献点 `radar.sources` 与远程合同 `nbook.radar/radar`（版本 1）。
- 依赖方向：`@notnotype/nb-radar/contracts` 仅依赖 `typebox`；`@notnotype/nb-radar` 主入口不直接依赖 `bun:sqlite` 或 `@notnotype/nb-flock`；`@notnotype/nb-radar/bun-sqlite` 封装 SQLite WAL 与 `nb-flock` 单写者锁；内置插件 `nbook.radar` 只声明 `server` 与 `browser` 入口，依赖宿主状态根、时钟、网络出口、诊断、设置与 `nbook.tasks`，不声明 `project` 入口且不读写任何作品 `.nbook/`。
- 内部不变量：
  - 空库冷启动期间所有只读查询均零写盘、不建 `radar.sqlite`、不持锁、不拉起浏览器；首次建库固定在首个事务内开启 `PRAGMA auto_vacuum = INCREMENTAL`。
  - 榜单快照一律以校验通过的完整 `BoardSlice` 为单位在单事务内原子发布并切换当日有效指针，同时冻结当次书名、作者、分类、标签、字数与状态快照；失败、缺页或 `manual_excerpt` 节选不覆盖既有完整有效切片，缺失热度不拿旧切片数值静默回填。
  - 数据源注册入库时同步持久化平台、榜单与指标的字面量文字及单位快照，并绑定 `ownerPluginId` 与代次；异主插件冒用既有 `platform` 被拒绝，原插件停用后在途请求以 `source-revoked` 收口且历史快照零代码依赖可读。
  - 托管 Chrome 固定通过 `--remote-debugging-port=0` 与 `<chrome-profile>/DevToolsActivePort` 动态取回环端口，外部已有端口首次连接必须经用户归属确认；同一 `RadarRun` 内单站首次出现 `captcha-timeout` 或 `auth-expired` 立即开启本批单站熔断，无人值守会话遇验证以 `0s` 立即跳过不开窗。
  - 反爬字体持久缓存 `fonts/<sha256>.json` 必须经同一批次至少 2 本独立作品同时核对书名与作者署名一致后才落盘，未解私用区码点绝不猜字入库。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）；双顾问实装前全链路审查（P0/P1 与四项减法）由开发者于 2026-12-26 拍板全量采纳
- 实现入口：[`contracts/index.ts`](../../../packages/nb-radar/src/contracts/index.ts)、[`index.ts`](../../../packages/nb-radar/src/index.ts)、[`coordinator.ts`](../../../packages/nb-radar/src/coordinator.ts)、[`scheduler.ts`](../../../packages/nb-radar/src/scheduler.ts)、[`cdp/client.ts`](../../../packages/nb-radar/src/cdp/client.ts)、[`http/client.ts`](../../../packages/nb-radar/src/http/client.ts)、[`bun-sqlite/index.ts`](../../../packages/nb-radar/src/bun-sqlite/index.ts)、[`fanqie.ts`](../../../packages/nb-radar/src/providers/fanqie.ts)、[`qidian.ts`](../../../packages/nb-radar/src/providers/qidian.ts)、[`jjwxc/provider.ts`](../../../packages/nb-radar/src/providers/jjwxc/provider.ts)、[`qimao/provider.ts`](../../../packages/nb-radar/src/providers/qimao/provider.ts)、[`ciweimao/provider.ts`](../../../packages/nb-radar/src/providers/ciweimao/provider.ts)、[`sdk/radar.ts`](../../../packages/neuro-book/src/sdk/radar.ts)、[`plugins/radar/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/radar/backend/plugin.ts)。
- 合同测试：[`v2-acceptance.test.ts`](../../../packages/nb-radar/src/v2-acceptance.test.ts)、[`fonts.test.ts`](../../../packages/nb-radar/src/fonts/fonts.test.ts)、[`http-and-cdp.test.ts`](../../../packages/nb-radar/src/http/http-and-cdp.test.ts)、[`corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)、[`jjwxc.test.ts`](../../../packages/nb-radar/src/providers/jjwxc/jjwxc.test.ts)、[`qimao.test.ts`](../../../packages/nb-radar/src/providers/qimao/qimao.test.ts)、[`ciweimao.test.ts`](../../../packages/nb-radar/src/providers/ciweimao/ciweimao.test.ts)、[`surface.test.ts`](../../../packages/neuro-book/src/sdk/surface.test.ts)、[`radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)。
- Smoke：[`radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)。
