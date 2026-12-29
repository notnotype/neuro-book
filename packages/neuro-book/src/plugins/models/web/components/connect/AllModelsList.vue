<script setup lang="ts">
import {computed, onMounted, ref} from "vue";

import type {ModelRow} from "@notnotype/nb-models/contract";

import {isSiliconFlowEndpoint, isSiliconFlowProModel, modelCost} from "../../../shared/contracts";
import {useModelsText} from "../../text";
import {priceText} from "../../connect/format";
import {LOCAL_TARGET, RELAY_TARGET} from "../../connect/panel-state";
import type {ConnectPanelState} from "../../connect/panel-state";

/** 全部模型（同名 .md，connect.md 输出 7）：这家能用的模型，能搜；点一个就选它并回到选模型页。行尾写读 10 万字约多少钱。 */
const props = defineProps<{panel: ConnectPanelState}>();
const text = useModelsText();
const rows = ref<readonly ModelRow[] | null>(null);
const query = ref("");
onMounted(async () => {
    rows.value = await props.panel.allModels();
});
const chosen = computed(() => props.panel.view.value.chosen?.id ?? null);
const shown = computed(() => {
    const needle = query.value.trim().toLowerCase();
    return (rows.value ?? []).filter((row) => needle === "" || `${row.id} ${row.name}`.toLowerCase().includes(needle)).slice(0, 200);
});
const priced = computed(() => (rows.value ?? []).some((row) => row.price !== null));
const siliconFlow = computed(() => {
    const view = props.panel.view.value;
    const target = view.target ?? "";
    const templateId = target === LOCAL_TARGET ? "blank-local" : target === RELAY_TARGET ? "blank-openai" : target;
    const draftUrl = view.draft.url.trim();
    const tpl = view.templates.find((item) => item.id === templateId);
    const effectiveUrl = draftUrl !== "" ? draftUrl : (tpl?.regions.find((region) => region.id === view.draft.region)?.baseUrl ?? tpl?.routes[0]?.baseUrl ?? "");
    return isSiliconFlowEndpoint(templateId, effectiveUrl);
});
const proHint = (row: ModelRow): boolean => siliconFlow.value && isSiliconFlowProModel(row.id);
const read = (row: ModelRow): string => priceText(text, modelCost(row.price).read) ?? "";
</script>

<template>
    <div class="allmodels">
        <label class="allmodels__find">
            <span class="i-lucide-search size-3.5" aria-hidden="true" />
            <input v-model="query" :placeholder="text('connect.model.search')" :aria-label="text('connect.model.search')" autocomplete="off" spellcheck="false" data-connect-model-search>
        </label>
        <div v-if="priced" class="allmodels__head">{{ text("connect.model.readCost") }}</div>
        <div class="allmodels__rows" role="radiogroup" :aria-label="text('connect.model.main')">
            <button
                v-for="row in shown"
                :key="row.id"
                type="button"
                role="radio"
                class="connect-row nb-focus-ring"
                :aria-checked="row.id === chosen"
                :data-connect-model-row="row.id"
                @click="panel.pickModel(row)"
            >
                <span class="allmodels__main">
                    <span class="allmodels__name">{{ row.name }}</span>
                    <span v-if="proHint(row)" class="allmodels__hint" data-connect-billing-hint>{{ text("models.siliconflowProHint") }}</span>
                </span>
                <span v-if="row.id === chosen" class="i-lucide-check size-3.5 allmodels__check" aria-hidden="true" />
                <span class="connect-row__end tabular-nums">{{ read(row) }}</span>
            </button>
        </div>
        <p v-if="rows !== null && shown.length === 0" class="allmodels__none">{{ text("connect.model.none") }}</p>
    </div>
</template>

<style scoped>
.allmodels__find {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    margin-bottom: 4px;
    padding: 0 11px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-muted);
}
.allmodels__find:focus-within {
    box-shadow: inset 0 0 0 1.5px var(--accent-main);
}
.allmodels__find input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--text-main);
}
.allmodels__head {
    display: flex;
    justify-content: flex-end;
    height: 28px;
    align-items: center;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.allmodels__rows {
    margin: 0 -10px;
}
.allmodels__main {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: row;
    align-items: baseline;
    gap: 6px;
}
.allmodels__name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.allmodels__hint {
    flex: none;
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-muted);
    white-space: nowrap;
}
.allmodels__check {
    color: var(--accent-text);
}
.allmodels__none {
    padding: 12px 0 8px;
    color: var(--text-muted);
}
</style>
