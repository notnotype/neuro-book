<script setup lang="ts">
import {Button, DropdownMenu, IconButton, Spinner, Tabs, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, TabsItem} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {RouterLink} from "vue-router";

import {UserMenu} from "../../layouts/user-menu";
import {useNovelsText} from "../../text";
import type {StudioHeaderAction, StudioView} from "./studio-model";

const props = defineProps<{
    view: StudioView;
    workTitle: string;
    /** 目录总表标签上的章数。 */
    chapterCount: number;
    compact: boolean;
    drawerMode: boolean;
    /** 容器宽度不超过 `HEADER_TIGHT_MAX_WIDTH`：桌面右侧的次要动作只留图标（见下面“桌面右侧让位”）。 */
    tight: boolean;
    /** 桌面常驻目录是否收起（专注态）。 */
    treeCollapsed: boolean;
    /** 手机与窄窗的目录抽屉是否开着。 */
    drawerOpen: boolean;
    hasChapter: boolean;
    draftVersion: number | null;
    saveDisabled: boolean;
    saveLoading: boolean;
    /** 有未保存更改或保存失败时保存按钮抬一档，平时退轻。 */
    saveEmphasis: boolean;
    saveFailed: boolean;
    publishDisabled: boolean;
    publishLoading: boolean;
    /** 保存与发布被禁用时的原因（只读、写不出、超限），没有则为空串。 */
    disabledHint: string;
    /** 当前章的更多操作（预览、撤回、删除）。 */
    chapterItems: readonly DropdownMenuItemData[];
    /** 目录总表与作品设置视图的右侧动作；第一个是主动作。 */
    viewActions: readonly StudioHeaderAction[];
    signedIn: boolean;
}>();

const emit = defineEmits<{
    (event: "update:view", value: StudioView): void;
    (event: "toggle-tree"): void;
    (event: "save"): void;
    (event: "publish"): void;
    (event: "history"): void;
    (event: "home"): void;
    (event: "chapter-action", id: string): void;
    (event: "view-action", id: string): void;
    (event: "account", id: "me" | "logout"): void;
}>();

const t = useNovelsText();

const tabs = computed<TabsItem[]>(() => [
    {value: "write", label: t("studio.tabWrite")},
    {value: "toc", label: t("studio.tabToc"), count: props.chapterCount},
    {value: "settings", label: t("studio.tabSettings")},
]);

const saveVariant = computed<"secondary" | "ghost">(() => (props.saveEmphasis ? "secondary" : "ghost"));
const compactSaveVariant = computed<"default" | "accent" | "danger">(() => {
    if (props.saveFailed) return "danger";
    return props.saveEmphasis ? "accent" : "default";
});

const treeLabel = computed(() => {
    if (props.drawerMode) return t("studio.shell.treeOpen");
    return props.treeCollapsed ? t("studio.shell.treeExpand") : t("studio.shell.treeCollapse");
});
const treeTip = computed(() => {
    if (props.drawerMode) return t("studio.shell.treeOpen");
    return props.treeCollapsed ? t("studio.shell.treeExpandTip") : t("studio.shell.treeCollapseTip");
});
const treeExpanded = computed(() => (props.drawerMode ? props.drawerOpen : !props.treeCollapsed));
const treeIcon = computed(() =>
    props.drawerMode || props.treeCollapsed ? "i-lucide-panel-left-open" : "i-lucide-panel-left-close",
);

const saveTip = computed(() => props.disabledHint || t("studio.shell.saveTip"));
const publishTip = computed(() => props.disabledHint || t("studio.publish"));

/** 手机书名下拉：三个视图的单选加回创作中心。 */
const viewMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "write", label: t("studio.tabWrite"), type: "radio", group: "studio-view", checked: props.view === "write"},
    {id: "toc", label: t("studio.tabToc"), type: "radio", group: "studio-view", checked: props.view === "toc"},
    {id: "settings", label: t("studio.tabSettings"), type: "radio", group: "studio-view", checked: props.view === "settings"},
    {id: "sep-home", label: "", separator: true},
    {id: "home", label: t("studio.shell.back"), iconClass: "i-lucide-arrow-left"},
]);

