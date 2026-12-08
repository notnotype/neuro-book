<script setup lang="ts">
/**
 * 通用“左分节导航 + 右单节内容”外壳布局件（零业务耦合，供 NovelsShell 与 SiteAccountShell 共用）。
 * - 站点容器态（无 `#rail-header`/`#rail-footer`，用于小说站 /me、/admin 与账号站 header 模式）：
 *   落在 1160px 居中容器内（左右留白 24px），208px 定宽左导航 + 48px 固定间距 + 紧邻内容列（不居中悬空）；
 *   背景透明，跨页 `crossfade` 时不会盖住退场页面。
 * - 全高侧栏态（传入 `#rail-header` / `#rail-footer`，用于账号站 sidebar 模式）：
 *   232px 全高侧栏消费 `--bg-sidebar` 与 `--divider` 形成独立层级，右侧内容列紧邻侧栏、隔 48px 固定间距。
 * - 支持分节右侧等宽计数（`count`）与提示点（`dot`）；左导航与手机横滑标签保持静止，只过渡右侧内容列。
 * - 切分节入场前同步把独立滚动容器归零，保证淡入从顶部开始。
 */
import {computed, onMounted, useSlots, useTemplateRef, watch} from "vue";

import NovelsShellTransition from "./NovelsShellTransition.vue";
import type {
    ShellSectionGroup,
    ShellSectionItem,
    ShellTransitionDirection,
    ShellTransitionMode,
    ShellTransitionPhase,
} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 分组分节列表（优先于 `sections`）。 */
        groups?: readonly ShellSectionGroup[];
        /** 扁平分节列表（单组快捷写法）。 */
        sections?: readonly ShellSectionItem[];
        /** 当前激活分节 id。 */
        activeSectionId: string;
        /** 导航区无障碍名称。 */
        navAriaLabel?: string;
        /** form：表单/资料上限 720px；list / narrow：列表占满内容列（全高侧栏下封顶 856px）；wide：管理宽视图。 */
        contentWidth?: "form" | "list" | "narrow" | "wide";
        /** self：自身占满剩余高度、右侧主区独立滚动（账号站）；outer：由外层统一滚动、左栏 sticky（小说站含页脚）。 */
        scrollMode?: "self" | "outer";
        /** 是否展示组标题；未传时在多于一组时自动显示。 */
        showGroupTitles?: boolean;
        /** 单节切换动效模式。 */
        transition?: ShellTransitionMode;
        /** 单节切换方向。 */
        transitionDirection?: ShellTransitionDirection;
        /** navigate：正常切页；resolve：慢网骨架换真实内容。 */
        transitionPhase?: ShellTransitionPhase;
        /** 当前单节过渡 key；未传时取 activeSectionId。 */
        paneKey?: string;
        /** 链接路径前缀（仅用于生成语义 href，例如 /me 或 /account）。 */
        hrefPrefix?: string;
    }>(),
    {
        groups: undefined,
        sections: () => [],
        navAriaLabel: "分节导航",
        contentWidth: "list",
        scrollMode: "self",
        showGroupTitles: undefined,
        transition: "fade-through",
        transitionDirection: "forward",
        transitionPhase: "navigate",
        paneKey: undefined,
        hrefPrefix: "#section",
    },
);

const emit = defineEmits<{
    (event: "update:activeSectionId", id: string): void;
    (event: "before-pane-enter"): void;
}>();

const slots = useSlots();
const linksRef = useTemplateRef<HTMLElement>("linksRef");
const mainRef = useTemplateRef<HTMLElement>("mainRef");

const resolvedGroups = computed<readonly ShellSectionGroup[]>(() => {
    if (props.groups !== undefined && props.groups.length > 0) {
        return props.groups;
    }
    return [{id: "default", items: props.sections}];
});

const shouldShowGroupTitles = computed(() => {
    if (props.showGroupTitles !== undefined) return props.showGroupTitles;
    return resolvedGroups.value.length > 1;
});

const hasFullRailChrome = computed(() => slots["rail-header"] !== undefined || slots["rail-footer"] !== undefined);

const hasAnyDot = computed(() =>
    resolvedGroups.value.some((group) => group.items.some((item) => item.dot !== undefined)),
);

