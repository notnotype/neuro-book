<script setup lang="ts">
/** “本章剧情”的“细纲”页（同名 .md）：温润宣纸手稿清读纸页，卷首暖赤陶「不能说破」守密锚点卡、四阶淡墨层次、中文书卷场序与轻淡场间线、暖米纸旁批便签。 */
import {computed, reactive, ref, useId, useTemplateRef} from "vue";

import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineMember, OutlineNote} from "../../../core/outline";
import type {NoteTarget} from "../../../core/outline/note-writes";
import type {BeatPlace} from "../../../core/beats/types";
import {chapterGuardedSecrets, keepGroupKeys, noteHome, outlineLedger} from "../../beats/chapter-outline-view";
import type {KeyedGroup, NoteCard, OutlineLedger} from "../../beats/chapter-outline-view";
import type {ChapterItem} from "../../beats/chapter-items";
import type {PlotPerson} from "../../beats/chapter-people";
import {ROW_MOTION} from "../../beats/pane-motion";
import type {OpenNote, OutlineNotes} from "../../beats/use-outline-notes";
import {usePlotText} from "../../text";
import ChapterNotes from "./ChapterNotes.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterOutlinePane"});

const props = withDefaults(defineProps<{
    outline: ChapterOutline;
    /** 条目的名字；认不出为 null。 */
    nameOf: (id: string) => string | null;
    people: ReadonlyMap<string, PlotPerson>;
    /** 同一章的节拍：重点、写没写、后果在哪一章用它，两页说的是一回事。 */
    items: readonly ChapterItem[];
    avoid?: readonly string[];
    /** 作者注释怎么写、改、删。 */
    notes: OutlineNotes;
    /** 这一章的每条注释怎么画，按注释的 id。 */
    cards: ReadonlyMap<string, NoteCard>;
    /** 有值时不能写注释，写原因。 */
    blocked?: string | null;
    /** 刚变的那几条，亮一下。 */
    lit?: ReadonlySet<string>;
}>(), {avoid: () => [], blocked: null, lit: () => new Set<string>()});
const emit = defineEmits<{"open-beat": [beat: string]}>();

const text = usePlotText();

const itemOf = computed(() => new Map(props.items.map((item) => [item.beatId, item])));
const memberName = (member: OutlineMember): string => member.as ?? (member.who === null ? null : props.nameOf(member.who)) ?? member.label ?? "";
const placeName = (place: BeatPlace): string => ("entry" in place ? (props.nameOf(place.entry) ?? "") : place.label);
const placesOf = (places: readonly BeatPlace[]): string => places.map(placeName).filter((name) => name !== "").join(text("fmt.list"));

interface NumberedBeat {
    readonly beat: OutlineBeat;
    readonly num: string;
    /** P1-3：单拍伏笔错位预叙不把整个命名场染橙，改为落在该拍行尾的轻灰微注。 */
    readonly inlineTime: string | null;
}

type GroupVariant = "scene" | "continued" | "loose";

interface Section {
    readonly key: string;
    readonly group: OutlineGroup;
    readonly variant: GroupVariant;
    /** 命名新场的中文书卷序数（第一场/第二场…）；接续场与未归场为 null。 */
    readonly sceneIndex: string | null;
    /** 接续场的轻眉标（不含生硬开发前缀）。 */
    readonly continuedTitle: string | null;
    readonly place: string;
    /** 组级补叙/预叙标（单拍伏笔节点已下沉至行尾微注，不挂在这里）。 */
    readonly time: string | null;
    /** 统一副行：地点 · 在场人物。 */
    readonly metaLine: string;
    readonly beats: readonly NumberedBeat[];
    readonly ledger: OutlineLedger;
    readonly ledgerSummary: string;
}

const TIME = {flashback: "cheat.outline.flashback", foreshadow: "cheat.outline.foreshadow"} as const;
const timeOf = (time: OutlineGroup["time"]): string | null => (time === "flashback" || time === "foreshadow" ? text(TIME[time]) : null);
const keyed = computed<readonly KeyedGroup[]>((before) => keepGroupKeys(before ?? [], props.outline.groups));

