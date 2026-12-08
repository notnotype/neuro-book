<script setup lang="ts">
/**
 * 通用“左分节导航 + 右一列分节卡片”布局件（零业务耦合，可由用户中心 /me、管理页 /admin 及账号站共用）。
 * - 桌面宽：左侧粘性导航列（196px）+ 右侧单列分节卡片（支持 narrow 680px / wide 860px 两档封顶宽度）。
 * - 窄屏（<= 720px）：对齐 account-phone.webp，收为顶部粘性横向 Tabs + 下方单列卡片。
 * - 点击导航项时将外层滚动容器平滑滚动到对应 `[data-shell-section]`，滚动过程中自动高亮当前可见分节。
 */
import {Button, Tabs} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch} from "vue";

import type {ShellSectionItem} from "./samples";

const props = withDefaults(
    defineProps<{
        sections: readonly ShellSectionItem[];
        activeSectionId: string;
        navAriaLabel?: string;
        /** narrow 对齐账号页 680px，wide 给管理页等宽表格 860px。 */
        contentWidth?: "narrow" | "wide";
        /** 外层主滚动容器，用于锚点平滑滚动与滚动高亮联动。 */
        scrollContainer?: HTMLElement | null;
        /** 可选页头标题（例如在窄屏与右侧操作按钮同行呈现）。 */
        heading?: string;
    }>(),
    {
        navAriaLabel: "分节导航",
        contentWidth: "narrow",
        scrollContainer: null,
        heading: "",
    },
);

const emit = defineEmits<{
    (event: "update:activeSectionId", id: string): void;
}>();

const contentRef = useTemplateRef<HTMLElement>("contentRef");
const mobileTabs = computed<TabsItem[]>(() =>
    props.sections.map((section) => ({
        value: section.id,
        label: section.label,
        count: section.count,
        attrs: {"data-shell-section-tab": section.id},
    })),
);

/** 点击导航触发平滑滚动期间暂缓滚动反推，避免中途高亮抖动。 */
let programmaticScrolling = false;
let programmaticTimer: ReturnType<typeof setTimeout> | undefined;
let lastEmittedSection: string | null = null;

function clearProgrammaticScroll(): void {
    programmaticScrolling = false;
    if (programmaticTimer !== undefined) {
        clearTimeout(programmaticTimer);
        programmaticTimer = undefined;
    }
}

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function emitActiveSection(id: string): void {
    lastEmittedSection = id;
    emit("update:activeSectionId", id);
}

function selectSection(id: string): void {
    emitActiveSection(id);
    scrollToSection(id, prefersReducedMotion() ? "auto" : "smooth");
}

function scrollToSection(id: string, behavior: ScrollBehavior): void {
    const content = contentRef.value;
    if (content === null) return;
    const target = content.querySelector<HTMLElement>(`[data-shell-section="${CSS.escape(id)}"]`);
    if (target === null) return;

    const scroller = props.scrollContainer;
    if (scroller !== null && scroller !== undefined) {
        const scrollerRect = scroller.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const isNarrow = scroller.clientWidth <= 720;
        const stickyOffset = isNarrow ? 60 : 24;
        const nextTop = Math.max(0, scroller.scrollTop + (targetRect.top - scrollerRect.top) - stickyOffset);
        clearProgrammaticScroll();
        if (Math.abs(nextTop - scroller.scrollTop) > 1) {
            programmaticScrolling = true;
            programmaticTimer = setTimeout(clearProgrammaticScroll, behavior === "smooth" ? 1200 : 120);
        }
        scroller.scrollTo({top: nextTop, behavior});
        return;
    }

    target.scrollIntoView({behavior, block: "start"});
}

function syncActiveFromScroll(): void {
    if (programmaticScrolling) return;
    const scroller = props.scrollContainer;
    const content = contentRef.value;
    if (scroller === null || scroller === undefined || content === null) return;

    const nodes = [...content.querySelectorAll<HTMLElement>("[data-shell-section]")];
    if (nodes.length === 0) return;

    const scrollerRect = scroller.getBoundingClientRect();
    const isAtBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 6;
    if (isAtBottom) {
        const lastId = nodes[nodes.length - 1]?.dataset.shellSection;
        if (lastId && lastId !== props.activeSectionId) {
            emitActiveSection(lastId);
        }
        return;
    }

    const probeOffset = scroller.clientWidth <= 720 ? 96 : 64;
    let currentId = nodes[0]?.dataset.shellSection ?? props.activeSectionId;
    for (const node of nodes) {
        const top = node.getBoundingClientRect().top - scrollerRect.top;
        if (top <= probeOffset) {
            currentId = node.dataset.shellSection ?? currentId;
        } else {
            break;
        }
    }
    if (currentId !== props.activeSectionId) {
        emitActiveSection(currentId);
    }
}

let boundScroller: HTMLElement | null = null;
function bindScroller(next: HTMLElement | null | undefined): void {
    if (boundScroller !== null) {
        boundScroller.removeEventListener("scroll", syncActiveFromScroll);
        boundScroller.removeEventListener("scrollend", clearProgrammaticScroll);
        boundScroller.removeEventListener("wheel", clearProgrammaticScroll);
        boundScroller.removeEventListener("touchstart", clearProgrammaticScroll);
        boundScroller = null;
    }
    if (next !== null && next !== undefined) {
        next.addEventListener("scroll", syncActiveFromScroll, {passive: true});
        next.addEventListener("scrollend", clearProgrammaticScroll, {passive: true});
        next.addEventListener("wheel", clearProgrammaticScroll, {passive: true});
        next.addEventListener("touchstart", clearProgrammaticScroll, {passive: true});
        boundScroller = next;
    }
}

