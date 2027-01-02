<script setup lang="ts">
/** “本章剧情”的“伏笔”页（同名 .md）：读者惦记什么、这一章的伏笔、久未提起的、到期与待定的事。 */
import {computed, inject, nextTick, ref, useTemplateRef} from "vue";

import type {AuthorDecisionItem} from "../../../core/author/decisions";
import {CARD_FRAME, NO_FRAME} from "../../beats/card-frame";
import {SEED_STEPS} from "../../beats/chapter-seeds";
import {isComposing} from "../../beats/composing";
import type {SeedRow} from "../../beats/chapter-seeds";
import type {ReadPhase, SeedReads} from "../../beats/chapter-plot-reads";
import {ROW_MOTION} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import ChapterCard from "./ChapterCard.vue";
import ChapterCardAway from "./ChapterCardAway.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterSeedsPane"});

type SeedsCard = "wants" | "seeds" | "due";
const props = withDefaults(defineProps<{
    data: SeedReads | null;
    phase: ReadPhase;
    /** 这一章要顾的待定决策，到期的在前。 */
    decisions: readonly AuthorDecisionItem[];
    /** 读者惦记什么；读不了写作指示时为 null，不画这一块。 */
    wants: string | null;
    /** 存读者惦记：返回没写成的原因。 */
    saveWants: (text: string) => Promise<string | null>;
    blocked?: string | null;
    /** 一章是第几章，只要数字。 */
    chapterNo: (chapter: string) => string;
    /** 一章整个的叫法，带章名。 */
    chapterTitle: (chapter: string) => string;
    /** 读者惦记写到一半的字，由外面按章留着：换页、换章、关面板都还在。没在写时为 null。 */
    typed?: string | null;
    /** 单独摆着的那一扇里只画这一张。 */
    only?: SeedsCard | null;
}>(), {blocked: null, typed: null, only: null});
const emit = defineEmits<{"update:typed": [words: string | null]; "open-ledger": []; "open-decisions": []}>();

const text = usePlotText();
/** 分屏时写在最上面那张的头上；有 `ChapterCard` 的由它画，这里只管没有的那两张空卡。 */
const {chapter: chapterName} = inject(CARD_FRAME, NO_FRAME);
const {places} = inject(CARD_FRAME, NO_FRAME);
/** 单独摆着的几张：面板里各留一行。 */
const away = computed(() => (places === null ? [] : (["wants", "seeds", "due"] as const).filter((card) => places.available && places.floating(card))));
/** 这张卡画不画：面板里有东西可看、或它在外面时；单独摆着的那一扇总画自己。 */
const shows = (card: SeedsCard, has: boolean): boolean => (props.only === null ? has || away.value.includes(card) : props.only === card);
const DONE = {plant: "cheat.did.plant", echo: "cheat.did.echo", mislead: "cheat.did.mislead", partial: "cheat.did.partial", payoff: "cheat.did.payoff"} as const;
const PLAN = {plant: "cheat.willDo.plant", echo: "cheat.willDo.echo", mislead: "cheat.willDo.mislead", partial: "cheat.willDo.partial", payoff: "cheat.willDo.payoff"} as const;
const STEP = {plant: "cheat.seed.plant", echo: "cheat.seed.echo", payoff: "cheat.seed.payoff"} as const;

// ── 读者惦记 ──

const editing = computed(() => props.typed !== null);
const failure = ref<string | null>(null);
const saving = ref(false);
const root = useTemplateRef<HTMLElement>("root");
const box = useTemplateRef<HTMLTextAreaElement>("box");
/** 写作指示里这一格的上限（`shared/instructions.ts`）够长；这里只留一两句的地方。 */
const WANTS_MAX = 500;
function edit(): void {
    failure.value = null;
    emit("update:typed", props.wants ?? "");
    void nextTick(() => box.value?.focus({preventScroll: true}));
}
async function save(): Promise<void> {
    if (saving.value || props.typed === null) return;
    saving.value = true;
    failure.value = await props.saveWants(props.typed);
    saving.value = false;
    if (failure.value === null) close();
}
/** 收起这一格，焦点回到打开它的那一枚。 */
function close(): void {
    emit("update:typed", null);
    void nextTick(() => root.value?.querySelector<HTMLElement>("[data-cheat-wants-edit]")?.focus({preventScroll: true}));
}
function onKey(event: KeyboardEvent): void {
    if (isComposing(event)) return;
    if (event.key === "Escape") {
        event.stopPropagation();
        close();
    } else if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void save();
    }
}
// ── 伏笔 ──

