<script setup lang="ts">
import {Button, Collapsible, DropdownMenu, IconButton, Input, Popover, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {EDIT_MAX, HINT_MAX} from "../../shared/contracts";
import type {StageNode} from "../../shared/contracts";
import type {RetryMode} from "../desk";
import type {PresetId} from "../../shared/rules";
import {sealOf} from "../prose";
import {useRoleplayText} from "../text";
import CheckCard from "./CheckCard.vue";
import RollLine from "./RollLine.vue";
import StageProse from "./StageProse.vue";
import "../roleplay.css";

/** 舞台上的一段（同名 .md）。 */
const props = withDefaults(defineProps<{
    node: StageNode;
    speaker: string;
    words?: readonly string[];
    /** 当前位置就是这一段。 */
    here?: boolean;
    /** 主持正在写：走向不能动。 */
    locked?: boolean;
    /** 关掉的预设。 */
    off?: readonly PresetId[];
}>(), {words: () => [], here: false, locked: false, off: () => []});

const emit = defineEmits<{
    (e: "turn", node: string): void;
    (e: "retry", hint: string, mode?: RetryMode): void;
    (e: "fork"): void;
    (e: "pick", picked: boolean): void;
    (e: "rewrite", text: string): void;
    (e: "lore"): void;
}>();

const text = useRoleplayText();
const editing = ref(false);
const draft = ref("");
const root = ref<HTMLElement | null>(null);
/** 改了自己的话，主持要重新回；改主持的话只换这一段。 */
const replies = computed(() => props.node.kind === "user" || props.node.kind === "director");

/** 换到并列的一段时字从哪边来：往后翻从右边，往前翻从左边；刚出现的段不动。 */
const flip = ref<"" | "next" | "previous">("");
watch(() => props.node, (now, before) => {
    if (now.id === before.id) return;
    flip.value = now.place > before.place ? "next" : "previous";
    editing.value = false;
});

const thinking = ref(false);

/** 照推演写的一段：只换写法，还是连发生了什么一起重来。 */
const ways = computed(() => (["restyle", "resimulate"] as const).map((id) => ({id, label: text(`turn.${id}`), description: text(`turn.${id}Hint`), iconClass: id === "restyle" ? "i-lucide-pen-line" : "i-lucide-dices"})));

const hinting = ref(false);
const hint = ref("");
function retryWithHint(): void {
    if (hint.value.trim() === "" || props.locked) return;
    hinting.value = false;
    emit("retry", hint.value.trim());
    hint.value = "";
}

function edit(): void {
    draft.value = props.node.text;
    editing.value = true;
    void nextTick(() => root.value?.querySelector("textarea")?.focus());
}

function leave(): void {
    editing.value = false;
    void nextTick(() => root.value?.querySelector<HTMLElement>("[data-rp-edit]")?.focus());
}

function save(): void {
    const next = draft.value.trim();
    if (next === "" || props.locked) return;
    if (next !== props.node.text) emit("rewrite", next);
    leave();
}

function onKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        leave();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save();
    }
}
</script>

