<script setup lang="ts">
/**
 * 编辑一拍窗口里的时间栏（docs/specs/plot/beat-editor.md 输出 8）：列出这一拍已有的时间说法，下面一格打字就地解析。
 *
 * 打字时就看得到读成了什么：下面列出几种读法（“之后 · 「深夜敲门」 · 3 天”），第一种是缺省的，↑↓ 换、回车加上、点一种也加上；
 * 之后、之前可以换成对着那一拍的开始还是结束。每种读法旁写“加上以后”算出的时间与对不上的地方（比前因早、和谁打架），不用提交才知道。
 * 读不成的整句回车存成原话（卡上照样显示、不进计算）。解析与“加上以后”都由宿主给（`parse`、`preview`），这里只管打字与键。
 */
import {computed, ref, watch} from "vue";

import {ChoiceGroup, IconButton, Input, type ChoiceGroupOption} from "@notnotype/nb-ui/components";
import type {Statement} from "@notnotype/nb-time";

import type {BeatTime} from "../../beats/story-beat-model";
import type {TimeCandidate, TimeReading} from "../../beats/story-beat-time-input";
import {bt} from "../../beats/beat-text";

/** 已有的一条说法（`index` 是它在这一拍时间说法里的位置，删、改开始结束时交回宿主）。 */
export interface TimeRow {
    readonly index: number;
    readonly reading: TimeReading;
    /** 作者打的原话（和读法写的不一样时淡写在后面）。 */
    readonly quote: string | null;
    /** 之后、之前：对着那一拍的开始还是结束；别的种类为 null。 */
    readonly edge: "start" | "end" | null;
}

/** 这一拍现在算出的时间与对不上的地方。 */
export interface TimeResult {
    readonly label: string | null;
    readonly state: "ok" | "conflict" | "none";
    readonly issues: readonly string[];
}

/** 加上一种读法以后会怎样（宿主拿假想的状态算）。 */
export interface TimePreview {
    readonly label: string | null;
    readonly issues: readonly string[];
    /** 写不进去的原因（nb-time 的校验）。 */
    readonly error: string | null;
}

const props = defineProps<{
    rows: readonly TimeRow[];
    result: TimeResult;
    parse: (text: string) => readonly TimeCandidate[];
    preview: (statement: BeatTime) => TimePreview;
    /** 打开时框里已经打了的字（Lab 场景造“打了一半”的样子）。 */
    initialText?: string;
    /** 世界只读或断开时禁用修改。 */
    readonly?: boolean;
}>();

const emit = defineEmits<{
    (event: "add", statement: BeatTime): void;
    (event: "remove", index: number): void;
    (event: "edge", index: number, edge: "start" | "end"): void;
}>();

const text = ref(props.initialText ?? "");
const active = ref(0);
const edge = ref<"start" | "end">("start");
const rootRef = ref<HTMLElement | null>(null);
const listId = `bntf-${Math.random().toString(36).slice(2, 8)}`;

const candidates = computed(() => (text.value.trim() ? props.parse(text.value) : []));
watch(candidates, (list) => {
    active.value = 0;
    const s = list[0]?.statement;
    edge.value = (s?.kind === "after" || s?.kind === "before") && s.edge === "end" ? "end" : "start";
});
const edgeOptions: ChoiceGroupOption[] = [
    {value: "start", get label() { return bt("start2"); }},
    {value: "end", get label() { return bt("end2"); }},
];

/** 当前这一种读法，换成作者挑的开始或结束。 */
function withEdge(c: TimeCandidate, e: "start" | "end"): Statement {
    const s = c.statement;
    if (s.kind !== "after" && s.kind !== "before") return s;
    if (e === "end") return {...s, edge: "end"};
    const copy: {-readonly [K in keyof typeof s]?: (typeof s)[K]} = {...s};
    delete copy.edge;
    return copy as Statement;
}
const chosen = computed<BeatTime | null>(() => {
    const c = candidates.value[active.value];
    if (c) return withEdge(c, edge.value);
    return text.value.trim() ? {kind: "quote", quote: text.value.trim()} : null;
});
const previewOf = computed(() => (chosen.value ? props.preview(chosen.value) : null));
const activeIsRelative = computed(() => {
    const s = candidates.value[active.value]?.statement;
    return s?.kind === "after" || s?.kind === "before";
});

