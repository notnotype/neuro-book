<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch, type Ref} from "vue";

import type {SplitterGestureState} from "@notnotype/nb-layout";
import {Splitter, type SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {useOpenOverlay} from "@notnotype/nb-ui/composables";

import type {RadarDashboardController} from "../dashboard-controller";
import {useRadarText} from "../text";
import RadarBoardBar from "./RadarBoardBar.vue";
import RadarBookDossier from "./RadarBookDossier.vue";
import RadarDialogs from "./RadarDialogs.vue";
import RadarMacroDeck from "./RadarMacroDeck.vue";
import RadarMasthead from "./RadarMasthead.vue";
import RadarTriptychDialog from "./RadarTriptychDialog.vue";
import RadarWorksTable from "./RadarWorksTable.vue";

defineOptions({name: "RadarDashboard"});

const props = withDefaults(defineProps<{
    controller: Ref<RadarDashboardController>;
    showBackToShelf?: boolean;
    overlayMode?: boolean;
    overlayOpen?: boolean;
}>(), {
    showBackToShelf: false,
    overlayMode: false,
    overlayOpen: true,
});

const controller = computed(() => props.controller.value);
useOpenOverlay(() => props.overlayMode && props.overlayOpen);

const t = useRadarText();

const rootEl = ref<HTMLElement | null>(null);
const worksTableRef = ref<InstanceType<typeof RadarWorksTable> | null>(null);
const containerWidth = ref<number>(
    typeof window !== "undefined" && window.innerWidth > 0 ? window.innerWidth : 1280,
);
const savedNarrowScrollTop = ref(0);

let resizeObserver: ResizeObserver | null = null;

watch(
    rootEl,
    (el) => {
        resizeObserver?.disconnect();
        resizeObserver = null;
        if (!el) return;
        const measured = el.getBoundingClientRect().width;
        if (measured > 0) containerWidth.value = measured;
        if (typeof ResizeObserver !== "undefined") {
            resizeObserver = new ResizeObserver((entries) => {
                const width = entries[0]?.contentRect.width ?? 0;
                if (width > 0) {
                    containerWidth.value = width;
                }
            });
            resizeObserver.observe(el);
        }
    },
    {flush: "post"},
);

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    detachMediumDrawerEscape();
});

/** 基于看板根容器自身宽度的三档自适应模式（radar.dashboard-ui 输出 5）。 */
const layoutTier = computed<"wide" | "medium" | "narrow">(() => {
    if (containerWidth.value < 640) return "narrow";
    if (containerWidth.value < 1040) return "medium";
    return "wide";
});

const isMediumDrawerActive = computed(
    () =>
        layoutTier.value === "medium" &&
        controller.value.drawerDossierOpen.value &&
        controller.value.selectedWorkUid.value !== null,
);

let listeningMediumEscape = false;

function onWindowKeydown(ev: KeyboardEvent): void {
    if (ev.key === "Escape" && !ev.defaultPrevented && isMediumDrawerActive.value) {
        ev.stopPropagation();
        controller.value.drawerDossierOpen.value = false;
    }
}

function detachMediumDrawerEscape(): void {
    if (listeningMediumEscape && typeof window !== "undefined") {
        window.removeEventListener("keydown", onWindowKeydown);
        listeningMediumEscape = false;
    }
}

watch(
    isMediumDrawerActive,
    (active) => {
        if (active) {
            if (!listeningMediumEscape && typeof window !== "undefined") {
                window.addEventListener("keydown", onWindowKeydown);
                listeningMediumEscape = true;
            }
        } else {
            detachMediumDrawerEscape();
        }
    },
    {immediate: true},
);

// 窄屏从列表切入单书案卷前，记录当前列表纵向滚动位置
watch(
    () => controller.value.narrowPage.value,
    (page, prev) => {
        if (prev === "list" && page === "dossier" && worksTableRef.value) {
            savedNarrowScrollTop.value = worksTableRef.value.getScrollTop();
        }
    },
    {flush: "sync"},
);

async function handleNarrowBackToList(): Promise<void> {
    const focusUid = controller.value.lastFocusedWorkUid.value;
    const scrollTop = savedNarrowScrollTop.value;
    controller.value.narrowPage.value = "list";
    await nextTick();
    worksTableRef.value?.setScrollTop(scrollTop);
    if (focusUid !== null) {
        worksTableRef.value?.focusWorkRow(focusUid);
    }
}

