<script setup lang="ts">
import {computed} from "vue";

import type {Template} from "@notnotype/nb-models/contract";

import {guideOf, modelCost} from "../../../shared/contracts";
import ProviderIcon from "../ProviderIcon.vue";
import {useModelsText} from "../../text";
import {priceText} from "../../connect/format";
import {COMMON_TARGETS, RECOMMENDED} from "../../connect/panel-state";

/** 选一家（同名 .md，connect.md 输出 1）：推荐的一家、常用的四家、“别的接法”。 */
const props = defineProps<{
    templates: readonly Template[];
    /** 推荐那家常用模型的单价；null 时不写价钱。 */
    recommendedPrice: readonly [number, number, number, number] | null;
}>();
const emit = defineEmits<{(e: "choose", target: string): void; (e: "others"): void}>();
const text = useModelsText();

const nameOf = (id: string): string => guideOf(id)?.name ?? props.templates.find((template) => template.id === id)?.name ?? id;
const abroad = (id: string): boolean => guideOf(id)?.abroad === true || ["international", "gateway"].includes(props.templates.find((template) => template.id === id)?.group ?? "");
const recommendedLine = computed(() => {
    const price = props.recommendedPrice === null ? null : priceText(text, modelCost(props.recommendedPrice).read);
    return price === null ? text("connect.pick.direct") : `${text("connect.pick.direct")}，${text("connect.model.readCost")} ${price}`;
});
const common = computed(() => COMMON_TARGETS.filter((id) => props.templates.some((template) => template.id === id && template.addable)));
</script>

<template>
    <div class="pick">
        <button type="button" class="pick__first nb-focus-ring" :data-connect-provider="RECOMMENDED" @click="emit('choose', RECOMMENDED)">
            <ProviderIcon :template="RECOMMENDED" :name="nameOf(RECOMMENDED)" :size="28" />
            <span class="min-w-0">
                <b class="pick__first-name">{{ nameOf(RECOMMENDED) }}<em>{{ text("connect.pick.recommended") }}</em></b>
                <small class="pick__first-line">{{ recommendedLine }}</small>
            </span>
        </button>
        <div class="pick__rows">
            <button v-for="id in common" :key="id" type="button" class="connect-row nb-focus-ring" :data-connect-provider="id" @click="emit('choose', id)">
                <ProviderIcon :template="id" :name="nameOf(id)" :size="20" />
                <span class="connect-row__name">{{ nameOf(id) }}</span>
                <span v-if="abroad(id)" class="connect-row__end">{{ text("connect.pick.needsProxy") }}</span>
            </button>
        </div>
        <button type="button" class="pick__others nb-focus-ring" data-connect-others @click="emit('others')">
            {{ text("connect.pick.others") }}<span class="i-lucide-chevron-right size-3.5" aria-hidden="true" />
        </button>
    </div>
</template>

<style scoped>
.pick__first {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 14px;
    align-items: center;
    width: 100%;
    margin: 4px 0 16px;
    padding: 14px 14px 14px 16px;
    border-radius: 10px;
    background: var(--bg-panel);
    box-shadow: 0 0 0 1px var(--border-color), 0 1px 3px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    text-align: left;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.pick__first:hover {
    box-shadow: 0 0 0 1px var(--border-strong), 0 2px 6px color-mix(in srgb, var(--shadow-color) 12%, transparent);
}
.pick__first-name {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 22px;
    color: var(--text-main);
}
.pick__first-name em {
    font-style: normal;
    font-weight: 400;
    font-size: var(--text-xs);
    color: var(--accent-text);
}
.pick__first-line {
    display: block;
    margin-top: 2px;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.pick__rows {
    margin: 0 -10px;
}
.pick__others {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    margin: 14px 0 0 -10px;
    padding: 0 10px;
    border-radius: 7px;
    color: var(--accent-text);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.pick__others:hover {
    background: var(--bg-hover);
}
</style>