const all = ref(false);
const rows = computed<readonly SeedRow[]>(() => (props.data === null ? [] : all.value ? [...props.data.seeds.here, ...props.data.seeds.others] : props.data.seeds.here));
const total = computed(() => (props.data === null ? 0 : props.data.seeds.here.length + props.data.seeds.others.length));
function badge(row: SeedRow): {readonly label: string; readonly tone: "due" | "ok" | undefined} {
    if (row.here.length > 0) return {label: [...new Set(row.here.map((node) => text((node.written ? DONE : PLAN)[node.role])))].join(text("fmt.dot")), tone: row.here.some((node) => !node.written) ? "due" : "ok"};
    if (row.dropped) return {label: text("ledger.stage.dropped"), tone: undefined};
    return row.paidOff ? {label: text("cheat.did.payoff"), tone: "ok"} : {label: text(row.steps.plant?.written === true ? "cheat.did.plant" : "cheat.willDo.plant"), tone: undefined};
}
const at = (chapter: string): string => text("cheat.chapterTight", {index: props.chapterNo(chapter)});
const waiting = computed(() => props.decisions.length + (props.data?.guards.length ?? 0));
const blank = (none: "cheat.noForeshadow" | "cheat.dueNone"): string => text(props.data !== null ? none : props.phase === "failed" ? "cheat.readFailed" : "page.loading");
/** 这一章什么都没有：一张纸、一句话，不摆几张空卡。 */
const bare = computed(() => props.only === null && props.data !== null && props.data.seeds.here.length + props.data.seeds.silent.length + waiting.value === 0 && !props.wants && !editing.value);
</script>

