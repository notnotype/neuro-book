<script setup lang="ts">
/** 状态栏（同名 .md）：项目名、布局记录的问题、按需显示的本地服务胶囊、通知铃铛与面板显隐按钮；只发事件，不执行命令。 */
import {AnchoredPopover, Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onBeforeUnmount, ref, watch} from "vue";
import type {StorageFailure} from "nbook/shared/storage";
import {codeText} from "nbook/web/failure-text";

import {useWorkbenchText} from "../text";
import {workbenchText} from "../../shared/text";
import type {WorkbenchTextKey} from "../../shared/text";
import type {StripEntry} from "../items/registry";
import type {StatusBarLocalService} from "../local-service-status";
import WorkbenchItemStrip from "./WorkbenchItemStrip.vue";

export type {StatusBarLocalService};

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
    /** 按需显示的本地服务或多实例提示；正常单实例桌面托管或单实例浏览器时为 null，不渲染任何节点。 */
    localService?: StatusBarLocalService | null;
}>(), {
    panelToggleDisabled: false,
    problems: () => [],
    items: () => [],
    unreadNotifications: 0,
    localService: null,
});

const emit = defineEmits<{
    (event: "toggle-panel"): void;
    (event: "retry", record: string): void;
    (event: "discard", record: string): void;
    (event: "run-item", itemId: string): void;
    (event: "open-notifications"): void;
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

// ── 按需本地服务浮层 ──

const serviceOpen = ref(false);
const serviceAnchor = ref<HTMLElement | null>(null);
const servicePopover = ref<InstanceType<typeof AnchoredPopover> | null>(null);

function toggleServicePopover(): void {
    serviceOpen.value = !serviceOpen.value;
}

function openServiceSettings(): void {
    serviceOpen.value = false;
    emit("open-local-service-settings");
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !serviceOpen.value) return;
    event.preventDefault();
    event.stopPropagation();
    serviceOpen.value = false;
    serviceAnchor.value?.querySelector<HTMLButtonElement>("button")?.focus();
}

function onGlobalPointerdown(event: PointerEvent): void {
    if (!serviceOpen.value) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (serviceAnchor.value?.contains(target) === true) return;
    if (servicePopover.value?.contains(target) === true) return;
    serviceOpen.value = false;
}

let detachGlobal: (() => void) | null = null;
function removeGlobalListeners(): void {
    detachGlobal?.();
    detachGlobal = null;
}

watch(
    [serviceOpen, () => props.localService !== null] as const,
    ([open, present]) => {
        if (!present && serviceOpen.value) {
            serviceOpen.value = false;
            return;
        }
        removeGlobalListeners();
        if (open && present && typeof document !== "undefined") {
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