const resolvedPaneKey = computed(() => props.paneKey ?? props.activeSectionId);

const normalizedWidth = computed<"form" | "list" | "wide">(() => {
    if (props.contentWidth === "form") return "form";
    if (props.contentWidth === "wide") return "wide";
    return "list";
});

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function itemHref(id: string): string {
    if (props.hrefPrefix.startsWith("#")) return `${props.hrefPrefix}-${id}`;
    return `${props.hrefPrefix}/${id}`;
}

function resetSelfScroll(): void {
    if (props.scrollMode === "self" && mainRef.value !== null) {
        mainRef.value.scrollTop = 0;
    }
}

function selectSection(id: string): void {
    resetSelfScroll();
    emit("update:activeSectionId", id);
}

function handleBeforeEnter(): void {
    resetSelfScroll();
    emit("before-pane-enter");
}

/** 仅横向滚动标签条，把当前选中项露出来，不带动页面纵向滚动。 */
function revealCurrent(behavior: ScrollBehavior): void {
    const row = linksRef.value;
    if (row === null || row.scrollWidth <= row.clientWidth) return;
    const item = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (item === null) return;
    const padding = Number.parseFloat(getComputedStyle(row).paddingLeft) || 0;
    const rowBox = row.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    let delta = 0;
    if (itemBox.left < rowBox.left + padding) delta = itemBox.left - rowBox.left - padding;
    else if (itemBox.right > rowBox.right - padding) delta = itemBox.right - rowBox.right + padding;
    if (delta !== 0) row.scrollTo({left: row.scrollLeft + delta, behavior});
}

onMounted(() => revealCurrent("auto"));

watch(
    () => props.activeSectionId,
    () => {
        revealCurrent(prefersReducedMotion() ? "auto" : "smooth");
    },
    {flush: "post"},
);
</script>

<template>
    <div
        class="ns-account-layout"
        :class="[
            `ns-account-layout--${props.scrollMode}`,
            hasFullRailChrome ? 'ns-account-layout--full-rail' : 'ns-account-layout--contained',
        ]"
        data-shell-account-layout
        :data-shell-active-section="props.activeSectionId"
        :data-shell-area="normalizedWidth"
    >
        <nav class="ns-account-layout__rail select-none" :aria-label="props.navAriaLabel" data-shell-section-rail>
            <div v-if="slots['rail-header']" class="ns-account-layout__brand">
                <slot name="rail-header" />
            </div>

            <div ref="linksRef" class="ns-account-layout__links" data-shell-section-links>
                <div
                    v-for="group in resolvedGroups"
                    :key="group.id"
                    class="ns-account-layout__group"
                    role="group"
                    :aria-label="group.title || props.navAriaLabel"
                    :data-shell-nav-group="group.id"
                >
                    <div
                        v-if="shouldShowGroupTitles && group.title"
                        class="ns-account-layout__group-title"
                        aria-hidden="true"
                    >
                        {{ group.title }}
                    </div>
                    <a
                        v-for="section in group.items"
                        :key="section.id"
                        :href="itemHref(section.id)"
                        class="ns-nav-item nb-ui-focus-ring-inset"
                        :aria-current="section.id === props.activeSectionId ? 'page' : undefined"
                        :data-shell-section-nav="section.id"
                        @click.prevent="selectSection(section.id)"
                    >
                        <span v-if="section.iconClass" :class="[section.iconClass, 'ns-nav-item__icon']" aria-hidden="true" />
                        <span class="ns-nav-item__label">{{ section.label }}</span>
                        <span
                            v-if="section.count !== undefined"
                            class="ns-nav-item__count tabular-nums"
                            :data-shell-nav-count="section.id"
                        >
                            {{ section.count }}
                        </span>
                        <span
                            v-else-if="hasAnyDot"
                            class="ns-nav-item__dot"
                            :class="{'is-on': section.dot === true}"
                            :role="section.dot === true ? 'img' : undefined"
                            :aria-label="section.dot === true ? '有待处理项' : undefined"
                        />
                    </a>
                </div>
            </div>

            <div v-if="slots['rail-footer']" class="ns-account-layout__foot">
                <slot name="rail-footer" />
            </div>
        </nav>

        <div ref="mainRef" class="ns-account-layout__main" data-shell-account-main>
            <NovelsShellTransition
                :mode="props.transition"
                :direction="props.transitionDirection"
                :phase="props.transitionPhase"
                @before-enter="handleBeforeEnter"
            >
                <div
                    :key="resolvedPaneKey"
                    class="ns-account-layout__pane"
                    :data-shell-section-pane="resolvedPaneKey"
                >
                    <div
                        class="ns-account-layout__page"
                        :class="`ns-account-layout__page--${normalizedWidth}`"
                        :data-shell-section-area="normalizedWidth"
                    >
                        <slot />
                    </div>
                </div>
            </NovelsShellTransition>
        </div>
    </div>
