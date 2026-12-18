/**
 * 后端没装采集与整理插件时，界面用的示例数据（含空态与 QQ 通道降级两个变体）。
 * 形状见 `shared/dto.ts`；示例安全 HTML 简报在构造时照样走 `cosmos.safe-html` 的校验。
 */

import type {CosmosSafeHtmlService} from "cosmos/plugins/safe-html/shared/contracts";

import type {BriefView, DeepReadView, FeedCard, SampleMode, SamplePayload, TopicView, VocabTodayView, WatchdogAlertView, WatchdogStatusView} from "../shared/dto";

const SAMPLE_INTERACTIVE_BRIEF_HTML = `
<style>
  .brief-wrap { display: grid; gap: 14px; }
  .brief-kpi { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .kpi-box { padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
  .kpi-val { font-size: 20px; font-weight: 700; color: var(--fg); }
  .kpi-label { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .tabs { display: flex; gap: 8px; }
  .tab-btn { padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--fg); cursor: pointer; font-size: 13px; }
  .tab-btn[aria-selected="true"] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  .panel { padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); font-size: 14px; }
</style>
<div class="brief-wrap">
  <div class="brief-kpi">
    <div class="kpi-box"><div class="kpi-val">4 条</div><div class="kpi-label">交叉源情报</div></div>
    <div class="kpi-box"><div class="kpi-val">120 kW</div><div class="kpi-label">单柜液冷峰值</div></div>
    <div class="kpi-box"><div class="kpi-val">Alert</div><div class="kpi-label">异动级别</div></div>
  </div>
  <div class="tabs" role="tablist">
    <button type="button" class="tab-btn" role="tab" aria-selected="true" data-tab="supply">供应链视角</button>
    <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="risk">证伪与风险</button>
  </div>
  <div id="tab-panel" class="panel">
    快接头（UQD）与机柜内歧管良率仍是二季度放量核心约束，两家头部代工厂均已引入第二验证源以降低单点风险。
  </div>
</div>
<script>
  (function () {
    var copy = {
      supply: "快接头（UQD）与机柜内歧管良率仍是二季度放量核心约束，两家头部代工厂均已引入第二验证源以降低单点风险。",
      risk: "需警惕将单一批次测试返工放大为整季出货延误：截至目前，主要云厂商对下半年液冷机柜的资本开支指引并未下修。"
    };
    var panel = document.getElementById("tab-panel");
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        document.querySelectorAll("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", "false"); });
        btn.setAttribute("aria-selected", "true");
        var key = btn.getAttribute("data-tab");
        if (panel && key && copy[key]) panel.textContent = copy[key];
      });
    });
  })();
</script>
`;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const BLACKWELL_ID = "item-blackwell-cooling";
const BLACKWELL_X_ID = "item-blackwell-x-thread";
const SQLITE_ID = "item-sqlite-wal";
const RUST_ID = "item-rust-matching";
const BRIEF_ID = "brief-liquid-cooling";
const TOPIC_ID = "story-llbot-reconnect";

function sampleBrief(safeHtml: CosmosSafeHtmlService, now: number): BriefView {
    const validated = safeHtml.validateBrief({
        headline: "GB200 / Blackwell 液冷机柜供应链交叉简报",
        summary: "汇总多源技术通讯与硬件供应链追踪，隔离沙箱内支持视角切换与关键参数对照。",
        html: SAMPLE_INTERACTIVE_BRIEF_HTML,
        evidence: [
            {itemId: "ev-1", sourceName: "SemiAnalysis RSS", quote: "液冷歧管与快接头测试周期正从单点验证转向双源并行交付。"},
            {itemId: "ev-2", sourceName: "半导体一线情报群（脱敏）", quote: "台系 ODM 机柜整机测试良率较上月提升，瓶颈收敛到快接头批次一致性。"},
            {itemId: "ev-3", sourceName: "ServeTheHome", quote: "新一代机柜冷板流量设计给出 120 kW 级单柜上限。"},
            {itemId: "ev-4", sourceName: "云厂商基础设施博客", quote: "下半年液冷机房的土建与配电改造时间表维持不变。"},
            {itemId: "ev-5", sourceName: "硬件追踪群（脱敏）", quote: "第二家快接头供应商已进入小批量验证。"},
        ],
    });
    if (!validated.ok) throw new Error(`示例安全 HTML 简报校验失败：${validated.reasonCode}`);
    return {
        id: BRIEF_ID,
        day: new Date(now).toISOString().slice(0, 10),
        headline: validated.data.headline,
        summary: validated.data.summary,
        html: validated.data.html,
        evidence: [...validated.data.evidence],
        createdAt: now - 28 * MINUTE,
    };
}

