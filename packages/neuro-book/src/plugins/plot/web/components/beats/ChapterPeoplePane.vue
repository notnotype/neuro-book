<script setup lang="ts">
/** “本章剧情”的“人物”页（同名 .md）：在场的人之间的关系、谁知道什么、每人此刻的目标与信错的事。时刻是这一章开头。 */
import {computed, ref, watch} from "vue";

import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {knowingMatrix, MATRIX_PEOPLE_MAX, personCard, relationsAmong} from "../../beats/chapter-people";
import type {MatrixDegree, PlotPerson, Relation} from "../../beats/chapter-people";
import type {PeopleReads, ReadPhase} from "../../beats/chapter-plot-reads";
import {usePlotText} from "../../text";
import RelationMap from "./RelationMap.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterPeoplePane"});

const props = withDefaults(defineProps<{
    data: PeopleReads | null;
    phase: ReadPhase;
    people: ReadonlyMap<string, PlotPerson>;
    /** 这一章在场的人，按出现先后。 */
    present: readonly string[];
    /** 只看这一个人；null 是在场的人。 */
    actor: string | null;
    /** 关系图画全书主要人物。 */
    wholeBook: boolean;
    /** 刚从草稿或条目里点过来的秘密：打开它那一行。 */
    secret?: string | null;
    /** 这一章写着他在场的条目有几条。 */
    itemsOf?: (person: string) => number;
}>(), {secret: null, itemsOf: () => 0});
const emit = defineEmits<{"update:actor": [id: string | null]; "update:wholeBook": [on: boolean]; "open-entry": [id: string]; "show-items": [person: string]}>();

const text = usePlotText();
const DEGREE = {knows: "cheat.degree.knows", suspects: "cheat.degree.suspects", unaware: "cheat.degree.unaware", misbelieves: "cheat.degree.misbelieves", forgot: "cheat.degree.forgot"} as const satisfies Readonly<Record<MatrixDegree, string>>;
const LEGEND = ["knows", "suspects", "unaware", "misbelieves", "forgot"] as const;

/** 名册里没有的人（刚删掉、还没读到）照样画得出来，只是没有自己的颜色。 */
const personOf = (id: string): PlotPerson => props.people.get(id) ?? {id, name: props.data?.secrets.names[id]?.name ?? id, seal: (props.data?.secrets.names[id]?.name ?? id).slice(-1), tint: 6, hue: null};
const hueOf = (id: string): Record<string, string> => {
    const person = personOf(id);
    return {"--cp-person": person.hue ?? `var(--cp-tint-${String(person.tint)})`};
};
const readOf = computed(() => new Map((props.data?.reads ?? []).map((read) => [read.id, read])));

// ── 关系 ──

const drawn = computed(() => (props.wholeBook ? (props.data?.main ?? []) : props.present).filter((id) => readOf.value.has(id)));
const relations = computed(() => relationsAmong(drawn.value.map((id) => readOf.value.get(id)!)));
const pair = ref<{readonly a: string; readonly b: string} | null>(null);
const pairRelations = computed(() => (pair.value === null ? [] : relations.value.filter((item) => (item.from === pair.value!.a && item.to === pair.value!.b) || (item.from === pair.value!.b && item.to === pair.value!.a))));
watch([drawn, () => props.actor], () => (pair.value = null));
function togglePair(a: string, b: string): void {
    const same = pair.value !== null && [pair.value.a, pair.value.b].sort().join() === [a, b].sort().join();
    emit("update:actor", null);
    pair.value = same ? null : {a, b};
}
/** 一个方向一句话：怎么叫，什么态度。 */
function relationLine(item: Relation): string {
    const [from, to] = [personOf(item.from).name, personOf(item.to).name];
    const rest = item.attitude ?? item.relation;
    if (item.address !== null) return text(rest === null ? "cheat.lineCalls" : "cheat.lineCallsAnd", {from, to, address: item.address, rest: rest ?? ""});
    return rest === null ? text("cheat.lineClash", {from, to}) : text("cheat.lineToward", {from, to, rest});
}

