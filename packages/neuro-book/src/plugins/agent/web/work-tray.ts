/**
 * bot 主对话里“派出去的活”那一条的宿主一半（docs/specs/agent/conversation.md 输出 83、84）：从按根借来的树（`dispatch.ts`）算出活，
 * 写成 nb-agent-ui 的 `AgentWorkTrayView`，处理它发出的 `work.*` 动作（停掉、再试、追问、打开子会话、在“会话”视图里看）。
 *
 * 每个对话位置一份，随 `ConversationHost` 挂卸。只在开着的会话是有归属的树根（bot 的主对话）时有活；子会话与普通会话没有这一条。
 * 看一件（经过、停掉、再试、追问）在 `work-detail.ts`，与委托单共用。
 */

import {computed, effectScope, ref, watch} from "vue";
import type {ComputedRef, EffectScope} from "vue";

import type {AgentWorkTrayView, AgentViewAction} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ActivityItem, agentSessionsContract} from "../shared/remote";
import {worksFingerprint, worksOf} from "./dispatch";
import type {DispatchTrees, Work} from "./dispatch";
import type {SessionHost} from "./session-host";
import type {RunResults} from "./subagents-panel";
import {createWorkDetail, createWorkViews} from "./work-detail";
import {workTitle} from "./work-text";
import type {AgentT} from "./work-text";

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

        const views = createWorkViews(deps);
        watch(works, (list) => views.load(list ?? []), {immediate: true});

        const open = ref(false);
        /** 看着这一件时按过叉：不追问它了，换一件或回到清单再进来时重新追问。 */
        const followUpOff = ref<string | null>(null);
        /** 收走时的汇总指纹（这一场）；汇总变了就不再算收走。 */
        const dismissedAs = ref<string | null>(null);
        const item = createWorkDetail({
            works: () => works.value,
            complete: () => works.value !== null,
            revision: () => deps.trees.trees.value.get(root.value ?? "")?.items,
            views,
            remote: deps.remote,
            activity: deps.activity,
            t,
            now: deps.now,
            newId: deps.newId,
            viewInSessions: deps.viewInSessions !== undefined,
            report: deps.report,
        });
        const {current, detail} = item;
        watch(root, (id) => {
            open.value = false;
            item.show(null);
            followUpOff.value = null;
            dismissedAs.value = id === null ? null : dismissals.get(id);
        }, {immediate: true});

        const tray = computed((): AgentWorkTrayView | null => {
            const list = works.value;
            if (list === null || list.length === 0) return null;
            return {
                works: list.map(views.view),
                dismissed: dismissedAs.value !== null && dismissedAs.value === worksFingerprint(list),
                open: open.value || current.value !== null,
                detail: detail.value,
            };
        });

        const followUp = computed(() => {
            const work = current.value;
            return work === null || followUpOff.value === work.id ? null : {title: workTitle(work, t)};
        });

        // ─── 动作 ──────────────────────────────────────────────────────

        function handle(action: AgentViewAction): boolean {
            const typed = action as WorkAction;
            switch (typed.type) {
                case "work.toggle":
                    open.value = typed.open;
                    if (!typed.open) item.show(null);
                    return true;
                case "work.show":
                    item.show(typed.id);
                    followUpOff.value = null;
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
                    item.show(null);
                    return true;
                }
                case "work.stop":
                    void item.stop(typed.id);
                    return true;
                case "work.again":
                    void item.again(typed.id);
                    return true;
                case "work.openSession":
                    deps.host.act({type: "session.select", sessionId: typed.id});
                    return true;
                case "work.viewInSessions":
                    if (root.value !== null) deps.viewInSessions?.(root.value, typed.id);
                    return true;
                case "work.followUp":
                    // 发出去了清掉输入框，被拒时字留在输入框里。
                    void item.followUp(typed.text).then((sent) => {
                        if (sent) deps.host.act({type: "composer.fill", text: ""});
                    });
                    return true;
                case "work.followUpEnd":
                    followUpOff.value = current.value?.id ?? null;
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
                scope.stop();
            },
        };
    })!;
}
