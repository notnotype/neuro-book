<script setup lang="ts">
/**
 * 点将成册（同名 .md）：人物各占一席，席与席之间一道弧。弧画在星海的画布上，席位是页面元素，所以这里量好星纹的位置交出去
 * （`bonds`）；弧中间那句关系是可改的输入框，位置用画布画弧的同一条曲线算。窄屏没有弧，关系写在后来的那位名下。
 */
import {Button, IconButton, Textarea, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {bondCurve} from "../cosmos/scene";
import type {Point, SceneBond} from "../cosmos/scene";
import {addPerson, editPerson, MAX_PEOPLE, releaseItem, removeItem, setBond, settleItemOffer} from "../draft";
import type {Opening} from "../opening";
import {useBookOpeningText} from "../text";

defineOptions({name: "CastSheet"});

const props = defineProps<{opening: Opening; narrow: boolean}>();
const emit = defineEmits<{bonds: [bonds: readonly SceneBond[]]}>();
const text = useBookOpeningText();
const root = ref<HTMLElement | null>(null);
const sky = ref<HTMLElement | null>(null);
const draft = computed(() => props.opening.draft);
const lit = ref<string | null>(null);
const marks = ref<ReadonlyMap<string, Point>>(new Map());
const COLUMNS = 3;

const nameOf = (id: string): string => {
    const name = draft.value.people.find((person) => person.id === id)?.name.trim() ?? "";
    return name === "" ? text("cast.someone") : name;
};

/** 相对席位层的位置；弧与标签都在这个坐标里。 */
function measure(): void {
    if (sky.value === null || root.value === null) return;
    const box = sky.value.getBoundingClientRect();
    const next = new Map<string, Point>();
    for (const mark of sky.value.querySelectorAll<HTMLElement>("[data-seat-mark]")) {
        const seat = mark.getBoundingClientRect();
        next.set(mark.dataset.seatMark!, {x: seat.left + seat.width / 2 - box.left, y: seat.top + seat.height / 2 - box.top});
    }
    marks.value = next;
}

const curves = computed(() => (props.narrow ? [] : draft.value.bonds.flatMap((bond) => {
    const from = marks.value.get(bond.from);
    const to = marks.value.get(bond.to);
    if (from === undefined || to === undefined) return [];
    const seats = [bond.from, bond.to].map((id) => draft.value.people.findIndex((person) => person.id === id));
    // 同一排里隔着一席的，从下面绕过中间那位。
    const under = Math.floor(seats[0]! / COLUMNS) === Math.floor(seats[1]! / COLUMNS) && Math.abs(seats[0]! - seats[1]!) > 1;
    return [{bond, from, to, under, middle: bondCurve(from, to, under).middle, lit: lit.value === null || lit.value === bond.from || lit.value === bond.to}];
})));
/** 画布铺满整个窗口，席位层在它里面：交出去时换成画布的坐标。 */
function publish(): void {
    if (sky.value === null || props.narrow) {
        emit("bonds", []);
        return;
    }
    const box = sky.value.getBoundingClientRect();
    const stage = sky.value.closest("[data-book-opening]")?.getBoundingClientRect() ?? {left: 0, top: 0};
    const shift = ({x, y}: Point): Point => ({x: x + box.left - stage.left, y: y + box.top - stage.top});
    emit("bonds", curves.value.map((curve) => ({from: shift(curve.from), to: shift(curve.to), under: curve.under, lit: curve.lit})));
}
let observer: ResizeObserver | null = null;
onMounted(() => {
    observer = new ResizeObserver(measure);
    observer.observe(root.value!);
    observer.observe(sky.value!);
    measure();
    publish();
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => draft.value.people.map((person) => person.id).join(), () => void nextTick(measure));
watch([curves, () => props.narrow], publish);

async function add(): Promise<void> {
    const lead = draft.value.people[0];
    const added = addPerson(props.opening.draft, {name: "", role: "", want: "", secret: ""}, "human");
    if (added === null) return;
    // 新来的先与主角连一道弧，关系空着等作者写；不写就不落进作品。
    if (lead !== undefined) setBond(props.opening.draft, lead.id, added.id, "");
    await nextTick();
    root.value?.querySelector<HTMLElement>(`[data-item="${added.id}"] textarea`)?.focus();
}
const single = (value: string): string => value.replaceAll("\n", "");
const bondsOf = (id: string) => draft.value.bonds.filter((bond) => bond.to === id);

defineExpose({add});
</script>

<template>
    <div ref="root" class="cast" :class="{narrow}" data-cast @scroll="publish">
        <div ref="sky" class="sky">
            <p v-if="draft.people.length === 0" class="empty">{{ opening.thinking.value ? text("cast.drafting") : text("cast.empty") }}</p>
            <article v-for="(person, index) in draft.people" :key="person.id" class="seat" :class="{raised: index === 1, dim: lit !== null && lit !== person.id && !draft.bonds.some((bond) => (bond.from === lit && bond.to === person.id) || (bond.to === lit && bond.from === person.id))}" :data-item="person.id" data-person @pointerenter="lit = person.id" @pointerleave="lit = null" @focusin="lit = person.id" @focusout="lit = null">
                <span class="mark" :data-seat-mark="person.id" aria-hidden="true"><span :class="index === 0 ? 'i-lucide-star' : 'i-lucide-sparkle'"></span></span>
                <div class="person">
                    <div class="person-head">
                        <Textarea class="person-name" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="2" line-height="1.4" :maxlength="60" :model-value="person.name" :placeholder="text('cast.name')" :aria-label="text('cast.name')" @update:model-value="editPerson(opening.draft, person.id, {name: single($event)})" />
                        <Tooltip v-if="person.by === 'human'" :text="text('field.release')">
                            <IconButton size="xs" variant="accent" icon-class="i-lucide-feather" :aria-label="text('field.mine')" @click="releaseItem(opening.draft, 'people', person.id)" />
                        </Tooltip>
                        <IconButton size="xs" icon-class="i-lucide-x" :title="text('cast.remove', {name: nameOf(person.id)})" data-item-remove @click="removeItem(opening.draft, 'people', person.id)" />
                    </div>
                    <Textarea class="person-role" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="3" line-height="1.6" :maxlength="200" :model-value="person.role" :placeholder="text('cast.role')" :aria-label="text('cast.role')" @update:model-value="editPerson(opening.draft, person.id, {role: $event})" />
                    <div v-for="key in (['want', 'secret'] as const)" :key="key" class="trait">
                        <span class="trait-name" aria-hidden="true">{{ text(`cast.${key}`) }}</span>
                        <Textarea class="trait-text" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="1.6" :maxlength="500" :model-value="person[key]" :aria-label="text(`cast.${key}`)" @update:model-value="editPerson(opening.draft, person.id, {[key]: $event})" />
                    </div>
                    <template v-if="narrow">
                        <div v-for="bond in bondsOf(person.id)" :key="bond.from" class="trait">
                            <span class="trait-name" aria-hidden="true">{{ nameOf(bond.from) }}</span>
                            <Textarea class="trait-text" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="2" line-height="1.6" :maxlength="40" :model-value="bond.label" :placeholder="text('cast.bond')" :aria-label="text('cast.bondLabel', {from: nameOf(bond.from), to: nameOf(bond.to)})" @update:model-value="setBond(opening.draft, bond.from, bond.to, single($event))" />
                        </div>
                    </template>
                    <div v-if="person.offer !== null" class="offer" data-field-offer>
                        <p>{{ person.offer.role }}<br />{{ person.offer.want }}</p>
                        <div class="offer-actions">
                            <Button size="sm" variant="ghost" @click="settleItemOffer(opening.draft, 'people', person.id, false)">{{ text("field.drop") }}</Button>
                            <Button size="sm" variant="secondary" @click="settleItemOffer(opening.draft, 'people', person.id, true)">{{ text("field.take") }}</Button>
                        </div>
                    </div>
                </div>
            </article>
            <input
                v-for="curve in curves"
                :key="`${curve.bond.from}-${curve.bond.to}`"
                class="bond nb-ui-focus-ring-offset"
                :class="{dim: !curve.lit}"
                type="text"
                maxlength="40"
                :style="{left: `${curve.middle.x}px`, top: `${curve.middle.y}px`}"
                :value="curve.bond.label"
                :placeholder="text('cast.bond')"
                :aria-label="text('cast.bondLabel', {from: nameOf(curve.bond.from), to: nameOf(curve.bond.to)})"
                data-bond
                @input="setBond(opening.draft, curve.bond.from, curve.bond.to, ($event.target as HTMLInputElement).value)"
            />
        </div>
        <Button v-if="narrow && draft.people.length < MAX_PEOPLE" class="add" size="sm" variant="ghost" icon-class="i-lucide-plus" data-add-person @click="add">{{ text("cast.add") }}</Button>
    </div>
</template>

<style scoped>
.cast {
    height: 100%;
    overflow: hidden auto;
}

.sky {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 104px 48px;
    max-width: 1180px;
    margin: 0 auto;
    padding: clamp(116px, 22vh, 220px) 24px 40px;
}

.seat {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr);
    gap: var(--space-5);
    align-items: start;
    transition: opacity var(--motion-base) var(--ease-spring);
}

/* 第一排中间那席高一截：三席连起来是一道拱。下面几排不抬，给从下面绕过的弧让位置。 */
.seat.raised {
    margin-top: -84px;
    margin-bottom: 84px;
}

.seat.dim {
    opacity: 0.5;
}

.mark {
    display: grid;
    width: 34px;
    height: 34px;
    place-items: center;
    border: 1px solid var(--border-accent);
    border-radius: 50%;
    background: var(--bg-panel);
    color: var(--accent-text);
    font-size: 15px;
}

.person {
    display: grid;
    min-width: 0;
}

/* 席位直接写在星空上：同底色的软边把字托出来。 */
.person :deep(textarea),
.trait-name {
    text-shadow: 0 0 3px var(--bg-main), 0 0 7px var(--bg-main), 0 0 12px var(--bg-main);
}

.person-head {
    display: flex;
    align-items: center;
    gap: 2px;
}

.person-head > :deep(button) {
    opacity: 0;
}

.seat:hover .person-head > :deep(button),
.seat:focus-within .person-head > :deep(button),
.narrow .person-head > :deep(button) {
    opacity: 1;
}

@media (hover: none) {
    .person-head > :deep(button) {
        opacity: 1;
    }
}

.person :deep(textarea.person-name) {
    font-family: var(--font-display);
    font-size: var(--text-xl);
}

.person :deep(textarea.person-role) {
    margin-bottom: var(--space-4);
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.trait {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr);
    align-items: baseline;
    padding: 2px 0;
}

.trait-name {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.person :deep(textarea.trait-text) {
    font-size: var(--text-sm);
}

.bond {
    position: absolute;
    min-width: 72px;
    max-width: 220px;
    height: 26px;
    padding: 0 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-align: center;
    transform: translate(-50%, -50%);
    field-sizing: content;
    transition: opacity var(--motion-base) var(--ease-spring), border-color var(--motion-fast) var(--ease-spring);
}

.bond::placeholder {
    color: var(--text-muted);
}

.bond:hover,
.bond:focus {
    border-color: var(--border-accent);
    color: var(--text-main);
}

.bond.dim {
    opacity: 0.3;
}

.empty {
    grid-column: 1 / -1;
    margin: 48px 0;
    color: var(--text-secondary);
    font-size: var(--text-md);
    text-align: center;
}

.offer {
    display: grid;
    gap: var(--space-4);
    margin-top: var(--space-4);
    padding: var(--space-5);
    border-radius: var(--radius-control-lg);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
}

.offer p {
    margin: 0;
}

.offer-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-4);
}

.narrow {
    height: auto;
    overflow: visible;
}

.narrow .sky {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding: 0;
}

.narrow .seat,
.narrow .seat.raised {
    margin: 0;
    padding: var(--space-6) 0;
    border-top: 1px solid var(--divider);
}

.narrow .seat:first-of-type {
    border-top: 0;
    padding-top: 0;
}

.narrow .empty {
    margin: var(--space-7) 0;
}

.add {
    margin-left: -8px;
}
</style>