// ── 谁知道什么 ──

const columns = computed(() => (props.actor !== null ? [props.actor] : props.present.slice(0, MATRIX_PEOPLE_MAX)));
const matrix = computed(() => (props.data === null ? {rows: [], more: 0} : knowingMatrix(props.data.secrets, columns.value)));
const opened = ref<string | null>(null);
watch(() => props.secret, (point) => {
    if (point !== null) opened.value = point;
}, {immediate: true});

// ── 人物卡 ──

const cards = computed(() => (props.actor !== null ? [props.actor] : props.present).flatMap((id) => {
    const read = readOf.value.get(id);
    return read === undefined ? [] : [personCard(read, (other) => props.people.get(other)?.name ?? null)];
}));
const elsewhere = computed(() => (props.actor !== null && !props.present.includes(props.actor) ? personOf(props.actor).name : null));
const EVERYONE = "everyone";
const actorItems = computed<DropdownMenuItemData[]>(() => [
    {id: EVERYONE, type: "radio", group: "actor", label: text("cheat.actorEveryone"), checked: props.actor === null},
    {id: "sep", label: "", separator: true},
    ...(props.data?.candidates ?? []).map((item): DropdownMenuItemData => ({id: `p:${item.id}`, type: "radio", group: "actor", label: item.name, checked: item.id === props.actor})),
]);
const pick = (id: string): void => emit("update:actor", id === EVERYONE ? null : id.slice(2));
</script>

