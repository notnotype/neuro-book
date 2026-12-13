<script setup lang="ts">
/**
 * 输入框下面一行小字（docs/specs/agent/conversation.md 输出 15–18、45）。左边是现在怎样了，右边是累计的用量，图标与轮末的用量相同。
 * 视图不自己计时：用时按宿主给的 `ctx.now` 算。数据项（上下文、用量、费用、模型与宿主加的项）按用户设置 `statusLine` 显示、排序与
 * 分边，提醒类总显示；放不下时先右后左收进悬停（见同名 .md）。
 */
import {computed, nextTick, onBeforeUnmount, ref, shallowReactive, watch} from "vue";
import {ContextMenu, Spinner, Tooltip} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";

import {retrySeconds} from "../../format";
import {formatDuration} from "../../process-summary";
import {visibleEntries} from "../../registry";
import type {AgentViewRegistry} from "../../registry";
import {collapsedItems, resolveStatusLine, statusLineCatalog} from "../../status-line";
import type {StatusLineItem, StatusLineSetting, StatusLineWidth} from "../../status-line";
import type {AgentConversationContext, HostReminderView} from "../../types";
import {useAgentText} from "../host";
import {isDocked} from "../../wizard";
import AgentStatusItem from "./AgentStatusItem.vue";
import {useStatusData} from "./status-data";

const props = defineProps<{
    ctx: AgentConversationContext;
    registry: AgentViewRegistry;
    /** 用户的状态栏设置；不给时按缺省显示，也不弹右键菜单。 */
    statusLine?: StatusLineSetting;
}>();

const emit = defineEmits<{
    (e: "inspect"): void;
    (e: "toggle", id: string): void;
    (e: "openSettings"): void;
    /** 点了宿主提醒上的动作（`ctx.reminders` 的 `action`）；宿主决定做什么。 */
    (e: "actReminder", id: string): void;
    /** 有焦点的提醒按钮随提醒消失：焦点交给输入框，不掉到页面上。 */
    (e: "focusComposer"): void;
}>();

const {t, text} = useAgentText();
const {usage, presentBuiltin, builtinText} = useStatusData(() => props.ctx);

/** 停止超过这么久还没停下，多半是工具不理会中止。 */
const STOP_SLOW_MS = 10_000;

const elapsed = computed(() => {
    const started = props.ctx.run.startedAt;
    return started === undefined || started === null ? null : Math.max(0, props.ctx.now - started);
});

/** 左边的运行状态，同一时间只有一个。 */
const phase = computed<{text: string; tone: "normal" | "warn" | "wait"; spin: boolean} | null>(() => {
    const {run} = props.ctx;
    const time = elapsed.value === null ? "" : ` ${formatDuration(elapsed.value)}`;
    if (run.status === "waiting") {
        // 只看阻塞的：子代理的审批与异步提问在停靠区，不是这一轮在等的。
        const approvals = props.ctx.pendingInputs.some((item) => item.kind === "approval" && !isDocked(item));
        return {text: approvals ? t("wizard.waitingApproval") : t("wizard.waitingAnswer"), tone: "wait", spin: false};
    }
    if (run.status === "stopping") {
        const slow = elapsed.value !== null && props.ctx.stopRequestedAt !== undefined && props.ctx.now - props.ctx.stopRequestedAt > STOP_SLOW_MS;
        return {text: slow ? t("status.stopSlow") : t("status.stopping"), tone: slow ? "warn" : "normal", spin: true};
    }
    if (run.status !== "running") return null;
    if (run.retry !== undefined && run.retry !== null) {
        // 请求在途时没有等待时刻（`resumeAt` 为 null）：写“正在重发”，与气泡里的重发行同一个数据。
        if (run.retry.resumeAt === null) return {text: t("status.retrySending", {attempt: run.retry.attempt, max: run.retry.max}), tone: "warn", spin: true};
        return {text: t("status.retry", {attempt: run.retry.attempt, max: run.retry.max, seconds: retrySeconds(run.retry.resumeAt, props.ctx.now)}), tone: "warn", spin: true};
    }
    return {text: `${run.phase}${time}`, tone: "normal", spin: true};
});

const disconnected = computed(() => props.ctx.connection.status !== "connected");
const costWarned = computed(() => usage.value.costState === "warned");
/** 宿主给的提醒（`ctx.reminders`）：与断线、费用告警并列，同样总显示、不收起。 */
const hostReminders = computed(() => props.ctx.reminders ?? []);
const hasReminders = computed(() => phase.value !== null || costWarned.value || disconnected.value || hostReminders.value.length > 0);

