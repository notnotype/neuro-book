<script setup lang="ts">
/** “本章剧情”的“人物”页（同名 .md）：在场的人之间的关系、谁知道什么、每人此刻的目标与信错的事。时刻是这一章开头。 */
import {computed, inject, ref, useTemplateRef, watch} from "vue";

import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {CARD_FRAME, NO_FRAME} from "../../beats/card-frame";
import {knowingMatrix, MATRIX_PEOPLE_MAX, personCard, relationsAmong, UNKNOWN_TINT} from "../../beats/chapter-people";
import type {CardGoalStatus, MatrixDegree, PlotPerson} from "../../beats/chapter-people";
import type {PeopleReads, ReadPhase} from "../../beats/chapter-plot-reads";
import {ROW_MOTION, useHeightFollow} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import ChapterCard from "./ChapterCard.vue";
import ChapterCardAway from "./ChapterCardAway.vue";
import RelationMap from "./RelationMap.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterPeoplePane"});

type PeopleCard = "relations" | "knowing" | "present";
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
    /** 单独摆着的那一扇里只画这一张。 */
    only?: PeopleCard | null;
}>(), {secret: null, itemsOf: () => 0, only: null});
const emit = defineEmits<{"update:actor": [id: string | null]; "update:wholeBook": [on: boolean]; "open-entry": [id: string]; "show-items": [person: string]}>();

const text = usePlotText();
/** 分屏时写在最上面那张的头上；有 `ChapterCard` 的由它画，这里只管没有的那两张空卡。 */
const {chapter: chapterName} = inject(CARD_FRAME, NO_FRAME);
const {places} = inject(CARD_FRAME, NO_FRAME);
/** 单独摆着的几张：面板里各留一行。 */
const away = computed(() => (places === null ? [] : (["relations", "knowing", "present"] as const).filter((card) => places.available && places.floating(card))));
/** 这张卡画不画：面板里有东西可看、或它在外面时；单独摆着的那一扇总画自己。 */
const shows = (card: PeopleCard, has: boolean): boolean => (props.only === null ? has || away.value.includes(card) : props.only === card);
const DEGREE = {knows: "cheat.degree.knows", suspects: "cheat.degree.suspects", unaware: "cheat.degree.unaware", misbelieves: "cheat.degree.misbelieves", forgot: "cheat.degree.forgot"} as const satisfies Readonly<Record<MatrixDegree, string>>;
const GOAL = {active: "cheat.goalActive", blocked: "cheat.goalBlocked", achieved: "cheat.goalAchieved"} as const satisfies Readonly<Record<CardGoalStatus, string>>;
const LEGEND = ["knows", "suspects", "unaware", "misbelieves", "forgot"] as const;

/** 名册里没有的人（刚删掉、还没读到）照样画得出来，只是没有自己的颜色。 */
const personOf = (id: string): PlotPerson => props.people.get(id) ?? {id, name: props.data?.secrets.names[id]?.name ?? id, seal: (props.data?.secrets.names[id]?.name ?? id).slice(-1), tint: UNKNOWN_TINT, hue: null};
const hueOf = (id: string): Record<string, string> => {
    const person = personOf(id);
    return {"--cp-person": person.hue ?? `var(--cp-tint-${String(person.tint)})`};
};
const readOf = computed(() => new Map((props.data?.reads ?? []).map((read) => [read.id, read])));

// ── 关系 ──

const drawn = computed<readonly string[]>((before) => {
    const ids = props.wholeBook ? (props.data?.main ?? []) : props.present;
    const read = ids.filter((id) => readOf.value.has(id));
    // 点了“看全书”、那些人还在读：先留着手头这张图，不先画一半再换一次。
    return before !== undefined && before.length > 0 && props.wholeBook && read.length < ids.length ? before : read;
});
const relations = computed(() => relationsAmong(drawn.value.map((id) => readOf.value.get(id)!)));
const pair = ref<{readonly a: string; readonly b: string} | null>(null);
const pairRelations = computed(() => (pair.value === null ? [] : relations.value.filter((item) => (item.from === pair.value!.a && item.to === pair.value!.b) || (item.from === pair.value!.b && item.to === pair.value!.a))));
watch([drawn, () => props.actor], () => (pair.value = null));
function togglePair(a: string, b: string): void {
    const same = pair.value !== null && [pair.value.a, pair.value.b].sort().join() === [a, b].sort().join();
    emit("update:actor", null);
    pair.value = same ? null : {a, b};
}