<template>
    <div class="cpp cp-scope" data-cheat-people>
        <p v-if="props.data === null" class="cp-none cpp-wait" role="status" :aria-busy="props.phase === 'reading'">{{ text(props.phase === "failed" ? "cheat.readFailed" : "page.loading") }}</p>

        <!-- 一个在场的都没有：不画图，列全书主要人物 -->
        <template v-else-if="props.present.length === 0 && props.actor === null">
            <h3 class="cp-head"><span>{{ text("cheat.mainPeople") }}</span><span v-if="props.data.main.length > 0" class="cp-head__count">{{ props.data.main.length }}</span></h3>
            <div class="cpp-list">
                <p class="cpp-list__note" data-cheat-no-present>{{ text(props.data.main.length === 0 ? "cheat.noPeople" : "cheat.noPresent") }}</p>
                <button v-for="id in props.data.main" :key="id" type="button" class="cpp-list__row nb-ui-focus-ring-inset" :data-cheat-main-person="id" @click="emit('open-entry', id)">
                    <span class="cp-seal cpp-list__seal" :style="hueOf(id)" aria-hidden="true">{{ personOf(id).seal }}</span><span class="cpp-list__name">{{ personOf(id).name }}</span><span class="cpp-list__aim">{{ props.data.aims.get(id) ?? "" }}</span><span class="cpp-list__go">{{ text("cheat.openEntry") }}</span>
                </button>
            </div>
        </template>

        <template v-else>
            <section v-if="drawn.length > 2 || (drawn.length === 2 && relations.length > 0)" class="cpp-map" data-cheat-relations>
                <h3 class="cpp-map__head"><b>{{ text("cheat.relations") }}</b><span class="cpp-map__count">{{ text("cheat.peopleCount", {count: drawn.length}) }}</span><button v-if="props.wholeBook || props.data.main.length > 0" type="button" class="cpp-map__full nb-ui-focus-ring" data-cheat-whole-book :aria-pressed="props.wholeBook" @click="emit('update:wholeBook', !props.wholeBook)">{{ text(props.wholeBook ? "cheat.onlyChapter" : "cheat.wholeBook") }}</button></h3>
                <div v-if="drawn.length > 2" class="cpp-map__draw"><RelationMap :people="drawn.map(personOf)" :relations="relations" :person="props.actor" :pair="pair" @person="(id) => emit('update:actor', props.actor === id ? null : id)" @pair="togglePair" /></div>
                <ul v-else class="cpp-map__lines" data-cheat-relation-lines>
                    <li v-for="item in relations" :key="`${item.from}>${item.to}`"><span>{{ relationLine(item) }}</span><span v-if="item.conflict && (item.address ?? item.attitude ?? item.relation) !== null" class="cpp-clash">{{ text("cheat.clash") }}</span></li>
                </ul>
                <Transition name="nb-ui-expand">
                    <div v-if="pair !== null" class="nb-ui-expand"><div>
                        <div class="cpp-pair" data-cheat-pair>
                            <p class="cpp-pair__head"><span>{{ text("cheat.pair", {a: personOf(pair.a).name, b: personOf(pair.b).name}) }}</span><span v-if="pairRelations.some((item) => item.conflict)" class="cpp-clash">{{ text("cheat.clash") }}</span><button type="button" class="nb-ui-focus-ring" :aria-label="text('cheat.close')" :title="text('cheat.close')" @click="pair = null"><span class="i-lucide-x" aria-hidden="true" /></button></p>
                            <p v-for="item in pairRelations" :key="`${item.from}>${item.to}`" class="cpp-pair__line"><b>{{ personOf(item.from).name }} → {{ personOf(item.to).name }}</b>{{ [item.address === null ? null : text("cheat.calls", {address: item.address}), item.relation, item.attitude, item.note].filter((part) => part !== null).join(text("fmt.dot")) }}</p>
                        </div>
                    </div></div>
                </Transition>
            </section>

            <template v-if="matrix.rows.length > 0">
                <h3 class="cp-head"><span>{{ text("cheat.whoKnows") }}</span><span class="cp-head__count">{{ matrix.rows.length + matrix.more }}</span><span class="cpp-when" data-cheat-knowing-when>{{ text("cheat.asOfStart") }}</span></h3>
                <div class="cpp-matrix">
                    <table :aria-label="text('cheat.whoKnows')" data-cheat-matrix>
                        <thead><tr><th scope="col">{{ text("cheat.secret") }}</th><th scope="col">{{ text("cheat.reader") }}</th><th v-for="id in columns" :key="id" scope="col" class="cpp-matrix__who" :style="hueOf(id)" :title="personOf(id).name" :aria-label="personOf(id).name">{{ personOf(id).seal }}</th></tr></thead>
                        <tbody>
                            <template v-for="row in matrix.rows" :key="row.point">
                                <tr class="cpp-matrix__row" :data-cheat-secret="row.point" :data-redline="row.redline ? '' : undefined" @click="opened = opened === row.point ? null : row.point">
                                    <td><button type="button" class="cpp-matrix__name nb-ui-focus-ring" :aria-expanded="opened === row.point" @click.stop="opened = opened === row.point ? null : row.point"><span v-if="row.topSecret || row.redline" class="i-lucide-lock" role="img" :aria-label="text(row.redline ? 'cheat.stageRedline' : 'secrecy.topSecret')" :title="text(row.redline ? 'cheat.stageRedline' : 'secrecy.topSecret')" />{{ row.name }}</button></td>
                                    <td v-for="cell in [{person: '', degree: row.reader}, ...row.cells]" :key="cell.person"><span class="cpp-dot" role="img" :data-degree="cell.degree" :aria-label="text(DEGREE[cell.degree])" :title="text(DEGREE[cell.degree])" /></td>
                                </tr>
                                <tr v-if="opened === row.point" class="cpp-matrix__more"><td :colspan="2 + columns.length">
                                    <p v-for="cell in row.cells.filter((item) => item.belief !== null)" :key="cell.person" class="cpp-belief" data-cheat-belief>{{ text("cheat.believes", {name: personOf(cell.person).name, belief: cell.belief!}) }}</p>
                                    <button type="button" class="cpp-matrix__open nb-ui-focus-ring" @click="emit('open-entry', row.point)">{{ text("cheat.openEntry") }}</button>
                                </td></tr>
                            </template>
                        </tbody>
                    </table>
                    <p v-if="matrix.more > 0" class="cpp-matrix__rest" data-cheat-matrix-more>{{ text("cheat.moreSecrets", {count: matrix.more}) }}</p>
                    <p class="cpp-legend"><span v-for="degree in LEGEND" :key="degree"><i class="cpp-dot" :data-degree="degree" aria-hidden="true" />{{ text(DEGREE[degree]) }}</span></p>
                </div>
            </template>

            <div class="cpp-actors" role="group" :aria-label="text('hub.actor.label')">
                <button type="button" class="cpp-actor nb-ui-focus-ring" :aria-pressed="props.actor === null" data-cheat-actor="" @click="emit('update:actor', null)">{{ text("cheat.presentCount", {count: props.present.length}) }}</button>
                <button v-for="id in props.present" :key="id" type="button" class="cpp-actor nb-ui-focus-ring" :style="hueOf(id)" :aria-pressed="props.actor === id" :data-cheat-actor="id" @click="emit('update:actor', id)"><i aria-hidden="true" />{{ personOf(id).name }}</button>
                <DropdownMenu root-class="cpp-actors__more" :items="actorItems" align="end" @select="pick">
                    <button type="button" class="cpp-actor nb-ui-focus-ring" data-cheat-actor-menu>{{ elsewhere ?? text("cheat.everyoneElse") }}<span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                </DropdownMenu>
            </div>

            <section v-for="card in cards" :key="card.id" class="cpp-card" :data-cheat-person-card="card.id">
                <h4 class="cpp-card__head"><span class="cp-seal cpp-card__seal" :style="hueOf(card.id)" aria-hidden="true">{{ personOf(card.id).seal }}</span><b>{{ personOf(card.id).name }}</b><button type="button" class="cpp-card__go nb-ui-focus-ring" @click="emit('open-entry', card.id)"><span class="i-lucide-external-link" aria-hidden="true" />{{ text("cheat.openEntry") }}</button></h4>
                <ul v-if="card.goals.length > 0" class="cpp-goals">
                    <li v-for="goal in card.goals" :key="goal.id" :data-blocked="goal.blocked ? '' : undefined" data-cheat-goal><i aria-hidden="true" /><span class="cpp-goals__name">{{ goal.name }}</span><span class="cpp-goals__tag" :data-clash="goal.conflictWith === null ? undefined : ''">{{ goal.conflictWith === null ? text(goal.blocked ? "cheat.goalBlocked" : "cheat.goalActive") : text("cheat.clashWith", {name: goal.conflictWith}) }}</span></li>
                </ul>
                <p v-else class="cp-none">{{ text("cheat.noGoals") }}</p>
                <p v-for="mistake in card.mistakes" :key="mistake.point" class="cpp-belief" data-cheat-misbelief>{{ text("cheat.mistaken", {belief: mistake.belief}) }}</p>
                <button v-if="props.itemsOf(card.id) > 0" type="button" class="cpp-card__items nb-ui-focus-ring" data-cheat-his-items @click="emit('show-items', card.id)">{{ text("cheat.hisItems", {count: props.itemsOf(card.id)}) }}<span class="i-lucide-arrow-right" aria-hidden="true" /></button>
            </section>
        </template>
    </div>
