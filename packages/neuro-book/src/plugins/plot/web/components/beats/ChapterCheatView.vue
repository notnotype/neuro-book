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
import type {AuthorDegree} from "../../../core/author/knowing";
import type {SecretRow} from "../../../core/author/secrets";
import type {BeforeWriting} from "../../../core/before-writing";
import type {Role} from "../../../core/foreshadowing";
import type {AuthorOutputs, PlotAuthorClient} from "../../author";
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
    /** 打开「谁知道什么」保密表。 */
    onOpenSecrets?: () => void;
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

interface StageSecretEntry {
    readonly key: string;
    readonly pointId: string;
    readonly pointName: string;
    readonly degree: "misbelieves" | "suspects" | "knows" | "unaware" | "forgot";
    readonly degreeLabel: string;
    readonly belief: string | null;
    readonly ironyHint: string | null;
    readonly hasRedline: boolean;
}

interface StagePersonSituation {
    readonly personId: string;
    readonly personName: string;
    readonly items: readonly StageSecretEntry[];
}

const foreshadowReminders = shallowRef<readonly ChapterForeshadowReminder[]>([]);
const guardReminders = shallowRef<readonly ChapterGuardReminder[]>([]);
const stageSituations = shallowRef<readonly StagePersonSituation[]>([]);
const remindersLoading = ref(false);
let reminderSeq = 0;

