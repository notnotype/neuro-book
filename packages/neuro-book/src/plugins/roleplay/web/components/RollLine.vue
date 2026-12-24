<script setup lang="ts">
import {computed} from "vue";

import type {Roll} from "../../shared/rules";
import {useRoleplayText} from "../text";

/** 一次掷骰写成一行（同名 .md）。 */
const props = withDefaults(defineProps<{roll: Roll; tag?: string; /** 旁边已经写了成败，这一行不再写。 */ told?: boolean}>(), {tag: "div", told: false});

const text = useRoleplayText();
const FACES_MAX = 12;
const hidden = computed(() => props.roll.visibility === "blind");
const dropped = computed(() => new Set(props.roll.dropped));
/** 点数一颗一颗写；只有一颗、没有加值时和总数一样，不重复。 */
const faces = computed(() => (props.roll.dice.length > 1 || props.roll.bonus !== 0 ? props.roll.dice.slice(0, FACES_MAX).map((value, index) => ({value, out: dropped.value.has(index)})) : []));
const bonus = computed(() => (props.roll.bonus === 0 ? "" : props.roll.bonus > 0 ? `+ ${props.roll.bonus}` : `− ${-props.roll.bonus}`));
</script>

<template>
    <component :is="tag" class="rp-roll" :class="roll.outcome === undefined ? '' : `is-${roll.outcome}`" data-rp-roll :data-outcome="roll.outcome">
        <span class="rp-roll__icon i-lucide-dices" aria-hidden="true" />
        <span class="rp-roll__expr">{{ roll.text }}</span>
        <span v-if="hidden" class="rp-roll__note">{{ text("roll.blind") }}</span>
        <template v-else>
            <strong>{{ roll.total }}</strong>
            <span v-if="roll.against !== undefined" class="rp-roll__note">{{ text("roll.against", {total: roll.against}) }}</span>
            <span v-if="roll.outcome !== undefined && !told" class="rp-roll__outcome">{{ text(`roll.outcome.${roll.outcome}`) }}</span>
            <span v-if="faces.length > 0" class="rp-roll__faces"><template v-for="(face, index) in faces" :key="index"><component :is="face.out ? 's' : 'span'">{{ face.value }}</component>{{ " " }}</template>{{ roll.dice.length > FACES_MAX ? "… " : "" }}{{ bonus }}</span>
            <span v-if="roll.visibility === 'whisper'" class="rp-roll__note">{{ text("roll.whisper") }}</span>
        </template>
        <span v-if="roll.forged" class="rp-roll__forged" role="alert">{{ text("roll.forged") }}</span>
    </component>
</template>

<style scoped>
.rp-roll {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-roll__icon {
    align-self: center;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.rp-roll strong {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.rp-roll__outcome {
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.is-critical .rp-roll__outcome,
.is-success .rp-roll__outcome {
    color: var(--status-success);
}

.is-failure .rp-roll__outcome,
.is-fumble .rp-roll__outcome,
.rp-roll__forged {
    color: var(--status-danger);
}

.rp-roll__faces,
.rp-roll__note {
    color: var(--text-muted);
}

.rp-roll__faces s {
    opacity: 0.6;
}
</style>
