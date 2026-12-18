<script setup lang="ts">
/**
 * 原生工作台视图「本章剧情小抄」（同名 .md）：
 * 注册为 `workbench.views`，天然支持右侧停靠、底栏停靠与拖出浮动窗；
 * 自动跟随活动正文编辑器所在章节，展示真实本章拍卡流、伏笔与防穿帮提醒，以及快捷入口。
 */
import {computed, onMounted, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorLedgerRow} from "../../../core/author/ledger";
import type {BeforeWriting} from "../../../core/before-writing";
import type {Role} from "../../../core/foreshadowing";
import type {PlotAuthorClient} from "../../author";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {parseBinderChapterId} from "../../beats/chapter-address";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes, type Beat, type BeatState, type Telling} from "../../beats/story-beat-model";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatNetEdit from "./StoryBeatNetEdit.vue";

defineOptions({name: "ChapterCheatView"});

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
    /** 展开全书剧情大画布浮层。 */
    onOpenCanvas: (options?: {readonly mode?: "causal-net" | "arrange"; readonly beatId?: string; readonly chapterId?: string}) => void;
    /** 右分屏打开章节编排并定位本章。 */
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开伏笔账本。 */
    onOpenLedger: () => void;
    /** 打开待定与约束。 */
    onOpenDecisions: () => void;
}>();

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

/** 最近跟随或手动点选的章节 id，在切到非章节标签时保持安静不闪烁清空。 */
const pinnedChapterId = ref<string | null>(null);

const activeBinderChapterId = computed(() => parseBinderChapterId(props.activeDocument.value));

watch(
    activeBinderChapterId,
    (next) => {
        if (next !== null) {
            pinnedChapterId.value = next;
        }
    },
    {immediate: true},
);

watch(
    () => props.reads.connection.value,
    (conn) => {
        if (conn === "no-project") {
            pinnedChapterId.value = null;
            resetReminders();
        } else if (conn === "online" && props.beatsStore.snapshot.value === null) {
            void props.beatsStore.ensureLoaded();
        }
    },
);

onMounted(() => {
    if (props.reads.connection.value !== "no-project") {
        void props.beatsStore.ensureLoaded();
    }
});

const beatState = computed<BeatState>(() => {
    void props.beatsStore.dataRevision.value;
    return props.beatsStore.beatState(MAIN_LINE) ?? EMPTY_BEAT_STATE;
});

const idx = computed(() => buildBeatIndex(beatState.value));

const currentChapterId = computed<string | null>(() => {
    const candidate = activeBinderChapterId.value ?? pinnedChapterId.value;
    if (candidate === null) return null;
    if (props.beatsStore.snapshot.value !== null && !idx.value.chapterById.has(candidate)) {
        return null;
    }
    return candidate;
});

const followingActiveProse = computed(() => activeBinderChapterId.value !== null && activeBinderChapterId.value === currentChapterId.value);

const currentChapter = computed(() => {
    const id = currentChapterId.value;
    if (id === null) return null;
    return idx.value.chapterById.get(id) ?? null;
});

interface CheatBeatItem {
    readonly telling: Telling;
    readonly beat: Beat;
    readonly orderIndex: number;
    readonly perspectiveName: string | null;
    readonly perspectiveHue: string | null;
    readonly sceneTitle: string | null;
    readonly statusKind: "written" | "planned" | "lost";
    readonly causePreview: string | null;
}

const chapterItems = computed<readonly CheatBeatItem[]>(() => {
    const chapterId = currentChapterId.value;
    if (chapterId === null) return [];
    const index = idx.value;
    const tellings = beatState.value.tellings
        .filter((t) => t.chapterId === chapterId)
        .slice()
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const items: CheatBeatItem[] = [];
    for (const t of tellings) {
        const beat = index.beatById.get(t.beatId);
        if (!beat) continue;
        const pov = t.perspectiveId ? index.perspectiveById.get(t.perspectiveId) : undefined;
        const scene = beat.sceneId ? index.sceneById.get(beat.sceneId) : undefined;
        const statusKind: CheatBeatItem["statusKind"] = t.writtenEffective
            ? "written"
            : t.lostReason
                ? "lost"
                : "planned";
        const firstCause = beat.causes[0] ? index.beatById.get(beat.causes[0].beatId)?.text ?? null : null;
        items.push({
            telling: t,
            beat,
            orderIndex: items.length + 1,
            perspectiveName: pov?.name ?? null,
            perspectiveHue: pov?.hue ?? null,
            sceneTitle: scene?.title ?? null,
            statusKind,
            causePreview: firstCause,
        });
    }
    return items;
});