</template>

<style scoped>
.ns-account-layout {
    box-sizing: border-box;
    display: grid;
    width: 100%;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

/* 站点容器态（小说站 /me、/admin 与账号站 header）：与顶栏、页脚共用 1160px 容器和 208px + 48px 网格。 */
.ns-account-layout--contained {
    grid-template-columns: 208px minmax(0, 1fr);
    gap: 48px;
    max-width: 1160px;
    margin-inline: auto;
    padding-inline: 24px;
}

/* 全高侧栏态（账号站 sidebar）：232px 独立层级侧栏 + 右侧固定 48px 间距的内容列。 */
.ns-account-layout--full-rail {
    grid-template-columns: 232px minmax(0, 1fr);
    gap: 0;
}

.ns-account-layout--self {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
    overflow: hidden;
}

.ns-account-layout--outer {
    flex: 1 0 auto;
    align-items: start;
}

.ns-account-layout__rail {
    box-sizing: border-box;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
    padding: 32px 0 24px;
}

.ns-account-layout--full-rail .ns-account-layout__rail {
    grid-template-rows: auto minmax(0, 1fr) auto;
    padding: 24px 14px 16px;
    background-color: var(--bg-sidebar);
    border-right: var(--border-w) solid var(--divider);
}

.ns-account-layout--outer .ns-account-layout__rail {
    position: sticky;
    top: 59px;
}

.ns-account-layout__brand {
    padding: 0 0 20px;
}

.ns-account-layout__links {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-height: 0;
    overflow-y: auto;
}

.ns-account-layout__group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ns-account-layout__group-title {
    padding: 0 10px 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

/* padding-left 10px + icon 14px + gap 8px = 32px，与顶栏品牌图标 22px + gap 10px 的字标左缘同轴。 */
.ns-nav-item {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: var(--control-h-md);
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns-nav-item__icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.ns-nav-item__label {
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-nav-item__count {
    flex: none;
    margin-left: auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
}

.ns-nav-item:hover {
    background-color: var(--overlay-item-active);
    color: var(--text-main);
}

.ns-nav-item[aria-current="page"] {
    background-color: var(--overlay-item-active);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.ns-nav-item[aria-current="page"] .ns-nav-item__count {
    color: var(--text-secondary);
}

/* 行尾提示点：存在提示点时每项占位，避免文字加粗或显隐推动布局。 */
.ns-nav-item__dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-left: auto;
    border-radius: var(--radius-pill);
    background-color: var(--status-warning);
    visibility: hidden;
}

.ns-nav-item__dot.is-on {
    visibility: visible;
}

.ns-account-layout__foot {
    display: grid;
    gap: 4px;
    padding-top: 12px;
    border-top: var(--border-w) solid var(--divider);
}

.ns-account-layout__main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.ns-account-layout--self .ns-account-layout__main {
    overflow-y: auto;
    overflow-x: hidden;
}

.ns-account-layout__pane {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
    width: 100%;
    min-width: 0;
    background-color: transparent;
}

.ns-account-layout__page {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    margin-inline: 0;
}

/* 站点容器态：内容列顶边 32px 与左导航第一项完全齐平，不悬空居中。 */
.ns-account-layout--contained .ns-account-layout__page {
    padding: 32px 0 56px;
}

.ns-account-layout--contained .ns-account-layout__page--form {
    max-width: 720px;
}

.ns-account-layout--contained .ns-account-layout__page--list,
.ns-account-layout--contained .ns-account-layout__page--wide {
    max-width: none;
}

/* 全高侧栏态：内容列在侧栏右边的区域里居中，宽屏时两侧留白相等，不只堆在右边（第 5 轮评审）。
 * 资料表单与列表同宽，切节时左缘不动；页标题与侧栏的品牌行齐平，不再空出一段。 */
.ns-account-layout--full-rail .ns-account-layout__page {
    width: 100%;
    margin-inline: auto;
    padding: 24px 48px 56px;
}

.ns-account-layout--full-rail .ns-account-layout__page--form,
.ns-account-layout--full-rail .ns-account-layout__page--list {
    max-width: calc(856px + 96px);
}

.ns-account-layout--full-rail .ns-account-layout__page--wide {
    max-width: calc(1112px + 96px);
}

@container ns-shell (max-width: 960px) {
    .ns-account-layout--contained {
        grid-template-columns: 184px minmax(0, 1fr);
        gap: 28px;
        padding-inline: 20px;
    }

    .ns-account-layout--full-rail {
        grid-template-columns: 208px minmax(0, 1fr);
    }

    .ns-account-layout--full-rail .ns-account-layout__page {
        padding: 24px 28px 48px;
    }
}

@container ns-shell (max-width: 720px) {
    .ns-account-layout,
    .ns-account-layout--contained,
    .ns-account-layout--full-rail,
    .ns-account-layout--outer {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 0;
        max-width: none;
        padding-inline: 0;
    }

    .ns-account-layout__rail,
    .ns-account-layout--outer .ns-account-layout__rail,
    .ns-account-layout--full-rail .ns-account-layout__rail {
        position: sticky;
        top: 0;
        z-index: 5;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto;
        align-items: center;
        flex: none;
        width: 100%;
        padding: 0 16px;
        background-color: var(--bg-main);
        border-right: none;
        border-bottom: var(--border-w) solid var(--divider);
    }

    .ns-account-layout--outer .ns-account-layout__rail {
        top: 54px;
    }

    .ns-account-layout--full-rail .ns-account-layout__rail {
        grid-template-rows: 54px auto;
        background-color: var(--bg-sidebar);
    }

    .ns-account-layout__brand {
        grid-column: 1;
        grid-row: 1;
        display: flex;
        align-items: center;
        padding: 0;
    }

    .ns-account-layout__foot {
        grid-column: 2;
        grid-row: 1;
        display: flex;
        flex-direction: row-reverse;
        align-items: center;
        gap: 8px;
        padding-top: 0;
        border-top: none;
    }

    .ns-account-layout__links {
        grid-column: 1 / -1;
        flex-direction: row;
        align-items: center;
        gap: 2px;
        margin: 0 -16px;
        padding: 6px 16px 8px;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
    }

    .ns-account-layout__links::-webkit-scrollbar {
        display: none;
    }

    .ns-account-layout__group {
        flex-direction: row;
        align-items: center;
    }

    .ns-account-layout__group + .ns-account-layout__group {
        margin-left: 6px;
        padding-left: 8px;
        border-left: var(--border-w) solid var(--divider);
    }

    .ns-account-layout__group-title {
        display: none;
    }

    .ns-nav-item {
        gap: 6px;
        padding: 0 10px;
    }

    .ns-nav-item__icon {
        display: none;
    }

    .ns-nav-item__count {
        margin-left: 2px;
    }

    .ns-nav-item__dot {
        margin-left: 0;
    }

    .ns-account-layout__main {
        width: 100%;
    }

    .ns-account-layout--self .ns-account-layout__main {
        flex: 1 1 0;
    }

    .ns-account-layout--outer .ns-account-layout__main {
        flex: 1 0 auto;
    }

    .ns-account-layout--contained .ns-account-layout__page,
    .ns-account-layout--contained .ns-account-layout__page--form,
    .ns-account-layout--full-rail .ns-account-layout__page,
    .ns-account-layout--full-rail .ns-account-layout__page--form,
    .ns-account-layout--full-rail .ns-account-layout__page--list,
    .ns-account-layout--full-rail .ns-account-layout__page--wide {
        max-width: none;
        padding: 20px 16px 40px;
    }
}
</style>