</template>

<style scoped>
.cpp-wait {
    margin: 8px 4px;
}

.cpp-map,
.cpp-matrix,
.cpp-list {
    margin-bottom: 10px;
    border-radius: 12px;
    background: var(--bg-panel);
    overflow: hidden;
}

.cpp-map {
    box-shadow: var(--cp-paper);
}

.cpp-matrix,
.cpp-list {
    box-shadow: var(--cp-card);
}

.cpp-map__head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 8px 10px 4px 12px;
    font-size: 12px;
    font-weight: 400;
    line-height: 1.5;
}

.cpp-map__head b {
    font-weight: 600;
}

.cpp-map__count {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.cpp-map__full {
    display: inline-flex;
    height: 24px;
    align-items: center;
    margin-inline-start: auto;
    padding: 0 7px;
    border-radius: 6px;
    color: var(--accent-text);
    font-size: 11.5px;
    white-space: nowrap;
}

.cpp-map__full:hover {
    background: var(--accent-bg);
}

.cpp-map__draw {
    padding: 2px 6px 6px;
}

.cpp-map__lines {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin: 0;
    padding: 3px 12px 11px;
    font-size: 13px;
    line-height: 1.55;
    list-style: none;
}

.cpp-clash {
    color: var(--status-warning);
    font-weight: 500;
}

.cpp-map__lines .cpp-clash {
    margin-inline-start: 6px;
    font-size: 11.5px;
}

.cpp-pair {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 10px 9px;
    padding: 8px 10px;
    border-radius: 9px;
    background: var(--bg-subtle);
    font-size: 12px;
    line-height: 1.55;
}

.cpp-pair__head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
}

