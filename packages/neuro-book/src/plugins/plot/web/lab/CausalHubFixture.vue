<script setup lang="ts">
/**
 * 因果景的枢纽：五个页签的内容都是真页面，读取层换成样本（网图走 `beat-sample.ts`，伏笔走 `foreshadow-sample.ts`，两张表走
 * `tables-sample.ts`）。写入一律被拒，能看到拒绝的原因。“在看”由 canon 给，这里放一句占位。
 */
import {computed, h, onUnmounted, reactive, ref, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import {createCausalHub} from "../beats/causal-hub";
import CausalHubPage from "../components/beats/CausalHubPage.vue";
import {CAUSAL_HUB_TABS} from "../pages";
import type {CausalHubTab, CausalNetPageState} from "../pages";
import {SAMPLE_CALENDAR_ANSWER, sampleBeatsStore, sampleReads} from "./beat-sample";
import {longSample} from "./foreshadow-sample";
import {providePlotText} from "./plot-text";
import {countSecretSegments, matchSecretSegment} from "./tables-host";
import {attitudes, candidates, goals, names, people, rows} from "./tables-sample";
import type {SecretSegment} from "../../core/author/secrets";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const base = props.scene.replace(/-english$/u, "");
const tab: CausalHubTab = CAUSAL_HUB_TABS.find((item) => item === base) ?? "net";
const foreshadows = longSample();
const chapters = tab === "ledger" ? foreshadows.chapters : Array.from({length: 40}, (_, index) => ({id: String(index + 1), index: index + 1, title: null, lines: []}));
const stamp = {version: 1, inputDigest: "lab", line: "main"};
const secretCounts = countSecretSegments(rows);
/** 各张表的那一次读取：方法名到结果。 */
const pages: Readonly<Record<string, unknown>> = {
    ledger: {...stamp, names: foreshadows.names, items: foreshadows.rows, counts: {}},
    secrets: {...stamp, names, items: rows, counts: secretCounts, candidates: candidates.map((item) => item.id), main: people, people},
    goals: {...stamp, names, items: [{holder: "xia", goals, attitudes}]},
    decisions: {...stamp, names, items: [], counts: {pending: 0, decided: 0, closed: 0, all: 0}},
};
const settled = (data: unknown) => ({data, error: null, loading: false, stale: false});
const extra = {
    // 伏笔轴停在样本写到的那一章，朱砂针与久没提的虚线才画得出来。
    usePosition: () => computed(() => ({position: tab === "ledger" ? {kind: "chapter", chapter: `ch-${String(foreshadows.now)}`} : {kind: "initial"}, line: "main"})),
    useRead: (method: string, input: () => unknown) =>
        computed(() => {
            if (input() === null) return null;
            if (method === "time") return settled({...stamp, answer: SAMPLE_CALENDAR_ANSWER});
            return settled({...stamp, items: chapters, groups: foreshadows.binder});
        }),
    useExternalList: (method: string, input: () => unknown) => ({
        state: computed(() => {
            if (method === "secrets") {
                const seg = ((input() as {readonly segment?: SecretSegment} | null)?.segment ?? "all");
                const items = rows.filter((row) => matchSecretSegment(row, seg));
                const page = {...stamp, names, items, counts: secretCounts, candidates: candidates.map((item) => item.id), main: people, people};
                return {...settled(page), items, more: false, pages: [page]};
            }
            return {...settled(pages[method]), items: (pages[method] as {items: unknown[]}).items, more: false, pages: [pages[method]]};
        }),
        more: () => undefined,
    }),
    PageHead: () => h("span", {class: "text-[length:var(--text-xs)] text-[var(--text-muted)]"}, props.scene.endsWith("-english") ? "Viewing: end of the latest chapter" : "在看：最新一章末尾"),
} as unknown as Partial<CanonReads>;
const {reads} = sampleReads("online", null, extra);
const store = sampleBeatsStore("sample", reads);
onUnmounted(() => store.dispose());
const refused = async () => ({ok: false as const, failure: {code: "read-only"}});
const client: PlotAuthorClient = {call: refused, canonRead: refused, beats: refused};
const hub = createCausalHub({hosted: () => base !== "outside"});
const timeline = {jumps: {}, activeDocument: ref(""), ask: shallowRef(null)};
const state = reactive<CausalNetPageState>({worldId: "", direction: "auto", tab});
</script>

<template>
    <div class="h-full w-full" style="min-height: 560px">
        <CausalHubPage data-lab-subject class="h-full w-full" :reads="reads" :client="client" :beats-store="store" :state="state" :hub="hub" :open="() => undefined" :open-arrange="() => undefined" :timeline="timeline" :decisions-stats="() => ({pending: 2, overdue: 1})" />
    </div>
</template>