/** 中文 locale 下 1..10 用「第一场…第十场」，>10 或英文自然回落数字序数。 */
function formatSceneOrdinal(index: number): string {
    const raw = text("cheat.outline.sceneOrdinals");
    if (raw !== "") {
        const ordinals = raw.split(",");
        if (index >= 1 && index <= ordinals.length) {
            return text("cheat.outline.scene", {index: ordinals[index - 1]!});
        }
        return text("cheat.outline.sceneWide", {index});
    }
    return text("cheat.outline.scene", {index});
}

function formatLedgerSummary(ledger: OutlineLedger): string {
    const parts: string[] = [];
    if (ledger.secrets.length > 0) {
        const base = text("cheat.outline.ledgerReveals", {count: ledger.secrets.length});
        parts.push(ledger.secrets.length === 1 && ledger.changes.length === 0 && ledger.seeds.length === 0 ? text("cheat.outline.ledgerSingle", {base, detail: ledger.secrets[0]!.name}) : base);
    }
    if (ledger.seeds.length > 0) {
        const base = text("cheat.outline.ledgerSeeds", {count: ledger.seeds.length});
        parts.push(ledger.seeds.length === 1 && ledger.changes.length === 0 && ledger.secrets.length === 0 ? text("cheat.outline.ledgerSingle", {base, detail: ledger.seeds[0]!.label}) : base);
    }
    if (ledger.changes.length > 0) {
        const base = text("cheat.outline.ledgerChanges", {count: ledger.changes.length});
        parts.push(ledger.changes.length === 1 && ledger.seeds.length === 0 && ledger.secrets.length === 0 ? text("cheat.outline.ledgerSingle", {base, detail: ledger.changes[0]!.label}) : base);
    }
    return parts.length === 0 ? "" : `${text("cheat.outline.ledgerPrefix")}${parts.join(text("fmt.dot"))}`;
}

const sections = computed<readonly Section[]>(() => {
    const scenes = [...new Set(props.outline.groups.flatMap((group) => (group.scene === null ? [] : [group.scene])))];
    let counter = 0;
    return props.outline.groups.map((group, at): Section => {
        const place = placesOf(group.places);
        const presentNames = group.present.map(memberName).filter((name) => name !== "").join(text("fmt.list"));
        const metaParts = [place, presentNames].filter((part) => part !== "");
        const metaLine = metaParts.join(text("fmt.dot"));
        const ledger = outlineLedger(group, {text, nameOf: props.nameOf});

        // P1-3：命名场中仅由单条无在场人物的伏笔节点触发的预叙，不染橙整场眉标，改落在该拍行尾轻灰微注。
        const singleForeshadowSeed = group.kind === "scene"
            && group.time === "foreshadow"
            && group.beats.length === 1
            && group.beats[0]!.present.length === 0
            && group.beats[0]!.seeds.length > 0;
        const groupTime = singleForeshadowSeed ? null : timeOf(group.time);
        const inlineTime = singleForeshadowSeed ? timeOf("foreshadow") : null;

        const beats = group.beats.map((beat): NumberedBeat => {
            counter += 1;
            return {beat, num: String(counter).padStart(2, "0"), inlineTime};
        });

        const isLoose = group.scene === null;
        const sceneNum = isLoose ? 0 : scenes.indexOf(group.scene!) + 1;

        let variant: GroupVariant;
        let sceneIndex: string | null = null;
        let continuedTitle: string | null = null;

        if (!isLoose && !group.continued) {
            variant = "scene";
            sceneIndex = formatSceneOrdinal(sceneNum);
        } else if (!isLoose && group.continued) {
            variant = "continued";
            continuedTitle = group.title || formatSceneOrdinal(sceneNum);
        } else {
            variant = "loose";
        }

        return {
            key: keyed.value[at]!.key,
            group,
            variant,
            sceneIndex,
            continuedTitle,
            place,
            time: groupTime,
            metaLine,
            beats,
            ledger,
            ledgerSummary: formatLedgerSummary(ledger),
        };
    });
});

