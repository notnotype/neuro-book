/**
 * `nbook.radar` 的 8 个开放 Agent / Bot / MCP 工具（docs/specs/radar/analytics-and-tools.md 输出 6）：
 * - 5 个只读工具（`effect: "read"`，`external: true`）：`status`、`overview`、`sample_works`、`work_timeline`、`hot_paragraphs`；
 * - 3 个写入/动作工具（`effect: "write"`，`external: "once"`）：`collect`、`collect_chapters`、`export_stylelab`。
 *
 * 版权与安全投影：
 * - `sample_works` 仅返回 `≤ 120` 字截断简介 `introSnippet`；
 * - `hot_paragraphs` 仅返回高光爆点段落及紧邻前后各 1 段局部上下文与脱敏热评，绝不通过工具吐出整章全文。
 */

import {isRadarError} from "@notnotype/nb-radar";
import type {JsonValue, ToolContext, ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {agentTool} from "nbook/plugins/agent/shared/contracts";
import type {AgentToolImplementation} from "nbook/plugins/agent/shared/contracts";

import {
    RADAR_COLLECT_CHAPTERS_TOOL,
    RADAR_COLLECT_TOOL,
    RADAR_EXPORT_STYLELAB_TOOL,
    RADAR_HOT_PARAGRAPHS_TOOL,
    RADAR_OVERVIEW_TOOL,
    RADAR_SAMPLE_WORKS_TOOL,
    RADAR_STATUS_TOOL,
    RADAR_WORK_TIMELINE_TOOL,
} from "../shared/contracts";
import type {
    BoardKind,
    GenderChannel,
    RadarErrorCode,
    RadarService,
    SampleSortBy,
} from "../shared/contracts";
import {RADAR_MARKET_ANALYST_GUIDE} from "./guidance";

export const statusTool = agentTool(RADAR_STATUS_TOOL, {
    providerName: "radar_status",
    group: "radar",
    summary: {"zh-CN": "查看扫榜数据源与本地快照状态", "en-US": "Checks rank radar sources and local snapshot status."},
    description: [
        "查看所有已注册的网文扫榜数据源（含开放式 PlatformId、自描述差异指标 MetricDescriptor、榜单目录与能力矩阵）、本机 Chrome CDP 调试端口就绪状态、各平台最新快照日期与最近一次采集健康度。",
        "在发起市场分析或采集前调用，确认本地是否已有当日快照以及哪些子榜需要 Chrome CDP。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            platform: {type: "string", description: "可选平台标识（如 fanqie、qidian 或扩展平台 ID）；省略时列出全部平台"},
        },
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    external: true,
});

export const overviewTool = agentTool(RADAR_OVERVIEW_TOOL, {
    providerName: "radar_overview",
    group: "radar",
    summary: {"zh-CN": "读取指定平台的确定性扫榜统计概览", "en-US": "Reads deterministic rank overview statistics for a platform."},
    description: [
        "读取指定网文平台的纯代码确定性聚合报告：含平台自描述 MetricDescriptor、分题材热度四分位（P25/P50/P75/Max）、新书友好度 newBookRatio、老书垄断预警 veteranMonopoly、双榜突围新锐、24h/7d/30d 涨跌掉榜差分、高频标签与书名高频构词。",
        "注意：必须先读本工具的确定性统计，不得跨平台混算不同热度口径，也不得编造完读率/追读转化率等未公开后台指标。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            platform: {type: "string", description: "目标平台标识（如 fanqie、qidian 或扩展平台 ID）"},
            snapshotDate: {type: "string", description: "可选快照日期 YYYY-MM-DD，缺省取该平台最新快照"},
            genderChannel: {type: "string", enum: ["male", "female", "mixed"], description: "可选男女频筛选"},
            metricGroup: {type: "string", description: "可选同平台指标口径组（缺省取主热度口径组）"},
            compareDays: {type: "integer", minimum: 1, maximum: 365, description: "趋势对比间隔天数（常用 1、7、30，缺省 1）"},
            excludeNonfiction: {type: "boolean", description: "是否默认剔除出版实操类非虚构书目（缺省 true）"},
        },
        required: ["platform"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    external: true,
});

export const sampleWorksTool = agentTool(RADAR_SAMPLE_WORKS_TOOL, {
    providerName: "radar_sample_works",
    group: "radar",
    summary: {"zh-CN": "按题材与指标抽样上榜代表作", "en-US": "Samples representative ranked works by genre, tag, or metric."},
    description: [
        "在指定平台的本地榜单快照中，按题材、标签、关键词、仅看新书或排序方式（heat 主热度、density 每万字热度密度、rank 名次、rank_jump 名次跃升）抽样 1 到 15 本代表作。",
        "返回作品核心元数据、自描述 extraMetrics 与不超过 120 字的截断简介，供选题对标与开篇钩子举证。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            platform: {type: "string", description: "目标平台标识"},
            snapshotDate: {type: "string", description: "可选快照日期 YYYY-MM-DD"},
            genderChannel: {type: "string", enum: ["male", "female", "mixed"], description: "可选频道筛选"},
            genre: {type: "string", description: "可选题材分类关键词（如 仙侠、科幻末世）"},
            tag: {type: "string", description: "可选标签关键词"},
            keyword: {type: "string", description: "可选书名/作者/简介搜索词"},
            onlyNewBooks: {type: "boolean", description: "为 true 时仅筛选新书榜/书库或 30 万字以内作品"},
            sortBy: {type: "string", enum: ["heat", "density", "rank", "rank_jump"], description: "排序依据，缺省 heat"},
            limit: {type: "integer", minimum: 1, maximum: 15, description: "返回条数 1..15，缺省 10"},
        },
        required: ["platform"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    external: true,
});

export const workTimelineTool = agentTool(RADAR_WORK_TIMELINE_TOOL, {
    providerName: "radar_work_timeline",
    group: "radar",
    summary: {"zh-CN": "查看单部上榜作品的历史名次与热度轨迹", "en-US": "Reads historical rank and metric timeline of a work."},
    description: "查询单部作品（workUid 形如 fanqie:7650... 或 qidian:1035...）最近 N 天在各榜单上的名次、字数变化、每万字热度密度及全部平台特有指标序列。",
    parameters: {
        type: "object",
        properties: {
            workUid: {type: "string", description: "作品全局唯一标识 <platform>:<platformWorkId>"},
            days: {type: "integer", minimum: 1, maximum: 365, description: "回溯天数，缺省 30"},
        },
        required: ["workUid"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    external: true,
});

export const hotParagraphsTool = agentTool(RADAR_HOT_PARAGRAPHS_TOOL, {
    providerName: "radar_hot_paragraphs",
    group: "radar",
    summary: {"zh-CN": "查询已采样作品的段评高光爆点段落", "en-US": "Finds high-engagement paragraph spikes and redacted top comments."},
    description: [
        "对已采集章节与段评的作品，按章内中位数突刺倍率 chapter_median_ratio 降序返回前 1 到 10 个读者互动爆点段落。",
        "仅返回爆点段落及紧邻前后各 1 段的局部上下文与零 PII 脱敏热评，不返回整章全文。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            workUid: {type: "string", description: "作品全局唯一标识 <platform>:<platformWorkId>"},
            topK: {type: "integer", minimum: 1, maximum: 10, description: "返回段落条数 1..10，缺省 5"},
        },
        required: ["workUid"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    defaultForAll: true,
    external: true,
});

export const collectTool = agentTool(RADAR_COLLECT_TOOL, {
    providerName: "radar_collect",
    group: "radar",
    summary: {"zh-CN": "执行一次网文平台扫榜快照采集", "en-US": "Runs a polite rank snapshot collection batch."},
    description: [
        "按指定平台与榜单类型发起一次礼貌限速扫榜采集，将当日快照幂等写入状态根 <StateRoot>/radar/radar.sqlite。",
        "allowCdp 缺省为 false（仅跑无需浏览器的高速直连榜，需 CDP 的书库优雅标为 skipped）；需要采集书库页时传 allowCdp: true。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            platforms: {type: "array", items: {type: "string"}, description: "目标平台 ID 列表，省略时采集全部活动平台"},
            boardIds: {type: "array", items: {type: "string"}, description: "可选精确榜单 ID 列表（如 fanqie:male_read、qidian:yuepiao）"},
            boardKinds: {
                type: "array",
                items: {type: "string", enum: ["read", "sales", "monthly_ticket", "new_book", "new_author", "finished", "recommend", "favorite", "income", "library", "custom"]},
                description: "可选榜单类别过滤",
            },
            allowCdp: {type: "boolean", description: "是否允许连接或拉起本机 Chrome CDP 采集强风控书库（缺省 false）"},
            maxCategoriesPerBoard: {type: "integer", minimum: 1, maximum: 50, description: "分类榜最多抓取的分类数（用于快速抽样）"},
            limitPerCategory: {type: "integer", minimum: 1, maximum: 30, description: "单分类抓取条数上限（1..30）"},
        },
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
    defaultForAll: true,
    external: "once",
});

export const collectChaptersTool = agentTool(RADAR_COLLECT_CHAPTERS_TOOL, {
    providerName: "radar_collect_chapters",
    group: "radar",
    summary: {"zh-CN": "定向采集单部作品的授权章节正文与三级评论", "en-US": "Collects authorized chapters and three-level comments for a work."},
    description: [
        "对已入库作品按有界章节范围（单次最多 50 章，如开篇前 5 章）采集公开免费章或本机 Chrome 已登录已购章节正文（物理分离作者的话）以及段评/章评/书评。",
        "入库前自动执行零 PII 加盐哈希与 @读者 脱敏，供阅读对标、剧情拆解与 StyleLab 语料挖掘使用。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            workUid: {type: "string", description: "作品全局唯一标识 <platform>:<platformWorkId>"},
            startChapter: {type: "integer", minimum: 1, description: "起始章序号（1-based，缺省 1）"},
            endChapter: {type: "integer", minimum: 1, description: "结束章序号（1-based，单次跨度不超过 50 章，缺省 startChapter + 4）"},
            includeVip: {type: "boolean", description: "是否使用本机 Chrome CDP 登录态采集已购 VIP 章节（缺省 false）"},
            includeComments: {type: "boolean", description: "是否采集本章说段评与章评（需 Chrome CDP，缺省 false）"},
            includeBookReviews: {type: "boolean", description: "是否采集整书书评（缺省 false）"},
        },
        required: ["workUid"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
    defaultForAll: true,
    external: "once",
});

export const exportStyleLabTool = agentTool(RADAR_EXPORT_STYLELAB_TOOL, {
    providerName: "radar_export_stylelab",
    group: "radar",
    summary: {"zh-CN": "导出 nb-stylelab-corpus-v1 四表语料包", "en-US": "Exports nb-stylelab-corpus-v1 four-table JSONL corpus bundle."},
    description: [
        "将本地已采集并脱敏的作品、章节正文分段、章内归一化段评热度与整书书评原子导出为符合 nb-stylelab-corpus-v1 契约的四表 JSONL + manifest.json 语料包。",
        "默认导出到状态根 <StateRoot>/radar/exports/ 下；自定义 outDir 若落在 Git 工作树内会被安全护栏拒绝。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            platforms: {type: "array", items: {type: "string"}, description: "可选平台筛选"},
            workUids: {type: "array", items: {type: "string"}, description: "可选指定导出的 workUid 列表"},
            onlyWithChapters: {type: "boolean", description: "为 true 时仅导出已有章节正文的作品"},
            outDir: {type: "string", description: "可选自定义输出目录绝对路径（严禁指向 Git 仓库内非 .local 目录）"},
        },
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
    defaultForAll: true,
    external: "once",
});

export const RADAR_TOOL_DECLARATIONS = [
    statusTool,
    overviewTool,
    sampleWorksTool,
    workTimelineTool,
    hotParagraphsTool,
    collectTool,
    collectChaptersTool,
    exportStyleLabTool,
] as const;

function errorToolResult(err: unknown): ToolResult {
    const code: RadarErrorCode | "failed" = isRadarError(err) ? err.code : "failed";
    const msg = err instanceof Error ? err.message : String(err);
    return {
        status: "error",
        code,
        text: `扫榜工具执行失败（${code}）：${msg}`,
        details: {code, detail: msg} as unknown as JsonValue,
    };
}

export function createRadarToolImplementations(getService: () => RadarService): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [RADAR_STATUS_TOOL]: {
            create: () => ({
                execute: async (args, context: ToolContext): Promise<ToolResult> => {
                    try {
                        const platform = typeof args.platform === "string" ? args.platform : undefined;
                        const status = await getService().status(platform, context.signal);
                        const lines = [
                            `已登记数据源：${String(status.platforms.length)} 个｜Chrome CDP（${status.cdp.endpoint}）：${status.cdp.reachable ? `已就绪（${status.cdp.browserVersion ?? "Chrome"}）` : "未连接"}`,
                        ];
                        for (const p of status.platforms) {
                            const metricsText = p.metrics.map((m) => `${m.label}(${m.key}${m.primary ? ",主" : ""})`).join("、") || "纯名次";
                            lines.push(
                                `- ${p.displayName}（\`${p.platform}\`，${p.active ? "活动" : "仅历史"}）：榜单 ${String(p.boards.length)} 个｜最新快照 ${p.latestSnapshotDate ?? "暂无"}（累计 ${String(p.snapshotDayCount)} 天 / ${String(p.storedWorkCount)} 本）｜指标：${metricsText}`,
                            );
                        }
                        return {text: lines.join("\n"), details: status as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_OVERVIEW_TOOL]: {
            create: () => ({
                execute: async (args): Promise<ToolResult> => {
                    try {
                        const report = getService().overview({
                            platform: String(args.platform ?? ""),
                            ...(typeof args.snapshotDate === "string" ? {snapshotDate: args.snapshotDate} : {}),
                            ...(typeof args.genderChannel === "string" ? {genderChannel: args.genderChannel as GenderChannel} : {}),
                            ...(typeof args.metricGroup === "string" ? {metricGroup: args.metricGroup} : {}),
                            ...(typeof args.compareDays === "number" ? {compareDays: args.compareDays} : {}),
                            ...(typeof args.excludeNonfiction === "boolean" ? {excludeNonfiction: args.excludeNonfiction} : {}),
                        });
                        const text = `${report.markdownSummary}\n\n---\n${RADAR_MARKET_ANALYST_GUIDE}`;
                        return {text, details: report as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_SAMPLE_WORKS_TOOL]: {
            create: () => ({
                execute: async (args): Promise<ToolResult> => {
                    try {
                        const items = getService().sampleWorks({
                            platform: String(args.platform ?? ""),
                            ...(typeof args.snapshotDate === "string" ? {snapshotDate: args.snapshotDate} : {}),
                            ...(typeof args.genderChannel === "string" ? {genderChannel: args.genderChannel as GenderChannel} : {}),
                            ...(typeof args.genre === "string" ? {genre: args.genre} : {}),
                            ...(typeof args.tag === "string" ? {tag: args.tag} : {}),
                            ...(typeof args.keyword === "string" ? {keyword: args.keyword} : {}),
                            ...(typeof args.onlyNewBooks === "boolean" ? {onlyNewBooks: args.onlyNewBooks} : {}),
                            ...(typeof args.sortBy === "string" ? {sortBy: args.sortBy as SampleSortBy} : {}),
                            ...(typeof args.limit === "number" ? {limit: args.limit} : {}),
                        });
                        if (items.length === 0) {
                            return {text: "当前筛选条件下没有匹配的上榜样本作品。", details: {items: []} as unknown as JsonValue};
                        }
                        const lines = [`抽样上榜代表作（共 ${String(items.length)} 本，简介已按版权护栏截断至 ≤120 字）：`];
                        for (const item of items) {
                            const wordsText = item.wordCount !== null ? `${(item.wordCount / 10_000).toFixed(1)}万字` : "字数未知";
                            const heatText = item.primaryMetricValue !== null ? `${item.primaryMetricKey ?? "heat"}=${String(item.primaryMetricValue)}` : "纯名次";
                            const densText = item.heatPer10kWords !== null ? `，密度=${String(item.heatPer10kWords)}/万字` : "";
                            lines.push(
                                `- [${item.workUid}] #${String(item.bestRank)} 《${item.title}》（${item.author || "佚名"} · ${item.mainCategory} · ${wordsText}｜${heatText}${densText}）\n  标签：${item.tags.join("、") || "无"}｜简介：${item.introSnippet}`,
                            );
                        }
                        return {text: lines.join("\n"), details: {items} as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_WORK_TIMELINE_TOOL]: {
            create: () => ({
                execute: async (args): Promise<ToolResult> => {
                    try {
                        const workUid = String(args.workUid ?? "");
                        const days = typeof args.days === "number" ? args.days : 30;
                        const report = getService().workTimeline(workUid, days);
                        const lines = [
                            `《${report.work.title}》（${report.work.workUid} · ${report.work.mainCategory}）历史时序轨迹（共 ${String(report.points.length)} 个采样点）：`,
                        ];
                        for (const pt of report.points) {
                            lines.push(
                                `- ${pt.snapshotDate} [${pt.boardId}] #${String(pt.rankPos)}｜${pt.primaryMetricKey ?? "metric"}=${String(pt.primaryMetricValue ?? "—")}｜字数=${String(pt.wordCount ?? "—")}`,
                            );
                        }
                        return {text: lines.join("\n"), details: report as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_HOT_PARAGRAPHS_TOOL]: {
            create: () => ({
                execute: async (args): Promise<ToolResult> => {
                    try {
                        const workUid = String(args.workUid ?? "");
                        const topK = typeof args.topK === "number" ? args.topK : 5;
                        const items = getService().hotParagraphs(workUid, topK);
                        const lines = [`高光互动爆点段落（共 ${String(items.length)} 处，仅展示局部上下文与零 PII 脱敏热评）：`];
                        for (const item of items) {
                            lines.push(
                                `\n### 第${String(item.chapterIndex)}章 ${item.chapterTitle} · 段落 #${String(item.paraIndex)}（突刺倍率 ${String(item.chapterMedianRatio)}x｜评论 ${String(item.commentCount)}｜章内分位 ${String(item.chapterParaPercentile)}）`,
                            );
                            if (item.previousParagraphText !== null) lines.push(`> [前段] ${item.previousParagraphText}`);
                            lines.push(`> **[爆点段]** ${item.paragraphText}`);
                            if (item.nextParagraphText !== null) lines.push(`> [后段] ${item.nextParagraphText}`);
                            for (const cm of item.topComments.slice(0, 4)) {
                                lines.push(`  - [${cm.sampleBucket} 👍${String(cm.likeCount)} 💬${String(cm.replyCount)}] ${cm.textRedacted}`);
                            }
                        }
                        return {text: lines.join("\n"), details: {items} as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_COLLECT_TOOL]: {
            create: () => ({
                execute: async (args, context: ToolContext): Promise<ToolResult> => {
                    try {
                        const platforms = Array.isArray(args.platforms) ? args.platforms.filter((x): x is string => typeof x === "string") : undefined;
                        const boardIds = Array.isArray(args.boardIds) ? args.boardIds.filter((x): x is string => typeof x === "string") : undefined;
                        const boardKinds = Array.isArray(args.boardKinds) ? (args.boardKinds.filter((x): x is string => typeof x === "string") as BoardKind[]) : undefined;
                        const run = await getService().collect(
                            {
                                ...(platforms !== undefined ? {platforms} : {}),
                                ...(boardIds !== undefined ? {boardIds} : {}),
                                ...(boardKinds !== undefined ? {boardKinds} : {}),
                                ...(typeof args.allowCdp === "boolean" ? {allowCdp: args.allowCdp} : {}),
                                ...(typeof args.maxCategoriesPerBoard === "number" ? {maxCategoriesPerBoard: args.maxCategoriesPerBoard} : {}),
                                ...(typeof args.limitPerCategory === "number" ? {limitPerCategory: args.limitPerCategory} : {}),
                            },
                            context.signal,
                        );
                        const okCount = run.items.filter((i) => i.status === "ok" || i.status === "partial").length;
                        const skipCount = run.items.filter((i) => i.status === "skipped").length;
                        const failCount = run.items.filter((i) => i.status === "failed").length;
                        const lines = [
                            `扫榜批次 ${run.runId}（快照日 ${run.snapshotDate}）状态：${run.status}（成功/部分成功 ${String(okCount)}，优雅跳过 ${String(skipCount)}，失败 ${String(failCount)}）`,
                        ];
                        for (const item of run.items) {
                            const modeNote = item.degradedFrom !== null ? `${item.modeUsed}（自 ${item.degradedFrom} 自动降级）` : item.modeUsed;
                            lines.push(
                                `- [${item.boardId}] ${item.status}｜通道=${modeNote}｜条数=${String(item.itemCount)}${item.skipCode !== null ? `｜原因=${item.skipCode}` : ""}`,
                            );
                        }
                        return {text: lines.join("\n"), details: run as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_COLLECT_CHAPTERS_TOOL]: {
            create: () => ({
                execute: async (args, context: ToolContext): Promise<ToolResult> => {
                    try {
                        const out = await getService().collectChapters(
                            {
                                workUid: String(args.workUid ?? ""),
                                ...(typeof args.startChapter === "number" ? {startChapter: args.startChapter} : {}),
                                ...(typeof args.endChapter === "number" ? {endChapter: args.endChapter} : {}),
                                ...(typeof args.includeVip === "boolean" ? {includeVip: args.includeVip} : {}),
                                ...(typeof args.includeComments === "boolean" ? {includeComments: args.includeComments} : {}),
                                ...(typeof args.includeBookReviews === "boolean" ? {includeBookReviews: args.includeBookReviews} : {}),
                            },
                            context.signal,
                        );
                        const text = `章节采样完成（${out.workUid}）：入库正文 ${String(out.collectedChapters)} 章，跳过 ${String(out.skippedChapters.length)} 章，段评统计 ${String(out.collectedParagraphStats)} 段，书评 ${String(out.collectedBookReviews)} 条。`;
                        return {text, details: out as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },

        [RADAR_EXPORT_STYLELAB_TOOL]: {
            create: () => ({
                execute: async (args): Promise<ToolResult> => {
                    try {
                        const platforms = Array.isArray(args.platforms) ? args.platforms.filter((x): x is string => typeof x === "string") : undefined;
                        const workUids = Array.isArray(args.workUids) ? args.workUids.filter((x): x is string => typeof x === "string") : undefined;
                        const manifest = getService().exportStyleLab({
                            ...(platforms !== undefined ? {platforms} : {}),
                            ...(workUids !== undefined ? {workUids} : {}),
                            ...(typeof args.onlyWithChapters === "boolean" ? {onlyWithChapters: args.onlyWithChapters} : {}),
                            ...(typeof args.outDir === "string" ? {outDir: args.outDir} : {}),
                        });
                        const text = [
                            `已导出 ${manifest.schema_version} 语料包至：${manifest.out_dir}`,
                            `- works.jsonl：${String(manifest.row_counts.works)} 行（sha256: ${manifest.files["works.jsonl"].sha256.slice(0, 16)}…）`,
                            `- chapters.jsonl：${String(manifest.row_counts.chapters)} 行（sha256: ${manifest.files["chapters.jsonl"].sha256.slice(0, 16)}…）`,
                            `- para_comments.jsonl：${String(manifest.row_counts.para_comments)} 行（sha256: ${manifest.files["para_comments.jsonl"].sha256.slice(0, 16)}…）`,
                            `- book_reviews.jsonl：${String(manifest.row_counts.book_reviews)} 行（sha256: ${manifest.files["book_reviews.jsonl"].sha256.slice(0, 16)}…）`,
                        ].join("\n");
                        return {text, details: manifest as unknown as JsonValue};
                    } catch (err) {
                        return errorToolResult(err);
                    }
                },
            }),
        },
    };
}