// ─── 宿主提醒的出现、消失与播报 ─────────────────────────────────────────

/** 读屏播报区的文字：出现读提醒的文字，消失读“已处理”。播报区本身常驻，挂载时才出现的区域读屏不播。 */
const announcement = ref("");
/** 最后一块提醒消失后，外层要等它淡出完才撤：否则它随外层一起被卸掉，退出过渡没机会播。 */
const lingering = ref(false);
/** 消失的是有焦点的按钮：更新完成后把焦点交给输入框。 */
let refocus = false;
watch(() => hostReminders.value.map((item) => item.id), (ids, before) => {
    const added = hostReminders.value.filter((item) => !before.includes(item.id));
    const removed = before.filter((id) => !ids.includes(id));
    if (removed.length > 0) {
        lingering.value = true;
        // 这一步在 DOM 更新之前（`flush: "pre"`）：此刻被去掉的按钮还在页面里，才看得到焦点是不是在它上面。
        refocus = removed.some((id) => barRef.value?.querySelector(`[data-status-reminder="${CSS.escape(id)}"] [data-status-reminder-action]`) === document.activeElement);
        announcement.value = t("status.reminderHandled");
    } else if (added.length > 0) {
        announcement.value = added.map((item) => item.text).join("，");
    }
    if (refocus) void nextTick(() => {
        if (refocus) emit("focusComposer");
        refocus = false;
    });
}, {flush: "pre"});
function onReminderLeft(): void {
    lingering.value = false;
}
/** 点按钮：禁用或忙碌时不发出、不排队（`aria-disabled` 而不是 `disabled`，焦点还能停在上面，读屏读作禁用）。 */
function actOn(item: HostReminderView): void {
    if (item.action === undefined || item.action.disabled === true || item.action.busy === true) return;
    emit("actReminder", item.id);
}

// ─── 可选项、次序与边 ───────────────────────────────────────────────────

const hostEntries = computed(() => props.registry.list("statusItems"));
const catalog = computed<StatusLineItem[]>(() => statusLineCatalog(hostEntries.value.map((entry) => ({
    id: entry.id, side: entry.side, title: entry.title, defaultVisible: entry.defaultVisible ?? false,
    ...(entry.description === undefined ? {} : {description: entry.description}),
    ...(entry.source === undefined ? {} : {source: entry.source}),
}))));
const resolved = computed(() => resolveStatusLine(catalog.value, props.statusLine ?? {}));
/** 宿主项的组件：`when` 为假的这一刻不画。 */
const hostComponents = computed(() => new Map(visibleEntries(hostEntries.value, props.ctx).map((entry) => [entry.id, entry.component] as const)));

/** 这一刻能画出东西的项：数据项要有数据，宿主项要它的组件在。 */
const present = (id: string): boolean => presentBuiltin(id) ?? hostComponents.value.has(id);
const leftItems = computed(() => resolved.value.left.filter((item) => item.visible && present(item.id)));
const rightItems = computed(() => resolved.value.right.filter((item) => item.visible && present(item.id)));

/** 收起的项在悬停里写的字：数据项写自己的内容，宿主项只有标题（组件的内容这里拿不到）。 */
const textOf = (item: StatusLineItem): string => builtinText(item.id) ?? text(item.title);

// ─── 窄时收项 ───────────────────────────────────────────────────────────

/** 状态栏的左右内边距、项之间的间距、“…”占的宽度：与下面的样式一致。 */
const PADDING = 24;
const GAP = 6;
const MORE_WIDTH = 16;

const barRef = ref<HTMLElement | null>(null);
const barWidth = ref(0);
/** 各项的自然宽度：收起的项仍在页面里（不可见、不占位），所以量得到，放宽之后据此判断放不放得下。 */
const widths = shallowReactive(new Map<string, number>());
/**
 * 量宽的槽，键是“边:id”。按 id 登记不行：一项从右边换到左边时，Vue 先挂上左边的新槽、再卸下右边的旧槽，卸下那次的回调拿不到
 * 旧元素，会把刚登记的新槽当成它删掉。
 */