/** 全章去重后的待守秘密清单：与「不能说破」统一收拢在卷首暖杏提示卡，绝不在页尾重复渲染第二份。 */
const guardedSecrets = computed(() => chapterGuardedSecrets(props.outline.groups, {text, nameOf: props.nameOf}));
const secretsOpen = ref(false);
const guardedListId = useId();
const hasGuardBanner = computed(() => props.outline.groups.length > 0 && (props.avoid.length > 0 || guardedSecrets.value.length > 0));
/** 卷首「不能说破」暖杏卡片正文摘要：优先呈现作者写的不能说破，跳过名称已被 avoid 提及的秘密避免重复，超出上限标注剩余项数（展开列表仍列全量）。 */
const guardSummary = computed(() => {
    const parts: string[] = [...props.avoid];
    const unmentioned = guardedSecrets.value.filter((item) => !props.avoid.some((line) => line.includes(item.name)));
    const limit = props.avoid.length > 0 ? 1 : 2;
    const shown = unmentioned.slice(0, limit);
    if (shown.length > 0) {
        const names = shown.map((item) => text("cheat.outline.guardSummaryQuote", {name: item.name})).join(text("cheat.outline.guardSummaryJoin"));
        parts.push(text("cheat.outline.guardSummaryPrefix", {names}));
    }
    const rest = unmentioned.length - shown.length;
    if (rest > 0) parts.push(text("cheat.outline.guardSummaryMore", {count: rest}));
    return parts.join(text("fmt.listSemi"));
});
/** 每场底部“本场记账”默认收拢成一行淡墨微注，点击展开明细。 */
const expandedLedgers = reactive<Record<string, boolean>>({});
const toggleLedger = (key: string): void => {
    expandedLedgers[key] = !expandedLedgers[key];
};

/** 一组只有一个地方时写在组头，不再逐条写。 */
const beatPlaceOf = (section: Section, beat: OutlineBeat): string => (beat.place === null || section.group.places.length < 2 ? "" : placeName(beat.place));
/** 场次、接续轻眉、时间与副行都没有时没有组头：刚记下的几条都是这样。 */
const headed = (section: Section): boolean => section.sceneIndex !== null || section.continuedTitle !== null || section.time !== null || section.metaLine !== "";
const isHub = (beat: OutlineBeat): boolean => itemOf.value.get(beat.beat)?.hub === true;

// ── 作者注释 ──

const cardsOf = (notes: readonly OutlineNote[]): readonly NoteCard[] => notes.flatMap((note) => props.cards.get(note.id) ?? []);
/** 正写着的几条各画在哪；改着的那条已经没有了、挂的地方没了的，都列到最下面。 */
const fresh = computed(() => {
    const at = {beats: new Map<string, OpenNote[]>(), groups: new Map<string, OpenNote[]>(), foot: [] as OpenNote[]};
    const add = (map: Map<string, OpenNote[]>, key: string, draft: OpenNote): void => void map.set(key, [...(map.get(key) ?? []), draft]);
    for (const draft of props.notes.open.value) {
        if (draft.chapter !== props.outline.chapter) continue;
        const id = draft.edit?.id ?? draft.stored?.id;
        if (id !== undefined && props.cards.has(id)) continue;
        const home = noteHome(props.outline.groups, draft.on);
        if (home === null || home === "chapter") at.foot.push(draft);
        else if ("beat" in home) add(at.beats, home.beat, draft);
        else add(at.groups, home.group, draft);
    }
    return at;
});
const writing = (drafts: readonly OpenNote[] | undefined): OpenNote | undefined => drafts?.find((draft) => draft.edit === null && draft.stored === undefined);
/** 这一处已经开着一条：光标回去，不再开一条。 */
function write(on: NoteTarget, drafts: readonly OpenNote[] | undefined): void {
    const now = writing(drafts);
    if (now === undefined) props.notes.write(on, "outline");
    else props.notes.focus(now.key, "outline");
}
const foot = computed(() => [...cardsOf(props.outline.notes), ...props.outline.unplaced.flatMap((note) => props.cards.get(note.id) ?? [])]);
const footNotes = useTemplateRef<InstanceType<typeof ChapterNotes>>("footNotes");
const footWriting = computed(() => fresh.value.foot.some((draft) => draft.on.kind === "chapter" && draft.edit === null && draft.stored === undefined));
</script>

