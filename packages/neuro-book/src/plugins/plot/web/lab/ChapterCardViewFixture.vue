<script setup lang="ts">
/** 单独摆着的一张卡和面板并排：同一章、同一份样本，和 `ChapterCheatViewFixture` 的 `story` 一致。收回以后右边空着，从面板的“更多”再拿出来。 */
import {onUnmounted, reactive, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {PLOT_CARDS} from "../../shared/sidebar";
import type {PlotCard} from "../../shared/sidebar";
import type {CardPlaces} from "../beats/card-places";
import ChapterCardView from "../components/beats/ChapterCardView.vue";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import {sampleBeatsStore, sampleReads} from "./beat-sample";
import {sampleLoop} from "./loop-sample";
import {providePlotText} from "./plot-text";
import {XINGXIA_CHAPTER, xingxiaClient} from "./xingxia-sample";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const {reads} = sampleReads();
const client = {...xingxiaClient(), ...sampleLoop("none")};
const store = sampleBeatsStore("sample", reads, client);
/** 组件要的是引用本身；模板会把顶层的引用拆开，包一层再传。 */
const editing = {document: shallowRef(`project://manuscripts.binder/${XINGXIA_CHAPTER.padStart(5, "0")}-正文.md`)};
const first = PLOT_CARDS.find((card) => props.scene.startsWith(card)) ?? "beats";
const out = reactive(new Set<PlotCard>([first]));
const places: CardPlaces = {
    available: true,
    returning: null,
    floating: (card) => card !== "draft" && out.has(card),
    set: (card, floating) => void (floating ? out.add(card) : out.delete(card)),
    stackAll: () => out.clear(),
    showPanel: () => undefined,
};
const nothing = (): void => undefined;
onUnmounted(() => store.dispose());
</script>

<template>
    <div class="card-lab">
        <div class="card-lab__panel">
            <ChapterCheatView :reads="reads" :client="client" :beats-store="store" :active-document="editing.document" :places="places" :on-open-causal-net="nothing" :on-open-arrange="nothing" :on-open-arrange-split="nothing" :on-open-ledger="nothing" :on-open-decisions="nothing" :on-open-models="nothing" />
        </div>
        <div v-for="card in PLOT_CARDS.filter((item) => out.has(item))" :key="card" class="card-lab__window">
            <ChapterCardView :data-lab-subject="card === first ? '' : undefined" :card="card" :reads="reads" :client="client" :beats-store="store" :active-document="editing.document" :places="places" :on-open-causal-net="nothing" :on-open-arrange="nothing" :on-open-ledger="nothing" :on-open-decisions="nothing" :on-open-models="nothing" />
        </div>
    </div>
</template>

<style scoped>
.card-lab {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 16px;
}

.card-lab__panel {
    width: min(384px, 100%);
    height: min(720px, 90dvh);
    border-radius: 12px;
    background: var(--bg-sidebar);
}

.card-lab__window {
    width: min(368px, 100%);
    height: 420px;
    border-radius: 12px;
    background: var(--bg-panel);
    box-shadow: var(--elevation-panel, var(--elevation-paper));
    overflow: hidden;
}
</style>
