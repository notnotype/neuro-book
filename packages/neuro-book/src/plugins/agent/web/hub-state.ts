/** 会话枢纽的界面状态（docs/specs/agent/conversation.md 输出 82）：看哪些、两段各自收着没有。随插件一份，关掉视图再打开还在；收着哪几段存在本机。 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {computed, ref, shallowRef} from "vue";
import type {Ref, ShallowRef, WritableComputedRef} from "vue";

import type {AgentHubScope} from "@notnotype/nb-agent-ui";

export const HubFoldedSchema = Type.Object({folded: Type.Array(Type.Union([Type.Literal("bots"), Type.Literal("plain")]))}, {additionalProperties: false});
export type HubFolded = Static<typeof HubFoldedSchema>;
type Section = HubFolded["folded"][number];

export interface HubState {
    readonly scope: ShallowRef<AgentHubScope>;
    readonly query: Ref<string>;
    readonly botsOpen: WritableComputedRef<boolean>;
    readonly plainOpen: WritableComputedRef<boolean>;
}

export function createHubState(storage?: {read(): Promise<HubFolded | null>; write(value: HubFolded): void}): HubState {
    const folded = ref<ReadonlySet<Section>>(new Set());
    /** 读回之前用户已经动过：读到的旧值不算数。 */
    let touched = false;
    void storage?.read().then((saved) => {
        if (saved !== null && !touched) folded.value = new Set(saved.folded);
    }).catch(() => undefined);
    const section = (name: Section): WritableComputedRef<boolean> => computed({
        get: () => !folded.value.has(name),
        set: (open) => {
            touched = true;
            const next = new Set(folded.value);
            if (open) next.delete(name);
            else next.add(name);
            folded.value = next;
            storage?.write({folded: [...next]});
        },
    });
    return {scope: shallowRef<AgentHubScope>({kind: "all"}), query: ref(""), botsOpen: section("bots"), plainOpen: section("plain")};
}
