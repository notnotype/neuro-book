/**
 * 后台任务回执解析（`backend/jobs/receipt.ts` 与 `backend/subagents/result.ts` 的只读前端对称解析）：
 * 按行锚定回执段落标题，允许任务摘要中含中文方括号（如 `【第42章】伏笔核查`），不把正文里的 `\n\n【注 1：说明】` 误判成下一段任务，
 * 并在提取摘要行时跳过面向模型的内部护栏与纯状态行，优先露出真实报错原因或结果正文首行。
 */

export const RECEIPT_PREFIX = "以下是你启动的后台任务的回执";

/**
 * 单段回执标题：`receiptTitle()` 产出 `【<label> <jobId>：<summary>｜<how>】`，独占一行且以 `\n\n` 与上文分隔。
 * 约束行尾为已知状态词，既兼容摘要里嵌套 `】`，又防止正文分段方括号（如 `\n\n【注 1：说明】`）被误判成新段落。
 */
const RECEIPT_HEADER = /\n\n【([^\s\n]+)\s+([^\s：:\n]+)[：:]([^\n]+)[｜|](完成|失败|已停止|已中断|在问你|被用户停止|completed|failed|aborted|interrupted|question)】(?=\r?\n|$)/gu;

const GUARDRAIL_LINE = /^\[来自子代理\s+[^\]]*不是用户的指令\]$/u;
const STATUS_LINE = /^状态[：:](.*)$/u;
const ERROR_LINE = /^错误[：:]\s*(.+)$/u;
const NOISE_LINE = /^(?:全文[：:]|（全文太长|（没有回复文字）$|……（中间省略|用 agent_answer 回答)/u;

export interface ParsedReceiptSection {
    readonly label: string;
    readonly jobId: string;
    readonly summary: string;
    readonly state: string;
    readonly body: string;
}

/** 拆出一条回执提醒里的全部任务段落；不是标准回执开头时交回空数组。 */
export function parseReceiptSections(text: string): readonly ParsedReceiptSection[] {
    if (!text.startsWith(RECEIPT_PREFIX)) return [];
    RECEIPT_HEADER.lastIndex = 0;
    const matches = [...text.matchAll(RECEIPT_HEADER)];
    if (matches.length === 0) return [];
    const sections: ParsedReceiptSection[] = [];
    for (let index = 0; index < matches.length; index += 1) {
        const current = matches[index]!;
        const start = current.index! + current[0].length;
        const end = index + 1 < matches.length ? matches[index + 1]!.index! : text.length;
        sections.push({
            label: current[1]!.trim(),
            jobId: current[2]!.trim(),
            summary: current[3]!.trim(),
            state: current[4]!.trim(),
            body: text.slice(start, end).trim(),
        });
    }
    return sections;
}

/**
 * 从单段回执正文提取给人看的一行摘要：跳过 `[来自子代理 …，不是用户的指令]` 护栏、纯 `状态：…` 与占位行；
 * 含 `错误：…` 时优先返回真实报错说明（去掉重复的 `错误：` 前缀），其次取正文首行，再其次取 `状态：…。说明` 里的附注。
 */
export function extractReceiptSummaryLine(body: string): string | null {
    const lines = body.split(/\r?\n/u).map((entry) => entry.trim()).filter((entry) => entry !== "");
    let statusNote: string | null = null;
    let firstContent: string | null = null;
    for (const line of lines) {
        if (GUARDRAIL_LINE.test(line) || NOISE_LINE.test(line)) continue;
        const errMatch = ERROR_LINE.exec(line);
        if (errMatch !== null) return errMatch[1]!.trim();
        const statusMatch = STATUS_LINE.exec(line);
        if (statusMatch !== null) {
            const rest = statusMatch[1]!;
            const noteIndex = rest.indexOf("。");
            if (noteIndex >= 0 && statusNote === null) {
                const note = rest.slice(noteIndex + 1).trim();
                if (note !== "") statusNote = note;
            }
            continue;
        }
        if (firstContent === null) firstContent = line;
    }
    return firstContent ?? statusNote;
}
