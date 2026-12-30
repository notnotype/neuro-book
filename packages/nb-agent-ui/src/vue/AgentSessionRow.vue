<script lang="ts">
/** 第二行右端的展开钮：下面收着几项、是哪几家。 */
export type AgentSessionRowCrew = {
    /** 还没读到时为 null，不写数。 */
    readonly count: number | null;
    readonly open: boolean;
    /** 读屏名。 */
    readonly label: string;
    /** 至多画三枚小徽章。 */
    readonly icons?: readonly string[];
    readonly controls?: string;
    /** 下面有在等用户的。 */
    readonly waiting?: boolean;
    /** 落在按钮上的 `data-*`。 */
    readonly attrs?: Readonly<Record<string, string>>;
};
</script>

<script setup lang="ts">
/**
 * 名单里的一行（同名 .md）：会话面板、会话列表、Bot 与对话的混排名单都用它，徽章、标题、时间才在同一条纵轴上。纯展示，点击由调用方在打开按钮上接。
 */
import {computed, useAttrs} from "vue";

import type {AgentSessionListItem} from "../types";
import AgentSessionBadge from "./AgentSessionBadge.vue";
import {useAgentText} from "./text";

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    title: string;
    /** 写好的时间；没有为空串。 */
    time: string;
    icon?: string;
    avatar?: string | null;
    initial?: string | null;
    /** 徽章的悬停说明（Profile、引擎的名字）。 */
    iconTitle?: string;
    status?: AgentSessionListItem["status"];
    /** 自己或下面收着的在等用户：整行亮起。 */
    lit?: boolean;
    summary?: string;
    /** 第二行的话已经说了在做什么：不再写状态名。 */
    stated?: boolean;
    unread?: boolean;
    unreadLabel?: string;
    /** 第二行右端的未读数；0 不写。 */
    count?: number;
    current?: boolean;
    archived?: boolean;
    dimmed?: boolean;
    /** 昨天及更早：只画一行。 */
    compact?: boolean;
    crew?: AgentSessionRowCrew | null;
    /** 名字加重（Bot）。 */
    strong?: boolean;
}>(), {icon: undefined, avatar: null, initial: null, iconTitle: undefined, status: "idle", lit: false, summary: "", stated: false, unread: false, unreadLabel: undefined, count: 0, current: false, archived: false, dimmed: false, compact: false, crew: null, strong: false});

const emit = defineEmits<{"toggle-crew": []; "avatar-error": [event: Event]}>();
const slots = defineSlots<{
    /** 标题后面的小标记。 */
    mark?(): unknown;
    /** 打开按钮里只给读屏的补充。 */
    note?(): unknown;
    /** 悬停时占时间位置的操作。 */
    ops?(): unknown;
}>();

const {t} = useAgentText();
const attrs = useAttrs();
/** `class` 落在整行上，其余（`data-*`、事件）落在打开按钮上。 */
const rowAttrs = computed(() => ({class: attrs.class, style: attrs.style as string | undefined}));
const openAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "class" && key !== "style")));

/** 等用户的那种不写字，由整行的亮与圈说；读屏名写在圈上。 */
const word = computed(() => (props.status === "idle" || props.status === "waiting" || (props.stated && !props.compact) ? null : t(`panel.state.${props.status}`)));
const badgeTitle = computed(() => [props.iconTitle, props.status === "waiting" ? t("panel.state.waiting") : ""].filter((part) => part !== undefined && part !== "").join(" · ") || undefined);
const crewIcons = computed(() => (props.crew?.icons ?? []).slice(0, props.compact ? 2 : 3));
/** 展开钮与打开按钮并列、盖在上面，所以要在行里给它留出同样宽的一块。 */
const crewWidth = computed(() => (props.crew === null ? 0 : (props.crew.count === null ? 21 : 24 + String(props.crew.count).length * 8) + (crewIcons.value.length === 0 ? 0 : 5 + 11 * crewIcons.value.length)));
</script>