.cpp-pair__head button {
    display: grid;
    width: 20px;
    height: 20px;
    place-items: center;
    margin-inline-start: auto;
    border-radius: 5px;
    color: var(--text-muted);
}

.cpp-pair__head button:hover {
    background: var(--cp-wash-2);
}

.cpp-pair__line {
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.cpp-pair__line b {
    margin-inline-end: 6px;
    font-weight: 600;
}

.cpp-when {
    margin-inline-start: auto;
    font-size: 11px;
    font-weight: 400;
}

.cpp-matrix table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
}

.cpp-matrix th {
    padding: 6px 4px 5px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 500;
    text-align: center;
}

.cpp-matrix th.cpp-matrix__who {
    color: color-mix(in oklab, var(--cp-person) 72%, var(--text-main));
}

.cpp-matrix td {
    padding: 6px 4px;
    border-top: 1px solid var(--cp-line);
    text-align: center;
    vertical-align: middle;
}

.cpp-matrix :is(th, td):first-child {
    padding-inline-start: 12px;
    text-align: start;
}

.cpp-matrix__row {
    cursor: pointer;
}

.cpp-matrix__row:hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.cpp-matrix__name {
    border-radius: 4px;
    color: var(--text-main);
    font-weight: 500;
    line-height: 1.5;
    overflow-wrap: anywhere;
    text-align: start;
}

.cpp-matrix__name > .i-lucide-lock {
    display: inline-block;
    width: 11.5px;
    height: 11.5px;
    margin-inline-end: 4px;
    color: var(--status-warning);
    vertical-align: -2px;
}

.cpp-matrix tr.cpp-matrix__more td {
    padding: 0 12px 7px;
    border-top: 0;
}

.cpp-matrix__open {
    padding: 1px 5px;
    border-radius: 5px;
    color: var(--accent-text);
    font-size: 11.5px;
}

.cpp-matrix__open:hover {
    background: var(--accent-bg);
}

.cpp-matrix__rest {
    padding: 5px 12px;
    border-top: 1px solid var(--cp-line);
    color: var(--text-muted);
    font-size: 11.5px;
}

/* 程度的记号：满圆知道、半圆怀疑、不等号误信、斜杠忘了、空圆不知道。 */
.cpp-dot {
    position: relative;
    display: inline-block;
    width: 10px;
    height: 10px;
    border: 1.5px solid var(--status-warning);
    border-radius: 50%;
    vertical-align: -1px;
}

.cpp-dot[data-degree="knows"] {
    border-color: var(--status-success);
    background: var(--status-success);
}

.cpp-dot[data-degree="suspects"] {
    border-color: var(--accent-main);
    background: linear-gradient(90deg, var(--accent-main) 50%, transparent 50%);
}

.cpp-dot[data-degree="misbelieves"] {
    background: linear-gradient(var(--status-warning), var(--status-warning)) 50% 2px / 5px 1.2px no-repeat, linear-gradient(var(--status-warning), var(--status-warning)) 50% 4.4px / 5px 1.2px no-repeat, color-mix(in srgb, var(--status-warning) 16%, transparent);
}

.cpp-dot:is([data-degree="misbelieves"], [data-degree="forgot"])::after {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 1.2px;
    height: 7px;
    background: var(--status-warning);
    content: "";
    transform: translate(-50%, -50%) rotate(25deg);
}

