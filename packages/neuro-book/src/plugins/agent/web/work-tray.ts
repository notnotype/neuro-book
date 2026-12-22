/**
 * bot 主对话里“派出去的活”那一条的宿主一半（docs/specs/agent/conversation.md 输出 83、84）：从按根借来的树（`dispatch.ts`）算出活，
 * 写成 nb-agent-ui 的 `AgentWorkTrayView`，处理它发出的 `work.*` 动作（停掉、再试、追问、打开子会话、在“会话”视图里看）。
 *
 * 每个对话位置一份，随 `ConversationHost` 挂卸。只在开着的会话是有归属的树根（bot 的主对话）时有活；子会话与普通会话没有这一条。
 * 停掉、再试与追问都直接调子会话的远程指令，不经会话宿主：会话宿主只管开着的那个会话。
 */

import {computed, effectScope, ref, shallowRef, watch} from "vue";
import type {ComputedRef, EffectScope} from "vue";

import type {AgentWorkDetailView, AgentWorkTrayView, AgentWorkView, AgentViewAction} from "@notnotype/nb-agent-ui";
import {formatListTime} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ActivityItem, agentSessionsContract} from "../shared/remote";
import {worksFingerprint, worksOf} from "./dispatch";
import type {DispatchTrees, Work} from "./dispatch";
import type {SessionHost} from "./session-host";
import {duration} from "./subagent-card";
import type {RunResults} from "./subagents-panel";
import {workLine, workTitle, stepSay} from "./work-text";
import type {AgentT} from "./work-text";
import {workSteps} from "./work-steps";
import type {WorkStep} from "./work-steps";

type WorkAction = Extract<AgentViewAction, {type: `work.${string}`}>;

export interface WorkTrayDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner" | "act">;
    readonly trees: DispatchTrees;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "path" | "abort" | "start" | "resume" | "send" | "runResult">;
    readonly activity: () => readonly ActivityItem[];
    readonly results: RunResults;
    /** 没成的原因（`runResult` 的错误，写法同输出 43）；没有错误信息时交回 null。 */
    readonly errorText: (result: NonNullable<ReturnType<RunResults["get"]>>) => string | null;
    readonly t: AgentT;
    readonly locale: () => "zh-CN" | "en-US";
    readonly now: () => number;
    readonly newId: () => string;
    /** “在会话里看”（输出 82）；书房里没有，不给。 */
    readonly viewInSessions?: (root: string, workId: string) => void;
    /** 收走记录（按会话记在浏览器本地，只记最近 50 场）；测试给替身。 */
    readonly dismissals?: DismissalStore;
    readonly report: (code: string, message: string) => void;
}

export interface WorkTray {
    readonly tray: ComputedRef<AgentWorkTrayView | null>;
    /** 输入框在追问哪一件（标题）；不追问为 null。 */
    readonly followUp: ComputedRef<{readonly title: string} | null>;
    /** 处理 `work.*` 动作；别的动作交回 false。 */
    handle(action: AgentViewAction): boolean;
    dispose(): void;
}

// ─── 收走的记录 ──────────────────────────────────────────────────────────

export interface DismissalStore {
    get(root: string): string | null;
    set(root: string, fingerprint: string): void;
}

const DISMISS_KEY = "nbook.agent.dispatch-dismissed";
/** 只记最近这么多场（输出 83）。 */
export const DISMISS_LIMIT = 50;

