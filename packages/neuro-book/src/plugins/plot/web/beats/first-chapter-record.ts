/**
 * 这位作者有没有记过第一章的节拍（docs/specs/plot/author-ui.md“第一次用时的指引”）。按用户记在 `plot.first-chapter`，几台机器共用，不跟作品：开第二本书
 * 的人不用再看一遍怎么写。还没读到、读不出来时都当作不知道，不画指引：宁可新手晚看到一眼，不让写过的人每次打开闪一下。
 */

import {computed, shallowRef} from "vue";
import type {ComputedRef} from "vue";
import {Type} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

/** 面板用的端口。 */
export interface FirstChapter {
    /** 确知还没记过一章。 */
    readonly pending: ComputedRef<boolean>;
    /** 记下第一条节拍时调用；重复调用不写。 */
    done(): void;
}

export const FIRST_CHAPTER_RECORD = defineRecord({
    key: "plot.first-chapter",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({done: Type.Boolean()}, {additionalProperties: false}),
});

export const firstChapterStore = defineStore("plot-first-chapter", ({persist}) => {
    const record = persist(FIRST_CHAPTER_RECORD, {initial: {done: false}});
    return {
        state: {record},
        actions: {
            done: (): void => {
                if (record.display.done) return;
                // 没存上时这次运行里照样不再出现，下次打开再记。
                if (record.save.state === "failed" || record.save.state === "unknown") record.show({done: true});
                else void record.commit(() => ({done: true}));
            },
        },
    };
});

export function firstChapterOf(store: ReturnType<typeof firstChapterStore.create>): FirstChapter {
    return {pending: computed(() => store.state.record.ready && store.state.record.failure === null && !store.state.record.display.done), done: () => store.actions.done()};
}

/** 只在这次运行里记着；`done` 缺省为真，没有存储服务时不画指引。 */
export function memoryFirstChapter(done = true): FirstChapter {
    const value = shallowRef(done);
    return {pending: computed(() => !value.value), done: () => (value.value = true)};
}