.cpp-dot[data-degree="forgot"] {
    border-color: var(--text-muted);
}

.cpp-dot[data-degree="forgot"]::after {
    height: 10px;
    background: var(--text-muted);
    transform: translate(-50%, -50%) rotate(45deg);
}

.cpp-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    padding: 6px 12px;
    border-top: 1px solid var(--cp-line);
    color: var(--text-muted);
    font-size: 11px;
}

.cpp-legend span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    line-height: 14px;
}

/* 图例与表里的点同大，左右各让一点，几项之间的疏密照定稿。 */
.cpp-legend .cpp-dot {
    margin-inline: 1.5px;
}

.cpp-actors {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-bottom: 8px;
}

.cpp-actors :deep(.cpp-actors__more) {
    margin-inline-start: auto;
}

.cpp-actor {
    display: inline-flex;
    max-width: 100%;
    height: 25px;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--text-secondary);
    font-size: 12px;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cpp-actor:hover {
    background: var(--cp-hover);
    color: var(--text-main);
}

.cpp-actor[aria-pressed="true"] {
    background: var(--bg-panel);
    box-shadow: var(--cp-card);
    color: var(--text-main);
    text-shadow: 0.25px 0 0 currentcolor;
}

.cpp-actor i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--cp-person);
}

.cpp-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--bg-panel);
    box-shadow: var(--cp-card);
}

.cpp-card__head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
}

.cpp-card__seal {
    width: 24px;
    height: 24px;
    font: 600 12px/1 var(--cp-serif);
}

.cpp-card__head b {
    min-width: 0;
    font: 600 15px/1.3 var(--cp-serif);
}

.cpp-card__go {
    display: inline-flex;
    height: 24px;
    flex: none;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 400;
}

.cpp-card__go:hover {
    background: var(--accent-bg);
}

.cpp-card__go [class^="i-"] {
    width: 11.5px;
    height: 11.5px;
}

.cpp-goals {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.cpp-goals li {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 5px 8px;
    border-radius: 8px;
    background: var(--bg-subtle);
    font-size: 12.5px;
    line-height: 1.4;
}

.cpp-goals li[data-blocked] {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
}

.cpp-goals i {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
    background: var(--accent-main);
}

.cpp-goals [data-blocked] i {
    background: var(--status-warning);
}

.cpp-goals__name {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
}

.cpp-goals__tag {
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 11px;
    white-space: nowrap;
}

.cpp-goals__tag[data-clash] {
    background: color-mix(in srgb, var(--status-warning) 14%, transparent);
    color: var(--status-warning);
    font-weight: 500;
}

.cpp-belief {
    padding: 4px 8px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--status-warning) 7%, transparent);
    color: var(--text-secondary);
    font-family: var(--font-emphasis, "KaiTi", "STKaiti", "Kaiti SC", serif);
    font-size: 12.5px;
}

.cpp-card__items {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 6px 0 0 -4px;
    padding: 2px 4px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
    font-size: 11.5px;
    cursor: pointer;
}

.cpp-card__items:hover {
    background: var(--cp-hover);
}

.cpp-card__items [class^="i-"] {
    width: 11.5px;
    height: 11.5px;
}

.cpp-matrix__more .cpp-belief {
    margin-bottom: 4px;
    text-align: start;
}

.cpp-list__note {
    padding: 8px 12px;
    border-bottom: 1px solid var(--cp-line);
    color: var(--text-muted);
    font-size: 12px;
}

.cpp-list__note:last-child {
    border-bottom: 0;
}

.cpp-list__row {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    text-align: start;
    transition: background-color var(--motion-fast);
}

.cpp-list__row + .cpp-list__row {
    border-top: 1px solid var(--cp-line);
}

.cpp-list__row:hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.cpp-list__seal {
    width: 22px;
    height: 22px;
    font: 600 11px/1 var(--cp-serif);
}

.cpp-list__name {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
}

.cpp-list__aim {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cpp-list__go {
    flex: none;
    color: var(--accent-text);
    font-size: 11.5px;
}
</style>