const isDossierCollapsedInWide = computed(
    () => controller.value.dossierCollapsed.value || controller.value.selectedWorkUid.value === null,
);

const splitterPanels = computed<SplitterPanelConfig[]>(() => [
    {
        id: "main",
        sizing: "weight",
        minSizePx: 540,
        overflow: "visible",
        label: t("masthead.brandTitle"),
    },
    {
        id: "dossier",
        sizing: "fixed",
        defaultSizePx: controller.value.dossierWidthPx.value,
        minSizePx: 360,
        maxSizePx: 560,
        overflow: "visible",
        label: t("dossier.expandDossier"),
        collapse: {
            collapsed: isDossierCollapsedInWide.value,
            collapsedSize: 0,
            restoreSize: controller.value.dossierWidthPx.value,
        },
    },
]);

function handleSplitterGestureEnd(state: SplitterGestureState): void {
    const dossierNowCollapsed = state.collapsed.dossier;
    if (typeof dossierNowCollapsed === "boolean") {
        controller.value.setDossierCollapsed(dossierNowCollapsed);
    }
    const width = state.sizesPx[1];
    if (typeof width === "number" && width >= 340) {
        controller.value.setDossierWidthPx(width);
    }
}

function handleKeydown(ev: KeyboardEvent): void {
    if (ev.key === "Escape" && layoutTier.value === "medium" && controller.value.drawerDossierOpen.value) {
        ev.stopPropagation();
        controller.value.drawerDossierOpen.value = false;
    }
}
</script>

