<script setup lang="ts">
/**
 * 因果网图顶栏的查找框（w00039 t54 第五段）：芯片加全文，打字时分类建议。合同见同名 `.md`，条件与匹配在 `story-beat-find.ts`。
 *
 * 输入用 nb-ui `Input` 的 `bare`（外框是这里自己的一层 `nb-ui-control`，芯片要和输入同在一个框里）；建议是 `SuggestionMenu`，
 * 它不抢焦点，上下键、回车、Esc 都在输入上处理。
 *
 * 第八段：挑一拍（`pick`，选中一拍按 `L` 接前因、`Shift+L` 接后果，或“加进一场”挑一行）。框的最前面是一枚写着在挑什么的芯片，
 * 字另记（不动查找的条件），下拉列的是候选的拍：能接的在前，接不了的灰着、写原因；回车、点一条是接上（发 `pick-choose`），
 * 不是跳过去。候选由宿主算好给进来。
 */
import {computed, nextTick, ref, watch} from "vue";

import {Button, IconButton, Input, SuggestionMenu, suggestionMenuOptions, suggestionOptionId, type SuggestionMenuGroup} from "@notnotype/nb-ui/components";

/** 挑一拍时框里的样子（宿主算好）：在挑什么、对着哪一拍、打的字、候选（能接的一组、接不了的一组）、当前那一条、能接几拍。 */
export interface FindPick {
    readonly label: string;
    readonly icon: string;
    readonly target: string;
    readonly text: string;
    readonly groups: readonly SuggestionMenuGroup[];
    readonly activeId: string | null;
    readonly count: number;
    /** 数后面写什么（缺省“能接”；第九段“先后”一栏挑一拍是“能放”）。 */
    readonly unit?: string;
}

import {
    applySuggestion,
    chipKey,
    chipText,
    EMPTY_QUERY,
    FIND_KIND_ICON,
    FIND_KIND_LABEL,
    findSuggestions,
    removeChip,
    toggleAllOf,
    type FindIndex,
    type FindKind,
    type FindQuery,
    type FindSuggestion,
} from "../../beats/story-beat-find";
import type {BeatIndex} from "../../beats/story-beat-model";
import {bt} from "../../beats/beat-text";

const props = defineProps<{
    idx: BeatIndex;
    index: FindIndex;
    query: FindQuery;
    count: number | null;
    /** 命中里只是“可能”在时间条件那一段里的几拍（没有时间条件为 0）。 */
    maybe?: number;
    selectedId: string | null;
    /** 挑一拍（第八段）；null 是平常的查找。 */
    pick?: FindPick | null;
}>();

const emit = defineEmits<{
    (event: "update:query", query: FindQuery): void;
    (event: "walk", dir: 1 | -1): void;
    (event: "leave"): void;
    (event: "pick-text", text: string): void;
    (event: "pick-move", dir: 1 | -1): void;
    /** 接上这一条（null：回车时没有当前那一条）。 */
    (event: "pick-choose", id: string | null): void;
    (event: "pick-highlight", id: string): void;
    (event: "pick-cancel"): void;
}>();

const fieldRef = ref<HTMLElement | null>(null);
const focused = ref(false);
/** 作者按 Esc 或回车收起了建议：再打字才重新弹出。 */
const dismissed = ref(false);
const activeId = ref<string | null>(null);
/** 框里什么都没有时按了 ↓：弹出状态与问题两类快捷条件（不按就不弹，F6 经过查找框时不冒出一张单子）。 */
const browsing = ref(false);
const menuId = `bnf-${Math.random().toString(36).slice(2, 8)}`;

const suggestions = computed(() => findSuggestions(props.idx, props.index, props.query, props.selectedId));
const byKey = computed(() => new Map(suggestions.value.flatMap((g) => g.items).map((s) => [s.key, s])));
const menuGroups = computed<SuggestionMenuGroup[]>(() =>
    suggestions.value.map((g) => ({
        id: g.kind,
        label: FIND_KIND_LABEL[g.kind],
        items: g.items.map((s) => ({id: s.key, label: s.label, iconClass: FIND_KIND_ICON[s.chip.kind], hint: s.chip.kind === "time" && s.count === 0 ? bt("none") : s.maybe ? bt("possible", {value: s.count - s.maybe, maybe: s.maybe}) : bt("beats", {count: s.count})})),
    })),
);
const options = computed(() => suggestionMenuOptions(menuGroups.value));
const isBlank = computed(() => props.query.chips.length === 0 && props.query.text.trim() === "");
const menuOpen = computed(() => focused.value && !dismissed.value && options.value.length > 0 && (!isBlank.value || browsing.value));
/** 挑一拍时下拉一直开着（框里有焦点时）：没打字也列出这一拍附近的候选。 */
const pickOpen = computed(() => Boolean(props.pick) && focused.value && (props.pick?.groups.length ?? 0) > 0);
const pickOptions = computed(() => (props.pick ? suggestionMenuOptions(props.pick.groups) : []));

