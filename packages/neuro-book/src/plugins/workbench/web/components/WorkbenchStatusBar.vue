<script setup lang="ts">
/** 状态栏（同名 .md）：项目名、布局记录的问题、按需显示的外部 Agent 额度胶囊与本地服务胶囊、通知铃铛与面板显隐按钮；只发事件，不执行命令。 */
import {AnchoredPopover, Button, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, ref, watch} from "vue";
import type {StorageFailure} from "nbook/shared/storage";
import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";
import {codeText} from "nbook/web/failure-text";

import type {StatusBarExternalQuota} from "../../shared/contracts";
import {useWorkbenchText} from "../text";
import {workbenchText} from "../../shared/text";
import type {WorkbenchTextKey} from "../../shared/text";
import type {StripEntry} from "../items/registry";
import type {StatusBarLocalService} from "../local-service-status";
import WorkbenchItemStrip from "./WorkbenchItemStrip.vue";

export type {StatusBarExternalQuota, StatusBarLocalService};

export interface StatusBarProblem {
    readonly record: string;
    readonly kind: "unread" | "unsaved";
    readonly code: string;
}

defineOptions({name: "WorkbenchStatusBar"});

const props = withDefaults(defineProps<{
    project: string | null;
    panelHidden: boolean;
    panelToggleDisabled?: boolean;
    problems?: ReadonlyArray<StatusBarProblem>;
    /** 贡献的条目（外壳四输出 35）：左侧的排在项目名与布局问题之后，右侧的排在铃铛之前。 */
    items?: StripEntry[];
    /** 通知中心里没看过的条数（docs/specs/workbench/notifications.md 输出 17）；大于 0 时铃铛带点。 */
    unreadNotifications?: number;
    /** 按需显示的外部 Agent 额度胶囊与双家总览弹层数据；没有已启用且已登录的外部程序时为 null，不渲染任何节点。 */
    externalQuota?: StatusBarExternalQuota | null;
    /** 按需显示的本地服务或多实例提示；正常单实例桌面托管或单实例浏览器时为 null，不渲染任何节点。 */
    localService?: StatusBarLocalService | null;
    /** 浮层避让边界元素（缺省 null，即浏览器视口；Lab 嵌入窄画布传入舞台容器使 390px 画布内不越左缘）。 */
    popoverBoundary?: Element | null;
}>(), {
    panelToggleDisabled: false,
    problems: () => [],
    items: () => [],
    unreadNotifications: 0,
    externalQuota: null,
    localService: null,
    popoverBoundary: null,
});

const emit = defineEmits<{
    (event: "toggle-panel"): void;
    (event: "retry", record: string): void;
    (event: "discard", record: string): void;
    (event: "run-item", itemId: string): void;
    (event: "open-notifications"): void;
    (event: "refresh-external-quota"): void;
    (event: "open-external-quota-settings"): void;
    (event: "adopt-local-service"): void;
    (event: "open-local-service-settings"): void;
}>();

const leftItems = computed(() => props.items.filter((item) => item.alignment === "left"));
const rightItems = computed(() => props.items.filter((item) => item.alignment === "right"));

const text = useWorkbenchText();
const port = useText();

/** 布局没读出或没保存的原因：存储的失败码、记录的状态，与布局自己的写入门禁（`save-gate`）。 */
const REASON_KEYS = {
    "unavailable": "statusBar.reasons.unavailable",
    "conflict": "statusBar.reasons.conflict",
    "unknown-outcome": "statusBar.reasons.unknown-outcome",
    "io-error": "statusBar.reasons.io-error",
    "corrupt": "statusBar.reasons.corrupt",
    "unsupported-version": "statusBar.reasons.unsupported-version",
    "provider-stopped": "statusBar.reasons.provider-stopped",
    "invalid-value": "statusBar.reasons.invalid-value",
    "too-large": "statusBar.reasons.too-large",
    "protected": "statusBar.reasons.protected",
    "originals-full": "statusBar.reasons.originals-full",
    "definition-conflict": "statusBar.reasons.definition-conflict",
    "no-client": "statusBar.reasons.no-client",
    "no-project": "statusBar.reasons.no-project",
    "invalid-resource": "statusBar.reasons.invalid-resource",
    "denied": "statusBar.reasons.denied",
    "busy": "statusBar.reasons.busy",
    "save-gate": "statusBar.reasons.save-gate",
} as const satisfies Readonly<Record<StorageFailure | "corrupt" | "unsupported-version" | "provider-stopped" | "save-gate", WorkbenchTextKey>>;