const writtenCount = computed(() => chapterItems.value.filter((item) => item.statusKind === "written").length);
const selectedBeatId = computed(() => props.beatsStore.selection.value.beatId);

// ---------------------------------------------------------------------------
// 本章防穿帮与伏笔提醒（真实后端按章读取，无提醒时不展示）
// ---------------------------------------------------------------------------

interface ChapterForeshadowReminder {
    readonly id: string;
    readonly name: string;
    readonly role: Role | null;
    readonly written: boolean;
    readonly note: string | null;
    readonly silentChapters: number | null;
    readonly kind: "chapter-node" | "silent";
}

interface ChapterGuardReminder {
    readonly key: string;
    readonly kind: "overdue-decision" | "premise-changed" | "guard";
    readonly title: string;
    readonly detail: string | null;
}

const foreshadowReminders = shallowRef<readonly ChapterForeshadowReminder[]>([]);
const guardReminders = shallowRef<readonly ChapterGuardReminder[]>([]);
const remindersLoading = ref(false);
let reminderSeq = 0;

function resetReminders(): void {
    reminderSeq += 1;
    foreshadowReminders.value = [];
    guardReminders.value = [];
    remindersLoading.value = false;
}

const ROLE_KEY = {
    plant: "ledger.role.plant",
    echo: "ledger.role.echo",
    mislead: "ledger.role.mislead",
    partial: "ledger.role.partial",
    payoff: "ledger.role.payoff",
} as const satisfies Readonly<Record<Role, string>>;

function roleLabel(role: Role): string {
    return text(ROLE_KEY[role]).trim();
}

function decisionTitleOf(id: string): string {
    const found = props.beatsStore.snapshot.value?.decisions.find((d) => d.id === id);
    return found?.text ?? id;
}

function findingSubjectLabel(objects: readonly {readonly kind: string; readonly id: string}[]): string {
    const snap = props.beatsStore.snapshot.value;
    const labels: string[] = [];
    for (const ref of objects) {
        if (ref.kind === "entry") {
            const name = snap?.entryById.get(ref.id)?.name;
            if (name && !labels.includes(name)) labels.push(name);
        } else if (ref.kind === "change") {
            const beat = snap?.changes.find((c) => c.id === ref.id)?.text;
            if (beat && !labels.includes(beat)) labels.push(beat);
        } else if (ref.kind === "decision") {
            const dec = snap?.decisions.find((d) => d.id === ref.id)?.text;
            if (dec && !labels.includes(dec)) labels.push(dec);
        }
        if (labels.length >= 2) break;
    }
    return labels.join(" · ");
}

function buildForeshadowReminders(
    chapterId: string,
    rows: readonly AuthorLedgerRow[],
    names: Readonly<Record<string, {readonly name: string}>>,
): ChapterForeshadowReminder[] {
    const out: ChapterForeshadowReminder[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
        const chapterNodes = row.nodes.filter((n) => n.chapter === chapterId);
        if (chapterNodes.length > 0) {
            const first = chapterNodes[0]!;
            seen.add(row.id);
            out.push({
                id: row.id,
                name: names[row.id]?.name ?? row.name ?? row.id,
                role: first.role,
                written: first.written,
                note: first.note ?? null,
                silentChapters: null,
                kind: "chapter-node",
            });
        }
    }
    let silentAdded = 0;
    for (const row of rows) {
        if (seen.has(row.id)) continue;
        if (row.silence !== null && row.silence.long && !row.dropped && row.stage !== "paidOff") {
            out.push({
                id: row.id,
                name: names[row.id]?.name ?? row.name ?? row.id,
                role: null,
                written: false,
                note: null,
                silentChapters: row.silence.chapters,
                kind: "silent",
            });
            silentAdded += 1;
            if (silentAdded >= 3) break;
        }
    }
    return out;
}

