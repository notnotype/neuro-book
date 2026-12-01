/**
 * 统计视图的样本（Lab 场景与 dom 测试共用）：只读接口交回的日记录 `StatsDay[]`，以 2026-11-28 为“今天”。由草稿
 * （`plugins/lab/web/drafts/w00053-t06/samples.ts`）的生成法改写：固定种子的伪随机，每次一样；工作日多半在写，周末常常不开作品
 * （缺测），偶尔一天删得比写得多（净增为负）或打开了没写（净增 0）。字数分在两部作品上；模型用量每个模型有自己的起止，逐日随机起伏
 * （周末少），按模型的走势与模型热力图有东西可看（t09）。
 */

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";

import {dayNumber, dayOfNumber, OVERFLOW_LABEL} from "../../shared/contracts";
import type {LocalDay, StatsDay} from "../../shared/contracts";

export const SAMPLE_TODAY: LocalDay = "2026-11-28";

/** 两部作品的内部 id（字数指标的标签）。 */
const PROJECTS = ["p-7f3a", "p-21c9"] as const;

/** 作品名：统计只存 id，宿主从书架读名字。第二部已从书架移除（页面写“已移除的作品”）。 */
export const SAMPLE_PROJECT_NAMES: ReadonlyMap<string, string> = new Map([["p-7f3a", "星匣"]]);

function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

type Metrics = Record<string, Record<string, number>>;

function add(metrics: Metrics, metric: string, label: string, value: number): void {
    const labels = (metrics[metric] ??= {});
    labels[label] = (labels[label] ?? 0) + value;
}

/** 一个模型在一段日子里的用量，平均分到其中几天。 */
interface UsageSample {
    readonly model: string;
    /** 从今天往前第几天到第几天（含两端）。 */
    readonly back: readonly [number, number];
    readonly requests: number;
    readonly failures: number;
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    /** 有单价的请求的费用之和，美元。 */
    readonly cost: number;
    readonly unpriced: number;
}

const USAGE: ReadonlyArray<UsageSample> = [
    {model: "deepseek/deepseek-chat", back: [0, 200], requests: 9842, failures: 52, input: 201_420_000, output: 15_910_000, cacheRead: 151_870_000, cacheWrite: 0, cost: 35.84, unpriced: 0},
    {model: "anthropic/claude-sonnet-5-5", back: [0, 90], requests: 1316, failures: 13, input: 40_840_000, output: 2_512_000, cacheRead: 29_120_000, cacheWrite: 6_420_000, cost: 86.37, unpriced: 0},
    {model: "openai/gpt-6.2-mini", back: [3, 150], requests: 907, failures: 0, input: 10_310_000, output: 788_000, cacheRead: 4_050_000, cacheWrite: 0, cost: 4.92, unpriced: 131},
    {model: "relay/gemini-4-neon", back: [5, 12], requests: 94, failures: 7, input: 1_604_000, output: 97_000, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 94},
    // 只在一个多月以前用过：近 30 天里没有，近一年里有。
    {model: "deepseek/deepseek-reasoner", back: [60, 140], requests: 58, failures: 1, input: 1_210_000, output: 340_000, cacheRead: 410_000, cacheWrite: 0, cost: 0.93, unpriced: 0},
    {model: OVERFLOW_LABEL, back: [200, 300], requests: 12, failures: 0, input: 96_000, output: 8_000, cacheRead: 0, cacheWrite: 0, cost: 0.02, unpriced: 0},
];

/** 一份用量分到 `back` 里的每一天，按固定种子的权重起伏、周末少；余数放在最近那天，加起来与样本一致。 */
function spreadUsage(metrics: Map<LocalDay, Metrics>, today: LocalDay, sample: UsageSample): void {
    const [near, far] = sample.back;
    const random = seeded(sample.requests);
    const days: LocalDay[] = [];
    const weights: number[] = [];
    for (let back = near; back <= far; back += 1) {
        const at = (dayNumber(today) as number) - back;
        const weekend = (at + 4) % 7 === 0 || (at + 4) % 7 === 6;
        days.push(dayOfNumber(at));
        weights.push((weekend ? 0.3 : 1) * (0.3 + random() * 1.4));
    }
    const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
    const fields: ReadonlyArray<readonly [string, number]> = [
        [USAGE_METRICS.requests, sample.requests],
        [USAGE_METRICS.failures, sample.failures],
        [USAGE_METRICS.input, sample.input],
        [USAGE_METRICS.output, sample.output],
        [USAGE_METRICS.cacheRead, sample.cacheRead],
        [USAGE_METRICS.cacheWrite, sample.cacheWrite],
        [USAGE_METRICS.cost, Math.round(sample.cost * 1_000_000)],
        [USAGE_METRICS.unpriced, sample.unpriced],
    ];
    for (const [metric, total] of fields) {
        if (total === 0) continue;
        const shares = weights.map((weight) => Math.floor((total * weight) / weightSum));
        const rest = total - shares.reduce((sum, value) => sum + value, 0);
        days.forEach((day, index) => {
            const value = (shares[index] as number) + (index === 0 ? rest : 0);
            if (value === 0) return;
            const record = metrics.get(day) ?? {};
            metrics.set(day, record);
            add(record, metric, sample.model, value);
        });
    }
}

export type SampleDensity = "typical" | "sparse";

/**
 * 从今天往前 `days` 天（含今天）的日记录，按日期先后；缺测的日子不列出（同只读接口）。`sparse` 是刚装上：只有最近两个月零星开过作品，
 * 也没有模型用量。
 */
export function sampleDays(days = 371, density: SampleDensity = "typical", today: LocalDay = SAMPLE_TODAY): StatsDay[] {
    const random = seeded(20261128);
    const end = dayNumber(today) as number;
    const metrics = new Map<LocalDay, Metrics>();
    const totals = [142_300, 44_100];
    for (let back = days - 1; back >= 0; back -= 1) {
        const day = dayOfNumber(end - back);
        // 1970-01-01 是周四：序号加 4 模 7 为 0 是周日。
        const weekday = (end - back + 4) % 7;
        const weekend = weekday === 0 || weekday === 6;
        const roll = random();
        const absent = density === "sparse" ? back > 60 || roll < 0.55 : (weekend ? roll < 0.6 : roll < 0.12) || (back > 200 && back < 214);
        if (absent) continue;
        const kind = random();
        const added = kind < 0.06 ? 0 : kind < 0.12 ? -Math.round(200 + random() * 1800) : Math.round(300 + random() ** 1.6 * 7200);
        const record: Metrics = {};
        // 第二部作品只在约三成的日子里打开；打开了就交它当天的总字数，净增多半是零头。
        const both = random() < 0.3;
        const second = both ? Math.round(added * 0.2) : 0;
        const first = added - second;
        totals[0] = (totals[0] as number) + first;
        add(record, WORD_METRICS.added, PROJECTS[0], first);
        add(record, WORD_METRICS.total, PROJECTS[0], totals[0] as number);
        if (both) {
            totals[1] = (totals[1] as number) + second;
            add(record, WORD_METRICS.added, PROJECTS[1], second);
            add(record, WORD_METRICS.total, PROJECTS[1], totals[1] as number);
        }
        metrics.set(day, record);
    }
    if (density === "typical") for (const sample of USAGE) if (sample.back[1] < days) spreadUsage(metrics, today, sample);
    return [...metrics.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, record]) => ({day, metrics: record}));
}