// 字正好就是一个状态、问题或时间时先高亮它；否则不高亮，回车走结果
watch(suggestions, (groups) => {
    const exact = groups.flatMap((g) => g.items).find((s) => s.exact);
    activeId.value = exact?.key ?? null;
});

interface ChipView {
    readonly key: string;
    readonly kind: FindKind;
    readonly kindText: string;
    readonly value: string;
    /** 和前一枚之间：同一类是可点的“或 / 且”，不同类是“且”，第一枚没有。 */
    readonly join: {readonly text: string; readonly toggle: boolean} | null;
}

const chips = computed<ChipView[]>(() =>
    props.query.chips.map((c, i) => {
        const prev = props.query.chips[i - 1];
        const t = chipText(props.idx, c);
        const join = !prev ? null : prev.kind === c.kind ? {text: props.query.allOf.includes(c.kind) ? bt("and") : bt("or"), toggle: true} : {text: bt("and"), toggle: false};
        return {key: chipKey(c), kind: c.kind, kindText: t.kind, value: t.value, join};
    }),
);
const hasQuery = computed(() => props.query.chips.length > 0 || props.query.text.trim() !== "");

function setText(text: string) {
    dismissed.value = false;
    browsing.value = false;
    emit("update:query", {...props.query, text});
}

function pickSuggestion(s: FindSuggestion) {
    emit("update:query", applySuggestion(props.query, s));
    activeId.value = null;
}

function onSelect(id: string) {
    const s = byKey.value.get(id);
    if (s) pickSuggestion(s);
}

function moveActive(dir: 1 | -1) {
    const list = options.value;
    if (list.length === 0) return;
    const i = activeId.value ? list.findIndex((o) => o.id === activeId.value) : -1;
    const next = i < 0 ? (dir === 1 ? 0 : list.length - 1) : i + dir;
    activeId.value = next < 0 || next >= list.length ? null : list[next]!.id;
}

function onPickKeydown(ev: KeyboardEvent): boolean {
    switch (ev.key) {
        case "ArrowDown":
        case "ArrowUp":
            ev.preventDefault();
            emit("pick-move", ev.key === "ArrowDown" ? 1 : -1);
            return true;
        case "Enter":
            ev.preventDefault();
            emit("pick-choose", props.pick?.activeId ?? null);
            return true;
        case "Escape":
            ev.preventDefault();
            ev.stopPropagation();
            emit("pick-cancel");
            return true;
        default:
            return false;
    }
}

function onKeydown(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.isComposing) return;
    if (props.pick) {
        onPickKeydown(ev);
        return;
    }
    const open = menuOpen.value;
    switch (ev.key) {
        case "ArrowDown":
            ev.preventDefault();
            if (open) moveActive(1);
            else if (isBlank.value) {
                browsing.value = true;
                dismissed.value = false;
            } else emit("walk", 1);
            return;
        case "ArrowUp":
            ev.preventDefault();
            if (open && activeId.value) moveActive(-1);
            else emit("walk", -1);
            return;
        case "Enter": {
            ev.preventDefault();
            const s = open && activeId.value ? byKey.value.get(activeId.value) : undefined;
            if (s) {
                pickSuggestion(s);
                return;
            }
            dismissed.value = true;
            emit("walk", ev.shiftKey ? -1 : 1);
            return;
        }
        case "Escape":
            ev.preventDefault();
            ev.stopPropagation();
            if (open) dismissed.value = true;
            else emit("leave");
            return;
        case "Backspace": {
            const input = ev.target as HTMLInputElement;
            if (input.selectionStart === 0 && input.selectionEnd === 0 && props.query.chips.length > 0) {
                ev.preventDefault();
                emit("update:query", removeChip(props.query, chipKey(props.query.chips.at(-1)!)));
            }
            return;
        }
        default:
    }
}

function onFocusIn() {
    focused.value = true;
}
function onFocusOut(ev: FocusEvent) {
    const next = ev.relatedTarget as Node | null;
    if (next && fieldRef.value?.contains(next)) return;
    focused.value = false;
    dismissed.value = false;
    browsing.value = false;
}

function clearAll() {
    emit("update:query", EMPTY_QUERY);
    focus();
}

function focus() {
    const input = fieldRef.value?.querySelector<HTMLInputElement>("input");
    input?.focus();
    input?.select();
}
defineExpose({focus});

// 芯片加进来以后输入可能被挤到框外：滚到最右，光标看得见
watch(
    () => props.query.chips.length,
    () => void nextTick(() => {
        const row = fieldRef.value?.querySelector<HTMLElement>(".bnf-row");
        if (row) row.scrollLeft = row.scrollWidth;
    }),
);

