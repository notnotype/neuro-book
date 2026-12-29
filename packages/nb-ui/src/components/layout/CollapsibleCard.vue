<script setup lang="ts">
/**
 * @deprecated 新页面直接用 L2 `Collapsible` 动效原语 + L1 令牌与 Tailwind 原子排版自由绘制卡片外壳，不再复用带重度 scoped CSS 的封闭卡片壳。旧调用方暂保持兼容。
 */
import {computed} from "vue";

import Spinner from "../display/Spinner.vue";
import Collapsible from "./Collapsible.vue";

export type CollapsibleCardStatus = "running" | "waiting" | "success" | "error" | "neutral";

const props = withDefaults(defineProps<{
    /** 头部最左的图标 class；不给就没有图标，标题顶到左边。 */
    icon?: string;
    title: string;
    subtitle?: string;
    /** 副标题悬停显示的完整文字（例如剥离前缀前的原始地址）；省略时不设 title。 */
    subtitleTitle?: string;
    status?: CollapsibleCardStatus;
    expanded?: boolean;
    /** 运行中转圈的无障碍名称；不传时用 Spinner 的缺省文字。 */
    runningLabel?: string;
    /** 正文贴边：不留内边距，与头部之间画一条细分隔线；正文自己是满宽的块（`CodeBlock` 的 `bare`）时用，免得卡片里再套一层框。 */
    flush?: boolean;
}>(), {
    icon: undefined,
    subtitle: "",
    subtitleTitle: undefined,
    status: "neutral",
    expanded: undefined,
    runningLabel: undefined,
    flush: false,
});

const emit = defineEmits<{
    (e: "update:expanded", expanded: boolean): void;
}>();

defineSlots<{
    default?: () => unknown;
    actions?: () => unknown;
}>();

const collapsible = computed(() => props.expanded !== undefined);
const bodyVisible = computed(() => props.expanded !== false);
const statusIcon = computed(() => {
    switch (props.status) {
        case "success": return "i-lucide-check";
        case "error": return "i-lucide-circle-alert";
        case "waiting": return "i-lucide-circle-pause";
        default: return "";
    }
});
</script>

<template>
    <div class="nb-collapsible-card" :data-status="props.status">
        <div class="nb-collapsible-card__head">
            <component
                :is="collapsible ? 'button' : 'div'"
                :type="collapsible ? 'button' : undefined"
                class="nb-collapsible-card__trigger nb-ui-focus-ring-inset"
                :aria-expanded="collapsible ? props.expanded : undefined"
                @click="collapsible && emit('update:expanded', !props.expanded)"
            >
                <span v-if="props.icon !== undefined" :class="[props.icon, 'nb-collapsible-card__icon']" aria-hidden="true" />
                <span class="nb-collapsible-card__title" :title="props.title">{{ props.title }}</span>
                <span v-if="props.subtitle" class="nb-collapsible-card__subtitle" :title="props.subtitleTitle || undefined">{{ props.subtitle }}</span>
                <Spinner v-if="props.status === 'running'" size="sm" v-bind="props.runningLabel === undefined ? {} : {label: props.runningLabel}" class="nb-collapsible-card__spinner" />
                <span v-else-if="statusIcon" :class="[statusIcon, 'nb-collapsible-card__status']" aria-hidden="true" />
                <!-- 一个箭头转 90 度，不是两个图标互换：互换没有过渡，转角与正文的高度过渡同步。 -->
                <span v-if="collapsible" class="i-lucide-chevron-right nb-collapsible-card__chevron" :data-expanded="props.expanded ? '' : undefined" aria-hidden="true" />
            </component>
            <div v-if="$slots.actions" class="nb-collapsible-card__actions">
                <slot name="actions" />
            </div>
        </div>
        <!-- 正文的出现与消失走 Collapsible 的高度与透明度过渡（减弱动效时只淡入淡出）；没传 expanded 时一直是开的，首次挂载不播入场。 -->
        <Collapsible v-if="$slots.default" :open="bodyVisible">
            <div class="nb-collapsible-card__body" :class="props.flush ? 'nb-collapsible-card__body--flush' : ''">
                <slot />
            </div>
        </Collapsible>
    </div>
</template>

<style scoped>
.nb-collapsible-card {
    min-width: 0;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: var(--radius-control);
}

.nb-collapsible-card[data-status="error"] {
    border-color: var(--status-danger-border);
}

.nb-collapsible-card__head {
    display: flex;
    align-items: center;
    min-width: 0;
}

.nb-collapsible-card__trigger {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 6px 8px;
    border-radius: inherit;
    color: var(--text-main);
    font-size: var(--text-xs);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

button.nb-collapsible-card__trigger:hover {
    background: var(--bg-hover);
}

.nb-collapsible-card__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

/* 摘要没有基准宽度、先收完；还放不下时标题才截断，不把状态与箭头挤出卡片。 */
.nb-collapsible-card__title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-medium);
}

.nb-collapsible-card__subtitle {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-collapsible-card__spinner,
.nb-collapsible-card__status,
.nb-collapsible-card__chevron {
    flex-shrink: 0;
    margin-left: auto;
}

.nb-collapsible-card__subtitle + .nb-collapsible-card__spinner,
.nb-collapsible-card__subtitle + .nb-collapsible-card__status,
.nb-collapsible-card__subtitle + .nb-collapsible-card__chevron {
    margin-left: 0;
}

.nb-collapsible-card__status,
.nb-collapsible-card__chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.nb-collapsible-card__chevron {
    transition: transform var(--motion-fast) var(--ease-layout);
}

.nb-collapsible-card__chevron[data-expanded] {
    transform: rotate(90deg);
}

.nb-collapsible-card[data-status="success"] .nb-collapsible-card__status {
    color: var(--status-success);
}

.nb-collapsible-card[data-status="error"] .nb-collapsible-card__status {
    color: var(--status-danger);
}

.nb-collapsible-card[data-status="waiting"] .nb-collapsible-card__status {
    color: var(--status-warning);
}

.nb-collapsible-card__actions {
    display: flex;
    flex-shrink: 0;
    gap: 2px;
    padding-right: 6px;
}

.nb-collapsible-card__body {
    padding: 0 8px 8px;
    font-size: var(--text-xs);
}

/* 贴边的正文：里面的块自己满宽，下角跟着卡片的圆角裁，上沿一条分隔线。 */
.nb-collapsible-card__body--flush {
    padding: 0;
    overflow: hidden;
    border-top: var(--border-w, 1px) solid var(--divider);
    border-end-start-radius: calc(var(--radius-control) - var(--border-w, 1px));
    border-end-end-radius: calc(var(--radius-control) - var(--border-w, 1px));
}
</style>
