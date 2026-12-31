<script setup lang="ts">
/** 人物关系图（同名 .md）：谁怎么叫谁、什么态度，目标相撞的标出来。点一个人只看他，点一条线写全两边。 */
import {computed} from "vue";

import {mapLayout, MAP_WIDTH, shortAttitude} from "../../beats/chapter-people";
import type {MapSpot, PlotPerson, Relation} from "../../beats/chapter-people";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "RelationMap"});

const props = defineProps<{
    people: readonly PlotPerson[];
    relations: readonly Relation[];
    /** 只看这个人。 */
    person: string | null;
    /** 写全了的那一对。 */
    pair: {readonly a: string; readonly b: string} | null;
}>();
const emit = defineEmits<{person: [id: string]; pair: [a: string, b: string]}>();

const text = usePlotText();
const layout = computed(() => mapLayout(props.people.map((item) => item.id), props.relations));
/** 四个人以上时线上的字只在选中、相撞时写：全写出来就叠在一起。 */
const few = computed(() => props.people.length <= 3);

/** 字的宽度估出来就够用：标签底框比字宽一点，不用等画好再量。 */
function pillWidth(label: string): number {
    const size = 10.2;
    let width = 0;
    for (const char of label) width += size * (/[·\s]/u.test(char) ? 0.48 : /[「」“”]/u.test(char) ? 0.68 : /[\u0020-\u007e]/u.test(char) ? 0.58 : 1.02);
    return Math.max(40, Math.ceil(width + 13));
}
function labelOf(relation: Relation): string {
    const address = relation.address === null ? null : text("cheat.calls", {address: relation.address});
    const attitude = shortAttitude(relation.attitude);
    if (few.value) return [address, attitude].filter((part) => part !== null).join(text("fmt.dot")) || (relation.relation ?? "") || (relation.conflict ? text("cheat.clash") : "");
    return address ?? shortAttitude(relation.relation) ?? (relation.conflict ? text("cheat.clash") : "");
}

const edges = computed(() => {
    const {spots, radius} = layout.value;
    const count = props.people.length;
    return props.relations.flatMap((relation) => {
        const [from, to] = [spots.get(relation.from), spots.get(relation.to)];
        if (from === undefined || to === undefined) return [];
        const both = props.relations.some((other) => other.from === relation.to && other.to === relation.from);
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
        const [nx, ny] = [-uy, ux];
        // 两个方向都有时往两侧弯开，一个方向时略弯，看得出是一条有向的线。
        const curve = both ? (count === 2 ? 64 : count === 3 ? 48 : 34) : count === 3 ? 30 : 12;
        const start = {x: from.x + ux * (radius + 3), y: from.y + uy * (radius + 3)};
        const end = {x: to.x - ux * (radius + 6), y: to.y - uy * (radius + 6)};
        const bend = {x: (start.x + end.x) / 2 + nx * curve, y: (start.y + end.y) / 2 + ny * curve};
        const tip = Math.hypot(end.x - bend.x, end.y - bend.y) || 1;
        const [tx, ty] = [(end.x - bend.x) / tip, (end.y - bend.y) / tip];
        const label = labelOf(relation);
        const width = pillWidth(label);
        const off = count === 3 ? {x: both ? 11 : 12, y: both ? 8 : 2} : count > 3 && both ? {x: 3, y: 3} : {x: 0, y: 0};
        const n = (value: number): string => value.toFixed(1);
        const lit = props.pair !== null ? samePair(relation, props.pair.a, props.pair.b) : props.person !== null && (relation.from === props.person || relation.to === props.person);
        return [{
            key: `${relation.from}>${relation.to}`,
            relation, label, width, lit,
            dim: (props.pair !== null || props.person !== null) && !lit,
            path: `M ${n(start.x)} ${n(start.y)} Q ${n(bend.x)} ${n(bend.y)} ${n(end.x)} ${n(end.y)}`,
            arrow: `${n(end.x)},${n(end.y)} ${n(end.x - tx * 6 + ty * 3)},${n(end.y - ty * 6 - tx * 3)} ${n(end.x - tx * 6 - ty * 3)},${n(end.y - ty * 6 + tx * 3)}`,
            at: {
                x: Math.max(width / 2 + 4, Math.min(MAP_WIDTH - width / 2 - 4, start.x * 0.25 + bend.x * 0.5 + end.x * 0.25 + nx * off.x)),
                y: start.y * 0.25 + bend.y * 0.5 + end.y * 0.25 + ny * off.y,
            },
            shown: label !== "" && (few.value || lit || relation.conflict),
        }];
    });
});
const samePair = (relation: Relation, a: string, b: string): boolean => (relation.from === a && relation.to === b) || (relation.from === b && relation.to === a);
const nameOf = (id: string): string => props.people.find((item) => item.id === id)?.name ?? id;

const nodes = computed(() => props.people.map((item) => {
    const spot: MapSpot = layout.value.spots.get(item.id)!;
    const linked = props.person !== null && props.relations.some((relation) => samePair(relation, props.person!, item.id));
    const chosen = props.pair !== null ? item.id === props.pair.a || item.id === props.pair.b : props.person === item.id;
    return {...item, spot, chosen, dim: (props.pair !== null || props.person !== null) && !chosen && !linked, nameY: spot.above ? -(layout.value.radius + 6) : layout.value.radius + 13};
}));
</script>

