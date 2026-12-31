<script setup lang="ts">
/**
 * 页边的写作提醒（同名 .md）：盖在稿面右缘的一张薄纸，写这一章的保密、要留意的事、伏笔与拍，能只看与某个人有关的，只到章为止；最上面是写前简报
 * 与章节体检。
 * 纸的底色、位置与进出由放它的页边管（`MarkdownCommentMargin` 的 `sheet` 插槽），这里只画纸上的字。
 */
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {IconButton, OverlayScrollbar, Tabs} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {Role} from "../../../core/foreshadowing";
import type {PlotAuthorClient} from "../../author";
import {parseBinderChapterId} from "../../beats/chapter-address";
import {chapterBeats, chapterOutline} from "../../beats/chapter-cheat";
import {snapshotName, useChapterReads} from "../../beats/chapter-reads";
import {NOTHING_SAID, saidInline, vellumNotes} from "../../beats/chapter-vellum";
import type {VellumInline, VellumNote} from "../../beats/chapter-vellum";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {buildBeatIndex} from "../../beats/story-beat-model";
import {usePlotText} from "../../text";
import KnowingMark from "../KnowingMark.vue";
import ReadFailure from "../ReadFailure.vue";
import ChapterLoop from "./ChapterLoop.vue";

defineOptions({name: "ChapterVellum"});

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
    /** 哪几类提醒此刻画在正文行下：画着的这里不再说一遍。不给就全列。 */
    inlineNotes?: Readonly<Ref<VellumInline>>;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
}>();
const emit = defineEmits<{(event: "close"): void}>();

const text = usePlotText();

// ── 看哪一章：正在编辑的那一章；编辑的不是章时没有 ──

const state = computed(() => {
    void props.beatsStore.dataRevision.value;
    return props.beatsStore.beatState(MAIN_LINE);
});
const index = computed(() => (state.value === null ? null : buildBeatIndex(state.value)));
const chapter = computed(() => {
    const id = parseBinderChapterId(props.activeDocument.value);
    return id === null ? null : (index.value?.chapterById.get(id) ?? null);
});
const chapterId = computed(() => chapter.value?.id ?? null);
const beats = computed(() => (state.value === null || index.value === null || chapterId.value === null ? [] : chapterBeats(state.value, index.value, chapterId.value)));
const outline = computed(() => (index.value === null ? [] : chapterOutline(beats.value, index.value).lines));

watch(() => props.reads.connection.value, (connection) => {
    if (connection === "online" && state.value === null) void props.beatsStore.ensureLoaded();
});
onMounted(() => {
    if (props.reads.connection.value !== "no-project") void props.beatsStore.ensureLoaded();
});

const {foreshadows, guards, people, read, failed} = useChapterReads({reads: props.reads, client: props.client, beatsStore: props.beatsStore, chapterId, beats, text});

// ── 正文行下已经写出来的 ──

/** 与行下小字是同一份读取（同一个方法、同一份输入）；读不出来时全列，不能因此少一条提醒。 */
const inline = computed(() => props.inlineNotes?.value ?? {knowing: false, foreshadow: false});
const written = props.reads.useExternal("chapterNotes", () => (chapterId.value === null || (!inline.value.knowing && !inline.value.foreshadow) ? null : {chapter: chapterId.value}), (input) => props.client.call("chapterNotes", input));
const saidRead = computed(() => written.value === null || written.value.data !== undefined || written.value.error !== null);
const said = computed(() => (written.value?.data === undefined ? NOTHING_SAID : saidInline(written.value.data, inline.value)));

// ── 只看与谁有关 ──

const ALL = "";
const chosen = ref(ALL);
/** 选着的人不在这一章时按全部看；回到有这个人的一章时仍是这个人。 */
const who = computed(() => (people.value.some((person) => person.id === chosen.value) ? chosen.value : ALL));
const tabs = computed(() => [{value: ALL, label: text("vellum.everyone")}, ...people.value.map((person) => ({value: person.id, label: person.name}))]);

