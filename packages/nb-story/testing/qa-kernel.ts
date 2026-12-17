/**
 * 新内核问答的测试工具：样例书上的一问（状态、读原文账本、工具），以及把 `storyQaTools` 交给 `createTestSession` 的转换。
 * 引擎换到新内核之前，验收门（tests/kernel-acceptance）与 `src/qa` 的新符号单测共用这一份。
 */

import type {QaAnswerMode} from "../src/contract/qa-record";
import type {PositionInput} from "../src/core/position";
import {ReadLedger} from "../src/qa/read-ledger";
import {resolveReach, type Reach} from "../src/qa/reach";
import {storyQaTools, type QaToolState, type StoryQaTools} from "../src/qa/tools";
import type {TestTool} from "@notnotype/nb-harness/kernel/testing";
import type {TestBook} from "./api";

/** 阅读位置 38.57：夏桃桃第 60 章之后才出场，位置之前搜不到；苏天晴在位置之前就有。 */
export const AT_38_57 = {chapter: 38, paragraph: 57};

/** 问答 Profile 的初始输入（与 `AT_38_57` 一致）。 */
export const QA_INITIAL = {title: "我的狐狸女友是魔法少女", at: "38.57", mode: "graph", maxChapters: 3, answer: "structured"} as const;

export interface TestQuestion {
    readonly state: QaToolState;
    readonly reach: Reach;
    readonly tools: StoryQaTools;
}

/** 一问的状态与新内核的工具：读到 `at` 为止、一问最多读 3 章，全读关着。 */
export async function openQuestion(book: TestBook, options: {at?: PositionInput; answer?: QaAnswerMode; features?: Partial<Reach["features"]>} = {}): Promise<TestQuestion> {
    const session = await book.api.openBook("fox");
    const reach = await resolveReach(session, options.at ?? AT_38_57);
    const state: QaToolState = {
        book: session,
        at: reach.at,
        graphAt: reach.graphAt,
        reach,
        staleGraph: null,
        ledger: new ReadLedger({paragraphs: reach.paragraphs, at: reach.at, maxChapters: 3, readAll: false}),
        answer: null,
    };
    return {state, reach, tools: storyQaTools(state, {...reach.features, ...options.features}, options.answer ?? "structured")};
}

/** `StoryQaTools` → `createTestSession` 要的工具表；`hold` 让某个工具在执行前停住，直到测试放行（测中止）。 */
export function testToolsOf(tools: StoryQaTools, hold?: {tool: string; until: Promise<void>; started: () => void}): TestTool[] {
    return tools.declarations.map(declaration => ({
        ...declaration,
        create: () => {
            const implementation = tools.create(declaration.id);
            if (hold === undefined || declaration.id !== hold.tool) return implementation;
            return {
                async execute(args, context) {
                    hold.started();
                    await hold.until;
                    return implementation.execute(args, context);
                },
            };
        },
    }));
}