function buildGuardReminders(bw: BeforeWriting): ChapterGuardReminder[] {
    const out: ChapterGuardReminder[] = [];
    const seenOverdue = new Set<string>();
    for (const line of bw.lines) {
        for (const decisionId of line.overdue) {
            if (seenOverdue.has(decisionId)) continue;
            seenOverdue.add(decisionId);
            out.push({
                key: `overdue:${decisionId}`,
                kind: "overdue-decision",
                title: decisionTitleOf(decisionId),
                detail: text("cheat.reminderOverdue"),
            });
        }
        for (let i = 0; i < line.premiseChanged.length; i += 1) {
            const finding = line.premiseChanged[i]!;
            const subject = findingSubjectLabel(finding.objects);
            out.push({
                key: `premise:${line.line}:${String(i)}`,
                kind: "premise-changed",
                title: subject || text("cheat.reminderPremise"),
                detail: text("cheat.reminderPremise"),
            });
        }
        for (let i = 0; i < line.guards.length; i += 1) {
            const finding = line.guards[i]!;
            const subject = findingSubjectLabel(finding.objects);
            out.push({
                key: `guard:${line.line}:${String(i)}`,
                kind: "guard",
                title: subject || text("cheat.reminderGuard"),
                detail: text("cheat.reminderGuard"),
            });
        }
    }
    return out;
}

async function refreshReminders(chapterId: string | null): Promise<void> {
    if (chapterId === null || props.reads.connection.value !== "online") {
        resetReminders();
        return;
    }
    const seq = ++reminderSeq;
    remindersLoading.value = true;
    try {
        const position = {kind: "chapter" as const, chapter: chapterId, edge: "end" as const};
        const [ledgerRes, bwRes] = await Promise.all([
            props.client.call("ledger", {position, mode: "planned", segment: "unpaid", limit: 50}),
            props.client.beforeWriting ? props.client.beforeWriting(chapterId) : Promise.resolve(null),
        ]);
        if (seq !== reminderSeq) return;
        foreshadowReminders.value = ledgerRes.ok
            ? buildForeshadowReminders(chapterId, ledgerRes.value.items, ledgerRes.value.names)
            : [];
        guardReminders.value = bwRes !== null && bwRes.ok ? buildGuardReminders(bwRes.value) : [];
    } catch {
        if (seq !== reminderSeq) return;
        foreshadowReminders.value = [];
        guardReminders.value = [];
    } finally {
        if (seq === reminderSeq) remindersLoading.value = false;
    }
}

watch(
    () => [currentChapterId.value, props.beatsStore.dataRevision.value, props.reads.connection.value] as const,
    ([chapterId]) => {
        void refreshReminders(chapterId);
    },
    {immediate: true},
);

const hasReminders = computed(() => foreshadowReminders.value.length > 0 || guardReminders.value.length > 0);

// ---------------------------------------------------------------------------
// 在小抄内直接呼出「编辑这一拍」共用窗口（与因果网/编排共用同一份撤销栈与状态）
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

function selectBeatItem(item: CheatBeatItem): void {
    props.beatsStore.select(item.beat.id, "chapter-cheat", item.telling.id);
}

function editBeatItem(item: CheatBeatItem): void {
    props.beatsStore.select(item.beat.id, "chapter-cheat", item.telling.id);
    props.beatsStore.openBeatEditor("chapter-cheat", item.beat.id, "text");
}

function locateInCausalNet(item: CheatBeatItem): void {
    props.beatsStore.select(item.beat.id, "chapter-cheat", item.telling.id);
    props.onOpenCanvas({mode: "causal-net", beatId: item.beat.id});
}

function locateInArrange(item: CheatBeatItem): void {
    props.beatsStore.select(item.beat.id, "chapter-cheat", item.telling.id);
    props.onOpenCanvas({mode: "arrange", chapterId: item.telling.chapterId});
}

function openFullCanvas(): void {
    const ch = currentChapterId.value;
    props.onOpenCanvas(ch ? {mode: "causal-net", chapterId: ch} : {mode: "causal-net"});
}

function openSplitArrange(): void {
    props.onOpenArrangeSplit(currentChapterId.value ?? undefined);
}

function pickChapter(chapterId: string): void {
    pinnedChapterId.value = chapterId;
}

const quickChapters = computed(() => beatState.value.chapters.slice(0, 8));
</script>