<template>
    <div class="cop cp-scope" data-cheat-outline>
        <p v-if="props.outline.groups.length === 0" class="cp-blank" data-cheat-outline-empty>{{ text("cheat.outline.empty") }}</p>

        <!-- 卷首「不能说破」暖杏/赤陶锚点卡：统一承接本章红线与需守秘密，支撑首屏视觉温度；点击展开完整守密明细，绝不在页尾重复。 -->
        <div v-if="hasGuardBanner" class="cop-top" data-cheat-secrets>
            <div class="cop-avoid" :data-expandable="guardedSecrets.length > 0 ? '' : undefined" :data-open="secretsOpen ? '' : undefined" data-cheat-outline-avoid>
                <button
                    v-if="guardedSecrets.length > 0"
                    type="button"
                    class="cop-avoid__trigger nb-ui-focus-ring"
                    :aria-expanded="secretsOpen"
                    :aria-controls="guardedListId"
                    data-cheat-guarded
                    @click="secretsOpen = !secretsOpen"
                >
                    <span class="i-lucide-eye-off" aria-hidden="true" />
                    <span class="cop-avoid__body"><span class="cop-avoid__k">{{ text("cheat.avoid") }}</span>{{ guardSummary }}</span>
                    <span class="cop-avoid__chevron i-lucide-chevron-down" aria-hidden="true" />
                </button>
                <div v-else class="cop-avoid__static">
                    <span class="i-lucide-eye-off" aria-hidden="true" />
                    <span class="cop-avoid__body"><span class="cop-avoid__k">{{ text("cheat.avoid") }}</span>{{ guardSummary }}</span>
                </div>
                <Transition name="nb-ui-expand">
                    <div v-if="secretsOpen && guardedSecrets.length > 0" class="nb-ui-expand">
                        <div>
                            <ul :id="guardedListId" class="cop-guarded__list" data-cheat-guarded-list>
                                <li v-for="item in guardedSecrets" :key="item.key" class="cop-guarded__item">
                                    <span class="cop-guarded__name">{{ item.name }}</span>
                                    <span class="cop-guarded__state">{{ item.reader }}</span>
                                </li>
                            </ul>
                        </div>
                    </div>
                </Transition>
            </div>
        </div>

        <TransitionGroup tag="div" class="cop-groups" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
            <section
                v-for="section in sections"
                :key="section.key"
                class="cop-group"
                :data-variant="section.variant"
                :data-cheat-outline-group="section.group.kind"
                data-note-home
            >
                <header v-if="headed(section)" class="cop-head" :data-variant="section.variant">
                    <div class="cop-head__main">
                        <div v-if="section.sceneIndex !== null || section.continuedTitle !== null || section.time !== null" class="cop-head__title-row">
                            <span v-if="section.sceneIndex !== null" class="cop-head__index">{{ section.sceneIndex }}</span>
                            <h3 v-if="section.sceneIndex !== null && section.group.title" class="cop-head__title">{{ section.group.title }}</h3>
                            <h3 v-else-if="section.continuedTitle !== null" class="cop-head__continued">{{ section.continuedTitle }}</h3>
                            <span v-if="section.time !== null" class="cop-head__tag">{{ section.time }}</span>
                        </div>
                        <div v-if="section.metaLine !== ''" class="cop-head__meta">
                            <span>{{ section.metaLine }}</span>
                        </div>
                    </div>
                    <button type="button" class="cop-note cp-hit nb-ui-focus-ring" :data-on="writing(fresh.groups.get(section.group.key)) === undefined ? undefined : ''" :disabled="props.blocked !== null" :title="props.blocked ?? text(section.sceneIndex === null && section.continuedTitle === null ? 'cheat.note.onGroup' : 'cheat.note.onScene')" :aria-label="text(section.sceneIndex === null && section.continuedTitle === null ? 'cheat.note.onGroup' : 'cheat.note.onScene')" data-note-open="group" @click="write({kind: 'group', scene: section.group.scene, beats: section.group.beats.map((beat) => beat.beat)}, fresh.groups.get(section.group.key))"><span class="i-lucide-pen-line" aria-hidden="true" /><span>{{ text("cheat.note.short") }}</span></button>
                </header>

                <TransitionGroup tag="ol" class="cop-beats" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
                    <li
                        v-for="{beat, num, inlineTime} in section.beats"
                        :key="beat.beat"
                        class="cop-beat"
                        :data-cheat-outline-beat="beat.beat"
                        :data-hub="isHub(beat) ? '' : undefined"
                        :data-written="beat.state === 'written' ? '' : undefined"
                        :data-lost="beat.state === 'lost' ? '' : undefined"
                        :data-idea="beat.idea || beat.held ? '' : undefined"
                        :data-lit="props.lit.has(beat.beat) ? '' : undefined"
                        data-note-home
                    >
                        <div class="cop-beat__line">
                            <span class="cop-beat__num" aria-hidden="true">{{ num }}</span>
                            <span class="cop-beat__text"><span v-if="beatPlaceOf(section, beat) !== ''" class="cop-beat__place">{{ beatPlaceOf(section, beat) }}</span>{{ beat.text }}<span v-if="inlineTime !== null" class="cop-beat__time">{{ inlineTime }}</span><span v-if="isHub(beat)" class="cop-beat__key" :title="text('cheat.outline.keyBeat')" aria-hidden="true">✦</span></span>
                        </div>
                        <div class="cop-beat__tools">
                            <button type="button" class="cop-tool-btn nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? text('cheat.note.write')" :aria-label="text('cheat.note.write')" data-note-open="beat" @click="write({kind: 'beat', beat: beat.beat}, fresh.beats.get(beat.beat))"><span class="i-lucide-pen-line" aria-hidden="true" /><span>{{ text("cheat.note.short") }}</span></button>
                            <button type="button" class="cop-tool-btn nb-ui-focus-ring" :title="text('cheat.outline.openBeat')" :aria-label="text('cheat.outline.openBeat')" data-cheat-open-beat @click="emit('open-beat', beat.beat)"><span class="i-lucide-arrow-right" aria-hidden="true" /><span>{{ text("cheat.outline.editBeatShort") }}</span></button>
                        </div>
                        <ChapterNotes class="cop-notes" data-at="beat" :cards="cardsOf(beat.notes)" :fresh="fresh.beats.get(beat.beat) ?? []" :notes="props.notes" at="outline" :blocked="props.blocked" />
                    </li>
                </TransitionGroup>

                <ChapterNotes class="cop-notes" data-at="group" :cards="cardsOf(section.group.notes)" :fresh="fresh.groups.get(section.group.key) ?? []" :notes="props.notes" at="outline" :blocked="props.blocked" />

                <!-- 每场底部：变化/伏笔/揭示默认收作一行淡墨微注，点击展开明细 -->
                <div v-if="section.ledgerSummary !== ''" class="cop-ledger-wrap">
                    <button type="button" class="cop-ledger-trigger nb-ui-focus-ring" :aria-expanded="!!expandedLedgers[section.key]" data-cheat-ledger-toggle @click="toggleLedger(section.key)">
                        <span>{{ section.ledgerSummary }}</span>
                        <span class="i-lucide-chevron-down" aria-hidden="true" />
                    </button>
                    <Transition name="nb-ui-expand">
                        <div v-if="expandedLedgers[section.key]" class="nb-ui-expand">
                            <div>
                                <div class="cop-ledger-detail">
                                    <div v-if="section.ledger.changes.length > 0" class="cop-ledger-row" data-cheat-ledger="changes">
                                        <span class="cop-ledger-row__k">{{ text("cheat.outline.changes") }}</span>
                                        <div class="cop-ledger-row__v">
                                            <div v-for="pill in section.ledger.changes" :key="pill.key" :title="pill.title" :data-tone="pill.tone ?? undefined">{{ pill.title }}</div>
                                        </div>
                                    </div>
                                    <div v-if="section.ledger.seeds.length > 0" class="cop-ledger-row" data-cheat-ledger="seeds">
                                        <span class="cop-ledger-row__k">{{ text("cheat.outline.seeds") }}</span>
                                        <div class="cop-ledger-row__v">
                                            <div v-for="pill in section.ledger.seeds" :key="pill.key" :title="pill.title" class="cop-ledger-row__seed" :data-tone="pill.tone ?? undefined">{{ pill.label }}</div>
                                        </div>
                                    </div>
                                    <div v-if="section.ledger.secrets.length > 0" class="cop-ledger-row" data-cheat-ledger="secrets">
                                        <span class="cop-ledger-row__k">{{ text("cheat.outline.reveals") }}</span>
                                        <div class="cop-ledger-row__v">
                                            <div v-for="item in section.ledger.secrets" :key="item.key" class="cop-ledger-row__reveal">{{ item.name }} <span class="cop-ledger-row__meta">{{ item.reader }}</span></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </Transition>
                </div>
            </section>
        </TransitionGroup>

        <div v-if="props.outline.groups.length + foot.length + fresh.foot.length > 0" class="cop-foot" data-note-home data-cheat-outline-foot>
            <Transition name="nb-ui-expand" @after-enter="footNotes?.settle()"><div v-if="foot.length + fresh.foot.length > 0" class="nb-ui-expand"><div><ChapterNotes ref="footNotes" class="cop-foot__notes" :cards="foot" :fresh="fresh.foot" :notes="props.notes" at="outline" :blocked="props.blocked" /></div></div></Transition>
            <Transition name="nb-ui-expand"><div v-if="!footWriting" class="nb-ui-expand"><div><p class="cop-add"><button type="button" class="nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-note-open="chapter" @click="write({kind: 'chapter'}, fresh.foot.filter((draft) => draft.on.kind === 'chapter'))"><span class="i-lucide-plus" aria-hidden="true" /><span>{{ text("cheat.note.onChapterOutline") }}</span></button></p></div></div></Transition>
        </div>
    </div>
