<script setup lang="ts">
/**
 * 插件页第 2 轮原型左栏：参照 `ProviderRail` 与 `ProfileRail`。
 *
 * - 顶部固定“市场”项（行尾写可用市场插件总数），下方两端留边距的水平分割线；
 * - 中段可滚动分组列表：需处理（封禁 / 问题 / 可更新，与汇总计数一致）→ 第三方 → 内置；
 * - 行尾 22px 定宽格与分组标题计数落在同一列，状态图标按唯一优先级只画一枚；
 * - 键盘遵循 roving tabindex：上下键、Home、End 跨“市场”与各分组漫游并选中；
 * - 底部固定动作区：有可更新时显示“全部更新”与等宽计数，下方常驻“检查更新”与“安装插件…”。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import {classifyPluginStatuses} from "./model";
import type {MarketSource, PluginEntry} from "./model";

const props = defineProps<{
    attentionPlugins: readonly PluginEntry[];
    otherThirdParty: readonly PluginEntry[];
    builtinPlugins: readonly PluginEntry[];
    markets: readonly MarketSource[];
    marketCount: number;
    current: string;
    updatableCount: number;
    lastCheckedAt: string;
    checking: boolean;
    updatingAll: boolean;
    updatingPluginId: string | null;
    globalBusy: boolean;
}>();

const emit = defineEmits<{
    (event: "select", target: string): void;
    (event: "install"): void;
    (event: "check-updates"): void;
    (event: "update-all"): void;
}>();

const root = ref<HTMLElement | null>(null);

const statusMap = computed(() => {
    const map = new Map<string, ReturnType<typeof classifyPluginStatuses>>();
    for (const item of props.attentionPlugins) map.set(item.id, classifyPluginStatuses(item, props.markets));
    for (const item of props.otherThirdParty) map.set(item.id, classifyPluginStatuses(item, props.markets));
    for (const item of props.builtinPlugins) map.set(item.id, classifyPluginStatuses(item, props.markets));
    return map;
});

const hasAnyThirdParty = computed(() => props.attentionPlugins.length + props.otherThirdParty.length > 0);

const orderedKeys = computed(() => [
    "market",
    ...props.attentionPlugins.map((item) => item.id),
    ...props.otherThirdParty.map((item) => item.id),
    ...props.builtinPlugins.map((item) => item.id),
]);

function statusIdOf(id: string): string {
    return `plugins-rail-status-${id.replace(/[^a-z0-9-]/giu, "-")}`;
}

function titleOf(plugin: PluginEntry): string {
    const name = plugin.displayName ?? plugin.id;
    const summary = statusMap.value.get(plugin.id);
    if (!summary) return name;
    const lines = [name];
    if (summary.rail) lines.push(summary.rail.text);
    for (const extra of summary.secondary) lines.push(extra);
    return lines.join("\n");
}

function iconOf(plugin: PluginEntry): string {
    return plugin.icon || (plugin.source === "builtin" ? "i-lucide-box" : "i-lucide-puzzle");
}

function onKeydown(event: KeyboardEvent): void {
    // 只接管左栏导航项，底部操作按钮保留默认键盘行为。
    if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute("data-plugin-rail-item")) return;
    const keys = orderedKeys.value;
    if (keys.length === 0) return;
    const at = keys.indexOf(props.current);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = at < 0 ? 0 : Math.min(keys.length - 1, at + 1);
    else if (event.key === "ArrowUp") next = at < 0 ? 0 : Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = keys.length - 1;
    if (next === null) return;
    event.preventDefault();
    emit("select", keys[next]!);
    void nextTick(() => root.value?.querySelector<HTMLElement>("[data-plugin-rail-item][aria-current='page']")?.focus());
}
</script>

<template>
    <nav ref="root" class="plugins-rail" aria-label="插件与市场" @keydown="onKeydown">
        <button
            type="button"
            class="plugins-rail__item nb-ui-focus-ring-inset"
            :aria-current="current === 'market' ? 'page' : undefined"
            :tabindex="current === 'market' ? 0 : -1"
            :title="`市场\n共 ${marketCount} 个可浏览插件`"
            data-plugin-rail-item="market"
            @click="emit('select', 'market')"
        >
            <span class="i-lucide-store plugins-rail__icon" aria-hidden="true" />
            <span class="plugins-rail__name">市场</span>
            <span class="plugins-rail__end plugins-rail__count">{{ marketCount }}</span>
        </button>

        <div class="plugins-rail__divider" aria-hidden="true" />

        <div class="plugins-rail__scroll nb-ui-scrollbar-thin">
            <section v-if="attentionPlugins.length > 0" class="plugins-rail__group" data-plugin-rail-group="attention">
                <div class="plugins-rail__title">
                    <span>需处理</span>
                    <span class="plugins-rail__end plugins-rail__count">{{ attentionPlugins.length }}</span>
                </div>
                <TransitionGroup tag="div" name="plugins-rail-row" class="plugins-rail__list">
                    <button
                        v-for="item in attentionPlugins"
                        :key="item.id"
                        type="button"
                        class="plugins-rail__item nb-ui-focus-ring-inset"
                        :aria-current="item.id === current ? 'page' : undefined"
                        :aria-describedby="statusMap.get(item.id)?.rail ? statusIdOf(item.id) : undefined"
                        :tabindex="item.id === current ? 0 : -1"
                        :title="titleOf(item)"
                        :data-plugin-rail-item="item.id"
                        @click="emit('select', item.id)"
                    >
                        <span :class="iconOf(item)" class="plugins-rail__icon" aria-hidden="true" />
                        <span class="plugins-rail__name">{{ item.displayName ?? item.id }}</span>
                        <span class="plugins-rail__end" aria-hidden="true">
                            <span
                                v-if="updatingPluginId === item.id"
                                class="i-lucide-loader-2 animate-spin plugins-rail__flag plugins-rail__flag--accent"
                            />
                            <span
                                v-else-if="statusMap.get(item.id)?.rail"
                                :class="[
                                    statusMap.get(item.id)!.rail!.icon,
                                    `plugins-rail__flag--${statusMap.get(item.id)!.rail!.tone}`,
                                ]"
                                class="plugins-rail__flag"
                                :data-plugin-rail-status="statusMap.get(item.id)!.rail!.tone"
                            />
                        </span>
                        <span v-if="statusMap.get(item.id)?.rail" :id="statusIdOf(item.id)" hidden>
                            {{ statusMap.get(item.id)!.rail!.text }}
                        </span>
                    </button>
                </TransitionGroup>
            </section>

            <section class="plugins-rail__group" data-plugin-rail-group="third-party">
                <div class="plugins-rail__title">
                    <span>{{ attentionPlugins.length > 0 ? "其余第三方" : "第三方" }}</span>
                    <span class="plugins-rail__end plugins-rail__count">{{ otherThirdParty.length }}</span>
                </div>
                <p v-if="!hasAnyThirdParty" class="plugins-rail__empty">暂无第三方插件</p>
                <TransitionGroup v-else-if="otherThirdParty.length > 0" tag="div" name="plugins-rail-row" class="plugins-rail__list">
                    <button
                        v-for="item in otherThirdParty"
                        :key="item.id"
                        type="button"
                        class="plugins-rail__item nb-ui-focus-ring-inset"
                        :class="{'is-muted': !item.enabled && item.banned.length === 0}"
                        :aria-current="item.id === current ? 'page' : undefined"
                        :aria-describedby="statusMap.get(item.id)?.rail ? statusIdOf(item.id) : undefined"
                        :tabindex="item.id === current ? 0 : -1"
                        :title="titleOf(item)"
                        :data-plugin-rail-item="item.id"
                        @click="emit('select', item.id)"
                    >
                        <span :class="iconOf(item)" class="plugins-rail__icon" aria-hidden="true" />
                        <span class="plugins-rail__name">{{ item.displayName ?? item.id }}</span>
                        <span class="plugins-rail__end" aria-hidden="true">
                            <span
                                v-if="updatingPluginId === item.id"
                                class="i-lucide-loader-2 animate-spin plugins-rail__flag plugins-rail__flag--accent"
                            />
                            <span
                                v-else-if="statusMap.get(item.id)?.rail"
                                :class="[
                                    statusMap.get(item.id)!.rail!.icon,
                                    `plugins-rail__flag--${statusMap.get(item.id)!.rail!.tone}`,
                                ]"
                                class="plugins-rail__flag"
                                :data-plugin-rail-status="statusMap.get(item.id)!.rail!.tone"
                            />
                        </span>
                        <span v-if="statusMap.get(item.id)?.rail" :id="statusIdOf(item.id)" hidden>
                            {{ statusMap.get(item.id)!.rail!.text }}
                        </span>
                    </button>
                </TransitionGroup>
            </section>

            <section class="plugins-rail__group" data-plugin-rail-group="builtin">
                <div class="plugins-rail__title">
                    <span>内置</span>
                    <span class="plugins-rail__end plugins-rail__count">{{ builtinPlugins.length }}</span>
                </div>
                <div class="plugins-rail__list">
                    <button
                        v-for="item in builtinPlugins"
                        :key="item.id"
                        type="button"
                        class="plugins-rail__item nb-ui-focus-ring-inset"
                        :aria-current="item.id === current ? 'page' : undefined"
                        :tabindex="item.id === current ? 0 : -1"
                        :title="item.displayName ?? item.id"
                        :data-plugin-rail-item="item.id"
                        @click="emit('select', item.id)"
                    >
                        <span :class="iconOf(item)" class="plugins-rail__icon" aria-hidden="true" />
                        <span class="plugins-rail__name">{{ item.displayName ?? item.id }}</span>
                        <span class="plugins-rail__end" aria-hidden="true" />
                    </button>
                </div>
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
                    :disabled="globalBusy && !updatingAll"
                    data-plugin-update-all
                    @click="emit('update-all')"
                >
                    <span class="plugins-rail__update-all-label">
                        <span>{{ updatingAll ? "正在更新…" : "全部更新" }}</span>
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
                :disabled="globalBusy && !checking"
                :title="`上次检查：${lastCheckedAt}`"
                data-plugin-check-updates
                @click="emit('check-updates')"
            >
                {{ checking ? "正在检查…" : "检查更新" }}
            </Button>
            <Button
                size="sm"
                variant="ghost"
                icon-class="i-lucide-plus"
                block
                :disabled="globalBusy"
                data-plugin-open-install
                @click="emit('install')"
            >
                安装插件…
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

.plugins-rail__item[aria-current="page"],
.plugins-rail__item[aria-current="page"]:hover {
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

.plugins-rail__flag--muted {
    color: var(--text-muted);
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