function sampleReads(now: number): DeepReadView[] {
    const blackwellCluster = {
        storyId: "cluster-sample-blackwell",
        count: 2,
        sourceKinds: ["rss" as const, "x" as const],
        siblings: [
            {
                itemId: BLACKWELL_X_ID,
                title: "现场拆解 GB200 机柜 UQD 快接头二供切换实测笔记",
                sourceName: "X · @hw_supply",
                sourceKind: "x" as const,
                publishedAt: now - 20 * MINUTE,
                readMinutes: 2,
            },
        ],
    };
    const blackwellXCluster = {
        storyId: "cluster-sample-blackwell",
        count: 2,
        sourceKinds: ["rss" as const, "x" as const],
        siblings: [
            {
                itemId: BLACKWELL_ID,
                title: "Blackwell 机柜液冷快接头良率传闻引发供应链异动，双源验证进度成关键分水岭",
                sourceName: "SemiAnalysis",
                sourceKind: "rss" as const,
                publishedAt: now - 12 * MINUTE,
                readMinutes: 6,
            },
        ],
    };
    return [
        {
            itemId: BLACKWELL_ID,
            title: "Blackwell 机柜液冷快接头良率传闻引发供应链异动，双源验证进度成关键分水岭",
            guide: {
                summary: "异动集中在机柜内快接头的批次一致性与双源验证节奏，而非整机架液冷架构变更。",
                keyPoints: ["快接头泄漏测试标准收紧，烧机验证时长拉长", "整机 ODM 同步引入第二家快接头与歧管供应商", "云厂商下半年液冷机房改造时间表未下修"],
            },
            paragraphs: [
                "近一周围绕新一代高密 GPU 机柜散热测试的传闻在硬件社区与二级市场快速发酵。对比公开渠道的供应链纪要与技术专栏，最核心的变量在于高密度冷板连接处的快接头泄漏测试标准被进一步收紧。",
                "## 快接头测试为什么收紧",
                "在 120 kW 级单机柜功耗下，微小的密封公差都会在连续满载压力测试中放大为停机风险。多家整机 ODM 在本季度同步引入第二家快接头与歧管供应商，并拉长了烧机验证时长。",
                "## 测试拉长不等于需求下修",
                "短期测试排期拉长并不等同于全年总需求下修。多家云服务商在最新一期基础设施沟通中仍维持高密液冷机房的土建与配电改造时间表。",
                "## 接下来看什么",
                "后续观察重心应放在三季度批量交付后的良率爬坡斜率，以及第二供应商认证节点是否按期完成。",
            ],
            topics: ["AI 算力", "液冷", "Blackwell"],
            isRead: false,
            cluster: blackwellCluster,
            provenance: {kind: "rss", sourceName: "SemiAnalysis", authorName: "Dylan Patel", webUrl: "https://example.com/semianalysis/blackwell-cooling", publishedAt: now - 12 * MINUTE, capturedAt: now - 10 * MINUTE},
        },
        {
            itemId: BLACKWELL_X_ID,
            title: "现场拆解 GB200 机柜 UQD 快接头二供切换实测笔记",
            guide: {
                summary: "来自 X 硬件工程师的一线热插拔实测：二供接头的压降曲线与原厂基本持平。",
                keyPoints: ["连续 72 小时热循环无微渗漏", "歧管快插阻尼较上一版更稳定"],
            },
            paragraphs: [
                "刚结束 72 小时 GB200 液冷机柜满载烧机复测，第二家 UQD 供应商的密封圈公差已经压到可控区间。",
                "对比主报道里的供应链传闻，现场更值得关注的是歧管接口装调工时明显缩短，下半年交付瓶颈正在快速收敛。",
            ],
            topics: ["AI 算力", "液冷", "GB200"],
            isRead: false,
            cluster: blackwellXCluster,
            provenance: {kind: "x", sourceName: "X · @hw_supply", authorName: "HW Supply", authorHandle: "@hw_supply", webUrl: "https://x.com/hw_supply/status/1", publishedAt: now - 20 * MINUTE, capturedAt: now - 18 * MINUTE},
        },
        {
            itemId: SQLITE_ID,
            title: "SQLite WAL 与 FTS5 在本地优先工作台中的并发读写与检索实践",
            guide: {
                summary: "本地知识库的稳定性来自明确的初始化时序与检索输入清洗。",
                keyPoints: ["先设 busy_timeout 再切 WAL", "事务内同步 FTS5 虚表索引", "检索词逐个加引号转义"],
            },
            paragraphs: [
                "对于本地优先的桌面与浏览器混合应用，SQLite WAL 模式提供了单写多读吞吐与崩溃恢复能力。但多连接冷启动时，如果先切 WAL 再配置 busy_timeout，容易因瞬时锁竞争抛出 SQLITE_BUSY。",
                "## 连接初始化时序",
                "把 busy_timeout 作为连接打开后的第一条语句，随后依次启用 WAL、synchronous 与 foreign_keys：",
                "```sql\nPRAGMA busy_timeout = 5000;\nPRAGMA journal_mode = WAL;\nPRAGMA synchronous = NORMAL;\nPRAGMA foreign_keys = ON;\n```",
                "## 检索输入清洗",
                "把用户原始查询词直接拼进 FTS5 MATCH 子句，会因为连字符、星号、括号或保留关键字触发语法异常。把有效词元逐一包裹双引号并转义内部引号：",
                "```ts\nconst match = terms.map((term) => `\"${term.replaceAll('\"', '\"\"')}\"`).join(\" \");\n```",
            ],
            provenance: {kind: "rss", sourceName: "SQLite Release Notes", webUrl: "https://example.com/sqlite/wal-fts5", publishedAt: now - HOUR, capturedAt: now - 55 * MINUTE},
        },
        {
            itemId: RUST_ID,
            title: "低延迟撮合与事件总线中的无锁环形缓冲与内存池取舍",
            guide: {
                summary: "预分配对象池配合缓存行填充能压低 p99.9 抖动，但缺背压策略会静默丢消息。",
                keyPoints: ["尾延迟尖峰多来自动态分配与缓存伪共享", "定长槽位配合显式背压", "长度方差大时元数据与载荷分离"],
            },
            paragraphs: [
                "高频事件分发系统的尾延迟尖峰往往不是平均计算开销造成的，而是突发流量下的动态堆分配、缓存伪共享和操作系统调度抖动。",
                "## 定长槽位",
                "消息体积分布均匀时，定长槽位配合显式背压信号能把 p99.9 延迟稳定在微秒级。",
                "```rust\n#[repr(align(64))]\nstruct Slot<const N: usize> {\n    len: u32,\n    bytes: [u8; N],\n}\n```",
                "## 可观测丢弃",
                "无论用哪种队列结构，显式背压与可观测丢弃计数都是生产环境不可缺的保护边界。",
            ],
            provenance: {kind: "qq", sourceName: "系统架构交流群（脱敏）", webUrl: null, publishedAt: now - 2 * HOUR, capturedAt: now - 2 * HOUR},
        },
    ];
}

