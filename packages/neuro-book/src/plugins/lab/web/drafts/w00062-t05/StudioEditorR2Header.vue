<script setup lang="ts">
/**
 * 第 2 轮外壳顶栏：直接落在案头底色上、不画全宽底线。
 * 桌面端三段排布并将次动作退轻，突出唯一主按钮“发布本章”与宋体书名；
 * 窄屏（≤ 720px）收成 52px 单行主头，以书名下拉承载视图切换与返回创作中心，全部触控目标为 44px touch 档。
 */
import {Button, DropdownMenu, IconButton, Spinner, Tabs, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, TabsItem} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {READONLY_REASON} from "./model";
import type {SaveState} from "./model";

const props = defineProps<{
    workTitle: string;
    chapterCount: number;
    draftVersion: number;
    saveState: SaveState;
    readonly: boolean;
    loading: boolean;
    overLimit: boolean;
    compact: boolean;
    drawerMode: boolean;
    focusMode: boolean;
    mobileTreeOpen: boolean;
    readonlyDescId: string;
    navTabs: TabsItem[];
}>();

const emit = defineEmits<{
    (event: "navigate", target: string): void;
    (event: "toggle-tree"): void;
    (event: "save"): void;
    (event: "publish"): void;
    (event: "tab-change", value: string): void;
    (event: "overflow-select", id: string): void;
}>();

const saveDisabled = computed(() => props.readonly || props.loading || props.saveState === "unwritable" || props.saveState === "saving");
const publishDisabled = computed(() => props.readonly || props.loading || props.saveState === "unwritable" || props.overLimit);
const desktopSaveVariant = computed<"secondary" | "ghost">(() =>
    props.saveState === "dirty" || props.saveState === "error" ? "secondary" : "ghost",
);
const mobileSaveVariant = computed<"default" | "accent" | "danger">(() => {
    if (props.saveState === "error") return "danger";
    if (props.saveState === "dirty") return "accent";
    return "default";
});

const desktopOverflowItems: DropdownMenuItemData[] = [
    {id: "preview", label: "预览本章", iconClass: "i-lucide-book-open"},
    {id: "import", label: "导入章节", iconClass: "i-lucide-upload"},
];

const mobileNavItems = computed<DropdownMenuItemData[]>(() => [
    {id: "write", label: "写作", type: "radio", group: "studio-view", checked: true},
    {id: "toc", label: "目录总表", type: "radio", group: "studio-view", checked: false},
    {id: "settings", label: "作品设置", type: "radio", group: "studio-view", checked: false},
    {id: "sep-home", label: "", separator: true},
    {id: "studio-home", label: "返回创作中心", iconClass: "i-lucide-arrow-left"},
]);

const mobileOverflowItems = computed<DropdownMenuItemData[]>(() => [
    {id: "history", label: "版本历史", iconClass: "i-lucide-history"},
    {id: "preview", label: "预览本章", iconClass: "i-lucide-book-open"},
    {id: "sep-account", label: "", separator: true},
    {id: "account", label: "林", iconClass: "i-lucide-user", disabled: true},
]);

function handleMobileNavSelect(id: string): void {
    if (id === "studio-home") {
        emit("navigate", "studio-home");
        return;
    }
    emit("tab-change", id);
}

function handleMobileOverflowSelect(id: string): void {
    if (id === "history") {
        emit("navigate", "history");
        return;
    }
    emit("overflow-select", id);
}
</script>

