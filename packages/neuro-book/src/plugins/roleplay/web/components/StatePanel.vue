<script setup lang="ts">
import {Button, IconButton, Input, Popover, Select, Switch} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {STATE_NAME_MAX, STATE_TEXT_MAX} from "../../shared/state";
import type {ActorView, FieldView, SceneField, StateChange, StateGroup, StateTarget, StateView} from "../../shared/state";
import {useRoleplayText} from "../text";
import StateCell from "./StateCell.vue";
import "../roleplay.css";

/** 此刻（同名 .md）。 */
const props = withDefaults(defineProps<{
    state: StateView;
    /** 没记成的原因。 */
    problem?: string;
    /** 主持在写：不能改。 */
    locked?: boolean;
}>(), {problem: "", locked: false});

const emit = defineEmits<{
    (e: "edit", change: StateChange): void;
    (e: "revert", target: StateTarget): void;
    (e: "resettle"): void;
    (e: "auto", on: boolean): void;
}>();

const text = useRoleplayText();
const NUMERIC: readonly StateGroup[] = ["vital", "number"];
const empty = computed(() => props.state.cast.length === 0 && Object.values(props.state.scene).every((cell) => cell.value === "" && cell.was === null));
const hasNumber = (value: string): boolean => /^[+-]?\d{1,11}(?:\.\d{1,4})?$/u.test(value);
const read = (value: string, group: StateGroup): string | number => (group !== "text" && hasNumber(value) ? Number(value) : value);
const share = (field: FieldView): number => (typeof field.value === "number" && field.max !== null && field.max > 0 ? Math.max(0, Math.min(1, field.value / field.max)) : 0);
const before = (field: FieldView): string => (field.was === null || field.was === "" ? "" : String(field.was));

const saveScene = (field: SceneField, value: string): void => emit("edit", {kind: "scene", field, value});
const saveField = (actor: ActorView, field: FieldView, value: string, max: string): void => {
    if (value === "") emit("edit", {kind: "drop", who: actor.who, key: field.key});
    else emit("edit", {kind: "set", who: actor.who, key: field.key, group: field.group, value: read(value, field.group), ...(max === "" ? {} : {max: Number(max)})});
};

const adding = ref(false);
const draft = ref({who: "", key: "", value: "", max: "", group: "vital"});
const groups = computed(() => (["vital", "number", "item", "relation", "text"] as const).map((value) => ({value, label: text(`state.group.${value}`)})));
const vital = computed(() => draft.value.group === "vital");
/** 条要有上限才画得出进度；在“是多少”里写 `65/100` 也认。 */
const amount = computed(() => {
    const [value = "", max] = vital.value ? draft.value.value.split(/[/／]/u) : [draft.value.value];
    return {value: value.trim(), max: vital.value ? (max ?? draft.value.max).trim() : ""};
});
const wrong = computed((): "" | "needNumber" | "needMax" => {
    const {value, max} = amount.value;
    if (value !== "" && NUMERIC.includes(draft.value.group as StateGroup) && !hasNumber(value)) return "needNumber";
    return max !== "" && !(hasNumber(max) && Number(max) > 0) ? "needMax" : "";
});
const ready = computed(() => wrong.value === "" && [draft.value.who, draft.value.key, amount.value.value, ...(vital.value ? [amount.value.max] : [])].every((part) => part.trim() !== ""));
function openAdd(open: boolean): void {
    adding.value = open;
    if (open) draft.value = {who: props.state.cast[0]?.who ?? "", key: "", value: "", max: "", group: "vital"};
}
function add(): void {
    if (!ready.value) return;
    adding.value = false;
    const {who, key} = draft.value;
    const {value, max} = amount.value;
    const group = draft.value.group as StateGroup;
    emit("edit", {kind: "set", who: who.trim(), key: key.trim(), group, value: read(value, group), ...(max === "" ? {} : {max: Number(max)})});
}
</script>

