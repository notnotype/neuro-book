/**
 * 拆粗纲的流程与窗口用的几个动作（docs/specs/plot/split.md 输出 1、2、10）。运行、停止、进度、重启以后的记录与后台任务那一行都归
 * `nbook.workflow`；这里只说有哪几步，并把“开始、停下、写完收掉”换成对那次运行的操作。
 *
 * 流程的最后停在提问上等窗口来写：窗口写成了才答，写到一半关掉的窗口留下的运行还在等，下一个窗口接着写；重复写由写入时的核对挡住。
 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {FlowError} from "nbook/plugins/workflow/shared/contracts";
import type {FlowDefinition, FlowOutcome, FlowRun, JsonValue, WorkflowHost} from "nbook/plugins/workflow/shared/contracts";

import {withExtra} from "../core/split/prompt";
import {SPLIT_ASK, SPLIT_FAILURES, SPLIT_FLOW, splitKey, SplitResultSchema} from "../shared/split";
import type {plotSplitContract, SplitInput, SplitPrompt, SplitResult} from "../shared/split";
import {SPLIT_ROLE} from "../shared/split-settings";
import type {SplitChoices} from "../shared/split-settings";

const CHECK = "check";
/** 一次请求加宿主的两次重发。 */
const MAX_CALLS = 3;

type Reply<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly code: string; readonly detail?: unknown};
/** 项目那边的两步。 */
export interface SplitWork {
    prompt(project: string, input: SplitInput): Promise<Reply<SplitPrompt | null>>;
    check(project: string, input: SplitInput & {readonly refs: SplitPrompt["refs"]; readonly reply: string; readonly cut: boolean}): Promise<Reply<Pick<SplitResult, "beats" | "half" | "passed" | "seen" | "rows"> & {readonly readable: boolean}>>;
}

/** 读设置里的选择（`split-settings.ts`）；设置服务不在时是缺省的。 */
export type ReadSplitChoices = () => SplitChoices;

/** 合同里的值都是可序列化的 JSON；只是类型上没有索引签名。 */
const json = (value: unknown): JsonValue => value as JsonValue;

function worldRead<T>(reply: Reply<T>): T {
    if (reply.ok) return reply.value;
    const detail = reply.detail as {readonly code?: unknown} | null | undefined;
    throw new FlowError(SPLIT_FAILURES.world, typeof detail?.code === "string" ? detail.code : reply.code);
}

export function splitFlow(work: SplitWork, choices: ReadSplitChoices): FlowDefinition {
    return {
        id: SPLIT_FLOW,
        version: 1,
        title: {"zh-CN": "粗纲拆成节拍", "en-US": "Split the draft into beats"},
        // 成了就在节拍里，不在清单里再留一行。
        hideSucceeded: true,
        defaultDurability: "durable",
        defaultMaxCalls: MAX_CALLS,
        phases: {
            read: {"zh-CN": "读粗纲和设定", "en-US": "Reading the draft and the world"},
            split: {"zh-CN": "正在拆", "en-US": "Splitting"},
            check: {"zh-CN": "对上人物和设定", "en-US": "Matching people and settings"},
        },
        asks: {[SPLIT_ASK]: {answer: Type.Object({}, {additionalProperties: false}), title: {"zh-CN": "拆好了，打开这一章就写进节拍", "en-US": "Ready. Open the chapter to add the beats"}}},
        steps: {
            prompt: {
                kind: "read",
                label: "读粗纲和设定",
                run: (input, context) => context.withBook(async (project) => {
                    const prompt = worldRead(await work.prompt(project, input as unknown as SplitInput));
                    if (prompt === null) throw new FlowError(SPLIT_FAILURES.empty, "nothing left to split");
                    // 设置在这一步读一次、随结果记下：这次拆分里后面的重发都照它，中途改设置从下一次起算。
                    const {model, extra} = choices();
                    return json({...prompt, user: withExtra(prompt.user, extra), model});
                }),
            },
            split: {
                kind: "model",
                label: "拆成节拍",
                run: async (input, context) => {
                    const {system, user, maxTokens, model} = input as unknown as SplitPrompt & {readonly model: string};
                    const reply = await context.generate({...(model === "" ? {role: SPLIT_ROLE} : {model}), system, user, maxTokens, stream: {channel: "main"}, returnOnLength: true});
                    return {text: reply.text, cut: reply.stopReason === "length"};
                },
            },
            [CHECK]: {
                kind: "read",
                label: "对上人物和设定",
                run: (input, context) => context.withBook(async (project) => {
                    const checked = worldRead(await work.check(project, input as unknown as Parameters<SplitWork["check"]>[1]));
                    if (!checked.readable) throw new FlowError(SPLIT_FAILURES.unreadable, "no line of the reply could be read");
                    if (checked.beats.length === 0) throw new FlowError(SPLIT_FAILURES.empty, "the reply has no beats");
                    const {chapter, line, again} = input as unknown as SplitInput;
                    const {beats, half, passed, seen, rows} = checked;
                    return json({chapter, line, again, beats, half, passed, seen, rows} satisfies SplitResult);
                }),
            },
        },
        run: async (flow, input) => {
            flow.phase("read");
            const prompt = await flow.step<JsonValue>("prompt", input);
            flow.phase("split");
            const reply = await flow.step<{readonly text: string; readonly cut: boolean}>("split", prompt);
            flow.phase("check");
            const result = await flow.step<JsonValue>(CHECK, json({...(input as object), refs: (prompt as unknown as SplitPrompt).refs, reply: reply.text, cut: reply.cut}));
            await flow.ask(SPLIT_ASK, result);
            return null;
        },
    };
}

