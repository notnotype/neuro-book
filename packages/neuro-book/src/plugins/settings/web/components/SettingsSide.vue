<script setup lang="ts">
/**
 * 设置窗口的左栏（同名 .md，docs/specs/settings/settings-window.md 输出 1、7、21）：搜索、改谁的设置、目录；搜索时目录让位给
 * 搜索结果。全部读窗口模型，操作交回模型。
 */
import {Input, Tooltip, ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchValue} from "@notnotype/nb-ui/components";
import {useActiveSlide, useHoverSlide} from "@notnotype/nb-ui/composables";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";

import {PRODUCT_VERSION} from "nbook/shared/product";
import type {SettingLayer} from "nbook/shared/settings";
import HighlightedText from "nbook/ui/settings/HighlightedText.vue";

import {composing} from "../keys";
import type {SettingsHit, SettingsNavItem, SettingsWindow} from "../settings-window";
import {useSettingsText} from "../text";
import SettingsPlaceTile from "./SettingsPlaceTile.vue";
import SettingsScopeCover from "./SettingsScopeCover.vue";

defineOptions({name: "SettingsSide"});

const props = defineProps<{window: SettingsWindow}>();

const model = props.window;
const text = useSettingsText();
const root = ref<HTMLElement | null>(null);
const searchId = `settings-search-${useId()}`;
const searching = computed(() => model.words.value.length > 0);

const scopes = computed(() => [
    {value: "user", label: text("window.user")},
    {value: "project", label: model.projectTitle.value ?? text("window.project")},
]);

// ── 目录 ──

const navRef = ref<HTMLElement | null>(null);
const items = computed(() => model.nav.value.flatMap((group) => group.items));

useActiveSlide({
    active: () => (searching.value ? null : model.place.value),
    marker: () => navRef.value?.querySelector<HTMLElement>(".settings-side__pill") ?? null,
});
const hoverBlock = ref<HTMLElement | null>(null);
useHoverSlide({group: () => navRef.value, block: () => hoverBlock.value, items: "[data-settings-nav]"});

/*
 * 被截断的名字悬停时用 Tooltip 显示全名。要在悬停之前就知道截断了没有：Tooltip 的 disabled 只挡新的悬停，悬停当时再量、再
 * 放开要等下一次重绘，第一次悬停会错过。所以在左栏尺寸变化与目录变化后量一遍。
 */
const truncated = ref<ReadonlySet<string>>(new Set());

/** 比文字范围与框的实际宽度：`scrollWidth`、`clientWidth` 取整，不到 1px 的溢出量不出来，而浏览器照样画省略号。 */
function overflows(label: HTMLElement): boolean {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getBoundingClientRect().width > label.getBoundingClientRect().width + 0.01;
}

function measureTruncation(): void {
    const next = new Set<string>();
    for (const element of navRef.value?.querySelectorAll<HTMLElement>("[data-settings-nav]") ?? []) {
        const label = element.querySelector<HTMLElement>(".settings-side__text");
        if (label !== null && overflows(label)) next.add(element.dataset.settingsNav ?? "");
    }
    if (next.size !== truncated.value.size || [...next].some((id) => !truncated.value.has(id))) truncated.value = next;
}

const resize = new ResizeObserver(measureTruncation);
watch(navRef, (element, previous) => {
    if (previous) resize.unobserve(previous);
    if (element) resize.observe(element);
});
watch(items, () => void nextTick(measureTruncation));
onBeforeUnmount(() => resize.disconnect());

function focusCurrent(): void {
    root.value?.querySelector<HTMLElement>("[data-settings-nav-current]")?.focus();
}

function onNavKeydown(event: KeyboardEvent): void {
    if (items.value.length === 0) return;
    const at = items.value.findIndex((item) => item.id === model.place.value);
    // 窄窗口里目录横排：左右键与上下键同义，两种排法都认，不按版式分支。
    const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
    const backward = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const target: SettingsNavItem | undefined = forward ? items.value[Math.min(at + 1, items.value.length - 1)]
        : backward ? items.value[Math.max(at - 1, 0)]
            : event.key === "Home" ? items.value[0]
                : event.key === "End" ? items.value[items.value.length - 1]
                    : undefined;
    if (target === undefined) return;
    event.preventDefault();
    model.select(target.id);
    void nextTick(focusCurrent);
}

// ── 搜索 ──

const active = ref(0);
const hitKey = (hit: SettingsHit): string => `${hit.target}\n${hit.key ?? ""}`;

