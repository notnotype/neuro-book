<script setup lang="ts">
/** “本章剧情”的“细纲”页（同名 .md）：按一场场戏归拢这一章的节拍，底下汇总变化、伏笔、秘密与呼应。节拍一改跟着变，这里能写的只有作者注释。 */
import {computed, useTemplateRef} from "vue";

import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineMember, OutlineNote} from "../../../core/outline";
import type {NoteTarget} from "../../../core/outline/note-writes";
import type {BeatPlace} from "../../../core/beats/types";
import {keepGroupKeys, noteHome, outlineLedger} from "../../beats/chapter-outline-view";
import type {KeyedGroup, NoteCard, OutlineLedger} from "../../beats/chapter-outline-view";
import type {ChapterItem} from "../../beats/chapter-items";
import {UNKNOWN_TINT} from "../../beats/chapter-people";
import type {PlotPerson} from "../../beats/chapter-people";
import {ROW_MOTION} from "../../beats/pane-motion";
import type {OpenNote, OutlineNotes} from "../../beats/use-outline-notes";
import {listOf} from "../../labels";
import {usePlotText} from "../../text";
import ChapterNotes from "./ChapterNotes.vue";
import ChapterOutlineSecrets from "./ChapterOutlineSecrets.vue";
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
    chapterNo: (chapter: string) => string;
    chapterLabel: (chapter: string) => string;
}>(), {avoid: () => [], blocked: null, lit: () => new Set<string>()});
const emit = defineEmits<{"open-beat": [beat: string]}>();

const text = usePlotText();
/** 一组多过这么多条时，秘密写在组头下面：写前几条的时候就得看到，不能等到滚到底。 */
const LONG_GROUP = 5;

const itemOf = computed(() => new Map(props.items.map((item) => [item.beatId, item])));
const memberName = (member: OutlineMember): string => member.as ?? (member.who === null ? null : props.nameOf(member.who)) ?? member.label ?? "";
const memberSeal = (member: OutlineMember): string => (member.who === null ? undefined : props.people.get(member.who)?.seal) ?? memberName(member).slice(-1);
const hueOf = (member: OutlineMember): Record<string, string> => {
    const person = member.who === null ? undefined : props.people.get(member.who);
    return {"--cp-person": person?.hue ?? `var(--cp-tint-${String(person?.tint ?? UNKNOWN_TINT)})`};
};
const placeName = (place: BeatPlace): string => ("entry" in place ? (props.nameOf(place.entry) ?? "") : place.label);
const placesOf = (places: readonly BeatPlace[]): string => places.map(placeName).filter((name) => name !== "").join(text("fmt.dot"));

const join = computed(() => {
    const now = props.outline.join;
    if (now === null || now.last === null) return null;
    const names = now.last.present.map(memberName).filter((name) => name !== "");
    const index = props.chapterNo(now.chapter);
    return {label: names.length === 0 ? text("cheat.outline.join", {index}) : text("cheat.outline.joinWith", {index, names: listOf(names, text)}), text: now.last.text};
});

