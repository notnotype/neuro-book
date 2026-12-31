<script setup lang="ts">
/** 纸卡章名下面的一条（同名 .md）：不能说破的、这一章的作用与目标字数。没填的不出现；点“改”或从“更多”里打开时能填。 */
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";

import {CHAPTER_ROLES, TARGET_WORDS_MAX} from "../../../shared/chapter-draft";
import type {ChapterRole} from "../../../shared/chapter-draft";
import {isComposing} from "../../beats/composing";
import {CHAPTER_ROLE_KEYS} from "../../labels";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterMetaStrip"});

const props = withDefaults(defineProps<{
    open: boolean;
    roles: readonly ChapterRole[];
    target: number | null;
    avoid: readonly string[];
    /** 存不能说破的：返回没写成的原因。 */
    saveAvoid: (avoid: readonly string[]) => Promise<string | null>;
    blocked?: string | null;
    /** “不能说破”里写着还没加上的字，由外面按章留着。 */
    rule?: string;
}>(), {blocked: null, rule: ""});
const emit = defineEmits<{"update:open": [open: boolean]; "update:roles": [roles: readonly ChapterRole[]]; "update:target": [target: number | null]; "update:rule": [rule: string]}>();

const text = usePlotText();
const filled = computed(() => props.roles.length > 0 || props.target !== null || props.avoid.length > 0);
const box = useTemplateRef<HTMLElement>("box");
watch(() => props.open, (open) => {
    if (open) void nextTick(() => box.value?.querySelector<HTMLElement>("button[aria-pressed]")?.focus({preventScroll: true}));
}, {immediate: true});

/** 按固定的先后存，点的先后不算。 */
const toggle = (role: ChapterRole): void => emit("update:roles", CHAPTER_ROLES.filter((item) => (item === role ? !props.roles.includes(item) : props.roles.includes(item))));

/** 填到一半、超出范围时先留在框里不存；离开时换回存着的那个数。 */
const words = ref<string | null>(null);
const wrong = computed(() => words.value !== null && words.value.trim() !== "" && parsed(words.value) === undefined);
function parsed(value: string): number | null | undefined {
    if (value.trim() === "") return null;
    const count = Number(value);
    return Number.isInteger(count) && count >= 1 && count <= TARGET_WORDS_MAX ? count : undefined;
}
function typeWords(value: string): void {
    words.value = value;
    const next = parsed(value);
    if (next !== undefined && next !== props.target) emit("update:target", next);
}

const busy = ref(false);
const failure = ref<string | null>(null);
async function putAvoid(next: readonly string[]): Promise<boolean> {
    if (busy.value) return false;
    busy.value = true;
    failure.value = await props.saveAvoid(next);
    busy.value = false;
    return failure.value === null;
}
async function addRule(event: KeyboardEvent): Promise<void> {
    if (isComposing(event)) return;
    event.preventDefault();
    const next = props.rule.trim();
    if (next !== "" && (props.avoid.includes(next) || await putAvoid([...props.avoid, next]))) emit("update:rule", "");
}
/** 选字时的 Esc 是撤拼音，不是收起。 */
function onEscape(event: KeyboardEvent): void {
    if (isComposing(event)) return;
    event.stopPropagation();
    emit("update:open", false);
}
</script>