const activeDescendant = computed(() => {
    if (props.pick) {
        const id = props.pick.activeId;
        const i = pickOpen.value && id ? pickOptions.value.findIndex((o) => o.id === id) : -1;
        return i >= 0 ? suggestionOptionId(menuId, i) : undefined;
    }
    if (!menuOpen.value || !activeId.value) return undefined;
    const i = options.value.findIndex((o) => o.id === activeId.value);
    return i >= 0 ? suggestionOptionId(menuId, i) : undefined;
});
</script>

<template>
    <div ref="fieldRef" class="bnf nb-ui-control" :class="{'has-query': hasQuery && !pick, 'is-pick': Boolean(pick)}" data-bn-find :data-find-pick="pick ? pick.label : undefined" @focusin="onFocusIn" @focusout="onFocusOut">
        <span class="bnf-ico" :class="pick ? pick.icon : 'i-lucide-search'" aria-hidden="true" />
        <div class="bnf-row">
            <!-- 挑一拍：在挑什么、对着哪一拍；点 × 或 Esc 不挑了 -->
            <Transition name="bnf-fade">
                <span v-if="pick" class="bnf-pick" data-bn-pick-chip>
                    <span class="bnf-pick-label">{{ pick.label }}</span>
                    <span v-if="pick.target" class="bnf-pick-target" :title="pick.target">{{ pick.target }}</span>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="bt('dont', {label: pick.label})" :title="bt('dontEsc', {label: pick.label})" class="bnf-pick-x" data-bn-pick-cancel @click="emit('pick-cancel')" />
                </span>
            </Transition>
            <TransitionGroup v-if="!pick" name="bnf-chip">
                <span v-for="c in chips" :key="c.key" class="bnf-item" :data-find-chip="c.key">
                    <Button v-if="c.join?.toggle" size="xs" variant="ghost" focus-ring="inset" class="bnf-join is-toggle" :title="c.join.text === '或' ? bt('switchToAndAllMustMatch', {value: FIND_KIND_LABEL[c.kind]}) : bt('switchToOrAnyMayMatch', {value: FIND_KIND_LABEL[c.kind]})" :data-find-join="c.kind" @click="emit('update:query', toggleAllOf(query, c.kind))">{{ c.join.text }}</Button>
                    <span v-else-if="c.join" class="bnf-join" aria-hidden="true">{{ bt("and") }}</span>
                    <button type="button" :aria-label="bt('remove', {kindText: c.kindText, c: c.value})" class="bnf-chip nb-ui-focus-ring" @click="emit('update:query', removeChip(query, c.key))">
                        <span class="bnf-chip-body">
                            <span class="bnf-chip-kind">{{ c.kindText }}</span>
                            <span class="bnf-chip-value">{{ c.value }}</span>
                        </span>
                        <span class="bnf-chip-close i-lucide-x" aria-hidden="true" />
                    </button>
                </span>
            </TransitionGroup>
            <Transition name="bnf-fade">
                <span v-if="!pick && query.chips.length > 0 && (focused || query.text.trim())" class="bnf-join" aria-hidden="true">{{ bt("and") }}</span>
            </Transition>
            <Input
                :model-value="pick ? pick.text : query.text"
                variant="bare"
                size="sm"
                class="bnf-input"
                :placeholder="pick ? bt('typeASentencePersonOrScene') : query.chips.length > 0 ? bt('addASentenceOrCondition') : bt('findASentencePersonSceneDay')"
                :aria-label="pick ? bt('pickABeat', {label: pick.label}) : bt('find')"
                role="combobox"
                :aria-expanded="pick ? pickOpen : menuOpen"
                :aria-controls="menuId"
                :aria-activedescendant="activeDescendant"
                autocomplete="off"
                data-bn-find-input
                @update:model-value="(v: string) => (pick ? emit('pick-text', v) : setText(v))"
                @keydown="onKeydown"
            />
        </div>
        <Transition name="bnf-fade">
            <span v-if="pick" class="bnf-end">
                <span class="bnf-count" data-bn-pick-count>{{ bt("text9", {total: pick.count, unit: pick.unit ?? bt("canConnect")}) }}</span>
            </span>
        </Transition>
        <Transition name="bnf-fade">
            <span v-if="hasQuery && !pick" class="bnf-end">
                <span class="bnf-count" data-bn-find-count :title="maybe ? bt('beatsAreCertainlyInThisTime', {total: (count ?? 0) - maybe, maybe}) : undefined">{{ maybe ? bt("possible", {value: (count ?? 0) - maybe, maybe}) : bt("beats", {count: count ?? 0}) }}</span>
                <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="bt('clearSearch')" :title="bt('clearSearch')" data-bn-find-clear @click="clearAll" />
            </span>
        </Transition>
        <!-- 没有条件也没聚焦时写快捷键：熟练手第一反应按 Ctrl+F -->
        <Transition name="bnf-fade">
            <span v-if="!hasQuery && !focused && !pick" class="bnf-end bnf-keys" aria-hidden="true"><kbd class="bnf-kbd">Ctrl F</kbd></span>
        </Transition>
        <SuggestionMenu v-if="!pick" :id="menuId" :groups="menuGroups" :active-id="menuOpen ? activeId : null" :anchor="menuOpen ? fieldRef : null" :label="bt('searchSuggestions')" side="bottom" @select="onSelect" @highlight="(id: string) => (activeId = id)" />
        <SuggestionMenu
            v-else
            :id="menuId"
            :groups="pick.groups"
            :active-id="pickOpen ? pick.activeId : null"
            :anchor="pickOpen ? fieldRef : null"
            :label="bt('candidateBeats', {label: pick.label})"
            side="bottom"
            match-anchor-width
            @select="(id: string) => emit('pick-choose', id)"
            @highlight="(id: string) => emit('pick-highlight', id)"
        />
    </div>
