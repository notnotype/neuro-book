/**
 * 价钱折成人民币（docs/specs/models/connect.md 输出 15）：汇率与“一个字算一个计费单位”的口径只在这里。目录的单价是每百万计费
 * 单位的美元；读 10 万字 = 输入单价 × 0.1 × 7，写 1 万字 = 输出单价 × 0.01 × 7。只交回数，文字由界面按 `kind` 写。
 */

export const USD_TO_CNY = 7;
/** 读的估算字数与写的估算字数。 */
export const READ_CHARS = 100_000;
export const WRITE_CHARS = 10_000;

export type CnyEstimate =
    | {readonly kind: "none"}
    | {readonly kind: "free"}
    | {readonly kind: "plan"}
    | {readonly kind: "below-cent"}
    /** `yuan` 已按显示规则取整：不到 1 元到分，1 元以上到角（一位小数）。 */
    | {readonly kind: "amount"; readonly yuan: number};

/** 单价（美元每百万）乘上字数，折成人民币；没有单价为 `none`。`free`、`plan` 由调用方按这家的性质先判。 */
export function cnyOf(perMillionUsd: number | null | undefined, chars: number): CnyEstimate {
    if (perMillionUsd === null || perMillionUsd === undefined || !Number.isFinite(perMillionUsd) || perMillionUsd < 0) return {kind: "none"};
    const yuan = (perMillionUsd * chars * USD_TO_CNY) / 1_000_000;
    if (yuan < 0.01) return {kind: "below-cent"};
    return {kind: "amount", yuan: yuan < 1 ? Math.round(yuan * 100) / 100 : Math.round(yuan * 10) / 10};
}

/** 一个模型读 10 万字、写 1 万字各约多少钱；`price` 是目录的四元组 `[输入, 输出, 读缓存, 写缓存]`。 */
export function modelCost(price: readonly [number, number, number, number] | null, place: {readonly local?: boolean; readonly plan?: boolean} = {}): {readonly read: CnyEstimate; readonly write: CnyEstimate} {
    if (place.local === true) return {read: {kind: "free"}, write: {kind: "free"}};
    if (place.plan === true) return {read: {kind: "plan"}, write: {kind: "plan"}};
    return {read: cnyOf(price?.[0], READ_CHARS), write: cnyOf(price?.[1], WRITE_CHARS)};
}
