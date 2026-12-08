<script setup lang="ts">
/**
 * 插件页第 2 轮原型右栏详情：承载第三方插件与内置插件。
 *
 * - 参照 `ProviderHeader`、`ProviderDetail` 与 `ProfileDetail`：不画卡片外框，不贴色条，
 *   节标题加粗带底线，节内行以发丝线分隔，无内容的节不画；
 * - 同一插件同时命中多种状态时，标题行只画一枚主徽标，其余全部写进第二行；
 * - 内置插件仅展示名称、id、版本、“内置”徽标与说明，无任何操作。
 */
import {Badge, Button, DropdownMenu, IconButton, Switch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {
    classifyPluginStatuses,
    formatBanMarketName,
    formatContributes,
    formatOriginConfirm,
    formatPendingLabel,
    formatRepositoryDisplay,
    isPluginUpdatable,
    isUninstalling,
} from "./model";
import type {ActionFailure, MarketSource, PluginEntry, PluginProblem} from "./model";

const props = defineProps<{
    plugin: PluginEntry;
    markets: readonly MarketSource[];
    updatingThis: boolean;
    checking: boolean;
    globalBusy: boolean;
    detailError: ActionFailure | null;
}>();

const emit = defineEmits<{
    (event: "toggle", enabled: boolean): void;
    (event: "pin", pinned: boolean): void;
    (event: "uninstall"): void;
    (event: "update"): void;
    (event: "check-updates"): void;
}>();

const PROBLEM_KIND_LABEL: Readonly<Record<PluginProblem["kind"], string>> = {
    "entry-failed": "入口没有运行",
    "entry-blocked": "入口受阻",
    "contribution-rejected": "贡献被拒",
    "catalog-unavailable": "目录不可用",
};

const isBuiltin = computed(() => props.plugin.source === "builtin");
const uninstalling = computed(() => isUninstalling(props.plugin));
const isBanned = computed(() => props.plugin.banned.length > 0);
const isLocal = computed(() => props.plugin.origin?.kind === "local");
const status = computed(() => classifyPluginStatuses(props.plugin, props.markets));
const iconClass = computed(() => props.plugin.icon || (isBuiltin.value ? "i-lucide-box" : "i-lucide-puzzle"));

const iconToneClass = computed(() => {
    if (isBuiltin.value) return "plugin-detail__icon-glyph--muted";
    if (isBanned.value || props.plugin.problems.length > 0) return "plugin-detail__icon-glyph--danger";
    if (isPluginUpdatable(props.plugin)) return "plugin-detail__icon-glyph--accent";
    return "";
});

const switchDescId = computed(() => `plugin-switch-reason-${props.plugin.id.replace(/[^a-z0-9-]/giu, "-")}`);

const pendingVersionChange = computed(
    () => props.plugin.pending.find((item) => item.kind === "upgrade" || item.kind === "downgrade") ?? null,
);

type UpdateSectionMode = "pending-version" | "updatable" | "error" | "incompatible" | null;

const updateSectionMode = computed<UpdateSectionMode>(() => {
    if (isBuiltin.value || uninstalling.value || isBanned.value) return null;
    if (pendingVersionChange.value !== null) return "pending-version";
    if (props.plugin.pinned) return null;
    if (isPluginUpdatable(props.plugin) && props.plugin.update?.latest) return "updatable";
    if (props.plugin.update?.error) return "error";
    if (props.plugin.update?.newestIncompatible) return "incompatible";
    return null;
});

const pinStateText = computed(() => {
    if (isLocal.value) return "本地来源，不参与检查更新";
    if (isBanned.value) return props.plugin.pinned ? "已固定在此版本（已封禁）" : "已封禁，不检查更新";
    if (props.plugin.pinned) return "已固定在此版本，不检查更新";
    return "未固定，跟随兼容更新";
});

const canTogglePin = computed(() => !isBuiltin.value && !isLocal.value && !isBanned.value && !uninstalling.value);

const menuItems = computed<DropdownMenuItemData[]>(() => {
    const pinDisabled = isLocal.value || isBanned.value;
    const pinReason = isLocal.value
        ? "本地来源不参与检查更新"
        : isBanned.value
            ? "已被市场封禁，无法调整固定状态"
            : undefined;
    return [
        {
            id: props.plugin.pinned ? "unpin" : "pin",
            label: props.plugin.pinned ? "取消固定" : "固定在此版本",
            iconClass: props.plugin.pinned ? "i-lucide-pin-off" : "i-lucide-pin",
            disabled: pinDisabled,
            title: pinReason,
        },
        {id: "sep", label: "", separator: true},
        {
            id: "uninstall",
            label: "卸载",
            iconClass: "i-lucide-trash-2",
            tone: "danger",
        },
    ];
});

function handleMenuSelect(actionId: string): void {
    if (props.globalBusy) return;
    if (actionId === "pin") emit("pin", true);
    else if (actionId === "unpin") emit("pin", false);
    else if (actionId === "uninstall") emit("uninstall");
}
</script>

<template>
    <article
        class="plugin-detail"
        :data-plugin-detail="plugin.id"
        :data-plugin-source="plugin.source"
    >
        <header class="plugin-detail__head">
            <div class="plugin-detail__icon-box" aria-hidden="true">
                <span :class="[iconClass, iconToneClass]" class="plugin-detail__icon-glyph" />
            </div>

            <div class="plugin-detail__identity">
                <div class="plugin-detail__line1">
                    <h3 class="plugin-detail__title" data-plugin-detail-name>{{ plugin.displayName ?? plugin.id }}</h3>
                    <Badge
                        v-if="isBuiltin"
                        size="sm"
                        variant="soft"
                        tone="neutral"
                        data-plugin-builtin-badge
                    >
                        内置
                    </Badge>
                    <Badge
                        v-else-if="status.primary !== null"
                        size="sm"
                        :variant="status.primary.variant"
                        :tone="status.primary.tone"
                        v-bind="status.primary.attrs"
                        data-plugin-primary-badge
                    >
                        {{ status.primary.text }}
                    </Badge>
                </div>
                <p class="plugin-detail__line2" data-plugin-detail-subline>
                    <span class="plugin-detail__id select-text">{{ plugin.id }}</span>
                    <span class="plugin-detail__dot" aria-hidden="true">·</span>
                    <span class="plugin-detail__version select-text">{{ plugin.version }}</span>
                    <template v-for="(extra, index) in status.secondary" :key="`${index}-${extra}`">
                        <span class="plugin-detail__dot" aria-hidden="true">·</span>
                        <span class="plugin-detail__secondary-status" data-plugin-secondary-status>{{ extra }}</span>
                    </template>
                </p>
            </div>

            <div v-if="!isBuiltin && !uninstalling" class="plugin-detail__actions">
                <span
                    class="plugin-detail__switch-wrap"
                    :title="isBanned ? '已被市场封禁，无法启用' : undefined"
                >
                    <Switch
                        :model-value="plugin.enabled"
                        :disabled="globalBusy || isBanned"
                        :aria-label="`启用 ${plugin.id}`"
                        :aria-describedby="isBanned ? switchDescId : undefined"
                        data-plugin-toggle
                        @update:model-value="(val: boolean) => emit('toggle', val)"
                    />
                </span>
                <span v-if="isBanned" :id="switchDescId" hidden>已被市场封禁，无法启用</span>
                <DropdownMenu
                    align="end"
                    :items="menuItems"
                    :disabled="globalBusy"
                    @select="handleMenuSelect"
                >
                    <IconButton
                        size="sm"
                        variant="default"
                        icon-class="i-lucide-ellipsis"
                        :disabled="globalBusy"
                        :aria-label="`更多操作：${plugin.id}`"
                        data-plugin-more
                    />
                </DropdownMenu>
            </div>
        </header>

        <p v-if="plugin.description" class="plugin-detail__desc select-text" data-plugin-description>
            {{ plugin.description }}
        </p>

        <div class="plugin-detail__alert-slot" role="alert">
            <template v-if="detailError !== null">
                <p class="plugin-detail__error-reason">
                    <span class="i-lucide-circle-alert plugin-detail__error-icon" aria-hidden="true" />
                    <span class="select-text">{{ detailError.reason }}</span>
                </p>
                <p v-for="line in detailError.lines" :key="line" class="plugin-detail__error-line select-text">
                    {{ line }}
                </p>
            </template>
        </div>

        <template v-if="!isBuiltin">
            <section v-if="isBanned" class="plugin-detail__section" data-plugin-section="banned">
                <h4 class="plugin-detail__section-title plugin-detail__section-title--danger">
                    <span class="i-lucide-shield-ban plugin-detail__section-icon" aria-hidden="true" />
                    <span>封禁</span>
                </h4>
                <div
                    v-for="ban in plugin.banned"
                    :key="`${ban.market}:${ban.reason}`"
                    class="plugin-detail__row"
                    :data-plugin-ban-item="ban.market"
                >
                    <span class="plugin-detail__label">{{ formatBanMarketName(ban.market, markets) }}</span>
                    <span class="plugin-detail__value plugin-detail__value--danger select-text">{{ ban.reason }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div class="plugin-detail__row">
                    <span class="plugin-detail__label">加载状态</span>
                    <span class="plugin-detail__value plugin-detail__value--muted">
                        {{ uninstalling ? "已标记卸载，将在重启后删除安装目录。" : "下次启动起不再加载，无法启用或更新。" }}
                    </span>
                    <span class="plugin-detail__row-action">
                        <Button
                            v-if="!uninstalling"
                            size="sm"
                            variant="ghost"
                            class="plugin-detail__danger-btn"
                            :disabled="globalBusy"
                            data-plugin-banned-uninstall
                            @click="emit('uninstall')"
                        >
                            卸载
                        </Button>
                    </span>
                </div>
            </section>

            <section v-if="plugin.problems.length > 0" class="plugin-detail__section" data-plugin-section="problems">
                <h4 class="plugin-detail__section-title plugin-detail__section-title--danger">
                    <span class="i-lucide-circle-alert plugin-detail__section-icon" aria-hidden="true" />
                    <span>问题</span>
                    <span class="plugin-detail__section-count">{{ plugin.problems.length }}</span>
                </h4>
                <div
                    v-for="(item, index) in plugin.problems"
                    :key="`${item.kind}-${index}`"
                    class="plugin-detail__row"
                    :data-plugin-problem-item="item.kind"
                >
                    <span class="plugin-detail__label plugin-detail__label--danger">{{ PROBLEM_KIND_LABEL[item.kind] }}</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value select-text">{{ item.summary }}</span>
                        <span v-if="item.detail" class="plugin-detail__sub select-text">{{ item.detail }}</span>
                    </div>
                    <span class="plugin-detail__row-action" />
                </div>
            </section>

            <section v-if="updateSectionMode !== null" class="plugin-detail__section" data-plugin-section="update">
                <h4 class="plugin-detail__section-title">更新</h4>

                <div v-if="updateSectionMode === 'pending-version'" class="plugin-detail__row">
                    <span class="plugin-detail__label">待生效</span>
                    <span class="plugin-detail__value plugin-detail__value--warning">
                        {{ formatPendingLabel(pendingVersionChange!) }}
                    </span>
                    <span class="plugin-detail__row-action" />
                </div>

                <div v-else-if="updateSectionMode === 'updatable'" class="plugin-detail__row">
                    <span class="plugin-detail__label">最新兼容版本</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value plugin-detail__version select-text">
                            {{ plugin.version }} → {{ plugin.update!.latest }}
                        </span>
                        <span class="plugin-detail__sub">上次检查：{{ plugin.update!.checkedAt }}</span>
                    </div>
                    <span class="plugin-detail__row-action">
                        <Button
                            size="sm"
                            variant="primary"
                            :loading="updatingThis"
                            :disabled="globalBusy && !updatingThis"
                            data-plugin-update-btn
                            @click="emit('update')"
                        >
                            {{ updatingThis ? "正在更新…" : "更新" }}
                        </Button>
                    </span>
                </div>
                <div v-else-if="updateSectionMode === 'error'" class="plugin-detail__row">
                    <span class="plugin-detail__label">检查失败</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value plugin-detail__value--warning select-text">
                            {{ plugin.update!.error!.message }}
                        </span>
                        <span class="plugin-detail__sub">
                            错误码：{{ plugin.update!.error!.code }} · 上次检查：{{ plugin.update!.checkedAt }}
                        </span>
                    </div>
                    <span class="plugin-detail__row-action">
                        <Button
                            v-if="plugin.update!.error!.code !== 'market-missing'"
                            size="sm"
                            variant="secondary"
                            :loading="checking"
                            :disabled="globalBusy && !checking"
                            data-plugin-retry-check
                            @click="emit('check-updates')"
                        >
                            重试
                        </Button>
                    </span>
                </div>

                <div v-else class="plugin-detail__row">
                    <span class="plugin-detail__label">兼容状态</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value select-text">
                            {{ plugin.update!.newestIncompatible }} 要求更新的 NeuroBook
                        </span>
                        <span class="plugin-detail__sub">上次检查：{{ plugin.update!.checkedAt }}</span>
                    </div>
                    <span class="plugin-detail__row-action" />
                </div>
            </section>

            <section v-if="plugin.origin !== null" class="plugin-detail__section" data-plugin-section="origin">
                <h4 class="plugin-detail__section-title">来源</h4>
                <div class="plugin-detail__row">
                    <span class="plugin-detail__label">安装来源</span>
                    <span class="plugin-detail__value select-text" data-plugin-origin-text>
                        {{ formatOriginConfirm(plugin.origin, markets) }}
                    </span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div v-if="plugin.repository" class="plugin-detail__row">
                    <span class="plugin-detail__label">代码仓库</span>
                    <span class="plugin-detail__value">
                        <a
                            class="plugin-detail__link select-text"
                            :href="plugin.repository"
                            target="_blank"
                            rel="noopener noreferrer"
                            data-plugin-repository-link
                        >
                            <span>{{ formatRepositoryDisplay(plugin.repository) }}</span>
                            <span class="i-lucide-external-link plugin-detail__link-icon" aria-hidden="true" />
                        </a>
                    </span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div v-if="plugin.publisher" class="plugin-detail__row">
                    <span class="plugin-detail__label">发布者</span>
                    <span class="plugin-detail__value select-text">{{ plugin.publisher }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div class="plugin-detail__row">
                    <span class="plugin-detail__label">版本固定</span>
                    <span class="plugin-detail__value" data-plugin-pin-state>{{ pinStateText }}</span>
                    <span class="plugin-detail__row-action">
                        <Button
                            v-if="canTogglePin"
                            size="sm"
                            variant="ghost"
                            :disabled="globalBusy"
                            data-plugin-pin-btn
                            @click="emit('pin', !plugin.pinned)"
                        >
                            {{ plugin.pinned ? "取消固定" : "固定在此版本" }}
                        </Button>
                    </span>
                </div>
            </section>

            <section
                v-if="plugin.contributes !== null && plugin.contributes !== undefined"
                class="plugin-detail__section"
                data-plugin-section="contributes"
            >
                <h4 class="plugin-detail__section-title">贡献</h4>
                <div class="plugin-detail__row">
                    <span class="plugin-detail__label">贡献摘要</span>
                    <span class="plugin-detail__value select-text">{{ formatContributes(plugin.contributes) }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
            </section>
        </template>
    </article>
</template>

<style scoped>
.plugin-detail {
    display: flex;
    max-width: 720px;
    flex-direction: column;
    gap: var(--space-5);
    user-select: none;
}

.plugin-detail__head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.plugin-detail__icon-box {
    display: inline-flex;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    color: var(--text-main);
}

.plugin-detail__icon-glyph {
    width: 20px;
    height: 20px;
}

.plugin-detail__icon-glyph--muted {
    color: var(--text-muted);
}

.plugin-detail__icon-glyph--accent {
    color: var(--accent-main);
}

.plugin-detail__icon-glyph--danger {
    color: var(--status-danger);
}

.plugin-detail__identity {
    display: flex;
    min-width: 0;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
}

.plugin-detail__line1 {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.plugin-detail__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 1.3;
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.plugin-detail__line2 {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
}

.plugin-detail__id {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.plugin-detail__version {
    font-variant-numeric: tabular-nums;
}

.plugin-detail__dot {
    color: var(--text-muted);
}

.plugin-detail__secondary-status {
    color: var(--text-secondary);
}

.plugin-detail__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
}

.plugin-detail__switch-wrap {
    display: inline-flex;
    align-items: center;
}

.plugin-detail__desc {
    max-width: 34em;
    margin: calc(-1 * var(--space-2)) 0 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugin-detail__alert-slot:empty {
    display: none;
}

.plugin-detail__alert-slot {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2) 0;
    border-top: var(--border-w) solid color-mix(in srgb, var(--status-danger) 35%, transparent);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--status-danger) 35%, transparent);
}

.plugin-detail__error-reason {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--status-danger);
}

.plugin-detail__error-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
}

.plugin-detail__error-line {
    margin: 0;
    padding-left: calc(15px + var(--space-2));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.plugin-detail__section {
    display: flex;
    flex-direction: column;
}

.plugin-detail__section-title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
    color: var(--text-main);
}

.plugin-detail__section-title--danger {
    color: var(--status-danger);
}

.plugin-detail__section-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
}