<template>
    <div class="rp-state" data-rp-state :data-status="state.status">
        <div class="rp-scene">
            <div class="rp-scene__eyebrow">
                <StateCell v-for="field in (['time', 'mood'] as const)" :key="field" :label="text(`state.${field}`)" :value="state.scene[field].value" :changed="state.scene[field].was !== null" :locked="locked" @save="(value) => saveScene(field, value)" @revert="emit('revert', {field})">
                    <span :class="{'is-blank': state.scene[field].value === ''}">{{ state.scene[field].value || text(`state.${field}`) }}</span>
                </StateCell>
            </div>
            <div class="rp-scene__place">
                <StateCell :label="text('state.place')" :value="state.scene.place.value" :changed="state.scene.place.was !== null" :locked="locked" @save="(value) => saveScene('place', value)" @revert="emit('revert', {field: 'place'})">
                    <span :class="{'is-blank': state.scene.place.value === ''}">{{ state.scene.place.value || text("state.place") }}</span>
                </StateCell>
            </div>
        </div>

        <p v-if="empty" class="rp-state__note">{{ text("state.empty") }}</p>
        <section v-for="actor in state.cast" :key="actor.who" class="rp-actor" :class="{'is-away': !actor.present}" :data-rp-actor="actor.who">
            <header class="rp-actor__head">
                <h3 class="rp-actor__name">{{ actor.who }}</h3>
                <span v-if="!actor.present || actor.moved" class="rp-actor__move" :class="{'is-changed': actor.moved}">{{ text(actor.present ? "state.arrived" : actor.moved ? "state.left" : "state.away") }}</span>
                <IconButton v-if="actor.moved" size="xs" icon-class="i-lucide-undo-2" :title="text('state.revertMove', {name: actor.who})" :disabled="locked" @click="emit('revert', {who: actor.who})" />
                <IconButton size="xs" :icon-class="actor.present ? 'i-lucide-log-out' : 'i-lucide-log-in'" :title="text(actor.present ? 'state.sendAway' : 'state.bringBack', {name: actor.who})" :disabled="locked" class="rp-actor__toggle" @click="emit('edit', {kind: 'cast', who: actor.who, present: !actor.present})" />
            </header>
            <dl v-if="actor.fields.length > 0">
                <div v-for="field in actor.fields" :key="field.key" class="rp-field" :data-rp-field="field.key">
                    <dt>{{ field.key }}</dt>
                    <dd>
                        <StateCell :label="text('state.of', {who: actor.who, key: field.key})" :value="field.value" :max="field.max" :numeric="NUMERIC.includes(field.group)" :limited="field.group === 'vital'" :changed="field.was !== null" :removable="field.value !== null" :locked="locked" @save="(value, max) => saveField(actor, field, value, max)" @revert="emit('revert', {who: actor.who, key: field.key})" @remove="emit('edit', {kind: 'drop', who: actor.who, key: field.key})">
                            <span v-if="before(field) !== ''" class="rp-field__was"><s>{{ before(field) }}</s></span>
                            <span v-if="field.value === null" class="is-blank">{{ text("state.gone") }}</span>
                            <template v-else>{{ field.group === "item" && typeof field.value === "number" ? `×${field.value}` : field.value }}<span v-if="field.max !== null" class="rp-field__max">/{{ field.max }}</span></template>
                        </StateCell>
                    </dd>
                    <span v-if="field.group === 'vital' && field.max !== null && field.value !== null" class="rp-field__track" aria-hidden="true"><span :style="{width: `${share(field) * 100}%`}" /></span>
                </div>
            </dl>
        </section>

        <div class="rp-state__tools">
            <Popover :open="adding" align="start" :label="text('state.add')" @update:open="openAdd">
                <template #trigger><Button size="sm" variant="ghost" icon-class="i-lucide-plus" :disabled="locked" data-rp-state-add>{{ text("state.add") }}</Button></template>
                <form class="rp-state__form" @submit.prevent="add">
                    <Input v-model="draft.who" size="sm" :maxlength="STATE_NAME_MAX" :placeholder="text('state.who')" :aria-label="text('state.who')" data-rp-add-who />
                    <Select v-model="draft.group" size="sm" :options="groups" :aria-label="text('state.kind')" />
                    <Input v-model="draft.key" size="sm" :maxlength="STATE_NAME_MAX" :placeholder="text('state.key')" :aria-label="text('state.key')" data-rp-add-key />
                    <div class="rp-state__amount">
                        <Input v-model="draft.value" size="sm" :maxlength="STATE_TEXT_MAX" :placeholder="text(vital ? 'state.current' : 'state.value')" :aria-label="text(vital ? 'state.current' : 'state.value')" :invalid="wrong === 'needNumber'" data-rp-add-value />
                        <template v-if="vital"><span aria-hidden="true">/</span><Input v-model="draft.max" size="sm" :maxlength="16" :placeholder="text('state.max')" :aria-label="text('state.max')" :invalid="wrong === 'needMax'" data-rp-add-max /></template>
                    </div>
                    <p v-if="wrong !== ''" class="rp-state__problem" role="status">{{ text(`state.${wrong}`) }}</p>
                    <Button size="sm" variant="primary" type="submit" :disabled="!ready" data-rp-add-save>{{ text("state.save") }}</Button>
                </form>
            </Popover>
            <Button size="sm" variant="ghost" icon-class="i-lucide-refresh-cw" :loading="state.status === 'running'" :disabled="!state.canSettle || locked" data-rp-resettle @click="emit('resettle')">{{ text(state.status === "running" ? "state.running" : "state.resettle") }}</Button>
        </div>
        <p v-if="state.status === 'failed'" class="rp-state__note" role="status" data-rp-state-failed>{{ text("state.failed", {reason: problem}) }}</p>
        <Switch size="sm" :model-value="state.auto" :label="text('state.auto')" label-position="start" class="rp-state__auto" data-rp-state-auto @update:model-value="(on: boolean) => emit('auto', on)" />
    </div>