const reason = (code: string): string => port.t(codeText(workbenchText, REASON_KEYS, code));

const bellLabel = computed(() => (props.unreadNotifications > 0 ? text("statusBar.notificationsUnread", {count: props.unreadNotifications}) : text("statusBar.notifications")));

/** 有修改没保存上的优先：用户刚做的修改可能丢，比“正在用默认布局”更要紧。 */
const shown = computed(() => props.problems.find((problem) => problem.kind === "unsaved") ?? props.problems[0] ?? null);
const problemText = computed(() => {
    const problem = shown.value;
    if (problem === null) return "";
    return text(problem.kind === "unsaved" ? "statusBar.unsaved" : "statusBar.unread", {reason: reason(problem.code)});
});

function windowToneOf(percent: number): "normal" | "warning" | "danger" {
    if (percent >= 100) return "danger";
    if (percent >= 80) return "warning";
    return "normal";
}

// ── 按需外部额度弹层与本地服务浮层 ──

const quotaOpen = ref(false);
const quotaAnchor = ref<HTMLElement | null>(null);
const quotaPopover = ref<InstanceType<typeof AnchoredPopover> | null>(null);

const serviceOpen = ref(false);
const serviceAnchor = ref<HTMLElement | null>(null);
const servicePopover = ref<InstanceType<typeof AnchoredPopover> | null>(null);

function toggleQuotaPopover(): void {
    const next = !quotaOpen.value;
    quotaOpen.value = next;
    if (next) {
        serviceOpen.value = false;
        emit("refresh-external-quota");
    }
}

function openQuotaSettings(): void {
    quotaOpen.value = false;
    emit("open-external-quota-settings");
}

function toggleServicePopover(): void {
    const next = !serviceOpen.value;
    serviceOpen.value = next;
    if (next) quotaOpen.value = false;
}

function openServiceSettings(): void {
    serviceOpen.value = false;
    emit("open-local-service-settings");
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (quotaOpen.value) {
        event.preventDefault();
        event.stopPropagation();
        quotaOpen.value = false;
        quotaAnchor.value?.querySelector<HTMLButtonElement>("button")?.focus();
        return;
    }
    if (serviceOpen.value) {
        event.preventDefault();
        event.stopPropagation();
        serviceOpen.value = false;
        serviceAnchor.value?.querySelector<HTMLButtonElement>("button")?.focus();
    }
}

function onGlobalPointerdown(event: PointerEvent): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (quotaOpen.value) {
        const insideQuota = quotaAnchor.value?.contains(target) === true || quotaPopover.value?.contains(target) === true;
        if (!insideQuota) quotaOpen.value = false;
    }
    if (serviceOpen.value) {
        const insideService = serviceAnchor.value?.contains(target) === true || servicePopover.value?.contains(target) === true;
        if (!insideService) serviceOpen.value = false;
    }
}

let detachGlobal: (() => void) | null = null;
function removeGlobalListeners(): void {
    detachGlobal?.();
    detachGlobal = null;
}

watch(
    [serviceOpen, () => props.localService !== null, quotaOpen, () => props.externalQuota !== null] as const,
    ([sOpen, sPresent, qOpen, qPresent]) => {
        if (!sPresent && serviceOpen.value) {
            serviceOpen.value = false;
            return;
        }
        if (!qPresent && quotaOpen.value) {
            quotaOpen.value = false;
            return;
        }
        removeGlobalListeners();
        if (((sOpen && sPresent) || (qOpen && qPresent)) && typeof document !== "undefined") {
            document.addEventListener("keydown", onGlobalKeydown, true);
            document.addEventListener("pointerdown", onGlobalPointerdown, true);
            detachGlobal = () => {
                document.removeEventListener("keydown", onGlobalKeydown, true);
                document.removeEventListener("pointerdown", onGlobalPointerdown, true);
            };
        }
    },
);

onBeforeUnmount(removeGlobalListeners);
</script>

