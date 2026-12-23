/**
 * 看一件派出去的活（docs/specs/agent/conversation.md 输出 84）：一行与详情怎么写、经过随树重读，停掉、再试与追问直接调子会话的远程指令，
 * 不经会话宿主（它只管开着的那个会话）。聊天里“派出去的活”那一条（`work-tray.ts`）与委托单（`delegates.ts`）共用，两处写法与失败语义一致。
 */

import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {ComputedRef} from "vue";

import type {AgentWorkDetailView, AgentWorkView} from "@notnotype/nb-agent-ui";
import {formatListTime} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ActivityItem, agentSessionsContract} from "../shared/remote";
import type {Work} from "./dispatch";
import {duration} from "./subagent-card";
import type {RunResults} from "./subagents-panel";
import {stepSay, workLine, workTitle} from "./work-text";
import type {AgentT} from "./work-text";
import {workSteps} from "./work-steps";
import type {WorkStep} from "./work-steps";

// ─── 一行 ────────────────────────────────────────────────────────────────

export interface WorkViewsDeps {
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "runResult">;
    readonly results: RunResults;
    /** 没成的原因（`runResult` 的错误，写法同输出 43）；没有错误信息时交回 null。 */
    readonly errorText: (result: NonNullable<ReturnType<RunResults["get"]>>) => string | null;
    readonly t: AgentT;
    readonly locale: () => "zh-CN" | "en-US";
    readonly now: () => number;
}

export interface WorkViews {
    /** 取没成的原因：同一次运行只取一次（`RunResults` 记着）。 */
    load(works: readonly Work[]): void;
    line(work: Work): string;
    view(work: Work): AgentWorkView;
}

export function createWorkViews(deps: WorkViewsDeps): WorkViews {
    const errorOf = (sessionId: string, runId: string): string | null => {
        const result = deps.results.get(sessionId, runId);
        return result === undefined ? null : deps.errorText(result);
    };
    const line = (work: Work): string => workLine(work, deps.t, errorOf);
    const timeOf = (work: Work): string => {
        if (work.at <= 0) return "";
        return work.state === "run" ? duration(deps.now() - work.at) : formatListTime(work.at, deps.now(), deps.locale());
    };
    return {
        load: (works) => {
            for (const work of works) {
                if (work.detail.kind !== "error") continue;
                const runId = work.detail.runId;
                deps.results.load(work.id, runId, async () => {
                    const result = await deps.remote.runResult({sessionId: work.id, runId});
                    return result.ok ? result.value : null;
                });
            }
        },
        line,
        view: (work) => ({id: work.id, title: workTitle(work, deps.t), state: work.state, line: line(work), time: timeOf(work)}),
    };
}

// ─── 一件 ────────────────────────────────────────────────────────────────

/** 在做时经过随 `treeChanged` 重读，至多每秒一次（输出 84）。 */
const STEPS_EVERY_MS = 1_000;

export interface WorkDetailDeps {
    readonly works: () => readonly Work[] | null;
    /** 活都读到了没有：读到之前看着的那一件不在，不算它没了。 */
    readonly complete: () => boolean;
    /** 这件活所在的树此刻的内容（引用变了就是变过）：据此重读经过。 */
    readonly revision: (work: Work) => unknown;
    readonly views: WorkViews;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "path" | "abort" | "start" | "resume" | "send">;
    readonly activity: () => readonly ActivityItem[];
    readonly t: AgentT;
    readonly now: () => number;
    readonly newId: () => string;
    readonly viewInSessions: boolean;
    /** 等你拍板的也给“停掉”（委托单）；聊天里那一条只给在做的。 */
    readonly stopWaiting?: boolean;
    readonly report: (code: string, message: string) => void;
}

export interface WorkDetail {
    readonly current: ComputedRef<Work | null>;
    readonly detail: ComputedRef<AgentWorkDetailView | null>;
    /** 换看哪一件（null 是回到清单），上一件没成的话随之拿掉。 */
    show(id: string | null): void;
    /** 这一件上写一句没成的原因。 */
    fail(id: string, text: string): void;
    stop(id: string): Promise<void>;
    /** 再试一次、接着做：与输出 9 的“继续”同一条路，有留着的话按原样放行（`resume{keep}`），没有就 `start`。 */
    again(id: string): Promise<void>;
    /** 追问正在看的那一件：以用户的身份发给子会话；在跑时插话、空闲时开一轮，不带拒绝挂着的事项。交回发出去没有。 */
    followUp(text: string): Promise<boolean>;
}