<template>
    <div
        v-if="!overlayMode || overlayOpen"
        ref="rootEl"
        data-testid="radar-dashboard-root"
        :data-bookshelf-overlay="overlayMode ? 'true' : undefined"
        :data-layout-tier="layoutTier"
        class="flex flex-col overflow-hidden font-[family-name:var(--font-ui)] text-[var(--text-main)]"
        :class="overlayMode ? 'fixed inset-0 z-50 bg-[var(--bg-main)]' : 'relative h-full w-full bg-[var(--panel-surface)]'"
        @keydown="handleKeydown"
    >
        <!-- 常驻读屏状态播报区（不移焦点） -->
        <div class="sr-only" role="status" aria-live="polite">
            {{
                controller.statusMessage.value === "genesis-draft-saved"
                    ? t("dialogs.genesisDraftSaved")
                    : ""
            }}
        </div>

        <!-- 顶栏刊头与单行事实题记 -->
        <RadarMasthead
            :class="overlayMode ? '' : 'border-b border-[var(--divider)]'"
            :controller="controller"
            :show-back-to-shelf="showBackToShelf"
        />

        <!-- 榜单采集进度与取消：冷启动、空平台与浏览态都看得到 -->
        <Transition name="radar-collect">
            <div v-if="controller.collectingBoards.value" class="radar-collect shrink-0">
                <div
                    class="flex min-h-0 items-center gap-3 overflow-hidden border-b border-[var(--divider)] bg-[var(--panel-surface)] px-4 text-[length:var(--text-xs)]"
                    role="status"
                    data-testid="radar-collect-progress"
                >
                    <span class="i-lucide-loader-circle h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-text)]" aria-hidden="true" />
                    <span class="min-w-0 flex-1 truncate py-2 tabular-nums text-[var(--text-secondary)]">
                        {{ controller.collectCancelling.value
                            ? t("collect.cancelling")
                            : controller.collectPercent.value === null
                                ? t("collect.running")
                                : t("collect.runningPercent", {percent: Math.round(controller.collectPercent.value)}) }}
                    </span>
                    <Button
                        size="xs"
                        variant="secondary"
                        :disabled="controller.collectCancelling.value"
                        data-testid="radar-collect-cancel-btn"
                        @click="controller.cancelCollect()"
                    >
                        {{ t("collect.cancel") }}
                    </Button>
                </div>
            </div>
        </Transition>

        <!-- 1. 页面级初始加载态 -->
        <div
            v-if="controller.initialLoading.value && !controller.overviewData.value"
            role="status"
            aria-busy="true"
            data-testid="radar-loading-state"
            class="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center select-none"
        >
            <span class="i-lucide-loader-circle h-5 w-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
            <p class="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {{ t("common.loading") }}
            </p>
        </div>

        <!-- 2. 页面级失败与重试态 -->
        <div
            v-else-if="controller.fatalError.value"
            role="alert"
            data-testid="radar-error-state"
            class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
        >
            <div class="text-[length:var(--text-md)] font-semibold text-[var(--text-main)]">
                {{ t("common.errorTitle") }}
            </div>
            <p class="max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)] select-text">
                {{ controller.fatalError.value }}
            </p>
            <Button size="sm" variant="primary" @click="controller.loadOverview()">
                {{ t("common.retry") }}
            </Button>
        </div>

        <!-- 3. 首装零快照冷启动空态（打开不静默建库、不拉起 Chrome） -->
        <div
            v-else-if="controller.isColdStart.value"
            data-testid="radar-cold-start-state"
            class="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center select-none"
        >
            <div
                class="flex max-w-[440px] flex-col items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--border-color)] p-6"
                :class="overlayMode ? 'bg-[var(--panel-surface)]' : 'radar-empty-card'"
            >
                <span class="i-lucide-radar h-7 w-7 text-[var(--accent-text)]" aria-hidden="true" />
                <h2 class="font-[family-name:var(--font-display)] text-[length:var(--text-lg)] font-semibold text-[var(--text-main)]">
                    {{ t("empty.coldStartTitle") }}
                </h2>
                <p class="max-w-[34em] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
                    {{ t("empty.coldStartBody") }}
                </p>
                <div
                    v-if="controller.lastCollectFailureReason.value"
                    role="alert"
                    data-testid="radar-cold-start-collect-error"
                    class="w-full rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-left text-[length:var(--text-xs)] select-text"
                >
                    <div class="font-semibold text-[var(--text-main)]">
                        {{ t("empty.firstCollectFailedTitle") }}
                    </div>
                    <p class="mt-0.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                        {{ t("empty.firstCollectFailedHint", {reason: controller.lastCollectFailureReason.value}) }}
                    </p>
                </div>
                <div class="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <Button
                        size="md"
                        variant="primary"
                        icon-class="i-lucide-compass"
                        :loading="controller.collectingBoards.value"
                        data-testid="radar-cold-start-collect-btn"
                        @click="controller.collectCurrentPlatform()"
                    >
                        {{ t("empty.startFirstCollect") }}
                    </Button>
                    <Button
                        v-if="controller.lastCollectFailureReason.value"
                        size="md"
                        variant="secondary"
                        icon-class="i-lucide-globe"
                        data-testid="radar-cold-start-chrome-btn"
                        @click="controller.openDedicatedChromeLogin()"
                    >
                        {{ t("channel.openDedicatedChrome") }}
                    </Button>
                    <Button
                        size="md"
                        variant="secondary"
                        icon-class="i-lucide-clipboard-paste"
                        data-testid="radar-cold-start-import-btn"
                        @click="controller.openManualImportDialog()"
                    >
                        {{ t("empty.importSnapshot") }}
                    </Button>
                </div>
            </div>
        </div>

        <!-- 4. 数据源未启用且无本地历史空态 -->
        <div
            v-else-if="controller.isCurrentSourceInactiveEmpty.value"
            data-testid="radar-inactive-empty-state"
            class="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center select-none"
        >
            <div
                class="flex max-w-[420px] flex-col items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--border-color)] p-6"
                :class="overlayMode ? 'bg-[var(--panel-surface)]' : 'radar-empty-card'"
            >
                <h2 class="text-[length:var(--text-md)] font-semibold text-[var(--text-main)]">
                    {{ t("empty.sourceInactiveNoHistoryTitle") }}
                </h2>
                <p class="max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {{ t("empty.sourceInactiveNoHistoryBody") }}
                </p>
                <Button
                    v-if="controller.host.openSettingsSection"
                    size="sm"
                    variant="secondary"
                    @click="controller.host.openSettingsSection()"
                >
                    {{ t("empty.openPluginSettings") }}
                </Button>
            </div>
        </div>

        <!-- 5. 当前平台还没采过：给采集入口 -->
        <div
            v-else-if="controller.isPlatformUncollected.value"
            data-testid="radar-uncollected-state"
            class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center select-none"
        >
            <span class="i-lucide-radar h-7 w-7 text-[var(--text-muted)]" aria-hidden="true" />
            <h2 class="text-[length:var(--text-md)] font-semibold text-[var(--text-main)]">
                {{ t("empty.uncollectedTitle", {platform: controller.currentPlatformInfo.value?.displayName ?? ""}) }}
            </h2>
            <p
                v-if="controller.lastCollectFailureReason.value"
                role="alert"
                class="max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)] select-text"
            >
                {{ controller.lastCollectFailureReason.value }}
            </p>
            <div class="flex flex-wrap items-center justify-center gap-2">
                <Button
                    size="md"
                    variant="primary"
                    icon-class="i-lucide-refresh-cw"
                    :loading="controller.collectingBoards.value"
                    data-testid="radar-uncollected-collect-btn"
                    @click="controller.collectCurrentPlatform()"
                >
                    {{ t("empty.collectNow") }}
                </Button>
                <Button
                    v-if="controller.lastCollectFailureReason.value"
                    size="md"
                    variant="secondary"
                    icon-class="i-lucide-globe"
                    @click="controller.openDedicatedChromeLogin()"
                >
                    {{ t("channel.openDedicatedChrome") }}
                </Button>
                <Button
                    size="md"
                    variant="secondary"
                    icon-class="i-lucide-clipboard-paste"
                    @click="controller.openManualImportDialog()"
                >
                    {{ t("empty.importSnapshot") }}
                </Button>
            </div>
        </div>

        <!-- 6. 正式数据浏览态（基于看板容器自身宽度的三档自适应布局） -->
        <div
            v-else
            class="relative flex min-h-0 flex-1 overflow-hidden"
            :class="!overlayMode || layoutTier === 'narrow' ? '' : 'px-[var(--shell-gap)] pb-[var(--shell-gap)] pt-px'"
        >
            <!-- 档位 A：容器宽 >= 1040px → 可折叠 Splitter 左右双栏 -->
            <template v-if="layoutTier === 'wide'">
                <Splitter
                    direction="horizontal"
                    :panels="splitterPanels"
                    :sash-sizes="[overlayMode ? 5 : 1]"
                    class="h-full w-full"
                    @gesture-end="handleSplitterGestureEnd"
                >
                    <template #panel-main>
                        <div class="flex h-full min-w-0 flex-col overflow-hidden" :class="overlayMode ? 'radar-island' : 'bg-[var(--panel-surface)]'">
                            <RadarBoardBar :controller="controller">
                                <template #trailing>
                                    <IconButton
                                        v-if="controller.selectedWorkUid.value !== null && controller.dossierCollapsed.value"
                                        size="sm"
                                        icon-class="i-lucide-panel-right-open"
                                        :aria-label="t('dossier.expandDossier')"
                                        :title="t('dossier.expandDossier')"
                                        data-testid="radar-expand-dossier-btn"
                                        @click="controller.setDossierCollapsed(false)"
                                    />
                                </template>
                            </RadarBoardBar>
                            <RadarMacroDeck :controller="controller" />
                            <RadarWorksTable ref="worksTableRef" :controller="controller" />
                        </div>
                    </template>
                    <template #panel-dossier>
                        <div class="h-full overflow-hidden" :class="overlayMode ? 'radar-island' : 'border-l border-[var(--divider)] bg-[var(--panel-surface)]'">
                            <RadarBookDossier
                                :controller="controller"
                                @close="controller.setDossierCollapsed(true)"
                            />
                        </div>
                    </template>
                </Splitter>
            </template>

            <!-- 档位 B：容器宽 640..1039px → 主岛全宽 + 容器内右侧叠层滑出抽屉（防四栏挤压） -->
            <template v-else-if="layoutTier === 'medium'">
                <div class="flex h-full w-full min-w-0 flex-col overflow-hidden" :class="overlayMode ? 'radar-island' : 'bg-[var(--panel-surface)]'">
                    <RadarBoardBar :controller="controller">
                        <template #trailing>
                            <IconButton
                                v-if="controller.selectedWorkUid.value !== null && !controller.drawerDossierOpen.value"
                                size="sm"
                                icon-class="i-lucide-panel-right-open"
                                :aria-label="t('dossier.expandDossier')"
                                :title="t('dossier.expandDossier')"
                                data-testid="radar-open-medium-drawer-btn"
                                @click="controller.drawerDossierOpen.value = true"
                            />
                        </template>
                    </RadarBoardBar>
                    <RadarMacroDeck :controller="controller" />
                    <RadarWorksTable ref="worksTableRef" :controller="controller" />
                </div>

                <Transition name="radar-drawer">
                    <div
                        v-if="controller.drawerDossierOpen.value && controller.selectedWorkUid.value !== null"
                        class="radar-medium-drawer absolute inset-0 z-30 flex justify-end"
                        data-testid="radar-medium-drawer-backdrop"
                    >
                        <div
                            class="flex-1 bg-[var(--overlay-bg)]"
                            @click="controller.drawerDossierOpen.value = false"
                        />
                        <div
                            data-testid="radar-medium-drawer-sheet"
                            class="radar-medium-drawer-sheet my-px mr-[var(--shell-gap)] mb-[var(--shell-gap)] w-[min(436px,90%)] overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-panel)] shadow-[var(--elevation-dialog)]"
                        >
                            <RadarBookDossier
                                :controller="controller"
                                in-drawer
                                @close="controller.drawerDossierOpen.value = false"
                            />
                        </div>
                    </div>
                </Transition>
            </template>

            <!-- 档位 C：容器宽 < 640px（600px / 390px）→ 列表 ↔ 单书案卷单栏双页（v-show 保持列表滚动实例并原位恢复焦点） -->
            <template v-else>
                <div
                    v-show="controller.narrowPage.value === 'list' || controller.selectedWorkUid.value === null"
                    data-testid="radar-narrow-list-page"
                    class="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-panel)]"
                >
                    <RadarBoardBar :controller="controller" />
                    <RadarMacroDeck :controller="controller" />
                    <RadarWorksTable
                        ref="worksTableRef"
                        :controller="controller"
                        compact
                    />
                </div>

                <div
                    v-if="controller.narrowPage.value === 'dossier' && controller.selectedWorkUid.value !== null"
                    data-testid="radar-narrow-dossier-page"
                    class="h-full w-full overflow-hidden"
                >
                    <RadarBookDossier
                        :controller="controller"
                        show-back-button
                        @back="handleNarrowBackToList"
                    />
                </div>
            </template>
        </div>

        <!-- 非模态黄金三章对照浮窗与六类工具/立项交接浮窗 -->
        <RadarTriptychDialog :controller="controller" />
        <RadarDialogs :controller="controller" />
    </div>