const slots = new Map<string, HTMLElement>();
const idOfSlot = (key: string): string => key.slice(key.indexOf(":") + 1);
/** 提醒那一块的自然宽度：除宿主提醒外它不收缩，量到的就是它要的宽。 */
const remindersWidth = ref(0);
/** 其中宿主提醒那一组的自然宽度（含在 `remindersWidth` 里）：放不下时只有这一组被压，见 `collapsedIds`。 */
const hostRemindersWidth = ref(0);
let remindersRef: HTMLElement | null = null;
/**
 * 提醒块想要的宽度。宿主提醒那一组放不下时自己用省略号截断（样式里），所以它的 `offsetWidth` 是被压过的；要的是不压时的宽度，
 * 取它的 `scrollWidth`。量被压过的宽度会让收项反复：右边收起，提醒块变宽，下一轮又要收。
 */
function measureReminders(): void {
    if (remindersRef === null) return;
    const group = remindersRef.querySelector<HTMLElement>("[data-status-host-reminders]");
    hostRemindersWidth.value = group === null ? 0 : group.scrollWidth;
    remindersWidth.value = group === null ? remindersRef.offsetWidth : remindersRef.offsetWidth - group.offsetWidth + group.scrollWidth;
}
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
    barWidth.value = barRef.value?.clientWidth ?? 0;
    measureReminders();
    // 宽度 0（组件还在加载、加载失败、没有内容）也记：它是量到了，只是不占位。
    for (const [key, element] of slots) widths.set(idOfSlot(key), element.offsetWidth);
});
onBeforeUnmount(() => observer?.disconnect());
// 提醒的文字变了而外层宽度没变（压着放不下时）：观察者不会再来，这里补量。
watch(() => hostReminders.value.map((item) => `${item.id}\u0000${item.text}\u0000${item.action?.label ?? ""}`).join("\u0001"), () => {
    void nextTick(measureReminders);
}, {flush: "post"});

function bindBar(element: unknown): void {
    barRef.value = element instanceof HTMLElement ? element : null;
    if (barRef.value !== null) observer?.observe(barRef.value);
}
function bindReminders(element: unknown): void {
    const next = element instanceof HTMLElement ? element : null;
    if (next === remindersRef) return;
    if (remindersRef !== null) observer?.unobserve(remindersRef);
    remindersRef = next;
    if (next !== null) observer?.observe(next);
    else {
        remindersWidth.value = 0;
        hostRemindersWidth.value = 0;
    }
}
function bindSlot(side: "left" | "right", id: string, element: unknown): void {
    const key = `${side}:${id}`;
    const previous = slots.get(key);
    if (element instanceof HTMLElement) {
        if (previous !== element) {
            if (previous !== undefined) observer?.unobserve(previous);
            slots.set(key, element);
            observer?.observe(element);
        }
    } else if (previous !== undefined) {
        observer?.unobserve(previous);
        slots.delete(key);
    }
}

/** 量到宽度 0 的项不占位，不参与计数（调用前各项都已量到）。 */
const sized = (items: readonly StatusLineItem[]): StatusLineWidth[] => items.filter((item) => widths.get(item.id)! > 0).map((item) => ({id: item.id, width: widths.get(item.id)!}));

const collapsedIds = computed<ReadonlySet<string>>(() => {
    // 还没量到（首次渲染、没有布局的环境）时不收；量到宽度 0 的项不占位，不参与计数。
    if (barWidth.value === 0 || [...leftItems.value, ...rightItems.value].some((item) => !widths.has(item.id))) return new Set();
    return new Set(collapsedItems({
        left: sized(leftItems.value),
        right: sized(rightItems.value),
        reserved: hasReminders.value ? reservedWidth(sized(leftItems.value)[0]?.width ?? 0) : 0,
        available: barWidth.value - PADDING,
        gap: GAP,
        moreWidth: MORE_WIDTH,
    }));
});
/**
 * 给提醒块留的宽。宿主提醒放不下时被省略号截断，不去挤数据项：让左边第一项（`keep`，收项时最后一个收的）与“…”留得下，
 * 超出的从宿主提醒那一组里扣；断线、等重发这类提醒不扣，仍按自然宽度算。
 */
