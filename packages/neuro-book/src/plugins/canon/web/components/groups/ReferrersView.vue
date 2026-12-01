<script setup lang="ts">
/**
 * 查出来的那几块（同名 .md，docs/specs/canon/author-ui.md 输出 60）：经 `context.referrers` 读指向这个条目的条目，折成 `ReferrerList`
 * 的属性。读取在这个组件的 setup 里开，挂在它的作用域上，卸载时释放。
 */
import {computed, shallowRef} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {ComponentViewContext} from "../../component-views";
import {failureText} from "../../failures";
import ReferrerList from "./ReferrerList.vue";
import {REFERRER_SHAPES, type ReferrerShape} from "./referrer-shapes";

const props = defineProps<{context: ComponentViewContext; shape: ReferrerShape}>();

const port = useText();
const shape = REFERRER_SHAPES[props.shape];
const read = props.context.referrers?.(shape.via, "detail" in shape ? shape.detail : undefined) ?? null;
const state = computed(() => read?.state.value ?? null);
// 宿主不给读取（Lab、别的宿主）时当作读到了、空着。什么也没读到就失败才算“失败”；读到过的项留着时，原因写在项下面（`reason`）。
const status = computed<"loading" | "ready" | "failed">(() => {
    if (read === null) return "ready";
    const current = state.value;
    if (current === null || current.loading) return "loading";
    return current.error !== null && current.items.length === 0 ? "failed" : "ready";
});
const reason = computed(() => {
    const error = state.value?.error;
    return error === null || error === undefined ? "" : port.t(failureText(error).text);
});
/* 读取层不报“下一页在途”“重试在途”：在这里按调用记着，在途时两个按钮不可用。 */
const loadingMore = shallowRef(false);
const retrying = shallowRef(false);
const busy = (flag: typeof loadingMore, run: () => Promise<void>): void => {
    if (flag.value) return;
    flag.value = true;
    void run().finally(() => {
        flag.value = false;
    });
};
const loadMore = (): void => {
    if (read !== null) busy(loadingMore, read.more);
};
const retry = (): void => {
    if (read !== null) busy(retrying, read.retry);
};
</script>

<template>
    <div class="min-w-0" :data-referrers="shape.tag">
        <ReferrerList
            :items="state?.items ?? []"
            :state="status"
            :reason="reason"
            :more="state?.more ?? false"
            :loading-more="loadingMore"
            :retrying="retrying"
            @open-entry="(id: string) => props.context.open({kind: 'entry', id})"
            @more="loadMore"
            @retry="retry"
        />
    </div>
</template>