function add(index = active.value) {
    if (props.readonly) return;
    const c = candidates.value[index];
    const st: BeatTime | null = c ? withEdge(c, edge.value) : text.value.trim() ? {kind: "quote", quote: text.value.trim()} : null;
    if (!st) return;
    if (c && index === active.value && previewOf.value?.error) return;
    emit("add", st);
    text.value = "";
}

function onKeydown(ev: KeyboardEvent) {
    if (ev.isComposing || props.readonly) return;
    const n = candidates.value.length;
    if (ev.key === "ArrowDown" && n > 0) {
        ev.preventDefault();
        active.value = (active.value + 1) % n;
    } else if (ev.key === "ArrowUp" && n > 0) {
        ev.preventDefault();
        active.value = (active.value - 1 + n) % n;
    } else if (ev.key === "Enter") {
        ev.preventDefault();
        add();
    } else if (ev.key === "Escape" && text.value) {
        // 先清掉打的字；框里没字时 Esc 照常交给窗口（关窗）
        ev.preventDefault();
        ev.stopPropagation();
        text.value = "";
    }
}

const readingText = (r: TimeReading) => [r.object, r.value].filter(Boolean).join(" · ");
const resultText = computed(() => {
    const r = props.result;
    if (r.state === "conflict") return bt("timeConflictYouWrote2", {label: r.label ?? bt("asWritten")});
    if (r.state === "ok" && r.label) return bt("workedOutAs", {label: r.label});
    if (r.label) return bt("noDateTheCardShows", {label: r.label});
    return props.rows.length > 0 ? bt("cantWorkOutADate") : bt("noTimeWritten");
});
function candText(c: TimeCandidate, i: number): string {
    const s = c.statement;
    if (i !== active.value || (s.kind !== "after" && s.kind !== "before") || !c.reading.object) return readingText(c.reading);
    const base = c.reading.object.replace(/的结束$/u, "");
    return readingText({...c.reading, object: edge.value === "end" ? bt("theEndOf", {base}) : base});
}

defineExpose({focus: () => rootRef.value?.querySelector<HTMLInputElement>("[data-bn-time-input] input, input[data-bn-time-input]")?.focus()});
</script>