<template>
    <div ref="root" class="csp cp-stack cp-scope" :data-only="props.only ?? undefined" data-cheat-seeds>
        <section v-if="bare" class="cp-card">
            <h3 class="cp-head"><span>{{ text("cheat.seedsEmptyTitle") }}</span><button v-if="props.wants !== null" type="button" class="cp-head__act cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? text('cheat.wants')" data-cheat-wants-edit @click="edit">{{ text("cheat.wantsWrite") }}</button><span v-if="chapterName?.() != null" class="cp-head__chapter" :title="chapterName() ?? undefined" data-cheat-card-chapter>{{ chapterName() }}</span></h3>
            <p class="cp-blank" data-cheat-no-foreshadow>{{ text("cheat.noForeshadow") }}</p>
        </section>
        <template v-else-if="shows('wants', props.wants !== null)">
            <ChapterCard card="wants">
                <template #head><span>{{ text("cheat.wants") }}</span><template v-if="editing"><button type="button" class="cp-head__act cp-hit nb-ui-focus-ring" data-quiet @click="close">{{ text("cheat.addBeatCancel") }}</button><button type="button" class="cp-head__act cp-hit nb-ui-focus-ring" :disabled="saving" data-cheat-wants-save @click="save">{{ text("cheat.save") }}</button></template><button v-else-if="props.wants !== null" type="button" class="cp-head__act cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-wants-edit @click="edit">{{ text(props.wants === "" ? "cheat.wantsWrite" : "cheat.wantsEdit") }}</button></template>
                <div class="cp-row">
                    <template v-if="editing">
                        <textarea ref="box" :value="props.typed ?? ''" class="csp-edit" rows="2" :maxlength="WANTS_MAX" :placeholder="text('cheat.wantsPlaceholder')" :aria-label="text('cheat.wants')" :aria-invalid="failure !== null || undefined" data-cheat-wants-text @input="emit('update:typed', ($event.target as HTMLTextAreaElement).value)" @keydown="onKey" />
                        <p v-if="failure !== null" class="csp-failure" role="alert">{{ failure }}</p>
                    </template>
                    <p v-else-if="props.wants !== null && props.wants !== ''" class="csp-wants" data-cheat-wants>{{ props.wants }}</p>
                    <p v-else class="cp-none">{{ text(props.wants === null ? "page.loading" : "cheat.wantsNone") }}</p>
                </div>
            </ChapterCard>
        </template>

        <p v-if="props.only === null && props.data === null && props.phase === 'failed'" class="cp-none csp-wait" role="status">{{ text("cheat.readFailed") }}</p>
        <div v-else-if="props.only === null && props.data === null" class="cp-wait cp-stack" role="status" aria-busy="true"><span class="sr-only">{{ text("page.loading") }}</span><div class="cp-card" aria-hidden="true" /><div class="cp-card" aria-hidden="true" /></div>
        <ChapterCardAway v-for="card in away" v-else-if="bare" :key="card" :card="card" />
        <template v-else>
            <ChapterCard v-if="shows('seeds', true)" card="seeds">
                <template #head><span>{{ text((props.data?.seeds.silent.length ?? 0) > 0 ? "cheat.seedsAndSilent" : "cheat.seedsHere") }}</span><span v-if="props.data !== null" class="cp-head__count">{{ props.data.seeds.here.length + props.data.seeds.silent.length }}</span><button v-if="props.data !== null && total > props.data.seeds.here.length" type="button" class="cp-head__act cp-hit nb-ui-focus-ring" :aria-pressed="all" data-cheat-all-seeds @click="all = !all">{{ all ? text("cheat.onlyChapter") : text("cheat.allSeeds", {count: total}) }}</button></template>
                <p v-if="props.data === null" class="cp-blank" role="status">{{ blank("cheat.noForeshadow") }}</p>
                <template v-else>
                <div v-if="props.data.seeds.here.length + props.data.seeds.silent.length === 0 && !all" class="cp-row"><p class="cp-none" data-cheat-no-foreshadow>{{ text("cheat.noForeshadow") }}</p></div>
                <TransitionGroup :css="false" v-bind="ROW_MOTION">
                    <div v-for="row in rows" :key="row.id" class="cp-row" :data-cheat-seed="row.id">
                        <p class="csp-top"><button type="button" class="csp-name nb-ui-focus-ring" :title="text('cheat.ledgerShort')" @click="emit('open-ledger')">{{ row.name }}</button><span class="csp-badge" :data-tone="badge(row).tone">{{ badge(row).label }}</span></p>
                        <p class="csp-track">
                            <template v-for="(step, nth) in SEED_STEPS" :key="step"><i v-if="nth > 0" class="csp-track__line" :data-done="row.steps[SEED_STEPS[nth - 1]!]?.written ? '' : undefined" aria-hidden="true" /><span class="csp-step" :data-state="row.steps[step] === null ? undefined : row.steps[step]!.written ? 'done' : 'plan'"><i aria-hidden="true" />{{ row.steps[step] === null ? text(STEP[step]) : text("cheat.stepAt", {step: text(STEP[step]), index: props.chapterNo(row.steps[step]!.chapter)}) }}<span v-if="row.steps[step] !== null" class="sr-only">{{ text(row.steps[step]!.written ? "cheat.statusWritten" : "cheat.statusPlanned") }}</span></span></template>
                        </p>
                        <p v-if="row.note !== null" class="csp-note">{{ row.note }}</p>
                    </div>
                </TransitionGroup>
                <div v-for="seed in props.data.seeds.silent" :key="seed.id" class="cp-row" :data-cheat-silent="seed.id">
                    <p class="csp-top"><button type="button" class="csp-name nb-ui-focus-ring" :title="text('cheat.ledgerShort')" @click="emit('open-ledger')">{{ seed.name }}</button><span class="csp-badge" data-tone="warn">{{ text("ledger.silent", {count: seed.chapters}) }}</span></p>
                    <p v-if="seed.since !== null" class="csp-since">{{ text("cheat.lastSeen", {chapter: props.chapterTitle(seed.since)}) }}</p>
                </div>
                </template>
            </ChapterCard>

            <ChapterCard v-if="shows('due', waiting > 0)" card="due" data-cheat-reminders>
                <template #head><span>{{ text("cheat.dueHeading") }}</span><span v-if="waiting > 0" class="cp-head__count">{{ waiting }}</span></template>
                <p v-if="waiting === 0" class="cp-blank" role="status">{{ blank("cheat.dueNone") }}</p>
                <div v-for="item in props.decisions" :key="item.id" class="cp-row" :data-cheat-decision="item.id">
                    <p class="csp-top"><b>{{ item.text }}</b><span class="csp-badge" :data-tone="item.overdue ? 'warn' : undefined">{{ item.due === null ? text("decisions.status.pending") : text("decisions.dueAt", {chapter: at(item.due)}) }}</span><button type="button" class="csp-go cp-hit nb-ui-focus-ring" @click="emit('open-decisions')">{{ text("cheat.goDecide") }}</button></p>
                    <p v-if="item.candidates.length + item.groups.length > 0" class="csp-options"><span v-for="option in [...item.candidates, ...item.groups.map((group) => group.label)]" :key="option" class="csp-badge">{{ option }}</span></p>
                </div>
                <div v-for="guard in props.data?.guards ?? []" :key="guard.key" class="cp-row" data-cheat-guard>
                    <p class="csp-top"><b>{{ guard.title }}</b><span v-if="guard.title !== guard.detail" class="csp-badge" data-tone="warn">{{ guard.detail }}</span><button type="button" class="csp-go cp-hit nb-ui-focus-ring" @click="emit('open-decisions')">{{ text("cheat.look") }}</button></p>
                </div>
            </ChapterCard>
        </template>
    </div>
