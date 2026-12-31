<script setup lang="ts">
/**
 * 页边的写作提醒：接在编排的样本上，补上样本没有的伏笔、秘密与要留意的决策。章由正在编辑的文件地址认，样本的章 id（`c1`）不是地址里的样子，
 * 这里换成数字。纸的底色与位置由页边给，外面这层照 `.markdown-margin-sheet` 的宽度与高度摆。
 */
import {onUnmounted, shallowRef} from "vue";

import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {PlotAuthorClient} from "nbook/plugins/plot/web/author";
import {createPlotBeatsSharedStore} from "nbook/plugins/plot/web/beats/shared-store";

import ChapterVellum from "../components/beats/ChapterVellum.vue";
import {sampleClient, sampleReads} from "./beat-sample";
import {sampleLoop} from "./loop-sample";
import {providePlotText} from "./plot-text";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);

const STAMP = {version: 1, textDigest: "lab", inputDigest: "lab"};
const EXTRA: Readonly<Record<string, unknown>> = {
    ledger: {
        ...STAMP,
        items: [
            {id: "f-seal", name: "旧章火漆", nodes: [{role: "plant", chapter: "1", written: true, note: "老周认得它，却不肯往下说"}], silence: null, dropped: false, stage: "planted"},
            {id: "f-rope", name: "半截红头绳", nodes: [{role: "plant", chapter: "0", written: true, note: null}], silence: {chapters: 6, long: true}, dropped: false, stage: "planted"},
        ],
        names: {},
    },
    secrets: {
        ...STAMP,
        items: [
            {point: "k-letter", reader: {degree: "unaware"}, guards: [{id: "d1"}], people: {shen: {degree: "misbelieves", belief: "寄信的人早就不在雾港了"}, zhou: {degree: "suspects", belief: null}}},
            {point: "k-seal", reader: {degree: "knows"}, guards: [], people: {shen: {degree: "none", belief: null}, zhou: {degree: "knows", belief: null}}},
        ],
        main: [],
        names: {"k-letter": {name: "信是陆停藏的"}, "k-seal": {name: "火漆十二年前就该销毁"}},
    },
};
const base = sampleClient(props.scene === "loading" ? "pending" : props.scene === "failed" ? "failed" : "sample");
const numbered = (value: unknown): never => JSON.parse(JSON.stringify(value).replaceAll(/"c([1-4])"/gu, '"$1"')) as never;
const read = async (method: string, answer: Promise<{readonly ok: boolean}>): Promise<never> => {
    const result = await answer;
    return (result.ok && EXTRA[method] !== undefined ? {ok: true, value: EXTRA[method]} : numbered(result)) as never;
};
const client: PlotAuthorClient = {
    ...sampleLoop("findings"),
    call: (method, input) => read(method, base.call(method, input)),
    canonRead: (method, input) => read(method, base.canonRead(method, input)),
    beats: (method, input) => read(method, base.beats(method, input)),
};
const {reads} = sampleReads();
const store = createPlotBeatsSharedStore(reads, client);
onUnmounted(() => store.dispose());
/** 组件要的是 ref 本身；放在对象里，模板才不会替它解开。 */
const documents = {active: shallowRef(props.scene === "not-chapter" ? "project://notes/潮汐.md" : "project://manuscripts.binder/00001-雾里的船.md")};
const nothing = (): void => undefined;
</script>

<template>
    <div class="flex h-full w-full justify-end">
        <div class="h-full" style="width: 268px">
            <ChapterVellum data-lab-subject :reads="reads" :client="client" :beats-store="store" :active-document="documents.active" :on-open-models="nothing" @close="nothing" />
        </div>
    </div>
</template>