<template>
    <footer class="workbench-status-bar" :aria-label="text('statusBar.label')" data-workbench-status-bar>
        <div class="workbench-status-bar__left">
            <span class="workbench-status-bar__project" data-status-project>{{ project ?? text('statusBar.noProject') }}</span>
            <template v-if="shown !== null">
                <span class="workbench-status-bar__problem" role="status" :title="problemText" data-status-problem>{{ problemText }}</span>
                <template v-if="shown.kind === 'unsaved'">
                    <Button size="sm" variant="ghost" focus-ring="inset" class="workbench-status-bar__button" @click="emit('retry', shown.record)">{{ text('common.retry') }}</Button>
                    <Button size="sm" variant="ghost" focus-ring="inset" class="workbench-status-bar__button" @click="emit('discard', shown.record)">{{ text('statusBar.discard') }}</Button>
                </template>
            </template>
            <WorkbenchItemStrip :entries="leftItems" :item-height="24" align="start" @run="(id) => emit('run-item', id)" />
        </div>
        <WorkbenchItemStrip :entries="rightItems" :item-height="24" align="end" @run="(id) => emit('run-item', id)" />
        <div class="workbench-status-bar__right">
            <span v-if="externalQuota !== null" ref="quotaAnchor" class="workbench-status-bar__service-anchor">
                <Button
                    size="sm"
                    variant="ghost"
                    focus-ring="inset"
                    class="workbench-status-bar__button workbench-status-bar__quota-btn"
                    :class="{
                        'workbench-status-bar__quota-btn--warning': externalQuota.primary.tone === 'warning',
                        'workbench-status-bar__quota-btn--danger': externalQuota.primary.tone === 'danger',
                    }"
                    :aria-expanded="quotaOpen"
                    :aria-label="externalQuota.primary.title"
                    :title="externalQuota.primary.title"
                    data-status-external-quota
                    @click="toggleQuotaPopover"
                >
                    <span class="workbench-status-bar__quota-inner">
                        <ProviderLogo :id="externalQuota.primary.iconId" :name="externalQuota.primary.name" :size="13" />
                        <span class="workbench-status-bar__quota-name">{{ externalQuota.primary.name }}</span>
                        <span
                            v-if="externalQuota.primary.usedPercent !== null"
                            class="workbench-status-bar__quota-track"
                            aria-hidden="true"
                        >
                            <span
                                class="workbench-status-bar__quota-fill"
                                :class="`workbench-status-bar__quota-fill--${externalQuota.primary.tone}`"
                                :style="{width: `${externalQuota.primary.usedPercent}%`}"
                            />
                        </span>
                        <span class="workbench-status-bar__quota-val">{{ externalQuota.primary.valueLabel }}</span>
                    </span>
                </Button>
                <AnchoredPopover
                    ref="quotaPopover"
                    :open="quotaOpen"
                    :anchor="quotaAnchor"
                    side="top"
                    align="end"
                    :side-offset="6"
                    :collision-boundary="popoverBoundary"
                >
                    <div
                        class="workbench-status-bar__quota-popover"
                        role="dialog"
                        :aria-label="text('statusBar.externalQuota.popoverTitle')"
                        data-status-external-quota-popover
                    >
                        <div class="workbench-status-bar__quota-head">
                            <span class="workbench-status-bar__quota-title">{{ text("statusBar.externalQuota.popoverTitle") }}</span>
                            <IconButton
                                size="xs"
                                variant="default"
                                :aria-label="text('statusBar.externalQuota.refresh')"
                                :title="text('statusBar.externalQuota.refresh')"
                                data-status-refresh-external-quota
                                @click="!externalQuota.loading && emit('refresh-external-quota')"
                            >
                                <span
                                    class="i-lucide-refresh-cw workbench-status-bar__quota-refresh-icon"
                                    :class="{'workbench-status-bar__quota-refresh-icon--spin': externalQuota.loading}"
                                    aria-hidden="true"
                                />
                            </IconButton>
                        </div>

                        <div class="workbench-status-bar__quota-body nb-ui-scrollbar-thin">
                            <div
                                v-for="provider in externalQuota.providers"
                                :key="provider.runtime"
                                class="workbench-status-bar__quota-block"
                                :data-status-quota-provider="provider.runtime"
                            >
                                <div class="workbench-status-bar__quota-who">
                                    <ProviderLogo :id="provider.iconId" :name="provider.name" :size="15" />
                                    <span class="workbench-status-bar__quota-who-name">{{ provider.name }}</span>
                                    <span v-if="provider.plan !== null" class="workbench-status-bar__quota-who-plan">{{ provider.plan }}</span>
                                </div>

                                <template v-if="provider.state === 'ready'">
                                    <div
                                        v-for="(group, gIdx) in provider.groups"
                                        :key="`${provider.runtime}:${group.name ?? 'main'}:${gIdx}`"
                                        class="workbench-status-bar__quota-group"
                                    >
                                        <span
                                            v-if="group.name !== null || provider.groups.length > 1"
                                            class="workbench-status-bar__quota-group-name"
                                        >
                                            {{ group.name ?? text("statusBar.externalQuota.primaryGroup") }}
                                        </span>
                                        <div
                                            v-for="(win, wIdx) in group.windows"
                                            :key="`${win.label}:${wIdx}`"
                                            class="workbench-status-bar__quota-meter"
                                            data-status-quota-window
                                        >
                                            <div class="workbench-status-bar__quota-meter-top">
                                                <span class="workbench-status-bar__quota-meter-lbl">
                                                    {{ win.label }} · <strong :class="`workbench-status-bar__quota-pct--${windowToneOf(win.usedPercent)}`">{{ win.usedPercent }}%</strong>
                                                </span>
                                                <span v-if="win.resetText !== null" class="workbench-status-bar__quota-reset">{{ win.resetText }}</span>
                                            </div>
                                            <div
                                                class="workbench-status-bar__quota-bar"
                                                role="progressbar"
                                                :aria-label="`${provider.name} ${group.name ? `${group.name} ` : ''}${win.label}`"
                                                :aria-valuemin="0"
                                                :aria-valuemax="100"
                                                :aria-valuenow="win.usedPercent"
                                            >
                                                <span
                                                    class="workbench-status-bar__quota-bar-fill"
                                                    :class="`workbench-status-bar__quota-bar-fill--${windowToneOf(win.usedPercent)}`"
                                                    :style="{width: `${win.usedPercent}%`}"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </template>

                                <p
                                    v-else
                                    class="workbench-status-bar__quota-note"
                                    :class="{'workbench-status-bar__quota-note--danger': provider.state === 'failed'}"
                                    :role="provider.state === 'failed' ? 'alert' : undefined"
                                >
                                    {{ provider.stateNote }}
                                </p>
                            </div>
                        </div>

                        <div class="workbench-status-bar__quota-foot">
                            <span class="workbench-status-bar__quota-updated">{{ externalQuota.updatedLabel ?? "" }}</span>
                            <button
                                type="button"
                                class="workbench-status-bar__quota-manage nb-ui-focus-ring"
                                data-status-open-external-quota-settings
                                @click="openQuotaSettings"
                            >
                                {{ text("statusBar.externalQuota.openSettings") }}
                            </button>
                        </div>
                    </div>
                </AnchoredPopover>
            </span>

            <span v-if="localService !== null" ref="serviceAnchor" class="workbench-status-bar__service-anchor">
                <Button
                    size="sm"
                    variant="ghost"
                    focus-ring="inset"
                    class="workbench-status-bar__button workbench-status-bar__service-btn"
                    :aria-expanded="serviceOpen"
                    :title="localService.title"
                    data-status-local-service
                    @click="toggleServicePopover"
                >
                    <span class="workbench-status-bar__service-inner">
                        <span
                            class="workbench-status-bar__service-dot"
                            :class="localService.kind === 'external-cli' || localService.kind === 'external-service' ? 'workbench-status-bar__service-dot--info' : 'workbench-status-bar__service-dot--warning'"
                            aria-hidden="true"
                        ></span>
                        <span class="workbench-status-bar__service-label">{{ localService.label }}</span>
                    </span>
                </Button>
                <AnchoredPopover
                    ref="servicePopover"
                    :open="serviceOpen"
                    :anchor="serviceAnchor"
                    side="top"
                    align="end"
                    :side-offset="6"
                    :collision-boundary="popoverBoundary"
                >
                    <div
                        class="workbench-status-bar__popover"
                        role="dialog"
                        :aria-label="localService.title"
                        data-status-local-service-popover
                    >
                        <div class="workbench-status-bar__popover-head">
                            <span
                                class="workbench-status-bar__service-dot"
                                :class="localService.kind === 'external-cli' ? 'workbench-status-bar__service-dot--info' : 'workbench-status-bar__service-dot--warning'"
                                aria-hidden="true"
                            ></span>
                            <span class="workbench-status-bar__popover-title">{{ localService.title }}</span>
                        </div>
                        <p class="workbench-status-bar__popover-summary">{{ localService.summary }}</p>
                        <p
                            v-if="localService.error != null && localService.error !== ''"
                            class="workbench-status-bar__popover-error"
                            role="alert"
                        >
                            {{ localService.error }}
                        </p>
                        <div class="workbench-status-bar__popover-actions">
                            <Button
                                v-if="localService.canAdopt"
                                size="sm"
                                variant="primary"
                                :loading="localService.adopting === true"
                                data-status-adopt-service
                                @click="emit('adopt-local-service')"
                            >
                                {{ text("statusBar.localService.adopt") }}
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                data-status-open-service-settings
                                @click="openServiceSettings"
                            >
                                {{ text("statusBar.localService.openSettings") }}
                            </Button>
                        </div>
                    </div>
                </AnchoredPopover>
            </span>

            <Button
                size="sm"
                variant="ghost"
                focus-ring="inset"
                class="workbench-status-bar__button"
                :aria-label="bellLabel"
                :title="bellLabel"
                data-status-notifications
                @click="emit('open-notifications')"
            >
                <span class="workbench-status-bar__bell">
                    <span class="i-lucide-bell workbench-status-bar__icon" aria-hidden="true"></span>
                    <span v-if="unreadNotifications > 0" class="workbench-status-bar__dot" aria-hidden="true" data-status-notifications-dot></span>
                </span>
            </Button>
            <Button
                size="sm"
                variant="ghost"
                focus-ring="inset"
                class="workbench-status-bar__button"
                :disabled="panelToggleDisabled"
                data-shell-focus-target="panel-toggle"
                @click="emit('toggle-panel')"
            >{{ panelHidden ? text('statusBar.showPanel') : text('statusBar.hidePanel') }}</Button>
        </div>
    </footer>