/** 停下、中断、失败与接不上的：什么都没写，重新拆时直接放弃。 */
const isLive = (run: {readonly state: string}): boolean => run.state === "running" || run.state === "waiting";
const refused = (code: string) => ({ok: false as const, code: "refused" as const, detail: {code}});

export function remoteSplit(flows: WorkflowHost, models: ModelPort | null, choices: ReadSplitChoices): RemoteImplementation<typeof plotSplitContract> {
    /** 还在途的停下收尾（按运行号）：同章马上再开拆时必须等它落停，不能把正被放弃的旧运行当成活的交回去。 */
    const stopping = new Map<string, Promise<FlowOutcome<unknown>>>();
    const find = async (project: string, run: string): Promise<FlowOutcome<FlowRun>> => {
        const found = await flows.get(run);
        return found.ok && found.value.summary.project !== project ? {ok: false, code: "unknown-run", detail: run} : found;
    };
    return {
        methods: {
            start: async ({project, requestId, window, name, ...input}) => {
                const chosen = choices().model;
                const model = models?.resolve({settings: {model: chosen === "" ? null : chosen, effort: null, approvalMode: "ask", readOnly: true}, purpose: "background", profile: SPLIT_FLOW, ...(chosen === "" ? {role: SPLIT_ROLE} : {})}) ?? {ok: false as const, code: "no-model"};
                // 单独给拆节拍选的用不了，不是没接模型：说清是哪一个，也不悄悄换成“主力”。
                if (!model.ok && chosen !== "" && models !== null) return refused(model.code === "no-credentials" ? model.code : SPLIT_FAILURES.model);
                if (!model.ok) return {ok: false, code: "unconfigured", detail: {code: model.code}};
                const listed = await flows.list(project);
                if (!listed.ok) return refused(listed.code);
                const key = splitKey(input.chapter);
                for (const run of listed.value) {
                    if (run.concurrencyKey !== key || run.endedAt !== null) continue;
                    const pendingStop = stopping.get(run.run);
                    if (pendingStop !== undefined) {
                        const dropped = await pendingStop;
                        if (!dropped.ok && dropped.code !== "ended" && dropped.code !== "unknown-run") return refused(dropped.code);
                        continue;
                    }
                    if (isLive(run)) return {ok: true, value: {run: run.run}};
                    const dropped = await flows.abandon(run.run);
                    if (!dropped.ok && dropped.code !== "ended") return refused(dropped.code);
                }
                const startOnce = () => flows.start({flow: SPLIT_FLOW, project, requestId, concurrencyKey: key, origin: window, note: name ?? `第 ${input.chapter} 章`, input: json(input)});
                let started = await startOnce();
                if (!started.ok && started.code === "already-active" && started.run !== undefined) {
                    const pendingStop = stopping.get(started.run);
                    if (pendingStop !== undefined) {
                        await pendingStop;
                        started = await startOnce();
                    }
                }
                if (started.ok) return {ok: true, value: {run: started.value.run}};
                // 另一个窗口抢先开始了：看它的。
                return started.code === "already-active" && started.run !== undefined ? {ok: true, value: {run: started.run}} : refused(started.code);
            },
            stop: async ({project, run}) => {
                const existing = stopping.get(run);
                if (existing !== undefined) {
                    const dropped = await existing;
                    return dropped.ok || dropped.code === "ended" ? {ok: true, value: null} : refused(dropped.code);
                }
                const task = (async (): Promise<FlowOutcome<unknown>> => {
                    const found = await find(project, run);
                    if (!found.ok) return found;
                    if (found.value.summary.state === "running") await flows.stop(run);
                    return flows.abandon(run);
                })().finally(() => {
                    if (stopping.get(run) === task) stopping.delete(run);
                });
                stopping.set(run, task);
                const dropped = await task;
                return dropped.ok || dropped.code === "ended" ? {ok: true, value: null} : refused(dropped.code);
            },
            result: async ({project, run}) => {
                const found = await find(project, run);
                if (!found.ok) return refused(found.code);
                const {summary, shown} = found.value;
                if (summary.state !== "waiting" || summary.ask?.name !== SPLIT_ASK) return {ok: true, value: null};
                return Value.Check(SplitResultSchema, shown) ? {ok: true, value: shown} : refused("incompatible");
            },
            lines: async ({project, run}) => {
                const found = await find(project, run);
                if (!found.ok) return refused(found.code);
                const records = await flows.records(run);
                if (!records.ok) return refused(records.code);
                const checked = records.value.flatMap((record) => (record.kind === "step" && record.name === CHECK ? [record.value] : [])).at(-1);
                return {ok: true, value: checked !== undefined && Value.Check(SplitResultSchema, checked) ? checked.beats.map((beat) => beat.text) : null};
            },
            finish: async ({project, run}) => {
                const found = await find(project, run);
                if (!found.ok) return refused(found.code);
                const {ask} = found.value.summary;
                if (ask === null) return {ok: true, value: null};
                const answered = await flows.answer({run, ask: ask.id, answer: {}});
                return answered.ok || answered.code === "not-waiting" || answered.code === "ended" ? {ok: true, value: null} : refused(answered.code);
            },
        },
        events: {},
    };
}