</template>

<style scoped>
.rp-state {
    display: flex;
    flex-direction: column;
    gap: 20px;
    font-size: var(--text-sm);
}

.rp-state dl,
.rp-state dd {
    margin: 0;
}

.rp-state__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-muted);
}

.is-blank {
    color: var(--text-muted);
}

/* 单元格自带 6px 内边距，往外让出来，字才和下面的名字对齐。 */
.rp-scene {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin: 0 -6px;
}

.rp-scene__eyebrow {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-scene__place {
    font-family: var(--rp-font-prose);
    font-size: 18px;
    font-weight: 600;
    line-height: 1.5;
    text-align: left;
}

.rp-scene__place .is-blank {
    font-weight: var(--weight-normal);
}

.rp-actor__head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
}

.rp-actor__name {
    overflow: hidden;
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 15px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-away .rp-actor__name {
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
}

.rp-actor__move {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-control);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-actor__move.is-changed {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.rp-actor__toggle {
    margin-left: auto;
}

.rp-field {
    display: grid;
    grid-template-columns: minmax(56px, auto) minmax(0, 1fr);
    align-items: baseline;
    column-gap: 12px;
    padding: 2px 0;
}

.rp-field dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-field dd {
    margin-right: -6px;
    font-variant-numeric: tabular-nums;
    text-align: right;
}

.rp-field__was {
    margin-right: 6px;
    font-size: var(--text-xs);
    text-decoration: line-through;
    color: var(--text-muted);
}

.rp-field__max {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-field__track {
    grid-column: 1 / -1;
    overflow: hidden;
    height: 3px;
    margin: 1px 0 5px;
    border-radius: 2px;
    background: var(--bg-subtle);
}

.rp-field__track > span {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--accent-main);
    transition: width var(--motion-base) var(--ease-layout);
}

.rp-state__tools {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px;
    margin: 0 -8px;
}

.rp-state__form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    width: min(280px, 80vw);
}

.rp-state__form > :last-child,
.rp-state__problem {
    grid-column: 1 / -1;
}

.rp-state__amount {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.rp-state__amount > :not(span) {
    flex: 1;
    min-width: 0;
}

.rp-state__problem {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.rp-state__auto {
    justify-content: space-between;
    width: 100%;
}
</style>