<template>
    <div class="ccv-root" data-plot-chapter-cheat :data-cheat-chapter="currentChapterId ?? ''">
        <div v-if="props.reads.connection.value === 'no-project'" class="ccv-empty">
            <span class="i-lucide-book-open ccv-empty-ico" aria-hidden="true" />
            <p class="ccv-empty-title">{{ text("page.unbound") }}</p>
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null && props.beatsStore.error.value !== null" class="ccv-empty">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null" class="ccv-empty">
            <p role="status" aria-busy="true" class="ccv-muted">{{ text("page.loading") }}</p>
        </div>

        <template v-else>
            <!-- 顶头章标 -->
            <header v-if="currentChapter !== null" class="ccv-head" data-cheat-head>
                <div class="ccv-head-title-row">
                    <span class="ccv-ch-badge">{{ currentChapter.label }}</span>
                    <span v-if="currentChapter.title" class="ccv-ch-title" :title="currentChapter.title">{{ currentChapter.title }}</span>
                    <span class="ccv-count" data-cheat-count>
                        {{ text("cheat.beatCount", {written: writtenCount, total: chapterItems.length}) }}
                    </span>
                </div>
                <p v-if="!followingActiveProse" class="ccv-follow-hint" data-cheat-stale-follow>
                    {{ text("cheat.pinnedHint") }}
                </p>
            </header>

            <!-- 主滚动区 -->
            <div class="ccv-scroll">
                <!-- 无活动正文时的友好空态 -->
                <div v-if="currentChapter === null" class="ccv-empty-body" data-cheat-empty>
                    <span class="i-lucide-scroll-text ccv-empty-ico" aria-hidden="true" />
                    <p class="ccv-empty-title">{{ text("cheat.noChapterTitle") }}</p>
                    <p class="ccv-empty-desc">{{ text("cheat.noChapterHint") }}</p>
                    <div v-if="quickChapters.length > 0" class="ccv-quick-list">
                        <button
                            v-for="ch in quickChapters"
                            :key="ch.id"
                            type="button"
                            class="ccv-quick-chip"
                            :data-cheat-pick-chapter="ch.id"
                            @click="pickChapter(ch.id)"
                        >
                            <span>{{ ch.label }}</span>
                            <span v-if="ch.title" class="ccv-quick-chip-title">{{ ch.title }}</span>
                        </button>
                    </div>
                    <Button size="xs" variant="secondary" icon-class="i-lucide-network" @click="openFullCanvas">
                        {{ text("cheat.openCanvas") }}
                    </Button>
                </div>

                <template v-else>
                    <!-- 区块 1：本章拍卡流 -->
                    <section class="ccv-section" :aria-label="text('cheat.beatsHeading')" data-cheat-beats>
                        <div class="ccv-section-head">
                            <span class="ccv-section-title">{{ text("cheat.beatsHeading") }}</span>
                            <span class="ccv-section-meta">{{ chapterItems.length }}</span>
                        </div>

                        <div v-if="chapterItems.length === 0" class="ccv-inline-empty" data-cheat-no-beats>
                            <p class="ccv-muted">{{ text("cheat.noBeats") }}</p>
                        </div>

                        <ol v-else class="ccv-beat-list">
                            <li
                                v-for="item in chapterItems"
                                :key="item.telling.id"
                                class="ccv-beat-card"
                                :class="{'is-selected': selectedBeatId === item.beat.id}"
                                :data-cheat-beat="item.beat.id"
                                :data-cheat-status="item.statusKind"
                                @click="selectBeatItem(item)"
                                @dblclick="editBeatItem(item)"
                            >
                                <div class="ccv-beat-top">
                                    <span class="ccv-beat-num">{{ String(item.orderIndex).padStart(2, "0") }}</span>
                                    <span class="ccv-status-dot" :class="`is-${item.statusKind}`" aria-hidden="true" />
                                    <span class="ccv-status-text">
                                        {{ item.statusKind === "written" ? text("cheat.statusWritten") : item.statusKind === "lost" ? text("cheat.statusLost") : text("cheat.statusPlanned") }}
                                    </span>
                                    <span v-if="item.perspectiveName" class="ccv-pov-pill">
                                        <span class="ccv-pov-dot" :style="{background: item.perspectiveHue ?? 'var(--text-muted)'}" aria-hidden="true" />
                                        <span>{{ item.perspectiveName }}</span>
                                    </span>
                                    <span v-if="item.telling.flashback" class="ccv-tag-pill">{{ text("cheat.flashback") }}</span>
                                    <div class="ccv-card-actions" @click.stop>
                                        <IconButton
                                            size="xs"
                                            icon-class="i-lucide-pencil"
                                            :aria-label="text('cheat.editBeat')"
                                            :title="text('cheat.editBeat')"
                                            :data-cheat-edit="item.beat.id"
                                            @click="editBeatItem(item)"
                                        />
                                        <IconButton
                                            size="xs"
                                            icon-class="i-lucide-network"
                                            :aria-label="text('cheat.locateNet')"
                                            :title="text('cheat.locateNet')"
                                            :data-cheat-locate-net="item.beat.id"
                                            @click="locateInCausalNet(item)"
                                        />
                                        <IconButton
                                            size="xs"
                                            icon-class="i-lucide-columns-3"
                                            :aria-label="text('cheat.locateArrange')"
                                            :title="text('cheat.locateArrange')"
                                            :data-cheat-locate-arrange="item.beat.id"
                                            @click="locateInArrange(item)"
                                        />
                                    </div>
                                </div>
                                <p class="ccv-beat-text">{{ item.beat.text }}</p>
                                <div v-if="item.sceneTitle || item.beat.participants.length > 0 || item.beat.place" class="ccv-beat-meta">
                                    <span v-if="item.sceneTitle">{{ item.sceneTitle }}</span>
                                    <span v-if="item.beat.place">{{ item.beat.place }}</span>
                                    <span v-if="item.beat.participants.length > 0">{{ item.beat.participants.slice(0, 3).join("、") }}</span>
                                </div>
                                <p v-if="item.causePreview" class="ccv-beat-cause">
                                    {{ text("cheat.causedBy", {text: item.causePreview}) }}
                                </p>
                            </li>
                        </ol>
                    </section>

                    <!-- 区块 2：本章防穿帮与伏笔提醒（仅存在真实提醒时呈现） -->
                    <section v-if="hasReminders" class="ccv-section" :aria-label="text('cheat.remindersHeading')" data-cheat-reminders>
                        <div class="ccv-section-head">
                            <span class="ccv-section-title">{{ text("cheat.remindersHeading") }}</span>
                            <span class="ccv-section-meta">{{ foreshadowReminders.length + guardReminders.length }}</span>
                        </div>

                        <div class="ccv-reminder-list">
                            <button
                                v-for="item in foreshadowReminders"
                                :key="`fs:${item.id}`"
                                type="button"
                                class="ccv-reminder-card"
                                data-cheat-reminder="foreshadow"
                                @click="props.onOpenLedger()"
                            >
                                <div class="ccv-reminder-top">
                                    <span class="i-lucide-bookmark ccv-reminder-ico is-foreshadow" aria-hidden="true" />
                                    <span class="ccv-reminder-name">{{ item.name }}</span>
                                    <span v-if="item.role !== null" class="ccv-reminder-pill">
                                        {{ roleLabel(item.role) }}
                                    </span>
                                    <span v-else-if="item.silentChapters !== null" class="ccv-reminder-pill is-warn">
                                        {{ text("ledger.silent", {count: item.silentChapters}) }}
                                    </span>
                                </div>
                                <p v-if="item.note" class="ccv-reminder-detail">{{ item.note }}</p>
                            </button>

                            <button
                                v-for="item in guardReminders"
                                :key="item.key"
                                type="button"
                                class="ccv-reminder-card"
                                data-cheat-reminder="guard"
                                @click="props.onOpenDecisions()"
                            >
                                <div class="ccv-reminder-top">
                                    <span
                                        class="ccv-reminder-ico"
                                        :class="item.kind === 'guard' ? 'i-lucide-shield-alert is-warn' : 'i-lucide-circle-help is-warn'"
                                        aria-hidden="true"
                                    />
                                    <span class="ccv-reminder-name">{{ item.title }}</span>
                                    <span v-if="item.detail" class="ccv-reminder-pill is-warn">{{ item.detail }}</span>
                                </div>
                            </button>
                        </div>
                    </section>
                </template>
            </div>

            <!-- 快捷底条 -->
            <footer class="ccv-foot" data-cheat-footer>
                <Button
                    size="xs"
                    variant="secondary"
                    icon-class="i-lucide-maximize-2"
                    data-cheat-open-canvas
                    @click="openFullCanvas"
                >
                    {{ text("cheat.openCanvas") }}
                </Button>
                <Button
                    size="xs"
                    variant="ghost"
                    icon-class="i-lucide-columns-2"
                    data-cheat-split-arrange
                    @click="openSplitArrange"
                >
                    {{ text("cheat.splitArrange") }}
                </Button>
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
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
}