function reservedWidth(keep: number): number {
    const fixed = remindersWidth.value - hostRemindersWidth.value;
    const room = barWidth.value - PADDING - (keep > 0 ? keep + GAP : 0) - GAP - MORE_WIDTH - fixed;
    return fixed + Math.min(hostRemindersWidth.value, Math.max(0, room));
}
/** 收起的项按呈现顺序列在“…”的悬停里。 */
const collapsedText = computed(() => [...leftItems.value, ...rightItems.value].filter((item) => collapsedIds.value.has(item.id)).map(textOf).join(" · "));
/** 量到宽度 0 的项不占位：同收起的槽一样脱离文档流，不白占一个间距。 */
const isEmpty = (id: string): boolean => widths.get(id) === 0;
/** 右边一块：有占位的项，或左边有项收起要放“…”时才画；空着画出来会多占一个间距。 */
const showsRight = computed(() => rightItems.value.some((item) => !isEmpty(item.id)) || collapsedIds.value.size > 0);

// ─── 右键菜单 ───────────────────────────────────────────────────────────

const menu = ref({open: false, x: 0, y: 0});
/** 打开菜单时焦点在哪：菜单把焦点拿走，选了项、Esc、Tab 关闭时还回去（点到菜单外时焦点已跟着用户走了，不抢）。 */
let opener: HTMLElement | null = null;
function onMenuClose(reason: "select" | "outside" | "escape" | "tab"): void {
    if (reason !== "outside" && opener?.isConnected) opener.focus();
    opener = null;
}
function onContextMenu(event: MouseEvent): void {
    if (props.statusLine === undefined) return;
    event.preventDefault();
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menu.value = {open: true, x: event.clientX, y: event.clientY};
}
const menuItems = computed<ContextMenuItem[]>(() => [
    ...[...resolved.value.left, ...resolved.value.right].map((item): ContextMenuItem => ({
        label: item.source === undefined ? text(item.title) : `${text(item.title)} · ${t("status.line.plugin")}`,
        type: "checkbox",
        checked: item.visible,
        ...(item.description === undefined ? {} : {title: text(item.description)}),
        action: () => emit("toggle", item.id),
    })),
    {separator: true},
    {label: t("status.line.settings"), iconClass: "i-lucide-settings", action: () => emit("openSettings")},
]);
</script>

<template>
    <div :ref="bindBar" class="acv-status" data-agent-status @contextmenu="onContextMenu">
        <div class="acv-status__left">
            <span
                v-for="item in leftItems"
                :key="item.id"
                :ref="(element) => bindSlot('left', item.id, element)"
                class="acv-status__slot"
                :class="{'is-collapsed': collapsedIds.has(item.id), 'is-empty': isEmpty(item.id)}"
                :data-status-item="item.id"
            >
                <AgentStatusItem :id="item.id" :ctx="props.ctx" :host="hostComponents.get(item.id)" @inspect="emit('inspect')" />
            </span>
            <!-- 提醒不收缩、量自然宽；放不下的部分由左边整块裁掉（最后才截断）。 -->
            <span v-if="hasReminders || lingering" :ref="bindReminders" class="acv-status__reminders" data-status-reminders>
                <span v-if="phase !== null" class="acv-status__phase" :data-tone="phase.tone" data-status-phase>
                    <span v-if="phase.tone === 'wait'" class="acv-status__dot" aria-hidden="true" />
                    <Spinner v-else-if="phase.spin" size="sm" :label="phase.text" />
                    <span>{{ phase.text }}</span>
                </span>
                <span v-if="costWarned" class="acv-status__flag is-warn" data-status-cost-warned>{{ t("status.costWarned") }}</span>
                <span v-if="disconnected" class="acv-status__flag is-warn" data-status-connection>{{ props.ctx.connection.status === "connecting" ? t("status.connecting") : t("status.disconnected") }}</span>
                <!-- 宿主提醒：只做透明度过渡（宽度动画会让量宽的观察者反复触发）；放不下时这一组自己用省略号截断，不收进“…”。 -->
                <TransitionGroup name="acv-reminder" tag="span" class="acv-status__host-reminders" data-status-host-reminders @after-leave="onReminderLeft">
                    <span v-for="item in hostReminders" :key="item.id" class="acv-status__reminder is-warn" :data-status-reminder="item.id">
                        <button
                            v-if="item.action !== undefined"
                            type="button"
                            class="acv-status__reminder-action"
                            :class="{'is-disabled': item.action.disabled === true || item.action.busy === true}"
                            :aria-disabled="item.action.disabled === true || item.action.busy === true ? 'true' : undefined"
                            :aria-busy="item.action.busy === true ? 'true' : undefined"
                            :title="item.action.label"
                            data-status-reminder-action
                            @click="actOn(item)"
                        >
                            <Spinner v-if="item.action.busy === true" size="sm" :label="item.action.label" />
                            <span class="acv-status__reminder-text">{{ item.text }}</span>
                            <span class="acv-status__reminder-label">{{ item.action.label }}</span>
                        </button>
                        <span v-else class="acv-status__reminder-text">{{ item.text }}</span>
                    </span>
                </TransitionGroup>
            </span>
        </div>
        <!-- 读屏播报区：常驻，宿主提醒出现与消失时写一句。 -->
        <span class="sr-only" role="status" data-status-live>{{ announcement }}</span>
        <div v-if="showsRight" class="acv-status__right" data-status-right>
            <Tooltip v-if="collapsedIds.size > 0" :text="collapsedText" side="top">
                <span class="acv-status__more" tabindex="0" :aria-label="collapsedText" data-status-more><span class="i-lucide-ellipsis" aria-hidden="true" /></span>
            </Tooltip>
            <span
                v-for="item in rightItems"
                :key="item.id"
                :ref="(element) => bindSlot('right', item.id, element)"
                class="acv-status__slot"
                :class="{'is-collapsed': collapsedIds.has(item.id), 'is-empty': isEmpty(item.id)}"
                :data-status-item="item.id"
            >
                <AgentStatusItem :id="item.id" :ctx="props.ctx" :host="hostComponents.get(item.id)" @inspect="emit('inspect')" />
            </span>
        </div>
        <ContextMenu
            v-if="props.statusLine !== undefined"
            :open="menu.open"
            :x="menu.x"
            :y="menu.y"
            :items="menuItems"
            @request-close="onMenuClose"
            @update:open="menu = {...menu, open: $event}"
        />
    </div>
