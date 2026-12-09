<script setup lang="ts">
/**
 * 插件页左栏（同名 .md）：参照 `ProviderRail` 与 `ProfileRail`。
 *
 * - 顶部固定“市场”项（行尾写可用市场里的插件总数）与一条分隔线，下面才是分组列表；
 * - 分组：需处理（被封禁、有问题或可更新的第三方插件；它们在“第三方”里也各有一行）、第三方、内置；每行等高，行尾定宽一格画主状态图标，
 *   状态的文字写在 `title` 与读屏描述里；
 * - 键盘：上下键、Home、End 在“市场”、“第三方”与“内置”的条目之间移动并选中，只有当前项在 Tab 序列里；“需处理”里的是同一批插件的快捷入口，
 *   不进方向键的序列（同一个插件不在序列里出现两次）；
 * - 底部固定的动作区：有可更新的插件时“全部更新”，常驻的“检查更新”与上次检查的时间，以及“安装插件…”。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import type {PluginListEntry} from "../../shared/contracts";
import {pluginIconOf} from "../plugin-status";
import type {StatusView} from "../plugin-status";
import {usePluginsText} from "../text";

const props = defineProps<{
    attention: ReadonlyArray<PluginListEntry>;
    thirdParty: ReadonlyArray<PluginListEntry>;
    builtin: ReadonlyArray<PluginListEntry>;
    /** 每个插件的状态（左栏只用主状态）；缺了的当作没有状态。 */
    statuses: ReadonlyMap<string, StatusView>;
    /** 显示名：第三方取清单里的，内置取名称表，都没有时是 id。 */
    nameOf: (item: PluginListEntry) => string;
    current: string;
    /** 右栏正在显示市场页：“市场”项高亮，插件行都不是当前项。 */
    marketSelected: boolean;
    /** 市场项行尾的数字：可用市场里的插件总数；还没取到时为 `null`，不画数字。 */
    marketCount: number | null;
    updatableCount: number;
    /** 上次检查的时间写成一句（“上次检查：……”或“还没检查过”）。 */
    checkedAtText: string;
    checking: boolean;
    updatingAll: boolean;
    updatingId: string | null;
    /** 有写操作在进行：动作区的按钮停用（正在进行的那个保持原样）。 */
    busy: boolean;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "select-market"): void;
    (event: "install"): void;
    (event: "check-updates"): void;
    (event: "update-all"): void;
}>();

const text = usePluginsText();
const root = ref<HTMLElement | null>(null);

interface RailGroup {
    readonly key: "attention" | "third-party" | "builtin";
    readonly title: string;
    readonly items: ReadonlyArray<PluginListEntry>;
}

const groups = computed<ReadonlyArray<RailGroup>>(() => [
    ...(props.attention.length > 0 ? [{key: "attention" as const, title: text("rail.attention"), items: props.attention}] : []),
    {key: "third-party", title: text("groups.thirdParty"), items: props.thirdParty},
    {key: "builtin", title: text("groups.builtin"), items: props.builtin},
]);

/** 方向键的序列：“需处理”是快捷入口，同一个插件只在“第三方”或“内置”里出现一次。 */
const orderedIds = computed(() => [...props.thirdParty, ...props.builtin].map((item) => item.id));

/** 键盘序列里“市场”项的位置标记：它排在所有插件前面。 */
const MARKET_STOP = "";

const statusIdOf = (group: string, id: string): string => `plugins-rail-status-${group}-${id.replace(/[^a-z0-9-]/giu, "-")}`;

function titleOf(item: PluginListEntry): string {
    const view = props.statuses.get(item.id);
    return [props.nameOf(item), ...(view?.primary ? [view.primary.longText] : []), ...(view?.secondary ?? [])].join("\n");
}