<template>
    <header
        class="nse-r2-header"
        :class="{'nse-r2-header--compact': compact}"
        aria-label="作品工作台顶栏"
        data-studio-r2-header
    >
        <!-- 手机端：52px 单行主头，书名下拉切换视图 -->
        <template v-if="compact">
            <div class="nse-r2-header__mobile-left">
                <IconButton
                    icon-class="i-lucide-panel-left-open"
                    size="touch"
                    aria-label="打开章节目录"
                    :aria-expanded="mobileTreeOpen"
                    data-studio-toggle-tree
                    @click="emit('toggle-tree')"
                />
                <DropdownMenu :items="mobileNavItems" align="start" @select="handleMobileNavSelect">
                    <Button
                        variant="ghost"
                        size="touch"
                        class="nse-r2-view-trigger"
                        :aria-label="`${workTitle}，切换工作台视图`"
                        data-studio-view-menu
                    >
                        <span class="nse-r2-work-title">{{ workTitle }}</span>
                        <span class="i-lucide-chevron-down nse-r2-view-caret" aria-hidden="true" />
                    </Button>
                    <template #item-right="{item}">
                        <span v-if="item.id === 'toc'" class="nse-r2-menu-meta nse-r2-num">{{ chapterCount }}</span>
                    </template>
                </DropdownMenu>
            </div>

            <div class="nse-r2-header__mobile-right">
                <Tooltip :text="readonly ? READONLY_REASON : '保存草稿'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <IconButton
                            :icon-class="saveState === 'saving' ? '' : 'i-lucide-save'"
                            :variant="mobileSaveVariant"
                            size="touch"
                            :disabled="saveDisabled"
                            :aria-busy="saveState === 'saving' ? 'true' : undefined"
                            aria-label="保存草稿"
                            data-studio-save-btn
                            @click="emit('save')"
                        >
                            <Spinner v-if="saveState === 'saving'" size="sm" label="保存中" />
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip :text="readonly ? READONLY_REASON : '发布本章'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <Button
                            variant="primary"
                            size="touch"
                            :disabled="publishDisabled"
                            aria-label="发布本章"
                            data-studio-publish-btn
                            @click="emit('publish')"
                        >
                            发布
                        </Button>
                    </span>
                </Tooltip>
                <DropdownMenu :items="mobileOverflowItems" align="end" @select="handleMobileOverflowSelect">
                    <IconButton
                        icon-class="i-lucide-ellipsis"
                        size="touch"
                        aria-label="更多作品操作"
                        data-studio-more-btn
                    />
                    <template #item-right="{item}">
                        <span v-if="item.id === 'history'" class="nse-r2-menu-meta nse-r2-num">v{{ draftVersion }}</span>
                    </template>
                </DropdownMenu>
            </div>
        </template>

        <!-- 桌面 / 平板端：案头通透三段顶栏 -->
        <template v-else>
            <div class="nse-r2-header__left">
                <Tooltip text="创作中心">
                    <IconButton
                        icon-class="i-lucide-arrow-left"
                        size="sm"
                        aria-label="返回创作中心"
                        data-studio-back-btn
                        @click="emit('navigate', 'studio-home')"
                    />
                </Tooltip>
                <span class="nse-r2-work-title">{{ workTitle }}</span>
                <Tooltip :text="drawerMode ? '章节目录' : focusMode ? '展开目录树（Ctrl+\\）' : '折叠目录树（Ctrl+\\）'">
                    <IconButton
                        :icon-class="drawerMode || focusMode ? 'i-lucide-panel-left-open' : 'i-lucide-panel-left-close'"
                        size="sm"
                        :aria-label="drawerMode ? '打开章节目录' : focusMode ? '展开目录树' : '折叠目录树'"
                        :aria-expanded="drawerMode ? mobileTreeOpen : !focusMode"
                        data-studio-toggle-tree
                        @click="emit('toggle-tree')"
                    />
                </Tooltip>
            </div>

            <nav class="nse-r2-header__center" aria-label="工作台视图">
                <Tabs
                    model-value="write"
                    :items="navTabs"
                    size="sm"
                    :baseline="false"
                    plain-count
                    aria-label="作品视图切换"
                    @update:model-value="emit('tab-change', $event)"
                />
            </nav>

            <div class="nse-r2-header__right">
                <Tooltip text="版本历史">
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-history"
                        class="nse-r2-history-btn nse-r2-num"
                        :aria-label="`版本历史，当前 v${draftVersion}`"
                        data-studio-history
                        @click="emit('navigate', 'history')"
                    >
                        v{{ draftVersion }}
                    </Button>
                </Tooltip>
                <Tooltip :text="readonly ? READONLY_REASON : '保存草稿（Ctrl+S）'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <Button
                            :variant="desktopSaveVariant"
                            size="sm"
                            :loading="saveState === 'saving'"
                            :disabled="readonly || loading || saveState === 'unwritable'"
                            class="nse-r2-save-btn"
                            data-studio-save-btn
                            @click="emit('save')"
                        >
                            保存草稿
                        </Button>
                    </span>
                </Tooltip>
                <Tooltip :text="readonly ? READONLY_REASON : '发布本章'">
                    <span class="nse-r2-tip-host" :tabindex="readonly ? 0 : undefined" :aria-describedby="readonly ? readonlyDescId : undefined">
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="publishDisabled"
                            data-studio-publish-btn
                            @click="emit('publish')"
                        >
                            发布本章
                        </Button>
                    </span>
                </Tooltip>
                <DropdownMenu :items="desktopOverflowItems" align="end" @select="emit('overflow-select', $event)">
                    <IconButton
                        icon-class="i-lucide-ellipsis"
                        size="sm"
                        aria-label="更多作品操作"
                        data-studio-more-btn
                    />
                </DropdownMenu>
                <span class="nse-r2-avatar" aria-label="作者 林">林</span>
            </div>
        </template>
    </header>
</template>

<style scoped>
.nse-r2-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-4);
    height: 56px;
    padding: 0 var(--space-6) 0 var(--space-4);
    background-color: transparent;
    flex-shrink: 0;
    user-select: none;
}

.nse-r2-header--compact {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-1);
    height: 52px;
    padding: var(--space-2);
}

.nse-r2-header__left,
.nse-r2-header__mobile-left {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.nse-r2-header__mobile-left {
    flex: 1;
    gap: 0;
}

.nse-r2-header__center {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.nse-r2-header__right,
.nse-r2-header__mobile-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    flex-shrink: 0;
}

.nse-r2-header__mobile-right {
    gap: var(--space-1);
}

.nse-r2-work-title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 1.3;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nse-r2-header__left .nse-r2-work-title {
    padding-inline: var(--space-1) var(--space-2);
}

.nse-r2-view-trigger {
    min-width: 0;
    max-width: 100%;
    justify-content: flex-start;
}

.nse-r2-view-caret {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.nse-r2-menu-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-left: var(--space-4);
}

.nse-r2-history-btn {
    color: var(--text-muted);
}

.nse-r2-save-btn {
    min-width: 78px;
}

.nse-r2-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-left: var(--space-1);
    border-radius: var(--radius-pill);
    border: var(--border-w) solid var(--divider);
    background-color: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 72%, var(--bg-main));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    flex-shrink: 0;
}

.nse-r2-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.nse-r2-num {
    font-variant-numeric: tabular-nums;
}
</style>
