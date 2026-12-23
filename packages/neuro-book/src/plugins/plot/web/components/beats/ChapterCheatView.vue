<script setup lang="ts">
/**
 * “本章剧情”（同名 .md）：登记成 `workbench.views`，场景里是右岛或轻浮窗，IDE 模式里停靠或浮动。跟着正在编辑的章走，
 * 三个页签：细纲与拍卡、伏笔账本、人物与知情。数据怎么算见 `beats/chapter-cheat.ts`。
 */
import {computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import {Button, IconButton, OverlayScrollbar, Tabs} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import type {Role} from "../../../core/foreshadowing";
import type {PlotAuthorClient} from "../../author";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {parseBinderChapterId} from "../../beats/chapter-address";
import {castOf, chapterBeats, chapterForeshadows, chapterGuards, chapterOutline, chapterPlace, stagePeople} from "../../beats/chapter-cheat";
import type {CheatBeat, CheatForeshadow, CheatGuard, ForeshadowGroup, StagePerson} from "../../beats/chapter-cheat";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes, type BeatState} from "../../beats/story-beat-model";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatNetEdit from "./StoryBeatNetEdit.vue";

defineOptions({name: "ChapterCheatView"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
    /** 展开全书剧情大画布浮层。 */
    onOpenCanvas: (options?: {readonly mode?: "causal-net" | "arrange"; readonly beatId?: string; readonly chapterId?: string}) => void;
    /** 右分屏打开章节编排并定位本章。 */
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开一章的正文。 */
    onOpenChapter?: (chapterId: string) => void;
    /** 打开伏笔账本。 */
    onOpenLedger: () => void;
    /** 打开待定与约束。 */
    onOpenDecisions: () => void;
    /** 打开「谁知道什么」保密表。 */
    onOpenSecrets?: () => void;
    /** 面板头给的位置；没有时章号画在自己顶上。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "end"> | null;
    /** 放在编排景的右岛里：跟着编排页当前的章走（不看编辑器），不画自己的头，章号写在章名前面。 */
    follow?: (() => string | null) | null;
}>(), {onOpenChapter: undefined, onOpenSecrets: undefined, headSlots: null, follow: null});

const text = usePlotText();
const port = useText();

const EMPTY_BEAT_STATE: BeatState = {
    bookTitle: "",
    worlds: [{id: MAIN_LINE, name: "主线", parentId: null, forkBeatId: null}],
    volumes: [],
    chapters: [],
    perspectives: [],
    tags: [],
    scenes: [],
    beats: [],
    tellings: [],
    decisions: [],
    time: {calendar: GREGORIAN},
};

// ── 看哪一章：正在编辑的章；编辑的不是章时留着上一次的，或跟着别处选中的那一拍 ──

const pinned = ref<string | null>(null);
const activeChapter = computed(() => (props.follow === null ? parseBinderChapterId(props.activeDocument.value) : props.follow()));
watch(activeChapter, (next) => {
    if (next !== null) pinned.value = next;
}, {immediate: true});

const loaded = computed(() => props.beatsStore.snapshot.value !== null);
const beatState = computed<BeatState>(() => {
    void props.beatsStore.dataRevision.value;
    return props.beatsStore.beatState(MAIN_LINE) ?? EMPTY_BEAT_STATE;
});
const idx = computed(() => buildBeatIndex(beatState.value));

watch(() => props.beatsStore.selection.value.tellingId, (id) => {
    if (id === null || activeChapter.value !== null) return;
    const chapter = beatState.value.tellings.find((telling) => telling.id === id)?.chapterId;
    if (chapter !== undefined) pinned.value = chapter;
});

const chapterId = computed<string | null>(() => {
    const candidate = activeChapter.value ?? pinned.value;
    return candidate === null || (loaded.value && !idx.value.chapterById.has(candidate)) ? null : candidate;
});
const chapter = computed(() => (chapterId.value === null ? null : (idx.value.chapterById.get(chapterId.value) ?? null)));
const place = computed(() => (chapterId.value === null ? null : chapterPlace(beatState.value, chapterId.value)));

