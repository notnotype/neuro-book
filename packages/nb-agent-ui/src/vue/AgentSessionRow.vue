<script lang="ts">
/** 行首的展开箭头：下面收着什么、开着没有。 */
export type AgentSessionRowCrew = {
    readonly open: boolean;
    /** 读屏名，也是悬停提示。 */
    readonly label: string;
    readonly controls?: string;
    /** 落在按钮上的 `data-*`。 */
    readonly attrs?: Readonly<Record<string, string>>;
};
</script>

<script setup lang="ts">
/**
 * 名单里的一行（同名 .md）：Bot、它名下的聊天与活、普通会话和子代理都用它，28px 一行。纯展示，点击由调用方在打开按钮上接。
 */
import {computed, useAttrs} from "vue";

import type {AgentHostView, AgentSessionListItem} from "../types";
import AgentHostMark from "./AgentHostMark.vue";
import AgentSessionLamp from "./AgentSessionLamp.vue";
import {useAgentText} from "./text";

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    title: string;
    /** 写好的时间；没有为空串。 */
    time: string;
    icon?: string;
    avatar?: string | null;
    initial?: string | null;
    /** 行首图标的悬停说明（Profile 的名字）。 */
    iconTitle?: string;
    /** 由谁托管；不给时这一列空着。 */
    host?: AgentHostView | null;
    status?: AgentSessionListItem["status"];
    /** 这一行亮起；不给时按 `status`。收着、下面有在等的给 true，下面展开着由那一行自己亮时给 false，一次等待只亮一行。 */
    lit?: boolean;
    /** 补充说明：只进悬停提示，行上不写。 */
    summary?: string;
    /** 标题后面淡写的一句；放不下就截掉。 */
    aside?: string;
    unread?: boolean;
    unreadLabel?: string;
    count?: number;
    current?: boolean;
    archived?: boolean;
    dimmed?: boolean;
    crew?: AgentSessionRowCrew | null;
    /** 第几层：每层往里缩一格。 */
    level?: number;
    /** 名字用正文色（Bot、父会话）。 */
    strong?: boolean;
    /** 从别处指过来的那一行。 */
    highlight?: boolean;
}>(), {icon: "i-lucide-message-circle", avatar: null, initial: null, iconTitle: undefined, host: null, status: "idle", lit: undefined, summary: "", aside: "", unread: false, unreadLabel: undefined, count: 0, current: false, archived: false, dimmed: false, crew: null, level: 0, strong: false, highlight: false});

const emit = defineEmits<{
    "toggle-crew": [];
    "avatar-error": [event: Event];
    click: [event: MouseEvent];
    contextmenu: [event: MouseEvent];
    keydown: [event: KeyboardEvent];
}>();
const slots = defineSlots<{
    /** 标题后面的小标记。 */
    mark?(): unknown;
    /** 打开按钮里只给读屏的补充。 */
    note?(): unknown;
    /** 悬停时占时间与灯那一段的操作。 */
    ops?(): unknown;
}>();

const {t} = useAgentText();
const attrs = useAttrs();
/** `class` 落在整行上，其余（`data-*`、事件）落在打开按钮上。 */
const rowAttrs = computed(() => ({class: attrs.class, style: attrs.style as string | undefined}));
const openAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== "class" && key !== "style")));
const hint = computed(() => (props.summary === "" ? props.title : `${props.title}\n${props.summary}`));
</script>

<template>
    <div
        v-bind="rowAttrs"
        class="acv-row"
        :class="{'is-current': props.current, 'is-waiting': props.lit ?? props.status === 'waiting', 'is-unread': props.unread, 'is-archived': props.archived, 'is-dimmed': props.dimmed, 'is-strong': props.strong, 'is-highlight': props.highlight, 'has-ops': slots.ops !== undefined}"
        :style="{'--acv-row-level': props.level}"
        :data-row-status="props.status"
        :data-row-level="props.level"
    >
        <button
            type="button"
            class="acv-row__open nb-ui-focus-ring-inset"
            :aria-current="props.current ? 'true' : undefined"
            v-bind="openAttrs"
            @click="emit('click', $event)"
            @contextmenu="emit('contextmenu', $event)"
            @keydown="emit('keydown', $event)"
        >
            <span class="acv-row__lead" :title="props.iconTitle">
                <img v-if="props.avatar !== null" :src="props.avatar" alt="" class="acv-row__avatar" @error="emit('avatar-error', $event)">
                <span v-else-if="props.initial !== null" class="acv-row__avatar acv-row__initial" aria-hidden="true">{{ props.initial }}</span>
                <span v-else :class="props.icon" class="acv-row__icon" aria-hidden="true" />
            </span>
            <span class="acv-row__title" :title="hint" data-row-title>{{ props.title }}</span>
            <slot name="mark" />
            <span v-if="props.aside !== ''" class="acv-row__aside" data-row-summary>{{ props.aside }}</span>
            <span v-if="props.archived" class="acv-row__archived">{{ t("panel.archivedTag") }}</span>
            <slot name="note" />
            <span class="acv-row__host"><AgentHostMark v-if="props.host !== null" :host="props.host" /></span>
            <span class="acv-row__time">{{ props.time }}</span>
            <AgentSessionLamp class="acv-row__lamp" :status="props.status" :unread="props.unread" :unread-label="props.unreadLabel" :count="props.count" />
        </button>
        <button
            v-if="props.crew !== null"
            type="button"
            class="acv-row__crew nb-ui-focus-ring-inset"
            :class="{'is-open': props.crew.open}"
            :aria-expanded="props.crew.open"
            :aria-controls="props.crew.controls"
            :title="props.crew.label"
            v-bind="props.crew.attrs"
            data-row-crew
            @click="emit('toggle-crew')"
        >
            <span class="i-lucide-chevron-right acv-row__crew-turn" aria-hidden="true" />
            <span class="sr-only">{{ props.crew.label }}</span>
        </button>
        <span v-if="slots.ops !== undefined" class="acv-row__ops"><slot name="ops" /></span>
    </div>