</template>

<style scoped>
/* 统一纸页 16px 紧凑页边距并截断外层 16px/24px 字体泄漏：卡头底线、卷首红线、场眉、节拍与页尾四线严格齐平；显式使用整数 var(--text-sm) 与 auto 抗锯齿避免跨平台细字发虚。 */
.cop {
    padding: 0 16px 12px;
    font-size: var(--text-sm);
    line-height: 1.48;
    -webkit-font-smoothing: auto;
}

.cop-top {
    padding-top: 8px;
}

/* 卷首暖杏/赤陶「不能说破」卡片：无 border-left 色条，圆角柔底支撑首屏暖色视觉锚点。 */
.cop-avoid {
    border-radius: var(--radius-control);
    background: var(--cp-guard-bg);
    color: var(--cp-guard-ink);
    font-size: var(--text-xs);
    line-height: 1.45;
}

.cop-avoid__trigger,
.cop-avoid__static {
    display: flex;
    width: 100%;
    align-items: flex-start;
    gap: 6px;
    padding: 6px 10px;
    border-radius: var(--radius-control);
    color: inherit;
    font: inherit;
    text-align: start;
}

.cop-avoid__trigger {
    transition: background-color var(--motion-fast);
}

.cop-avoid__trigger:hover {
    background: var(--cp-guard-bg-hover);
}