function sampleTopic(now: number): TopicView {
    const at = (minutes: number): number => now - minutes * MINUTE;
    return {
        storyId: TOPIC_ID,
        title: "LLBot 断线重连与消息补拉的幂等做法",
        summary: "两个群都在讨论断线后按序号补拉，并以消息号做去重键；分歧在补拉窗口应按时间还是按条数。",
        term: "LLBot",
        messageCount: 37,
        participantCount: 11,
        groups: ["系统架构交流群", "机器人开发组"],
        provenance: [
            {itemId: "qq-1", group: "系统架构交流群", excerpt: "重连后先拉最近 200 条，用消息号去重，别信本地时间。", at: at(96)},
            {itemId: "qq-2", group: "机器人开发组", excerpt: "按条数补拉在大群里会漏，夜里刷屏两分钟就超了。", at: at(88)},
            {itemId: "qq-3", group: "系统架构交流群", excerpt: "那就时间窗加条数上限两个条件，先到先停。", at: at(81)},
            {itemId: "qq-4", group: "机器人开发组", excerpt: "告警回推一定要过滤自己发的消息，不然会自己触发自己。", at: at(64)},
            {itemId: "qq-5", group: "系统架构交流群", excerpt: "幂等键建议用群别名加消息号，换账号也不会撞。", at: at(52)},
        ],
        updatedAt: at(52),
    };
}

