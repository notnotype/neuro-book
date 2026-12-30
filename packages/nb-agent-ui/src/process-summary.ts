import type {Text} from "@notnotype/nb-ui/text";

import {agentRef} from "./text";
import type {ChainSummary, TurnMetrics} from "./conversation-turns";

/** 摘要行的文案：概括各段与危险色提醒，调用方翻译后用“ · ”连接。 */
export type ProcessDescription = {
    parts: Text[];
    alert: Text | null;
};

/** 读和改写成一句话；两者都有时共用“文件”，读起来像人说的而不是统计表。 */
function filesPhrase(read: number, changed: number): Text | null {
    if (read > 0 && changed > 0) {
        // 英文的单复数按读了几个文件选，目录的复数只认 `count`，所以另传一份。
        return agentRef("process.files.readChanged", {read, changed, count: read});
    }
    if (read > 0) {
        return agentRef("process.files.read", {count: read});
    }
    if (changed > 0) {
        return agentRef("process.files.changed", {count: changed});
    }
    return null;
}

function failedAlert(failed: number): Text | null {
    return failed > 0 ? agentRef("process.failed", {count: failed}) : null;
}

/** 一条思维链：思考、读改了哪些文件、其余操作的次数；什么都没有时退回“过程”。 */
export function describeChain(summary: ChainSummary): ProcessDescription {
    const parts: Text[] = [];
    if (summary.thinking) {
        parts.push(agentRef("process.thinking"));
    }
    const files = filesPhrase(summary.filesRead, summary.filesChanged);
    if (files !== null) {
        parts.push(files);
    }
    // 渲染器自己的一句（“改了设定”）与文件数并列；“另有”只在前面已经有话时才说。
    parts.push(...summary.phrases);
    if (summary.others > 0) {
        parts.push(agentRef(files === null && summary.phrases.length === 0 ? "process.actions" : "process.others", {count: summary.others}));
    }
    if (parts.length === 0) {
        parts.push(agentRef("process.fallback"));
    }
    return {parts, alert: failedAlert(summary.failed)};
}

/**
 * 有子调用的卡片的副标题里关于子调用的几段（docs/specs/ui/agent-conversation-view.md“有子调用的调用”）：运行中写已经调了几次，
 * 结束后写一共调了几次、读改了几个文件。正在调的那一个由调用方按渲染器写。
 */
export function describeChildren(count: number, files: {read: number; changed: number}, running: boolean): Text[] {
    if (running) return [agentRef("process.children.calling", {count})];
    const phrase = filesPhrase(files.read, files.changed);
    return [agentRef("process.children.called", {count}), ...(phrase === null ? [] : [phrase])];
}

/** 整轮过程：以“过程”开头，写总操作次数、模型请求次数与读改文件数，让人判断值不值得展开。`minorIndex` 是放不下时先省的那一段（模型调用次数）。 */
export function describeTurn(metrics: TurnMetrics): ProcessDescription & {readonly minorIndex: number | null} {
    const parts: Text[] = [agentRef("process.fallback")];
    let minorIndex: number | null = null;
    if (metrics.steps > 0) {
        parts.push(agentRef("process.actions", {count: metrics.steps}));
    }
    if (metrics.requests > 0) {
        minorIndex = parts.length;
        parts.push(agentRef("process.requests", {count: metrics.requests}));
    }
    const files = filesPhrase(metrics.filesRead, metrics.filesChanged);
    if (files !== null) {
        parts.push(files);
    }
    parts.push(...metrics.phrases);
    return {parts, minorIndex, alert: failedAlert(metrics.failed)};
}

// ─── 轮末用量 ───────────────────────────────────────────────────────────

export function formatDuration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatTokens(value: number): string {
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

/** 不到一分钱的费用多留两位，免得都显示成 0.00；免费就是 0。 */
export function formatCost(value: number, currency: "USD" | "CNY"): string {
    const symbol = currency === "CNY" ? "¥" : "$";
    if (value === 0) return `${symbol}0`;
    return `${symbol}${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}`;
}
