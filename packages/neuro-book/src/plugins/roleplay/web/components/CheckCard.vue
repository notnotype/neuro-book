<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {checkFacts} from "../../shared/check";
import type {Check} from "../../shared/check";
import type {Roll} from "../../shared/rules";
import {useRoleplayText} from "../text";
import RollLine from "./RollLine.vue";
import "../roleplay.css";

/** 检定卡片（同名 .md）。 */
const props = withDefaults(defineProps<{
    check: Check;
    /** 掷出的结果；没有就是等玩家掷。 */
    roll?: Roll | null;
    /** 点了掷骰，还没回来。 */
    busy?: boolean;
    /** 现在掷不了的原因，例如没有模型。 */
    problem?: string;
}>(), {roll: null, busy: false, problem: ""});
const emit = defineEmits<{(e: "roll"): void; (e: "skip"): void}>();

const text = useRoleplayText();
const facts = computed(() => checkFacts(props.check.expr));
const goal = computed(() => {
    const {target, against} = facts.value;
    if (against !== null) return text("check.against", {dice: against});
    if (target === null) return "";
    if (target.by === ">=") return text("check.atLeast", {value: target.value});
    if (target.by === "<=") return text("check.atMost", {value: target.value});
    return `${target.by} ${String(target.value)}`;
});
const secret = computed(() => props.check.visibility !== "public");
/** 暗骰掷完也不说成败：卡片上只写掷过了。 */
const outcome = computed(() => (props.roll === null || props.roll.visibility === "blind" ? "" : props.roll.outcome === undefined ? "" : text(`roll.outcome.${props.roll.outcome}`)));
</script>

<template>
    <section class="rp-checkcard" :class="roll === null ? 'is-waiting' : `is-done is-${roll.outcome ?? 'plain'}`" :aria-label="text('check.title', {name: check.label})" data-rp-check :data-rolled="roll === null ? undefined : 'true'" :data-outcome="outcome === '' ? undefined : roll?.outcome">
        <div class="rp-checkcard__what">
            <p class="rp-checkcard__who">{{ text("check.who", {name: check.who}) }}<span v-if="secret" class="rp-checkcard__secret"><span class="i-lucide-eye-off" aria-hidden="true" />{{ text(check.visibility === "whisper" ? "check.whisper" : "check.blind") }}</span></p>
            <h3 class="rp-checkcard__label">{{ check.label }}</h3>
        </div>
        <p v-if="outcome !== ''" class="rp-checkcard__outcome" data-rp-check-outcome>{{ outcome }}</p>
        <RollLine v-if="roll !== null" :roll="roll" told class="rp-checkcard__roll" />
        <template v-else>
            <p class="rp-checkcard__terms">
                <span class="rp-checkcard__dice">{{ facts.dice }}</span>
                <span v-if="goal !== ''">{{ goal }}</span>
                <span v-if="facts.edge !== 0" class="rp-checkcard__edge" :data-edge="facts.edge"><span :class="facts.edge > 0 ? 'i-lucide-chevrons-up' : 'i-lucide-chevrons-down'" aria-hidden="true" />{{ text(facts.edge > 0 ? "check.advantage" : "check.disadvantage") }}</span>
            </p>
            <p v-if="check.stakes !== ''" class="rp-checkcard__stakes">{{ check.stakes }}</p>
            <div class="rp-checkcard__foot">
                <span v-if="problem !== ''" class="rp-checkcard__problem">{{ problem }}</span>
                <Button size="sm" variant="ghost" :disabled="busy" data-rp-skip-check @click="emit('skip')">{{ text("check.skip") }}</Button>
                <Button size="sm" variant="primary" icon-class="i-lucide-dices" :loading="busy" :disabled="problem !== ''" data-rp-roll-check @click="emit('roll')">{{ text(secret ? "check.rollHidden" : "check.roll") }}</Button>
            </div>
        </template>
    </section>
</template>

<style scoped>
.rp-checkcard {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 16px;
    align-items: end;
    padding: 16px 18px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--bg-subtle) 70%, transparent);
    font-size: var(--text-sm);
}

.rp-checkcard.is-done {
    padding-block: 12px;
}

.rp-checkcard p,
.rp-checkcard h3 {
    margin: 0;
}

.rp-checkcard__who {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-checkcard__secret,
.rp-checkcard__edge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.rp-checkcard__secret > span,
.rp-checkcard__edge > span {
    width: 13px;
    height: 13px;
}

.rp-checkcard__label {
    font-family: var(--rp-font-prose);
    font-size: 20px;
    font-weight: 600;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.is-done .rp-checkcard__label {
    font-size: 16px;
}

.rp-checkcard__terms,
.rp-checkcard__stakes,
.rp-checkcard__foot,
.rp-checkcard__roll {
    grid-column: 1 / -1;
}

.rp-checkcard__terms {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    align-items: baseline;
    margin-top: 6px;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-checkcard__dice {
    font-size: var(--text-md, 15px);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.rp-checkcard__stakes {
    line-height: 1.7;
    color: var(--text-secondary);
}

.rp-checkcard__foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    justify-content: flex-end;
    margin-top: 8px;
}

.rp-checkcard__problem {
    margin-right: auto;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-checkcard__outcome {
    font-family: var(--rp-font-prose);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-main);
}

.is-critical .rp-checkcard__outcome,
.is-success .rp-checkcard__outcome {
    color: var(--status-success);
}

.is-failure .rp-checkcard__outcome,
.is-fumble .rp-checkcard__outcome {
    color: var(--status-danger);
}
</style>