/** 手机“更多”：写作视图放历史与当前章操作，其余视图放主动作之外的动作；账号放最后。 */
const compactMoreItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = [];
    if (props.view === "write") {
        items.push({id: "history", label: t("studio.history"), iconClass: "i-lucide-history", disabled: !props.hasChapter});
        for (const item of props.chapterItems) items.push({...item, id: `chapter:${item.id}`});
    } else {
        for (const action of props.viewActions.slice(1)) {
            items.push({id: `view:${action.id}`, label: action.label, iconClass: action.iconClass, disabled: action.disabled});
        }
    }
    if (props.signedIn) {
        if (items.length > 0) items.push({id: "sep-account", label: "", separator: true});
        items.push({id: "me", label: t("brand.me"), iconClass: "i-lucide-user"});
        items.push({id: "logout", label: t("brand.logout"), iconClass: "i-lucide-log-out"});
    }
    return items;
});

const primaryAction = computed(() => props.viewActions[0] ?? null);

/*
 * 桌面右侧让位：中间的标签组靠两侧等宽的栏绝对居中，右侧动作放不下自己那一栏时会压到标签上（页面宽度够的话不会）。
 * 所以容器变窄时右侧先让位，而不是让标签跟着挪：宽度由大到小，先是目录总表里主动作之外带图标的动作只留图标（`tight`），
 * 再是写作视图的版本号文字与“保存草稿”的文字去掉（`drawerMode`）。文字去掉的按钮名字不变，悬停提示照旧。
 * 各档的阈值与右侧各档的实际宽度对应，`e2e/shell.e2e.ts` 在 721 到 1280 像素逐个宽度量过两两不重叠。
 */
const ACTION_ICON_BUTTON_VARIANT = {primary: "primary", secondary: "secondary", ghost: "default"} as const;
function showsLabel(action: StudioHeaderAction, index: number): boolean {
    return !props.tight || index === 0 || !action.iconClass;
}

function onViewMenuSelect(id: string): void {
    if (id === "home") emit("home");
    else if (id === "write" || id === "toc" || id === "settings") emit("update:view", id);
}

function onCompactMoreSelect(id: string): void {
    if (id === "history") emit("history");
    else if (id === "me" || id === "logout") emit("account", id);
    else if (id.startsWith("chapter:")) emit("chapter-action", id.slice("chapter:".length));
    else if (id.startsWith("view:")) emit("view-action", id.slice("view:".length));
}

function onTabsUpdate(value: string | number): void {
    if (value === "write" || value === "toc" || value === "settings") emit("update:view", value);
}

function attrsOf(action: StudioHeaderAction): Record<string, string> {
    return action.attr ? {[action.attr]: ""} : {};
}
</script>