</template>

<style scoped>
.acv-row {
    /* 等用户的光：警示色往琥珀提亮，直接淡化警示色在纸面上会发粉发棕。 */
    --acv-row-glow: oklch(from var(--status-warning-accent, var(--status-warning)) max(l, 0.74) c max(h, 66));
    --acv-row-inset: calc(var(--acv-row-level, 0) * 20px);
    position: relative;
    flex-shrink: 0;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

/* 光从右端的灯那里漫出来，到标题前就散尽，整行不铺色。 */
.acv-row::before {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: radial-gradient(110px 32px at calc(100% - 14px) 50%, color-mix(in srgb, var(--acv-row-glow) 17%, transparent), transparent);
    content: "";
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.acv-row.is-waiting::before {
    opacity: 1;
}

.acv-row:not(.is-waiting):hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.acv-row.is-current {
    background: color-mix(in srgb, var(--accent-main) 10%, color-mix(in srgb, var(--text-main) 3%, transparent));
}

.acv-row.is-highlight {
    background: var(--accent-bg);
}

.acv-row__open {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    height: 28px;
    padding: 0 6px 0 calc(20px + var(--acv-row-inset));
    border: 0;
    border-radius: inherit;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    cursor: pointer;
}

.acv-row__lead {
    display: inline-flex;
    flex: 0 0 20px;
    align-items: center;
    justify-content: center;
    height: 20px;
    margin-inline-end: 7px;
}

.acv-row__icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-row__avatar {
    width: 20px;
    height: 20px;
    border-radius: 6px;
    object-fit: cover;
}

.acv-row__initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
}

.acv-row__title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-strong .acv-row__title,
.is-current .acv-row__title,
.is-unread .acv-row__title {
    color: var(--text-main);
}

.is-unread .acv-row__title {
    font-weight: var(--weight-strong);
}

.is-archived .acv-row__title,
.is-dimmed .acv-row__title {
    color: var(--text-muted);
}

.is-archived .acv-row__lead {
    filter: grayscale(1);
    opacity: 0.7;
}

.acv-row__aside {
    flex: 1 1 0;
    min-width: 0;
    margin-inline-start: 8px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-row__archived {
    flex-shrink: 0;
    margin-inline-start: 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

/* 右端三列定宽：托管、时间、灯，上下各行都在同一条竖线上。 */
.acv-row__host {
    display: inline-flex;
    flex: 0 0 16px;
    margin-inline: auto 0;
    padding-inline-start: 8px;
    box-sizing: content-box;
}

.acv-row__time {
    flex: 0 0 auto;
    min-width: 42px;
    padding-inline-start: 4px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    text-align: end;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-row__lamp {
    margin-inline-start: 5px;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-row__crew {
    position: absolute;
    top: 4px;
    left: calc(1px + var(--acv-row-inset));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-tag);
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-row__crew:hover {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

.acv-row__crew-turn {
    width: 12px;
    height: 12px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-row__crew.is-open .acv-row__crew-turn {
    transform: rotate(90deg);
}

/* 悬停、键盘走到或菜单开着时盖在时间与灯的位置上，它们让位；触屏上一直露着。 */
.acv-row__ops {
    position: absolute;
    top: 2px;
    right: 4px;
    display: inline-flex;
    align-items: center;
    height: 24px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-row:hover > .acv-row__ops,
.acv-row:has(:focus-visible) > .acv-row__ops,
.acv-row.is-menu > .acv-row__ops,
.acv-row__ops:has([data-state="open"]) {
    opacity: 1;
    pointer-events: auto;
}

.has-ops:hover :is(.acv-row__time, .acv-row__lamp),
.has-ops:has(:focus-visible) :is(.acv-row__time, .acv-row__lamp),
.has-ops.is-menu :is(.acv-row__time, .acv-row__lamp),
.has-ops:has(> .acv-row__ops [data-state="open"]) :is(.acv-row__time, .acv-row__lamp) {
    opacity: 0;
}

@media (hover: none) {
    .acv-row__ops {
        opacity: 1;
        pointer-events: auto;
    }

    .has-ops :is(.acv-row__time, .acv-row__lamp) {
        opacity: 0;
    }
}
</style>
