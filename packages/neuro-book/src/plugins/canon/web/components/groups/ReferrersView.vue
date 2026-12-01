<script setup lang="ts">
/**
 * 查出来的那几块（同名 .md，docs/specs/canon/author-ui.md 输出 60）：经 `context.referrers` 读指向这个条目的条目，折成 `ReferrerList`
 * 的属性。读取在这个组件的 setup 里开，挂在它的作用域上，卸载时释放。
 */
import {computed} from "vue";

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
// 宿主不给读取（Lab、别的宿主）时当作读到了、空着。
const status = computed<"loading" | "ready" | "failed">(() => {
    if (read === null) return "ready";
    const current = state.value;
    if (current === null || current.loading) return "loading";
    // 读到过的项留着时照样画行：失败只在什么也没有时占这一块。
    return current.error !== null && current.items.length === 0 ? "failed" : "ready";
});
const reason = computed(() => {
    const error = state.value?.error;
    return error === null || error === undefined ? "" : port.t(failureText(error).text);
});
</script>

<template>
    <div class="min-w-0" :data-referrers="shape.tag">
        <ReferrerList
            :items="state?.items ?? []"
            :state="status"
            :reason="reason"
            :more="state?.more ?? false"
            @open-entry="(id: string) => props.context.open({kind: 'entry', id})"
            @more="read?.more()"
            @retry="read?.retry()"
        />
    </div>
</template>
