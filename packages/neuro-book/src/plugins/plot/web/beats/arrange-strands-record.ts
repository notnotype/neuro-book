/**
 * 跨章伏笔抽屉的开合与高（docs/specs/plot/chapter-arrange.md 输出 28）：按作品记在本机的项目分区记录 `plot.arrange-strands`，缺省收着。
 * 只是个人的显示偏好，不进作品设置。记录读不出、坏了时按收着；保存暂停（失败、结果未知）期间只改显示，不重试也不提示。
 */

import {computed, shallowReactive} from "vue";
import type {ComputedRef} from "vue";
import {Type} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

export interface ArrangeStrandsValue {
    readonly open: boolean;
    /** 作者拖出来的行数；null 是没拖过，按条数定。 */
    readonly rows: number | null;
}

/** 编排页用的端口：此刻的值（响应式）与改几项。 */
export interface ArrangeStrandsPrefs {
    readonly value: ComputedRef<ArrangeStrandsValue>;
    set(patch: Partial<ArrangeStrandsValue>): void;
}

const INITIAL: ArrangeStrandsValue = {open: false, rows: null};

export const ARRANGE_STRANDS_RECORD = defineRecord({
    key: "plot.arrange-strands",
    scope: "project",
    locality: "local",
    version: 1,
    schema: Type.Object({open: Type.Boolean(), rows: Type.Union([Type.Integer({minimum: 1}), Type.Null()])}, {additionalProperties: false}),
});

export const arrangeStrandsStore = defineStore("plot-arrange-strands", ({persist}) => {
    const strands = persist(ARRANGE_STRANDS_RECORD, {initial: {...INITIAL}});
    return {
        state: {strands},
        actions: {
            set: (patch: Partial<ArrangeStrandsValue>): void => {
                const next = (value: ArrangeStrandsValue): {open: boolean; rows: number | null} => ({open: value.open, rows: value.rows, ...patch});
                if (strands.save.state === "failed" || strands.save.state === "unknown") strands.show(next(strands.display));
                else void strands.commit(next);
            },
        },
    };
});

export function arrangeStrandsOf(store: ReturnType<typeof arrangeStrandsStore.create>): ArrangeStrandsPrefs {
    return {value: computed(() => store.state.strands.display), set: (patch) => store.actions.set(patch)};
}

/** 没有存储服务、没有绑定作品时：只在这次运行里记着。 */
export function memoryArrangeStrands(initial: Partial<ArrangeStrandsValue> = {}): ArrangeStrandsPrefs {
    const state = shallowReactive<{open: boolean; rows: number | null}>({...INITIAL, ...initial});
    return {value: computed(() => ({open: state.open, rows: state.rows})), set: (patch) => void Object.assign(state, patch)};
}
