<script setup lang="ts">
/** 几类事各自直接做、先问还是不许（同名 .md）：一行一类、一列一种，中间那条线是新对话的审批模式，能上下拖。 */
import {computed, ref} from "vue";

import type {Rule, RuleAction} from "../../shared/permissions";
import type {ApprovalMode} from "../../shared/settings";
import {APPROVAL_MODE_ORDER, canChoose, deedAction, deedRuled, DEEDS, LINE_STOPS} from "../permission-deeds";
import type {Deed, DeedId} from "../permission-deeds";
import {useAgentPageText} from "../text";

defineOptions({name: "PermissionMatrix"});

const props = defineProps<{
    mode: ApprovalMode;
    rules: readonly Rule[];
    /** 这本书自己的规则：只能让结果更严。 */
    projectRules: readonly Rule[];
    disabled: boolean;
    /** 右边正在举例的那一类。 */
    selected: DeedId;
}>();
const emit = defineEmits<{
    (event: "select", deed: DeedId): void;
    (event: "choose", deed: Deed, action: RuleAction): void;
    /** 去掉单独定的，回到跟着线走。 */
    (event: "reset", deed: Deed): void;
    /** 线拖着经过一档，还没松手；null 是这次拖动作废。 */
    (event: "drag", mode: ApprovalMode | null): void;
    /** 线停在这一档。 */
    (event: "drop", mode: ApprovalMode): void;
}>();

const text = useAgentPageText();

const ACTIONS: readonly RuleAction[] = ["allow", "ask", "deny"];
const ICON = {allow: "i-lucide-check", ask: "i-lucide-message-circle-question", deny: "i-lucide-ban"} as const;
/** 和样式里的 `--matrix-head`、`--matrix-row`、`--matrix-line` 一致：拖动时按它们算线落在哪一档。 */
const HEAD = 34;
const ROW = 41;
const LINE = 30;

const level = computed(() => APPROVAL_MODE_ORDER.indexOf(props.mode));
const stop = computed(() => LINE_STOPS[level.value]!);
const rows = computed(() => DEEDS.map((deed, index) => {
    const action = deedAction(deed, props.mode, props.rules, props.projectRules);
    // 两行命令共用一条规则：只在前一行标，不然像是改了两处。
    return {deed, action, at: ACTIONS.indexOf(action), below: index >= stop.value, fixed: deed.tools.length === 0, ruled: deed.id !== "unsure" && deedRuled(deed, props.rules)};
}));
const canPick = (deed: Deed, action: RuleAction): boolean => !props.disabled && canChoose(deed, props.mode, action);

function step(event: KeyboardEvent, deed: Deed, from: number): void {
    const delta = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    for (let at = from + delta; at >= 0 && at < ACTIONS.length; at += delta) {
        if (!canPick(deed, ACTIONS[at]!)) continue;
        emit("choose", deed, ACTIONS[at]!);
        const group = event.currentTarget;
        if (group instanceof HTMLElement) group.querySelectorAll<HTMLElement>("[role=radio]")[at]?.focus();
        return;
    }
}

const body = ref<HTMLElement | null>(null);
const held = ref(false);

function grab(event: PointerEvent): void {
    const line = event.currentTarget;
    const box = body.value?.getBoundingClientRect();
    if (props.disabled || event.button !== 0 || !(line instanceof HTMLElement) || box === undefined) return;
    line.setPointerCapture(event.pointerId);
    held.value = true;
    let latest = props.mode;
    const move = (next: PointerEvent): void => {
        const distance = LINE_STOPS.map((at) => Math.abs(box.top + HEAD + at * ROW + LINE / 2 - next.clientY));
        const nearest = APPROVAL_MODE_ORDER[distance.indexOf(Math.min(...distance))]!;
        if (nearest === latest) return;
        latest = nearest;
        emit("drag", nearest);
    };
    const done = (finished: Event): void => {
        line.removeEventListener("pointermove", move);
        line.removeEventListener("pointerup", done);
        line.removeEventListener("pointercancel", done);
        held.value = false;
        if (finished.type === "pointerup") emit("drop", latest);
        else emit("drag", null);
    };
    line.addEventListener("pointermove", move);
    line.addEventListener("pointerup", done);
    line.addEventListener("pointercancel", done);
}

function nudge(event: KeyboardEvent): void {
    const delta = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[event.key];
    if (props.disabled || delta === undefined) return;
    event.preventDefault();
    const next = APPROVAL_MODE_ORDER[level.value + delta];
    if (next !== undefined) emit("drop", next);
}
</script>

