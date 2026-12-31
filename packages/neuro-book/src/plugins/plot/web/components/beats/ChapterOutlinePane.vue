<script setup lang="ts">
/** “本章剧情”的“细纲”页（同名 .md）：按一场场戏归拢这一章的节拍，底下汇总变化、伏笔、秘密与呼应。只读，节拍一改跟着变。 */
import {computed} from "vue";

import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineMember} from "../../../core/outline";
import type {BeatPlace} from "../../../core/beats/types";
import {keepGroupKeys, outlineLedger} from "../../beats/chapter-outline-view";
import type {KeyedGroup, OutlineLedger} from "../../beats/chapter-outline-view";
import type {ChapterItem} from "../../beats/chapter-items";
import {UNKNOWN_TINT} from "../../beats/chapter-people";
import type {PlotPerson} from "../../beats/chapter-people";
import {ROW_MOTION} from "../../beats/pane-motion";
import {listOf} from "../../labels";
import {usePlotText} from "../../text";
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
    /** 刚变的那几条，亮一下。 */
    lit?: ReadonlySet<string>;
    chapterNo: (chapter: string) => string;
    chapterLabel: (chapter: string) => string;
}>(), {avoid: () => [], lit: () => new Set<string>()});
const emit = defineEmits<{"open-beat": [beat: string]}>();

const text = usePlotText();
/** 一组多过这么多条时，秘密写在组头下面：写前几条的时候就得看到，不能等到滚到底。 */
const LONG_GROUP = 5;

const itemOf = computed(() => new Map(props.items.map((item) => [item.beatId, item])));
const memberName = (member: OutlineMember): string => member.as ?? (member.who === null ? null : props.nameOf(member.who)) ?? member.label ?? "";
const sealOf = (id: string): string => props.people.get(id)?.seal ?? (props.nameOf(id) ?? id).slice(-1);
const memberSeal = (member: OutlineMember): string => (member.who === null ? memberName(member).slice(-1) : sealOf(member.who));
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
            text, sealOf, nameOf: props.nameOf, chapterLabel: props.chapterLabel,
            effectsOf: (beat) => (itemOf.value.get(beat)?.effects ?? []).filter((link) => !link.here),
        }),
    }));
});
/** 一组只有一个地方时写在组头，不再逐条写；补叙这类和整组一样的也不再写。 */
const beatPlaceOf = (section: Section, beat: OutlineBeat): string => (beat.place === null || section.group.places.length < 2 ? "" : placeName(beat.place));
const beatTimeOf = (section: Section, beat: OutlineBeat): string | null => {
    const time = timeOf(beat.time);
    return time === section.time ? null : time;
};
const secret = (beat: OutlineBeat): boolean => beat.state !== "written" && (itemOf.value.get(beat.beat)?.marks ?? []).some((mark) => mark.kind === "secret");
const rowsOf = (section: Section) => [
    {key: "changes", label: text("cheat.outline.changes"), pills: section.ledger.changes},
    {key: "seeds", label: text("cheat.outline.seeds"), pills: section.ledger.seeds},
    {key: "secrets", label: text("cheat.outline.secrets"), pills: null},
    {key: "echoes", label: text("cheat.outline.echoes"), pills: section.ledger.echoes},
].filter((row) => (row.pills === null ? section.ledger.secrets.length > 0 && !section.early : row.pills.length > 0));
</script>