<template>
    <svg class="rmap cp-scope" :viewBox="`0 0 ${MAP_WIDTH} ${layout.height}`" role="group" :aria-label="text('cheat.relationMap')" data-relation-map>
        <!-- 线上点得中的范围比线宽：1.5px 的线指不准。 -->
        <g v-for="edge in edges" :key="edge.key" class="rmap-edge" role="button" tabindex="0" :aria-label="text('cheat.relationBetween', {a: nameOf(edge.relation.from), b: nameOf(edge.relation.to)})" :data-clash="edge.relation.conflict ? '' : undefined" :data-lit="edge.lit ? '' : undefined" :data-dim="edge.dim ? '' : undefined" :data-relation="edge.key" @click="emit('pair', edge.relation.from, edge.relation.to)" @keydown.enter.space.prevent="emit('pair', edge.relation.from, edge.relation.to)">
            <path class="rmap-hit" :d="edge.path" />
            <path class="rmap-line" :d="edge.path" />
            <polygon :points="edge.arrow" />
            <g v-if="edge.shown" class="rmap-label" :transform="`translate(${edge.at.x.toFixed(1)},${edge.at.y.toFixed(1)})`"><rect :x="-edge.width / 2" y="-9.5" :width="edge.width" height="19" rx="6" /><text text-anchor="middle" dy="3.5">{{ edge.label }}</text></g>
        </g>
        <g v-for="node in nodes" :key="node.id" class="rmap-node" role="button" tabindex="0" :aria-label="node.name" :aria-pressed="props.person === node.id" :data-chosen="node.chosen ? '' : undefined" :data-dim="node.dim ? '' : undefined" :data-relation-person="node.id" :style="{'--cp-person': node.hue ?? `var(--cp-tint-${node.tint})`}" :transform="`translate(${node.spot.x},${node.spot.y})`" @click="emit('person', node.id)" @keydown.enter.space.prevent="emit('person', node.id)">
            <circle class="rmap-ring" :r="layout.radius + 3.5" />
            <circle class="rmap-disc" :r="layout.radius" />
            <text class="rmap-seal" text-anchor="middle" dy="4.5">{{ node.seal }}</text>
            <text class="rmap-name" text-anchor="middle" :y="node.nameY">{{ node.name }}</text>
        </g>
    </svg>
</template>

<style scoped>
.rmap {
    display: block;
    width: 100%;
    height: auto;
    user-select: none;
}

.rmap-edge,
.rmap-node {
    cursor: pointer;
    outline: 0;
    transition: opacity var(--motion-fast);
}

.rmap-edge[data-dim] {
    opacity: 0.2;
}

.rmap-node[data-dim] {
    opacity: 0.32;
}

.rmap-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 12;
}

.rmap-line {
    fill: none;
    stroke: color-mix(in srgb, var(--text-main) 26%, transparent);
    stroke-width: 1.5;
    transition: stroke var(--motion-fast), stroke-width var(--motion-fast);
}

.rmap-edge polygon {
    fill: color-mix(in srgb, var(--text-main) 45%, transparent);
}

.rmap-edge[data-clash] .rmap-line {
    stroke: color-mix(in srgb, var(--status-warning) 72%, transparent);
}

.rmap-edge[data-clash] polygon {
    fill: var(--status-warning);
}

.rmap-edge:is(:hover, :focus-visible, [data-lit]) .rmap-line {
    stroke-width: 2.2;
}

.rmap-edge:is(:focus-visible, [data-lit]) .rmap-line {
    stroke: var(--accent-main);
}

.rmap-edge[data-clash]:is(:focus-visible, [data-lit]) .rmap-line {
    stroke: var(--status-warning);
}

.rmap-label rect {
    fill: var(--bg-panel);
    stroke: color-mix(in srgb, var(--text-main) 10%, transparent);
    stroke-width: 0.8;
}

.rmap-label text {
    fill: var(--text-secondary);
    font: 500 10.2px var(--font-ui);
}

.rmap-edge[data-clash] .rmap-label rect {
    fill: color-mix(in srgb, var(--status-warning) 10%, var(--bg-panel));
    stroke: color-mix(in srgb, var(--status-warning) 32%, transparent);
}

.rmap-edge[data-clash] .rmap-label text {
    fill: var(--status-warning);
}

.rmap-edge[data-lit] .rmap-label rect {
    stroke: var(--accent-main);
    stroke-width: 1.2;
}

.rmap-ring {
    fill: none;
    stroke: transparent;
    stroke-width: 2;
    transition: stroke var(--motion-fast);
}

.rmap-node:is(:hover, :focus-visible, [data-chosen]) .rmap-ring {
    stroke: var(--accent-main);
}

.rmap-disc {
    fill: var(--cp-person);
}

.rmap-seal {
    /* 底深写白字，底浅写深字：和 `.cp-seal` 同一条。 */
    fill: oklch(from var(--cp-person) clamp(0.18, (0.7 - l) * 1000, 1) 0 0);
    font: 600 12.5px var(--cp-serif);
}

.rmap-name {
    fill: var(--text-main);
    font: 500 11px var(--font-ui);
}
</style>