.cop-avoid__trigger > .i-lucide-eye-off,
.cop-avoid__static > .i-lucide-eye-off {
    width: 14px;
    height: 14px;
    flex: none;
    margin-top: 2px;
    opacity: 0.85;
}

.cop-avoid__body {
    min-width: 0;
    flex: 1;
}

.cop-avoid__k {
    margin-inline-end: 5px;
    font-weight: 600;
}

.cop-avoid__chevron {
    width: 13px;
    height: 13px;
    flex: none;
    margin-top: 2.5px;
    opacity: 0.65;
    transition: transform var(--motion-fast), opacity var(--motion-fast);
}

.cop-avoid__trigger:hover > .cop-avoid__chevron {
    opacity: 1;
}

.cop-avoid__trigger[aria-expanded="true"] > .cop-avoid__chevron {
    transform: rotate(180deg);
}

.cop-groups {
    position: relative;
}

/* 场次之间紧致呼吸：单道极轻柔内缩淡线，杜绝多组场景间大片空白。 */
.cop-group {
    position: relative;
    margin-top: 10px;
}

.cop-group + .cop-group {
    margin-top: 12px;
    padding-top: 11px;
    border-top: 1px solid var(--cp-rule);
}

.cop-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

/* 统一场次眉标：衬线场名 + 清晰整数次信息，与首条节拍紧致衔接 */
.cop-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 5px;
}