</template>

<style scoped>
.workbench-status-bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    height: 28px;
    min-width: 0;
    padding-inline: var(--space-6) var(--space-4);
    overflow: hidden;
    /* 同标题栏：卡片外壳里落在窗体底上、不画顶线（ui/workbench-shell.md 输出 38）。 */
    background: var(--shell-chrome-surface, var(--bg-panel));
    border-top: var(--border-w) solid var(--shell-chrome-line, var(--divider));
    color: var(--shell-chrome-text, var(--text-secondary));
    font-size: var(--text-xs);
    line-height: 1;
    user-select: none;
}

.workbench-status-bar__left {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    overflow: hidden;
}

.workbench-status-bar__project {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-status-bar__problem {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--status-warning);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 总在最右（docs/specs/ui/workbench-shell.md 输出 35）：右侧没有条目时条目带不占宽度，不能靠它撑。 */
.workbench-status-bar__right {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
}

.workbench-status-bar__service-anchor {
    display: inline-flex;
    align-items: center;
}

/* ── 外部 Agent 额度胶囊与固定外框双家总览弹层 ── */
.workbench-status-bar__quota-btn--warning {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.workbench-status-bar__quota-btn--danger {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.workbench-status-bar__quota-inner {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.workbench-status-bar__quota-name {
    white-space: nowrap;
}

.workbench-status-bar__quota-track {
    display: inline-block;
    width: 28px;
    height: 4px;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 13%, transparent);
}

.workbench-status-bar__quota-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent-main);
    transition: width var(--motion-move) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.workbench-status-bar__quota-fill--warning {
    background: var(--status-warning);
}

.workbench-status-bar__quota-fill--danger {
    background: var(--status-danger);
}

.workbench-status-bar__quota-val {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

@media (max-width: 640px) {
    .workbench-status-bar__quota-name,
    .workbench-status-bar__quota-track {
        display: none;
    }
}

.workbench-status-bar__quota-popover {
    display: flex;
    width: min(320px, calc(100vw - 16px));
    height: min(300px, calc(100vh - 56px));
    flex-direction: column;
    overflow: hidden;
    border-radius: max(2px, calc(var(--radius-panel) - var(--border-w)));
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
}

.workbench-status-bar__quota-head {
    display: flex;
    height: 38px;
    flex: none;
    align-items: center;
    padding: 0 8px 0 14px;
    border-bottom: var(--border-w) solid var(--divider);
}

.workbench-status-bar__quota-title {
    margin-inline-end: auto;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.workbench-status-bar__quota-refresh-icon {
    display: block;
    width: 13px;
    height: 13px;
}

.workbench-status-bar__quota-refresh-icon--spin {
    animation: workbench-quota-spin 1s linear infinite;
}

@keyframes workbench-quota-spin {
    to {
        transform: rotate(360deg);
    }
}

.workbench-status-bar__quota-body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    padding: 10px 14px;
    overflow-y: auto;
}

.workbench-status-bar__quota-block {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.workbench-status-bar__quota-block + .workbench-status-bar__quota-block {
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
}

.workbench-status-bar__quota-who {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 18px;
}

.workbench-status-bar__quota-who-name {
    color: var(--text-main);
}

.workbench-status-bar__quota-who-plan {
    margin-inline-start: auto;
    overflow: hidden;
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

.workbench-status-bar__quota-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.workbench-status-bar__quota-group-name {
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 15px;
    color: var(--text-secondary);
}

.workbench-status-bar__quota-meter {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.workbench-status-bar__quota-meter-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.workbench-status-bar__quota-meter-lbl {
    color: var(--text-secondary);
}

.workbench-status-bar__quota-meter-lbl strong {
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.workbench-status-bar__quota-pct--warning {
    color: var(--status-warning) !important;
}

.workbench-status-bar__quota-pct--danger {
    color: var(--status-danger) !important;
}

.workbench-status-bar__quota-reset {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.workbench-status-bar__quota-bar {
    height: 5px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.workbench-status-bar__quota-bar-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent-main);
    transition: width var(--motion-move) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.workbench-status-bar__quota-bar-fill--warning {
    background: var(--status-warning);
}

.workbench-status-bar__quota-bar-fill--danger {
    background: var(--status-danger);
}

.workbench-status-bar__quota-note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 17px;
    color: var(--text-muted);
    user-select: text;
}

.workbench-status-bar__quota-note--danger {
    color: var(--status-danger);
}

.workbench-status-bar__quota-foot {
    display: flex;
    height: 36px;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 0 10px 0 14px;
    border-top: var(--border-w) solid var(--divider);
    background: color-mix(in srgb, var(--panel-surface) 45%, transparent);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.workbench-status-bar__quota-updated {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workbench-status-bar__quota-manage {
    display: inline-flex;
    min-height: 24px;
    flex-shrink: 0;
    align-items: center;
    padding: 2px 6px;
    margin-inline-end: -4px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.workbench-status-bar__quota-manage:hover {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}

@media (prefers-reduced-motion: reduce) {
    .workbench-status-bar__quota-fill,
    .workbench-status-bar__quota-bar-fill {
        transition: none;
    }

    .workbench-status-bar__quota-refresh-icon--spin {
        animation: none;
    }
}

.workbench-status-bar__service-inner {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.workbench-status-bar__service-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}

.workbench-status-bar__service-dot--info {
    background: var(--status-info);
}

.workbench-status-bar__service-dot--warning {
    background: var(--status-warning);
}

.workbench-status-bar__service-label {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.workbench-status-bar__popover {
    display: flex;
    width: min(304px, calc(100vw - 16px));
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-5);
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
}

.workbench-status-bar__popover-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.workbench-status-bar__popover-title {
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 20px;
}

.workbench-status-bar__popover-summary {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    user-select: text;
}

.workbench-status-bar__popover-error {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 1.5;
    user-select: text;
}

.workbench-status-bar__popover-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-top: var(--space-2);
}

/* 铃铛（docs/specs/workbench/notifications.md 输出 17）：图标 14px，不变色；有没看过的通知时右上角一个强调色的点，外圈用状态栏的底色把它和铃铛分开。 */
.workbench-status-bar__bell {
    position: relative;
    display: block;
}

.workbench-status-bar__icon {
    display: block;
    width: 14px;
    height: 14px;
}

.workbench-status-bar__dot {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--accent-main);
    box-shadow: 0 0 0 1.5px var(--shell-ground, var(--bg-panel));
}

/* 按钮压到条内高度，字号与颜色随状态栏。 */
.workbench-status-bar__button {
    height: 24px;
    padding-inline: var(--space-2);
    color: inherit;
    font-size: inherit;
}
</style>