// ── 谁知道什么 ──

const wanted = computed(() => (props.actor !== null ? [props.actor] : props.present.slice(0, MATRIX_PEOPLE_MAX)));
/** 换成看另一个人、他的还没读到时留着手头的表：没读的人画成“不知道”就错了。 */
const matrix = computed<ReturnType<typeof knowingMatrix> & {readonly columns: readonly string[]}>((before) => {
    const {data} = props;
    if (data === null) return {rows: [], more: 0, columns: []};
    if (before !== undefined && props.phase === "ready" && !wanted.value.every((id) => data.columns.includes(id))) return before;
    return {...knowingMatrix(data.secrets, wanted.value), columns: wanted.value};
});
const columns = computed(() => matrix.value.columns);
const opened = ref<string | null>(null);
watch(() => props.secret, (point) => {
    if (point !== null) opened.value = point;
}, {immediate: true});

// ── 人物卡 ──

const cards = computed<readonly ReturnType<typeof personCard>[]>((before) => {
    const ids = props.actor !== null ? [props.actor] : props.present;
    if (before !== undefined && before.length > 0 && ids.length > 0 && !ids.some((id) => readOf.value.has(id))) return before;
    return ids.flatMap((id) => {
        const read = readOf.value.get(id);
        return read === undefined ? [] : [personCard(read, (other) => props.people.get(other)?.name ?? null)];
    });
});

/** 单独摆着时没东西可画：还在读、读不出来，或真的没有。 */
const blank = (none: "cheat.relationsNone" | "cheat.knowingNone" | "cheat.noPresent"): string => text(props.data !== null ? none : props.phase === "failed" ? "cheat.readFailed" : "page.loading");

// ── 换一批人时：图与表各自在原处淡过去，卡的高跟着走 ──

