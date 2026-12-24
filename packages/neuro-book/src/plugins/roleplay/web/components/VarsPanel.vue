<script setup lang="ts">
import {Select} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import type {GameView} from "../../shared/contracts";
import type {StateChange, StateTarget, VarView} from "../../shared/state";
import {useRoleplayText} from "../text";
import PanelSection from "./PanelSection.vue";
import StateCell from "./StateCell.vue";
import "../roleplay.css";

/** 规则变量（同名 .md）。 */
const props = withDefaults(defineProps<{
    vars: readonly VarView[];
    ruleset: GameView["ruleset"];
    rulesets: GameView["rulesets"];
    locked?: boolean;
}>(), {locked: false});
const emit = defineEmits<{
    (e: "edit", change: StateChange): void;
    (e: "revert", target: StateTarget): void;
    (e: "ruleset", id: string | null): void;
}>();

const text = useRoleplayText();
const port = useText();
const NONE = "";
/** 在用的那份停了插件也还列着：它已经抄进局里。 */
const choices = computed(() => {
    const known = props.rulesets.map((item) => ({value: item.id, label: port.t(item.title)}));
    const own = props.ruleset;
    return [{value: NONE, label: text("vars.noRules")}, ...known, ...(own === null || known.some((item) => item.value === own.id) ? [] : [{value: own.id, label: port.t(own.title)}])];
});
const words = (value: VarView["value"]): string => (value === null ? text("vars.unknown") : value === true ? text("vars.yes") : value === false ? text("vars.no") : String(value));
/** 只有几种取值的直接选，不开浮层填字。 */
const picks = (item: VarView): {value: string; label: string}[] => (item.type === "boolean" ? [{value: "true", label: text("vars.yes")}, {value: "false", label: text("vars.no")}] : item.options.map((value) => ({value, label: value})));
const share = (item: VarView): number => {
    if (typeof item.value !== "number" || item.max === null) return 0;
    const from = item.min ?? 0;
    return item.max <= from ? 0 : Math.max(0, Math.min(1, (item.value - from) / (item.max - from)));
};
const save = (item: VarView, value: string): void => emit("edit", {kind: "var", var: item.key, value: item.type === "number" ? Number(value) : item.type === "boolean" ? value === "true" : value});
</script>

<template>
    <PanelSection :title="text('vars.title')" :count="vars.length" data-rp-vars>
        <Select :model-value="ruleset?.id ?? NONE" size="sm" :options="choices" :disabled="locked" :aria-label="text('vars.ruleset')" data-rp-ruleset @update:model-value="(value) => emit('ruleset', value === NONE ? null : String(value))" />
        <dl v-if="vars.length > 0" class="rp-vars">
            <div v-for="item in vars" :key="item.key" class="rp-var" :class="`is-${item.display}`" :data-rp-var="item.key" :data-changed="item.was === null ? undefined : 'true'">
                <dt>{{ item.label }}</dt>
                <dd>
                    <span v-if="item.was !== null" class="rp-var__was"><s>{{ words(item.was) }}</s></span>
                    <span v-if="item.type === 'derived'" class="rp-var__derived" :class="{'is-changed': item.was !== null}">{{ words(item.value) }}</span>
                    <Select v-else-if="item.type === 'boolean' || item.type === 'enum'" :model-value="String(item.value)" size="sm" variant="inline" :options="picks(item)" :disabled="locked" :aria-label="item.label" class="rp-var__pick" :class="{'is-changed': item.was !== null}" @update:model-value="(value) => save(item, String(value))" />
                    <StateCell v-else :label="item.label" :value="item.value as string | number" :numeric="item.type === 'number'" :changed="item.was !== null" :locked="locked" @save="(value) => save(item, value)" @revert="emit('revert', {var: item.key})">{{ words(item.value) }}<span v-if="item.display === 'gauge' && item.max !== null" class="rp-var__max">/{{ item.max }}</span></StateCell>
                </dd>
                <span v-if="item.display === 'gauge'" class="rp-var__track" aria-hidden="true"><span :style="{transform: `scaleX(${share(item)})`}" /></span>
            </div>
        </dl>
    </PanelSection>
</template>

<style scoped>
.rp-vars,
.rp-vars dd {
    margin: 0;
}

.rp-var {
    display: grid;
    grid-template-columns: minmax(56px, auto) minmax(0, 1fr);
    align-items: baseline;
    column-gap: 12px;
    padding: 2px 0;
}

.rp-var dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-var dd {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: flex-end;
    min-width: 0;
    margin-right: -6px;
    font-variant-numeric: tabular-nums;
    text-align: right;
}

.rp-var__was {
    margin-right: 4px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-var__max {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-var__derived {
    padding: 2px 6px;
    border-radius: var(--radius-control);
}

.rp-var__pick {
    width: auto;
}

.is-changed {
    background: var(--accent-bg);
}

.rp-var__track {
    grid-column: 1 / -1;
    overflow: hidden;
    height: 3px;
    margin: 1px 0 5px;
    border-radius: 2px;
    background: var(--bg-subtle);
}

.rp-var__track > span {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--accent-main);
    transform-origin: left;
    transition: transform var(--motion-base) var(--ease-layout);
}
</style>
