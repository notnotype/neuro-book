/**
 * 回溯带过去的值叫什么（docs/specs/plot/timeline-worldlines-ui.md 输出 33、35）：分叉里存的是地址，界面写字段的显示名。声明从那个人的
 * 条目读，读到之前与字段已经去掉时写地址的最后一段。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

export interface CarryField {
    readonly path: string;
    readonly label: string;
    /** 声明了回溯时保留：不另说时就带。 */
    readonly kept: boolean;
}

export function useCarryFields(reads: CanonReads, who: () => string | null): ComputedRef<readonly CarryField[]> {
    const entry = reads.useRead("entry", () => {
        const id = who();
        return id === null ? null : {id, mode: "planned"};
    });
    return computed(() => Object.entries(entry.value?.data?.declarations ?? {}).flatMap(([namespace, fields]) => fields.map((field) => ({path: `${namespace}.${field.id}`, label: field.label, kept: field.carry === true}))));
}

export const carryLabel = (fields: readonly CarryField[], path: string): string => fields.find((field) => field.path === path)?.label ?? path.slice(path.lastIndexOf(".") + 1);