/** 在调用方的 `effectScope` 里建，随它停。 */
export function createWorkDetail(deps: WorkDetailDeps): WorkDetail {
    const {t, views} = deps;
    const id = ref<string | null>(null);
    const busy = ref<string | null>(null);
    const problem = shallowRef<{readonly id: string; readonly text: string} | null>(null);
    const find = (wanted: string | null): Work | null => (wanted === null ? null : deps.works()?.find((work) => work.id === wanted) ?? null);
    const current = computed(() => find(id.value));

    // 看的那一件没了（树里不在了）：回到清单。
    watch(() => id.value !== null && deps.complete() && current.value === null, (gone) => {
        if (gone) id.value = null;
    });

    const steps = shallowRef<{readonly id: string; readonly items: readonly WorkStep[] | null}>({id: "", items: null});
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastAt = 0;
    let seq = 0;
    async function readSteps(work: Work): Promise<void> {
        const mine = ++seq;
        lastAt = deps.now();
        const read = await deps.remote.path({sessionId: work.id}).catch((error: unknown) => ({ok: false as const, code: String(error)}));
        if (mine !== seq || id.value !== work.id) return;
        if (!read.ok) {
            deps.report("work-steps-failed", `reading path of ${work.id}: ${read.code}`);
            // 读不到时经过只写当前一步（输出 84）。
            steps.value = {id: work.id, items: []};
            return;
        }
        steps.value = {id: work.id, items: workSteps(read.value.items, work.state === "run", stepSay(t), (text) => t("conversation.dispatch.you", {text}))};
    }
    watch(() => [id.value, current.value?.state, current.value?.detail.kind === "step" ? current.value.detail.step?.tool : null, current.value === null ? null : deps.revision(current.value)] as const, ([shown]) => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        const work = current.value;
        if (shown === null || work === null) return;
        if (steps.value.id !== shown) steps.value = {id: shown, items: null};
        const wait = Math.max(0, lastAt + STEPS_EVERY_MS - deps.now());
        if (wait === 0 || steps.value.items === null) void readSteps(work);
        else timer = setTimeout(() => void readSteps(work), wait);
    }, {immediate: true});
    onScopeDispose(() => {
        if (timer !== null) clearTimeout(timer);
    });

    const detail = computed((): AgentWorkDetailView | null => {
        const work = current.value;
        if (work === null) return null;
        const loaded = steps.value.id === work.id ? steps.value.items : null;
        // 读不到路径、读到了却没有调用时，在做的那一件写当前一步。
        const fallback = work.state === "run" && loaded !== null && loaded.length === 0 ? [{id: "now", kind: "tool" as const, text: views.line(work), now: true, failed: false}] : null;
        const shown = (fallback ?? loaded)?.map((step) => (step.failed ? {...step, text: t("conversation.dispatch.failedSuffix", {text: step.text})} : step)) ?? null;
        const result = work.state === "done" ? work.detail.kind === "done" ? work.detail.line : null : work.state === "fail" ? views.line(work) : null;
        return {
            id: work.id,
            steps: shown,
            result,
            actions: {
                stop: (work.state === "run" || (deps.stopWaiting === true && work.state === "wait")) && work.running.length > 0,
                again: work.state === "fail" ? "retry" : work.state === "stop" ? "continue" : null,
                viewInSessions: deps.viewInSessions,
                openSession: true,
            },
            busy: busy.value === work.id,
            problem: problem.value?.id === work.id ? problem.value.text : null,
        };
    });

    const fail = (at: string, text: string): void => {
        problem.value = {id: at, text};
    };
    async function during<T>(work: Work, run: () => Promise<T>): Promise<T> {
        busy.value = work.id;
        problem.value = null;
        try {
            return await run();
        } finally {
            busy.value = null;
        }
    }

    return {
        current,
        detail,
        show: (next) => {
            id.value = next;
            problem.value = null;
        },
        fail,
        stop: async (wanted) => {
            const work = find(wanted);
            if (work === null) return;
            await during(work, async () => {
                for (const run of work.running) {
                    const stopped = await deps.remote.abort({sessionId: run.sessionId, commandId: deps.newId(), runId: run.runId, keepQueue: true});
                    if (!stopped.ok) fail(work.id, t("conversation.dispatch.stopFailed", {code: stopped.code}));
                }
            });
        },
        again: async (wanted) => {
            const work = find(wanted);
            if (work === null) return;
            await during(work, async () => {
                const held = deps.activity().some((item) => item.id === work.id && item.state === "held");
                const result = held
                    ? await deps.remote.resume({sessionId: work.id, commandId: deps.newId(), mode: "keep"})
                    : await deps.remote.start({sessionId: work.id, commandId: deps.newId()});
                if (!result.ok && result.code !== "nothing-to-resume") fail(work.id, t("conversation.dispatch.continueFailed", {code: result.code}));
            });
        },
        followUp: async (text) => {
            const work = current.value;
            if (work === null) return false;
            return during(work, async () => {
                const sent = await deps.remote.send({sessionId: work.id, commandId: deps.newId(), input: {text}, ...(work.state === "run" ? {mode: "steer" as const} : {})});
                if (!sent.ok) fail(work.id, t("conversation.dispatch.followUpFailed", {code: sent.code}));
                return sent.ok;
            });
        },
    };
}