/** 正在编辑正文时换章就是换开着的正文，两边不会各看各的；别的时候只换这里看的章。 */
function goChapter(id: string | null): void {
    if (id === null) return;
    if (activeChapter.value !== null && props.onOpenChapter !== undefined) props.onOpenChapter(id);
    else pinned.value = id;
}

watch(() => props.reads.connection.value, (connection) => {
    if (connection === "no-project") {
        pinned.value = null;
        resetReads();
    } else if (connection === "online" && !loaded.value) void props.beatsStore.ensureLoaded();
});
onMounted(() => {
    if (props.reads.connection.value !== "no-project") void props.beatsStore.ensureLoaded();
});

// ── 细纲与拍卡 ──

const beats = computed(() => (chapterId.value === null ? [] : chapterBeats(beatState.value, idx.value, chapterId.value)));
const written = computed(() => beats.value.filter((item) => item.status === "written").length);
const outline = computed(() => chapterOutline(beats.value, idx.value));
const outlineFacts = computed(() => ([
    ["cheat.outlinePerspective", outline.value.perspectives],
    ["cheat.outlinePlace", outline.value.places],
    ["cheat.outlinePeople", outline.value.people],
] as const).filter(([, values]) => values.length > 0));
const outlineOpen = ref(false);
const selectedBeat = computed(() => props.beatsStore.selection.value.beatId);
const STATUS_KEY = {written: "cheat.statusWritten", planned: "cheat.statusPlanned", lost: "cheat.statusLost"} as const;

// ── 伏笔、要留意的事、人物与知情：按章从剧情服务读 ──

const foreshadows = shallowRef<readonly CheatForeshadow[]>([]);
const guards = shallowRef<readonly CheatGuard[]>([]);
const people = shallowRef<readonly StagePerson[]>([]);
/** 上一次读成的是哪一章；换了章还没读到时不拿上一章的数当这一章的。 */
const readFor = ref<string | null>(null);
const readFailed = ref(false);
let readSeq = 0;

function resetReads(): void {
    readSeq += 1;
    foreshadows.value = [];
    guards.value = [];
    people.value = [];
    readFor.value = null;
    readFailed.value = false;
}

function nameOfRef(target: {readonly kind: string; readonly id: string}): string | null {
    const snapshot = props.beatsStore.snapshot.value;
    if (target.kind === "entry") return snapshot?.entryById.get(target.id)?.name ?? null;
    if (target.kind === "change") return snapshot?.changes.find((item) => item.id === target.id)?.text ?? null;
    return target.kind === "decision" ? (snapshot?.decisions.find((item) => item.id === target.id)?.text ?? null) : null;
}

async function readChapter(id: string | null): Promise<void> {
    if (id === null) return resetReads();
    // 断开时留着读到过的，连上再重读。
    if (props.reads.connection.value !== "online") return;
    const seq = ++readSeq;
    if (readFor.value !== id) {
        foreshadows.value = [];
        guards.value = [];
        people.value = [];
        readFor.value = null;
    }
    const position = {kind: "chapter" as const, chapter: id, edge: "end" as const};
    const present = castOf(props.beatsStore.snapshot.value?.changes ?? [], beats.value);
    try {
        const [ledger, before, secrets] = await Promise.all([
            props.client.call("ledger", {position, mode: "planned", segment: "all", limit: 200}),
            props.client.beforeWriting ? props.client.beforeWriting(id) : null,
            props.client.call("secrets", {position, mode: "planned", segment: "all", ...(present.length > 0 ? {people: [...present]} : {}), limit: 50}),
        ]);
        if (seq !== readSeq) return;
        foreshadows.value = ledger.ok ? chapterForeshadows(id, ledger.value.items, ledger.value.names) : [];
        guards.value = before !== null && before.ok ? chapterGuards(before.value, nameOfRef, text) : [];
        people.value = secrets.ok ? stagePeople(secrets.value, present, (entry) => nameOfRef({kind: "entry", id: entry}), text) : [];
        readFailed.value = !ledger.ok || !secrets.ok;
        readFor.value = id;
    } catch {
        if (seq !== readSeq) return;
        readFailed.value = true;
    }
}
watch(() => [chapterId.value, props.beatsStore.dataRevision.value, props.reads.connection.value] as const, ([id]) => void readChapter(id), {immediate: true});
const read = computed(() => readFor.value !== null && readFor.value === chapterId.value);