<template>
    <article ref="root" class="rp-turn" :class="[`is-${node.kind}`, {'is-editing': editing, 'is-here': here}]" :data-rp-node="node.id" :data-rp-kind="node.kind" :aria-label="node.kind === 'director' ? text('turn.director') : speaker">
        <header class="rp-turn__head">
            <span v-if="node.kind !== 'director'" class="rp-turn__seal" aria-hidden="true">{{ sealOf(speaker) }}</span>
            <span v-else class="rp-turn__seal is-director" aria-hidden="true"><span class="rp-turn__note-icon i-lucide-megaphone" /></span>
            <span class="rp-turn__name">{{ node.kind === "director" ? text("turn.director") : speaker }}</span>
            <span v-if="node.kind === 'opening'" class="rp-turn__tag">{{ text("turn.opening") }}</span>
            <span v-if="node.partial" class="rp-turn__tag">{{ text("stage.partial") }}</span>
            <div v-if="!editing" class="rp-turn__actions" role="group" :aria-label="text('turn.actions')">
                <span v-if="node.siblings > 1" class="rp-turn__versions" data-rp-versions>
                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :title="text('turn.previous')" :disabled="locked || node.previous === null" @click="node.previous !== null && emit('turn', node.previous)" />
                    <span class="rp-turn__place">{{ text("turn.place", {place: node.place, count: node.siblings}) }}</span>
                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :title="text('turn.next')" :disabled="locked || node.next === null" @click="node.next !== null && emit('turn', node.next)" />
                </span>
                <DropdownMenu v-if="node.kind === 'host' && node.simulated" :items="ways" align="end" :disabled="locked" @select="(id: string) => emit('retry', '', id as RetryMode)">
                    <button type="button" class="rp-turn__action nb-ui-focus-ring" :disabled="locked" data-rp-retry-ways><span class="i-lucide-rotate-ccw" aria-hidden="true" /><span class="rp-turn__label">{{ text("turn.retry") }}</span><span class="rp-turn__more i-lucide-chevron-down" aria-hidden="true" /></button>
                </DropdownMenu>
                <button v-else-if="node.kind === 'host'" type="button" class="rp-turn__action nb-ui-focus-ring" :disabled="locked" data-rp-retry @click="emit('retry', '')"><span class="i-lucide-rotate-ccw" aria-hidden="true" /><span class="rp-turn__label">{{ text("turn.retry") }}</span></button>
                <Popover v-if="node.kind === 'host' && here" v-model:open="hinting" align="end" :label="text('turn.retryWith')">
                    <template #trigger><button type="button" class="rp-turn__action is-icon nb-ui-focus-ring" :class="{'is-open': hinting}" :disabled="locked" :title="text('turn.retryWith')" :aria-label="text('turn.retryWith')" data-rp-retry-with><span class="i-lucide-message-square-plus" aria-hidden="true" /></button></template>
                    <form class="rp-turn__hint" @submit.prevent="retryWithHint">
                        <Input v-model="hint" size="sm" :maxlength="HINT_MAX" :placeholder="text('turn.hint')" :aria-label="text('turn.hintLabel')" data-rp-hint />
                        <Button size="sm" variant="primary" type="submit" :disabled="hint.trim() === '' || locked" data-rp-retry-hinted>{{ text("turn.retry") }}</Button>
                    </form>
                </Popover>
                <button type="button" class="rp-turn__action nb-ui-focus-ring" :disabled="locked" data-rp-edit @click="edit"><span class="i-lucide-pencil" aria-hidden="true" /><span class="rp-turn__label">{{ text("turn.edit") }}</span></button>
                <button v-if="!here" type="button" class="rp-turn__action nb-ui-focus-ring" :disabled="locked" data-rp-fork @click="emit('fork')"><span class="i-lucide-git-branch" aria-hidden="true" /><span class="rp-turn__label">{{ text("turn.fork") }}</span></button>
                <button type="button" class="rp-turn__action nb-ui-focus-ring" :class="{'is-on': node.picked}" :aria-pressed="node.picked" data-rp-pick @click="emit('pick', !node.picked)"><span :class="node.picked ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'" aria-hidden="true" /><span class="rp-turn__label">{{ node.picked ? text("turn.picked") : text("turn.pick") }}</span></button>
            </div>
        </header>
        <div v-if="editing" class="rp-turn__editor" @keydown="onKey">
            <Textarea v-model="draft" autosize :rows="3" :min-rows="3" :max-rows="18" :maxlength="EDIT_MAX" :aria-label="text('turn.editLabel')" />
            <div class="rp-turn__editor-foot">
                <Button size="sm" variant="ghost" @click="leave">{{ text("common.cancel") }}</Button>
                <Button size="sm" variant="primary" :disabled="draft.trim() === '' || locked" data-rp-save-edit @click="save">{{ replies ? text("turn.saveAndReply") : text("turn.saveEdit") }}</Button>
            </div>
        </div>
        <div v-else :key="node.id" class="rp-turn__prose" :class="flip === '' ? '' : `is-${flip}`">
            <Collapsible v-if="node.thought !== ''" v-model:open="thinking" class="rp-turn__thought">
                <template #trigger><button type="button" class="rp-turn__thought-toggle nb-ui-focus-ring" data-rp-thought><span class="i-lucide-chevron-right" :class="{'is-open': thinking}" aria-hidden="true" />{{ text("turn.thought", {count: node.thought.length}) }}</button></template>
                <p class="rp-turn__thought-text" data-rp-thought-text>{{ node.thought }}</p>
            </Collapsible>
            <CheckCard v-if="node.check !== null" :check="node.check" :roll="node.check.roll" />
            <StageProse :text="node.shown ?? node.text" :words="words" :off="off" :tone="node.kind === 'director' ? 'note' : 'story'" />
            <ul v-if="node.rolls.length > 0" class="rp-turn__rolls" :aria-label="text('turn.rolls')">
                <RollLine v-for="(roll, index) in node.rolls" :key="roll.id ?? index" tag="li" :roll="roll" />
            </ul>
            <div v-if="here && node.kind === 'host' && node.lore.length > 0" class="rp-turn__whisper-wrap">
                <button type="button" class="rp-turn__whisper nb-ui-focus-ring" data-rp-lore-whisper @click="emit('lore')">
                    <span class="rp-turn__whisper-dot" aria-hidden="true" />
                    <span>{{ text("stage.lore", {names: node.lore.join("、")}) }}</span>
                </button>
            </div>
        </div>
    </article>