<template>
    <div
        v-bind="rowAttrs"
        class="acv-row"
        :class="{'is-current': props.current, 'is-waiting': props.lit || props.status === 'waiting', 'is-unread': props.unread, 'is-archived': props.archived, 'is-dimmed': props.dimmed, 'is-compact': props.compact, 'is-strong': props.strong, 'has-ops': slots.ops !== undefined}"
        :data-row-status="props.status"
    >
        <button type="button" class="acv-row__open nb-ui-focus-ring-inset" :aria-current="props.current ? 'true' : undefined" v-bind="openAttrs">
            <span class="acv-row__slot">
                <Transition name="acv-row-fade">
                    <span v-if="props.unread" class="acv-row__dot" data-row-unread><span class="sr-only">{{ props.unreadLabel ?? t("panel.unread") }}</span></span>
                </Transition>
            </span>
            <span class="acv-row__badge" :title="badgeTitle">
                <AgentSessionBadge :icon="props.icon" :avatar="props.avatar" :initial="props.initial" :status="props.status" :status-label="props.status === 'waiting' ? t('panel.state.waiting') : null" :size="props.compact ? 'sm' : 'md'" @avatar-error="emit('avatar-error', $event)" />
            </span>
            <span class="acv-row__body">
                <span class="acv-row__line">
                    <span class="acv-row__title" :title="props.title" data-row-title>{{ props.title }}</span>
                    <slot name="mark" />
                    <template v-if="props.compact">
                        <span v-if="word !== null" class="acv-row__state" data-row-state>{{ word }}</span>
                        <span v-if="props.archived" class="acv-row__archived">{{ t("panel.archivedTag") }}</span>
                        <span v-if="props.crew !== null" class="acv-row__crew-room" :style="{width: `${crewWidth}px`}" />
                    </template>
                    <span class="acv-row__time">{{ props.time }}</span>
                </span>
                <span v-if="!props.compact" class="acv-row__line acv-row__line--second">
                    <span v-if="word !== null" class="acv-row__state" data-row-state>{{ word }}</span>
                    <span class="acv-row__summary" data-row-summary>{{ props.summary }}</span>
                    <span v-if="props.archived" class="acv-row__archived">{{ t("panel.archivedTag") }}</span>
                    <span v-if="props.count > 0" class="acv-row__count" data-row-count>{{ props.count > 99 ? "99+" : props.count }}</span>
                    <span v-if="props.crew !== null" class="acv-row__crew-room" :style="{width: `${crewWidth}px`}" />
                </span>
                <slot name="note" />
            </span>
        </button>
        <button
            v-if="props.crew !== null"
            type="button"
            class="acv-row__crew nb-ui-focus-ring-inset"
            :class="{'is-open': props.crew.open, 'is-waiting': props.crew.waiting === true && !props.crew.open}"
            :style="{width: `${crewWidth}px`}"
            :aria-expanded="props.crew.open"
            :aria-controls="props.crew.controls"
            :title="props.crew.label"
            v-bind="props.crew.attrs"
            data-row-crew
            @click="emit('toggle-crew')"
        >
            <span v-if="crewIcons.length > 0" class="acv-row__crew-icons" aria-hidden="true">
                <AgentSessionBadge v-for="(crewIcon, index) in crewIcons" :key="index" :icon="crewIcon" size="2xs" />
            </span>
            <span v-if="props.crew.count !== null" class="acv-row__crew-count" aria-hidden="true">{{ props.crew.count }}</span>
            <span class="i-lucide-chevron-down acv-row__crew-turn" aria-hidden="true" />
            <span class="sr-only">{{ props.crew.label }}</span>
        </button>
        <span v-if="slots.ops !== undefined" class="acv-row__ops"><slot name="ops" /></span>
    </div>
</template>

<style scoped>
.acv-row {
    --acv-row-paper: var(--surface-elevated, var(--panel-surface));
    position: relative;
    border-radius: 9px;
    transition: background-color var(--motion-base) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout);
}

.acv-row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* 等用户：整行一层暖琥珀的底加一圈细边，不写字、不另占一行。 */
.acv-row.is-waiting {
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 20%, transparent);
}

.acv-row.is-waiting:hover {
    background: color-mix(in srgb, var(--status-warning) 14%, transparent);
}