.ccv-head {
    flex: none;
    padding: var(--space-2) var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}

.ccv-head-title-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ccv-ch-badge {
    flex: none;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--accent-text, var(--accent-main));
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ccv-ch-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.ccv-count {
    flex: none;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ccv-follow-hint {
    margin: 4px 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ccv-scroll {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.ccv-empty,
.ccv-empty-body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-5) var(--space-3);
    text-align: center;
}

.ccv-empty-ico {
    width: 24px;
    height: 24px;
    color: var(--text-muted);
}

.ccv-empty-title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.ccv-empty-desc,
.ccv-muted {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.5;
}

.ccv-quick-list {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-block: var(--space-1);
    max-width: 100%;
}

.ccv-quick-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    max-width: 100%;
    padding: 2px 8px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-sm);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out);
}

.ccv-quick-chip:hover {
    background: var(--bg-hover);
    border-color: var(--accent-main);
}

.ccv-quick-chip-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.ccv-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
}

.ccv-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}

.ccv-section-title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
}

.ccv-section-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ccv-inline-empty {
    padding: var(--space-3);
    border: var(--border-w) dashed var(--border-color);
    border-radius: var(--radius-md);
    text-align: center;
}

.ccv-beat-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ccv-beat-card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-panel);
    cursor: pointer;
    transition: background var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out);
}

