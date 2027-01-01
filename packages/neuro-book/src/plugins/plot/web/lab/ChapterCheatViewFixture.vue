<script setup lang="ts">
/**
 * “本章剧情”：读取与共享 store 接在编排的样本上，跟着场景给的章走；开别的界面的几个入口不做事。
 *
 * `story*` 与 `writing` 用《星瑕》第 87 章的样本，各画成右岛与写作景整景，和设计稿一比一对照；其余场景是《雾港》，看读取与空态。
 */
import {computed, onMounted, onUnmounted, shallowRef, useTemplateRef} from "vue";

import {acceptingEditor, xingxiaOutline} from "nbook/plugins/canon/web/lab/xingxia-outline";
import ChaptersView from "nbook/plugins/canon/web/components/chapters/ChaptersView.vue";
import type {LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import type {ChapterWriting} from "../beats/chapter-write";
import type {DraftPlace} from "../beats/draft-place";
import {memoryFirstChapter} from "../beats/first-chapter-record";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import ChapterDraftView from "../components/beats/ChapterDraftView.vue";
import {sampleBeatsStore, sampleClient, sampleReads} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";
import {sampleLoop} from "./loop-sample";
import {createProseSample} from "./prose-sample";
import type {ProseSampleKind} from "./prose-sample";
import {providePlotText} from "./plot-text";
import {XINGXIA_CHAPTER, xingxiaClient} from "./xingxia-sample";

const props = defineProps<LabFixtureProps>();
providePlotText(props.scene);
const writing = props.scene === "writing" || props.scene.startsWith("prose-");
const approved = writing || props.scene === "first" || props.scene.startsWith("story");
const kind: BeatSampleKind = props.scene === "loading" ? "pending" : props.scene === "failed" ? "failed" : "sample";
const {reads} = sampleReads();
const client = {...(approved ? xingxiaClient() : sampleClient(kind)), ...sampleLoop(approved ? "none" : "findings")};
const store = sampleBeatsStore(kind, reads, client);

const addressOf = (id: string): string => `project://manuscripts.binder/${id.padStart(5, "0")}-正文.md`;
const chapter = shallowRef<string | null>(props.scene === "pick" ? null : "c1");
const activeDocument = shallowRef(approved ? addressOf(props.scene === "first" ? "88" : XINGXIA_CHAPTER) : "");
/** 组件要的是引用本身；模板会把顶层的引用拆开，包一层再传。 */
const editing = {document: activeDocument, chapters: shallowRef<readonly string[]>(props.scene === "story-two" ? [XINGXIA_CHAPTER, "88"] : [])};
const open = (id: string): void => {
    chapter.value = id;
    if (approved) activeDocument.value = addressOf(id);
};
/** 只有这一个场景里粗纲能单独摆。 */
const place = shallowRef<DraftPlace | null>(props.scene === "story-split" ? {form: "island", mainDocked: true, dockable: true, arrange: (form) => void (place.value = {...place.value!, form})} : null);
const split = computed(() => place.value !== null && place.value.form !== "stacked");
const collapsed = shallowRef<readonly string[]>(xingxiaOutline.outline.flatMap((node) => (node.kind === "group" && !node.title.startsWith("第三卷") ? [node.key] : [])));
const density = shallowRef<"beats" | "digests" | "lines">("beats");
const nothing = (): void => undefined;
/** 能写正文：`prose-*` 场景从稿子的各种样子开始，点得动；停在半路的两个不往下写，好截图。 */
const proseKind = props.scene.startsWith("prose-") ? props.scene.slice("prose-".length).replace(/-(?:english|narrow)$/u, "") as ProseSampleKind : "none";
const prose = createProseSample(proseKind, {tick: ["writing", "polishing"].includes(proseKind) ? 0 : 60});
const proseWriting: ChapterWriting | null = approved ? {enabled: shallowRef(true), open: () => shallowRef(prose.draft), addressOf: async () => null, show: async () => true, openSettings: nothing} : null;
const PROSE = ["雨是从傍晚开始大起来的。星瑕赶到旧钟楼下的时候，二层的木窗透着一点手电的光，一晃，又一晃。", "他没有喊她的名字。滤镜已经撑了十一个小时，再多说一句话，都像是从自己身上往外抽线。", "箱盖掀开时，灰里躺着一本账。星瑾蹲在樟木箱前，雨衣还在往下滴水，她把手电咬在嘴里，一页一页往后翻。", "“三年前，东区。”她含混地念，“每个月十五号……哥，这是爸妈的字。”", "空气像被风吹皱的水。星瑕往后退了半步，把脸让进柱子的影子里。"];
/** 稿纸上画正看着的那一版；真的稿纸在编辑器里画，这里只给个样子。 */
const paper = computed(() => prose.paper.value?.split("\n\n") ?? PROSE);
const firstChapter = memoryFirstChapter(props.scene !== "first");

// 停在哪一页、哪一面是组件自己的状态：这几个场景替人点一下，读完之前还没画出来。
const root = useTemplateRef<HTMLElement>("root");
const press = {"story-outline": '[data-tab-value="outline"]', "story-two": '[data-tab-value="outline"]', "story-foreshadow": '[data-tab-value="seeds"]', "story-people": '[data-tab-value="people"]', "story-draft": '[data-tab-value="draft"]'}[props.scene] ?? (props.scene.startsWith("prose-") && proseKind !== "none" ? '[data-tab-value="prose"]' : undefined);
let watcher: MutationObserver | null = null;
onMounted(() => {
    if (press === undefined || root.value === null) return;
    watcher = new MutationObserver(() => {
        const tab = root.value?.querySelector<HTMLElement>(press);
        if (tab == null) return;
        watcher?.disconnect();
        tab.click();
    });
    watcher.observe(root.value, {childList: true, subtree: true});
});
onUnmounted(() => {
    watcher?.disconnect();
    prose.dispose();
    store.dispose();
});
</script>

<template>
    <div ref="root" class="cheat-lab" :data-writing="writing ? '' : undefined">
        <aside v-if="writing" class="cheat-lab__island cheat-lab__toc">
            <ChaptersView v-bind="xingxiaOutline" :editor="acceptingEditor" v-model:collapsed="collapsed" v-model:density="density" :active="activeDocument.replace(/^.*\/0*(\d+)-.*$/u, '$1')" @open="(id: string) => open(id)" />
        </aside>
        <article v-if="writing" class="cheat-lab__paper">
            <p class="cheat-lab__volume">第三卷 · 钟楼旧事</p>
            <h1>雨夜钟楼与旧账本</h1>
            <p v-for="(line, at) in paper" :key="at">{{ line }}</p>
        </article>
        <div class="cheat-lab__island cheat-lab__story" :data-narrow="props.scene.endsWith('-narrow') ? '' : undefined">
            <ChapterCheatView
                data-lab-subject
                :reads="reads"
                :client="client"
                :beats-store="store"
                :active-document="editing.document"
                :visible-chapters="editing.chapters"
                :follow="approved ? null : () => chapter"
                :draft-place="place"
                :first-chapter="firstChapter"
                :writing="proseWriting"
                :on-open-chapter="open"
                :on-open-causal-net="nothing"
                :on-open-arrange="nothing"
                :on-open-arrange-split="nothing"
                :on-open-ledger="nothing"
                :on-open-decisions="nothing"
                :on-open-secrets="nothing"
                :on-open-models="nothing"
            />
            <ChapterDraftView v-if="split" class="cheat-lab__draft" :reads="reads" :client="client" :beats-store="store" :active-document="editing.document" :place="place" :on-open-models="() => undefined" />
        </div>
    </div>
</template>

<style scoped>
.cheat-lab {
    display: flex;
    width: 100%;
    /* 单独嵌进评审板时占满那一块画布；在 Lab 页里不超过定稿的高度。 */
    height: min(860px, calc(100dvh - 16px));
    justify-content: center;
    gap: 10px;
}

.cheat-lab[data-writing] {
    padding: 10px;
    background: var(--bg-main);
}

.cheat-lab__island {
    min-width: 0;
    height: 100%;
    flex: none;
    overflow: hidden;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-sidebar);
}

.cheat-lab__toc {
    width: 274px;
}

.cheat-lab__story {
    display: flex;
    width: min(344px, 100%);
    flex-direction: column;
}

/* 右岛能拖到的最窄。 */
.cheat-lab__story[data-narrow] {
    width: 264px;
}

.cheat-lab__story > * {
    min-height: 0;
    flex: 58 1 0;
}

.cheat-lab__story > .cheat-lab__draft {
    flex-grow: 42;
    border-top: var(--border-w) solid var(--divider);
}

.cheat-lab__paper {
    min-width: 0;
    flex: 1;
    overflow: auto;
    padding: 56px 48px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    color: var(--text-main);
    font-family: "Noto Serif CJK SC", "Songti SC", serif;
    font-size: 17px;
    line-height: 2;
}

.cheat-lab__paper > * {
    max-width: 594px;
    margin-inline: auto;
}

.cheat-lab__paper > p:not(.cheat-lab__volume) {
    margin-bottom: 0.9em;
    text-indent: 2em;
}

.cheat-lab__paper > h1 {
    margin-block: 4px 36px;
    font-size: 26px;
    font-weight: var(--weight-strong);
    line-height: 1.4;
}

.cheat-lab__volume {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
}
</style>