<template>
    <div ref="rootRef" class="bntf" data-bn-time-field>
        <ul v-if="props.rows.length > 0" class="bntf-rows">
            <li v-for="r in props.rows" :key="r.index" class="bntf-row" :class="{'is-quote': r.reading.quoted}" :data-time-row="r.index" :data-time-kind="r.reading.kind">
                <span class="bntf-kind">{{ r.reading.kind }}</span>
                <span class="bntf-read">{{ readingText(r.reading) }}</span>
                <span v-if="r.quote && r.quote !== r.reading.value" class="bntf-quote" :title="bt('asWritten2', {quote: r.quote})">{{ r.quote }}</span>
                <ChoiceGroup
                    v-if="r.edge"
                    class="bntf-edge"
                    :model-value="r.edge"
                    :options="edgeOptions"
                    :disabled="props.readonly"
                    size="sm"
                    item-class="h-[22px] px-2"
                    focus-ring="inset"
                    :aria-label="bt('relativeToThatBeats')"
                    @update:model-value="(v) => emit('edge', r.index, v as 'start' | 'end')"
                />
                <IconButton
                    v-if="!props.readonly"
                    size="xs"
                    focus-ring="inset"
                    icon-class="i-lucide-x"
                    class="bntf-remove"
                    :aria-label="bt('removeThisTime', {quote: r.quote ?? readingText(r.reading)})"
                    :title="bt('removeThisTime2')"
                    :data-time-remove="r.index"
                    @click="emit('remove', r.index)"
                />
            </li>
        </ul>
        <p class="bntf-result" :class="{'is-warn': props.result.state === 'conflict' || props.result.issues.length > 0, 'is-none': !props.result.label}" data-bn-time-result>
            <span v-if="props.result.state === 'conflict'" class="i-lucide-triangle-alert bntf-ico" aria-hidden="true" />
            <span>{{ resultText }}</span>
            <span v-for="i in props.result.issues" :key="i" class="bntf-issue" data-bn-time-issue><span class="i-lucide-triangle-alert bntf-ico" aria-hidden="true" />{{ i }}</span>
        </p>
        <Input
            v-if="!props.readonly"
            v-model="text"
            size="sm"
            class="bntf-input"
            :placeholder="bt('eG2025912')"
            :aria-label="bt('addATime')"
            role="combobox"
            :aria-expanded="text.trim() ? 'true' : 'false'"
            :aria-controls="listId"
            data-bn-time-input
            @keydown="onKeydown"
        />
        <Transition name="bntf-fade">
            <div v-if="!props.readonly && text.trim()" :id="listId" class="bntf-parse" role="listbox" :aria-label="bt('readAs')" data-bn-time-parse :data-time-count="candidates.length">
                <div
                    v-for="(c, i) in candidates"
                    :key="`${i}${c.reading.kind}${c.reading.object}`"
                    class="bntf-cand"
                    :class="{'is-active': i === active}"
                    role="option"
                    :aria-selected="i === active"
                    :data-time-cand="i"
                    :data-cand-kind="c.reading.kind"
                    @pointerenter="active = i"
                    @click="add(i)"
                >
                    <span class="bntf-kind">{{ c.reading.kind }}</span>
                    <span class="bntf-read">{{ candText(c, i) }}</span>
                    <span v-if="i === active" class="bntf-enter" aria-hidden="true">{{ bt("enter") }}</span>
                </div>
                <div v-if="candidates.length === 0" class="bntf-cand is-active is-quote" role="option" aria-selected="true" data-time-cand="quote" @click="add(0)">
                    <span class="bntf-kind">{{ bt("asWritten") }}</span>
                    <span class="bntf-read">{{ bt("couldntBeReadKeptAsWritten") }}</span>
                    <span class="bntf-enter" aria-hidden="true">{{ bt("enter") }}</span>
                </div>
                <div v-if="activeIsRelative" class="bntf-edgepick">
                    <span class="bntf-sub">{{ bt("relativeToThatBeats") }}</span>
                    <ChoiceGroup :model-value="edge" :options="edgeOptions" size="sm" item-class="h-[22px] px-2" focus-ring="inset" :aria-label="bt('relativeToThatBeatsStartOr')" data-bn-time-edge @update:model-value="(v) => (edge = v as 'start' | 'end')" />
                </div>
                <p v-if="previewOf" class="bntf-preview" :class="{'is-warn': previewOf.error || previewOf.issues.length > 0}" data-bn-time-preview>
                    <template v-if="previewOf.error"><span class="i-lucide-ban bntf-ico" aria-hidden="true" />{{ previewOf.error }}</template>
                    <template v-else>
                        <span class="bntf-sub">{{ bt("afterAdding") }}</span>
                        <span>{{ previewOf.label ?? bt("cantBeWorkedOut") }}</span>
                        <span v-for="i in previewOf.issues" :key="i" class="bntf-issue"><span class="i-lucide-triangle-alert bntf-ico" aria-hidden="true" />{{ i }}</span>
                    </template>
                </p>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.bntf {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.bntf-rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.bntf-row,
.bntf-cand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
    padding: 2px 4px 2px 6px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    color: var(--text-main);
}

.bntf-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.bntf-kind {
    flex: none;
    min-width: 28px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-muted) 12%, transparent);
    font-size: var(--text-2xs);
    line-height: 17px;
    text-align: center;
    color: var(--text-secondary);
}

.bntf-read {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bntf-quote {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bntf-row.is-quote .bntf-read {
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
}

.bntf-edge {
    flex: none;
}

.bntf-remove {
    flex: none;
    opacity: 0.55;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bntf-row:hover .bntf-remove,
.bntf-remove:focus-visible {
    opacity: 1;
}

.bntf-result {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    margin: 0;
    padding: 0 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    transition: color var(--motion-fast) var(--ease-layout);
}

.bntf-result.is-none {
    color: var(--text-muted);
}

.bntf-result.is-warn,
.bntf-issue,
.bntf-preview.is-warn {
    color: var(--status-warning);
}

.bntf-issue {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.bntf-ico {
    width: 12px;
    height: 12px;
}

.bntf-parse {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 4px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.bntf-cand {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bntf-cand.is-active {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

.bntf-cand.is-active .bntf-kind {
    background: color-mix(in srgb, var(--accent-main) 22%, transparent);
    color: var(--accent-text);
}

.bntf-cand.is-quote .bntf-read {
    color: var(--text-secondary);
}

.bntf-enter {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bntf-edgepick {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px 0;
}

.bntf-sub {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bntf-preview {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 8px;
    margin: 0;
    padding: 4px 6px 2px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-main);
}

.bntf-fade-enter-active,
.bntf-fade-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.bntf-fade-enter-from,
.bntf-fade-leave-to {
    opacity: 0;
    transform: translateY(-3px);
}

@media (prefers-reduced-motion: reduce) {
    .bntf-fade-enter-active,
    .bntf-fade-leave-active {
        transition: none;
    }
}
</style>