.plugin-detail__section-count {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.plugin-detail__row {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--control-h-sm) + var(--space-4));
    padding-block: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.plugin-detail__label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.plugin-detail__label--danger {
    color: var(--status-danger);
}

.plugin-detail__stack {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.plugin-detail__value {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.plugin-detail__value--muted {
    color: var(--text-secondary);
}

.plugin-detail__value--warning {
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.plugin-detail__value--danger {
    color: var(--status-danger);
}

.plugin-detail__sub {
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.plugin-detail__row-action {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: flex-end;
}

.plugin-detail__link {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    gap: var(--space-1);
    color: var(--accent-text);
    text-decoration: none;
    overflow-wrap: anywhere;
}

.plugin-detail__link:hover {
    text-decoration: underline;
}

.plugin-detail__link-icon {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
}

.plugin-detail__danger-btn {
    color: var(--status-danger);
}

@container (max-width: 500px) {
    .plugin-detail__head {
        flex-wrap: wrap;
    }

    .plugin-detail__actions {
        margin-left: auto;
    }

    .plugin-detail__row {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: var(--space-1) var(--space-3);
    }

    .plugin-detail__label {
        grid-column: 1 / -1;
        font-size: var(--text-xs);
        color: var(--text-muted);
    }

    .plugin-detail__label--danger {
        color: var(--status-danger);
    }
}
</style>