</template>

<style scoped>
.csp[data-only] {
    height: 100%;
}

.csp-wait {
    padding: 12px 14px;
}

.csp-wants {
    font-size: 13px;
    line-height: 1.55;
    overflow-wrap: anywhere;
}

.csp-edit {
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: 7px;
    background: var(--bg-input);
    outline: 1.5px solid var(--accent-main);
    color: var(--text-main);
    field-sizing: content;
    font: 13px/1.55 var(--font-ui);
    resize: none;
}

.csp-failure {
    color: var(--status-danger);
    font-size: 11.5px;
}

.csp-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.csp-top b {
    min-width: 0;
    font-size: 12.5px;
    font-weight: 600;
    overflow-wrap: anywhere;
}

.csp-name {
    min-width: 0;
    border-radius: 4px;
    font-size: 12.5px;
    font-weight: 600;
    overflow-wrap: anywhere;
    text-align: start;
}

.csp-name:hover {
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    text-underline-offset: 3px;
}

.csp-badge {
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 10.5px;
}

.csp-badge[data-tone="due"] {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.csp-badge[data-tone="warn"] {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--status-warning);
    font-weight: 500;
}

.csp-badge[data-tone="ok"] {
    background: color-mix(in srgb, var(--status-success) 11%, transparent);
    color: var(--status-success);
}

/* 字的右缘和卡头那一枚对齐。 */
.csp-go {
    margin-inline: auto -1px;
    padding: 1px 5px;
    border-radius: 5px;
    color: var(--accent-text);
    font-size: 11.5px;
    white-space: nowrap;
}

.csp-go:hover {
    background: var(--accent-bg);
}

.csp-track {
    display: grid;
    align-items: center;
    padding-top: 2px;
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    gap: 4px;
    grid-template-columns: auto 1fr auto 1fr auto;
}

.csp-track__line {
    height: 1.5px;
    border-radius: 1px;
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.csp-track__line[data-done] {
    background: color-mix(in srgb, var(--status-success) 55%, transparent);
}

.csp-step {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
}

.csp-step > i {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--text-main) 34%, transparent);
}

.csp-step[data-state="done"] {
    color: var(--text-secondary);
}

.csp-step[data-state="done"] > i {
    border-color: var(--status-success);
    background: var(--status-success);
}

.csp-step[data-state="plan"] {
    color: var(--accent-text);
    font-weight: 500;
}

.csp-step[data-state="plan"] > i {
    border-color: var(--accent-main);
    background: var(--accent-main);
    outline: 2.5px solid var(--accent-bg);
}

.csp-note {
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.csp-since {
    color: var(--text-muted);
    font-size: 11.5px;
    overflow-wrap: anywhere;
}

.csp-options {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
}
</style>
