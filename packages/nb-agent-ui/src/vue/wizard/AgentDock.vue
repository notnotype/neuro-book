<script setup lang="ts">
/**
 * 停靠区（见同名 `.md`）：不阻塞的等用户事项一次一个，借三种向导画内容，外框经注入换成停靠的标题行（`dock-frame.ts`）。
 *
 * 界面状态（展开与否、看到第几个、填了一半的答案）在这里，每次变化经 `dock.state` 交给宿主、宿主经 `ctx.dockState` 放回，同同步向导。
 * 出现与事项变化时不移动焦点：它不替换输入框，用户可能正在打字。停靠档里答完一个时由视图调 `focusRoot` 放回来（同向导的容器）。
 */
import {computed, nextTick, provide, ref, watch} from "vue";

import type {InputResolution, JsonValue, PendingInputView} from "../../types";
import {formatApprovalSummary, formatWithinTool} from "../../tool-humanize";
import {approvalResolution, isApproval, isModeSwitch, isQuestions, questionResolution, readDockState} from "../../wizard";
import type {DockState, WizardState} from "../../wizard";
import {useAgentText} from "../host";
import type {ViewAction} from "../view-action";
import AgentApprovalWizard from "./AgentApprovalWizard.vue";
import AgentModeSwitchWizard from "./AgentModeSwitchWizard.vue";
import AgentQuestionWizard from "./AgentQuestionWizard.vue";
import {dockFrameKey, sourceLine} from "./dock-frame";
import type {DockFrame} from "./dock-frame";

const props = defineProps<{
    items: readonly PendingInputView[];
    state?: JsonValue | undefined;
    /** 同步向导在：收成一条、不能展开。 */
    held?: boolean;
    /** 没有保存过展开/收起状态时，默认先收成安静的一行（bot 聊天用，fusion.md 规则 3）。 */
    defaultCollapsed?: boolean;
}>();

const emit = defineEmits<{action: [action: ViewAction]}>();

const {t, locale} = useAgentText();
const state = ref<DockState>(readDockState(props.state, props.defaultCollapsed === true));
const rootRef = ref<HTMLElement | null>(null);
/**
 * 看到的那个事项的 id 与它上次的位置：别的事项出现、消失时还是它；它自己消失（答完了）时停在原来的位置，显示接在那里的事项。
 * 每次显示都记下来，不只在点上一个、下一个时。
 */
const seenId = ref<string | null>(null);
const seenAt = ref(state.value.index);

const index = computed(() => {
    const byId = seenId.value === null ? -1 : props.items.findIndex((item) => item.id === seenId.value);
    return byId >= 0 ? byId : Math.min(seenAt.value, props.items.length - 1);
});
const item = computed(() => props.items[Math.max(0, index.value)]);
watch([() => item.value?.id, index], ([id, at], [before]) => {
    if (id === undefined) return;
    seenId.value = id;
    seenAt.value = at;
    // 换了一个事项：题号从第一题开始（题号只有一份，答案与选择按事项 id 存）。
    if (before !== undefined && id !== before && state.value.wizard.step !== 0) setState({...state.value, index: at, wizard: {...state.value.wizard, step: 0}});
}, {immediate: true});
const collapsed = computed(() => props.held === true || state.value.collapsed);

function setState(next: DockState): void {
    state.value = next;
    emit("action", {type: "dock.state", state: next as unknown as JsonValue});
}

/**
 * 焦点在停靠区里时，操作之后放回对应的按钮（向导按事项重建、收起换成小条，原来的按钮没了）：按顺序取第一个找得到的。
 * 焦点不在停靠区里时不动，免得抢输入框的焦点。
 */
/** 焦点放到停靠区的容器上（不落到某个决定按钮上，免得接着按回车替用户作答）。 */
function focusRoot(): void {
    rootRef.value?.focus({preventScroll: true});
}
defineExpose({focusRoot});

function keepFocus(...selectors: string[]): void {
    if (!rootRef.value?.contains(document.activeElement)) return;
    void nextTick(() => {
        for (const selector of selectors) {
            const target = rootRef.value?.querySelector<HTMLElement>(selector);
            if (target !== null && target !== undefined) return target.focus();
        }
    });
}

function go(to: number, direction: "previous" | "next"): void {
    seenId.value = props.items[to]?.id ?? null;
    seenAt.value = to;
    setState({...state.value, index: to, wizard: {...state.value.wizard, step: 0}});
    // 到头了那个方向的按钮不可用：换到另一个方向。
    keepFocus(`[data-dock-step='${direction}']:not(:disabled)`, "[data-dock-step]:not(:disabled)", "[data-wizard-collapse]");
}

function setWizard(wizard: WizardState): void {
    setState({...state.value, wizard});
}

function setCollapsed(value: boolean): void {
    setState({...state.value, collapsed: value});
    keepFocus(value ? "[data-dock-expand]" : "[data-wizard-collapse]");
}

function submit(resolutions: InputResolution): void {
    const current = item.value;
    if (current === undefined) return;
    emit("action", {type: "input.submit", batchKey: current.id, resolutions, ...(current.source === undefined ? {} : {sessionId: current.source.sessionId})});
}

function submitApproval(): void {
    const current = item.value;
    const choice = current === undefined ? undefined : state.value.wizard.approvals[current.id];
    if (choice !== undefined) submit(approvalResolution(choice));
}

function submitQuestions(): void {
    const current = item.value;
    if (current === undefined || !isQuestions(current)) return;
    submit(questionResolution(current.questions, state.value.wizard.answers[current.id] ?? [], {other: t("wizard.question.otherLabel"), form: t("wizard.question.formLabel")}));
}