function onKeydown(event: KeyboardEvent): void {
    // 只接管导航条目，底部的按钮保留默认的键盘行为。
    if (!(event.target instanceof HTMLElement) || !(event.target.hasAttribute("data-plugin-row") || event.target.hasAttribute("data-plugins-market-entry"))) return;
    const ids = [MARKET_STOP, ...orderedIds.value];
    const at = props.marketSelected ? 0 : ids.indexOf(props.current);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = at < 0 ? 0 : Math.min(ids.length - 1, at + 1);
    else if (event.key === "ArrowUp") next = at < 0 ? 0 : Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = ids.length - 1;
    if (next === null) return;
    event.preventDefault();
    if (ids[next] === MARKET_STOP) emit("select-market");
    else emit("select", ids[next]!);
    void nextTick(() => focusCurrent());
}

/** 把焦点放到当前项在序列里的那一行（卸载后选中下一个时，页面也用它）。 */
function focusCurrent(): void {
    root.value?.querySelector<HTMLElement>("[data-plugins-market-entry][aria-current='true'], [data-plugin-group='third-party'] [data-plugin-row][aria-current='true'], [data-plugin-group='builtin'] [data-plugin-row][aria-current='true']")?.focus();
}

defineExpose({focusCurrent});
</script>

<template>
    <nav ref="root" class="plugins-rail" :aria-label="text('rail.label')" data-plugins-rail @keydown="onKeydown">
        <button
            type="button"
            class="plugins-rail__item plugins-rail__market nb-ui-focus-ring-inset"
            :aria-current="marketSelected ? 'true' : undefined"
            :tabindex="marketSelected ? 0 : -1"
            :title="text('rail.marketTitle')"
            data-plugins-market-entry
            @click="emit('select-market')"
        >
            <span class="i-lucide-store plugins-rail__icon" aria-hidden="true" />
            <span class="plugins-rail__name">{{ text("rail.market") }}</span>
            <span class="plugins-rail__end plugins-rail__count" data-plugins-market-count>{{ marketCount ?? "" }}</span>
        </button>

        <div class="plugins-rail__divider" aria-hidden="true" />

        <div class="plugins-rail__scroll nb-ui-scrollbar-thin">
            <section v-for="group in groups" :key="group.key" class="plugins-rail__group" :data-plugin-group="group.key">
                <div class="plugins-rail__title">
                    <span>{{ group.title }}</span>
                    <span class="plugins-rail__end plugins-rail__count">{{ group.items.length }}</span>
                </div>
                <p v-if="group.key === 'third-party' && group.items.length === 0" class="plugins-rail__empty" data-plugins-empty>{{ text("groups.noThirdParty") }}</p>
                <TransitionGroup v-else tag="div" name="plugins-rail-row" class="plugins-rail__list">
                    <button
                        v-for="item in group.items"
                        :key="item.id"
                        type="button"
                        class="plugins-rail__item nb-ui-focus-ring-inset"
                        :class="{'is-muted': item.source === 'third-party' && item.state === 'disabled' && statuses.get(item.id)?.primary == null}"
                        :aria-current="item.id === current && !marketSelected ? 'true' : undefined"
                        :aria-describedby="statuses.get(item.id)?.primary ? statusIdOf(group.key, item.id) : undefined"
                        :tabindex="item.id === current && !marketSelected && group.key !== 'attention' ? 0 : -1"
                        :title="titleOf(item)"
                        :data-plugin-row="item.id"
                        :data-plugin-status="statuses.get(item.id)?.primary?.kind"
                        @click="emit('select', item.id)"
                    >
                        <span :class="pluginIconOf(item)" class="plugins-rail__icon" aria-hidden="true" />
                        <span class="plugins-rail__name">{{ nameOf(item) }}</span>
                        <span class="plugins-rail__end" aria-hidden="true">
                            <span v-if="updatingId === item.id" class="i-lucide-loader-2 animate-spin plugins-rail__flag plugins-rail__flag--accent" />
                            <span
                                v-else-if="statuses.get(item.id)?.primary"
                                :class="[statuses.get(item.id)!.primary!.icon, `plugins-rail__flag--${statuses.get(item.id)!.primary!.tone}`]"
                                class="plugins-rail__flag"
                            />
                        </span>
                        <span v-if="statuses.get(item.id)?.primary" :id="statusIdOf(group.key, item.id)" hidden>{{ statuses.get(item.id)!.primary!.longText }}</span>
                    </button>
                </TransitionGroup>
            </section>
        </div>

        <div class="plugins-rail__divider" aria-hidden="true" />

        <div class="plugins-rail__footer">
            <Transition name="plugins-rail-fade">
                <Button
                    v-if="updatableCount > 0"
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-arrow-up-circle"
                    block
                    :loading="updatingAll"
                    :disabled="busy && !updatingAll"
                    data-plugins-update-all
                    @click="emit('update-all')"
                >
                    <span class="plugins-rail__update-all-label">
                        <span>{{ updatingAll ? text("rail.updatingAll") : text("rail.updateAll") }}</span>
                        <span class="plugins-rail__update-all-count">{{ updatableCount }}</span>
                    </span>
                </Button>
            </Transition>
            <Button
                size="sm"
                variant="ghost"
                icon-class="i-lucide-refresh-cw"
                block
                :loading="checking"
                :disabled="busy && !checking"
                data-plugins-check
                @click="emit('check-updates')"
            >
                {{ checking ? text("rail.checking") : text("rail.check") }}
            </Button>
            <p class="plugins-rail__checked" data-plugins-checked-at>{{ checkedAtText }}</p>
            <Button
                size="sm"
                variant="ghost"
                icon-class="i-lucide-plus"
                block
                :disabled="busy"
                data-plugins-install-open
                @click="emit('install')"
            >
                {{ text("rail.install") }}
            </Button>
        </div>
    </nav>
