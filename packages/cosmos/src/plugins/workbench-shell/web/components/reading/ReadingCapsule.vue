<script setup lang="ts">
import {computed} from "vue";

import {Button, DropdownMenu} from "@notnotype/nb-ui/components";

import type {PushTargetChoice} from "../../data/source";
import {useCosmosText} from "../../text";

const props = defineProps<{
    progress: number;
    canRate: boolean;
    canShare: boolean;
    researchOpen: boolean;
    pushing: boolean;
    /** 不为 null 时打开目标菜单。 */
    pushTargets: ReadonlyArray<PushTargetChoice> | null;
}>();

const emit = defineEmits<{
    more: [];
    less: [];
    push: [];
    pushTo: [ruleId: string];
    pushCancel: [];
    excerpt: [];
    research: [];
}>();

const text = useCosmosText();

const targetItems = computed(() => (props.pushTargets ?? []).map((target) => ({
    id: target.ruleId,
    label: target.name === target.alias ? target.alias : `${target.alias} · ${target.name}`,
})));

// 菜单是受控的：没有待选目标时点按钮就是“推送”，有目标菜单开着时再点是收起。
function onPushMenu(open: boolean): void {
    if (open) emit("push");
    else emit("pushCancel");
}
</script>

<template>
    <div class="cosmos-glass flex flex-wrap items-center justify-center gap-1 rounded-[var(--radius-pill)] p-1.5" data-cosmos-capsule>
        <span class="hidden px-2 text-xs tabular-nums max-[960px]:inline" style="color: var(--text-muted);">{{ text.t("sheet.progress", {n: props.progress}) }}</span>
        <Button size="sm" variant="ghost" icon-class="i-lucide-bot" :aria-pressed="props.researchOpen" data-cosmos-capsule-research @click="emit('research')">{{ text.t("sheet.ask") }}</Button>
        <template v-if="props.canRate">
            <Button size="sm" variant="ghost" icon-class="i-lucide-thumbs-up" data-cosmos-capsule-more @click="emit('more')">{{ text.t("card.more") }}</Button>
            <Button size="sm" variant="ghost" icon-class="i-lucide-thumbs-down" data-cosmos-capsule-less @click="emit('less')">{{ text.t("card.less") }}</Button>
        </template>
        <template v-if="props.canShare">
            <!--
                触发器原语把向下键当作“打开菜单”，这里打开就是发出推送；在它之前拦掉，只留点击、回车和空格。
                转圈用图标而不用 loading：loading 会禁用按钮，键盘焦点随之丢掉。重复点击由上层忽略。
            -->
            <span class="contents" @keydown.down.capture.prevent>
                <DropdownMenu :items="targetItems" :open="props.pushTargets !== null" side="top" align="center" :content-props="{'data-cosmos-push-targets': ''}" @update:open="onPushMenu" @select="(ruleId) => emit('pushTo', ruleId)">
                    <Button size="sm" variant="ghost" :icon-class="props.pushing ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-send'" :aria-busy="props.pushing || undefined" data-cosmos-capsule-push>{{ text.t("sheet.push") }}</Button>
                </DropdownMenu>
            </span>
            <Button size="sm" variant="primary" icon-class="i-lucide-bookmark-plus" data-cosmos-capsule-excerpt @mousedown.prevent @click="emit('excerpt')">{{ text.t("sheet.excerpt") }}</Button>
        </template>
    </div>
</template>