const cast = computed(() => new Map((props.beatsStore.snapshot.value?.changes ?? []).map((change) => [change.id, (change.cast ?? []).flatMap((member) => member.who || [])])));
const notes = computed(() => vellumNotes({beats: beats.value, guards: guards.value, foreshadows: foreshadows.value, people: people.value, castOfBeat: (id) => cast.value.get(id) ?? []}, who.value === ALL ? null : who.value, said.value));

const KIND_KEY = {redline: "vellum.redline", gap: "vellum.gap", guard: "vellum.guard", foreshadow: "vellum.foreshadow", silent: "cheat.foreshadowSilent"} as const;
const ROLE_KEY = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const satisfies Readonly<Record<Role, string>>;
const DEGREE_KEY = {misbelieves: "cheat.stageMisbelieves", knows: "cheat.stageKnows", suspects: "cheat.stageSuspects", unaware: "cheat.stageUnaware", forgot: "cheat.stageForgot"} as const;
const STATUS_KEY = {written: "cheat.statusWritten", planned: "cheat.statusPlanned", lost: "cheat.statusLost"} as const;
const kindOf = (note: VellumNote): string => (note.kind === "beat" ? text("vellum.beat", {index: note.order ?? 0}) : text(KIND_KEY[note.kind]));
const metaOf = (note: VellumNote): string => {
    if (note.silentChapters !== null) return text("ledger.silent", {count: note.silentChapters});
    return [note.role === null ? "" : text(ROLE_KEY[note.role]).trim(), note.status === null ? "" : text(STATUS_KEY[note.status])].filter(Boolean).join(text("fmt.dot"));
};

// ── 换章、换人时内容淡入 ──

const scroller = useTemplateRef<HTMLElement>("scroller");
const content = useTemplateRef<HTMLElement>("content");
watch([chapterId, who], () => void nextTick(() => {
    if (scroller.value !== null) scroller.value.scrollTop = 0;
    if (content.value !== null) playContentEnter(content.value);
}));
</script>

<template>
    <aside class="cv" :aria-label="text('vellum.title')" data-chapter-vellum :data-vellum-chapter="chapterId ?? ''">
        <header class="cv-head">
            <h2 class="cv-title">{{ chapter === null ? text("vellum.title") : text("vellum.titleOf", {chapter: chapter.label}) }}</h2>
            <IconButton size="xs" icon-class="i-lucide-x" :aria-label="text('vellum.close')" :title="text('vellum.close')" data-vellum-close @click="emit('close')" />
        </header>
        <div v-if="state === null && props.beatsStore.error.value !== null" class="cv-state">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>
        <p v-else-if="props.reads.connection.value === 'no-project'" class="cv-state">{{ text("page.unbound") }}</p>
        <p v-else-if="state === null" class="cv-state" role="status" aria-busy="true">{{ text("page.loading") }}</p>
        <p v-else-if="chapter === null" class="cv-state" data-vellum-empty>{{ text("cheat.notChapterFile") }}</p>
        <template v-else>
            <div v-if="people.length > 0" class="cv-people">
                <Tabs :model-value="who" :items="tabs" size="sm" flush :baseline="false" :aria-label="text('vellum.people')" data-vellum-people @update:model-value="(next: string) => (chosen = next)" />
            </div>
            <div class="cv-main">
                <div ref="scroller" class="cv-scroll" tabindex="-1">
                    <div ref="content" class="cv-content">
                        <ChapterLoop
                            class="cv-loop"
                            :reads="props.reads"
                            :client="props.client"
                            :chapter-id="chapter.id"
                            :outline="outline"
                            :name-of="(target) => snapshotName(props.beatsStore, target)"
                            :on-open-models="props.onOpenModels"
                        />
                        <p v-if="!read || !saidRead" class="cv-state" role="status" :aria-busy="!failed">{{ text(failed ? "cheat.readFailed" : "page.loading") }}</p>
                        <p v-else-if="notes.length === 0" class="cv-state" data-vellum-nothing>{{ text("cheat.nothingToWatch") }}</p>
                        <ul v-else class="cv-notes">
                            <li v-for="note in notes" :key="note.key" class="cv-note" :data-vellum-note="note.kind" :data-vellum-status="note.status ?? undefined">
                                <p class="cv-meta">
                                    <span class="cv-kind"><i class="cv-dot" :style="note.hue === null ? undefined : {background: note.hue}" aria-hidden="true" />{{ kindOf(note) }}</span>
                                    <span v-if="metaOf(note) !== ''" class="cv-sub">{{ metaOf(note) }}</span>
                                </p>
                                <p class="cv-name">{{ note.title }}</p>
                                <p v-if="note.detail !== null" class="cv-detail">{{ note.detail }}</p>
                                <ul v-if="note.knowing.length > 0" class="cv-knowing">
                                    <li v-for="item in note.knowing" :key="item.person" :data-vellum-person="item.person">
                                        <span class="cv-who">{{ item.name }}</span>
                                        <KnowingMark quiet :degree="item.degree" :label="text(DEGREE_KEY[item.degree])" />
                                        <span v-if="item.belief !== null" class="cv-belief">{{ item.belief }}</span>
                                    </li>
                                </ul>
                            </li>
                        </ul>
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>
        </template>
    </aside>