/* 选中：一张微微抬起的暖纸。 */
.acv-row.is-current {
    background: var(--acv-row-paper);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.acv-row.is-current.is-waiting {
    background: color-mix(in srgb, var(--status-warning) 9%, var(--acv-row-paper));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--status-warning) 30%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

.acv-row__open {
    display: flex;
    align-items: center;
    width: 100%;
    height: 52px;
    padding: 0 10px 0 0;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
}

.is-compact > .acv-row__open {
    height: 34px;
}

/* 未读点的固定一格：有没有点，徽章与标题都在原地。 */
.acv-row__slot {
    display: inline-flex;
    flex: 0 0 14px;
    align-items: center;
    justify-content: center;
}

.acv-row__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
}

.acv-row-fade-enter-active,
.acv-row-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-row-fade-enter-from,
.acv-row-fade-leave-to {
    opacity: 0;
}

/* 单行里的徽章小一号，仍居中在同一格里，标题的起点不变。 */
.acv-row__badge {
    display: inline-flex;
    flex: 0 0 28px;
    align-items: center;
    justify-content: center;
}

.is-archived .acv-row__badge {
    filter: grayscale(1);
    opacity: 0.72;
}

.acv-row__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    padding-inline-start: 11px;
}

.acv-row__line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 20px;
}

.acv-row__line--second {
    height: 18px;
    font-size: var(--text-xs);
}

.acv-row__title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-compact .acv-row__title {
    color: var(--text-secondary);
    font-weight: var(--weight-normal);
}

.is-strong .acv-row__title,
.is-unread .acv-row__title {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.is-current .acv-row__title {
    color: var(--text-main);
}

.is-archived .acv-row__title,
.is-dimmed .acv-row__title {
    color: var(--text-muted);
}

.acv-row__time {
    flex-shrink: 0;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 单行里的展开钮排在时间左边：时间占定宽，钮的位置不随日期长短变。 */
.is-compact .acv-row__time {
    min-width: 52px;
    text-align: end;
}

.acv-row__summary {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-row__state {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

[data-row-status="running"] .acv-row__state {
    color: var(--status-info);
}

[data-row-status="error"] .acv-row__state {
    color: var(--status-danger);
}

.acv-row__archived {
    flex-shrink: 0;
    padding: 0 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--status-warning) 6%, color-mix(in srgb, var(--text-main) 5%, transparent));
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.acv-row__count {
    flex-shrink: 0;
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
}

.acv-row__crew-room {
    flex-shrink: 0;
    margin-inline-end: -5px;
}

.is-compact .acv-row__crew-room {
    margin-inline-end: 0;
}

.acv-row__crew {
    position: absolute;
    right: 5px;
    bottom: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    height: 20px;
    padding: 0 5px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-2xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.is-compact > .acv-row__crew {
    right: 68px;
    bottom: 7px;
}

.acv-row__crew:hover,
.acv-row__crew.is-open {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

.acv-row__crew.is-waiting {
    color: var(--status-warning);
}

.acv-row__crew-icons {
    display: inline-flex;
    margin-inline-end: 2px;
}

.acv-row__crew-icons > * + * {
    margin-inline-start: -5px;
}

.acv-row__crew-count {
    font-variant-numeric: tabular-nums;
}

.acv-row__crew-turn {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-row__crew.is-open .acv-row__crew-turn {
    transform: rotate(180deg);
}

/* 悬停、键盘走到或菜单开着时出现在时间的位置上，时间让位；触屏上一直露着。 */
.acv-row__ops {
    position: absolute;
    top: 3px;
    right: 5px;
    display: inline-flex;
    align-items: center;
    gap: 1px;
    height: 24px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.is-compact > .acv-row__ops {
    top: 5px;
}

.acv-row:hover > .acv-row__ops,
.acv-row:focus-within > .acv-row__ops,
.acv-row.is-menu > .acv-row__ops,
.acv-row__ops:has([data-state="open"]) {
    opacity: 1;
    pointer-events: auto;
}

.has-ops:hover .acv-row__time,
.has-ops:focus-within .acv-row__time,
.has-ops.is-menu .acv-row__time,
.has-ops:has(> .acv-row__ops [data-state="open"]) .acv-row__time {
    opacity: 0;
}

@media (hover: none) {
    .acv-row__ops {
        opacity: 1;
        pointer-events: auto;
    }

    .has-ops .acv-row__time {
        opacity: 0;
    }
}
</style>