<template>
    <div class="permission-matrix" :data-disabled="disabled ? '' : undefined" data-permission-matrix>
        <div ref="body" class="permission-matrix__body" :style="{'--matrix-stop': stop}">
            <div class="permission-matrix__head" aria-hidden="true">
                <span></span>
                <span v-for="action in ACTIONS" :key="action">{{ text(`permissions.action.${action}`) }}</span>
            </div>
            <div
                class="permission-matrix__line nb-ui-focus-ring"
                role="slider"
                aria-orientation="vertical"
                :tabindex="disabled ? -1 : 0"
                :aria-label="text('settings.approvalMode.title')"
                :aria-valuemin="0"
                :aria-valuemax="APPROVAL_MODE_ORDER.length - 1"
                :aria-valuenow="level"
                :aria-valuetext="text(`settings.approvalMode.choices.${mode}.title`)"
                :aria-disabled="disabled ? 'true' : undefined"
                :data-held="held ? '' : undefined"
                data-permission-line
                @pointerdown="grab"
                @keydown="nudge"
            ><span><i v-if="!disabled" class="i-lucide-grip-vertical" aria-hidden="true"></i>{{ text("permissions.matrix.line") }}</span></div>
            <div
                v-for="row in rows"
                :key="row.deed.id"
                class="permission-matrix__row"
                :data-permission-deed="row.deed.id"
                :data-action="row.action"
                :data-below="row.below ? '' : undefined"
                :data-selected="row.deed.id === selected ? '' : undefined"
                @click="emit('select', row.deed.id)"
                @focusin="emit('select', row.deed.id)"
            >
                <div class="permission-matrix__name"><i :class="row.deed.icon" aria-hidden="true"></i><span>{{ text(`permissions.deeds.${row.deed.id}.title`) }}</span>
                    <button v-if="row.ruled && !disabled" type="button" class="permission-matrix__undo nb-ui-focus-ring" :aria-label="text('permissions.matrix.resetNamed', {title: text(`permissions.deeds.${row.deed.id}.title`)})" data-permission-reset @click="emit('reset', row.deed)"><i class="i-lucide-undo-2" aria-hidden="true"></i>{{ text("permissions.matrix.reset") }}</button>
                </div>
                <div class="permission-matrix__choices" :role="row.fixed ? undefined : 'radiogroup'" :aria-label="row.fixed ? undefined : text(`permissions.deeds.${row.deed.id}.title`)" :style="{'--matrix-at': row.at}" @keydown="step($event, row.deed, row.at)">
                    <template v-if="!row.fixed">
                        <button
                            v-for="(action, at) in ACTIONS"
                            :key="action"
                            type="button"
                            role="radio"
                            :aria-checked="at === row.at"
                            :aria-label="text(`permissions.action.${action}`)"
                            :tabindex="at === row.at ? 0 : -1"
                            :disabled="!canPick(row.deed, action) && at !== row.at"
                            :data-permission-choice="action"
                            @click="canPick(row.deed, action) && at !== row.at && emit('choose', row.deed, action)"
                        ></button>
                    </template>
                    <span class="permission-matrix__token" :data-fixed="row.fixed ? '' : undefined" aria-hidden="true"><i :key="row.action" :class="row.fixed ? 'i-lucide-lock-keyhole' : ICON[row.action]"></i></span>
                    <span v-if="row.fixed" class="permission-matrix__sr">{{ text(`permissions.action.${row.action}`) }}</span>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.permission-matrix {
    --matrix-head: 34px;
    --matrix-row: 41px;
    --matrix-line: 30px;
    --matrix-col: 70px;

    padding-block: 4px 6px;
    user-select: none;
}

/* 各行在文档里的先后不变，线以下的整体往下让出一条线的高度：拖动时线不会被重新插入，指针与焦点都还在它身上。 */
.permission-matrix__body {
    position: relative;
    padding: 0 6px var(--matrix-line);
}

.permission-matrix__head,
.permission-matrix__row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(3, var(--matrix-col));
    align-items: center;
    padding-right: 4px;
}

.permission-matrix__head {
    height: var(--matrix-head);
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: center;
}