const SAMPLE_VOCAB: VocabTodayView = {
    day: "",
    hash: null,
    cards: [
        {term: "manifold", meaning: "歧管；把一路流体分到多路的管件", example: "The rack manifold feeds every cold plate.", level: 1, isNew: false},
        {term: "backpressure", meaning: "背压；下游处理不过来时向上游施加的限流信号", example: "Explicit backpressure keeps the queue bounded.", level: 2, isNew: false},
        {term: "idempotent", meaning: "幂等的；执行多次与执行一次结果相同", example: "Make the webhook handler idempotent.", level: 0, isNew: true},
    ],
    dueCount: 2,
    newCount: 1,
    masteredCount: 3,
    total: 6,
};

function sampleCards(now: number, brief: BriefView, topic: TopicView): FeedCard[] {
    return [
        {
            kind: "deep_article",
            itemId: BLACKWELL_ID,
            title: "Blackwell 机柜液冷快接头良率传闻引发供应链异动，双源验证进度成关键分水岭",
            summary: "多方消息确认机柜级液冷歧管与快接头进入第二验证源切换窗口，需区分单批次测试波动与整季出货节奏。",
            sourceName: "SemiAnalysis",
            authorName: "Dylan Patel",
            publishedAt: now - 12 * MINUTE,
            readMinutes: 6,
            score: 86.4,
            reasons: ["命中关注领域「AI 算力」", "跨源共鸣（2 篇关联）"],
            sourceKind: "rss",
            scoreBreakdown: {semantic: 32, shortTerm: 14.2, densityAndCluster: 14.5, freshness: 14.7, affinity: 6, penalty: 0},
            topics: ["AI 算力", "液冷", "Blackwell"],
            isRead: false,
            isExploration: false,
            cluster: {
                storyId: "cluster-sample-blackwell",
                count: 2,
                sourceKinds: ["rss", "x"],
                siblings: [
                    {
                        itemId: BLACKWELL_X_ID,
                        title: "现场拆解 GB200 机柜 UQD 快接头二供切换实测笔记",
                        sourceName: "X · @hw_supply",
                        sourceKind: "x",
                        publishedAt: now - 20 * MINUTE,
                        readMinutes: 2,
                    },
                ],
            },
            cover: "rust",
        },
        {kind: "interactive_brief", briefId: brief.id, headline: brief.headline, summary: brief.summary, createdAt: brief.createdAt, score: 82},
        {kind: "vocab_app", dueCount: SAMPLE_VOCAB.dueCount, newCount: SAMPLE_VOCAB.newCount, masteredCount: SAMPLE_VOCAB.masteredCount, preview: SAMPLE_VOCAB.cards.map((card) => card.term), score: 78},
        {kind: "qq_topic", storyId: topic.storyId, title: topic.title, summary: topic.summary, term: topic.term, messageCount: topic.messageCount, participantCount: topic.participantCount, groups: topic.groups, score: 74},
        {
            kind: "deep_article",
            itemId: SQLITE_ID,
            title: "SQLite WAL 与 FTS5 在本地优先工作台中的并发读写与检索实践",
            summary: "单写多读模型下，busy_timeout 要先于 journal_mode=WAL；配合字面短语转义可避开检索语法异常。",
            sourceName: "SQLite Release Notes",
            publishedAt: now - HOUR,
            readMinutes: 4,
            score: 71.2,
            reasons: ["命中关注领域「本地优先」"],
            sourceKind: "rss",
            scoreBreakdown: {semantic: 28, shortTerm: 8, densityAndCluster: 11.2, freshness: 14, affinity: 4, penalty: 0},
            topics: ["本地优先", "SQLite", "FTS5"],
            isRead: false,
            isExploration: false,
        },
        {
            kind: "deep_article",
            itemId: RUST_ID,
            title: "低延迟撮合与事件总线中的无锁环形缓冲与内存池取舍",
            summary: "一线工程师复盘固定容量环形队列与预分配 Arena 在 p99.9 尾延迟控制中的实测表现。",
            sourceName: "系统架构交流群（脱敏）",
            publishedAt: now - 2 * HOUR,
            readMinutes: 5,
            score: 64.8,
            reasons: ["高信息密度 · 视野探索", "命中关注领域「系统架构」"],
            sourceKind: "rss",
            scoreBreakdown: {semantic: 22, shortTerm: 5, densityAndCluster: 12.8, freshness: 13.5, affinity: 3.5, penalty: 0},
            topics: ["系统架构", "Rust", "无锁队列"],
            isRead: false,
            isExploration: true,
        },
    ];
}