const frame = computed((): DockFrame => {
    const total = props.items.length;
    const at = index.value;
    const source = item.value?.source;
    return {
        ...(source === undefined ? {} : {source}),
        ...(source === undefined || source.kind === "external" ? {} : {open: () => emit("action", {type: "session.select", sessionId: source.sessionId})}),
        ...(total > 1 ? {count: t("wizard.count", {index: at + 1, total})} : {}),
        ...(at > 0 ? {previous: () => go(at - 1, "previous")} : {}),
        ...(at < total - 1 ? {next: () => go(at + 1, "next")} : {}),
    };
});
provide(dockFrameKey, frame);

/** 收起的小条写第一个的前半句：来源与它在等什么（全人话，不露英文工具名）。 */
const summary = computed(() => {
    const first = props.items[0];
    if (first === undefined) return "";
    const plain = isApproval(first)
        ? formatApprovalSummary(first, locale.value)
        : isModeSwitch(first)
            ? t("dock.what.modeSwitch", {mode: first.toLabel})
            : first.questions[0]?.question ?? "";
    // 代码里调的工具的事项：同向导标题，写明是哪个工具里的调用（第三方外层工具露完整 ID，不冒充内置）。
    const what = first.within === undefined
        ? plain
        : t("wizard.within", {tool: formatWithinTool(first.within, locale.value), what: plain});
    return first.source === undefined ? what : sourceLine(t, first.source, what);
});
</script>

<template>
    <div v-if="item !== undefined" ref="rootRef" class="acv-dock" role="group" tabindex="-1" :aria-label="t('dock.label', {count: props.items.length})" data-agent-dock data-stream-scroll-ignore>
        <button
            v-if="collapsed && !props.held"
            type="button"
            class="acv-dock__bar acv-dock__bar--interactive nb-ui-focus-ring-inset"
            :aria-label="t('wizard.expand')"
            data-dock-collapsed
            data-dock-expand
            @click="setCollapsed(false)"
        >
            <span class="acv-dock__dot" aria-hidden="true" />
            <b>{{ t("dock.pending", {count: props.items.length}) }}</b>
            <span v-if="summary !== ''" class="acv-dock__sep" aria-hidden="true">·</span>
            <span class="acv-dock__what">{{ summary }}</span>
            <span class="acv-dock__spacer" />
            <span class="i-lucide-chevron-up acv-dock__chevron" aria-hidden="true" />
        </button>
        <div v-else-if="collapsed" class="acv-dock__bar" data-dock-collapsed>
            <span class="acv-dock__dot" aria-hidden="true" />
            <b>{{ t("dock.pending", {count: props.items.length}) }}</b>
            <span v-if="summary !== ''" class="acv-dock__sep" aria-hidden="true">·</span>
            <span class="acv-dock__what">{{ summary }}</span>
            <span class="acv-dock__spacer" />
        </div>
        <AgentApprovalWizard
            v-else-if="isApproval(item)"
            :key="item.id"
            :items="[item]"
            :state="state.wizard"
            @update:state="setWizard"
            @submit="submitApproval"
            @collapse="setCollapsed(true)"
        />
        <AgentModeSwitchWizard
            v-else-if="isModeSwitch(item)"
            :key="item.id"
            :item="item"
            :state="state.wizard"
            @update:state="setWizard"
            @answer="submit({kind: 'mode-switch', answer: $event})"
            @collapse="setCollapsed(true)"
        />
        <AgentQuestionWizard
            v-else-if="isQuestions(item)"
            :key="item.id"
            :item="item"
            :state="state.wizard"
            :stoppable="false"
            @update:state="setWizard"
            @submit="submitQuestions"
            @collapse="setCollapsed(true)"
        />
    </div>
</template>

<style scoped>
/* 限高由对话视图根通过 `--acv-dock-max-height`（60cqh）给，并同步传给内部向导外框；独立挂载默认 640px，不在矮舞台被 cqh 压扁。 */
.acv-dock {
    --acv-wizard-max-height: var(--acv-dock-max-height, 640px);
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    max-width: var(--acv-dock-max-width, calc(var(--acv-column-max, 780px) + 24px));
    max-height: var(--acv-dock-max-height, 640px);
    margin: var(--acv-dock-margin, 0 auto 6px);
    padding-inline: var(--acv-dock-px, 12px);
    outline: none;
}

.acv-dock > :deep(.acv-wizard-frame) {
    flex: 0 1 auto;
    min-height: 0;
}

/* 收起的一行：暖宣纸轻底细边条，无重投影，整行可点展开。 */
.acv-dock__bar {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 10px 0 12px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 50%, var(--panel-surface));
    font-size: var(--text-xs);
    text-align: left;
}

.acv-dock__bar--interactive {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-dock__bar--interactive:hover {
    border-color: color-mix(in srgb, var(--status-warning) 35%, var(--divider));
    background: color-mix(in srgb, var(--bg-subtle) 82%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .acv-dock__bar {
    background: color-mix(in srgb, var(--bg-hover) 45%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .acv-dock__bar--interactive:hover {
    background: color-mix(in srgb, var(--bg-hover) 72%, var(--panel-surface));
}

.acv-dock__sep {
    flex-shrink: 0;
    color: var(--text-muted);
}

.acv-dock__bar b {
    flex-shrink: 0;
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.acv-dock__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning);
}

.acv-dock__what {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-dock__spacer {
    flex: 1;
}

.acv-dock__chevron {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}
</style>