function resetReminders(): void {
    reminderSeq += 1;
    foreshadowReminders.value = [];
    guardReminders.value = [];
    stageSituations.value = [];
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

function stagePeopleIdsForChapter(chapterId: string): string[] {
    const snap = props.beatsStore.snapshot.value;
    if (snap === null) return [];
    const beatIds = new Set(beatState.value.tellings.filter((t) => t.chapterId === chapterId).map((t) => t.beatId));
    const ids: string[] = [];
    for (const change of snap.changes) {
        if (!beatIds.has(change.id)) continue;
        for (const member of change.cast ?? []) {
            if (member.who && !ids.includes(member.who)) {
                ids.push(member.who);
            }
        }
    }
    return ids;
}

function normalizeStageDegree(degree: AuthorDegree): StageSecretEntry["degree"] {
    if (degree === "misbelieves" || degree === "suspects" || degree === "knows" || degree === "forgot") return degree;
    return "unaware";
}

function stageDegreeLabel(degree: StageSecretEntry["degree"]): string {
    switch (degree) {
        case "misbelieves": return text("cheat.stageMisbelieves");
        case "knows": return text("cheat.stageKnows");
        case "suspects": return text("cheat.stageSuspects");
        case "forgot": return text("cheat.stageForgot");
        case "unaware": return text("cheat.stageUnaware");
    }
}

function stageIronyHint(degree: StageSecretEntry["degree"], readerDegree: SecretRow["reader"]["degree"]): string | null {
    if (readerDegree === "knows") {
        if (degree === "misbelieves") return text("cheat.stageReaderKnowsMisbelieves");
        if (degree === "unaware" || degree === "forgot") return text("cheat.stageReaderKnowsUnaware");
        if (degree === "suspects") return text("cheat.stageReaderKnowsSuspects");
    }
    if (readerDegree === "unaware" && degree === "knows") {
        return text("cheat.stageReaderUnaware");
    }
    return null;
}

function stageEntryWeight(entry: StageSecretEntry): number {
    let score = 0;
    if (entry.hasRedline) score += 100;
    if (entry.degree === "misbelieves") score += 60;
    else if (entry.degree === "suspects") score += 40;
    else if (entry.degree === "unaware") score += 30;
    else if (entry.degree === "knows") score += 20;
    else score += 10;
    if (entry.ironyHint !== null) score += 15;
    if (entry.belief !== null) score += 10;
    return score;
}

function buildStageSituations(output: AuthorOutputs["secrets"], stagePeopleIds: readonly string[]): StagePersonSituation[] {
    if (output.items.length === 0) return [];
    const snap = props.beatsStore.snapshot.value;
    const peopleOrder = stagePeopleIds.length > 0
        ? stagePeopleIds.filter((id) => output.people.includes(id))
        : (output.people.length > 0 ? output.people : output.main.slice(0, 3));
    const targetPeople = (peopleOrder.length > 0 ? peopleOrder : output.main.slice(0, 3)).slice(0, 5);
    const out: StagePersonSituation[] = [];
    for (const personId of targetPeople) {
        const entries: StageSecretEntry[] = [];
        for (const row of output.items) {
            const cell = row.people[personId];
            const rawDegree: AuthorDegree = cell?.degree ?? "none";
            const degree = normalizeStageDegree(rawDegree);
            const belief = degree === "misbelieves" && cell?.belief && cell.belief.trim() !== "" ? cell.belief.trim() : null;
            const ironyHint = stageIronyHint(degree, row.reader.degree);
            const hasRedline = row.guards.length > 0;
            // 仅呈现有戏剧张力或明确认知状态的秘密：双方都无感知且无守卫的普通项静默跳过，避免刷屏。
            if (degree === "unaware" && ironyHint === null && !hasRedline) continue;
            const pointName = output.names[row.point]?.name ?? snap?.entryById.get(row.point)?.name ?? row.point;
            entries.push({
                key: `${personId}:${row.point}`,
                pointId: row.point,
                pointName,
                degree,
                degreeLabel: stageDegreeLabel(degree),
                belief,
                ironyHint,
                hasRedline,
            });
        }
        if (entries.length === 0) continue;
        entries.sort((a, b) => stageEntryWeight(b) - stageEntryWeight(a));
        const personName = output.names[personId]?.name ?? snap?.entryById.get(personId)?.name ?? personId;
        out.push({
            personId,
            personName,
            items: entries.slice(0, 4),
        });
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
        const stagePeopleIds = stagePeopleIdsForChapter(chapterId);
        const [ledgerRes, bwRes, secretsRes] = await Promise.all([
            props.client.call("ledger", {position, mode: "planned", segment: "unpaid", limit: 50}),
            props.client.beforeWriting ? props.client.beforeWriting(chapterId) : Promise.resolve(null),
            props.client.call("secrets", {
                position,
                mode: "planned",
                segment: "all",
                ...(stagePeopleIds.length > 0 ? {people: stagePeopleIds} : {}),
                limit: 30,
            }),
        ]);
        if (seq !== reminderSeq) return;
        foreshadowReminders.value = ledgerRes.ok
            ? buildForeshadowReminders(chapterId, ledgerRes.value.items, ledgerRes.value.names)
            : [];
        guardReminders.value = bwRes !== null && bwRes.ok ? buildGuardReminders(bwRes.value) : [];
        stageSituations.value = secretsRes.ok ? buildStageSituations(secretsRes.value, stagePeopleIds) : [];
    } catch {
        if (seq !== reminderSeq) return;
        foreshadowReminders.value = [];
        guardReminders.value = [];
        stageSituations.value = [];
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
const hasStageSituation = computed(() => stageSituations.value.length > 0);

function openSecretsTable(): void {
    props.onOpenSecrets?.();
}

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
                            class="ccv-quick-chip nb-ui-focus-ring"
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
                    <!-- 区块 0（W-3）：此刻舞台态势 · 在场人物脑内认知（无秘密或离线时静默折叠） -->
                    <section v-if="hasStageSituation" class="ccv-section" :aria-label="text('cheat.stageHeading')" data-cheat-stage>
                        <div class="ccv-section-head">
                            <span class="ccv-section-title">{{ text("cheat.stageHeading") }}</span>
                            <button
                                v-if="props.onOpenSecrets"
                                type="button"
                                class="ccv-section-link nb-ui-focus-ring"
                                data-cheat-open-secrets
                                @click="openSecretsTable"
                            >
                                {{ text("cheat.stageOpenSecrets") }}
                            </button>
                        </div>

                        <div class="ccv-stage-list">
                            <div
                                v-for="group in stageSituations"
                                :key="group.personId"
                                class="ccv-stage-person"
                                :data-cheat-stage-person="group.personId"
                            >
                                <div class="ccv-stage-person-name">{{ group.personName }}</div>
                                <div class="ccv-stage-items">
                                    <button
                                        v-for="entry in group.items"
                                        :key="entry.key"
                                        type="button"
                                        class="ccv-stage-row nb-ui-focus-ring-inset"
                                        :class="{'is-redline': entry.hasRedline}"
                                        :data-cheat-stage-item="entry.pointId"
                                        :data-cheat-stage-degree="entry.degree"
                                        :data-cheat-redline="entry.hasRedline ? 'true' : undefined"
                                        @click="openSecretsTable"
                                    >
                                        <div class="ccv-stage-row-top">
                                            <span class="ccv-stage-dot" :class="`is-${entry.hasRedline ? 'redline' : entry.degree}`" aria-hidden="true" />
                                            <span class="ccv-stage-point">{{ entry.pointName }}</span>
                                            <span class="ccv-stage-degree" :class="`is-${entry.degree}`">{{ entry.degreeLabel }}</span>
                                        </div>
                                        <p v-if="entry.belief" class="ccv-stage-belief" data-cheat-misbelief>
                                            「{{ entry.belief }}」
                                        </p>
                                        <div v-if="entry.ironyHint || entry.hasRedline" class="ccv-stage-cues">
                                            <span v-if="entry.hasRedline" class="ccv-stage-redline-label">{{ text("cheat.stageRedline") }}</span>
                                            <span v-if="entry.ironyHint" class="ccv-stage-irony" data-cheat-irony>{{ entry.ironyHint }}</span>
                                        </div>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- 区块 1：本章拍序流（无框纸墨排版行 + 发丝分隔） -->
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
                                class="ccv-beat-row"
                                :class="{'is-selected': selectedBeatId === item.beat.id}"
                                :data-cheat-beat="item.beat.id"
                                :data-cheat-status="item.statusKind"
                                @click="selectBeatItem(item)"
                                @dblclick="editBeatItem(item)"
                            >
                                <div class="ccv-beat-top">
                                    <span class="ccv-beat-num">{{ String(item.orderIndex).padStart(2, "0") }}</span>
                                    <span
                                        class="ccv-status-dot"
                                        :class="`is-${item.statusKind}`"
                                        :title="item.statusKind === 'written' ? text('cheat.statusWritten') : item.statusKind === 'lost' ? text('cheat.statusLost') : text('cheat.statusPlanned')"
                                        :aria-label="item.statusKind === 'written' ? text('cheat.statusWritten') : item.statusKind === 'lost' ? text('cheat.statusLost') : text('cheat.statusPlanned')"
                                    />
                                    <span v-if="item.statusKind === 'lost'" class="ccv-tag-inline is-warn">{{ text("cheat.statusLost") }}</span>
                                    <span v-if="item.perspectiveName" class="ccv-pov-inline">
                                        <span class="ccv-pov-dot" :style="{background: item.perspectiveHue ?? 'var(--text-muted)'}" aria-hidden="true" />
                                        <span>{{ item.perspectiveName }}</span>
                                    </span>
                                    <span v-if="item.telling.flashback" class="ccv-tag-inline">{{ text("cheat.flashback") }}</span>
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

                    <!-- 区块 2：保密红线与本章伏笔（无白盒，发丝分隔，仅存在真实提醒时呈现） -->
                    <section v-if="hasReminders" class="ccv-section" :aria-label="text('cheat.remindersHeading')" data-cheat-reminders>
                        <div class="ccv-section-head">
                            <span class="ccv-section-title">{{ text("cheat.remindersHeading") }}</span>
                            <span class="ccv-section-meta">{{ foreshadowReminders.length + guardReminders.length }}</span>
                        </div>

                        <div class="ccv-reminder-list">
                            <button
                                v-for="item in guardReminders"
                                :key="item.key"
                                type="button"
                                class="ccv-reminder-row nb-ui-focus-ring-inset"
                                :class="{'is-redline': item.kind === 'guard', 'is-warn': item.kind !== 'guard'}"
                                data-cheat-reminder="guard"
                                @click="props.onOpenDecisions()"
                            >
                                <div class="ccv-reminder-top">
                                    <span class="ccv-reminder-dot" :class="item.kind === 'guard' ? 'is-danger' : 'is-warn'" aria-hidden="true" />
                                    <span class="ccv-reminder-name">{{ item.title }}</span>
                                    <span v-if="item.detail" class="ccv-reminder-tag" :class="item.kind === 'guard' ? 'is-danger' : 'is-warn'">{{ item.detail }}</span>
                                </div>
                            </button>

                            <button
                                v-for="item in foreshadowReminders"
                                :key="`fs:${item.id}`"
                                type="button"
                                class="ccv-reminder-row nb-ui-focus-ring-inset"
                                data-cheat-reminder="foreshadow"
                                @click="props.onOpenLedger()"
                            >
                                <div class="ccv-reminder-top">
                                    <span class="ccv-reminder-dot is-foreshadow" aria-hidden="true" />
                                    <span class="ccv-reminder-name">{{ item.name }}</span>
                                    <span v-if="item.role !== null" class="ccv-reminder-tag">
                                        {{ roleLabel(item.role) }}
                                    </span>
                                    <span v-else-if="item.silentChapters !== null" class="ccv-reminder-tag is-warn">
                                        {{ text("ledger.silent", {count: item.silentChapters}) }}
                                    </span>
                                </div>
                                <p v-if="item.note" class="ccv-reminder-detail">{{ item.note }}</p>
                            </button>
                        </div>
                    </section>
                </template>
            </div>

            <!-- 快捷底条 -->
            <footer class="ccv-foot" data-cheat-footer>
                <Button
                    size="xs"
                    variant="subtle"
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
    background: transparent;
    color: var(--text-main);
}

.ccv-head {
    flex: none;
    padding: var(--space-2) var(--space-3);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 65%, transparent);
    background: transparent;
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
    font-weight: var(--weight-strong);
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
    font-weight: var(--weight-strong);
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
    font-weight: var(--weight-strong);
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
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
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
    padding-bottom: 4px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 55%, transparent);
}

