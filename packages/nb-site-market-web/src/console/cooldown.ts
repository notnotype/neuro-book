/**
 * “立即检查”与“重新检查”共用的冷却：`nextManualCheckAt` 非空且还没到时，按钮停用并写还要等多久。
 * 返回还剩几秒（向上取整）；没有冷却或已过返回 0。时间由调用方传入，页面用一个每秒走一次的时钟驱动。
 */
export function cooldownSeconds(nextManualCheckAt: string | null, nowMs: number): number {
    if (nextManualCheckAt === null) return 0;
    const at = Date.parse(nextManualCheckAt);
    if (!Number.isFinite(at)) return 0;
    return Math.max(0, Math.ceil((at - nowMs) / 1000));
}

/** 剩余时间写成 `分:秒`（`4:30`、`0:45`），文字由页面的文案目录包。 */
export function cooldownClock(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