const drawnKey = computed(() => drawn.value.join("\n"));
const columnsKey = computed(() => columns.value.join("\n"));
const mapInner = useTemplateRef<HTMLElement>("mapInner");
const matrixInner = useTemplateRef<HTMLElement>("matrixInner");
useHeightFollow(drawnKey, () => mapInner.value);
useHeightFollow(columnsKey, () => matrixInner.value);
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
    <div class="cpp cp-stack cp-scope" :data-only="props.only ?? undefined" data-cheat-people>
        <p v-if="props.only === null && props.data === null && props.phase === 'failed'" class="cp-none cpp-wait" role="status">{{ text("cheat.readFailed") }}</p>
        <div v-else-if="props.only === null && props.data === null" class="cp-wait cp-stack" role="status" aria-busy="true"><span class="sr-only">{{ text("page.loading") }}</span><div class="cp-card" aria-hidden="true" /><div class="cp-card" aria-hidden="true" /></div>

        <!-- 一个在场的都没有：不画图，列全书主要人物；连主要人物都没有时只有一句话 -->
        <template v-else-if="props.only === null && props.data !== null && props.present.length === 0 && props.actor === null">
            <section v-if="props.data.main.length === 0" class="cp-card" data-cheat-no-present>
                <h3 class="cp-head"><span>{{ text("cheat.peopleEmptyTitle") }}</span><span v-if="chapterName?.() != null" class="cp-head__chapter" :title="chapterName() ?? undefined" data-cheat-card-chapter>{{ chapterName() }}</span></h3>
                <p class="cp-blank">{{ text("cheat.peopleEmpty") }}</p>
            </section>
            <div v-else class="cpp-list cp-card">
                <h3 class="cp-head"><span>{{ text("cheat.mainPeople") }}</span><span class="cp-head__count">{{ props.data.main.length }}</span><span v-if="chapterName?.() != null" class="cp-head__chapter" :title="chapterName() ?? undefined" data-cheat-card-chapter>{{ chapterName() }}</span></h3>
                <p class="cpp-list__note" data-cheat-no-present>{{ text("cheat.noPresent") }}</p>
                <button v-for="id in props.data.main" :key="id" type="button" class="cpp-list__row nb-ui-focus-ring-inset" :data-cheat-main-person="id" @click="emit('open-entry', id)">
                    <span class="cp-seal cpp-list__seal" :style="hueOf(id)" aria-hidden="true">{{ personOf(id).seal }}</span><span class="cpp-list__name">{{ personOf(id).name }}</span><span class="cpp-list__aim">{{ props.data.aims.get(id) ?? "" }}</span><span class="cpp-list__go">{{ text("cheat.openEntry") }}</span>
                </button>
            </div>
            <ChapterCardAway v-for="card in away" :key="card" :card="card" />
        </template>

        <template v-else>
            <ChapterCard v-if="shows('relations', drawn.length > 1)" card="relations" class="cpp-map" data-cheat-relations>
                <template #head><span>{{ text("cheat.relations") }}</span><span v-if="drawn.length > 1" class="cp-head__count">{{ text("cheat.peopleCount", {count: drawn.length}) }}</span><button v-if="props.data !== null && (props.wholeBook || props.data.main.length > 0)" type="button" class="cp-head__act cp-hit nb-ui-focus-ring" data-cheat-whole-book :aria-pressed="props.wholeBook" @click="emit('update:wholeBook', !props.wholeBook)">{{ text(props.wholeBook ? "cheat.onlyChapter" : "cheat.wholeBook") }}</button></template>
                <p v-if="drawn.length < 2" class="cp-blank" role="status">{{ blank("cheat.relationsNone") }}</p>
                <div v-else class="cpp-map__draw"><div ref="mapInner" class="cpp-swap"><Transition name="cp-swap"><div :key="drawnKey" class="cpp-map__sheet"><RelationMap :people="drawn.map(personOf)" :relations="relations" :person="props.actor" :pair="pair" @person="(id) => emit('update:actor', props.actor === id ? null : id)" @pair="togglePair" /></div></Transition></div></div>
                <Transition name="nb-ui-expand">
                    <div v-if="pair !== null" class="nb-ui-expand"><div>
                        <div class="cpp-pair" data-cheat-pair>
                            <p class="cpp-pair__head"><span>{{ text("cheat.pair", {a: personOf(pair.a).name, b: personOf(pair.b).name}) }}</span><span v-if="pairRelations.some((item) => item.conflict)" class="cpp-clash">{{ text("cheat.clash") }}</span><button type="button" class="cp-hit nb-ui-focus-ring" :aria-label="text('cheat.close')" :title="text('cheat.close')" @click="pair = null"><span class="i-lucide-x" aria-hidden="true" /></button></p>
                            <p v-for="item in pairRelations" :key="`${item.from}>${item.to}`" class="cpp-pair__line"><b>{{ personOf(item.from).name }} → {{ personOf(item.to).name }}</b>{{ [item.address === null ? null : text("cheat.calls", {address: item.address}), item.relation, item.attitude, item.note].filter((part) => part !== null).join(text("fmt.dot")) }}</p>
                        </div>
                    </div></div>
                </Transition>
            </ChapterCard>

            <ChapterCard v-if="shows('knowing', matrix.rows.length > 0)" card="knowing" class="cpp-matrix">
                <template #head><span>{{ text("cheat.whoKnows") }}</span><span v-if="matrix.rows.length > 0" class="cp-head__count">{{ matrix.rows.length + matrix.more }}</span><span class="cpp-when" data-cheat-knowing-when>{{ text("cheat.asOfStart") }}</span></template>
                <p v-if="matrix.rows.length === 0" class="cp-blank" role="status">{{ blank("cheat.knowingNone") }}</p>
                <template v-else>
                <div><div ref="matrixInner" class="cpp-swap">
                    <Transition name="cp-swap"><table :key="columnsKey" :aria-label="text('cheat.whoKnows')" data-cheat-matrix>
                        <thead><tr><th scope="col">{{ text("cheat.secret") }}</th><th scope="col">{{ text("cheat.reader") }}</th><th v-for="id in columns" :key="id" scope="col" class="cpp-matrix__who" :style="hueOf(id)" :title="personOf(id).name" :aria-label="personOf(id).name">{{ personOf(id).seal }}</th></tr></thead>
                        <tbody>
                            <template v-for="row in matrix.rows" :key="row.point">
                                <tr class="cpp-matrix__row" :data-cheat-secret="row.point" :data-redline="row.redline ? '' : undefined" @click="opened = opened === row.point ? null : row.point">
                                    <td><button type="button" class="cpp-matrix__name nb-ui-focus-ring" :aria-expanded="opened === row.point" @click.stop="opened = opened === row.point ? null : row.point"><span v-if="row.topSecret || row.redline" class="i-lucide-lock" role="img" :aria-label="text(row.redline ? 'cheat.stageRedline' : 'secrecy.topSecret')" :title="text(row.redline ? 'cheat.stageRedline' : 'secrecy.topSecret')" />{{ row.name }}</button></td>
                                    <td v-for="cell in [{person: '', degree: row.reader}, ...row.cells]" :key="cell.person"><span class="cpp-dot" role="img" :data-degree="cell.degree" :aria-label="text(DEGREE[cell.degree])" :title="text(DEGREE[cell.degree])" /></td>
                                </tr>
                                <tr class="cpp-matrix__more" :aria-hidden="opened === row.point ? undefined : true"><td :colspan="2 + columns.length"><Transition name="nb-ui-expand"><div v-if="opened === row.point" class="nb-ui-expand"><div><div class="cpp-matrix__detail">
                                    <p v-for="cell in row.cells.filter((item) => item.belief !== null)" :key="cell.person" class="cpp-belief" data-cheat-belief>{{ text("cheat.believes", {name: personOf(cell.person).name, belief: cell.belief!}) }}</p>
                                    <button type="button" class="cpp-matrix__open nb-ui-focus-ring" @click="emit('open-entry', row.point)">{{ text("cheat.openEntry") }}</button>
                                </div></div></div></Transition></td></tr>
                            </template>
                        </tbody>
                    </table></Transition>
                    <p v-if="matrix.more > 0" class="cpp-matrix__rest" data-cheat-matrix-more>{{ text("cheat.moreSecrets", {count: matrix.more}) }}</p>
                </div></div>
                <!-- 图例在换的那一格外面：表变高变矮时它跟着卡的底边走，不被裁住。 -->
                <p class="cpp-legend"><span v-for="degree in LEGEND" :key="degree"><i class="cpp-dot" :data-degree="degree" aria-hidden="true" />{{ text(DEGREE[degree]) }}</span></p>
                </template>
            </ChapterCard>

            <ChapterCard v-if="shows('present', true)" card="present" data-cheat-people-cards>
                <template #head><span>{{ text(elsewhere === null ? "cheat.peoplePresent" : "cheat.tabPeople") }}</span><span v-if="elsewhere === null && props.present.length > 0" class="cp-head__count">{{ props.present.length }}</span>
                    <DropdownMenu root-class="cpp-pick" :items="actorItems" align="end" @select="pick">
                        <button type="button" class="cp-head__act cp-hit cpp-pick__on nb-ui-focus-ring" :aria-label="text('hub.actor.label')" data-cheat-actor-menu>{{ props.actor === null ? text("cheat.everyoneElse") : personOf(props.actor).name }}<span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                    </DropdownMenu>
                </template>
                <p v-if="cards.length === 0" class="cp-blank" role="status">{{ blank("cheat.noPresent") }}</p>
                <div class="cpp-cards"><TransitionGroup :css="false" v-bind="ROW_MOTION">
                    <section v-for="card in cards" :key="card.id" class="cpp-card" :data-cheat-person-card="card.id">
                        <h4 class="cpp-card__head"><span class="cp-seal cpp-card__seal" :style="hueOf(card.id)" aria-hidden="true">{{ personOf(card.id).seal }}</span><b>{{ personOf(card.id).name }}</b><button type="button" class="cpp-card__go cp-hit nb-ui-focus-ring" @click="emit('open-entry', card.id)">{{ text("cheat.openEntry") }}</button></h4>
                        <ul v-if="card.goals.length > 0" class="cpp-goals">
                            <li v-for="goal in card.goals" :key="goal.id" :data-status="goal.conflictWith === null ? goal.status : 'blocked'" data-cheat-goal><i aria-hidden="true" /><span class="cpp-goals__name">{{ goal.name }}</span><span class="cpp-goals__tag" :data-clash="goal.conflictWith === null ? undefined : ''">{{ goal.conflictWith === null ? text(GOAL[goal.status]) : text("cheat.clashWith", {name: goal.conflictWith}) }}</span></li>
                        </ul>
                        <p v-else class="cp-none">{{ text("cheat.noGoals") }}</p>
                        <p v-for="mistake in card.mistakes" :key="mistake.point" class="cpp-belief" data-cheat-misbelief>{{ text("cheat.mistaken", {belief: mistake.belief}) }}</p>
                        <button v-if="props.itemsOf(card.id) > 0" type="button" class="cpp-card__items cp-hit nb-ui-focus-ring" data-cheat-his-items @click="emit('show-items', card.id)">{{ text("cheat.hisItems", {count: props.itemsOf(card.id)}) }}<span class="i-lucide-arrow-right" aria-hidden="true" /></button>
                    </section>
                </TransitionGroup></div>
            </ChapterCard>
        </template>
    </div>