.ccv-section-title {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    letter-spacing: 0.02em;
}

.ccv-section-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ccv-section-link {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    padding: 0 6px;
    margin-inline-end: -6px;
    border: none;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ccv-section-link:hover {
    background: var(--bg-hover);
    color: var(--accent-text, var(--accent-main));
}

.ccv-inline-empty {
    padding: var(--space-3) var(--space-2);
    text-align: center;
}

/* ---- W-3 此刻舞台态势：无框纸墨发丝分层，楷体误信原句，零左粗边框与零中文斜体 ---- */
.ccv-stage-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.ccv-stage-person {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-bottom: 8px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 55%, transparent);
}

.ccv-stage-person:last-child {
    padding-bottom: 0;
    border-bottom: none;
}

.ccv-stage-person-name {
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    padding-inline: 4px;
}

.ccv-stage-items {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ccv-stage-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    padding: 5px 6px;
    border: none;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-stage-row:hover {
    background: var(--bg-hover);
}

.ccv-stage-row.is-redline {
    background: color-mix(in srgb, var(--status-danger) 7%, transparent);
}

.ccv-stage-row.is-redline:hover {
    background: color-mix(in srgb, var(--status-danger) 11%, transparent);
}

.ccv-stage-row-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ccv-stage-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
}

.ccv-stage-dot.is-misbelieves {
    background: var(--status-warning);
}

