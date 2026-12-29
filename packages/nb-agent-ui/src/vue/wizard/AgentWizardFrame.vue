<script setup lang="ts">
/**
 * 审批与提问向导共用的外框（见同名 `.md`）：标题行、内部滚动的内容区、底部的按钮。磨砂表面与其它浮层相同，用浮层外框类，
 * 所以这里不写模糊（packages/nb-ui/docs/ui-development-spec.md 的浮层表）。
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, onUpdated, ref} from "vue";
import {IconButton} from "@notnotype/nb-ui/components";

import {useAgentText} from "../host";
import {formatDisplayAddress} from "./display-address";
import {dockFrameKey, sourceLine} from "./dock-frame";

const props = defineProps<{
    icon: string;
    title: string;
    /** 标题后面的路径或对象名（自动隐藏内部 scheme 前缀，完整原值留在悬停提示里）。 */
    detail?: string;
    /** “第 1 / 3 个”；只有一个时不给。 */
    count?: string;
    /** 内容可能很长：视图很矮时内容区也留够 8 行，放不下就整个框滚动。短内容不要留白。 */
    tall?: boolean;
    /** 内容就是要读的（退出计划的计划全文）：外框放宽到视图的大部分。 */
    large?: boolean;
    /** 标题允许换行（最多 3 行），用于提问卡等题干本身就是核心信息的场景，避免窄屏把问题截断。 */
    wrapTitle?: boolean;
}>();

const emit = defineEmits<{collapse: []}>();

const {t} = useAgentText();

/** 在停靠区里：标题行换成停靠区的（来源、计数、上一个与下一个、打开子会话），面换成停靠的轻阴影与输入框的圆角。 */
const dock = inject(dockFrameKey, null);
const docked = computed(() => dock?.value ?? null);
const icon = computed(() => docked.value?.source?.icon ?? props.icon);
const title = computed(() => (docked.value?.source === undefined ? props.title : sourceLine(t, docked.value.source, props.title)));
const displayDetail = computed(() => (props.detail === undefined ? "" : formatDisplayAddress(props.detail)));
/** 停靠区里两个计数都写：第几个事项、这个事项的第几题（提问有几题时）。 */
const count = computed(() => (docked.value === null ? props.count : [docked.value.count, props.count].filter((part) => part !== undefined && part !== "").join(" · ") || undefined));

// ─── 内容区滚动提示：超过六成限高滚着看时，底部露出渐隐，让人看出下面还有内容 ──

const bodyRef = ref<HTMLElement | null>(null);
const contentRef = ref<HTMLElement | null>(null);
const hasMoreBelow = ref(false);
let bodyObserver: ResizeObserver | null = null;

function syncScrollCue(): void {
    const el = bodyRef.value;
    if (el === null) {
        hasMoreBelow.value = false;
        return;
    }
    hasMoreBelow.value = el.scrollHeight - el.clientHeight - el.scrollTop > 4;
}

onMounted(() => {
    void nextTick(syncScrollCue);
    if (typeof ResizeObserver === "function") {
        bodyObserver = new ResizeObserver(syncScrollCue);
        if (bodyRef.value !== null) bodyObserver.observe(bodyRef.value);
        // 同时监听内层内容高度变化：异步 diff 加载或展开折叠区把 scrollHeight 撑高而外盒满高不变时也能立刻更新底部渐隐。
        if (contentRef.value !== null) bodyObserver.observe(contentRef.value);
    }
});

onUpdated(() => {
    syncScrollCue();
});

onBeforeUnmount(() => {
    bodyObserver?.disconnect();
    bodyObserver = null;
});
</script>

<template>
    <div class="acv-wizard-frame" :class="{'is-large': props.large, 'is-docked': docked !== null, 'is-wrap-title': props.wrapTitle}">
        <div class="acv-wizard-frame__scroll">
            <div class="acv-wizard-frame__head">
                <span :class="[icon, 'acv-wizard-frame__icon']" aria-hidden="true" />
                <span class="acv-wizard-frame__title" :title="title">{{ title }}</span>
                <span v-if="displayDetail !== ''" class="acv-wizard-frame__detail" :title="props.detail" data-wizard-detail>{{ displayDetail }}</span>
                <span class="acv-wizard-frame__spacer" />
                <span v-if="count" class="acv-wizard-frame__count" data-wizard-count>{{ count }}</span>
                <template v-if="docked !== null && docked.count !== undefined">
                    <IconButton icon-class="i-lucide-chevron-left" size="sm" :disabled="docked.previous === undefined" :title="t('wizard.previousItem')" :aria-label="t('wizard.previousItem')" data-dock-step="previous" @click="docked.previous?.()" />
                    <IconButton icon-class="i-lucide-chevron-right" size="sm" :disabled="docked.next === undefined" :title="t('wizard.nextItem')" :aria-label="t('wizard.nextItem')" data-dock-step="next" @click="docked.next?.()" />
                </template>
                <IconButton v-if="docked?.open" icon-class="i-lucide-square-arrow-out-up-right" size="sm" :title="t('dock.openSession')" :aria-label="t('dock.openSession')" data-dock-open @click="docked.open()" />
                <IconButton icon-class="i-lucide-chevron-down" size="sm" :title="t('wizard.collapse')" :aria-label="t('wizard.collapse')" data-wizard-collapse @click="emit('collapse')" />
            </div>
            <div class="acv-wizard-frame__body-wrap">
                <div ref="bodyRef" class="acv-wizard-frame__body" :class="{'is-tall': props.tall}" @scroll.passive="syncScrollCue">
                    <div ref="contentRef" class="acv-wizard-frame__content">
                        <slot />
                    </div>
                </div>
                <div v-if="hasMoreBelow" class="acv-wizard-frame__scroll-more" data-wizard-scroll-more="bottom" aria-hidden="true" />
            </div>
            <div class="acv-wizard-frame__foot">
                <slot name="foot" />
            </div>
        </div>
    </div>