</template>

<style scoped>
.cpp[data-only] {
    height: 100%;
}

.cpp-wait {
    margin: 8px 4px;
}

.cpp-map,
.cpp-matrix,
.cpp-list {
    overflow: hidden;
}

/* 换人时旧的浮着淡出：图和表各在自己这一格里，不跟着整页挪。 */
.cpp-swap {
    --cp-dx: 0;
    --cp-dy: 0;
    --cp-scrolled: 0;
    position: relative;
}

.cpp-map__draw {
    padding: 2px 6px 6px;
}

.cpp-clash {
    color: var(--status-warning);
    font-weight: 500;
}

.cpp-pair {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 8px 8px;
    padding: 8px 6px;
    padding-inline-start: 10px;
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
    min-width: 0;
    flex: 0 1 auto;
    margin-inline: auto 6px;
    color: var(--text-muted);
    font: 400 11.5px/1 var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

.cpp-matrix :is(th, td):last-child {
    padding-inline-end: 10px;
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
    padding: 0;
    border-top: 0;
}

.cpp-matrix__detail {
    padding: 0 12px 7px;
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

/* 程度的记号：满圆知道、半圆怀疑、叉误信、斜杠忘了、空圆不知道。 */
.cpp-dot {
    position: relative;
    display: inline-block;
    width: 10px;
    height: 10px;
    border: 1.5px solid color-mix(in srgb, var(--text-main) 32%, transparent);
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
    border-color: var(--status-warning);
}

.cpp-dot[data-degree="misbelieves"]::before,
.cpp-dot:is([data-degree="misbelieves"], [data-degree="forgot"])::after {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 1.3px;
    height: 6.5px;
    background: var(--status-warning);
    content: "";
    transform: translate(-50%, -50%) rotate(45deg);
}

.cpp-dot[data-degree="misbelieves"]::before {
    transform: translate(-50%, -50%) rotate(-45deg);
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
    padding: 7px 12px 8px;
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

.cpp :deep(.cpp-pick) {
    margin-inline-start: auto;
}

.cpp-pick__on {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}

.cpp-pick__on > span {
    width: 11px;
    height: 11px;
}

.cpp-cards {
    padding: 0 12px 10px;
}

.cpp-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-block: 8px;
}

.cpp-card:first-child {
    padding-top: 2px;
}

.cpp-card + .cpp-card {
    border-top: 1px solid var(--cp-line);
}

.cpp-card__head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
}

.cpp-card__seal {
    width: 22px;
    height: 22px;
    font: 600 11.5px/1 var(--cp-serif);
}

.cpp-card__head b {
    min-width: 0;
    font: 600 14.5px/1.2 var(--cp-serif);
}

.cpp-card__go {
    flex: none;
    margin-inline-start: auto;
    padding: 2px 6px;
    border-radius: 6px;
    color: var(--accent-text);
    font-size: 11.5px;
}

.cpp-card__go:hover {
    background: var(--accent-bg);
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
    font-size: 12px;
    line-height: 1.5;
}

.cpp-goals li[data-status="blocked"] {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
}

.cpp-goals li[data-status="achieved"] {
    opacity: 0.65;
}

.cpp-goals i {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
    background: var(--accent-main);
}

.cpp-goals [data-status="blocked"] i {
    background: var(--status-warning);
}

.cpp-goals [data-status="achieved"] i {
    background: var(--status-success);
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
    font-size: 10.5px;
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
    width: max-content;
    padding: 1px 0;
    border-radius: 4px;
    color: var(--accent-text);
    font-size: 12px;
}

.cpp-card__items:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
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
    padding: 2px 12px 9px;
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
