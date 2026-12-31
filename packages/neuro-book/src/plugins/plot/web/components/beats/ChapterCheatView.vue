<script setup lang="ts">
/**
 * “本章剧情”（同名 .md）：登记成 `workbench.views`，场景里是右岛或轻浮窗，IDE 模式里停靠或浮动。跟着正在编辑的章走，
 * 三个页签：细纲与拍卡、伏笔账本、人物与知情。数据怎么算见 `beats/chapter-cheat.ts`。
 */
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import {Button, DropdownMenu, IconButton, OverlayScrollbar, Select, Tabs, Textarea, ViewSwitch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SelectOption, ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import {BEAT_TEXT_MAX} from "../../../core/beats/beats";
import {composeCreateBeatInChapter} from "../../../core/beats/tellings";
import type {Role} from "../../../core/foreshadowing";
import type {PlotAuthorClient} from "../../author";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {parseBinderChapterId} from "../../beats/chapter-address";
import {chapterBeats, chapterOutline, chapterPlace} from "../../beats/chapter-cheat";
import type {CheatBeat, CheatForeshadow, ForeshadowGroup} from "../../beats/chapter-cheat";
import {snapshotName, useChapterReads} from "../../beats/chapter-reads";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes, type BeatState} from "../../beats/story-beat-model";
import {lineNameOf} from "../../labels";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import ChapterLoop from "./ChapterLoop.vue";
import StoryBeatNetEdit from "./StoryBeatNetEdit.vue";