</template>

<style scoped>
/* 独立挂载与嵌入态统一采用 Bot 面板分层圆角与克制纸面阴影；高度由宿主容器通过 `--acv-wizard-max-height` 约束，独立展示给足 640px 阅读空间，不再被小视口的 60cqh 压扁。 */
.acv-wizard-frame {
    --radius-panel: 16px;
    --radius-control: 12px;
    --radius-button-md: 10px;
    --radius-button-sm: 8px;
    --radius-tag: 6px;
    display: flex;
    max-height: var(--acv-wizard-max-height, 640px);
    overflow: hidden;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow:
        0 2px 10px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    font-family: var(--font-ui);
}

:root[data-nb-appearance="dark"] .acv-wizard-frame {
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent),
        0 4px 16px color-mix(in srgb, var(--shadow-color) 32%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 24%, transparent);
}

.acv-wizard-frame.is-large {
    max-height: var(--acv-wizard-max-height-large, 85cqh);
}

.acv-wizard-frame__scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.acv-wizard-frame__head {
    /* 标题与计数是框架：同步向导在消息流里，不写会继承消息流的可选；标题行里的路径芯片自己放开（nb-ui 规范的“文字能否选中”）。 */
    user-select: none;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 13px 16px 10px;
}

.acv-wizard-frame.is-wrap-title .acv-wizard-frame__head {
    align-items: flex-start;
}

.acv-wizard-frame__icon {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    color: var(--status-warning-accent, var(--status-warning));
}

.acv-wizard-frame.is-wrap-title .acv-wizard-frame__icon {
    margin-top: 3px;
}

/* 标题默认省略号截断，计数与按钮固定在右边（Spec“输入框与待处理区”）；wrapTitle 开启时允许最多 3 行折行以免截断问题。 */
.acv-wizard-frame__title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.45;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-wizard-frame.is-wrap-title .acv-wizard-frame__title {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    white-space: normal;
}

/* 停靠的面不用浮层的阴影档、圆角同输入框（design-language.md“停靠的面不用浮层的阴影档”）。 */
.acv-wizard-frame.is-docked {
    /* 限高在停靠区上，外框跟着收缩，里面内容区单层滚动。 */
    max-height: none;
    min-height: 0;
    border-radius: var(--radius-panel);
    box-shadow:
        0 1px 4px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 4%, transparent);
}

:root[data-nb-appearance="dark"] .acv-wizard-frame.is-docked {
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent),
        0 2px 10px color-mix(in srgb, var(--shadow-color) 28%, transparent);
}

.acv-wizard-frame__detail {
    min-width: 0;
    user-select: text;
    overflow: hidden;
    padding: 2px 8px;
    border-radius: var(--radius-tag);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-wizard-frame__spacer {
    flex: 1;
}

.acv-wizard-frame__count {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.acv-wizard-frame__body-wrap {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
    padding-inline: 16px;
}

.acv-wizard-frame__body {
    flex: 1 1 auto;
    min-height: 0;
    /* 仅水平留 4px 焦点环余量，顶边 0px 贴合，确保内部 sticky 工具条（如 diff 头）滚动时不从顶部漏缝。 */
    margin-inline: -4px;
    padding: 0 4px;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: thin;
    /* 审批的命令、diff 与参数要能复制；停靠态在消息流之外，所以写在这里，不靠宿主容器（nb-ui 规范的“文字能否选中”）。 */
    user-select: text;
}

.acv-wizard-frame__content {
    min-width: 0;
    padding-bottom: 12px;
}

/* 还有可滚内容时底部压一道轻宣纸渐隐，不遮点选，滚到底自动消失。 */
.acv-wizard-frame__scroll-more {
    position: absolute;
    right: 16px;
    bottom: 0;
    left: 16px;
    z-index: 2;
    height: 24px;
    background: linear-gradient(to bottom, transparent, var(--surface-elevated, var(--panel-surface)) 92%);
    pointer-events: none;
}

.acv-wizard-frame__body.is-tall {
    min-height: min(168px, 36vh);
}

.acv-wizard-frame__foot {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 8px;
    padding: 10px 16px 14px;
    border-top: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 55%, transparent);
}
</style>