/**
 * 边打字边落到第一处：右边跟着显示它所在的一页，用上下键换下一处。眼前的页面有没保存的改动时不自己跳，等用户选了再按平常的
 * 规矩先问。
 */
watch(() => model.hits.value.map(hitKey).join("\u0000"), () => {
    active.value = 0;
    const first = model.hits.value[0];
    if (first !== undefined && !model.unsaved.value) model.land(first);
});

function land(index: number): void {
    const hit = model.hits.value[index];
    if (hit === undefined) return;
    active.value = index;
    model.land(hit);
    void nextTick(() => root.value?.querySelector<HTMLElement>("[data-settings-result-current]")?.scrollIntoView({block: "nearest"}));
}

function searchInput(): HTMLInputElement | null {
    return root.value?.querySelector<HTMLInputElement>(`#${CSS.escape(searchId)}`) ?? null;
}

function onSearchKeydown(event: KeyboardEvent): void {
    if (composing(event)) return;
    const count = model.hits.value.length;
    if (event.key === "Escape" && model.query.value !== "") {
        // 框里有字时 Esc 只清空；先拦下，窗口的 Esc 关闭看到已处理就不关（输出 21）。
        event.preventDefault();
        model.search("");
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (count > 0) {
            event.preventDefault();
            land((active.value + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
        } else if (event.key === "ArrowDown" && !searching.value) {
            event.preventDefault();
            focusCurrent();
        }
    } else if (event.key === "Enter" && count > 0) {
        event.preventDefault();
        land(active.value);
    }
}

/** 清空之后按钮自己消失：焦点放回输入框，键盘用户不用重新找。 */
function clearSearch(): void {
    model.search("");
    void nextTick(() => searchInput()?.focus());
}

defineExpose({
    /** 把焦点放到目录的当前项；正在搜索时放到输入框。 */
    focusCurrent: () => (searching.value ? searchInput()?.focus() : focusCurrent()),
    focusSearch: () => searchInput()?.focus(),
    focusScope: () => root.value?.querySelector<HTMLElement>("[data-settings-tabs] [aria-checked='true']")?.focus(),
});
</script>

<template>
    <div ref="root" class="settings-side" :data-searching="searching ? '' : undefined">
        <!-- 窗口没有标题栏，这一块的空白处是拖动窗口的地方。 -->
        <div class="settings-side__tools" data-dialog-drag>
            <label :for="searchId" class="settings-side__sr-only">{{ text('window.search') }}</label>
            <Input
                :id="searchId"
                class="settings-side__search"
                data-settings-search
                type="search"
                icon-class="i-lucide-search"
                clearable
                :clear-label="text('window.clearSearch')"
                :placeholder="text('window.search')"
                :model-value="model.query.value"
                @update:model-value="(value: string) => model.search(value)"
                @keydown="onSearchKeydown"
                @clear="clearSearch"
            />
            <ViewSwitch
                v-if="model.bound.value && !searching"
                class="settings-side__scope"
                data-settings-tabs
                v-bind="nbTarget('settings.layers')"
                full-width
                size="sm"
                :model-value="model.layer.value"
                :options="scopes"
                :aria-label="text('window.tabs')"
                @update:model-value="(value: ViewSwitchValue) => model.setLayer(value as SettingLayer)"
            >
                <template #option-prefix="{option}"><SettingsScopeCover :layer="option.value as SettingLayer" /></template>
            </ViewSwitch>
        </div>
        <nav v-show="!searching" ref="navRef" class="settings-side__nav" :aria-label="text('window.nav')" @keydown="onNavKeydown">
            <span ref="hoverBlock" class="nb-ui-hover-slide" aria-hidden="true"></span>
            <div v-for="group in model.nav.value" :key="group.id" class="settings-side__group" :data-settings-nav-group="group.id">
                <Tooltip v-for="item in group.items" :key="item.id" :text="item.title" :disabled="!truncated.has(item.id)" side="right">
                    <button
                        type="button"
                        class="settings-side__item nb-ui-focus-ring-inset"
                        :tabindex="item.id === model.place.value ? 0 : -1"
                        :aria-current="item.id === model.place.value ? 'page' : undefined"
                        :data-settings-nav="item.id"
                        v-bind="nbTarget('settings.section', item.id)"
                        :data-settings-nav-current="item.id === model.place.value ? '' : undefined"
                        :data-settings-nav-shared="item.shared ? '' : undefined"
                        :data-settings-nav-truncated="truncated.has(item.id) ? '' : undefined"
                        @click="model.select(item.id)"
                    >
                        <span v-if="item.id === model.place.value" class="settings-side__pill" aria-hidden="true"></span>
                        <SettingsPlaceTile :place="item.place" :icon="item.icon" />
                        <span class="settings-side__text">{{ item.title }}</span>
                        <span v-if="item.place === 'about'" class="settings-side__version" data-settings-nav-version>v{{ PRODUCT_VERSION }}</span>
                    </button>
                </Tooltip>
            </div>
        </nav>
        <div v-if="searching" class="settings-side__results">
            <span class="settings-side__sr-only" role="status" aria-live="polite" data-settings-result-count>{{ text('window.hitCount', {count: model.hits.value.length}) }}</span>
            <ul v-if="model.hits.value.length > 0" class="settings-side__hits" :aria-label="text('window.hits')">
                <li v-for="(hit, index) in model.hits.value" :key="hitKey(hit)">
                    <button
                        type="button"
                        class="settings-side__item settings-side__item--hit nb-ui-focus-ring-inset"
                        :aria-current="index === active ? 'true' : undefined"
                        :data-settings-result="hit.key ?? hit.target"
                        :data-settings-result-current="index === active ? '' : undefined"
                        @click="land(index)"
                    >
                        <span v-if="index === active" class="settings-side__pill" aria-hidden="true"></span>
                        <SettingsPlaceTile :place="hit.place" :icon="hit.icon" />
                        <span class="settings-side__text">
                            <span class="settings-side__line"><HighlightedText :text="hit.title" :words="model.words.value" /></span>
                            <span class="settings-side__line settings-side__note"><HighlightedText :text="hit.note" :words="model.words.value" /></span>
                        </span>
                    </button>
                </li>
            </ul>
            <div v-else class="settings-side__none" data-settings-no-results>
                <p>{{ text('window.noResults', {query: model.query.value.trim()}) }}</p>
                <button type="button" class="settings-side__all nb-ui-focus-ring" @click="clearSearch">{{ text('window.showAll') }}</button>
            </div>
        </div>
    </div>
</template>

<style scoped>
/* 嵌在窗口里的一块：离窗口三边各 8px，圆角比窗口的小 8px，同心；没有描边也没有竖线，靠底色和右边分开。 */
.settings-side {
    display: flex;
    width: 236px;
    min-height: 0;
    flex: none;
    flex-direction: column;
    margin: 8px 0 8px 8px;
    border-radius: calc(var(--radius-dialog) - 8px);
    background: color-mix(in srgb, var(--bg-main) 52%, var(--bg-sidebar));
    overflow: clip;
}

.settings-side__tools {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 10px;
    padding: 10px 10px 0;
}

.settings-side__search {
    flex: none;
    width: 100%;
}

/*
 * 改谁的设置：两块严格等宽（`fullWidth` 的等分列），无底槽，选中的那块单独浮起为亮纸片（`ViewSwitch`），
 * 高度放得下小封面，切换时零跳动。
 */
.settings-side .settings-side__scope {
    --radius-control: var(--radius-button-lg);

    gap: var(--space-2);
}

.settings-side__scope :deep([role="radio"]) {
    height: 48px;
    justify-content: flex-start;
    /* 那摞书斜着，两侧各画出去几个像素，间距要连它一起让开。 */
    gap: 7px;
    padding: 0 6px 0 7px;
    font-size: var(--text-sm);
}

.settings-side__scope :deep(.settings-scope-cover) {
    opacity: 0.62;
    transition: opacity var(--motion-fast) var(--ease-layout), translate var(--motion-move) var(--ease-layout);
}

.settings-side__scope :deep([role="radio"]:hover .settings-scope-cover) {
    opacity: 1;
}

.settings-side__scope :deep([aria-checked="true"] .settings-scope-cover) {
    opacity: 1;
    translate: 0 -1px;
}

.settings-side__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

/* 目录与结果各自滚动，上下两端淡出，不画滚动条：一共十几行，看得出还有没有。 */
.settings-side__nav,
.settings-side__results {
    /* 目录是框架，不供选字（nb-ui 规范的“文字能否选中”）。 */
    user-select: none;
    position: relative;
    isolation: isolate;
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 12px 10px 16px;
    scrollbar-width: none;
    mask: linear-gradient(transparent, black 12px, black calc(100% - 18px), transparent);
}

.settings-side__group + .settings-side__group {
    margin-top: 14px;
}

.settings-side__item {
    position: relative;
    display: flex;
    width: 100%;
    height: 36px;
    align-items: center;
    gap: 10px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

/* 目录的悬停底是跟着鼠标滑的那一块（`useHoverSlide`）；搜索结果项数不定，各自变色。 */
.settings-side__item--hit:hover:not([aria-current]) {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.settings-side__item :deep(.settings-place-tile) {
    transition: scale var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.settings-side__item:active :deep(.settings-place-tile) {
    scale: 0.93;
}

/* 看着一本书时，没有单本书设置的页写淡一档，照样能点。 */
.settings-side__item[data-settings-nav-shared]:not([aria-current]) {
    color: var(--text-muted);
}

.settings-side__item[data-settings-nav-shared]:not([aria-current]) :deep(.settings-place-tile) {
    opacity: 0.55;
}

.settings-side__item[aria-current] {
    color: var(--text-inverse);
}

/* 当前项的底：换页时从旧的一项滑过来，画在所有条目的文字下面（容器的 `isolation`）。 */
.settings-side__pill {
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: linear-gradient(color-mix(in srgb, var(--accent-main) 91%, var(--bg-panel)), var(--accent-main));
    box-shadow: 0 1px 3px color-mix(in srgb, var(--accent-main) 45%, transparent);
    pointer-events: none;
}

.settings-side__text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.settings-side__version {
    margin-left: auto;
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
}

.settings-side__item[aria-current] .settings-side__version {
    color: color-mix(in srgb, var(--text-inverse) 82%, transparent);
}

.settings-side__hits {
    display: flex;
    margin: 0;
    padding: 0;
    flex-direction: column;
    gap: 2px;
    list-style: none;
}

.settings-side__item--hit {
    height: 50px;
}

.settings-side__line {
    display: block;
    overflow: hidden;
    line-height: 18px;
    text-overflow: ellipsis;
}

.settings-side__note {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.settings-side__item :deep(mark) {
    background: none;
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

.settings-side__item[aria-current] :deep(mark) {
    color: inherit;
}

.settings-side__item[aria-current] .settings-side__note {
    color: color-mix(in srgb, var(--text-inverse) 82%, transparent);
}

.settings-side__none {
    padding: 32px 12px;
    color: var(--text-muted);
    font-size: var(--text-sm);
    line-height: 20px;
    overflow-wrap: anywhere;
    text-align: center;
    white-space: normal;
}

.settings-side__none p {
    margin: 0 0 var(--space-4);
}

.settings-side__all {
    height: var(--control-h-sm);
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-button-sm);
    background: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
}

.settings-side__all:hover {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

/*
 * 窄窗口（窗口自己比 600px 窄，输出 16）：左栏变成顶上一块，搜索与范围并排，下面目录横排、可以横向滚动；搜索结果竖排，最多占
 * 半个窗口。判据是窗口自己的宽度（`.settings-window` 是尺寸容器），不是屏幕宽度。
 */
@container (max-width: 600px) {
    .settings-side {
        width: auto;
        max-height: 50%;
        margin: 8px 8px 0;
    }

    /* 右端给关闭按钮让位。 */
    .settings-side__tools {
        flex-direction: row;
        align-items: center;
        gap: 6px;
        padding: 6px 38px 0 6px;
    }

    .settings-side__search {
        width: auto;
        min-width: 0;
        flex: 1 1 0;
    }

    .settings-side .settings-side__scope {
        min-width: 0;
        flex: 1.55 1 0;
        gap: var(--space-1);
    }

    .settings-side__scope :deep([role="radio"]) {
        height: 30px;
        justify-content: center;
        padding-inline: 4px;
        font-size: var(--text-xs);
    }

    .settings-side__scope :deep(.settings-scope-cover) {
        display: none;
    }

    .settings-side__nav {
        display: flex;
        flex: none;
        gap: 10px;
        overflow: auto hidden;
        padding: 8px 6px;
        mask: linear-gradient(90deg, transparent, black 8px, black calc(100% - 24px), transparent);
    }

    .settings-side__group {
        display: flex;
        flex: none;
    }

    .settings-side__group + .settings-side__group {
        margin-top: 0;
    }

    .settings-side__item:not(.settings-side__item--hit) {
        width: auto;
        padding-right: 12px;
    }

    .settings-side__version {
        display: none;
    }

    .settings-side__results {
        flex: 0 1 auto;
    }
}
</style>
