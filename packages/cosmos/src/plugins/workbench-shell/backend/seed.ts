/**
 * Phase 1 壳层验证用示例信息流与 Watchdog 值守快照（支持空态/示例态切换）。
 * 示例中的安全 HTML 简报在构造时强制走 `cosmos.safe-html` 的 `validateSafeHtmlBrief` 校验。
 */

import type {CosmosSafeHtmlService} from "cosmos/plugins/safe-html/shared/contracts";

import type {FeedCardItem, WatchdogStatus, WorkbenchShellPayload} from "../shared/contracts";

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

export function buildWatchdogStatus(nowIso: string): WatchdogStatus {
    return {
        state: "watching",
        summary: "值守中 · 2 路通道待命",
        activeSources: 2,
        lastBeatIso: nowIso,
        nextCheckSeconds: 45,
        channels: [
            {
                id: "sqlite-fts",
                name: "SQLite WAL + FTS5 引擎",
                status: "healthy",
                detail: "10 张业务表与全文检索虚表已就绪",
            },
            {
                id: "workflow-kernel",
                name: "nb-workflow 持久调度",
                status: "healthy",
                detail: "CAS 乐观锁、Timer 与 Signal 持久化已挂载",
            },
            {
                id: "egress-loopback",
                name: "回环旁路与代理选路",
                status: "standby",
                detail: "127.0.0.1 / localhost / ::1 强制直连（LLBot 通道保护）",
            },
        ],
    };
}

