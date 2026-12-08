<script setup lang="ts">
/**
 * 通用“左分节导航 + 右单节卡片”外壳布局件（零业务耦合，对照 nb-site-web/src/pages/SiteShell.vue）。
 * 由小说站 /me、/admin 与账号站 SiteAccountShell（sidebar / header 两种形态）共同复用：
 * - 桌面宽（> 720px）：216px 左栏贴左边缘 + 右侧剩余空间内居中单节内容（narrow 680px / wide 1280px）；
 * - 可选 `#rail-header`（全高侧栏品牌标识）与 `#rail-footer`（左下角头像菜单）；不传时左栏从顶栏下方直接开始；
 * - 支持多分组（`groups`）与扁平列表（`sections`）；仅一组时默认隐藏组标题，多组时显示组标题并在窄屏用细竖线隔开；
 * - 窄屏（<= 720px，基于 `ns-shell` 容器查询）：
 *   - 传了 `#rail-header` / `#rail-footer` 时，顶行排成品牌 + 头像菜单（54px），第二行是一排可横滑的圆角分节标签；
 *   - 未传时（顶部已有站点顶栏），直接呈现在顶栏下方的一排可横滑分节标签；
 *   - 切分节时仅调整横向 `scrollLeft` 将当前项滚入可视区，不触发纵向滚动；
 * - 右侧内置 `NovelsShellTransition`：左导航与横滑标签保持静止，只过渡当前单节内容。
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
        /** narrow 对齐账号页 680px（净宽 640px）；wide 对齐管理面板 1280px。 */
        contentWidth?: "narrow" | "wide";
        /** self：自身占满剩余高度、右侧主区独立滚动（账号站）；outer：由外层统一滚动、左栏 sticky（小说站含页脚）。 */
        scrollMode?: "self" | "outer";
        /** 是否展示组标题；未传时在多于一组时自动显示。 */
        showGroupTitles?: boolean;
        /** 单节切换动效模式。 */
        transition?: ShellTransitionMode;
        /** 单节切换方向。 */
        transitionDirection?: ShellTransitionDirection;
        /** navigate：正常切页横移；resolve：慢网骨架换真实内容，只淡入不横移。 */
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
        contentWidth: "narrow",
        scrollMode: "self",
        showGroupTitles: undefined,
        transition: "slide-short",
        transitionDirection: "forward",
        transitionPhase: "navigate",
        paneKey: undefined,
        hrefPrefix: "#section",
    },
);

const emit = defineEmits<{
    (event: "update:activeSectionId", id: string): void;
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

function prefersReducedMotion(): boolean {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function itemHref(id: string): string {
    if (props.hrefPrefix.startsWith("#")) return `${props.hrefPrefix}-${id}`;
    return `${props.hrefPrefix}/${id}`;
}

function selectSection(id: string): void {
    emit("update:activeSectionId", id);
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
        if (props.scrollMode === "self" && mainRef.value !== null) {
            mainRef.value.scrollTop = 0;
        }
    },
    {flush: "post"},
);
</script>

<template>
    <div
        class="ns-account-layout"
        :class="[
            `ns-account-layout--${props.scrollMode}`,
            {'ns-account-layout--full-rail': hasFullRailChrome},
        ]"
        data-shell-account-layout
        :data-shell-active-section="props.activeSectionId"
        :data-shell-area="props.contentWidth"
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
                            v-if="hasAnyDot"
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
            >
                <div
                    :key="resolvedPaneKey"
                    class="ns-account-layout__pane"
                    :data-shell-section-pane="resolvedPaneKey"
                >
                    <div
                        class="ns-account-layout__page"
                        :class="`ns-account-layout__page--${props.contentWidth}`"
                        :data-shell-section-area="props.contentWidth"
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
    display: grid;
    grid-template-columns: 216px minmax(0, 1fr);
    width: 100%;
    min-width: 0;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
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
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
    padding: 20px 10px 12px;
}

.ns-account-layout--full-rail .ns-account-layout__rail {
    grid-template-rows: auto minmax(0, 1fr) auto;
    padding: 16px 10px 12px;
}

.ns-account-layout--outer .ns-account-layout__rail {
    position: sticky;
    top: 0;
}

.ns-account-layout__brand {
    padding: 4px 10px 14px;
}

.ns-account-layout__links {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    overflow-y: auto;
}

.ns-account-layout__group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ns-account-layout__group-title {
    padding: 0 10px 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.ns-nav-item {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    height: var(--control-h-md);
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns-nav-item__icon {
    flex: none;
    width: 15px;
    height: 15px;
}

.ns-nav-item__label {
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-nav-item:hover {
    background-color: var(--overlay-item-active);
    color: var(--text-main);
}

.ns-nav-item[aria-current="page"] {
    background-color: var(--overlay-item-active);
    color: var(--text-main);
    font-weight: var(--weight-strong);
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
    padding-top: 8px;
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
}

.ns-account-layout__page {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    margin-inline: auto;
}

.ns-account-layout__page--narrow {
    max-width: 680px;
    padding: 20px 20px 48px;
}

.ns-account-layout__page--wide {
    max-width: 1280px;
    padding: 14px 20px 20px 6px;
}

@container ns-shell (max-width: 720px) {
    .ns-account-layout,
    .ns-account-layout--outer {
        display: flex;
        flex-direction: column;
        align-items: stretch;
    }

    .ns-account-layout__rail,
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
        padding: 0 12px;
        background-color: var(--bg-main);
    }

    .ns-account-layout--full-rail .ns-account-layout__rail {
        grid-template-rows: 54px auto;
    }

    .ns-account-layout__brand {
        grid-column: 1;
        grid-row: 1;
        display: flex;
        align-items: center;
        padding: 0 4px;
    }

    .ns-account-layout__foot {
        grid-column: 2;
        grid-row: 1;
        display: flex;
        flex-direction: row-reverse;
        align-items: center;
        gap: 8px;
        padding-top: 0;
    }

    .ns-account-layout__links {
        grid-column: 1 / -1;
        flex-direction: row;
        align-items: center;
        gap: 2px;
        margin: 0 -12px;
        padding: 6px 12px 8px;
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
        border-left: var(--border-w) solid var(--border-color);
    }

    .ns-account-layout__group-title {
        display: none;
    }

    .ns-nav-item {
        gap: 6px;
    }

    .ns-nav-item__icon {
        display: none;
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

    .ns-account-layout__page--narrow,
    .ns-account-layout__page--wide {
        padding: 8px 12px 32px;
    }
}
</style>