</template>

<style scoped>
.cv {
    --cv-inset: 20px;

    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    color: var(--text-main);
}
.cv p,
.cv ul {
    margin: 0;
    padding: 0;
    list-style: none;
}
.cv-head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 16px 12px 8px var(--cv-inset);
}
.cv-title {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.cv-people {
    flex: none;
    padding: 0 12px 4px var(--cv-inset);
}
.cv .cv-state {
    padding: 12px var(--cv-inset);
    color: var(--text-muted);
    font-size: var(--text-sm);
}
.cv-content .cv-state {
    padding-inline: 0;
}
.cv-main {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
}
.cv-scroll {
    min-width: 0;
    flex: 1;
    overflow-y: auto;
    padding: 4px 18px 40px var(--cv-inset);
    /* 底下还有字时淡出去，不齐齐切断一行；滚到底时末尾的留白刚好让过这一段 */
    mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent);
    outline: none;
    scrollbar-width: none;
}
.cv-scroll::-webkit-scrollbar {
    display: none;
}
.cv-loop {
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 80%, transparent);
}
.cv-note {
    padding: 14px 0;
}
.cv-note + .cv-note {
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 80%, transparent);
}
.cv-meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-xs);
}
.cv-kind {
    color: var(--cv-tone, var(--text-muted));
    font-weight: var(--weight-medium);
}
.cv-dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    margin-inline-end: 6px;
    border-radius: var(--radius-pill);
    background: currentcolor;
    vertical-align: middle;
}
.cv-note[data-vellum-note="redline"] {
    --cv-tone: var(--status-danger);
}
.cv-note[data-vellum-note="gap"],
.cv-note[data-vellum-note="foreshadow"] {
    --cv-tone: var(--accent-text);
}
.cv-note[data-vellum-note="guard"],
.cv-note[data-vellum-note="silent"] {
    --cv-tone: var(--status-warning);
}
.cv-sub {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    text-align: right;
}
.cv-note[data-vellum-status="lost"] .cv-sub {
    color: var(--status-warning);
}
.cv .cv-name {
    margin-top: 5px;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.55;
}
/* 拍是一整句话，不加重；没写的淡一档 */
.cv-note[data-vellum-note="beat"] .cv-name {
    font-weight: var(--weight-normal);
}
.cv-note[data-vellum-note="beat"]:not([data-vellum-status="written"]) .cv-name {
    color: var(--text-secondary);
}
.cv .cv-detail {
    margin-top: 3px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.6;
}
.cv .cv-knowing {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 7px;
    font-size: var(--text-xs);
}
.cv-knowing li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 10px;
}
.cv-who {
    color: var(--text-secondary);
}
.cv-belief {
    width: 100%;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    line-height: 1.55;
}
</style>