.ccv-stage-dot.is-knows {
    background: var(--status-success);
}

.ccv-stage-dot.is-suspects {
    background: var(--accent-main);
}

.ccv-stage-dot.is-unaware,
.ccv-stage-dot.is-forgot {
    border: 1.5px solid var(--text-muted);
    background: transparent;
}

.ccv-stage-dot.is-redline {
    background: var(--status-danger);
}

.ccv-stage-point {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-stage-degree {
    flex: none;
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.ccv-stage-degree.is-misbelieves {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.ccv-stage-degree.is-suspects {
    color: var(--accent-text, var(--accent-main));
}

.ccv-stage-belief {
    margin: 0;
    padding-left: 12px;
    font-family: var(--font-emphasis);
    font-style: normal;
    font-size: var(--text-xs);
    line-height: 1.55;
    color: var(--text-secondary);
    word-break: break-word;
}

.ccv-stage-cues {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    padding-left: 12px;
    font-size: 11px;
    line-height: 1.4;
}

.ccv-stage-redline-label {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.ccv-stage-irony {
    color: var(--text-muted);
}

/* ---- 本章拍序流：无框纸墨排版行 + 发丝底分隔 + 悬停显行尾动作 ---- */
.ccv-beat-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
}

.ccv-beat-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 6px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 55%, transparent);
    border-radius: 0;
    background: transparent;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-beat-row:last-child {
    border-bottom: none;
}

.ccv-beat-row:hover {
    background: var(--bg-hover);
    border-radius: var(--radius-control);
}

.ccv-beat-row.is-selected {
    background: var(--accent-bg);
    border-radius: var(--radius-control);
    border-bottom-color: transparent;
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
    font-weight: var(--weight-medium);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ccv-status-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
}

.ccv-status-dot.is-written {
    background: var(--status-success);
}

.ccv-status-dot.is-planned {
    border: 1.5px solid var(--text-muted);
    background: transparent;
}

.ccv-status-dot.is-lost {
    border-radius: 1px;
    background: var(--status-warning);
    transform: rotate(45deg);
}

.ccv-pov-inline,
.ccv-tag-inline {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.ccv-tag-inline.is-warn {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.ccv-pov-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex: none;
}

.ccv-card-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ccv-beat-row:hover .ccv-card-actions,
.ccv-beat-row.is-selected .ccv-card-actions,
.ccv-beat-row:focus-within .ccv-card-actions {
    opacity: 1;
}

.ccv-beat-text {
    margin: 0;
    padding-left: 20px;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-main);
    word-break: break-word;
}

.ccv-beat-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 3px 10px;
    padding-left: 20px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ccv-beat-cause {
    margin: 0;
    padding-left: 20px;
    font-size: 11px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 保密红线与本章伏笔：无框发丝行，红线淡朱砂底晕且绝无左粗边框 ---- */
.ccv-reminder-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ccv-reminder-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    width: 100%;
    padding: 6px 6px;
    border: none;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 50%, transparent);
    border-radius: 0;
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ccv-reminder-row:last-child {
    border-bottom: none;
}

.ccv-reminder-row:hover {
    background: var(--bg-hover);
    border-radius: var(--radius-control);
}

.ccv-reminder-row.is-redline {
    border-bottom: none;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-danger) 7%, transparent);
}

.ccv-reminder-row.is-redline:hover {
    background: color-mix(in srgb, var(--status-danger) 11%, transparent);
}

.ccv-reminder-top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ccv-reminder-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex: none;
}

.ccv-reminder-dot.is-foreshadow {
    background: var(--accent-main);
}

.ccv-reminder-dot.is-warn {
    background: var(--status-warning);
}

.ccv-reminder-dot.is-danger {
    background: var(--status-danger);
}

.ccv-reminder-name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-reminder-tag {
    flex: none;
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.ccv-reminder-tag.is-warn {
    color: var(--status-warning);
}

.ccv-reminder-tag.is-danger {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.ccv-reminder-detail {
    margin: 0;
    padding-left: 12px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.45;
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
    /* 右岛的底条到窗口右下角：收着的写作搭子占着那里时让开它。 */
    padding: var(--space-2) max(var(--space-3), var(--workbench-corner-reserve, 0px)) var(--space-2) var(--space-3);
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 65%, transparent);
    background: transparent;
}
</style>