interface Section {
    readonly key: string;
    readonly group: OutlineGroup;
    /** 第几场；没归场的为 null。 */
    readonly scene: string | null;
    readonly place: string;
    readonly time: string | null;
    readonly ledger: OutlineLedger;
    readonly early: boolean;
}
const TIME = {flashback: "cheat.outline.flashback", foreshadow: "cheat.outline.foreshadow"} as const;
const timeOf = (time: OutlineGroup["time"]): string | null => (time === "flashback" || time === "foreshadow" ? text(TIME[time]) : null);
const keyed = computed<readonly KeyedGroup[]>((before) => keepGroupKeys(before ?? [], props.outline.groups));
const sections = computed<readonly Section[]>(() => {
    const scenes = [...new Set(props.outline.groups.flatMap((group) => (group.scene === null ? [] : [group.scene])))];
    return props.outline.groups.map((group, at): Section => ({
        key: keyed.value[at]!.key,
        group,
        scene: group.scene === null ? null : text(group.continued ? "cheat.outline.sceneAgain" : "cheat.outline.scene", {index: scenes.indexOf(group.scene) + 1}),
        place: placesOf(group.places),
        time: timeOf(group.time),
        early: group.beats.length > LONG_GROUP,
        ledger: outlineLedger(group, {
            text, nameOf: props.nameOf, chapterLabel: props.chapterLabel,
            effectsOf: (beat) => (itemOf.value.get(beat)?.effects ?? []).filter((link) => !link.here),
        }),
    }));
});
/** 一组只有一个地方时写在组头，不再逐条写。补叙、预叙只写在组头：顺着读下来的几条里逐条标，看不出为什么一条是一条不是。 */
const beatPlaceOf = (section: Section, beat: OutlineBeat): string => (beat.place === null || section.group.places.length < 2 ? "" : placeName(beat.place));
/** 场次、地点、时间与在场的人都没有时没有组头：刚记下的几条都是这样，一句“没写”是在挑刺。 */
const headed = (section: Section): boolean => section.scene !== null || section.time !== null || section.place !== "" || section.group.present.length > 0;
const hasSecrets = (section: Section): boolean => section.ledger.secrets.length + section.ledger.guarded.length > 0;
const secret = (beat: OutlineBeat): boolean => beat.state !== "written" && (itemOf.value.get(beat.beat)?.marks ?? []).some((mark) => mark.kind === "secret");
const rowsOf = (section: Section) => [
    {key: "changes", label: text("cheat.outline.changes"), pills: section.ledger.changes},
    {key: "seeds", label: text("cheat.outline.seeds"), pills: section.ledger.seeds},
    {key: "secrets", label: text("cheat.outline.secrets"), pills: null},
    {key: "echoes", label: text("cheat.outline.echoes"), pills: section.ledger.echoes},
].filter((row) => (row.pills === null ? hasSecrets(section) && !section.early : row.pills.length > 0));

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
/** 这一处已经开着一条：光标回去，不再开一条。没归场的一组换了头一条，照样认得出是它。 */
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
        <p v-if="join !== null && props.outline.groups.length > 0" class="cop-join" data-cheat-join><span class="cop-join__label">{{ join.label }}</span><span class="cop-join__text" :title="join.text">{{ join.text }}</span></p>
        <Transition name="nb-ui-expand"><div v-if="props.avoid.length > 0 && props.outline.groups.length > 0" class="nb-ui-expand"><div><p class="cop-avoid" data-cheat-outline-avoid><span class="i-lucide-eye-off" aria-hidden="true" /><span class="sr-only">{{ text("cheat.avoid") }}</span>{{ props.avoid.join(text("fmt.dot")) }}</p></div></div></Transition>
        <TransitionGroup tag="div" class="cop-groups" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
            <section v-for="section in sections" :key="section.key" class="cop-group" :data-cheat-outline-group="section.group.kind" data-note-home>
                <h3 v-if="headed(section)" class="cop-head">
                    <template v-if="section.scene !== null">
                        <span class="cop-head__no">{{ section.scene }}</span>
                        <span class="cop-head__title">{{ section.group.title }}</span>
                        <span v-if="section.time !== null" class="cop-pill" data-kind="time">{{ section.time }}</span>
                        <span v-if="section.place !== ''" class="cop-place"><span class="i-lucide-map-pin" aria-hidden="true" />{{ section.place }}</span>
                        <span v-if="section.group.present.length > 0" class="cop-seals"><i v-for="member in section.group.present" :key="`${member.who}|${member.label}|${member.as}`" class="cp-seal cop-seal" role="img" :style="hueOf(member)" :title="memberName(member)" :aria-label="memberName(member)">{{ memberSeal(member) }}</i></span>
                    </template>
                    <template v-else>
                        <span v-if="section.time !== null" class="cop-pill" data-kind="time">{{ section.time }}</span>
                        <span v-if="section.place !== ''" class="cop-place"><span class="i-lucide-map-pin" aria-hidden="true" />{{ section.place }}</span>
                        <span v-for="member in section.group.present" :key="`${member.who}|${member.label}|${member.as}`" class="cop-person" :style="hueOf(member)"><i class="cp-seal cop-person__seal" aria-hidden="true">{{ memberSeal(member) }}</i>{{ memberName(member) }}</span>
                        <span v-if="sections.length > 1" class="cop-head__count">{{ text("cheat.count", {count: section.group.beats.length}) }}</span>
                    </template>
                    <button type="button" class="cop-note cp-hit nb-ui-focus-ring" :data-on="writing(fresh.groups.get(section.group.key)) === undefined ? undefined : ''" :disabled="props.blocked !== null" :title="props.blocked ?? text(section.scene === null ? 'cheat.note.onGroup' : 'cheat.note.onScene')" :aria-label="text(section.scene === null ? 'cheat.note.onGroup' : 'cheat.note.onScene')" data-note-open="group" @click="write({kind: 'group', scene: section.group.scene, beats: section.group.beats.map((beat) => beat.beat)}, fresh.groups.get(section.group.key))"><span class="i-lucide-pen-line" aria-hidden="true" />{{ text("cheat.note.short") }}</button>
                </h3>
                <Transition name="nb-ui-expand"><div v-if="section.early && hasSecrets(section)" class="nb-ui-expand"><div><ChapterOutlineSecrets class="cop-early" :secrets="section.ledger.secrets" :guarded="section.ledger.guarded" data-cheat-early-secrets /></div></div></Transition>
                <TransitionGroup tag="ol" class="cop-beats" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
                    <li v-for="beat in section.group.beats" :key="beat.beat" class="cop-beat" :data-cheat-outline-beat="beat.beat" :data-hub="itemOf.get(beat.beat)?.hub ? '' : undefined" :data-lit="props.lit.has(beat.beat) ? '' : undefined" data-note-home>
                        <button type="button" class="cop-beat__go nb-ui-focus-ring" :title="text('cheat.outline.openBeat')" @click="emit('open-beat', beat.beat)">
                            <i class="cop-dot" :data-written="beat.state === 'written' ? '' : undefined" :data-lost="beat.state === 'lost' ? '' : undefined" :data-secret="secret(beat) ? '' : undefined" aria-hidden="true" />
                            <span class="cop-beat__text"><span v-if="beatPlaceOf(section, beat) !== ''" class="cop-tag">{{ beatPlaceOf(section, beat) }}</span>{{ beat.text }}</span>
                        </button>
                        <button type="button" class="cop-beat__note cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? text('cheat.note.write')" :aria-label="text('cheat.note.write')" data-note-open="beat" @click="write({kind: 'beat', beat: beat.beat}, fresh.beats.get(beat.beat))"><span class="i-lucide-pen-line" aria-hidden="true" /></button>
                        <ChapterNotes class="cop-notes" data-at="beat" :cards="cardsOf(beat.notes)" :fresh="fresh.beats.get(beat.beat) ?? []" :notes="props.notes" at="outline" :blocked="props.blocked" />
                    </li>
                </TransitionGroup>
                <Transition name="nb-ui-expand"><div v-if="rowsOf(section).length > 0" class="nb-ui-expand"><div><div class="cop-ledger">
                    <template v-for="row in rowsOf(section)" :key="row.key">
                        <ChapterOutlineSecrets v-if="row.pills === null" :secrets="section.ledger.secrets" :guarded="section.ledger.guarded" :data-cheat-ledger="row.key" />
                        <div v-else class="cop-row" :data-kind="row.key" :data-cheat-ledger="row.key">
                            <span class="cop-row__label">{{ row.label }}</span>
                            <span class="cop-row__body"><span v-for="pill in row.pills" :key="pill.key" class="cop-chip" :data-tone="pill.tone ?? undefined" :title="pill.title">{{ pill.label }}</span></span>
                        </div>
                    </template>
                </div></div></div></Transition>
                <ChapterNotes class="cop-notes" data-at="group" :cards="cardsOf(section.group.notes)" :fresh="fresh.groups.get(section.group.key) ?? []" :notes="props.notes" at="outline" :blocked="props.blocked" />
            </section>
        </TransitionGroup>
        <div v-if="props.outline.groups.length + foot.length + fresh.foot.length > 0" class="cop-foot" data-note-home data-cheat-outline-foot>
            <Transition name="nb-ui-expand" @after-enter="footNotes?.settle()"><div v-if="foot.length + fresh.foot.length > 0" class="nb-ui-expand"><div><ChapterNotes ref="footNotes" class="cop-foot__notes" :cards="foot" :fresh="fresh.foot" :notes="props.notes" at="outline" :blocked="props.blocked" /></div></div></Transition>
            <Transition name="nb-ui-expand"><div v-if="!footWriting" class="nb-ui-expand"><div><p class="cop-add"><button type="button" class="nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-note-open="chapter" @click="write({kind: 'chapter'}, fresh.foot.filter((draft) => draft.on.kind === 'chapter'))"><span class="i-lucide-pen-line" aria-hidden="true" />{{ text("cheat.note.onChapter") }}</button></p></div></div></Transition>
        </div>
    </div>