const GROUPS = [["planted", "cheat.foreshadowPlanted"], ["echoed", "cheat.foreshadowEchoed"], ["silent", "cheat.foreshadowSilent"]] as const satisfies ReadonlyArray<readonly [ForeshadowGroup, string]>;
const foreshadowGroups = computed(() => GROUPS.map(([group, title]) => ({group, title: text(title), items: foreshadows.value.filter((item) => item.group === group)})).filter((item) => item.items.length > 0));
const ROLE_KEY = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const satisfies Readonly<Record<Role, string>>;
const DEGREE_KEY = {misbelieves: "cheat.stageMisbelieves", knows: "cheat.stageKnows", suspects: "cheat.stageSuspects", unaware: "cheat.stageUnaware", forgot: "cheat.stageForgot"} as const;

// ── 页签：换页签时内容从那一侧挪进来，换章时只淡入 ──

type Pane = "beats" | "foreshadow" | "people";
const PANES: readonly Pane[] = ["beats", "foreshadow", "people"];
const pane = ref<Pane>("beats");
const tabs = computed(() => [
    {value: "beats", label: text("cheat.tabBeats"), count: beats.value.length},
    {value: "foreshadow", label: text("cheat.tabForeshadow"), ...(read.value ? {count: foreshadows.value.length} : {})},
    {value: "people", label: text("cheat.tabPeople")},
]);
const scroller = useTemplateRef<HTMLElement>("scroller");
const content = useTemplateRef<HTMLElement>("content");
function showPane(next: string): void {
    const from = PANES.indexOf(pane.value);
    const to = PANES.indexOf(next as Pane);
    if (to < 0 || to === from) return;
    pane.value = next as Pane;
    void nextTick(() => {
        if (scroller.value !== null) scroller.value.scrollTop = 0;
        if (content.value !== null) playContentEnter(content.value, {x: to > from ? 1 : -1});
    });
}
/** 换章的那一下章号亮一下，说明内容跟着换了；第一次出现不亮。 */
const synced = ref(false);
watch(chapterId, (next, previous) => {
    outlineOpen.value = false;
    if (next === null || previous === null) return;
    synced.value = true;
    void nextTick(() => {
        if (scroller.value !== null) scroller.value.scrollTop = 0;
        if (content.value !== null) playContentEnter(content.value);
    });
});

// ---------------------------------------------------------------------------
// 在这里呼出「编辑这一拍」共用窗口（与因果网/编排共用同一份撤销栈与状态）
// ---------------------------------------------------------------------------

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return text("overlay.offlineReadonly");
    return null;
});
const isReadonly = computed(() => readonlyReason.value !== null);

const editOpen = computed(() => props.beatsStore.editWindow.value.open && props.beatsStore.editWindow.value.owner === "chapter-cheat");
const editBeatId = computed(() => (editOpen.value ? props.beatsStore.selection.value.beatId : null));
const editWorldId = computed(() => {
    const bid = editBeatId.value;
    return (bid ? idx.value.beatById.get(bid)?.worldId : null) ?? MAIN_LINE;
});
const editWorldView = computed(() => buildWorldView(idx.value, editWorldId.value));
const editTimes = computed(() => solveBeatTimes(idx.value, editWorldView.value));
const editRef = ref<InstanceType<typeof StoryBeatNetEdit> | null>(null);

const editHost = useRealBeatEditHost({
    store: props.beatsStore,
    origin: "chapter-cheat",
    worldId: editWorldId,
    beatId: editBeatId,
    state: beatState,
    idx,
    view: editWorldView,
    times: editTimes,
    onStartPick: (_kind, beatId) => {
        // 需要挑拍操作时无缝切入 F-1 因果网大画布继续操作
        props.beatsStore.closeBeatEditor();
        props.onOpenCanvas({mode: "causal-net", beatId});
    },
    onGoBeat: (targetBeatId) => {
        props.beatsStore.select(targetBeatId, "chapter-cheat");
    },
    onRestoreDraft: (field, value) => {
        editRef.value?.restoreDraft(field, value);
    },
});