export function buildSampleFeedItems(safeHtml: CosmosSafeHtmlService): FeedCardItem[] {
    const validatedBrief = safeHtml.validateBrief({
        headline: "GB200 / Blackwell 液冷机柜供应链交叉简报",
        summary: "汇总多源技术通讯与硬件供应链追踪，隔离沙箱内支持视角切换与关键参数对照。",
        html: SAMPLE_INTERACTIVE_BRIEF_HTML,
        evidence: [
            {
                itemId: "item-blackwell-1",
                sourceName: "SemiAnalysis RSS",
                quote: "液冷歧管与快接头测试周期正从单点验证转向双源并行交付。",
            },
            {
                itemId: "item-blackwell-2",
                sourceName: "半导体一线情报群（脱敏）",
                quote: "台系 ODM 机柜整机测试良率较上月提升，重点瓶颈已收敛至快接头批次一致性。",
            },
        ],
    });

    if (!validatedBrief.ok) {
        throw new Error(`示例安全 HTML 简报校验失败：${validatedBrief.reasonCode}`);
    }

    return [
        {
            id: "story-blackwell-cooling",
            cardKind: "headline_note",
            signalLevel: "alert",
            sourceKind: "rss",
            sourceLabel: "SemiAnalysis · 跨源聚合",
            publishedLabel: "12 分钟前",
            title: "Blackwell 机柜液冷快接头良率传闻引发供应链异动，双源验证进度成关键分水岭",
            excerpt: "多方消息确认机柜级液冷歧管与 UQD 快接头进入第二验证源切换窗口，需区分单批次测试波动与整季出货节奏。",
            tags: ["AI 算力", "液冷供应链", "跨源核验"],
            guide: "核心结论：当前异动集中在机柜内快接头（UQD）的批次一致性与双源验证节奏，而非整机架液冷架构变更。建议重点跟踪下游云厂商下半年交付排期与第二供应商认证节点。",
            originalParagraphs: [
                "近一周围绕新一代高密 GPU 机柜散热测试的传闻在硬件社区与二级市场快速发酵。对比公开渠道的供应链纪要与技术专栏分析，最核心的变量在于高密度冷板连接处的快接头泄漏测试标准被进一步收紧。",
                "在 120 kW 级单机柜功耗下，微小的密封公差都会在连续满载压力测试中放大为停机风险。因此，多家整机 ODM 在本季度同步加速引入第二家快接头与歧管供应商，并拉长了烧机验证时长。",
                "需要注意的是，短期测试排期拉长并不等同于全年总需求下修。多家云服务商在最新一期基础设施沟通中仍维持高密液冷机房的土建与配电改造时间表，后续观察重心应放在三季度批量交付后的良率爬坡斜率。",
            ],
        },
        {
            id: "story-interactive-brief",
            cardKind: "interactive_brief",
            signalLevel: "watch",
            sourceKind: "manual",
            sourceLabel: "Cosmos 安全 HTML 简报",
            publishedLabel: "28 分钟前",
            title: "交互微简报：高密液冷供应链 KPI 与正反视角对照卡",
            excerpt: "采用 parse5 AST 校验与 opaque-origin iframe 沙箱隔离渲染，内置 KPI 卡片与无外链交互切换。",
            tags: ["安全沙箱", "交互简报", "硬件追踪"],
            guide: "本简报经 `cosmos.safe-html` 服务端 fail-closed AST 校验（无外链、无跨源权限），点击进入 92vw 精读弹层可在隔离沙箱中切换「供应链视角」与「证伪与风险」。",
            originalParagraphs: [
                "以下为隔离沙箱渲染的交互式安全 HTML 简报正文（iframe 锁定 sandbox=\"allow-scripts\"，无 allow-same-origin，不透明源 origin === \"null\"）。",
            ],
            safeHtml: {
                headline: validatedBrief.data.headline,
                summary: validatedBrief.data.summary,
                html: validatedBrief.data.html,
                htmlSha256: validatedBrief.data.htmlSha256,
                evidence: [...validatedBrief.data.evidence],
            },
        },
        {
            id: "story-sqlite-wal",
            cardKind: "deep_article",
            signalLevel: "normal",
            sourceKind: "rss",
            sourceLabel: "SQLite Release Notes",
            publishedLabel: "1 小时前",
            title: "SQLite WAL 与 FTS5 在本地优先工作台中的并发读写与检索实践",
            excerpt: "在单写多读模型下，将 busy_timeout 置于 journal_mode=WAL 之前，配合字面短语转义可避免检索语法异常。",
            tags: ["本地优先", "SQLite", "FTS5"],
            guide: "导读要点：本地知识库与情报工作台的核心稳定性来自明确的初始化时序与检索输入清洗——先设 busy_timeout 再切 WAL，并在事务内同步 FTS5 虚表索引。",
            originalParagraphs: [
                "对于本地优先的桌面与浏览器混合应用，SQLite WAL 模式提供了优秀的单写多读吞吐与崩溃恢复能力。但在多连接冷启动场景下，如果直接执行 PRAGMA journal_mode = WAL 而未提前配置 busy_timeout，极易因瞬时锁竞争抛出 SQLITE_BUSY。",
                "将 PRAGMA busy_timeout = 5000 作为连接打开后的第一条语句，随后依次启用 WAL、synchronous = NORMAL 与 foreign_keys = ON，并配合进程级 flock 单写守护，可以彻底消除绝大多数冷启动并发报错。",
                "在全文检索侧，直接将用户输入的原始查询词拼进 FTS5 MATCH 子句会因为连字符、星号、括号或保留关键字（OR、NEAR）触发语法异常。将有效词元逐一包裹双引号并转义内部引号，是兼顾安全与召回率的稳健做法。",
            ],
        },
        {
            id: "story-rust-matching",
            cardKind: "deep_article",
            signalLevel: "watch",
            sourceKind: "qq_group",
            sourceLabel: "系统架构交流群（脱敏）",
            publishedLabel: "2 小时前",
            title: "低延迟撮合与事件总线中的无锁环形缓冲与内存池取舍",
            excerpt: "群内一线工程师复盘固定容量环形队列与预分配 Arena 在 p99.9 尾延迟控制中的实测表现。",
            tags: ["系统架构", "低延迟", "工程实践"],
            guide: "导读要点：在单线程事件循环与核间消息传递中，预分配对象池配合缓存行填充能显著压低 p99.9 抖动，但需警惕背压策略缺失导致的静默丢消息。",
            originalParagraphs: [
                "在高频事件分发系统中，尾延迟尖峰往往并非来自平均计算开销，而是源于突发流量下的动态堆分配、缓存伪共享以及操作系统调度抖动。",
                "多位工程师在讨论中对比了无锁 SPSC 环形缓冲与分段 Arena 内存池：当消息体积分布相对均匀时，定长槽位配合显式背压信号能够将 p99.9 延迟稳定控制在微秒级；而当消息长度方差极大时，采用元数据与大载荷分离存储更有利于维持缓存局部性。",
                "无论采用何种队列结构，显式的背压与可观测丢弃计数都是生产环境不可或缺的保护边界。",
            ],
        },
    ];
}

export function buildShellPayload(
    mode: "sample" | "empty",
    safeHtml: CosmosSafeHtmlService,
    nowIso: string = new Date().toISOString(),
): WorkbenchShellPayload {
    return {
        watchdog: buildWatchdogStatus(nowIso),
        items: mode === "empty" ? [] : buildSampleFeedItems(safeHtml),
        mode,
    };
}