</template>

<style scoped>
.cop {
    padding-bottom: 2px;
}

.cop-join {
    display: flex;
    align-items: baseline;
    gap: 7px;
    padding: 8px 14px;
    border-block: 1px solid var(--cp-line);
    background: color-mix(in srgb, var(--bg-subtle) 42%, transparent);
    font-size: 12px;
    line-height: 1.5;
}

.cop-join__label {
    flex: none;
    color: var(--text-muted);
    font-size: 11px;
    white-space: nowrap;
}

/* 上一章最后那一条的原话，用楷体和这一章的分开。 */
.cop-join__text {
    min-width: 0;
    color: var(--text-secondary);
    font-family: var(--font-emphasis, "KaiTi", "STKaiti", "Kaiti SC", serif);
    font-size: 12.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cop-avoid {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-bottom: 1px solid var(--cp-line);
    background: color-mix(in srgb, var(--status-warning) 6%, transparent);
    color: var(--status-warning);
    font-size: 11.5px;
}

.cop-avoid > .i-lucide-eye-off {
    width: 12px;
    height: 12px;
    flex: none;
}

.cop-groups {
    position: relative;
}

.cop-group {
    position: relative;
    padding: 12px 14px;
}

.cop-group + .cop-group::before {
    position: absolute;
    top: 0;
    right: 14px;
    left: 14px;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.cop-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.cop-head {
    display: flex;
    min-height: 22px;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 7px;
    margin: 0 0 7px;
    font-size: 11.5px;
    font-weight: 400;
    line-height: 1.3;
}

.cop-head__no {
    height: 20px;
    flex: none;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font: 600 11.5px/20px var(--cp-serif);
    font-variant-numeric: tabular-nums;
}

.cop-head__title {
    min-width: 0;
    font-size: 13.5px;
    font-weight: 600;
    overflow-wrap: anywhere;
}

.cop-head__count {
    flex: none;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
}

/* 平时淡着，指着这一组才亮起来。 */
.cop-note {
    display: inline-flex;
    height: 22px;
    flex: none;
    align-items: center;
    gap: 3px;
    margin-block: -1px;
    margin-inline-start: auto;
    padding: 0 6px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.42;
    transition: opacity var(--motion-fast), background-color var(--motion-fast), color var(--motion-fast);
}

.cop-seals + .cop-note,
.cop-head__count + .cop-note {
    margin-inline-start: 0;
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

.cop-note:hover:not(:disabled),
.cop-beat__note:hover:not(:disabled) {
    background: var(--cp-note);
    color: var(--status-warning);
}

.cop-place {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 3px;
    color: var(--text-secondary);
}

.cop-place > .i-lucide-map-pin {
    width: 11px;
    height: 11px;
    flex: none;
    color: var(--text-muted);
    opacity: 0.8;
}

.cop-pill {
    height: 19px;
    flex: none;
    padding: 0 6px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--status-warning) 11%, transparent);
    color: var(--status-warning);
    font-size: 10.5px;
    font-weight: 500;
    line-height: 19px;
}

.cop-seals {
    display: inline-flex;
    flex: none;
    gap: 3px;
    margin-inline-start: auto;
}

.cop-seal {
    width: 17px;
    height: 17px;
    font-size: 10px;
    font-style: normal;
}

.cop-person {
    display: inline-flex;
    height: 20px;
    align-items: center;
    gap: 4px;
    padding: 0 6px 0 2px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--cp-person) 11%, transparent);
    line-height: 1;
}

