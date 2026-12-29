<script setup lang="ts">
import {Button, ChoiceGroup, Textarea} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {SAY_MAX} from "../../shared/contracts";
import {onlyDice} from "../../shared/dice";
import {useRoleplayText} from "../text";

/** 执笔台（同名 .md）。 */
const props = withDefaults(defineProps<{
    modelValue: string;
    as: "user" | "director";
    player: string;
    loreCount?: number;
    loreChars?: number;
    running?: boolean;
    sending?: boolean;
    /** 停在一次检定上：先掷完或放下才能接着说。 */
    waiting?: boolean;
    /** 没有可用的模型时的原因；空是有。 */
    problem?: string;
    /** 没有模型时，只有骰子的一句照样能掷。 */
    localDice?: boolean;
}>(), {localDice: true, loreCount: 0, loreChars: 0, running: false, sending: false, waiting: false, problem: ""});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
    (e: "update:as", value: "user" | "director"): void;
    (e: "send"): void;
    (e: "proceed"): void;
    (e: "stop"): void;
    (e: "lore"): void;
    (e: "models"): void;
}>();

const text = useRoleplayText();
const root = ref<HTMLElement | null>(null);
defineExpose({focus: () => root.value?.querySelector("textarea")?.focus()});
const modes = computed<ChoiceGroupOption[]>(() => [{value: "user", label: text("composer.user")}, {value: "director", label: text("composer.director")}]);
const empty = computed(() => props.modelValue.trim() === "");
/** 没有模型，而这一句只有骰子：由程序掷，不用主持。 */
const rolls = computed(() => props.problem !== "" && props.localDice && props.as === "user" && onlyDice(props.modelValue));
const blocked = computed(() => props.running || props.waiting || props.sending || (props.problem !== "" && !rolls.value));

function onKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!empty.value && !blocked.value) emit("send");
}
</script>

<template>
    <section ref="root" class="rp-composer nb-surface-glass-elevated" :aria-label="text('composer.label')" data-rp-composer>
        <div class="rp-composer__bar">
            <ChoiceGroup :model-value="as" :options="modes" size="sm" :aria-label="text('composer.mode')" @update:model-value="(value) => emit('update:as', value as 'user' | 'director')" />
            <span v-if="as === 'user'" class="rp-composer__as">{{ text("composer.as", {name: player}) }}</span>
            <button type="button" class="rp-composer__lore nb-ui-focus-ring" data-rp-lore-count @click="emit('lore')"><span class="rp-composer__dot" :class="{'is-on': loreCount > 0}" aria-hidden="true" />{{ text("composer.lore", {count: loreCount, chars: loreChars}) }}</button>
        </div>
        <div class="rp-composer__body">
            <Textarea :model-value="modelValue" variant="bare" autosize :min-rows="1" :max-rows="8" :maxlength="SAY_MAX" :placeholder="as === 'user' ? text('composer.userHint', {name: player}) : text('composer.directorHint')" :aria-label="text('composer.label')" class="rp-composer__input" data-rp-input @update:model-value="(value) => emit('update:modelValue', value)" @keydown="onKey" />
            <div class="rp-composer__buttons">
                <template v-if="problem !== ''">
                    <span v-if="!rolls" class="rp-composer__problem" role="status">{{ problem }}</span>
                    <Button v-if="rolls" size="sm" variant="primary" :disabled="blocked" data-rp-roll @click="emit('send')">{{ text("check.roll") }}</Button>
                    <Button v-else size="sm" variant="secondary" data-rp-open-models @click="emit('models')">{{ text("composer.openModels") }}</Button>
                </template>
                <Button v-else-if="running" size="sm" variant="secondary" icon-class="i-lucide-square" data-rp-stop @click="emit('stop')">{{ text("composer.stop") }}</Button>
                <span v-else-if="waiting" class="rp-composer__problem" data-rp-waiting>{{ text("composer.waiting") }}</span>
                <template v-else>
                    <Button size="sm" variant="ghost" :disabled="blocked" data-rp-proceed @click="emit('proceed')">{{ text("composer.proceed") }}</Button>
                    <Button size="sm" variant="primary" :disabled="blocked || empty" data-rp-send @click="emit('send')">{{ text("composer.send") }}</Button>
                </template>
            </div>
        </div>
    </section>
</template>

<style scoped>
.rp-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 16px;
}

.rp-composer__bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.rp-composer__as {
    overflow: hidden;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-composer__lore {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin-left: auto;
    padding: 0 6px;
    border-radius: var(--radius-tag);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-composer__lore:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.rp-composer__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--border-strong);
}

.rp-composer__dot.is-on {
    background: var(--status-warning);
}

.rp-composer__body {
    display: flex;
    align-items: flex-end;
    gap: 10px;
}

.rp-composer__input {
    flex: 1 1 auto;
    min-width: 0;
}

.rp-composer__buttons {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
}

.rp-composer__problem {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

@container rp-stage (max-width: 560px) {
    .rp-composer__as {
        display: none;
    }

    .rp-composer__body {
        flex-wrap: wrap;
        justify-content: flex-end;
    }

    /* 窄屏上写作搭子收成的头像缺省停在右下角，正好在“发送”上面：给它让出一格。 */
    .rp-composer__buttons {
        padding-right: 48px;
    }

    .rp-composer__input {
        flex-basis: 100%;
    }
}
</style>
