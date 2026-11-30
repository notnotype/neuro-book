/**
 * 问卷测试用的样本：一份合格的问卷内容（四种题型各一道）、它的原文答卷，经真实 `nbook.storage` 打开的问卷状态记录，以及让记录写不进的包装。不含断言。
 */

import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import {updateRecord} from "nbook/shared/storage";
import type {RecordHandle} from "nbook/shared/storage";

import {composeResponse} from "../shared/compose";
import {FEEDBACK_PLUGIN, FEEDBACK_STATE} from "../shared/contracts";
import type {FeedbackState, StoredSurvey} from "../shared/contracts";

export const DAY = 86_400_000;

/** 到秒的 UTC 写法（protocol 的时刻格式）。 */
export function at(ms: number): string {
    return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

/** 一份合格的问卷内容；截止时刻在 `closesAt`。 */
export function surveyContent(closesAt: number, overrides: Partial<SurveyContent> = {}): SurveyContent {
    return {
        title: "冬季调查",
        intro: "",
        closesAt: at(closesAt),
        audience: {},
        questions: [
            {id: "genre", kind: "single", prompt: "写什么？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}]},
            {id: "features", kind: "multi", prompt: "用什么？", required: false, maxChoices: 2, options: [{id: "editor", label: "编辑"}, {id: "agent", label: "Agent"}]},
            {id: "overall", kind: "rating", prompt: "怎么样？", required: true, lowLabel: "", highLabel: ""},
            {id: "wish", kind: "text", prompt: "说说看", required: false, maxLength: 100},
        ],
        ...overrides,
    };
}

/** 本机清单里的一份问卷（`id` 由调用方给）。 */
export function storedSurvey(id: string, closesAt: number, overrides: Partial<SurveyContent> = {}): StoredSurvey {
    const content = surveyContent(closesAt, overrides);
    return {id, title: content.title, intro: content.intro, closesAt: content.closesAt ?? at(closesAt), audience: content.audience, questions: content.questions} as StoredSurvey;
}

/** 窗口交来的原文：必答题都答了，不附环境。 */
export function rawAnswer(surveyId: string): string {
    return composeResponse({survey: {id: surveyId, questions: surveyContent(0).questions}, answers: {genre: "long", overall: 4}, environment: null});
}

/**
 * 经真实 `nbook.storage`（`storageWorld`：真实服务端、真实 SQLite）以问卷的身份打开状态记录；`close` 停掉场地。
 */
export async function openStateRecord(root: string): Promise<{readonly handle: RecordHandle<FeedbackState>; close(): Promise<void>}> {
    let handle: RecordHandle<FeedbackState> | null = null;
    const owner: PluginDefinition = {id: FEEDBACK_PLUGIN, entries: [{
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: storageKey}],
        activate: async (context) => {
            const opened = await context.services.require(storageKey).open(FEEDBACK_STATE);
            if (!opened.ok) throw new Error(`feedback state did not open: ${opened.detail}`);
            handle = opened.handle;
            return {};
        },
    }]};
    const world = await storageWorld(root, [owner]);
    // 赋值在激活回调里，类型检查看不到，按声明的类型读。
    const opened = handle as RecordHandle<FeedbackState> | null;
    if (opened === null) throw new Error("the feedback state owner did not activate");
    return {
        handle: opened,
        close: async () => {
            for (const result of await world.close()) if (result.status !== "closed") throw new Error(`an instance did not close: ${JSON.stringify(result)}`);
        },
    };
}

/**
 * 真实记录句柄外包一层：`writes.fail` 为真时 `save` 以存储真实会报的 `io-error` 失败（同 `stats/testing/world.ts` 的 `faultyStorage`），
 * 读照常；`update` 照存储的规则由 `read` 与 `save` 组成。
 */
export function failingWrites<T>(real: RecordHandle<T>, writes: {fail: boolean}): RecordHandle<T> {
    const handle: RecordHandle<T> = {
        read: () => real.read(),
        save: (value, options) => (writes.fail ? Promise.resolve({ok: false, code: "io-error", detail: "injected by the test"} as const) : real.save(value, options)),
        remove: (options) => real.remove(options),
        reset: (value, options) => real.reset(value, options),
        subscribe: (listener, options) => real.subscribe(listener, options),
        update: (change, options) => updateRecord(handle, change, options),
    };
    return handle;
}