defineOptions({name: "ChapterCheatView"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
    /** 在稿面旁边打开因果网并定位这一拍；编辑一拍里要挑拍时也走它。 */
    onOpenCausalNet: (beatId: string) => void;
    /** 在章节编排里看这一章。 */
    onOpenArrange: (chapterId: string) => void;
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
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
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
        drafts.value = {};
        added.value = null;
    }
    else if (connection === "online" && !loaded.value) void props.beatsStore.ensureLoaded();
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
/** 细纲那一段：几拍写着同一句时只念一遍，句末的标点让给分号。 */
const outlineText = computed(() => [...new Set(outline.value.lines.map((line) => line.replace(/[。；;.]+$/u, "")))].join("；"));
const outlineOpen = ref(false);
const selectedBeat = computed(() => props.beatsStore.selection.value.beatId);
const STATUS_KEY = {written: "cheat.statusWritten", planned: "cheat.statusPlanned", lost: "cheat.statusLost"} as const;

// ── 伏笔、要留意的事、人物与知情：按章从剧情服务读 ──

/** 换成谁的眼睛看“人物与知情”：null 是在场的人都列。 */
const actor = ref<string | null>(null);
const {foreshadows, guards, people, stage, candidates, read, failed: readFailed} = useChapterReads({actor, reads: props.reads, client: props.client, beatsStore: props.beatsStore, chapterId, beats, text});

/** 名字前的圆点：这个人有自己的视角时用视角的颜色，没有时留素色。 */
const hueByName = computed(() => new Map(beatState.value.perspectives.map((item) => [item.name, item.hue])));
const actorStrip = computed<ViewSwitchOption[]>(() => [{value: null, label: text("cheat.actorEveryone")}, ...stage.value.map((item): ViewSwitchOption => ({value: item.id, label: item.name}))]);
const pickActor = (id: ViewSwitchValue): void => {
    actor.value = typeof id === "string" ? id : null;
};
/** 从菜单里选的人不在上面那一排时，菜单按钮写他的名字。 */
const elsewhereActor = computed(() => (actor.value !== null && !stage.value.some((item) => item.id === actor.value) ? actorName.value : null));
const actorName = computed(() => (actor.value === null ? null : (candidates.value.find((item) => item.id === actor.value)?.name ?? null)));
const EVERYONE = "everyone";
const actorItems = computed<DropdownMenuItemData[]>(() => [
    {id: EVERYONE, type: "radio", group: "actor", label: text("cheat.actorEveryone"), checked: actor.value === null},
    {id: "sep", label: "", separator: true},
    ...candidates.value.map((item): DropdownMenuItemData => ({id: `p:${item.id}`, type: "radio", group: "actor", label: item.name, checked: item.id === actor.value})),
]);
const chooseActor = (id: string): void => {
    actor.value = id === EVERYONE ? null : id.slice(2);
};
// 选着的人在这一章还没出场，或被删了：回到在场的人，不留一个选不中的名字。
watch([read, candidates], ([done]) => {
    if (done && !readFailed.value && actor.value !== null && actorName.value === null) actor.value = null;
});

const GROUPS = [["planted", "cheat.foreshadowPlanted"], ["echoed", "cheat.foreshadowEchoed"], ["silent", "cheat.foreshadowSilent"]] as const satisfies ReadonlyArray<readonly [ForeshadowGroup, string]>;
const foreshadowGroups = computed(() => GROUPS.map(([group, title]) => ({group, title: text(title), items: foreshadows.value.filter((item) => item.group === group)})).filter((item) => item.items.length > 0));
const ROLE_KEY = {plant: "cheat.herePlant", echo: "cheat.hereEcho", mislead: "cheat.hereMislead", partial: "cheat.herePartial", payoff: "cheat.herePayoff"} as const satisfies Readonly<Record<Role, string>>;
const hereForeshadows = computed(() => foreshadows.value.filter((item) => item.group !== "silent"));
const chapterAt = computed(() => new Map(beatState.value.chapters.filter((item) => item.order > 0).sort((a, b) => a.order - b.order).map((item, at) => [item.id, at])));
/** 埋在哪一章、离本章多远、上次在哪提到；一样都读不到时不画这一行。 */
function foreshadowTrace(item: CheatForeshadow): string {
    const label = (id: string | null): string | null => (id === null ? null : (idx.value.chapterById.get(id)?.label ?? null));
    const planted = label(item.plantedIn);
    const last = item.lastMentioned === item.plantedIn ? null : label(item.lastMentioned);
    const here = chapterAt.value.get(chapterId.value ?? "");
    const from = chapterAt.value.get(item.plantedIn ?? "");
    return [
        ...(planted === null ? [] : [text("cheat.foreshadowPlace", {chapter: planted})]),
        ...(last !== null ? [text("cheat.foreshadowLast", {chapter: last})] : planted !== null && here !== undefined && from !== undefined && here > from ? [text("cheat.foreshadowAgo", {count: here - from})] : []),
    ].join(" · ");
}
const DEGREE_KEY = {misbelieves: "cheat.stageMisbelieves", knows: "cheat.stageKnows", suspects: "cheat.stageSuspects", unaware: "cheat.stageUnaware", forgot: "cheat.stageForgot"} as const;

// ── 页签：换页签时内容从那一侧挪进来，换章时只淡入 ──

type Pane = "beats" | "foreshadow" | "people";
const PANES: readonly Pane[] = ["beats", "foreshadow", "people"];
const pane = ref<Pane>("beats");
const tabs = computed(() => [
    {value: "beats", label: text("cheat.tabBeats"), count: beats.value.length},
    {value: "foreshadow", label: text("cheat.tabForeshadow"), ...(read.value ? {count: foreshadows.value.length} : {})},
    {value: "people", label: text("cheat.tabPeople"), ...(read.value ? {count: stage.value.length} : {})},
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
    addOpen.value = false;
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
    if (props.reads.connection.value !== "online") return text("cheat.offlineReadonly");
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
        // 挑拍要在图上点：关掉这里的编辑窗，到因果网接着做
        props.beatsStore.closeBeatEditor();
        props.onOpenCausalNet(beatId);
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
    props.onOpenCausalNet(item.beat.id);
}
function locateInArrange(item: CheatBeat): void {
    selectBeat(item);
    props.onOpenArrange(item.telling.chapterId);
}

// ── 记一拍：写进本章细纲的末尾 ──

const addOpen = ref(false);
/** 选择框里“不写视角”的值；视角记录的 id 不会是空串。 */
const NO_POV = "";
type AddDraft = {readonly text: string; readonly pov: string; readonly failure: string | null};
const EMPTY_DRAFT: AddDraft = {text: "", pov: NO_POV, failure: null};
/** 草稿按章存：写了一半换到别的章，字留在原来那一章，不会记进新的章；存的途中换了章，没写成的原因也落回原来那一章。 */
const drafts = ref<Readonly<Record<string, AddDraft>>>({});
function patchDraft(id: string | null, patch: Partial<AddDraft>): void {
    if (id !== null) drafts.value = {...drafts.value, [id]: {...(drafts.value[id] ?? EMPTY_DRAFT), ...patch}};
}
const addDraft = computed(() => (chapterId.value === null ? EMPTY_DRAFT : (drafts.value[chapterId.value] ?? EMPTY_DRAFT)));
const addText = computed({get: () => addDraft.value.text, set: (value) => patchDraft(chapterId.value, {text: value})});
const addPov = computed({get: () => addDraft.value.pov, set: (value) => patchDraft(chapterId.value, {pov: value})});
const addFailure = computed(() => addDraft.value.failure);
const adding = ref(false);
const addBox = useTemplateRef<HTMLElement>("addBox");
const addButton = useTemplateRef<HTMLButtonElement>("addButton");
const povOptions = computed<SelectOption[]>(() => [{value: NO_POV, label: text("cheat.addBeatNoPov")}, ...beatState.value.perspectives.map((item) => ({value: item.id, label: item.name}))]);

/** 表单收起后焦点回到“记一拍”：表单里的控件没了，焦点会掉到页面上，接着按的 Ctrl+Z 就到不了这个视图。 */
function focusAddButton(): void {
    void nextTick(() => addButton.value?.focus({preventScroll: true}));
}
function closeAdd(): void {
    addOpen.value = false;
    focusAddButton();
}
function openAdd(): void {
    if (addOpen.value) {
        closeAdd();
        return;
    }
    addOpen.value = true;
    undoNoticeId.value = null;
    if (addText.value === "") {
        const last = beats.value.at(-1)?.telling.perspectiveId;
        patchDraft(chapterId.value, {pov: last !== undefined && povOptions.value.some((item) => item.value === last) ? last : NO_POV, failure: null});
    }
    void nextTick(() => addBox.value?.querySelector("textarea")?.focus({preventScroll: true}));
}
async function addBeat(): Promise<void> {
    const target = chapterId.value;
    const words = addText.value.trim();
    if (target === null || words === "" || adding.value || isReadonly.value) return;
    const pov = addPov.value;
    adding.value = true;
    patchDraft(target, {failure: null});
    try {
        const outcome = await props.beatsStore.runWorldWrite({
            label: text("cheat.addBeat"),
            origin: "chapter-cheat",
            line: MAIN_LINE,
            compose: (ctx) => composeCreateBeatInChapter(ctx, {text: words, chapter: target, perspective: pov === NO_POV ? null : pov}),
        });
        if (!outcome.ok) {
            patchDraft(target, {failure: outcome.reason});
            return;
        }
        patchDraft(target, EMPTY_DRAFT);
        // 存的途中换了章：表单已经随换章收起，新的章上不该出现上一章的提示，也不抢焦点。
        if (chapterId.value !== target) return;
        if (outcome.revisionId !== undefined) added.value = {chapter: target, revision: outcome.revisionId};
        closeAdd();
    } finally {
        adding.value = false;
    }
}

// ── 撤销：与因果网、章节编排共用一份撤销栈 ──

/** 刚在这里记下的一拍。 */
const added = ref<{readonly chapter: string; readonly revision: string} | null>(null);
/** 栈是几处共用的：栈顶换成别的写入以后，“撤销”收回的就不是这一拍了，那时不给按钮。 */
const canTakeBack = computed(() => {
    const top = props.beatsStore.past.value.at(-1);
    return added.value !== null && added.value.chapter === chapterId.value && top?.kind === "world" && top.revisionId === added.value.revision;
});
/** 从这里撤销、重做后共用 store 给的那条提示；别处操作的提示不显示在这里。 */
const undoNoticeId = ref<number | null>(null);
const undoNotice = computed(() => {
    const notice = props.beatsStore.notice.value;
    return notice !== null && notice.id === undoNoticeId.value ? notice : null;
});
/** 正在收回刚记的那一拍：store 先出栈、写完才给提示，中间留着这一行，免得收起又展开。 */
const takingBack = ref(false);
async function stepHistory(kind: "undo" | "redo"): Promise<void> {
    // 只读时不碰栈：写不进去的一步会被 store 从栈里拿掉，恢复连接后就再也撤销不了。
    if (isReadonly.value || takingBack.value) return;
    const before = props.beatsStore.notice.value?.id;
    takingBack.value = kind === "undo" && canTakeBack.value;
    try {
        await props.beatsStore[kind]("chapter-cheat");
        const after = props.beatsStore.notice.value?.id;
        if (after !== undefined && after !== before) undoNoticeId.value = after;
    } finally {
        takingBack.value = false;
    }
    // “撤销”按钮随这一行换掉时焦点会掉到页面上；作者已经去了别处就不抢。
    await nextTick();
    if (document.activeElement === document.body) focusAddButton();
}
function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    if ((event.target as Element | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
    event.preventDefault();
    void stepHistory(event.shiftKey ? "redo" : "undo");
}

/** 没有章可看时给几章直接选。 */
const quickChapters = computed(() => beatState.value.chapters.filter((item) => item.order > 0).slice(0, 8));

/** 菜单项的 id 不能是空串（跟着章走的线是空串），一律加前缀。 */
const LINE_ITEM_PREFIX = "line:";
/** 换整个窗口在看的线：场景里平时不写线名，多于一条线时从这里换（命令面板里也有）。 */
const lineItems = computed<DropdownMenuItemData[]>(() => {
    const current = props.reads.line.value;
    const item = (id: string, label: string): DropdownMenuItemData => ({id: `${LINE_ITEM_PREFIX}${id}`, label, type: "checkbox", checked: id === current});
    return [item("", text("cheat.lineFollow")), ...props.reads.lineOptions.value.map((option) => item(option.id, `${"\u3000".repeat(option.depth)}${lineNameOf(option.id, props.reads.lineOptions.value, text)}`))];
});
const lineLabel = computed(() => text("cheat.line", {line: props.reads.line.value === "" ? text("cheat.lineFollow") : lineNameOf(props.reads.line.value, props.reads.lineOptions.value, text)}));

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="ccv-root" data-plot-chapter-cheat :data-cheat-chapter="chapterId ?? ''" @keydown="onKeydown">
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
                    <DropdownMenu v-if="props.reads.lineOptions.value.length > 1" :items="lineItems" align="end" @select="(id: string) => props.reads.setLine(id.slice(LINE_ITEM_PREFIX.length))">
                        <IconButton size="xs" icon-class="i-lucide-git-branch" :aria-label="lineLabel" :title="lineLabel" data-cheat-line />
                    </DropdownMenu>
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
                                <h3 class="ccv-section__head"><span>{{ text("cheat.outlineHeading") }}</span></h3>
                                <p v-if="place !== null || outlineFacts.length > 0" class="ccv-arc">
                                    <strong v-if="place !== null">{{ place.volume === null ? text("cheat.placeNoVolume", {index: place.index, count: place.count}) : text("cheat.place", {volume: place.volume, index: place.index, count: place.count}) }}</strong>
                                    <span v-for="[key, values] in outlineFacts" :key="key" class="ccv-arc__fact">{{ text(key) }} {{ values.join("、") }}</span>
                                </p>
                                <button
                                    v-if="outline.lines.length > 0"
                                    type="button"
                                    class="ccv-outline nb-ui-focus-ring"
                                    :aria-expanded="outlineOpen"
                                    @click="outlineOpen = !outlineOpen"
                                >
                                    <span :class="{'ccv-outline__clip': !outlineOpen}">{{ outlineText }}</span>
                                </button>
                                <p v-else class="ccv-muted">{{ text("cheat.noOutline") }}</p>
                            </section>

                            <section class="ccv-section" data-cheat-beats>
                                <h3 class="ccv-section__head">
                                    <span>{{ text("cheat.beatsHeading") }}</span>
                                    <span class="ccv-section__end">
                                        <span v-if="beats.length > 0" class="ccv-section__meta" data-cheat-count>{{ text("cheat.beatCount", {written, total: beats.length}) }}</span>
                                        <button ref="addButton" type="button" class="ccv-link nb-ui-focus-ring" :disabled="isReadonly" :title="readonlyReason ?? undefined" :aria-expanded="addOpen" data-cheat-add-beat @click="openAdd"><span class="i-lucide-plus" aria-hidden="true" />{{ text("cheat.addBeat") }}</button>
                                    </span>
                                </h3>
                                <Transition name="nb-ui-expand">
                                    <div v-if="addOpen" ref="addBox" class="nb-ui-expand">
                                        <form class="ccv-add" data-cheat-add-form @submit.prevent="addBeat" @keydown.esc.stop="closeAdd">
                                            <Textarea v-model="addText" size="sm" autosize :min-rows="2" :max-rows="6" :maxlength="BEAT_TEXT_MAX" :placeholder="text('cheat.addBeatPlaceholder')" :aria-label="text('cheat.addBeat')" :invalid="addFailure !== null" data-cheat-add-text @keydown.ctrl.enter.prevent="addBeat" @keydown.meta.enter.prevent="addBeat" />
                                            <div class="ccv-add__row">
                                                <Select v-model="addPov" size="sm" :options="povOptions" :aria-label="text('cheat.addBeatPov')" data-cheat-add-pov />
                                                <span class="ccv-add__count" data-cheat-add-count>{{ addText.length }}/{{ BEAT_TEXT_MAX }}</span>
                                                <Button size="sm" variant="ghost" @click="closeAdd">{{ text("cheat.addBeatCancel") }}</Button>
                                                <Button size="sm" variant="primary" type="submit" :loading="adding" :disabled="addText.trim() === '' || isReadonly" data-cheat-add-save>{{ text("cheat.addBeatSave") }}</Button>
                                            </div>
                                            <p v-if="addFailure !== null" class="ccv-add__failure" role="alert">{{ addFailure }}</p>
                                        </form>
                                    </div>
                                </Transition>
                                <div role="status">
                                    <Transition name="nb-ui-expand">
                                        <div v-if="!addOpen && (canTakeBack || takingBack || undoNotice !== null)" class="nb-ui-expand">
                                            <p v-if="canTakeBack || takingBack" class="ccv-undo" data-cheat-added>
                                                <span>{{ text("cheat.addBeatDone") }}</span>
                                                <button type="button" class="ccv-link nb-ui-focus-ring" :disabled="isReadonly" :title="readonlyReason ?? undefined" data-cheat-undo @click="stepHistory('undo')">{{ text("cheat.addBeatUndo") }}</button>
                                            </p>
                                            <p v-else-if="undoNotice !== null" class="ccv-undo" :data-tone="undoNotice.tone" data-cheat-undo-notice>
                                                <span>{{ undoNotice.text }}</span>
                                                <button v-if="undoNotice.action !== undefined" type="button" class="ccv-link nb-ui-focus-ring" @click="undoNotice.action.run()">{{ undoNotice.action.label }}</button>
                                            </p>
                                        </div>
                                    </Transition>
                                </div>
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
                                        <span class="ccv-mark" role="img" :data-mark="item.status" :aria-label="text(STATUS_KEY[item.status])" :title="text(STATUS_KEY[item.status])"></span>
                                        <div class="ccv-beat__body">
                                            <p class="ccv-beat__text"><span class="ccv-beat__num">{{ item.orderIndex }}.</span><span>{{ item.beat.text }}</span></p>
                                            <p class="ccv-beat__meta">
                                                <span class="ccv-beat__state">
                                                    <span v-if="item.perspectiveName !== null">{{ item.perspectiveName }}</span>
                                                    <span class="ccv-status" :data-status="item.status">{{ text(STATUS_KEY[item.status]) }}</span>
                                                    <span v-if="item.telling.flashback">{{ text("cheat.flashback") }}</span>
                                                </span>
                                                <span v-if="item.sceneTitle !== null" class="ccv-beat__scene" :title="item.sceneTitle">{{ item.sceneTitle }}</span>
                                            </p>
                                            <Transition name="nb-ui-expand">
                                                <div v-if="item.cause !== null && selectedBeat === item.beat.id" class="nb-ui-expand"><p class="ccv-beat__cause">{{ text("cheat.causedBy", {text: item.cause}) }}</p></div>
                                            </Transition>
                                        </div>
                                        <div class="ccv-beat__actions" @click.stop @dblclick.stop>
                                            <IconButton size="xs" icon-class="i-lucide-pencil" :aria-label="text('cheat.editBeat')" :title="text('cheat.editBeat')" :data-cheat-edit="item.beat.id" @click="editBeat(item)" />
                                            <IconButton size="xs" icon-class="i-lucide-network" :aria-label="text('cheat.locateNet')" :title="text('cheat.locateNet')" :data-cheat-locate-net="item.beat.id" @click="locateInNet(item)" />
                                            <IconButton size="xs" icon-class="i-lucide-columns-3" :aria-label="text('cheat.locateArrange')" :title="text('cheat.locateArrange')" :data-cheat-locate-arrange="item.beat.id" @click="locateInArrange(item)" />
                                        </div>
                                    </li>
                                </ol>
                            </section>

                            <section v-if="guards.length > 0" class="ccv-section" data-cheat-reminders>
                                <h3 class="ccv-section__head"><span>{{ text("cheat.remindersHeading") }}</span><span class="ccv-section__meta">{{ text("cheat.groupCount", {count: guards.length}) }}</span></h3>
                                <ul class="ccv-rows">
                                    <li v-for="item in guards" :key="item.key">
                                        <button type="button" class="ccv-row ccv-guard nb-ui-focus-ring-inset" data-cheat-reminder="guard" @click="props.onOpenDecisions()">
                                            <span class="ccv-fore__name">{{ item.title }}</span>
                                            <span class="ccv-fore__flag" :data-tone="item.kind === 'premise-changed' ? 'warning' : 'danger'">{{ item.detail }}</span>
                                        </button>
                                    </li>
                                </ul>
                            </section>
                        </template>

                        <p v-else-if="!read" class="ccv-muted ccv-section" role="status" :aria-busy="!readFailed">{{ text(readFailed ? "cheat.readFailed" : "page.loading") }}</p>

                        <!-- 伏笔账本 -->
                        <template v-else-if="pane === 'foreshadow'">
                            <p v-if="foreshadowGroups.length === 0" class="ccv-muted ccv-section" data-cheat-no-foreshadow>{{ text("cheat.noForeshadow") }}</p>
                            <section v-else class="ccv-section">
                                <h3 class="ccv-section__head">
                                    <span>{{ text("cheat.foreshadowHeading") }}</span>
                                    <span v-if="hereForeshadows.length > 0" class="ccv-section__meta">{{ text("cheat.foreshadowCount", {written: hereForeshadows.filter((item) => item.written).length, total: hereForeshadows.length}) }}</span>
                                </h3>
                                <div v-for="group in foreshadowGroups" :key="group.group" class="ccv-group" :data-cheat-foreshadow-group="group.group">
                                    <h4 class="ccv-group__head"><span>{{ group.title }}</span><span>{{ text("cheat.groupCount", {count: group.items.length}) }}</span></h4>
                                    <ul class="ccv-rows">
                                        <li v-for="item in group.items" :key="item.id">
                                            <button type="button" class="ccv-row ccv-fore nb-ui-focus-ring-inset" :data-done="item.written ? '' : undefined" data-cheat-reminder="foreshadow" @click="props.onOpenLedger()">
                                                <span class="ccv-mark ccv-mark--sm" :data-mark="item.written ? 'foreshadow' : 'planned'" aria-hidden="true"></span>
                                                <span class="ccv-fore__name">{{ item.name }}</span>
                                                <span v-if="item.silentChapters !== null" class="ccv-fore__flag" data-tone="warning">{{ text("ledger.silent", {count: item.silentChapters}) }}</span>
                                                <span v-else-if="item.written" class="ccv-fore__flag" :title="text(ROLE_KEY[item.role!])">{{ text("cheat.foreshadowWritten") }}</span>
                                                <span v-else class="ccv-fore__flag" data-tone="accent">{{ text(ROLE_KEY[item.role!]) }}<span class="sr-only"> · {{ text("cheat.statusPlanned") }}</span></span>
                                                <span v-if="item.note !== null" class="ccv-fore__note">{{ item.note }}</span>
                                                <span v-if="foreshadowTrace(item) !== ''" class="ccv-fore__trace">{{ foreshadowTrace(item) }}</span>
                                            </button>
                                        </li>
                                    </ul>
                                </div>
                            </section>
                        </template>

                        <!-- 人物与知情 -->
                        <template v-else>
                            <section class="ccv-section ccv-people">
                                <h3 class="ccv-section__head">
                                    <span>{{ text("cheat.peopleHeading") }}</span>
                                    <DropdownMenu v-if="candidates.length > 0" :items="actorItems" align="end" @select="chooseActor">
                                        <button type="button" class="ccv-link ccv-link--quiet nb-ui-focus-ring" :title="text('hub.actor.label')" :data-cheat-actor="actor ?? ''"><span class="ccv-actor__name">{{ elsewhereActor ?? text("cheat.otherActor") }}</span><span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                                    </DropdownMenu>
                                </h3>
                                <ViewSwitch v-if="stage.length > 0" class="ccv-actor" :model-value="elsewhereActor === null ? actor : EVERYONE" :options="actorStrip" :aria-label="text('hub.actor.label')" @update:model-value="pickActor">
                                    <template #option-prefix="{option}"><i v-if="option.value !== null" class="ccv-actor__dot" :style="{background: hueByName.get(option.label ?? '') ?? undefined}" aria-hidden="true" /></template>
                                </ViewSwitch>
                                <p v-if="people.length === 0" class="ccv-muted" data-cheat-no-people>{{ text("cheat.noPeople") }}</p>
                                <div v-for="person in people" :key="person.id" class="ccv-person" :data-cheat-stage-person="person.id">
                                    <h4 v-if="actor === null || elsewhereActor !== null" class="ccv-person__name">{{ person.name }}</h4>
                                    <p v-if="person.knowing.length === 0" class="ccv-muted">{{ text("cheat.nothingToWatch") }}</p>
                                    <ul v-else class="ccv-knowing">
                                        <li v-for="item in person.knowing" :key="item.pointId" :data-cheat-stage-item="item.pointId" :data-cheat-stage-degree="item.degree" :data-cheat-redline="item.redline ? 'true' : undefined">
                                            <span class="ccv-degree" :data-degree="item.degree">{{ text(DEGREE_KEY[item.degree]) }}</span>
                                            <div>
                                                <p class="ccv-knowing__point">{{ item.pointName }}</p>
                                                <p v-if="item.belief !== null" class="ccv-knowing__belief" data-cheat-misbelief>“{{ item.belief }}”</p>
                                                <p v-if="item.redline || item.gap !== null" class="ccv-knowing__sub">
                                                    <span v-if="item.redline" class="ccv-danger">{{ text("cheat.stageRedline") }}</span>
                                                    <span v-if="item.gap !== null" data-cheat-irony>{{ item.gap }}</span>
                                                </p>
                                            </div>
                                        </li>
                                    </ul>
                                </div>
                            </section>
                        </template>

                        <!-- 换页签时只藏不拆：拼过的简报、等着的体检留着。 -->
                        <ChapterLoop
                            v-show="pane === 'beats'"
                            class="ccv-loop"
                            :reads="props.reads"
                            :client="props.client"
                            :chapter-id="chapter.id"
                            :outline="outline.lines"
                            :name-of="(target) => snapshotName(props.beatsStore, target)"
                            :on-open-models="props.onOpenModels"
                        />
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>

            <footer class="ccv-foot" data-cheat-footer>
                <button v-if="props.follow === null" type="button" class="ccv-foot__link nb-ui-focus-ring" data-cheat-split-arrange @click="props.onOpenArrangeSplit(chapterId ?? undefined)">{{ text("cheat.splitArrange") }}</button>
                <button v-if="pane === 'people' && props.onOpenSecrets !== undefined" type="button" class="ccv-foot__link ccv-foot__end nb-ui-focus-ring" data-cheat-open-secrets @click="props.onOpenSecrets()">{{ text("cheat.stageOpenSecrets") }}</button>
                <button v-else type="button" class="ccv-foot__link ccv-foot__end nb-ui-focus-ring" data-cheat-open-ledger @click="props.onOpenLedger()">{{ text("cheat.openLedger") }}</button>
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
    padding: 12px var(--ccv-inset) 6px;
}

.ccv-head__title {
    font-family: var(--workbench-head-title-font, inherit);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

.ccv-head__chapter {
    margin-inline-start: 8px;
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: calc(var(--text-xs) - 0.5px);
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
    padding: 2px 10px 4px var(--ccv-inset);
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
    gap: 2px;
}

.ccv-context__nav :deep(button) {
    color: var(--text-muted);
}

.ccv-context__nav :deep(button:hover:not(:disabled)) {
    color: var(--text-main);
}

/*
 * 页签照定稿：标题之间 18px、选中的加重、下面一根 1.5px 的短线。面板里不画通栏横线：停靠在侧栏时分节之间的线也是这个样子，
 * 里面再画就分不清哪里是下一节；段落靠留白与标题字重分开，底栏靠底色。nb-ui 的 Tabs 没有这几档，在这里
 * 改它按钮的样式；加重用描边，切换时宽度不变、后面的页签不挪。
 */
.ccv-tabs {
    flex: none;
    margin: 4px var(--ccv-inset) 0;
}

.ccv-tabs :deep([role="tablist"]) {
    gap: 18px;
    padding-bottom: 4px;
}

.ccv-tabs :deep([role="tab"]) {
    height: auto;
    gap: 5px;
    padding: 4px 0 7px;
    font-size: calc(var(--text-xs) + 0.5px);
    font-weight: var(--weight-normal, 400);
    line-height: 18px;
}

.ccv-tabs :deep([role="tab"]:not([aria-selected="true"])) {
    color: var(--text-muted);
}

.ccv-tabs :deep([role="tab"]:not([aria-selected="true"]):hover) {
    color: var(--text-main);
}

.ccv-tabs :deep([role="tab"][aria-selected="true"]) {
    color: var(--text-main);
    -webkit-text-stroke: 0.4px currentColor;
}

.ccv-tabs :deep([role="tab"]::after) {
    height: 1.5px;
    border-radius: 1px;
}

.ccv-tabs :deep([role="tab"] > span:last-child:not(:first-child)) {
    font-family: inherit;
    font-variant-numeric: tabular-nums;
    -webkit-text-stroke: 0;
}

.ccv-tabs :deep([role="tab"][aria-selected="true"] > span:last-child:not(:first-child)) {
    color: var(--accent-text);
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
    /* 上下没有线，滚动中的内容在两头淡出，不在页签和底栏边上齐齐切断。两头的留白比淡出的一截高，滚到头时什么也不会变淡。 */
    mask-image: linear-gradient(to bottom, transparent, #000 8px, #000 calc(100% - 16px), transparent);
}

.ccv-content {
    padding: 8px var(--ccv-inset) 20px;
}

.ccv-section {
    padding-block: 6px;
}

/* 段与段的距离明显大过标题与自己内容的距离（8px），不画线也看得出分组。 */
.ccv-section + .ccv-section {
    margin-top: 18px;
}

/* 写前简报与章节体检自带上下留白，它们之间的细线在这里也不画。 */
.ccv-loop {
    --cl-rule: 0;

    margin-top: 12px;
}

.ccv-section__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    margin: 0 0 8px;
    color: var(--text-main);
    font-size: calc(var(--text-xs) + 1px);
    font-weight: var(--weight-strong);
    letter-spacing: 0.01em;
    line-height: 20px;
}

.ccv-section__end {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 14px;
}

.ccv-link {
    flex: none;
    border-radius: 4px;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    letter-spacing: 0;
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

/* 图标当成行内的一个字放：整个按钮按文字的基线与左边的读数对齐。 */
.ccv-link > [class^="i-"] {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-inline: 0 3px;
    vertical-align: -1.5px;
}

.ccv-link:hover:not(:disabled) {
    color: var(--text-main);
}

.ccv-link:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.ccv-link--quiet {
    color: var(--text-muted);
    font-weight: var(--weight-normal, 400);
}

.ccv-section__head > :first-child {
    flex: none;
}

.ccv-section__meta {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-normal, 400);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-muted {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.6;
}

.ccv-arc {
    margin: 0 0 9px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.55;
}

.ccv-arc > strong {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.ccv-arc > * + *::before {
    color: var(--text-muted);
    content: " · ";
}

/* 细纲与下面的拍不同：整段铺一层浅底，点它展开全文。 */
.ccv-outline {
    display: block;
    width: 100%;
    padding: 9px 11px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 1px);
    line-height: 1.68;
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-outline:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.ccv-outline__clip {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 5;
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
    border-radius: 9px;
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
    grid-template-columns: 18px minmax(0, 1fr);
    column-gap: 10px;
    cursor: default;
}

/* 状态由正文里找不找得到算出来，点不动：打勾是写了，空框是排了还没写，虚线框是对应的正文找不到了。 */
.ccv-mark {
    display: grid;
    width: 18px;
    height: 18px;
    margin-top: 1px;
    place-items: center;
    border: 1.5px solid color-mix(in srgb, var(--text-main) 24%, transparent);
    border-radius: 5px;
    background: var(--bg-panel);
    color: var(--bg-panel);
}

/* 对勾用两条边画：图标字体的线在这个尺寸里太细。 */
.ccv-mark:is([data-mark="written"], [data-mark="foreshadow"])::after {
    width: 5px;
    height: 9px;
    margin-top: -2px;
    border: solid currentColor;
    border-width: 0 2px 2px 0;
    content: "";
    transform: rotate(45deg);
}

/* 状态色与次要文字调一下：一列打勾不比拍的文字抢眼，暗色里也不刺眼。 */
.ccv-mark[data-mark="written"] {
    border-color: transparent;
    background: color-mix(in srgb, var(--status-success) 80%, var(--text-muted));
}

.ccv-mark[data-mark="foreshadow"] {
    border-color: transparent;
    background: var(--accent-main);
}

.ccv-mark[data-mark="lost"] {
    border-color: var(--status-warning);
    border-style: dashed;
}

.ccv-mark--sm {
    width: 16px;
    height: 16px;
    margin-top: 2px;
}

.ccv-mark--sm::after {
    scale: 0.88;
}

.ccv-beat__text {
    display: flex;
    gap: 6px;
    font-size: calc(var(--text-sm) - 1px);
    line-height: 1.48;
}

.ccv-beat__num {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 19px;
}

[data-cheat-status="written"] .ccv-beat__text {
    color: var(--text-secondary);
}

.ccv-beat__meta,
.ccv-beat__cause {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    line-height: 18px;
}

.ccv-beat__meta {
    display: flex;
    justify-content: space-between;
    gap: 12px;
}

.ccv-beat__state {
    flex: none;
}

.ccv-beat__state > * + *::before {
    color: var(--text-muted);
    content: " · ";
    font-weight: var(--weight-normal, 400);
}

.ccv-beat__scene {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-status[data-status="written"] {
    color: color-mix(in srgb, var(--status-success) 80%, var(--text-muted));
    font-weight: var(--weight-strong);
}

.ccv-status[data-status="lost"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.ccv-add {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 2px 0 12px;
}

.ccv-add__row {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ccv-add__row > :first-child {
    min-width: 0;
    flex: 1;
}

.ccv-add__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.ccv-undo {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 20px;
}

.ccv-undo[data-tone="warn"] > span {
    color: var(--status-warning);
}

.ccv-add__failure {
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 1.55;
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

.ccv-group + .ccv-group {
    margin-top: 14px;
}

.ccv-group__head {
    display: flex;
    justify-content: space-between;
    margin-bottom: 4px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.ccv-group__head > :last-child {
    font-weight: var(--weight-normal, 400);
}

.ccv-fore,
.ccv-guard {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 10px;
}

.ccv-fore {
    grid-template-columns: 16px minmax(0, 1fr) auto;
}

.ccv-fore > .ccv-mark {
    align-self: start;
}

.ccv-fore__name {
    font-size: calc(var(--text-sm) - 1px);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.ccv-fore[data-done] .ccv-fore__name {
    color: var(--text-muted);
    text-decoration: line-through;
}

.ccv-fore__flag {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.ccv-fore__flag[data-tone="accent"] {
    color: var(--accent-text);
}

.ccv-fore__flag[data-tone="warning"] {
    color: var(--status-warning);
}

.ccv-fore__flag[data-tone="danger"] {
    color: var(--status-danger);
}

.ccv-fore__note,
.ccv-fore__trace {
    grid-column: 2 / -1;
    margin-top: 2px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    line-height: 1.5;
}

.ccv-fore__trace {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.ccv-danger {
    color: var(--status-danger);
}

.ccv-actor {
    flex-wrap: wrap;
    margin: 0 0 12px;
}

.ccv-actor__dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--text-muted);
}

.ccv-person + .ccv-person {
    margin-top: 16px;
}

.ccv-person__name {
    margin-bottom: 6px;
    font-size: calc(var(--text-xs) + 0.5px);
    font-weight: var(--weight-strong);
    line-height: 20px;
}

/* 程度那一列按这个人最长的一个词定宽：“蒙在鼓里”与英文的说法都不折行。 */
.ccv-knowing {
    display: grid;
    grid-template-columns: minmax(34px, max-content) minmax(0, 1fr);
    gap: 10px 8px;
}

.ccv-knowing > li {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    font-size: calc(var(--text-xs) - 0.5px);
}

.ccv-degree {
    color: var(--text-muted);
    white-space: nowrap;
    font-weight: var(--weight-strong);
    line-height: 20px;
}

.ccv-degree[data-degree="knows"] {
    color: var(--status-success);
}

.ccv-degree[data-degree="misbelieves"] {
    color: var(--status-warning);
}

.ccv-knowing__point {
    font-size: calc(var(--text-xs) + 0.5px);
    line-height: 20px;
}

/* 他信着的那句话是引出来的原话，用正文的楷体与说明分开。 */
.ccv-knowing__belief {
    width: fit-content;
    margin: 3px 0 2px;
    padding: 2px 8px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: calc(var(--text-xs) + 0.5px);
    line-height: 1.55;
}

.ccv-knowing__sub {
    display: flex;
    flex-wrap: wrap;
    column-gap: 8px;
    color: var(--text-muted);
    line-height: 1.6;
}

.ccv-foot {
    display: flex;
    flex: none;
    align-items: center;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    margin-inline: calc(var(--ccv-inset) - 4px);
    padding-block: 6px 12px;
}

.ccv-foot__link {
    padding: 3px 9px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 20px;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ccv-foot__link:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.ccv-foot__end {
    margin-inline-start: auto;
}

@media (prefers-reduced-motion: reduce) {
    .ccv-head__chapter[data-synced] {
        animation-duration: 1ms;
    }
}
</style>
