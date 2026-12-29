<script setup lang="ts">
/**
 * 「待定与约束」整页夹具（`DecisionsPage` + 锚定 `DecisionPopover`）：
 * 展示单行无底槽 `FilterBar`（待定、已定、已结束、全部，0 条自动隐藏、超出收进“更多”）、编号复制、即时搜索，
 * 以及行内处理浮层首屏主动作与钻入次级动作子层（放弃、修改问题、新决策取代、重开为待定）。
 */
import {computed, nextTick, onMounted, reactive} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import DecisionsPage from "nbook/plugins/plot/web/components/DecisionsPage.vue";
import type {DecisionsPageState} from "nbook/plugins/plot/web/pages";

import {providePlotText} from "./plot-text";
import {createTablesLabWorld, sampleDecisions} from "./tables-host";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const english = computed(() => props.scene.endsWith("-english"));
const base = computed(() => props.scene.replace(/-english$/u, ""));
const {reads, client} = createTablesLabWorld({
    english: english.value,
    decisionRows: base.value === "empty" ? [] : base.value === "no-closed" ? sampleDecisions.filter((d) => d.status !== "dropped" && d.status !== "superseded") : sampleDecisions,
});
const state = reactive<DecisionsPageState>({
    position: "",
    planned: false,
    segment: base.value === "decided" || base.value === "popover-supersede" ? "decided" : "pending",
    query: "",
});

async function waitAndClick(selector: string): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
        const el = document.querySelector<HTMLElement>(selector);
        if (el !== null) {
            el.click();
            return;
        }
        await nextTick();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
}

onMounted(async () => {
    await nextTick();
    if (base.value === "popover-decide" || base.value === "popover-drop") {
        await waitAndClick('[data-decision-decide="d1"], [data-decision-decide]');
        if (base.value === "popover-drop") {
            await waitAndClick('[data-decision-enter="drop"]');
        }
    } else if (base.value === "popover-supersede") {
        await waitAndClick('[data-decision-manage="d3"], [data-decision-manage]');
        await waitAndClick('[data-decision-enter="supersede"]');
    } else if (base.value === "create") {
        await waitAndClick("[data-decisions-create]");
    }
});
</script>

<template>
    <DecisionsPage data-lab-subject class="w-full" :reads="reads" :client="client" :state="state" :open="() => undefined" />
</template>