watch(
    () => props.scrollContainer,
    (next) => bindScroller(next),
    {immediate: true},
);

watch(
    () => props.activeSectionId,
    (next, prev) => {
        if (!next || next === prev) return;
        if (next === lastEmittedSection) {
            lastEmittedSection = null;
            return;
        }
        void nextTick(() => scrollToSection(next, prefersReducedMotion() ? "auto" : "smooth"));
    },
);

onMounted(() => {
    const firstId = props.sections[0]?.id;
    if (props.activeSectionId && firstId && props.activeSectionId !== firstId) {
        void nextTick(() => scrollToSection(props.activeSectionId, "auto"));
    }
});

onBeforeUnmount(() => {
    clearProgrammaticScroll();
    bindScroller(null);
});
</script>

<template>
    <div
        class="ns-account-layout"
        :class="`ns-account-layout--${props.contentWidth}`"
        data-shell-account-layout
        :data-shell-active-section="props.activeSectionId"
    >
        <!-- 窄屏页头与横向粘性分节栏 -->
        <div class="ns-account-layout__mobile-head select-none">
            <div v-if="props.heading || $slots['header-actions']" class="ns-account-layout__mobile-bar">
                <h1 v-if="props.heading" class="ns-account-layout__mobile-title">{{ props.heading }}</h1>
                <div v-if="$slots['header-actions']" class="ns-account-layout__mobile-actions">
                    <slot name="header-actions" />
                </div>
            </div>
            <Tabs
                :model-value="props.activeSectionId"
                :items="mobileTabs"
                :aria-label="props.navAriaLabel"
                overflow="scroll"
                size="md"
                @update:model-value="selectSection"
            />
        </div>

        <!-- 桌面左侧粘性分节导航 -->
        <aside class="ns-account-layout__rail select-none">
            <nav class="ns-account-layout__nav" :aria-label="props.navAriaLabel">
                <Button
                    v-for="section in props.sections"
                    :key="section.id"
                    :variant="section.id === props.activeSectionId ? 'secondary' : 'ghost'"
                    size="md"
                    block
                    class="ns-account-layout__nav-btn"
                    :icon-class="section.iconClass ?? ''"
                    :aria-current="section.id === props.activeSectionId ? 'true' : undefined"
                    :data-shell-section-nav="section.id"
                    @click="selectSection(section.id)"
                >
                    <span class="ns-account-layout__nav-label">{{ section.label }}</span>
                    <span v-if="section.count !== undefined" class="ns-account-layout__nav-count tabular-nums">{{ section.count }}</span>
                    <span
                        class="ns-account-layout__nav-dot"
                        :class="{'is-on': section.dot === true}"
                        aria-hidden="true"
                    />
                </Button>
            </nav>
            <div v-if="$slots['rail-extra']" class="ns-account-layout__rail-extra">
                <slot name="rail-extra" />
            </div>
        </aside>

        <!-- 右侧单列分节卡片 -->
        <div ref="contentRef" class="ns-account-layout__content">
            <slot />
        </div>
    </div>
</template>

<style scoped>
.ns-account-layout {
    display: grid;
    grid-template-columns: 196px minmax(0, 680px);
    align-items: start;
    justify-content: center;
    gap: var(--space-8);
    width: 100%;
    margin-inline: auto;
    padding: var(--space-7) var(--space-7) 48px;
}

.ns-account-layout--wide {
    grid-template-columns: 196px minmax(0, 860px);
}

.ns-account-layout__mobile-head {
    display: none;
}

.ns-account-layout__rail {
    position: sticky;
    top: var(--space-7);
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-2);
}

.ns-account-layout__nav {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.ns-account-layout__nav-btn {
    justify-content: flex-start;
    gap: var(--space-4);
    padding-inline: var(--space-5);
}

.ns-account-layout__nav-label {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
}

.ns-account-layout__nav-count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-account-layout__nav-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background-color: var(--status-warning);
    visibility: hidden;
}

.ns-account-layout__nav-dot.is-on {
    visibility: visible;
}

.ns-account-layout__rail-extra {
    padding-top: var(--space-2);
}

.ns-account-layout__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    min-width: 0;
}

@container (max-width: 720px) {
    .ns-account-layout,
    .ns-account-layout--wide {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-5);
        padding: 0 var(--space-6) var(--space-8);
    }

    .ns-account-layout__rail {
        display: none;
    }

    .ns-account-layout__mobile-head {
        position: sticky;
        top: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        margin-inline: calc(var(--space-6) * -1);
        padding: var(--space-3) var(--space-6) 0;
        background-color: var(--bg-main);
    }

    .ns-account-layout__mobile-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-4);
        min-height: var(--control-h-md);
    }

    .ns-account-layout__mobile-title {
        margin: 0;
        color: var(--text-main);
        font-size: var(--text-lg);
        font-weight: var(--weight-strong);
        line-height: var(--leading-ui);
    }

    .ns-account-layout__mobile-actions {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--space-3);
    }
}
</style>
