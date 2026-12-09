<script setup lang="ts">
/**
 * 插件页右栏详情（同名 .md 的“详情”）：所选插件的名称、状态、操作与来源。
 *
 * - 不画卡片外框，节标题带底线，节内行以发丝线分隔，没有内容的节不画；
 * - 同一插件同时命中几种状态时，标题行只画一枚主徽标，其余写进第二行（顺序见 `plugin-status.ts`）；
 * - 被市场封禁的插件：开关与“固定”停用、不显示更新，多一节“封禁”写哪个市场、什么原因（危险色），卸载照常；
 * - 内置插件只有名称、id、版本、“内置”徽标与说明，没有操作；
 * - 本组件不发请求：操作都经事件交给页面，页面决定忙与失败怎么处理。
 */
import {Badge, Button, DropdownMenu, IconButton, Switch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {PluginListEntry} from "../../shared/contracts";
import {bansOf, contributionsText, isBanned as isBannedItem, isUninstalling, marketOriginText, notLoadedText, originText, pendingText, pluginIconOf, repositoryDisplay, safeRepositoryUrl, sourceFailureText, updatableVersion} from "../plugin-status";
import type {MarketIdentity, StatusView} from "../plugin-status";
import {usePluginsText} from "../text";

export interface ProblemLine {
    /** 对应问题的类别：入口没有运行或受阻、贡献被拒、消息目录没有取到。 */
    readonly group: "entries" | "contributions" | "catalogs";
    readonly text: string;
}

const props = defineProps<{
    item: PluginListEntry;
    name: string;
    description: string | null;
    status: StatusView;
    /** 服务端与本窗口的问题合起来、已写成句子的几行。 */
    problems: ReadonlyArray<ProblemLine>;
    /** 进行中的写操作（页面的 `busy`）：`toggle:<id>`、`update:<id>` 之类；只有正在操作的控件保持可聚焦，别的停用。 */
    busyKey: string | null;
    /** 这一次检查（手动）在进行：失败行的“重试”显示进行中。 */
    checking: boolean;
    /** 列表按界面语言连接。 */
    join: (parts: ReadonlyArray<string>) => string;
    /** 毫秒时刻写成界面语言里的日期时间。 */
    timeText: (at: number) => string;
    /** 封禁的市场（本地 key）写成给人看的名字。 */
    marketNameOf: (key: string) => string;
    /** 来源记录里的市场索引地址换成市场名；认不出（市场已被移除）时为 `null`，来源行退回写地址。 */
    originMarket: (url: string) => MarketIdentity | null;
}>();

const emit = defineEmits<{
    (event: "toggle", enabled: boolean): void;
    (event: "pin", pinned: boolean): void;
    (event: "uninstall"): void;
    (event: "update"): void;
    (event: "check-updates"): void;
}>();

const text = usePluginsText();
/** 开关停用的原因给读屏用：同页可能不止一份详情在过渡里，id 带插件 id。 */
const bannedToggleId = computed(() => `plugin-detail-banned-toggle-${props.item.id.replace(/[^a-z0-9-]/giu, "-")}`);

const isBuiltin = computed(() => props.item.source === "builtin");
const uninstalling = computed(() => isUninstalling(props.item));
const pinned = computed(() => props.item.pinned === true);
/** 本地来源的插件没有可跟踪的地方：不参与检查，固定也没有意义（服务端同样不检查它）。 */
const isLocal = computed(() => props.item.origin?.kind === "local");
const blockedFor = (key: string): boolean => props.busyKey !== null && props.busyKey !== key;
const updating = computed(() => props.busyKey === `update:${props.item.id}`);
const iconClass = computed(() => pluginIconOf(props.item));
const iconTone = computed(() => {
    if (isBuiltin.value) return "plugin-detail__icon-glyph--muted";
    if (props.problems.length > 0 || props.status.primary?.kind === "problem" || props.status.primary?.kind === "banned") return "plugin-detail__icon-glyph--danger";
    if (props.status.primary?.kind === "update") return "plugin-detail__icon-glyph--accent";
    return "";
});

const banned = computed(() => isBannedItem(props.item));
const bans = computed(() => bansOf(props.item));
/** 加载状态：卸载中、本次启动已因封禁没加载（`notLoaded.code === "banned"`）、还在运行（下次启动起才不加载）三种说法。 */
const banLoadStateKey = computed(() => (uninstalling.value ? "detail.banLoadStateUninstalling" : props.item.notLoaded?.code === "banned" ? "detail.banLoadStateNotLoaded" : "detail.banLoadStateRunning"));

const notLoaded = computed(() => props.item.notLoaded);
/** 安全模式没加载是用户选的，封禁有自己的一节：两者都不算问题，不进“问题”节（封禁在“封禁”节里，安全模式写成一行说明）。 */
const notLoadedProblem = computed(() => (notLoaded.value !== null && notLoaded.value.code !== "safe-mode" && notLoaded.value.code !== "banned" ? notLoaded.value : null));
const hasProblemSection = computed(() => props.problems.length > 0 || notLoadedProblem.value !== null);

const latest = computed(() => updatableVersion(props.item));
const info = computed(() => props.item.update ?? null);
const incompatible = computed(() => (props.status.kinds.includes("incompatible") ? info.value?.newestIncompatible ?? null : null));
/** 检查失败：已固定与卸载中的不检查，没有这一行（`status` 的“检查失败”同一个口径）。 */
const updateError = computed(() => (props.status.kinds.includes("check-failed") ? info.value?.error ?? null : null));
const updateErrorLine = computed(() => (updateError.value === null ? "" : sourceFailureText(text, updateError.value.code) ?? text("updateErrors.unknown", {code: updateError.value.code})));
const showUpdateSection = computed(() => !isBuiltin.value && !uninstalling.value && !banned.value && (latest.value !== null || updateError.value !== null || incompatible.value !== null));

const origin = computed(() => props.item.origin ?? null);
/** 来源是市场时写市场（与安装确认框同一个函数），不写索引地址；市场已被移除时退回地址。 */
const originLine = computed(() => {
    const from = origin.value;
    if (from === null) return "";
    const market = from.kind === "market" ? props.originMarket(from.market) : null;
    return market === null ? originText(text, from) : marketOriginText(text, market);
});
const repositoryLink = computed(() => (props.item.repository == null ? null : safeRepositoryUrl(props.item.repository)));
const pinStateKey = computed(() => {
    if (isLocal.value) return "detail.localState";
    if (banned.value) return pinned.value ? "detail.pinStateBannedPinned" : "detail.pinStateBanned";
    return pinned.value ? "detail.pinnedState" : "detail.unpinnedState";
});
const pinDisabledReason = computed(() => (isLocal.value ? text("detail.localState") : banned.value ? text("detail.bannedPin") : undefined));
const showSourceSection = computed(() => !isBuiltin.value && (origin.value !== null || props.item.publisher !== undefined));

const menuItems = computed<DropdownMenuItemData[]>(() => [
    {id: pinned.value ? "unpin" : "pin", label: text(pinned.value ? "detail.unpin" : "detail.pin"), iconClass: pinned.value ? "i-lucide-pin-off" : "i-lucide-pin", disabled: isLocal.value || banned.value, title: pinDisabledReason.value},
    {id: "sep", label: "", separator: true},
    {id: "uninstall", label: text("row.uninstall"), iconClass: "i-lucide-trash-2", tone: "danger"},
]);

function onMenuSelect(id: string): void {
    if (props.busyKey !== null) return;
    if (id === "pin") emit("pin", true);
    else if (id === "unpin") emit("pin", false);
    else if (id === "uninstall") emit("uninstall");
}
</script>

<template>
    <article class="plugin-detail" :data-plugin-detail="item.id" :data-plugin-source="item.source" :data-plugin-banned="banned ? bans[0]!.market : undefined">
        <header class="plugin-detail__head">
            <div class="plugin-detail__icon-box" aria-hidden="true">
                <span :class="[iconClass, iconTone]" class="plugin-detail__icon-glyph" />
            </div>

            <div class="plugin-detail__identity">
                <div class="plugin-detail__line1">
                    <h3 class="plugin-detail__title" data-plugin-display-name>{{ name }}</h3>
                    <Badge v-if="isBuiltin" size="sm" variant="soft" tone="neutral" data-plugin-builtin-badge>{{ text("row.builtin") }}</Badge>
                    <Badge
                        v-else-if="status.primary !== null"
                        size="sm"
                        :variant="status.primary.variant"
                        :tone="status.primary.tone"
                        :data-plugin-primary-badge="status.primary.kind"
                    >
                        {{ status.primary.text }}
                    </Badge>
                </div>
                <p class="plugin-detail__line2" data-plugin-detail-subline>
                    <span class="plugin-detail__id select-text">{{ item.id }}</span>
                    <span class="plugin-detail__dot" aria-hidden="true">·</span>
                    <span class="plugin-detail__version select-text">{{ item.version }}</span>
                    <template v-for="(extra, index) in status.secondary" :key="`${index}-${extra}`">
                        <span class="plugin-detail__dot" aria-hidden="true">·</span>
                        <span class="plugin-detail__secondary-status" data-plugin-secondary-status>{{ extra }}</span>
                    </template>
                </p>
            </div>

            <div v-if="!isBuiltin && !uninstalling" class="plugin-detail__actions">
                <!-- 封禁的插件开关停用：用 span 带提示文字，停用的控件自己收不到悬停。 -->
                <span class="plugin-detail__switch-wrap" :title="banned ? text('detail.bannedToggle') : undefined">
                    <Switch
                        :model-value="item.state === 'enabled'"
                        :disabled="banned || blockedFor(`toggle:${item.id}`)"
                        :aria-label="text('row.toggle', {id: item.id})"
                        :aria-describedby="banned ? bannedToggleId : undefined"
                        data-plugin-toggle
                        @update:model-value="(value: boolean) => emit('toggle', value)"
                    />
                    <span v-if="banned" :id="bannedToggleId" hidden>{{ text("detail.bannedToggle") }}</span>
                </span>
                <DropdownMenu align="end" :items="menuItems" :disabled="busyKey !== null" @select="onMenuSelect">
                    <IconButton
                        size="sm"
                        variant="default"
                        icon-class="i-lucide-ellipsis"
                        :disabled="busyKey !== null"
                        :aria-label="text('detail.moreLabel', {id: item.id})"
                        data-plugin-more
                    />
                    <template #item="{item: menu}">
                        <span
                            class="nb-ui-menu-item__label"
                            :data-plugin-pin="menu.id === 'pin' ? '' : undefined"
                            :data-plugin-unpin="menu.id === 'unpin' ? '' : undefined"
                            :data-plugin-uninstall="menu.id === 'uninstall' ? '' : undefined"
                        >{{ menu.label }}</span>
                    </template>
                </DropdownMenu>
            </div>
        </header>

        <p v-if="description" class="plugin-detail__desc select-text" data-plugin-description>{{ description }}</p>
        <p v-if="notLoaded !== null && notLoaded.code === 'safe-mode'" class="plugin-detail__note" :data-plugin-not-loaded="notLoaded.code">{{ notLoadedText(text, notLoaded.code) }}</p>

        <template v-if="!isBuiltin">
            <section v-if="item.pending.length > 0" class="plugin-detail__section" data-plugin-section="pending">
                <h4 class="plugin-detail__section-title">{{ text("detail.sectionPending") }}</h4>
                <div v-for="change in item.pending" :key="change.kind" class="plugin-detail__row" :data-plugin-pending="change.kind">
                    <span class="plugin-detail__value plugin-detail__value--warning">{{ pendingText(text, change, item.version) }}</span>
                </div>
            </section>

            <section v-if="banned" class="plugin-detail__section" data-plugin-section="banned">
                <h4 class="plugin-detail__section-title plugin-detail__section-title--danger">
                    <span class="i-lucide-shield-ban plugin-detail__section-icon" aria-hidden="true" />
                    <span>{{ text("detail.sectionBanned") }}</span>
                </h4>
                <div v-for="ban in bans" :key="`${ban.market}:${ban.reason}`" class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-ban-item="ban.market">
                    <span class="plugin-detail__label">{{ marketNameOf(ban.market) }}</span>
                    <span class="plugin-detail__value plugin-detail__value--danger select-text">{{ ban.reason }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div class="plugin-detail__row plugin-detail__row--labelled">
                    <span class="plugin-detail__label">{{ text("detail.banLoadState") }}</span>
                    <span class="plugin-detail__value">{{ text(banLoadStateKey) }}</span>
                    <span class="plugin-detail__row-action">
                        <Button v-if="!uninstalling" size="sm" variant="ghost" class="plugin-detail__danger-btn" :disabled="busyKey !== null" data-plugin-banned-uninstall @click="emit('uninstall')">
                            {{ text("row.uninstall") }}
                        </Button>
                    </span>
                </div>
            </section>

            <section v-if="hasProblemSection" class="plugin-detail__section" data-plugin-section="problems">
                <h4 class="plugin-detail__section-title plugin-detail__section-title--danger">
                    <span class="i-lucide-circle-alert plugin-detail__section-icon" aria-hidden="true" />
                    <span>{{ text("detail.sectionProblems") }}</span>
                    <span class="plugin-detail__section-count">{{ problems.length + (notLoadedProblem === null ? 0 : 1) }}</span>
                </h4>
                <div v-if="notLoadedProblem !== null" class="plugin-detail__row" :data-plugin-not-loaded="notLoadedProblem.code">
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value select-text">{{ notLoadedText(text, notLoadedProblem.code) }}</span>
                        <span v-if="notLoadedProblem.detail" class="plugin-detail__sub select-text">{{ notLoadedProblem.detail }}</span>
                    </div>
                </div>
                <div v-for="line in problems" :key="line.text" class="plugin-detail__row" :data-plugin-problems="line.group" data-plugin-problem-line>
                    <span class="plugin-detail__value select-text">{{ line.text }}</span>
                </div>
            </section>

            <section v-if="showUpdateSection" class="plugin-detail__section" data-plugin-section="update">
                <h4 class="plugin-detail__section-title">{{ text("detail.sectionUpdate") }}</h4>

                <div v-if="latest !== null" class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-update="latest">
                    <span class="plugin-detail__label">{{ text("detail.latest") }}</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value plugin-detail__version select-text">{{ item.version }} → {{ latest }}</span>
                        <span v-if="info" class="plugin-detail__sub">{{ text("rail.checkedAt", {time: timeText(info.checkedAt)}) }}</span>
                    </div>
                    <span class="plugin-detail__row-action">
                        <Button
                            size="sm"
                            variant="primary"
                            :loading="updating"
                            :disabled="blockedFor(`update:${item.id}`)"
                            data-plugin-update-run
                            @click="emit('update')"
                        >
                            {{ updating ? text("detail.updating") : text("detail.updateRun") }}
                        </Button>
                    </span>
                </div>

                <div v-else-if="updateError !== null" class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-update-error="updateError.code">
                    <span class="plugin-detail__label">{{ text("detail.checkFailedLabel") }}</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value plugin-detail__value--warning select-text">{{ updateErrorLine }}</span>
                        <span class="plugin-detail__sub">{{ text("rail.checkedAt", {time: timeText(info!.checkedAt)}) }}</span>
                    </div>
                    <span class="plugin-detail__row-action">
                        <Button size="sm" variant="secondary" :loading="checking" :disabled="busyKey !== null && !checking" data-plugin-retry-check @click="emit('check-updates')">
                            {{ text("detail.retry") }}
                        </Button>
                    </span>
                </div>

                <div v-else-if="incompatible !== null" class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-incompatible="incompatible">
                    <span class="plugin-detail__label">{{ text("detail.compatLabel") }}</span>
                    <div class="plugin-detail__stack">
                        <span class="plugin-detail__value select-text">{{ text("status.incompatibleLine", {version: incompatible}) }}</span>
                        <span v-if="info" class="plugin-detail__sub">{{ text("rail.checkedAt", {time: timeText(info.checkedAt)}) }}</span>
                    </div>
                    <span class="plugin-detail__row-action" />
                </div>
            </section>

            <section v-if="showSourceSection" class="plugin-detail__section" data-plugin-section="source">
                <h4 class="plugin-detail__section-title">{{ text("detail.sectionSource") }}</h4>
                <div v-if="origin !== null" class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-origin="origin.kind">
                    <span class="plugin-detail__label">{{ text("detail.installedFrom") }}</span>
                    <span class="plugin-detail__value select-text">{{ originLine }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div v-if="item.repository" class="plugin-detail__row plugin-detail__row--labelled" data-plugin-repository>
                    <span class="plugin-detail__label">{{ text("detail.repository") }}</span>
                    <span class="plugin-detail__value">
                        <a v-if="repositoryLink !== null" class="plugin-detail__link select-text" :href="repositoryLink" target="_blank" rel="noopener noreferrer" data-plugin-repository-link>
                            <span>{{ repositoryDisplay(item.repository) }}</span>
                            <span class="i-lucide-external-link plugin-detail__link-icon" aria-hidden="true" />
                        </a>
                        <span v-else class="select-text">{{ item.repository }}</span>
                    </span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div v-if="item.publisher" class="plugin-detail__row plugin-detail__row--labelled" data-plugin-publisher>
                    <span class="plugin-detail__label">{{ text("detail.publisher") }}</span>
                    <span class="plugin-detail__value select-text">{{ item.publisher }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
                <div class="plugin-detail__row plugin-detail__row--labelled" :data-plugin-pinned="pinned ? '' : undefined">
                    <span class="plugin-detail__label">{{ text("detail.pinLabel") }}</span>
                    <span class="plugin-detail__value">{{ text(pinStateKey) }}</span>
                    <span class="plugin-detail__row-action" />
                </div>
            </section>

            <section v-if="item.contributes" class="plugin-detail__section" data-plugin-section="contributes">
                <h4 class="plugin-detail__section-title">{{ text("detail.sectionContributes") }}</h4>
                <div class="plugin-detail__row plugin-detail__row--labelled">
                    <span class="plugin-detail__label">{{ text("detail.contributesLabel") }}</span>
                    <span class="plugin-detail__value select-text" data-plugin-contributes>{{ contributionsText(text, item.contributes, join) }}</span>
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

.plugin-detail__desc {
    max-width: 34em;
    margin: calc(-1 * var(--space-2)) 0 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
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
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    gap: var(--space-3);
    min-height: calc(var(--control-h-sm) + var(--space-4));
    padding-block: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

/* 带标签的行：标签、内容、行尾操作三列。 */
.plugin-detail__row--labelled {
    grid-template-columns: 112px minmax(0, 1fr) auto;
}

.plugin-detail__label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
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

.plugin-detail__value--warning {
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.plugin-detail__value--danger {
    color: var(--status-danger);
}

.plugin-detail__danger-btn {
    color: var(--status-danger);
}

/* 停用的开关收不到悬停：提示文字挂在外面这一层。 */
.plugin-detail__switch-wrap {
    display: inline-flex;
    align-items: center;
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

.plugin-detail__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

@container (max-width: 500px) {
    .plugin-detail__head {
        flex-wrap: wrap;
    }

    .plugin-detail__actions {
        margin-left: auto;
    }

    .plugin-detail__row--labelled {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: var(--space-1) var(--space-3);
    }

    .plugin-detail__label {
        grid-column: 1 / -1;
        font-size: var(--text-xs);
        color: var(--text-muted);
    }
}
</style>