</template>

<style scoped>
.plugins-rail {
    display: flex;
    width: 196px;
    height: 100%;
    min-height: 0;
    flex-shrink: 0;
    flex-direction: column;
    gap: var(--space-1);
    padding: 0 var(--space-3) var(--space-2) var(--space-2);
    border-right: var(--border-w) solid var(--divider);
    user-select: none;
}

.plugins-rail__divider {
    height: var(--border-w);
    flex-shrink: 0;
    margin: var(--space-1) var(--space-3);
    background: var(--divider);
}

.plugins-rail__scroll {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    padding-bottom: var(--space-1);
}

.plugins-rail__group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.plugins-rail__title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-1) var(--space-1) 2px var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.plugins-rail__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.plugins-rail__empty {
    margin: 0;
    padding: var(--space-1) var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 单行等高，与 ProviderRail / ProfileRail / 设置窗口左栏一致。 */
.plugins-rail__item {
    display: flex;
    width: 100%;
    min-height: var(--control-h-sm);
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-1) 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.plugins-rail__item:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.plugins-rail__item[aria-current="true"],
.plugins-rail__item[aria-current="true"]:hover {
    background: var(--overlay-item-active);
}

.plugins-rail__item.is-muted .plugins-rail__name {
    color: var(--text-secondary);
}

.plugins-rail__icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--text-muted);
}

.plugins-rail__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 行尾定宽一格：计数与主状态图标落在同一竖列，名称不随状态挪动。 */
.plugins-rail__end {
    display: inline-flex;
    width: 22px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
}

.plugins-rail__count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.plugins-rail__flag {
    display: block;
    width: 14px;
    height: 14px;
}

/* 类名后缀是 `BadgeTone`：neutral（已固定、不兼容）按次要文字色，比旁边的名称轻。 */
.plugins-rail__flag--neutral {
    color: var(--text-secondary);
}

.plugins-rail__flag--accent {
    color: var(--accent-main);
}

.plugins-rail__flag--warning {
    color: var(--status-warning);
}

.plugins-rail__flag--danger {
    color: var(--status-danger);
}

.plugins-rail__footer {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 2px;
    padding-top: 2px;
}

.plugins-rail__checked {
    margin: 0;
    padding: 0 var(--space-3);
    font-size: var(--text-2xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.plugins-rail__update-all-label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
}

.plugins-rail__update-all-count {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--accent-text);
}

.plugins-rail-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.plugins-rail-row-enter-active,
.plugins-rail-row-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.plugins-rail-row-enter-from,
.plugins-rail-row-leave-to {
    opacity: 0;
}

.plugins-rail-fade-enter-active,
.plugins-rail-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.plugins-rail-fade-enter-from,
.plugins-rail-fade-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .plugins-rail-row-move {
        transition: none;
    }
}
</style>
