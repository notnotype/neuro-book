/**
 * w00053 t09 静态稿的样本：以 2026-11-28 为今天的一年多日记录，形状同统计的只读接口（每天按指标、标签存数）。字数沿用 t06 的
 * 生成法（`stats/web/lab/samples.ts`，两部作品），另加第三部只在最近两个月写的；模型用量改成逐日随机，五个模型各有起止，
 * 让按模型的走势与模型热力图有东西可看。固定种子，每次一样。
 */

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";
import {dayNumber, dayOfNumber} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay} from "nbook/plugins/stats/shared/contracts";

export const TODAY: LocalDay = "2026-11-28";

/** 作品的内部 id 与显示名：统计只存 id，名字由视图从作品列表取。 */
export const PROJECT_NAMES: Readonly<Record<string, string>> = {
    "p-7f3a": "星匣",
    "p-21c9": "雾港旧事",
    "p-90be": "短篇：灯塔",
};

function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

type Metrics = Record<string, Record<string, number>>;

function add(metrics: Metrics, metric: string, label: string, value: number): void {
    if (value === 0 && metric !== WORD_METRICS.added) return;
    const labels = (metrics[metric] ??= {});
    labels[label] = (labels[label] ?? 0) + value;
}

/** 一个模型：从今天往前第几天开始用、到第几天停（含两端），每天大约几次请求，每次大约多少输入与输出 token、每百万 token 的价。 */
interface ModelSample {
    readonly model: string;
    readonly back: readonly [number, number];
    readonly perDay: number;
    readonly input: number;
    readonly output: number;
    readonly cacheShare: number;
    /** 每百万输入、输出 token 的美元价；null 是没有单价。 */
    readonly price: readonly [number, number] | null;
    readonly failRate: number;
}

const MODELS: ReadonlyArray<ModelSample> = [
    {model: "deepseek/deepseek-chat", back: [0, 200], perDay: 55, input: 21_000, output: 1_600, cacheShare: 0.75, price: [0.27, 1.1], failRate: 0.006},
    {model: "anthropic/claude-sonnet-5-5", back: [0, 90], perDay: 14, input: 31_000, output: 1_900, cacheShare: 0.7, price: [3, 15], failRate: 0.01},
    {model: "openai/gpt-6.2-mini", back: [3, 150], perDay: 9, input: 11_000, output: 900, cacheShare: 0.4, price: [0.4, 1.6], failRate: 0.004},
    {model: "relay/gemini-4-neon", back: [5, 40], perDay: 6, input: 17_000, output: 1_000, cacheShare: 0, price: null, failRate: 0.07},
    {model: "deepseek/deepseek-reasoner", back: [60, 260], perDay: 3, input: 20_000, output: 5_800, cacheShare: 0.3, price: [0.55, 2.19], failRate: 0.02},
];

export type SampleData = "typical" | "sparse" | "empty";

/**
 * 从今天往前 `days` 天的日记录，按日期先后；缺测的日子不列出（同只读接口）。`sparse` 是刚装上：只有最近一个多月零星开过作品，
 * 只用过一个模型；`empty` 是清除之后。
 */
export function sampleDays(data: SampleData, days = 400): StatsDay[] {
    if (data === "empty") return [];
    const random = seeded(20261201);
    const end = dayNumber(TODAY) as number;
    const records = new Map<LocalDay, Metrics>();
    const totals: Record<string, number> = {"p-7f3a": 142_300, "p-21c9": 44_100, "p-90be": 0};
    for (let back = days - 1; back >= 0; back -= 1) {
        const day = dayOfNumber(end - back);
        const weekday = (end - back + 4) % 7;
        const weekend = weekday === 0 || weekday === 6;
        const roll = random();
        const absent = data === "sparse" ? back > 40 || roll < 0.5 : (weekend ? roll < 0.55 : roll < 0.1) || (back > 200 && back < 214);
        const record: Metrics = {};
        if (!absent) {
            const kind = random();
            const added = kind < 0.06 ? 0 : kind < 0.12 ? -Math.round(200 + random() * 1500) : Math.round(300 + random() ** 1.6 * 7200);
            const projects = back < 60 && random() < 0.35 ? ["p-90be", "p-7f3a"] : random() < 0.3 ? ["p-7f3a", "p-21c9"] : ["p-7f3a"];
            const shares = projects.length === 1 ? [1] : [0.7, 0.3];
            projects.forEach((project, index) => {
                const part = Math.round(added * (shares[index] as number));
                totals[project] = (totals[project] as number) + part;
                add(record, WORD_METRICS.added, project, part);
                add(record, WORD_METRICS.total, project, totals[project] as number);
            });
        }
        // 模型用量与开没开作品无关（在作品外也会和 Agent 聊），但周末少一些。
        for (const sample of data === "sparse" ? MODELS.slice(0, 1) : MODELS) {
            const [near, far] = data === "sparse" ? [0, 30] : sample.back;
            if (back < near || back > far) continue;
            const busy = (weekend ? 0.35 : 1) * (0.3 + random() * 1.4);
            const requests = Math.round(sample.perDay * busy * (absent ? 0.4 : 1));
            if (requests === 0) continue;
            const input = Math.round(requests * sample.input * (0.6 + random() * 0.8));
            const output = Math.round(requests * sample.output * (0.6 + random() * 0.8));
            const cacheRead = Math.round(input * sample.cacheShare);
            add(record, USAGE_METRICS.requests, sample.model, requests);
            add(record, USAGE_METRICS.failures, sample.model, Math.round(requests * sample.failRate * random() * 2));
            add(record, USAGE_METRICS.input, sample.model, input);
            add(record, USAGE_METRICS.output, sample.model, output);
            add(record, USAGE_METRICS.cacheRead, sample.model, cacheRead);
            if (sample.price === null) add(record, USAGE_METRICS.unpriced, sample.model, requests);
            else add(record, USAGE_METRICS.cost, sample.model, Math.round(((input - cacheRead * 0.9) * sample.price[0] + output * sample.price[1])));
        }
        if (Object.keys(record).length > 0) records.set(day, record);
    }
    return [...records.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, metrics]) => ({day, metrics}));
}