<template>
    <Transition name="nb-ui-expand">
        <div v-if="props.open || filled" class="nb-ui-expand"><div ref="box" class="cms cp-scope" data-cheat-meta @keydown.esc="onEscape">
            <div class="cms-row">
                <span v-for="item in props.avoid" :key="item" class="cms-rule" data-cheat-avoid><span class="i-lucide-eye-off" aria-hidden="true" /><span class="sr-only">{{ text("cheat.avoid") }}</span>{{ item }}<button v-if="props.open" type="button" class="nb-ui-focus-ring" :disabled="props.blocked !== null || busy" :aria-label="text('cheat.avoidRemove', {text: item})" @click="putAvoid(props.avoid.filter((other) => other !== item))"><span class="i-lucide-x" aria-hidden="true" /></button></span>
                <span v-if="props.roles.length > 0 && !props.open" class="cms-roles"><span class="cms-key">{{ text("cheat.roles") }}</span><span v-for="role in props.roles" :key="role" class="cms-chip" data-cheat-role>{{ text(CHAPTER_ROLE_KEYS[role]) }}</span></span>
                <span v-if="props.target !== null && !props.open" class="cms-target" data-cheat-target>{{ text("cheat.words", {count: props.target}) }}</span>
                <button type="button" class="cms-edit cp-hit nb-ui-focus-ring" :aria-expanded="props.open" data-cheat-meta-edit @click="emit('update:open', !props.open)">{{ text(props.open ? "cheat.done" : "cheat.edit") }}</button>
            </div>
            <Transition name="nb-ui-expand"><div v-if="props.open" class="nb-ui-expand"><div><div class="cms-fields">
                <div class="cms-row" role="group" :aria-label="text('cheat.roles')">
                    <span class="cms-key">{{ text("cheat.roles") }}</span>
                    <button v-for="role in CHAPTER_ROLES" :key="role" type="button" class="cms-pick nb-ui-focus-ring" :aria-pressed="props.roles.includes(role)" :disabled="props.blocked !== null" :data-cheat-pick-role="role" @click="toggle(role)">{{ text(CHAPTER_ROLE_KEYS[role]) }}</button>
                </div>
                <label class="cms-row"><span class="cms-key">{{ text("cheat.targetWords") }}</span><input class="cms-input cms-input--number" inputmode="numeric" :value="words ?? props.target ?? ''" :aria-invalid="wrong || undefined" :disabled="props.blocked !== null" data-cheat-target-input @input="typeWords(($event.target as HTMLInputElement).value)" @blur="words = null"><span v-if="wrong" class="cms-failure">{{ text("cheat.targetRange", {max: TARGET_WORDS_MAX}) }}</span></label>
                <label class="cms-row"><span class="cms-key">{{ text("cheat.avoid") }}</span><input class="cms-input" :value="props.rule" maxlength="200" :placeholder="text('cheat.avoidPlaceholder')" :disabled="props.blocked !== null || busy" data-cheat-avoid-input @input="emit('update:rule', ($event.target as HTMLInputElement).value)" @keydown.enter="addRule"></label>
                <p v-if="failure !== null" class="cms-failure" role="alert">{{ failure }}</p>
            </div></div></div></Transition>
        </div></div>
    </Transition>
</template>

<style scoped>
.cms-fields {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 6px;
}

.cms {
    padding: 8px 12px 8px 14px;
    border-bottom: 1px solid var(--cp-line);
    background: color-mix(in srgb, var(--bg-subtle) 45%, transparent);
}

.cms-row {
    display: flex;
    min-height: 22px;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    line-height: 1.45;
}

.cms-key {
    flex: none;
    color: var(--text-muted);
    font-size: 11px;
    white-space: nowrap;
}

.cms-rule {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    color: var(--status-warning);
    font-size: 11.5px;
    overflow-wrap: anywhere;
}

.cms-rule [class^="i-"] {
    width: 11.5px;
    height: 11.5px;
    flex: none;
}

.cms-rule button {
    display: grid;
    width: 16px;
    height: 16px;
    flex: none;
    place-items: center;
    margin-inline-end: -4px;
    border-radius: 4px;
}

.cms-rule button:hover {
    background: color-mix(in srgb, var(--status-warning) 18%, transparent);
}

.cms-roles {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}

.cms-chip {
    display: inline-flex;
    height: 20px;
    align-items: center;
    padding: 0 7px;
    border-radius: 6px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: 11px;
    white-space: nowrap;
}

.cms-edit {
    height: 20px;
    flex: none;
    padding: 0 5px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11px;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

/* 排在最前面时，字和下面几行的左缘对齐。 */
.cms-edit:first-child {
    margin-inline-start: -5px;
}

.cms-edit:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.cms-target {
    flex: none;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
}

.cms-pick {
    height: 21px;
    padding: 0 7px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--text-main) 10%, transparent);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-size: 11px;
    transition: background-color var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast);
}

.cms-pick:hover:not(:disabled) {
    background: var(--cp-wash);
}

.cms-pick[aria-pressed="true"] {
    border-color: color-mix(in srgb, var(--accent-main) 45%, transparent);
    background: var(--accent-bg);
    color: var(--accent-text);
}

.cms-input {
    min-width: 0;
    height: 24px;
    flex: 1;
    padding: 0 7px;
    border: 1px solid color-mix(in srgb, var(--text-main) 12%, transparent);
    border-radius: 6px;
    outline: 0;
    background: var(--bg-input);
    color: var(--text-main);
    font-size: 12px;
}

.cms-input:focus {
    border-color: transparent;
    outline: 1.5px solid var(--accent-main);
}

.cms-input[aria-invalid] {
    border-color: transparent;
    outline: 1.5px solid var(--status-danger);
}

.cms-input--number {
    max-width: 84px;
    font-variant-numeric: tabular-nums;
}

.cms-failure {
    color: var(--status-danger);
    font-size: 11.5px;
}
</style>
