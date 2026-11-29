/**
 * w00053 t06 统计视图静态稿的样本：以 2026-11-28 为“今天”，往前一年每天的净增与总字数，与按模型的用量。数据由固定种子的伪随机
 * 生成，每次打开一样：工作日多半在写，周末常常不开项目（缺测），偶尔一天删得比写得多（净增为负）或打开了没写（净增 0）。
 */

export type DayRecord = {
    /** 本机日 `YYYY-MM-DD`。 */
    date: string;
    /** 当天净增字数；null 是那天没打开任何项目（缺测）。 */
    added: number | null;
    /** 当天交过数的项目的总字数之和；缺测时 null。 */
    total: number | null;
};

export type UsageRow = {
    model: string;
    requests: number;
    failures: number;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    /** 有单价的请求的费用之和，美元；全部没有单价时 null。 */
    cost: number | null;
    /** 没有单价的请求数：大于 0 时费用不全。 */
    unpriced: number;
};

export const TODAY = "2026-11-28";

/** 固定种子的线性同余：样本每次一样。 */
function seeded(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

function isoOf(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/** 从今天往前 `days` 天（含今天），按日期升序。 */
export function yearOfDays(days = 371, density: "typical" | "sparse" = "typical"): DayRecord[] {
    const random = seeded(20261128);
    const end = new Date(`${TODAY}T00:00:00Z`);
    const records: DayRecord[] = [];
    let total = 186_400;
    for (let back = days - 1; back >= 0; back -= 1) {
        const day = new Date(end.getTime() - back * 86_400_000);
        const weekday = day.getUTCDay();
        const weekend = weekday === 0 || weekday === 6;
        const roll = random();
        // 稀疏样本：只有最近两个月零星开过项目，前面整段缺测（刚装上的用户）。
        const absent = density === "sparse" ? back > 60 || roll < 0.55 : (weekend ? roll < 0.6 : roll < 0.12) || (back > 200 && back < 214);
        if (absent) {
            records.push({date: isoOf(day), added: null, total: null});
            continue;
        }
        const kind = random();
        let added: number;
        if (kind < 0.06) added = 0;
        else if (kind < 0.12) added = -Math.round(200 + random() * 1800);
        else added = Math.round(300 + random() ** 1.6 * 7200);
        total += added;
        records.push({date: isoOf(day), added, total});
    }
    return records;
}

export const USAGE: UsageRow[] = [
    {model: "deepseek/deepseek-chat", requests: 1842, failures: 12, input: 38_420_000, output: 2_910_000, cacheRead: 29_870_000, cacheWrite: 0, cost: 6.84, unpriced: 0},
    {model: "anthropic/claude-sonnet-5-5", requests: 316, failures: 3, input: 9_840_000, output: 612_000, cacheRead: 7_120_000, cacheWrite: 1_420_000, cost: 21.37, unpriced: 0},
    {model: "openai/gpt-6.2-mini", requests: 207, failures: 0, input: 2_310_000, output: 188_000, cacheRead: 1_050_000, cacheWrite: 0, cost: 1.12, unpriced: 31},
    {model: "relay/gemini-4-neon", requests: 94, failures: 7, input: 1_604_000, output: 97_000, cacheRead: 0, cacheWrite: 0, cost: null, unpriced: 94},
];