</template>

<style scoped>
/* 书架全屏叠层模式下的纸岛：榜单与单书各一座，软边与投影取工作台外壳同一组令牌。 */
.radar-island {
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
    box-shadow: var(--shell-island-shadow);
}

/* 编辑区暖白纸面上的冷启动/空态引导卡：柔和暖微底加轻阴影，避免与纸面融成白墙。 */
.radar-empty-card {
    background-color: color-mix(in srgb, var(--bg-subtle) 42%, var(--panel-surface));
    box-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent),
        0 8px 20px -10px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

:root[data-nb-appearance="dark"] .radar-empty-card {
    background-color: color-mix(in srgb, var(--text-main) 4.5%, var(--panel-surface));
    box-shadow:
        0 1px 3px color-mix(in srgb, var(--shadow-color) 40%, transparent),
        0 14px 30px -12px color-mix(in srgb, var(--shadow-color) 52%, transparent);
}

.radar-collect {
    display: grid;
    grid-template-rows: 1fr;
}

.radar-collect-enter-active,
.radar-collect-leave-active {
    transition: grid-template-rows var(--motion-layout) var(--ease-layout), opacity var(--motion-layout) var(--ease-layout);
}

.radar-collect-enter-from,
.radar-collect-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .radar-collect-enter-active,
    .radar-collect-leave-active {
        transition: none;
    }
}

.radar-drawer-enter-active,
.radar-drawer-leave-active {
    transition: opacity var(--motion-move) var(--ease-layout);
}

.radar-drawer-enter-active .radar-medium-drawer-sheet,
.radar-drawer-leave-active .radar-medium-drawer-sheet {
    transition: transform var(--motion-move) var(--ease-layout);
}

.radar-drawer-enter-from,
.radar-drawer-leave-to {
    opacity: 0;
}

.radar-drawer-enter-from .radar-medium-drawer-sheet,
.radar-drawer-leave-to .radar-medium-drawer-sheet {
    transform: translateX(100%);
}

@media (prefers-reduced-motion: reduce) {
    .radar-drawer-enter-active .radar-medium-drawer-sheet,
    .radar-drawer-leave-active .radar-medium-drawer-sheet {
        transition: none;
    }

    .radar-drawer-enter-from .radar-medium-drawer-sheet,
    .radar-drawer-leave-to .radar-medium-drawer-sheet {
        transform: none;
    }
}
</style>
