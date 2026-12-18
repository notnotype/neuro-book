/**
 * 网页问答测试要的真实内核事件：用引擎（`askQuestion`，脚本化模型、真实书库）问几轮，把引擎交给观察者的东西原样
 * 收下来，网页的单测拿它们喂数据源与转录，不手写“看起来像”的事件。
 *
 * 收下来的是服务端交给网页的那一份：事件已过防剧透过滤，全读对话第一轮的输入已去掉原文（`qa-service.ts` 的 `projection`）。
 * `batches` 是一轮运行中按发生顺序送出的东西：一批日志事件，或一个不进日志的帧（增量、状态、工具执行完）。
 */

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";

import type {QaKernelFrame} from "../src/contract/contract";
import {withoutFullText} from "../src/qa/engine";
import type {TestBook} from "./api";
import {askScripted, type AskOverrides, type Step} from "./qa";

export type Batch = {readonly events: LogEvent[]} | {readonly frame: QaKernelFrame};

export interface RecordedTurn {
    readonly question: string;
    /** 记录里这一轮的 `logFrom`：这一轮第一条事件的 seq。 */
    readonly logFrom: number;
    readonly batches: readonly Batch[];
    /** 这一轮写下的日志事件（`batches` 里各批的合并）。 */
    readonly events: LogEvent[];
}

export interface RecordedConversation {
    readonly id: string;
    readonly turns: readonly RecordedTurn[];
    /** 整份日志（各轮的事件按 seq 接起来），网页重读对话时 `qa.get` 给的那一份。 */
    readonly events: LogEvent[];
}

export interface PlannedTurn {
    readonly question: string;
    readonly steps: readonly Step[];
    /** 这一轮的其余参数；第一轮可给 `at`、`mode`、`answer`，续问可给 `at`（改阅读位置）与 `signal`。 */
    readonly input?: AskOverrides;
}

/** 按计划问几轮（第二轮起续问同一个对话）。 */
export async function recordConversation(book: TestBook, plan: readonly PlannedTurn[]): Promise<RecordedConversation> {
    let id: string | undefined;
    const turns: RecordedTurn[] = [];
    for (const [index, planned] of plan.entries()) {
        const batches: Batch[] = [];
        const full = index === 0 && planned.input?.mode === "full";
        const shown = (event: LogEvent): LogEvent => (full ? withoutFullText(event, planned.question) : event);
        const {outcome} = await askScripted(book, planned.steps, {
            ...planned.input,
            question: planned.question,
            ...(id === undefined ? {} : {continueFrom: id}),
            onLogEvents: events => batches.push({events: events.map(shown)}),
            // 服务只转发这三类帧（qa-service.ts 的 `onFrame`）。
            onFrame: frame => {
                if (frame.type === "delta" || frame.type === "status" || frame.type === "tool") batches.push({frame});
            },
        });
        id = outcome.result.id;
        turns.push({question: planned.question, logFrom: outcome.result.logFrom!, batches, events: batches.flatMap(batch => ("events" in batch ? batch.events : []))});
    }
    return {id: id!, turns, events: turns.flatMap(turn => turn.events)};
}
