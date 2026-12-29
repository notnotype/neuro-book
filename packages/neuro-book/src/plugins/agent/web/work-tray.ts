/**
 * bot 主对话里“派出去的活”那一条的宿主一半（docs/specs/agent/conversation.md 输出 83）：从按根借来的树（`dispatch.ts`）算出活，
 * 写成 nb-agent-ui 的一行汇总 `AgentWorkTrayView`，并处理“收走”（`work.dismiss`）。展开清单、看一件、停掉、再试与追问由委托单详情
 * （`delegates.ts`）承接。
 *
 * 每个对话位置一份，随 `ConversationHost` 挂卸。只在开着的会话是有归属的树根（bot 的主对话）时有活；子会话与普通会话没有这一条。
 */

import {computed, effectScope, ref, watch} from "vue";
import type {ComputedRef, EffectScope} from "vue";

import type {AgentWorkTrayView, AgentViewAction} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {agentSessionsContract} from "../shared/remote";
import {worksFingerprint, worksOf} from "./dispatch";
import type {DispatchTrees, Work} from "./dispatch";
import type {SessionHost} from "./session-host";
import type {RunResults} from "./subagents-panel";
import {createWorkViews} from "./work-detail";
import type {AgentT} from "./work-text";

export interface WorkTrayDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner">;
    readonly trees: DispatchTrees;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "path" | "runResult">;
    readonly results: RunResults;
    /** 没成的原因（`runResult` 的错误，写法同输出 43）；没有错误信息时交回 null。 */
    readonly errorText: (result: NonNullable<ReturnType<RunResults["get"]>>) => string | null;
    readonly t: AgentT;
    readonly locale: () => "zh-CN" | "en-US";
    readonly now: () => number;
    /** 收走记录（按会话记在浏览器本地，只记最近 50 场）；测试给替身。 */
    readonly dismissals?: DismissalStore;
    readonly report: (code: string, message: string) => void;
}

export interface WorkTray {
    readonly tray: ComputedRef<AgentWorkTrayView | null>;
    /** 处理 `work.dismiss`；别的动作交回 false，交由委托单或宿主处理。 */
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

        /** 收走时的汇总指纹（这一场）；汇总变了就不再算收走。 */
        const dismissedAs = ref<string | null>(null);
        watch(root, (id) => {
            dismissedAs.value = id === null ? null : dismissals.get(id);
        }, {immediate: true});

        const tray = computed((): AgentWorkTrayView | null => {
            const list = works.value;
            if (list === null || list.length === 0) return null;
            return {
                works: list.map(views.view),
                dismissed: dismissedAs.value !== null && dismissedAs.value === worksFingerprint(list),
                open: false,
                detail: null,
            };
        });

        function handle(action: AgentViewAction): boolean {
            if (action.type !== "work.dismiss") return false;
            const id = root.value;
            const list = works.value;
            if (id === null || list === null) return true;
            const fingerprint = worksFingerprint(list);
            dismissedAs.value = fingerprint;
            dismissals.set(id, fingerprint);
            return true;
        }

        return {
            tray,
            handle,
            dispose: () => {
                release?.();
                release = null;
                scope.stop();
            },
        };
    })!;
}