function selectBeat(item: CheatBeat): void {
    props.beatsStore.select(item.beat.id, "chapter-cheat", item.telling.id);
}
function editBeat(item: CheatBeat): void {
    selectBeat(item);
    props.beatsStore.openBeatEditor("chapter-cheat", item.beat.id, "text");
}
function locateInNet(item: CheatBeat): void {
    selectBeat(item);
    props.onOpenCanvas({mode: "causal-net", beatId: item.beat.id});
}
function locateInArrange(item: CheatBeat): void {
    selectBeat(item);
    props.onOpenCanvas({mode: "arrange", chapterId: item.telling.chapterId});
}
const openCanvas = (): void => props.onOpenCanvas({mode: "causal-net", ...(chapterId.value === null ? {} : {chapterId: chapterId.value})});

/** 没有章可看时给几章直接选。 */
const quickChapters = computed(() => beatState.value.chapters.filter((item) => item.order > 0).slice(0, 8));

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="ccv-root" data-plot-chapter-cheat :data-cheat-chapter="chapterId ?? ''">
        <!-- 面板头给了位置就送进去；没有（几个视图叠成标签）时画在自己顶上。 -->
        <header v-if="props.follow === null" v-show="headAt === null && chapter !== null" class="ccv-head">
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <span class="ccv-head__title">{{ text("cheat.title") }}</span>
                <span v-if="chapter !== null" class="ccv-head__chapter" :data-synced="synced ? '' : undefined" data-cheat-label @animationend="synced = false">{{ chapter.label }}</span>
            </Teleport>
        </header>

        <div v-if="props.reads.connection.value === 'no-project'" class="ccv-state">
            <p>{{ text("page.unbound") }}</p>
        </div>
        <div v-else-if="!loaded && props.beatsStore.error.value !== null" class="ccv-state">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>
        <div v-else-if="!loaded" class="ccv-state">
            <p role="status" aria-busy="true">{{ text("page.loading") }}</p>
        </div>
        <div v-else-if="chapter === null" class="ccv-state" data-cheat-empty>
            <p class="ccv-state__title">{{ text("cheat.noChapterTitle") }}</p>
            <ul v-if="quickChapters.length > 0" class="ccv-quick">
                <li v-for="item in quickChapters" :key="item.id">
                    <button type="button" class="ccv-quick__item nb-ui-focus-ring" :data-cheat-pick-chapter="item.id" @click="pinned = item.id">
                        <span class="ccv-num">{{ item.label }}</span>
                        <span class="truncate">{{ item.title }}</span>
                    </button>
                </li>
            </ul>
            <p v-else>{{ text("cheat.noChapters") }}</p>
        </div>

        <template v-else>
            <div class="ccv-context" data-cheat-head>
                <span class="ccv-context__name" :title="chapter.title"><span v-if="props.follow !== null" class="ccv-num" data-cheat-label>{{ chapter.label }}</span> {{ chapter.title || (props.follow === null ? chapter.label : "") }}</span>
                <span class="ccv-context__nav">
                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :disabled="place?.previous == null" :aria-label="text('cheat.previousChapter')" :title="text('cheat.previousChapter')" data-cheat-previous @click="goChapter(place?.previous ?? null)" />
                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :disabled="place?.next == null" :aria-label="text('cheat.nextChapter')" :title="text('cheat.nextChapter')" data-cheat-next @click="goChapter(place?.next ?? null)" />
                </span>
            </div>
            <div class="ccv-tabs">
                <Tabs :model-value="pane" :items="tabs" size="sm" plain-count flush :baseline="false" :aria-label="text('cheat.title')" data-cheat-tabs @update:model-value="showPane" />
            </div>

            <div class="ccv-main">
                <div ref="scroller" class="ccv-scroll" tabindex="-1">
                    <div ref="content" class="ccv-content" role="tabpanel" :aria-label="tabs.find((item) => item.value === pane)?.label" :data-cheat-pane="pane">
                        <!-- 细纲与拍卡 -->
                        <template v-if="pane === 'beats'">
                            <section class="ccv-section" data-cheat-outline>
                                <h3 class="ccv-section__head">
                                    <span>{{ text("cheat.outlineHeading") }}</span>
                                    <span v-if="place !== null" class="ccv-section__meta">{{ place.volume === null ? text("cheat.placeNoVolume", {index: place.index, count: place.count}) : text("cheat.place", {volume: place.volume, index: place.index, count: place.count}) }}</span>
                                </h3>
                                <dl v-if="outlineFacts.length > 0" class="ccv-facts">
                                    <template v-for="[key, values] in outlineFacts" :key="key">
                                        <dt>{{ text(key) }}</dt>
                                        <dd :title="values.join('、')">{{ values.join("、") }}</dd>
                                    </template>
                                </dl>
                                <button
                                    v-if="outline.lines.length > 0"
                                    type="button"
                                    class="ccv-outline nb-ui-focus-ring"
                                    :aria-expanded="outlineOpen"
                                    @click="outlineOpen = !outlineOpen"
                                >
                                    <span :class="{'ccv-outline__clip': !outlineOpen}">{{ outline.lines.join("；") }}</span>
                                </button>
                                <p v-else class="ccv-muted">{{ text("cheat.noOutline") }}</p>
                            </section>

                            <section v-if="guards.length > 0" class="ccv-section" data-cheat-reminders>
                                <h3 class="ccv-section__head"><span>{{ text("cheat.remindersHeading") }}</span><span class="ccv-section__meta">{{ guards.length }}</span></h3>
                                <ul class="ccv-rows">
                                    <li v-for="item in guards" :key="item.key">
                                        <button type="button" class="ccv-row ccv-fore nb-ui-focus-ring-inset" data-cheat-reminder="guard" @click="props.onOpenDecisions()">
                                            <span class="ccv-fore__name">{{ item.title }}</span>
                                            <span class="ccv-fore__flag" :class="item.kind === 'guard' ? 'ccv-danger' : 'ccv-warn'">{{ item.detail }}</span>
                                        </button>
                                    </li>
                                </ul>
                            </section>

                            <section class="ccv-section" data-cheat-beats>
                                <h3 class="ccv-section__head">
                                    <span>{{ text("cheat.beatsHeading") }}</span>
                                    <span class="ccv-section__meta" data-cheat-count>{{ text("cheat.beatCount", {written, total: beats.length}) }}</span>
                                </h3>
                                <p v-if="beats.length === 0" class="ccv-muted" data-cheat-no-beats>{{ text("cheat.noBeats") }}</p>
                                <ol v-else class="ccv-rows">
                                    <li
                                        v-for="item in beats"
                                        :key="item.telling.id"
                                        class="ccv-row ccv-beat"
                                        :data-selected="selectedBeat === item.beat.id ? '' : undefined"
                                        :data-cheat-beat="item.beat.id"
                                        :data-cheat-status="item.status"
                                        @click="selectBeat(item)"
                                        @dblclick="editBeat(item)"
                                    >
                                        <span class="ccv-num ccv-beat__num">{{ item.orderIndex }}</span>
                                        <span class="ccv-mark" role="img" :aria-label="text(STATUS_KEY[item.status])" :title="text(STATUS_KEY[item.status])"></span>
                                        <div class="ccv-beat__body">
                                            <p class="ccv-beat__text">{{ item.beat.text }}</p>
                                            <p class="ccv-beat__meta">
                                                <span v-if="item.status !== 'written'" :class="{'ccv-warn': item.status === 'lost'}">{{ text(STATUS_KEY[item.status]) }}</span>
                                                <span v-if="item.perspectiveName !== null" class="ccv-pov"><i :style="{background: item.perspectiveHue ?? 'var(--text-muted)'}" aria-hidden="true"></i>{{ item.perspectiveName }}</span>
                                                <span v-if="item.telling.flashback">{{ text("cheat.flashback") }}</span>
                                                <span v-if="item.sceneTitle !== null">{{ item.sceneTitle }}</span>
                                            </p>
                                            <p v-if="item.cause !== null" class="ccv-beat__cause" :title="item.cause">{{ text("cheat.causedBy", {text: item.cause}) }}</p>
                                        </div>
                                        <div class="ccv-beat__actions" @click.stop @dblclick.stop>
                                            <IconButton size="xs" icon-class="i-lucide-pencil" :aria-label="text('cheat.editBeat')" :title="text('cheat.editBeat')" :data-cheat-edit="item.beat.id" @click="editBeat(item)" />
                                            <IconButton size="xs" icon-class="i-lucide-network" :aria-label="text('cheat.locateNet')" :title="text('cheat.locateNet')" :data-cheat-locate-net="item.beat.id" @click="locateInNet(item)" />
                                            <IconButton size="xs" icon-class="i-lucide-columns-3" :aria-label="text('cheat.locateArrange')" :title="text('cheat.locateArrange')" :data-cheat-locate-arrange="item.beat.id" @click="locateInArrange(item)" />
                                        </div>
                                    </li>
                                </ol>
                            </section>
                        </template>

                        <p v-else-if="!read" class="ccv-muted ccv-section" role="status" :aria-busy="!readFailed">{{ text(readFailed ? "cheat.readFailed" : "page.loading") }}</p>

                        <!-- 伏笔账本 -->
                        <template v-else-if="pane === 'foreshadow'">
                            <p v-if="foreshadowGroups.length === 0" class="ccv-muted ccv-section" data-cheat-no-foreshadow>{{ text("cheat.noForeshadow") }}</p>
                            <section v-for="group in foreshadowGroups" :key="group.group" class="ccv-section" :data-cheat-foreshadow-group="group.group">
                                <h3 class="ccv-section__head"><span>{{ group.title }}</span><span class="ccv-section__meta">{{ group.items.length }}</span></h3>
                                <ul class="ccv-rows">
                                    <li v-for="item in group.items" :key="item.id">
                                        <button type="button" class="ccv-row ccv-fore nb-ui-focus-ring-inset" data-cheat-reminder="foreshadow" @click="props.onOpenLedger()">
                                            <span class="ccv-fore__name">{{ item.name }}</span>
                                            <span v-if="item.silentChapters !== null" class="ccv-fore__flag ccv-warn">{{ text("ledger.silent", {count: item.silentChapters}) }}</span>
                                            <span v-else class="ccv-fore__flag">{{ text(ROLE_KEY[item.role!]).trim() }}<template v-if="!item.written"> · {{ text("cheat.statusPlanned") }}</template></span>
                                            <span v-if="item.note !== null" class="ccv-fore__note">{{ item.note }}</span>
                                        </button>
                                    </li>
                                </ul>
                            </section>
                        </template>

                        <!-- 人物与知情 -->
                        <template v-else>
                            <p v-if="people.length === 0" class="ccv-muted ccv-section" data-cheat-no-people>{{ text("cheat.noPeople") }}</p>
                            <section v-for="person in people" :key="person.id" class="ccv-section" :data-cheat-stage-person="person.id">
                                <h3 class="ccv-section__head"><span>{{ person.name }}</span></h3>
                                <p v-if="person.knowing.length === 0" class="ccv-muted">{{ text("cheat.nothingToWatch") }}</p>
                                <ul v-else class="ccv-knowing">
                                    <li v-for="item in person.knowing" :key="item.pointId" :data-cheat-stage-item="item.pointId" :data-cheat-stage-degree="item.degree" :data-cheat-redline="item.redline ? 'true' : undefined">
                                        <span class="ccv-degree" :data-degree="item.degree">{{ text(DEGREE_KEY[item.degree]) }}</span>
                                        <div>
                                            <p class="ccv-knowing__point">{{ item.pointName }}</p>
                                            <p v-if="item.belief !== null" class="ccv-knowing__sub" data-cheat-misbelief>“{{ item.belief }}”</p>
                                            <p v-if="item.redline || item.gap !== null" class="ccv-knowing__sub">
                                                <span v-if="item.redline" class="ccv-danger">{{ text("cheat.stageRedline") }}</span>
                                                <span v-if="item.gap !== null" data-cheat-irony>{{ item.gap }}</span>
                                            </p>
                                        </div>
                                    </li>
                                </ul>
                            </section>
                        </template>
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>

            <footer class="ccv-foot" data-cheat-footer>
                <Button v-if="pane === 'foreshadow'" size="xs" variant="ghost" data-cheat-open-ledger @click="props.onOpenLedger()">{{ text("cheat.openLedger") }}</Button>
                <Button v-else-if="pane === 'people' && props.onOpenSecrets !== undefined" size="xs" variant="ghost" data-cheat-open-secrets @click="props.onOpenSecrets()">{{ text("cheat.stageOpenSecrets") }}</Button>
                <Button v-else-if="props.follow === null" size="xs" variant="ghost" data-cheat-split-arrange @click="props.onOpenArrangeSplit(chapterId ?? undefined)">{{ text("cheat.splitArrange") }}</Button>
                <span v-else />
                <Button size="xs" variant="ghost" data-cheat-open-canvas @click="openCanvas">{{ text("cheat.openCanvas") }}</Button>
            </footer>

            <!-- 共用编辑一拍浮窗 -->
            <StoryBeatNetEdit
                ref="editRef"
                :open="editOpen"
                :data="editHost.panel.value"
                :pick-at="null"
                dock="body"
                :width="420"
                :max-height="620"
                :parse="editHost.parse"
                :preview="editHost.preview"
                :tellings="editHost.tellings.value"
                :perspectives="editHost.perspectives.value"
                :telling-go="false"
                :telling-add="false"
                :readonly="isReadonly"
                :readonly-reason="readonlyReason"
                :saving="props.beatsStore.busy.value"
                :field-errors="editHost.fieldErrors.value"
                @close="props.beatsStore.closeBeatEditor()"
                @text="editHost.handlers.text"
                @description="editHost.handlers.description"
                @certainty="editHost.handlers.certainty"
                @booked="editHost.handlers.booked"
                @opening="editHost.handlers.opening"
                @ending="editHost.handlers.ending"
                @standalone="editHost.handlers.standalone"
                @order="editHost.handlers.order"
                @take-out="editHost.handlers.takeOut"
                @join-scene="editHost.handlers.joinScene"
                @participants="editHost.handlers.participants"
                @place="editHost.handlers.place"
                @tags="editHost.handlers.tags"
                @tag-create-attach="editHost.handlers.tagCreateAttach"
                @tag-update="editHost.handlers.tagUpdate"
                @tag-delete="editHost.handlers.tagDelete"
                @time-add="editHost.handlers.timeAdd"
                @time-remove="editHost.handlers.timeRemove"
                @time-edge="editHost.handlers.timeEdge"
                @pick="editHost.handlers.pick"
                @why="editHost.handlers.why"
                @unlink="editHost.handlers.unlink"
                @go="editHost.handlers.go"
                @telling-perspective="editHost.handlers.tellingPerspective"
                @telling-remove="editHost.handlers.tellingRemove"
            />
        </template>
    </div>