.ccv-beat-card:hover {
    background: var(--bg-hover);
}

.ccv-beat-card.is-selected {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
}

.ccv-beat-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ccv-beat-num {
    flex: none;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ccv-status-dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 999px;
}

.ccv-status-dot.is-written {
    background: var(--status-success);
}

.ccv-status-dot.is-planned {
    border: 1.5px solid var(--text-muted);
    background: transparent;
}

.ccv-status-dot.is-lost {
    background: var(--status-warning);
}

.ccv-status-text {
    flex: none;
    font-size: 11px;
    color: var(--text-muted);
}

.ccv-pov-pill,
.ccv-tag-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 1px 6px;
    border: var(--border-w) solid var(--divider);
    border-radius: 999px;
    background: var(--bg-main);
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.ccv-pov-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    flex: none;
}

.ccv-card-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    opacity: 0.72;
    transition: opacity var(--motion-fast) var(--ease-out);
}

.ccv-beat-card:hover .ccv-card-actions,
.ccv-beat-card.is-selected .ccv-card-actions,
.ccv-beat-card:focus-within .ccv-card-actions {
    opacity: 1;
}

.ccv-beat-text {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--text-main);
    word-break: break-word;
}

.ccv-beat-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ccv-beat-cause {
    margin: 0;
    font-size: 11px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-reminder-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ccv-reminder-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 8px 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-panel);
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition: background var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out);
}

.ccv-reminder-card:hover {
    background: var(--bg-hover);
    border-color: var(--accent-main);
}

.ccv-reminder-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ccv-reminder-ico {
    width: 14px;
    height: 14px;
    flex: none;
}

.ccv-reminder-ico.is-foreshadow {
    color: var(--accent-text, var(--accent-main));
}

.ccv-reminder-ico.is-warn {
    color: var(--status-warning);
}

.ccv-reminder-name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-reminder-pill {
    flex: none;
    padding: 1px 6px;
    border-radius: 999px;
    border: var(--border-w) solid var(--divider);
    background: var(--bg-main);
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.ccv-reminder-pill.is-warn {
    color: var(--status-warning);
    border-color: color-mix(in srgb, var(--status-warning) 35%, transparent);
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
}

.ccv-reminder-detail {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.4;
    word-break: break-word;
}

.ccv-foot {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
</style>