</template>

<style scoped>
.acv-status {
    position: relative;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 24px;
    padding: 0 12px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
}

/* 左边占剩下的宽；放不下的部分裁掉（数据项先由脚本收起，最后才裁到提醒）。 */
.acv-status__left {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 6px;
    /* 裁剪的边往外让一点：圆环能点，焦点环要看得见。 */
    margin: -4px 0 -4px -4px;
    padding: 4px 0 4px 4px;
    overflow: hidden;
}

.acv-status__reminders {
    display: inline-flex;
    /* 能压：宿主提醒那一组放不下时自己截断；其余的块不收缩。收项的计算量的是不压时的宽度（`measureReminders`）。 */
    min-width: 0;
    flex-shrink: 1;
    align-items: center;
    gap: 6px;
}

.acv-status__reminders > :not([data-status-host-reminders]) {
    flex-shrink: 0;
}

/* 一组宿主提醒排在一行：块是不可分的内联元素，放不下的整块被省略号替掉，不从中间切开。 */
.acv-status__host-reminders {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-status__reminder {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    vertical-align: middle;
}

.acv-status__reminder + .acv-status__reminder {
    margin-inline-start: 6px;
}

.acv-status__reminder.is-warn {
    color: var(--status-warning);
}

.acv-status__reminder-action {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    margin: 0 -4px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

.acv-status__reminder-action:hover:not(.is-disabled) {
    background: var(--bg-hover);
}

.acv-status__reminder-action:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}

.acv-status__reminder-action.is-disabled {
    cursor: default;
    opacity: 0.6;
}

.acv-status__reminder-label {
    flex-shrink: 0;
    text-decoration: underline;
}

.acv-reminder-enter-active,
.acv-reminder-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-reminder-enter-from,
.acv-reminder-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .acv-reminder-enter-active,
    .acv-reminder-leave-active {
        transition: none;
    }
}

.acv-status__phase {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
}

.acv-status__phase[data-tone="warn"],
.acv-status__flag.is-warn {
    color: var(--status-warning);
}

.acv-status__phase[data-tone="wait"] {
    color: var(--accent-text);
}

.acv-status__flag {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.acv-status__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
}

/* 右边的项不收缩；放不下的由脚本收起：收起的项仍在页面里（量得到宽度）但不占位、看不见。 */
.acv-status__right {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

.acv-status__slot {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
}

/* 收起的槽仍要能量宽：脱离文档流并贴到状态栏左缘，宽度不超过状态栏，不撑出横向滚动。量到宽度 0 的槽同样脱离，不白占一个间距。 */
.acv-status__slot.is-collapsed,
.acv-status__slot.is-empty {
    position: absolute;
    inset-inline-start: 0;
    visibility: hidden;
    pointer-events: none;
}

.acv-status__more {
    display: inline-flex;
    width: 16px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 3px;
    cursor: default;
}

.acv-status__more:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}
</style>