.cop-head__main {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 1px;
}

.cop-head__title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
}

.cop-head__index {
    color: var(--cp-faint);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    letter-spacing: 0.02em;
}

.cop-head__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--cp-serif);
    font-size: 15px;
    font-weight: var(--weight-strong);
    line-height: 1.35;
    overflow-wrap: anywhere;
}

.cop-head__continued {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--cp-serif);
    font-size: 13px;
    font-weight: var(--weight-medium);
    line-height: 1.38;
    overflow-wrap: anywhere;
}

.cop-head__tag {
    color: var(--status-warning);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.cop-head__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px;
    color: var(--cp-faint);
    font-size: var(--text-xs);
    line-height: 1.4;
}

.cop-note {
    display: inline-flex;
    height: 22px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 5px;
    color: var(--cp-faint);
    font-size: 11.5px;
    opacity: 0;
    transition: opacity var(--motion-fast), background-color var(--motion-fast), color var(--motion-fast);
}

.cop-note > .i-lucide-pen-line {
    width: 11px;
    height: 11px;
}

.cop-group:hover .cop-note,
.cop-note:focus-visible,
.cop-note[data-on] {
    opacity: 1;
}

.cop-note:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

/* 紧凑清朗编号节拍列表：整数 14px + 450/Medium 提实跨平台墨色分量，紧致单行间距与舒朗多行可读兼得。 */
.cop-beats {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.cop-beat {
    position: relative;
    padding: 2px 0;
    border-radius: 6px;
    transition: background-color var(--motion-fast);
}

.cop-beat:hover {
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
}

.cop-beat__line {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr);
    align-items: baseline;
    column-gap: 6px;
}

.cop-beat__num {
    color: var(--cp-faint);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
    user-select: none;
}

.cop-beat[data-written] .cop-beat__num {
    color: color-mix(in srgb, var(--status-success) 82%, var(--text-muted));
}

.cop-beat[data-hub] .cop-beat__num {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.cop-beat[data-lost] .cop-beat__num {
    color: var(--status-danger);
}

/* 整数 var(--text-sm)（14px）避免 1×/1.25×/1.5× 屏半像素削细；450 字重在 macOS PingFang / Linux Noto 激活稳实中黑，在 Windows 微软雅黑安全回落 400 不跳粗 700。 */
.cop-beat__text {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: 450;
    line-height: 1.48;
    overflow-wrap: anywhere;
    user-select: text;
}

.cop-beat[data-idea] .cop-beat__text {
    color: var(--text-muted);
}

.cop-beat__place {
    margin-inline-end: 5px;
    color: var(--cp-faint);
    font-size: 11.5px;
}

.cop-beat__time {
    display: inline-block;
    margin-inline-start: 6px;
    color: var(--cp-faint);
    font-size: 11px;
    user-select: none;
}

.cop-beat__key {
    display: inline-block;
    margin-inline-start: 5px;
    color: var(--status-warning);
    font-size: 10.5px;
    font-weight: 500;
    opacity: 0.85;
    user-select: none;
    vertical-align: 1px;
}

/* 悬停行尾轻浮动作条：不占正文宽度、不影响划选 */
.cop-beat__tools {
    position: absolute;
    top: 2px;
    right: 0;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 2px 1px 14px;
    background: linear-gradient(90deg, transparent 0%, var(--cp-paper-script) 28%);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast);
}

.cop-beat:hover > .cop-beat__tools,
.cop-beat:focus-within > .cop-beat__tools {
    opacity: 1;
    pointer-events: auto;
}

