/**
 * 条目牵着几条伏笔的来源登记处（`entryForeshadowsKey`）：图鉴墙的计数与左栏筛选的“牵着伏笔”读它。没有来源（没装剧情插件）或还没
 * 读到时是 null，界面不写数、不给这项筛选。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import type {EntryForeshadows, EntryForeshadowSource} from "../shared/contracts";
import {createSourceSlot} from "./source-slot";

export interface EntryForeshadowRegistry extends EntryForeshadows {
    readonly counts: ComputedRef<ReadonlyMap<string, number> | null>;
    want(): void;
}

export function createEntryForeshadows(): EntryForeshadowRegistry {
    const slot = createSourceSlot<EntryForeshadowSource>();
    return {counts: computed(() => slot.source.value?.counts() ?? null), want: slot.want, register: slot.register};
}