/** 存在浏览器本地（`localStorage`）的收走记录：按会话 id 记汇总的指纹，最近的在后，超过 50 场丢最早的。读写失败当没记过。 */
export function localDismissals(storage: Pick<Storage, "getItem" | "setItem"> | null = globalThis.localStorage ?? null): DismissalStore {
    const read = (): [string, string][] => {
        try {
            const parsed: unknown = JSON.parse(storage?.getItem(DISMISS_KEY) ?? "[]");
            return Array.isArray(parsed) ? parsed.filter((entry): entry is [string, string] => Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") : [];
        } catch {
            return [];
        }
    };
    return {
        get: (root) => read().find(([id]) => id === root)?.[1] ?? null,
        set: (root, fingerprint) => {
            const kept = read().filter(([id]) => id !== root);
            kept.push([root, fingerprint]);
            try {
                storage?.setItem(DISMISS_KEY, JSON.stringify(kept.slice(-DISMISS_LIMIT)));
            } catch {
                // 存不下（隐私模式、配额满）：这一场照样收走，刷新后再出现。
            }
        },
    };
}

// ─── 一份 ────────────────────────────────────────────────────────────────

/** 在做时经过随 `treeChanged` 重读，至多每秒一次（输出 84）。 */
const STEPS_EVERY_MS = 1_000;

export function createWorkTray(deps: WorkTrayDeps): WorkTray {
    const scope: EffectScope = effectScope();
    const dismissals = deps.dismissals ?? localDismissals();
    const t = deps.t;

    return scope.run(() => {
        /** 开着的是 bot 的主对话时它的 id（树根）；别的时候为 null。 */
        const root = computed(() => {
            const owner = deps.host.owner.value;
            return owner === null || owner === undefined ? null : deps.host.sessionId.value;
        });
        // 借这个根的树：换根时还旧的、借新的。
        let release: (() => void) | null = null;
        watch(root, (id) => {
            release?.();
            release = id === null ? null : deps.trees.borrow(id);
        }, {immediate: true});

        const works = computed((): Work[] | null => {
            const id = root.value;
            if (id === null) return null;
            const items = deps.trees.trees.value.get(id)?.items ?? null;
            return items === null ? null : worksOf(id, items);
        });

        // 没成的原因：第一次算到这一件时取，同一次运行只取一次（`RunResults` 记着）。
        watch(works, (list) => {
            for (const work of list ?? []) {
                if (work.detail.kind === "error") {
                    const runId = work.detail.runId;
                    deps.results.load(work.id, runId, async () => {
                        const result = await deps.remote.runResult({sessionId: work.id, runId});
                        return result.ok ? result.value : null;
                    });
                }
            }
        }, {immediate: true});
        const errorOf = (sessionId: string, runId: string): string | null => {
            const result = deps.results.get(sessionId, runId);
            return result === undefined ? null : deps.errorText(result);
        };

        const open = ref(false);
        const detailId = ref<string | null>(null);
        /** 看着这一件时按过叉：不追问它了，换一件或回到清单再进来时重新追问。 */
        const followUpOff = ref<string | null>(null);
        const busy = ref<string | null>(null);
        const problem = shallowRef<{readonly id: string; readonly text: string} | null>(null);
        /** 收走时的汇总指纹（这一场）；汇总变了就不再算收走。 */
        const dismissedAs = ref<string | null>(null);
        watch(root, (id) => {
            open.value = false;
            detailId.value = null;
            followUpOff.value = null;
            problem.value = null;
            dismissedAs.value = id === null ? null : dismissals.get(id);
        }, {immediate: true});

        // 看的那一件没了（树里不在了）：回到清单。
        watch(works, (list) => {
            if (detailId.value !== null && list !== null && !list.some((work) => work.id === detailId.value)) detailId.value = null;
        });

        // ─── 经过 ──────────────────────────────────────────────────────

        const steps = shallowRef<{readonly id: string; readonly items: readonly WorkStep[] | null}>({id: "", items: null});
        let stepsTimer: ReturnType<typeof setTimeout> | null = null;
        let lastStepsAt = 0;
        let stepsSeq = 0;
        const current = computed(() => (detailId.value === null ? null : works.value?.find((work) => work.id === detailId.value) ?? null));
        async function readSteps(work: Work): Promise<void> {
            const seq = ++stepsSeq;
            lastStepsAt = deps.now();
            const read = await deps.remote.path({sessionId: work.id}).catch((error: unknown) => ({ok: false as const, code: String(error)}));
            if (seq !== stepsSeq || detailId.value !== work.id) return;
            if (!read.ok) {
                deps.report("work-steps-failed", `reading path of ${work.id}: ${read.code}`);
                // 读不到时经过只写当前一步（输出 84）。
                steps.value = {id: work.id, items: []};
                return;
            }
            steps.value = {id: work.id, items: workSteps(read.value.items, work.state === "run", stepSay(t), (text) => t("conversation.dispatch.you", {text}))};
        }
        watch(() => [detailId.value, current.value?.state, current.value?.detail.kind === "step" ? current.value.detail.step?.tool : null, deps.trees.trees.value.get(root.value ?? "")?.items] as const, ([id]) => {
            if (stepsTimer !== null) clearTimeout(stepsTimer);
            stepsTimer = null;
            const work = current.value;
            if (id === null || work === null) return;
            if (steps.value.id !== id) steps.value = {id, items: null};
            const wait = Math.max(0, lastStepsAt + STEPS_EVERY_MS - deps.now());
            if (wait === 0 || steps.value.items === null) void readSteps(work);
            else stepsTimer = setTimeout(() => void readSteps(work), wait);
        }, {immediate: true});

        // ─── 画什么 ────────────────────────────────────────────────────

        const timeOf = (work: Work): string => {
            if (work.state === "run") return work.at > 0 ? duration(deps.now() - work.at) : "";
            return work.at > 0 ? formatListTime(work.at, deps.now(), deps.locale()) : "";
        };
        const viewOf = (work: Work): AgentWorkView => ({id: work.id, title: workTitle(work, t), state: work.state, line: workLine(work, t, errorOf), time: timeOf(work)});

        const detail = computed((): AgentWorkDetailView | null => {
            const work = current.value;
            if (work === null) return null;
            const loaded = steps.value.id === work.id ? steps.value.items : null;
            // 读不到路径、读到了却没有调用时，在做的那一件写当前一步。
            const fallback = work.state === "run" && loaded !== null && loaded.length === 0 ? [{id: "now", kind: "tool" as const, text: workLine(work, t, errorOf), now: true, failed: false}] : null;
            const shown = (fallback ?? loaded)?.map((step) => (step.failed ? {...step, text: t("conversation.dispatch.failedSuffix", {text: step.text})} : step)) ?? null;
            const result = work.state === "done" ? work.detail.kind === "done" ? work.detail.line : null : work.state === "fail" ? workLine(work, t, errorOf) : null;
            return {
                id: work.id,
                steps: shown,
                result,
                actions: {
                    stop: work.state === "run" && work.running.length > 0,
                    again: work.state === "fail" ? "retry" : work.state === "stop" ? "continue" : null,
                    viewInSessions: deps.viewInSessions !== undefined,
                    openSession: true,
                },
                busy: busy.value === work.id,
                problem: problem.value?.id === work.id ? problem.value.text : null,
            };
        });

        const tray = computed((): AgentWorkTrayView | null => {
            const list = works.value;
            if (list === null || list.length === 0) return null;
            return {
                works: list.map(viewOf),
                dismissed: dismissedAs.value !== null && dismissedAs.value === worksFingerprint(list),
                open: open.value || detailId.value !== null,
                detail: detail.value,
            };
        });

        const followUp = computed(() => {
            const work = current.value;
            return work === null || followUpOff.value === work.id ? null : {title: workTitle(work, t)};
        });

        // ─── 动作 ──────────────────────────────────────────────────────

        const fail = (id: string, text: string): void => {
            problem.value = {id, text};
        };

        async function stop(work: Work): Promise<void> {
            busy.value = work.id;
            problem.value = null;
            try {
                for (const run of work.running) {
                    const stopped = await deps.remote.abort({sessionId: run.sessionId, commandId: deps.newId(), runId: run.runId, keepQueue: true});
                    if (!stopped.ok) fail(work.id, t("conversation.dispatch.stopFailed", {code: stopped.code}));
                }
            } finally {
                busy.value = null;
            }
        }

        /** 再试一次、接着做：与输出 9 的“继续”同一条路，有留着的话按原样放行（`resume{keep}`），没有就 `start`。 */
        async function again(work: Work): Promise<void> {
            busy.value = work.id;
            problem.value = null;
            try {
                const held = deps.activity().some((item) => item.id === work.id && item.state === "held");
                const result = held
                    ? await deps.remote.resume({sessionId: work.id, commandId: deps.newId(), mode: "keep"})
                    : await deps.remote.start({sessionId: work.id, commandId: deps.newId()});
                if (!result.ok && result.code !== "nothing-to-resume") fail(work.id, t("conversation.dispatch.continueFailed", {code: result.code}));
            } finally {
                busy.value = null;
            }
        }

        /** 追问：以用户的身份发给子会话；在跑时插话、空闲时开一轮，不带拒绝挂着的事项。发出去了清掉输入框，被拒时字留在输入框里。 */
        async function followUpWith(text: string): Promise<void> {
            const work = current.value;
            if (work === null) return;
            busy.value = work.id;
            problem.value = null;
            try {
                const sent = await deps.remote.send({sessionId: work.id, commandId: deps.newId(), input: {text}, ...(work.state === "run" ? {mode: "steer" as const} : {})});
                if (sent.ok) deps.host.act({type: "composer.fill", text: ""});
                else fail(work.id, t("conversation.dispatch.followUpFailed", {code: sent.code}));
            } finally {
                busy.value = null;
            }
        }

        const find = (id: string): Work | null => works.value?.find((work) => work.id === id) ?? null;

        function handle(action: AgentViewAction): boolean {
            const typed = action as WorkAction;
            switch (typed.type) {
                case "work.toggle":
                    open.value = typed.open;
                    if (!typed.open) detailId.value = null;
                    return true;
                case "work.show":
                    detailId.value = typed.id;
                    followUpOff.value = null;
                    problem.value = null;
                    if (typed.id !== null) open.value = true;
                    return true;
                case "work.dismiss": {
                    const id = root.value;
                    const list = works.value;
                    if (id === null || list === null) return true;
                    const fingerprint = worksFingerprint(list);
                    dismissedAs.value = fingerprint;
                    dismissals.set(id, fingerprint);
                    open.value = false;
                    detailId.value = null;
                    return true;
                }
                case "work.stop": {
                    const work = find(typed.id);
                    if (work !== null) void stop(work);
                    return true;
                }
                case "work.again": {
                    const work = find(typed.id);
                    if (work !== null) void again(work);
                    return true;
                }
                case "work.openSession":
                    deps.host.act({type: "session.select", sessionId: typed.id});
                    return true;
                case "work.viewInSessions":
                    if (root.value !== null) deps.viewInSessions?.(root.value, typed.id);
                    return true;
                case "work.followUp":
                    void followUpWith(typed.text);
                    return true;
                case "work.followUpEnd":
                    followUpOff.value = detailId.value;
                    return true;
                default:
                    return false;
            }
        }

        return {
            tray,
            followUp,
            handle,
            dispose: () => {
                release?.();
                release = null;
                if (stepsTimer !== null) clearTimeout(stepsTimer);
                scope.stop();
            },
        };
    })!;
}