</template>

<style scoped>
.ccv-root {
    --ccv-inset: 16px;
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    overflow: hidden;
    color: var(--text-main);
}

.ccv-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--ccv-inset) var(--space-2);
}

.ccv-head__title {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

.ccv-head__chapter {
    margin-inline-start: 6px;
    padding: 1px 7px;
    border-radius: var(--radius-control);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 18px;
    white-space: nowrap;
}

.ccv-head__chapter[data-synced] {
    animation: ccv-synced var(--motion-layout) var(--ease-layout);
}

@keyframes ccv-synced {
    40% {
        background: color-mix(in srgb, var(--accent-main) 34%, var(--accent-bg));
    }
}

.ccv-state {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-5) var(--ccv-inset);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.ccv-state__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.ccv-quick__item {
    display: flex;
    width: 100%;
    min-width: 0;
    gap: var(--space-4);
    padding: 6px 8px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ccv-quick__item:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ccv-context {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding-inline: var(--ccv-inset) var(--space-4);
}

.ccv-context__name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-context__nav {
    display: flex;
    flex: none;
}

.ccv-tabs {
    flex: none;
    padding: 2px var(--ccv-inset) 0;
}

.ccv-main {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.ccv-scroll {
    min-height: 0;
    flex: 1;
    overflow: hidden auto;
    overscroll-behavior: contain;
    outline: none;
}

.ccv-content {
    padding: var(--space-3) var(--ccv-inset) var(--space-5);
}

.ccv-section {
    padding-block: var(--space-4);
}

.ccv-section__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    margin: 0 0 6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.ccv-section__head > :first-child {
    flex: none;
}

.ccv-section__meta {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-weight: var(--weight-normal, 400);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-muted {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.6;
}

.ccv-facts {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 3px 10px;
    margin: 0 0 8px;
    font-size: var(--text-xs);
    line-height: 1.5;
}

.ccv-facts dt {
    color: var(--text-muted);
}

.ccv-facts dd {
    overflow: hidden;
    margin: 0;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 细纲与下面的拍不同：整段铺一层浅底，点它展开全文。 */
.ccv-outline {
    display: block;
    width: 100%;
    padding: 9px 11px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.68;
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-outline:hover {
    background: var(--bg-hover);
}

.ccv-outline__clip {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
}

.ccv-rows {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0 -8px;
}

.ccv-row {
    width: 100%;
    padding: 7px 8px;
    border-radius: var(--radius-control);
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-row:hover {
    background: var(--bg-hover);
}

.ccv-row[data-selected] {
    background: var(--accent-bg);
}

.ccv-num {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.ccv-beat {
    position: relative;
    display: grid;
    grid-template-columns: 16px 9px minmax(0, 1fr);
    column-gap: 7px;
    cursor: default;
}

.ccv-beat__num {
    line-height: 20px;
    text-align: end;
}

/* 实心点写了，空心圈排了还没写，断开的圈是对应的正文找不到了。 */
.ccv-mark {
    width: 7px;
    height: 7px;
    margin-top: 7px;
    border: 1.5px solid var(--text-muted);
    border-radius: 50%;
}

[data-cheat-status="written"] > .ccv-mark {
    border-color: var(--accent-main);
    background: var(--accent-main);
}

[data-cheat-status="lost"] > .ccv-mark {
    border-color: var(--status-warning);
    border-style: dashed;
}

.ccv-beat__text {
    font-size: var(--text-sm);
    line-height: 20px;
}

[data-cheat-status="written"] .ccv-beat__text {
    color: var(--text-secondary);
}

.ccv-beat__meta,
.ccv-beat__cause {
    margin-top: 1px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.ccv-beat__meta {
    display: flex;
    flex-wrap: wrap;
    column-gap: 10px;
}

.ccv-beat__cause {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-pov {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.ccv-pov i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
}

/* 按钮浮在行的右上角：不占宽，出现时文字不折行。 */
.ccv-beat__actions {
    position: absolute;
    top: 4px;
    right: 4px;
    display: flex;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: 0 0 0 1px var(--divider);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ccv-beat:hover .ccv-beat__actions,
.ccv-beat:focus-within .ccv-beat__actions {
    opacity: 1;
    pointer-events: auto;
}

@media (hover: none) {
    .ccv-beat[data-selected] .ccv-beat__actions {
        opacity: 1;
        pointer-events: auto;
    }
}

.ccv-fore {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 10px;
}

.ccv-fore__name {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.ccv-fore__flag {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.ccv-fore__note {
    grid-column: 1 / -1;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.55;
}

.ccv-warn {
    color: var(--status-warning);
}

.ccv-danger {
    color: var(--status-danger);
}

.ccv-knowing {
    display: flex;
    flex-direction: column;
    gap: 9px;
}

.ccv-knowing > li {
    display: grid;
    grid-template-columns: 4em minmax(0, 1fr);
    column-gap: 8px;
    font-size: var(--text-xs);
}

.ccv-degree {
    color: var(--text-muted);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.ccv-degree[data-degree="knows"] {
    color: var(--status-success);
}

.ccv-degree[data-degree="misbelieves"] {
    color: var(--status-warning);
}

.ccv-knowing__point {
    font-size: var(--text-sm);
    line-height: 20px;
}

.ccv-knowing__sub {
    display: flex;
    flex-wrap: wrap;
    column-gap: 8px;
    color: var(--text-muted);
    line-height: 1.55;
}

.ccv-foot {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    min-height: 40px;
    margin-inline: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

@media (prefers-reduced-motion: reduce) {
    .ccv-head__chapter[data-synced] {
        animation-duration: 1ms;
    }
}
</style>