.cop-tool-btn {
    display: inline-flex;
    height: 22px;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    border-radius: 5px;
    background: var(--cp-paper-script);
    color: var(--text-muted);
    font-size: 11px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cop-tool-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.cop-tool-btn:disabled {
    opacity: 0.45;
}

.cop-tool-btn > [class^="i-"] {
    width: 11.5px;
    height: 11.5px;
}

.cop-beat[data-lit] {
    animation: cop-lit 1.5s var(--ease-layout);
}

@keyframes cop-lit {
    from {
        background-color: color-mix(in srgb, var(--accent-main) 18%, transparent);
    }
}

/* 旁批缩进对齐编号正文 */
.cop-notes[data-at="beat"] {
    margin-top: 3px;
    padding-inline-start: 28px;
}

.cop-notes[data-at="group"] {
    padding-top: 3px;
}

/* 场尾本场记账：清晰整数淡墨一行微注，展开底为柔米纸 */
.cop-ledger-wrap {
    margin-top: 3px;
    padding-inline-start: 28px;
    line-height: 1.4;
}

.cop-ledger-trigger {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-inline-start: -5px;
    padding: 2px 5px;
    border-radius: 5px;
    color: var(--cp-faint);
    font-size: var(--text-xs);
    line-height: 1.4;
    text-align: start;
    transition: color var(--motion-fast), background-color var(--motion-fast);
}

.cop-ledger-trigger:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    color: var(--text-secondary);
}

.cop-ledger-trigger > .i-lucide-chevron-down {
    width: 12px;
    height: 12px;
    flex: none;
    transition: transform var(--motion-fast);
}

.cop-ledger-trigger[aria-expanded="true"] > .i-lucide-chevron-down {
    transform: rotate(180deg);
}

.cop-ledger-detail {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: var(--cp-paper-soft);
    font-size: 12px;
}

.cop-ledger-row {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr);
    align-items: baseline;
    gap: 6px;
    line-height: 1.5;
}

.cop-ledger-row__k {
    color: var(--cp-faint);
    font-size: 11px;
}

.cop-ledger-row__v {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--text-secondary);
}

.cop-ledger-row__v [data-tone="warn"] {
    color: var(--status-warning);
}

.cop-ledger-row__seed {
    color: var(--accent-text);
}

.cop-ledger-row__seed[data-tone="done"] {
    color: var(--status-success);
}

.cop-ledger-row__reveal {
    color: var(--status-warning);
}

.cop-ledger-row__meta {
    margin-inline-start: 4px;
    color: var(--cp-faint);
    font-size: 11px;
}

/* 卷首暖杏卡内展开的完整守密清单 */
.cop-guarded__list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin: 0;
    padding: 7px 10px 9px 31px;
    border-top: 1px solid color-mix(in srgb, var(--cp-guard-ink) 16%, transparent);
    list-style: none;
}

.cop-guarded__item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 11.5px;
    line-height: 1.45;
}

.cop-guarded__name {
    color: var(--text-main);
    font-weight: 500;
}

.cop-guarded__state {
    flex: none;
    color: var(--cp-faint);
    font-size: 11px;
    white-space: nowrap;
}

/* 纸页尾：整章旁批与轻量新建入口，无通栏顶线 */
.cop-foot {
    margin-top: 8px;
}

.cop-foot__notes {
    padding-bottom: 6px;
}

.cop-add {
    margin: 2px 0 0;
}

.cop-add > button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-inline-start: -6px;
    padding: 4px 6px;
    border-radius: var(--radius-control);
    color: var(--cp-faint);
    font-size: 12px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cop-add > button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.cop-add .i-lucide-plus {
    width: 12px;
    height: 12px;
}

@container chapter-plot (max-width: 280px) {
    .cop {
        padding: 0 11px 12px;
    }

    .cop-notes[data-at="beat"],
    .cop-ledger-wrap {
        padding-inline-start: 0;
    }
}

@media (hover: none), (pointer: coarse) {
    .cop-note {
        opacity: 1;
        pointer-events: auto;
    }

    /* 触屏下改为流式排在正文下方，绝不覆盖首行正文右侧文字。 */
    .cop-beat > .cop-beat__tools {
        position: static;
        grid-column: 2;
        justify-self: start;
        margin-top: 2px;
        padding: 0;
        background: none;
        opacity: 1;
        pointer-events: auto;
    }
}

@media (prefers-reduced-motion: reduce) {
    .cop-beat[data-lit] {
        animation: none;
        background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    }

    .cop-move,
    .cop-avoid,
    .cop-avoid__trigger,
    .cop-avoid__chevron,
    .cop-ledger-trigger > .i-lucide-chevron-down {
        transition: none;
    }
}
</style>