<template>
    <div class="cop cp-scope" data-cheat-outline>
        <p v-if="join !== null" class="cop-join" data-cheat-join><span class="cop-join__label">{{ join.label }}</span><span class="cop-join__text" :title="join.text">{{ join.text }}</span></p>
        <Transition name="nb-ui-expand"><div v-if="props.avoid.length > 0" class="nb-ui-expand"><div><p class="cop-avoid" data-cheat-outline-avoid><span class="i-lucide-eye-off" aria-hidden="true" /><span class="sr-only">{{ text("cheat.avoid") }}</span>{{ props.avoid.join(text("fmt.dot")) }}</p></div></div></Transition>
        <TransitionGroup tag="div" class="cop-groups" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
            <section v-for="section in sections" :key="section.key" class="cop-group" :data-cheat-outline-group="section.group.kind">
                <h3 class="cop-head">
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
                        <span v-if="section.time === null && section.place === '' && section.group.present.length === 0" class="cop-head__none">{{ text("cheat.outline.bare") }}</span>
                        <span class="cop-head__count">{{ text("cheat.count", {count: section.group.beats.length}) }}</span>
                    </template>
                </h3>
                <Transition name="nb-ui-expand"><div v-if="section.early && section.ledger.secrets.length > 0" class="nb-ui-expand"><div><div class="cop-early cop-row" data-kind="secrets" data-cheat-early-secrets><span class="cop-row__label">{{ text("cheat.outline.secrets") }}</span><span class="cop-row__body"><span v-for="item in section.ledger.secrets" :key="item.key" class="cop-secret" :data-quiet="item.quiet ? '' : undefined">{{ item.line }}</span></span></div></div></div></Transition>
                <TransitionGroup tag="ol" class="cop-beats" move-class="cop-move" :css="false" v-bind="ROW_MOTION">
                    <li v-for="beat in section.group.beats" :key="beat.beat" class="cop-beat" :data-cheat-outline-beat="beat.beat" :data-aside="beat.aside ? '' : undefined" :data-hub="itemOf.get(beat.beat)?.hub ? '' : undefined" :data-lit="props.lit.has(beat.beat) ? '' : undefined">
                        <button type="button" class="cop-beat__go nb-ui-focus-ring" :title="text('cheat.outline.openBeat')" @click="emit('open-beat', beat.beat)">
                            <i class="cop-dot" :data-written="beat.state === 'written' ? '' : undefined" :data-lost="beat.state === 'lost' ? '' : undefined" :data-secret="secret(beat) ? '' : undefined" aria-hidden="true" />
                            <span class="cop-beat__text"><span v-if="beatTimeOf(section, beat) !== null" class="cop-tag" data-kind="time">{{ beatTimeOf(section, beat) }}</span><span v-if="beatPlaceOf(section, beat) !== ''" class="cop-tag">{{ beatPlaceOf(section, beat) }}</span>{{ beat.text }}</span>
                        </button>
                    </li>
                </TransitionGroup>
                <Transition name="nb-ui-expand"><div v-if="rowsOf(section).length > 0" class="nb-ui-expand"><div><div class="cop-ledger">
                    <div v-for="row in rowsOf(section)" :key="row.key" class="cop-row" :data-kind="row.key" :data-cheat-ledger="row.key">
                        <span class="cop-row__label">{{ row.label }}</span>
                        <span class="cop-row__body">
                            <template v-if="row.pills !== null"><span v-for="pill in row.pills" :key="pill.key" class="cop-chip" :data-tone="pill.tone ?? undefined" :title="pill.title">{{ pill.label }}</span></template>
                            <span v-for="item in section.ledger.secrets" v-else :key="item.key" class="cop-secret" :data-quiet="item.quiet ? '' : undefined">{{ item.line }}</span>
                        </span>
                    </div>
                </div></div></div></Transition>
            </section>
        </TransitionGroup>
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

.cop-head__none {
    color: var(--text-muted);
}

.cop-head__count {
    flex: none;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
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

.cop-beat__go {
    display: flex;
    width: calc(100% + 12px);
    align-items: flex-start;
    gap: 8px;
    margin: 0 -6px;
    padding: 3px 6px;
    border-radius: 7px;
    color: var(--text-main);
    font-size: 13px;
    line-height: 1.64;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.cop-beat__go:hover {
    background: var(--cp-wash);
}

.cop-beat[data-hub] .cop-beat__go {
    font-weight: 600;
}

/* 没人没地点、挂在别处讲的：不是这一场的事，画轻一点。 */
.cop-beat[data-aside] .cop-beat__go {
    color: var(--text-muted);
}

.cop-beat[data-aside] .cop-dot {
    opacity: 0.6;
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

.cop-tag[data-kind="time"] {
    background: color-mix(in srgb, var(--status-warning) 11%, transparent);
    color: var(--status-warning);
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

.cop-row[data-kind="secrets"] :is(.cop-row__label, .cop-secret) {
    color: var(--status-warning);
}

.cop-row .cop-secret[data-quiet] {
    color: var(--text-muted);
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