</template>

<style scoped>
.bnf {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    height: 30px;
    padding: 0 3px 0 9px;
    border-radius: var(--radius-control);
    border-width: var(--border-w);
    border-style: solid;
    background: var(--control-surface);
    cursor: text;
}

.bnf-ico {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

/*
 * 芯片与输入一行；放不下时这一行横着滚，不换行、不撑高顶栏。
 * 横着滚的盒子会把芯片聚焦时外扩 3.5 像素的光晕裁掉（Chip 没有内嵌焦点线可选），
 * 所以盒子四边各往外多占 4 像素、再用同样的内边距把内容放回原处：裁切的边离芯片足够远，
 * 光晕可以压在查找框的边框上。
 */
.bnf-row {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 4px;
    min-width: 0;
    height: calc(100% + 8px);
    margin: -4px;
    padding: 4px;
    overflow-x: auto;
    scrollbar-width: none;
}

.bnf-row::-webkit-scrollbar {
    display: none;
}

.bnf-item {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
}

.bnf-chip {
    box-sizing: border-box;
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    height: 24px;
    padding: 0 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 30%, transparent);
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--accent-main) 12%, transparent);
    color: color-mix(in srgb, var(--accent-main) 65%, var(--text-main));
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    user-select: none;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.bnf-chip:hover {
    background-color: color-mix(in srgb, var(--accent-main) 20%, transparent);
}

.bnf-chip-body {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bnf-chip-close {
    flex: none;
    width: 12px;
    height: 12px;
    opacity: 0.6;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bnf-chip:hover .bnf-chip-close,
.bnf-chip:focus-visible .bnf-chip-close {
    opacity: 1;
}

.bnf-chip-kind {
    color: color-mix(in srgb, currentColor 62%, transparent);
    font-weight: var(--weight-normal);
    margin-right: 3px;
}

.bnf-chip-value {
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 芯片之间的“或”“且”：同一类之间是可点的小按钮，不同类之间是淡色的字 */
.bnf-join {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    padding: 0 1px;
}

.bnf-join.is-toggle {
    min-width: 24px;
    padding: 0 4px;
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.bnf-input {
    flex: 1 1 auto;
    min-width: 110px;
}

/* 挑一拍：框描强调色，最前面一枚写着在挑什么、对着哪一拍的芯片 */
.bnf.is-pick {
    border-color: var(--accent-main);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.bnf.is-pick .bnf-ico {
    color: var(--accent-text);
}

/* 不跟输入框抢着缩：按内容宽、最多六成，长句才省略；不然输入框一有字它就缩成“「摊…” */
.bnf-pick {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 62%;
    height: 22px;
    padding: 0 0 0 8px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.bnf-pick-label {
    flex: none;
    font-weight: var(--weight-strong);
}

.bnf-pick-target {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-main);
}

.bnf-pick-target::before {
    content: "「";
}

.bnf-pick-target::after {
    content: "」";
}

.bnf-pick-x {
    flex: none;
}

.bnf-end {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
}

.bnf-keys {
    padding-right: 4px;
    pointer-events: none;
}

.bnf-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    padding: 0 2px;
}

.bnf-fade-enter-active,
.bnf-fade-leave-active,
.bnf-chip-enter-active,
.bnf-chip-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bnf-fade-enter-from,
.bnf-fade-leave-to,
.bnf-chip-enter-from,
.bnf-chip-leave-to {
    opacity: 0;
}

.bnf-chip-leave-active {
    position: absolute;
}

.bnf-kbd {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-inline);
    background: var(--bg-subtle);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 18px;
    color: var(--text-secondary);
}
</style>