.permission-matrix__row {
    height: var(--matrix-row);
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.permission-matrix__row[data-below] {
    transform: translateY(var(--matrix-line));
}

.permission-matrix__row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.permission-matrix__row[data-selected] {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.permission-matrix__name {
    display: flex;
    min-width: 0;
    height: 100%;
    align-items: center;
    gap: 11px;
    padding-left: 10px;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    cursor: pointer;
}

.permission-matrix__name > i {
    width: 17px;
    height: 17px;
    flex: none;
    color: var(--text-secondary);
}

/* 名字是分辨“没事的命令”与“拿不准的命令”的唯一依据：放不下时折成两行，不截成残片。 */
.permission-matrix__name > span {
    min-width: 0;
    line-height: 1.3;
    overflow-wrap: anywhere;
}

/* 样子同设置行标题后的“还原”；前面的圆点说明这一类单独定过。 */
.permission-matrix__undo {
    display: inline-flex;
    height: 24px;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    margin-left: -3px;
    padding: 0 var(--space-3) 0 0;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    white-space: nowrap;
    cursor: pointer;
}

.permission-matrix__undo::before {
    width: 6px;
    height: 6px;
    margin-right: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    content: "";
}

.permission-matrix__undo i {
    width: 13px;
    height: 13px;
}

.permission-matrix__choices {
    position: relative;
    display: grid;
    height: 32px;
    grid-column: 2 / 5;
    grid-template-columns: repeat(3, var(--matrix-col));
}

.permission-matrix__choices button {
    display: grid;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
    outline: none;
    place-items: center;
}

.permission-matrix__choices button::before {
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 24%, transparent);
    content: "";
    transition: scale var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.permission-matrix__choices button:hover::before {
    background: var(--accent-main);
    scale: 2;
}

.permission-matrix__choices button:disabled {
    cursor: default;
}

.permission-matrix__choices button:disabled::before,
.permission-matrix__choices button[aria-checked="true"]::before {
    visibility: hidden;
}

/* 选中的那一格：同一块牌子在三格之间滑，图标说明是哪一种。 */
.permission-matrix__token {
    position: absolute;
    top: 3px;
    left: calc((var(--matrix-col) - 52px) / 2);
    display: grid;
    width: 52px;
    height: 26px;
    border-radius: var(--radius-button-sm);
    background: var(--control-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 14%, transparent);
    color: var(--status-success);
    place-items: center;
    pointer-events: none;
    transform: translateX(calc(var(--matrix-at) * var(--matrix-col)));
    transition: transform var(--motion-move) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.permission-matrix__row[data-action="ask"] .permission-matrix__token {
    color: var(--accent-text);
}

.permission-matrix__row[data-action="deny"] .permission-matrix__token {
    color: var(--status-danger);
}

.permission-matrix__row .permission-matrix__token[data-fixed] {
    background: none;
    box-shadow: none;
    color: var(--text-muted);
}

.permission-matrix__token i {
    width: 16px;
    height: 16px;
}

.permission-matrix__choices:has(button:focus-visible) .permission-matrix__token {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
}

.permission-matrix__line {
    position: absolute;
    z-index: 1;
    top: var(--matrix-head);
    right: 0;
    left: 0;
    display: flex;
    height: var(--matrix-line);
    align-items: center;
    padding-left: 12px;
    border-radius: var(--radius-button-sm);
    cursor: grab;
    touch-action: none;
    transform: translateY(calc(var(--matrix-stop) * var(--matrix-row)));
    transition: transform var(--motion-move) var(--ease-layout);
}

.permission-matrix__line::before {
    position: absolute;
    inset: calc(50% - 1px) 0 auto;
    height: 2px;
    background: var(--accent-main);
    content: "";
    opacity: 0.55;
}

.permission-matrix__line[data-held] {
    cursor: grabbing;
}

.permission-matrix__line > span {
    position: relative;
    display: flex;
    height: 24px;
    align-items: center;
    gap: 3px;
    padding: 0 10px 0 5px;
    border-radius: var(--radius-button-sm);
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}

.permission-matrix__line i {
    width: 14px;
    height: 14px;
    opacity: 0.8;
}

.permission-matrix[data-disabled] .permission-matrix__line {
    cursor: default;
}

.permission-matrix[data-disabled] .permission-matrix__line::before {
    background: var(--text-muted);
    opacity: 0.3;
}

.permission-matrix[data-disabled] .permission-matrix__line > span {
    padding-left: 10px;
    background: color-mix(in srgb, var(--text-muted) 80%, var(--panel-surface));
}

.permission-matrix__sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

@container permission-board (max-width: 440px) {
    .permission-matrix {
        --matrix-col: 54px;
    }
}
</style>
