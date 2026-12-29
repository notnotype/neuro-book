<script setup lang="ts">
/**
 * 「谁知道什么」整页夹具（`SecretsPage` + 锚定 `KnowingCellPopover`）：
 * 展示单行无底槽 `FilterBar`（0 条分段隐藏、窄宽超出收进“更多”），以及点击“打算怎么揭”格进入主动作“新建揭示”与钻入“挂接待定决策”子层。
 */
import {computed, nextTick, onMounted, reactive} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import SecretsPage from "nbook/plugins/plot/web/components/SecretsPage.vue";
import {newSecretsState} from "nbook/plugins/plot/web/pages";

import {providePlotText} from "./plot-text";
import {createTablesLabWorld, rowsWithReaderOnly} from "./tables-host";
import {rows} from "./tables-sample";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const english = computed(() => props.scene.endsWith("-english"));
const base = computed(() => props.scene.replace(/-english$/u, ""));
const {reads, client} = createTablesLabWorld({
    english: english.value,
    secretRows: base.value === "empty" ? [] : base.value === "all-segments" ? rowsWithReaderOnly : rows,
});
const state = reactive(newSecretsState());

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
    if (base.value === "popover-reveal" || base.value === "popover-decision") {
        await waitAndClick('[data-secret-plan="k2"], [data-secret-plan]');
        if (base.value === "popover-decision") {
            await waitAndClick("[data-knowing-enter-decision]");
        }
    } else if (base.value === "popover-cell") {
        await waitAndClick('[data-secret-cell="k3:jin"], [data-secret-cell]');
    }
});
</script>

<template>
    <SecretsPage data-lab-subject class="w-full" :reads="reads" :client="client" :state="state" :open="() => undefined" :new-entry="() => undefined" />
</template>