.cop-person__seal {
    width: 15px;
    height: 15px;
    font-size: 9.5px;
    font-style: normal;
}

.cop-beats {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 0 0 0 2px;
    list-style: none;
}

.cop-beat {
    position: relative;
}

/* 右边留着写注释那一枚的地方，指着时字不挪。 */
.cop-beat__go {
    display: flex;
    width: calc(100% + 12px);
    align-items: flex-start;
    gap: 8px;
    margin: 0 -6px;
    padding: 3px 34px 3px 6px;
    border-radius: 7px;
    color: var(--text-main);
    font-size: 13px;
    line-height: 1.64;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.cop-beat__go:hover,
.cop-beat:hover > .cop-beat__go {
    background: var(--cp-wash);
}

.cop-beat__note {
    position: absolute;
    top: 4px;
    right: 0;
    display: grid;
    width: 20px;
    height: 20px;
    place-items: center;
    border-radius: 5px;
    color: var(--text-muted);
    opacity: 0;
    transition: opacity var(--motion-fast), background-color var(--motion-fast), color var(--motion-fast);
}

.cop-beat__note > .i-lucide-pen-line {
    width: 11px;
    height: 11px;
}

.cop-beat:hover > .cop-beat__note,
.cop-beat__note:focus-visible {
    opacity: 0.78;
}

.cop-beat:hover > .cop-beat__note:hover {
    opacity: 1;
}

.cop-notes[data-at="beat"] {
    padding-inline-start: 14px;
}

.cop-notes[data-at="group"] {
    padding: 3px 0 0 2px;
}

.cop-foot {
    border-top: 1px solid var(--cp-line);
}

.cop-foot__notes {
    padding: 4px 14px 10px;
}

.cop-add {
    padding: 4px 10px 6px 11px;
}

/* 有注释时和它们隔一道线。 */
.cop-foot > .nb-ui-expand + .nb-ui-expand .cop-add {
    border-top: 1px solid var(--cp-line);
}

.cop-add > button {
    display: flex;
    width: 100%;
    height: 30px;
    align-items: center;
    gap: 7px;
    padding: 0 4px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 12px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cop-add > button:hover:not(:disabled) {
    background: var(--cp-note);
    color: var(--status-warning);
}

.cop-add .i-lucide-pen-line {
    width: 12px;
    height: 12px;
}

/* 手指没有悬停：平时就看得见。 */
@media (hover: none), (pointer: coarse) {
    .cop-note {
        opacity: 1;
    }

    .cop-beat > .cop-beat__note {
        opacity: 0.78;
    }
}

.cop-beat[data-hub] .cop-beat__go {
    font-weight: 600;
}

.cop-beat[data-lit] .cop-beat__go {
    animation: cop-lit 1.5s var(--ease-layout);
}

@keyframes cop-lit {
    from {
        background-color: color-mix(in srgb, var(--accent-main) 22%, transparent);
    }
}

.cop-dot {
    width: 5.5px;
    height: 5.5px;
    flex: none;
    margin-top: 8px;
    border-radius: 50%;
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1.4px var(--accent-main);
}

.cop-beat[data-hub] .cop-dot {
    width: 6.5px;
    height: 6.5px;
    margin: 7.5px -0.5px 0;
    background: var(--accent-main);
}

.cop-beat .cop-dot[data-written] {
    background: var(--status-success);
    box-shadow: none;
}

.cop-beat .cop-dot[data-secret] {
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1.5px var(--status-warning);
}

.cop-beat .cop-dot[data-lost] {
    box-shadow: inset 0 0 0 1.5px var(--status-danger);
}

.cop-beat__text {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
}

.cop-tag {
    display: inline-block;
    margin-inline-end: 5px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 400;
    line-height: 1.5;
    vertical-align: 1px;
}

.cop-early {
    padding: 0 0 7px 2px;
}

.cop-ledger {
    display: flex;
    flex-direction: column;
    gap: 4.5px;
    margin: 9px 0 0 2px;
    padding-top: 8px;
    border-top: 1px dashed color-mix(in srgb, var(--text-main) 9%, transparent);
}

.cop-row {
    display: flex;
    align-items: baseline;
    gap: 7px;
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 1.5;
}

.cop-row__label {
    min-width: 28px;
    flex: none;
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 600;
}

.cop-row__body {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
}

.cop-chip {
    max-width: 100%;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    line-height: 1.45;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cop-chip[data-tone="warn"] {
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    color: var(--status-warning);
}

.cop-chip[data-tone="seed"] {
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
    color: var(--accent-text);
}

.cop-chip[data-tone="done"] {
    background: color-mix(in srgb, var(--status-success) 10%, transparent);
    color: var(--status-success);
}

.cop-row[data-kind="echoes"] .cop-chip {
    background: var(--cp-wash);
    color: var(--text-muted);
    font-size: 10.5px;
}

/* 减弱动效时颜色不渐隐：亮着，到点收掉。 */
@media (prefers-reduced-motion: reduce) {
    .cop-beat[data-lit] .cop-beat__go {
        animation: none;
        background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    }

    .cop-move {
        transition: none;
    }
}
</style>