function sampleAlerts(now: number): WatchdogAlertView[] {
    return [
        {id: "alert-1", ruleId: "rule-supply", ruleName: "液冷供应链异动", itemId: "qq-7", sourceId: "src-hw", groupAlias: "硬件追踪群", severity: "alert", status: "open", reason: "命中关键词“快接头”", excerpt: "快接头二供这周开始小批量上线了。", createdAt: now - 9 * MINUTE},
        {id: "alert-2", ruleId: "rule-mention", ruleName: "提到我", itemId: "qq-8", sourceId: "src-bot", groupAlias: "机器人开发组", severity: "watch", status: "open", reason: "@ 到本机账号", excerpt: "@你 重连那段代码方便贴一下吗", createdAt: now - 41 * MINUTE},
    ];
}

export function buildWatchdogStatus(nowIso: string, mode: SampleMode = "sample", openAlerts = 2): WatchdogStatusView {
    const degraded = mode === "degraded";
    return {
        state: degraded ? "degraded" : "watching",
        summary: degraded ? "QQ 通道连接中断" : "值守中",
        activeSources: degraded ? 2 : 3,
        lastBeatIso: nowIso,
        nextCheckSeconds: 45,
        openAlerts: mode === "empty" ? 0 : openAlerts,
        channels: [
            {id: "rss", name: "RSS 订阅", status: "healthy", detail: "2 个订阅源"},
            {id: "qq", name: "QQ 通道（LLBot）", status: degraded ? "degraded" : "healthy", detail: degraded ? "127.0.0.1:3000 无响应" : "2 个监听群"},
            {id: "email", name: "邮件提醒", status: "standby", detail: "未配置"},
        ],
    };
}

export function buildSamplePayload(mode: SampleMode, safeHtml: CosmosSafeHtmlService, nowIso: string): SamplePayload {
    const now = Date.parse(nowIso);
    const empty = mode === "empty";
    const brief = sampleBrief(safeHtml, now);
    const topic = sampleTopic(now);
    const alerts = empty ? [] : sampleAlerts(now);
    return {
        mode,
        feed: {cards: empty ? [] : sampleCards(now, brief, topic), generatedAt: now, domains: ["AI 算力", "本地优先", "系统架构"]},
        reads: empty ? [] : sampleReads(now),
        briefs: empty ? [] : [brief],
        topics: empty ? [] : [topic],
        vocab: empty ? {...SAMPLE_VOCAB, cards: [], dueCount: 0, newCount: 0, masteredCount: 0, total: 0, day: nowIso.slice(0, 10)} : {...SAMPLE_VOCAB, day: nowIso.slice(0, 10)},
        watchdog: buildWatchdogStatus(nowIso, mode, alerts.length),
        alerts,
        rss: [
            {id: "rss-semi", name: "SemiAnalysis", enabled: true, url: "https://example.com/semianalysis/feed", intervalMinutes: 30, lastRunAt: now - 10 * MINUTE, lastError: null},
            {id: "rss-sqlite", name: "SQLite Release Notes", enabled: true, url: "https://example.com/sqlite/feed", intervalMinutes: 60, lastRunAt: now - 55 * MINUTE, lastError: null},
        ],
        qqGroups: [
            {id: "src-hw", alias: "硬件追踪群", maskedId: "group_***217", enabled: true, lastPolledAt: now - 2 * MINUTE, lastError: null, messageCount: 184},
            {id: "src-bot", alias: "机器人开发组", maskedId: "group_***903", enabled: true, lastPolledAt: now - 2 * MINUTE, lastError: degraded(mode), messageCount: 96},
        ],
        qqConnection: {baseUrl: "http://127.0.0.1:3000", hasToken: true},
    };
}

function degraded(mode: SampleMode): string | null {
    return mode === "degraded" ? "连接被拒绝" : null;
}
