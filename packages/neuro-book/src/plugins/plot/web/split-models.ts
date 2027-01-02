/** “拆节拍”设置里展示当前模型用的数据：模型服务的快照与“剧情整理”/“主力”所绑模型的显示名。打开那一页才开始读，之后跟着快照变。 */

import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {computed, shallowRef} from "vue";
import type {Ref} from "vue";

import {createSelectionData} from "nbook/plugins/models/shared/contracts";
import type {ModelChoiceRows, modelsSettingsContract, ModelsSnapshot, SelectionRemote} from "nbook/plugins/models/shared/contracts";

import {SPLIT_ROLE} from "../shared/split-settings";

export interface SplitModels {
    readonly snapshot: Readonly<Ref<ModelsSnapshot | null>>;
    readonly rows: Readonly<Ref<ModelChoiceRows>>;
    /** 模型服务不在或读不出来。 */
    readonly failed: Readonly<Ref<boolean>>;
    /** 页面挂上时调：开始读；上次没读成的再读一遍。 */
    start(): void;
    dispose(): void;
}

const wantedReferences = (snapshot: ModelsSnapshot): string[] => [
    ...new Set(snapshot.roles.filter((role) => (role.id === SPLIT_ROLE || role.id === "main") && role.model !== null).map((role) => role.model!)),
];

export function createSplitModels(remote: RemoteUse<typeof modelsSettingsContract>): SplitModels {
    const snapshot = shallowRef<ModelsSnapshot | null>(null);
    const failed = shallowRef(false);
    const selection = createSelectionData({remote: remote as unknown as SelectionRemote, ref: (initial) => shallowRef(initial), usable: false});
    let release: (() => void) | null = null;
    let starting = false;
    let disposed = false;
    const take = (next: ModelsSnapshot): void => {
        if (disposed) return;
        snapshot.value = next;
        failed.value = false;
        selection.want(wantedReferences(next));
        selection.attach(next);
    };
    const read = async (): Promise<void> => {
        if (release === null) {
            const subscribed = await remote.events.changed.subscribe({}, take);
            if (!subscribed.ok) throw new Error(subscribed.code);
            if (disposed) return subscribed.value.release();
            release = () => subscribed.value.release();
        }
        const found = await remote.snapshot({});
        if (!found.ok) throw new Error(found.code);
        take(found.value);
    };
    return {
        snapshot,
        rows: computed(() => ({rows: selection.rows.value, lookup: selection.lookup.value})),
        failed,
        start: () => {
            if (starting || disposed || (release !== null && snapshot.value !== null)) return;
            starting = true;
            void read().catch(() => void (failed.value = true)).finally(() => void (starting = false));
        },
        dispose: () => {
            disposed = true;
            release?.();
            selection.dispose();
        },
    };
}
