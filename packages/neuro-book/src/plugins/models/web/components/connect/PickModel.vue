<script setup lang="ts">
import {computed, ref, watch} from "vue";

import type {ModelRow} from "@notnotype/nb-models/contract";
import {Button, DropdownMenu} from "@notnotype/nb-ui/components";

import {guideOf, isSiliconFlowEndpoint, isSiliconFlowProModel, modelCost} from "../../../shared/contracts";
import {useModelsText} from "../../text";
import {priceText, readsText} from "../../connect/format";
import {LOCAL_TARGET, RELAY_TARGET} from "../../connect/panel-state";
import type {ConnectPanelState} from "../../connect/panel-state";

/**
 * 选模型（同名 .md，connect.md 输出 7）：只显示替用户选好的一个，点它出菜单换常用的几个或打开全部；“开始用”把它绑给主力。
 * 绑没绑成由宿主看快照判断，这里只管写入期间停用按钮、没绑成时写一句。
 */
const props = defineProps<{panel: ConnectPanelState}>();
const text = useModelsText();
const view = computed(() => props.panel.view.value);
const chosen = computed(() => view.value.chosen);
const common = ref<readonly ModelRow[]>([]);
const total = ref(0);

watch(() => view.value.connected?.provider, async (provider) => {
    if (provider === undefined) return;
    const [rows, all] = await Promise.all([props.panel.commonModels(), props.panel.allModels()]);
    common.value = rows;
    total.value = all.length;
}, {immediate: true});

const place = computed(() => ({local: view.value.target === LOCAL_TARGET || view.value.current.auth === "none", plan: guideOf(view.value.target ?? "")?.plan === true}));
const templateId = computed(() => {
    const target = view.value.target ?? "";
    return target === LOCAL_TARGET ? "blank-local" : target === RELAY_TARGET ? "blank-openai" : target;
});
const effectiveUrl = computed(() => {
    const draftUrl = view.value.draft.url.trim();
    if (draftUrl !== "") return draftUrl;
    const tpl = view.value.templates.find((item) => item.id === templateId.value);
    return tpl?.regions.find((region) => region.id === view.value.draft.region)?.baseUrl ?? tpl?.routes[0]?.baseUrl ?? "";
});
const siliconFlow = computed(() => isSiliconFlowEndpoint(templateId.value, effectiveUrl.value));
const proBillingHint = computed(() => chosen.value !== null && siliconFlow.value && isSiliconFlowProModel(chosen.value.id));
function costLine(row: ModelRow): string | null {
    const cost = modelCost(row.price, place.value);
    if (cost.read.kind === "free" || cost.read.kind === "plan") return priceText(text, cost.read);
    const read = priceText(text, cost.read);
    const write = priceText(text, cost.write);
    return read === null || write === null ? null : text("connect.model.cost", {read, write});
}
const items = computed(() => [
    ...common.value.map((row) => ({id: `model:${row.id}`, label: row.name, iconClass: row.id === chosen.value?.id ? "i-lucide-check" : undefined})),
    ...(total.value > common.value.length ? [{id: "all", label: text("connect.model.all", {count: total.value})}] : []),
]);
function select(id: string): void {
    if (id === "all") {
        props.panel.openAllModels();
        return;
    }
    const row = common.value.find((item) => `model:${item.id}` === id);
    if (row !== undefined) props.panel.pickModel(row);
}
</script>

<template>
    <div v-if="chosen !== null" class="pickmodel">
        <div class="pickmodel__label">{{ text("connect.model.main") }}</div>
        <DropdownMenu :items="items" align="start" @select="select">
            <button type="button" class="pickmodel__card nb-focus-ring" aria-haspopup="menu" data-connect-model>
                <span class="min-w-0">
                    <b>{{ chosen.name }}</b>
                    <small v-if="readsText(text, chosen.contextWindow) !== null">{{ readsText(text, chosen.contextWindow) }}</small>
                    <small v-if="costLine(chosen) !== null">{{ costLine(chosen) }}</small>
                    <small v-if="proBillingHint" class="pickmodel__billing-hint" data-connect-billing-hint>{{ text("models.siliconflowProHint") }}</small>
                </span>
                <span class="i-lucide-chevron-down size-4" aria-hidden="true" />
            </button>
        </DropdownMenu>
        <Button variant="primary" block class="pickmodel__use" :disabled="view.binding" :loading="view.binding" data-connect-use @click="panel.use()">{{ text("connect.model.use") }}</Button>
        <p class="pickmodel__status" role="status">{{ view.bindFailed ? text("connect.model.bindFailed") : "" }}</p>
    </div>
</template>

<style scoped>
.pickmodel__label {
    margin-bottom: 6px;
    font-weight: 600;
    color: var(--text-main);
}
.pickmodel__card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 16px;
    gap: 12px;
    align-items: center;
    width: 100%;
    padding: 12px 12px 12px 14px;
    border-radius: 8px;
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1px var(--border-color);
    text-align: left;
    color: var(--text-muted);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.pickmodel__card:hover {
    box-shadow: inset 0 0 0 1px var(--border-strong);
}
.pickmodel__card b {
    display: block;
    margin-bottom: 4px;
    font-weight: 600;
    line-height: 22px;
    color: var(--text-main);
    overflow-wrap: anywhere;
}
.pickmodel__card small {
    display: block;
    font-size: var(--text-xs);
    line-height: 20px;
    font-variant-numeric: tabular-nums;
}
.pickmodel__card .pickmodel__billing-hint {
    color: var(--text-secondary);
}
.pickmodel__use {
    height: 38px;
    margin-top: 16px;
}
.pickmodel__status {
    min-height: 20px;
    margin-top: 8px;
    font-size: var(--text-xs);
    color: var(--status-danger);
}
</style>