</template>

<style scoped>
.rp-turn {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.rp-turn.is-user,
.rp-turn.is-director {
    padding: 14px 18px 16px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.rp-turn.is-director {
    gap: 6px;
    padding-block: 11px 13px;
}

/* 自己当容器：动作收不收成图标看这一行够不够宽，不靠外面是谁。 */
.rp-turn__head {
    container: rp-turn / inline-size;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
    min-width: 0;
}

.rp-turn__seal {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    font-family: var(--rp-font-prose);
    font-size: 12px;
    font-weight: 600;
    color: var(--accent-text);
}

.is-user .rp-turn__seal {
    border: var(--border-w) solid var(--divider);
    background: var(--paper-surface);
    color: var(--text-secondary);
}

.rp-turn__seal.is-director {
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: var(--status-warning);
}

.rp-turn__note-icon {
    flex: none;
    width: 13px;
    height: 13px;
}

.rp-turn__name {
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-director .rp-turn__name {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.rp-turn__tag {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-turn__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
    margin-left: auto;
}

.rp-turn__action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    font-size: var(--text-xs);
    color: var(--text-muted);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-turn__action > [class^="i-"] {
    width: 13px;
    height: 13px;
}

.rp-turn.is-here .rp-turn__action {
    opacity: 0.85;
}

.rp-turn:hover .rp-turn__action,
.rp-turn:focus-within .rp-turn__action,
.rp-turn .rp-turn__action.is-open,
.rp-turn .rp-turn__action.is-on {
    opacity: 1;
}

.rp-turn__action:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.rp-turn__action:disabled {
    cursor: not-allowed;
    color: color-mix(in srgb, var(--text-muted) 55%, transparent);
}

.rp-turn__action.is-on {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.rp-turn__action.is-icon {
    justify-content: center;
    width: 28px;
    padding: 0;
}

.rp-turn__hint {
    display: flex;
    gap: 8px;
    width: min(320px, calc(100vw - 64px));
}

.rp-turn__hint > :first-child {
    flex: 1;
    min-width: 0;
}

.rp-turn__prose {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.rp-turn__thought-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 6px 0 2px;
    border-radius: var(--radius-tag);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-turn__thought-toggle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.rp-turn__thought-toggle > span {
    width: 13px;
    height: 13px;
    transition: transform var(--motion-fast) var(--ease-layout);
}

.rp-turn__thought-toggle > .is-open {
    transform: rotate(90deg);
}

.rp-turn__thought-text {
    margin: 6px 0 4px;
    padding: 10px 14px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 62%, transparent);
    font-size: 13px;
    line-height: 1.75;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.rp-turn__rolls {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-turn__whisper-wrap {
    margin-top: 4px;
    padding-top: 6px;
    border-top: var(--border-w) dashed var(--divider);
}

.rp-turn__whisper {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 24px;
    margin-left: -4px;
    padding: 0 4px;
    border-radius: var(--radius-inline);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-turn__whisper:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.rp-turn__whisper-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning);
}

.rp-turn__prose.is-next,
.rp-turn__prose.is-previous {
    animation: rp-flip var(--motion-base) var(--ease-layout);
}

.rp-turn__prose.is-next {
    --rp-flip-from: 6px;
}

.rp-turn__prose.is-previous {
    --rp-flip-from: -6px;
}

@keyframes rp-flip {
    from {
        opacity: 0;
        transform: translateX(var(--rp-flip-from));
    }
}

@media (prefers-reduced-motion: reduce) {
    .rp-turn__prose {
        --rp-flip-from: 0 !important;
    }
}

.rp-turn__versions {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    margin-right: 4px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-turn__place {
    min-width: 24px;
    font-variant-numeric: tabular-nums;
    text-align: center;
}

.rp-turn__editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.rp-turn__editor :deep(textarea) {
    font-family: var(--rp-font-prose);
    font-size: 16px;
    line-height: 1.8;
}

.rp-turn__editor-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
}

@media (hover: none) {
    .rp-turn .rp-turn__action,
    .rp-turn.is-here .rp-turn__action {
        opacity: 1;
    }
}

@container rp-stage (max-width: 560px) {
    .rp-turn.is-user,
    .rp-turn.is-director {
        padding-inline: 14px;
    }
}

@container rp-turn (max-width: 500px) {
    .rp-turn__label {
        position: absolute;
        overflow: hidden;
        width: 1px;
        height: 1px;
        clip-path: inset(50%);
    }

    .rp-turn__more {
        display: none;
    }

    .rp-turn .rp-turn__action,
    .rp-turn.is-here .rp-turn__action {
        justify-content: center;
        width: 28px;
        padding: 0;
        opacity: 1;
    }
}
</style>
