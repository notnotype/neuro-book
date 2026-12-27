/**
 * 零模型确定性硬门与稳定段落区间映射（docs/specs/writing/pipeline.md 输出 4）：
 * Level 0 直出与 Level 1 每一轮审修强制共用：
 * 1. `stopReason === "stop"` 且非空文本；
 * 2. 无残留 `<think>` 思考标签伪影（`thinkLeak === false`）；
 * 3. 剥除代码块与 Markdown 表格后，对 `>= 400` 码点正文计算 12-gram 重复率严格满足 `rep12 < 0.10`；
 * 4. 去标点与空白折叠后，无长度 `[12, 160]` 码点连续重复 `>= 3` 次的周期死循环（拦截 StyleLab 55 轮循环高分坑）；
 * 5. 指定结尾锚点时核对章末落点。
 * 纯函数，零 `node:*`、`bun:*` 与 DOM 依赖。
 */

import type {DeterministicGateResult, ParagraphSpan} from "./contracts";

const FENCED_CODE_BLOCK = /```[\s\S]*?```/gu;
const MARKDOWN_TABLE_LINE = /^[ \t]*\|.*\|[ \t]*$/gmu;
const PUNCT_AND_SPACE = /[\p{P}\p{S}\s]+/gu;

/** 轻量稳定 FNV-1a 32-bit 十六进制摘要（跨端纯 TS，用于 `paraId` 与快速段落指纹）。 */
export function fnv1aHex(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 将章节正文切分为稳定的半开字符区间段落表 `[startOffset, endOffset)`：
 * 按空行（`\r?\n(?:[ \t]*\r?\n)+`）或单换行分段（中文网文常用单换行或双换行分段，统一按非空行段切分，保留精确 UTF-16 起止偏移，
 * 使区间外一切空行、CRLF/LF 与标题前缀在逆序局部替换后 100% 逐字节保真）。
 */
export function buildParagraphSpans(
    text: string,
    lockedParagraphTexts?: ReadonlySet<string>,
): ParagraphSpan[] {
    const spans: ParagraphSpan[] = [];
    const linePattern = /[^\r\n]+/gu;
    let match: RegExpExecArray | null;
    while ((match = linePattern.exec(text)) !== null) {
        const raw = match[0];
        if (raw.trim() === "") continue;
        const index = spans.length;
        const startOffset = match.index;
        const endOffset = startOffset + raw.length;
        const hash = fnv1aHex(raw);
        const paraId = `p${String(index + 1).padStart(3, "0")}_${hash}`;
        const isLocked = lockedParagraphTexts !== undefined && (lockedParagraphTexts.has(raw) || lockedParagraphTexts.has(raw.trim()));
        spans.push({
            paraId,
            index,
            startOffset,
            endOffset,
            hash,
            ...(isLocked ? {lockedBy: "human"} : {}),
        });
    }
    return spans;
}

export interface HardGateEvaluationInput {
    readonly text: string;
    readonly stopReason: DeterministicGateResult["stopReason"];
    readonly thinkLeakFromStream?: boolean;
    readonly endingAnchor?: string;
    readonly targetWords?: number;
}

export function evaluateDeterministicHardGate(input: HardGateEvaluationInput): DeterministicGateResult {
    const trimmed = input.text.trim();
    const stopReasonOk = input.stopReason === "stop" && trimmed.length > 0;
    const thinkLeak = input.thinkLeakFromStream === true || /<\/?think\b/iu.test(input.text);

    // 剥除代码块与表格后再计算自然语言正文的复读与周期死循环，避免合法表格边框产生误报。
    const proseOnly = input.text
        .replace(FENCED_CODE_BLOCK, " ")
        .replace(MARKDOWN_TABLE_LINE, " ");

    const proseCodepoints = [...proseOnly.replace(/\s+/gu, "")];
    const charCount = [...trimmed.replace(/\s+/gu, "")].length;

    const rep12 = computeRep12(proseCodepoints);
    const rep12Ok = rep12 < 0.10;

    const foldedCodepoints = [...proseOnly.replace(PUNCT_AND_SPACE, "")];
    const periodicLoop = hasTandemRepeat(foldedCodepoints, 12, 160, 3);

    let endingAnchorOk = true;
    if (input.endingAnchor !== undefined && input.endingAnchor.trim() !== "") {
        const expectedFolded = input.endingAnchor.replace(PUNCT_AND_SPACE, "");
        if (expectedFolded.length > 0) {
            const tailWindow = foldedCodepoints.slice(-Math.max(expectedFolded.length * 4, 80)).join("");
            endingAnchorOk = tailWindow.includes(expectedFolded);
        }
    }

    const hardPassed = stopReasonOk && !thinkLeak && rep12Ok && !periodicLoop && endingAnchorOk;

    let charRangeStatus: DeterministicGateResult["charRangeStatus"] = "ok";
    if (input.targetWords !== undefined && input.targetWords > 0) {
        const lower = Math.floor(input.targetWords * 0.7);
        const upper = Math.ceil(input.targetWords * 1.35);
        if (charCount < lower || charCount > upper) {
            charRangeStatus = "needs_author_decision";
        }
    }

    return {
        stopReason: input.stopReason,
        stopReasonOk,
        thinkLeak,
        rep12,
        rep12Ok,
        periodicLoop,
        endingAnchorOk,
        hardPassed,
        charCount,
        charRangeStatus,
    };
}

function computeRep12(codepoints: readonly string[]): number {
    if (codepoints.length < 400) return 0;
    const n = 12;
    const total = codepoints.length - n + 1;
    if (total <= 0) return 0;
    const unique = new Set<string>();
    for (let i = 0; i < total; i++) {
        unique.add(codepoints.slice(i, i + n).join(""));
    }
    return Number((1 - unique.size / total).toFixed(6));
}

/**
 * 精确检测码点序列中是否存在周期 `L ∈ [minPeriod, maxPeriod]` 连续重复 `>= minRepeats` 次的串联死循环。
 * 对每个固定周期 `L`，当且仅当连续 `(minRepeats - 1) * L` 个位置满足 `seq[i] === seq[i - L]` 时存在 `minRepeats` 连重，
 * 零子串分配、线性时间，可瞬时捕获任意 12..160 字周期循环（如 StyleLab 实测 46 字 × 55 轮死循环）。
 */
export function hasTandemRepeat(
    codepoints: readonly string[],
    minPeriod = 12,
    maxPeriod = 160,
    minRepeats = 3,
): boolean {
    const len = codepoints.length;
    if (len < minPeriod * minRepeats) return false;
    const cappedMax = Math.min(maxPeriod, Math.floor(len / minRepeats));
    for (let period = minPeriod; period <= cappedMax; period++) {
        const neededMatches = (minRepeats - 1) * period;
        let run = 0;
        for (let i = period; i < len; i++) {
            if (codepoints[i] === codepoints[i - period]) {
                run += 1;
                if (run >= neededMatches) return true;
            } else {
                run = 0;
            }
        }
    }
    return false;
}