<template>
    <header
        class="ssh"
        :class="{'ssh--compact': compact}"
        :aria-label="t('studio.shell.nav')"
        data-studio-header
    >
        <!-- 手机：52px 单行，书名下拉切换视图 -->
        <template v-if="compact">
            <div class="ssh__mobile-left">
                <IconButton
                    v-if="view === 'write'"
                    :icon-class="treeIcon"
                    size="touch"
                    :aria-label="treeLabel"
                    :aria-expanded="treeExpanded"
                    data-studio-toggle-tree
                    @click="emit('toggle-tree')"
                />
                <DropdownMenu :items="viewMenuItems" align="start" @select="onViewMenuSelect">
                    <Button
                        variant="ghost"
                        size="touch"
                        class="ssh__view-trigger"
                        :aria-label="t('studio.shell.viewMenu', {title: workTitle})"
                        data-studio-view-menu
                    >
                        <span class="ssh__title ns-work-name">{{ workTitle }}</span>
                        <span class="i-lucide-chevron-down ssh__caret" aria-hidden="true" />
                    </Button>
                    <template #item-right="{item}">
                        <span v-if="item.id === 'toc'" class="ssh__menu-meta">{{ chapterCount }}</span>
                    </template>
                </DropdownMenu>
            </div>

            <div class="ssh__mobile-right">
                <template v-if="view === 'write'">
                    <Tooltip :text="saveTip">
                        <span class="ssh__tip-host">
                            <IconButton
                                :icon-class="saveLoading ? '' : 'i-lucide-save'"
                                :variant="compactSaveVariant"
                                size="touch"
                                :disabled="saveDisabled"
                                :aria-busy="saveLoading ? 'true' : undefined"
                                :aria-label="t('studio.saveDraft')"
                                data-studio-save-draft
                                @click="emit('save')"
                            >
                                <Spinner v-if="saveLoading" size="sm" :label="t('studio.rail.saving')" />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip :text="publishTip">
                        <span class="ssh__tip-host">
                            <Button
                                variant="primary"
                                size="touch"
                                :disabled="publishDisabled"
                                :loading="publishLoading"
                                :aria-label="t('studio.publish')"
                                data-studio-publish
                                @click="emit('publish')"
                            >
                                {{ t("studio.shell.publishShort") }}
                            </Button>
                        </span>
                    </Tooltip>
                </template>
                <Button
                    v-else-if="primaryAction"
                    :variant="primaryAction.variant"
                    size="touch"
                    :disabled="primaryAction.disabled"
                    v-bind="attrsOf(primaryAction)"
                    @click="emit('view-action', primaryAction.id)"
                >
                    {{ primaryAction.label }}
                </Button>
                <DropdownMenu
                    v-if="compactMoreItems.length > 0"
                    :items="compactMoreItems"
                    align="end"
                    @select="onCompactMoreSelect"
                >
                    <IconButton
                        icon-class="i-lucide-ellipsis"
                        size="touch"
                        :aria-label="t('studio.shell.more')"
                        data-studio-more-btn
                    />
                    <template #item-right="{item}">
                        <span v-if="item.id === 'history' && draftVersion !== null" class="ssh__menu-meta">v{{ draftVersion }}</span>
                    </template>
                </DropdownMenu>
            </div>
        </template>

        <!-- 桌面与平板：直接落在页面底色上的三段 -->
        <template v-else>
            <div class="ssh__left">
                <Tooltip :text="t('brand.studio')">
                    <IconButton
                        :as="RouterLink"
                        to="/studio"
                        icon-class="i-lucide-arrow-left"
                        size="sm"
                        :aria-label="t('studio.shell.back')"
                        data-studio-back-btn
                    />
                </Tooltip>
                <span class="ssh__title ns-work-name">{{ workTitle }}</span>
                <Tooltip v-if="view === 'write'" :text="treeTip">
                    <IconButton
                        :icon-class="treeIcon"
                        size="sm"
                        :aria-label="treeLabel"
                        :aria-expanded="treeExpanded"
                        data-studio-toggle-tree
                        @click="emit('toggle-tree')"
                    />
                </Tooltip>
            </div>

            <nav class="ssh__center" :aria-label="t('studio.shell.nav')">
                <Tabs
                    :model-value="view"
                    :items="tabs"
                    size="sm"
                    :baseline="false"
                    plain-count
                    data-studio-tabs
                    @update:model-value="onTabsUpdate"
                />
            </nav>

            <div class="ssh__right">
                <template v-if="view === 'write'">
                    <Tooltip :text="t('studio.history')">
                        <Button
                            variant="ghost"
                            size="sm"
                            icon-class="i-lucide-history"
                            class="ssh__history"
                            :disabled="!hasChapter"
                            :aria-label="t('studio.shell.historyLabel', {version: draftVersion ?? 1})"
                            data-studio-history
                            @click="emit('history')"
                        >
                            <template v-if="draftVersion !== null && !drawerMode">v{{ draftVersion }}</template>
                        </Button>
                    </Tooltip>
                    <Tooltip :text="saveTip">
                        <span class="ssh__tip-host">
                            <IconButton
                                v-if="drawerMode"
                                :icon-class="saveLoading ? '' : 'i-lucide-save'"
                                :variant="compactSaveVariant"
                                size="sm"
                                :disabled="saveDisabled"
                                :aria-busy="saveLoading ? 'true' : undefined"
                                :aria-label="t('studio.saveDraft')"
                                data-studio-save-draft
                                @click="emit('save')"
                            >
                                <Spinner v-if="saveLoading" size="sm" :label="t('studio.rail.saving')" />
                            </IconButton>
                            <Button
                                v-else
                                :variant="saveVariant"
                                size="sm"
                                class="ssh__save"
                                :loading="saveLoading"
                                :disabled="saveDisabled"
                                data-studio-save-draft
                                @click="emit('save')"
                            >
                                {{ t("studio.saveDraft") }}
                            </Button>
                        </span>
                    </Tooltip>
                    <Tooltip :text="publishTip">
                        <span class="ssh__tip-host">
                            <Button
                                variant="primary"
                                size="sm"
                                :loading="publishLoading"
                                :disabled="publishDisabled"
                                data-studio-publish
                                @click="emit('publish')"
                            >
                                {{ t("studio.publish") }}
                            </Button>
                        </span>
                    </Tooltip>
                    <DropdownMenu
                        v-if="chapterItems.length > 0"
                        :items="[...chapterItems]"
                        align="end"
                        @select="emit('chapter-action', $event)"
                    >
                        <IconButton icon-class="i-lucide-ellipsis" size="sm" :aria-label="t('studio.shell.more')" data-studio-more-btn />
                    </DropdownMenu>
                </template>
                <template v-else>
                    <template v-for="(action, index) in viewActions" :key="action.id">
                        <Button
                            v-if="showsLabel(action, index)"
                            :variant="action.variant"
                            size="sm"
                            :icon-class="action.iconClass"
                            :disabled="action.disabled"
                            v-bind="attrsOf(action)"
                            @click="emit('view-action', action.id)"
                        >
                            {{ action.label }}
                        </Button>
                        <Tooltip v-else :text="action.label">
                            <span class="ssh__tip-host">
                                <IconButton
                                    :icon-class="action.iconClass"
                                    :variant="ACTION_ICON_BUTTON_VARIANT[action.variant]"
                                    size="sm"
                                    :disabled="action.disabled"
                                    :aria-label="action.label"
                                    v-bind="attrsOf(action)"
                                    @click="emit('view-action', action.id)"
                                />
                            </span>
                        </Tooltip>
                    </template>
                </template>
                <div v-if="signedIn" class="ssh__account">
                    <UserMenu compact />
                </div>
            </div>
        </template>
    </header>
</template>

<style scoped>
/* 顶栏直接落在页面底色上，不画底线与底板；桌面三段，中段标签绝对居中于两侧等宽的栏。 */
.ssh {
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

.ssh--compact {
    display: flex;
    justify-content: space-between;
    gap: var(--space-1);
    height: 52px;
    padding: var(--space-2);
}

.ssh__left,
.ssh__mobile-left {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.ssh__mobile-left {
    flex: 1;
    gap: 0;
}

.ssh__center {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.ssh__right,
.ssh__mobile-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 0;
}

.ssh__mobile-right {
    flex-shrink: 0;
    gap: var(--space-1);
}

.ssh__title {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 1.3;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ssh__left .ssh__title {
    padding-inline: var(--space-1) var(--space-2);
}

.ssh__view-trigger {
    min-width: 0;
    max-width: 100%;
    justify-content: flex-start;
}

.ssh__caret {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.ssh__menu-meta {
    margin-left: var(--space-4);
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ssh__history {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ssh__save {
    min-width: 78px;
}

.ssh__tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.ssh__account {
    display: flex;
    align-items: center;
    margin-left: var(--space-1);
}
</style>
