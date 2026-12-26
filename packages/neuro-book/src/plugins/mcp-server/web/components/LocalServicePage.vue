<script setup lang="ts">
/**
 * 设置窗口“外部 Agent”页首屏的本地服务与本机活跃实例总控台（同名 .md；docs/specs/agent/mcp-server.md）。
 */
import {AlertDialog, Button, Collapsible} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, shallowRef, useId} from "vue";

import type {AdoptServerResult} from "nbook/shared/desktop-bridge";
import type {InstanceRunForm} from "nbook/shared/run-form";
import type {RunningWorkReport} from "nbook/shared/running-work";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import type {
    LocalServiceOverview,
    OtherLocalInstance,
    RestartCurrentResult,
    StopCurrentResult,
    StopOtherInstanceResult,
} from "../../shared/contracts";
import {useMcpServerText} from "../text";

export interface LocalServiceDesktopBridge {
    readonly inDesktop: boolean;
    readonly serverOwned: boolean | null;
    readonly adoptServer?: (options: {readonly force: boolean}) => Promise<AdoptServerResult>;
}

defineOptions({name: "LocalServicePage"});

const props = withDefaults(defineProps<{
    overview: LocalServiceOverview | null;
    loadError?: string | null;
    now: number;
    desktop: LocalServiceDesktopBridge;
    onRefresh?: () => Promise<void>;
    onRestartCurrent?: (options: {readonly force: boolean}) => Promise<RestartCurrentResult>;
    onStopCurrent?: (options: {readonly force: boolean}) => Promise<StopCurrentResult>;
    onStopInstance?: (options: {readonly runId: string; readonly force: boolean}) => Promise<StopOtherInstanceResult>;
    onOpenInstanceUrl?: (url: string) => void;
    context?: unknown;
}>(), {
    loadError: null,
    onRefresh: undefined,
    onRestartCurrent: undefined,
    onStopCurrent: undefined,
    onStopInstance: undefined,
    onOpenInstanceUrl: undefined,
    context: undefined,
});

const text = useMcpServerText();
const port = useText();
const baseId = useId();
const disabledReasonId = `${baseId}-restart-reason`;

type BusyAction = "refresh" | "adopt" | "restart" | "stop-current" | `stop:${string}` | null;
const busy = ref<BusyAction>(null);
const feedback = shallowRef<{readonly tone: "info" | "danger"; readonly message: string} | null>(null);

type ConfirmIntent =
    | {readonly kind: "stop-current"; readonly work: RunningWorkReport | null}
    | {readonly kind: "adopt-work"; readonly work: RunningWorkReport}
    | {readonly kind: "restart-work"; readonly work: RunningWorkReport}
    | {readonly kind: "stop-other-work"; readonly target: OtherLocalInstance; readonly work: RunningWorkReport};

const confirmOpen = ref(false);
const confirmIntent = shallowRef<ConfirmIntent | null>(null);

const current = computed(() => props.overview?.current ?? null);
const others = computed(() => props.overview?.others ?? []);

const isExternalInDesktop = computed(() => props.desktop.inDesktop && props.desktop.serverOwned === false);

function formLabel(runForm: InstanceRunForm, desktopOwned = false): string {
    if (desktopOwned || runForm === "desktop") return text("localService.forms.desktop");
    if (runForm === "service") return text("localService.forms.service");
    if (runForm === "development") return text("localService.forms.development");
    return text("localService.forms.cli");
}

const currentTitle = computed(() => {
    const srv = current.value;
    if (srv === null) return text("localService.title");
    if (props.desktop.inDesktop && props.desktop.serverOwned === true) return text("localService.forms.desktop");
    if (props.desktop.inDesktop && props.desktop.serverOwned === false && srv.runForm === "desktop") {
        return text("localService.forms.cli");
    }
    return formLabel(srv.runForm);
});

const currentDotTone = computed((): "success" | "info" => {
    if (isExternalInDesktop.value) return "info";
    const srv = current.value;
    if (srv === null) return "info";
    return srv.runForm === "desktop" || srv.runForm === "service" || (props.desktop.inDesktop && props.desktop.serverOwned !== false)
        ? "success"
        : "info";
});

function formatUptime(startedAt: number | null): string {
    if (startedAt === null) return text("localService.meta.starting");
    const elapsedMinutes = Math.max(0, Math.floor((props.now - startedAt) / 60_000));
    if (elapsedMinutes < 1) return text("localService.meta.uptimeJustNow");
    if (elapsedMinutes < 60) return text("localService.meta.uptimeMinutes", {minutes: elapsedMinutes});
    const totalHours = Math.floor(elapsedMinutes / 60);
    const minutes = elapsedMinutes % 60;
    if (totalHours < 24) return text("localService.meta.uptimeHours", {hours: totalHours, minutes});
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return text("localService.meta.uptimeDays", {days, hours});
}

function endpointLabel(httpPort: number | null, url: string | null): string {
    if (httpPort !== null) return `127.0.0.1:${String(httpPort)}`;
    if (url !== null) {
        try {
            return new URL(url).host;
        } catch {
            return url;
        }
    }
    return text("localService.meta.noHttp");
}

const restartDisabledReason = computed((): string | null => {
    const srv = current.value;
    if (srv === null || srv.restartAvailable) return null;
    return srv.restartUnavailableReason === "safe-mode"
        ? text("localService.restartDisabled.safeMode")
        : text("localService.restartDisabled.notSupervised");
});

const workItemsOf = (work: RunningWorkReport | null): ReadonlyArray<string> =>
    work === null ? [] : work.items.map((item) => port.t(item.text));

const confirmDialog = computed(() => {
    const intent = confirmIntent.value;
    if (intent === null) {
        return {
            title: "",
            body: "",
            confirmLabel: "",
            tone: "danger" as const,
            items: [] as ReadonlyArray<string>,
            hasFailedWork: false,
        };
    }
    switch (intent.kind) {
        case "stop-current":
            return {
                title: isExternalInDesktop.value ? text("localService.confirm.stopCurrentDesktopTitle") : text("localService.confirm.stopCurrentBrowserTitle"),
                body: isExternalInDesktop.value ? text("localService.confirm.stopCurrentDesktopBody") : text("localService.confirm.stopCurrentBrowserBody"),
                confirmLabel: text("localService.confirm.stopCurrentConfirm"),
                tone: "danger" as const,
                items: workItemsOf(intent.work),
                hasFailedWork: (intent.work?.failed.length ?? 0) > 0,
            };
        case "adopt-work":
            return {
                title: text("localService.confirm.adoptWorkTitle"),
                body: text("localService.confirm.workRunningIntro"),
                confirmLabel: text("localService.confirm.adoptWorkConfirm"),
                tone: "neutral" as const,
                items: workItemsOf(intent.work),
                hasFailedWork: intent.work.failed.length > 0,
            };
        case "restart-work":
            return {
                title: text("localService.confirm.restartWorkTitle"),
                body: text("localService.confirm.workRunningIntro"),
                confirmLabel: text("localService.confirm.restartWorkConfirm"),
                tone: "neutral" as const,
                items: workItemsOf(intent.work),
                hasFailedWork: intent.work.failed.length > 0,
            };
        case "stop-other-work":
            return {
                title: intent.target.httpPort !== null
                    ? text("localService.confirm.stopOtherWorkTitle", {port: intent.target.httpPort})
                    : text("localService.confirm.stopOtherWorkTitleNoPort"),
                body: text("localService.confirm.workRunningIntro"),
                confirmLabel: text("localService.confirm.stopOtherWorkConfirm"),
                tone: "danger" as const,
                items: workItemsOf(intent.work),
                hasFailedWork: intent.work.failed.length > 0,
            };
    }
});

function openConfirm(intent: ConfirmIntent): void {
    confirmIntent.value = intent;
    confirmOpen.value = true;
}

async function handleRefresh(): Promise<void> {
    if (props.onRefresh === undefined || busy.value !== null) return;
    busy.value = "refresh";
    feedback.value = null;
    try {
        await props.onRefresh();
    } finally {
        busy.value = null;
    }
}

async function handleAdopt(): Promise<void> {
    const adopt = props.desktop.adoptServer;
    if (adopt === undefined || busy.value !== null) return;
    busy.value = "adopt";
    feedback.value = null;
    try {
        const result = await adopt({force: false});
        if (result.ok) {
            feedback.value = {tone: "info", message: text("localService.status.restarting")};
            await props.onRefresh?.();
            return;
        }
        if (result.code === "work-running") {
            openConfirm({kind: "adopt-work", work: result.work});
            return;
        }
        feedback.value = {tone: "danger", message: text("localService.status.adoptFailed")};
    } finally {
        busy.value = null;
    }
}

async function handleRestart(): Promise<void> {
    if (props.onRestartCurrent === undefined || busy.value !== null) return;
    busy.value = "restart";
    feedback.value = null;
    try {
        const result = await props.onRestartCurrent({force: false});
        if (result.ok) {
            feedback.value = {tone: "info", message: text("localService.status.restarting")};
            return;
        }
        if (result.code === "work-running") {
            openConfirm({kind: "restart-work", work: result.work});
            return;
        }
        feedback.value = {tone: "danger", message: text("localService.status.restartFailed")};
    } finally {
        busy.value = null;
    }
}

function askStopCurrent(): void {
    feedback.value = null;
    openConfirm({kind: "stop-current", work: null});
}

async function handleStopOther(target: OtherLocalInstance): Promise<void> {
    if (props.onStopInstance === undefined || busy.value !== null) return;
    busy.value = `stop:${target.runId}`;
    feedback.value = null;
    try {
        const result = await props.onStopInstance({runId: target.runId, force: false});
        if (result.ok) {
            await props.onRefresh?.();
            return;
        }
        if (result.code === "work-running") {
            openConfirm({kind: "stop-other-work", target, work: result.work});
            return;
        }
        feedback.value = {
            tone: "danger",
            message: result.code === "stop-unsupported"
                ? text("localService.status.otherStopUnsupported")
                : text("localService.status.otherStopFailed"),
        };
    } finally {
        busy.value = null;
    }
}

async function runConfirmed(): Promise<string | null> {
    const intent = confirmIntent.value;
    if (intent === null) return null;
    switch (intent.kind) {
        case "stop-current": {
            if (props.onStopCurrent === undefined) return null;
            const first = await props.onStopCurrent({force: intent.work !== null});
            if (first.ok) {
                feedback.value = {tone: "info", message: text("localService.status.stoppingCurrent")};
                return null;
            }
            if (first.code === "work-running") {
                confirmIntent.value = {kind: "stop-current", work: first.work};
                return text("localService.confirm.workRunningIntro");
            }
            return text("localService.status.stopFailed");
        }
        case "adopt-work": {
            const adopt = props.desktop.adoptServer;
            if (adopt === undefined) return null;
            const result = await adopt({force: true});
            if (result.ok) {
                feedback.value = {tone: "info", message: text("localService.status.restarting")};
                await props.onRefresh?.();
                return null;
            }
            return text("localService.status.adoptFailed");
        }
        case "restart-work": {
            if (props.onRestartCurrent === undefined) return null;
            const result = await props.onRestartCurrent({force: true});
            if (result.ok) {
                feedback.value = {tone: "info", message: text("localService.status.restarting")};
                return null;
            }
            return text("localService.status.restartFailed");
        }
        case "stop-other-work": {
            if (props.onStopInstance === undefined) return null;
            const result = await props.onStopInstance({runId: intent.target.runId, force: true});
            if (result.ok) {
                await props.onRefresh?.();
                return null;
            }
            return result.code === "stop-unsupported"
                ? text("localService.status.otherStopUnsupported")
                : text("localService.status.otherStopFailed");
        }
    }
}
</script>

<template>
    <div class="local-service-page" data-local-service-page>
        <SettingsGroup :title="text('localService.title')">
            <SettingsActionRow
                v-if="current === null && loadError !== null"
                :title="text('localService.loadFailed')"
                tone="danger"
            >
                <Button size="sm" variant="secondary" :loading="busy === 'refresh'" @click="handleRefresh">
                    {{ text("localService.retry") }}
                </Button>
            </SettingsActionRow>

            <div v-else-if="current === null" class="local-service-page__row" role="status" aria-live="polite">
                <span class="local-service-page__loading">{{ text("localService.loading") }}</span>
            </div>

            <div v-else class="local-service-page__row" data-local-service-current>
                <div class="local-service-page__main">
                    <div class="local-service-page__info">
                        <div class="local-service-page__heading">
                            <span
                                class="local-service-page__dot"
                                :class="`local-service-page__dot--${currentDotTone}`"
                                aria-hidden="true"
                            ></span>
                            <span class="local-service-page__name">{{ currentTitle }}</span>
                        </div>
                        <div class="local-service-page__meta">
                            <span class="local-service-page__mono">{{ endpointLabel(current.httpPort, current.url) }}</span>
                            <span aria-hidden="true">·</span>
                            <span class="local-service-page__tabular">{{ text("localService.meta.pid", {pid: current.pid}) }}</span>
                            <span aria-hidden="true">·</span>
                            <span class="local-service-page__tabular">{{ formatUptime(current.startedAt) }}</span>
                            <span aria-hidden="true">·</span>
                            <span>{{ text("localService.meta.stateRoot", {label: current.stateRootLabel}) }}</span>
                            <template v-if="current.portShifted">
                                <span aria-hidden="true">·</span>
                                <span class="local-service-page__shifted">{{ text("localService.meta.portShifted") }}</span>
                            </template>
                        </div>
                        <p v-if="isExternalInDesktop" class="local-service-page__note">
                            {{ text("localService.meta.externalNote") }}
                        </p>
                        <p v-else-if="restartDisabledReason !== null" :id="disabledReasonId" class="local-service-page__note">
                            {{ restartDisabledReason }}
                        </p>
                    </div>

                    <div class="local-service-page__controls">
                        <template v-if="isExternalInDesktop">
                            <Button
                                v-if="desktop.adoptServer !== undefined"
                                size="sm"
                                variant="primary"
                                :loading="busy === 'adopt'"
                                data-local-service-adopt
                                @click="handleAdopt"
                            >
                                {{ text("localService.actions.adopt") }}
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                data-local-service-stop
                                @click="askStopCurrent"
                            >
                                {{ text("localService.actions.stop") }}
                            </Button>
                        </template>
                        <template v-else>
                            <Button
                                size="sm"
                                variant="secondary"
                                :disabled="!current.restartAvailable"
                                :aria-describedby="restartDisabledReason !== null ? disabledReasonId : undefined"
                                :loading="busy === 'restart'"
                                data-local-service-restart
                                @click="handleRestart"
                            >
                                {{ text("localService.actions.restart") }}
                            </Button>
                            <Button
                                v-if="!desktop.inDesktop"
                                size="sm"
                                variant="secondary"
                                data-local-service-stop
                                @click="askStopCurrent"
                            >
                                {{ text("localService.actions.stop") }}
                            </Button>
                        </template>
                    </div>
                </div>

                <div class="local-service-page__feedback-wrap" :data-open="feedback === null ? undefined : ''">
                    <p
                        class="local-service-page__feedback"
                        :class="feedback === null ? null : `local-service-page__feedback--${feedback.tone}`"
                        role="status"
                        aria-live="polite"
                        data-local-service-status
                    >
                        {{ feedback?.message ?? "" }}
                    </p>
                </div>
            </div>
        </SettingsGroup>

        <Collapsible :open="others.length > 0">
            <div class="local-service-page__others-space" data-local-service-others>
                <SettingsGroup :title="text('localService.others.title')">
                    <template #actions>
                        <Button size="sm" variant="ghost" :loading="busy === 'refresh'" @click="handleRefresh">
                            {{ text("localService.refresh") }}
                        </Button>
                    </template>

                    <div
                        v-for="item in others"
                        :key="item.runId"
                        class="local-service-page__row"
                        :data-local-service-other="item.runId"
                    >
                        <div class="local-service-page__main">
                            <div class="local-service-page__info">
                                <div class="local-service-page__heading">
                                    <span class="local-service-page__dot local-service-page__dot--info" aria-hidden="true"></span>
                                    <span class="local-service-page__name">{{ formLabel(item.runForm) }}</span>
                                    <span
                                        v-if="current !== null && item.version !== current.version"
                                        class="local-service-page__version"
                                    >
                                        v{{ item.version }}
                                    </span>
                                </div>
                                <div class="local-service-page__meta">
                                    <span class="local-service-page__mono">{{ endpointLabel(item.httpPort, item.url) }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span class="local-service-page__tabular">{{ text("localService.meta.pid", {pid: item.pid}) }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span class="local-service-page__tabular">
                                        {{ item.status === "stopping" ? text("localService.meta.stopping") : formatUptime(item.startedAt) }}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ text("localService.meta.stateRoot", {label: item.stateRootLabel}) }}</span>
                                </div>
                            </div>

                            <div class="local-service-page__controls">
                                <Button
                                    v-if="item.url !== null && onOpenInstanceUrl !== undefined"
                                    size="sm"
                                    variant="ghost"
                                    data-local-service-open-other
                                    @click="onOpenInstanceUrl(item.url)"
                                >
                                    {{ text("localService.actions.openPage") }}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    :disabled="item.status === 'stopping'"
                                    :loading="busy === `stop:${item.runId}`"
                                    data-local-service-stop-other
                                    @click="handleStopOther(item)"
                                >
                                    {{ text("localService.actions.stopOther") }}
                                </Button>
                            </div>
                        </div>
                    </div>
                </SettingsGroup>
            </div>
        </Collapsible>

        <AlertDialog
            :open="confirmOpen"
            :title="confirmDialog.title"
            :confirm-label="confirmDialog.confirmLabel"
            :tone="confirmDialog.tone"
            :run="runConfirmed"
            @update:open="(next) => (confirmOpen = next)"
            @closed="confirmIntent = null"
        >
            <template #description>
                <p class="local-service-page__dialog-text">{{ confirmDialog.body }}</p>
                <ul v-if="confirmDialog.items.length > 0" class="local-service-page__work-list">
                    <li v-for="(line, index) in confirmDialog.items" :key="index">{{ line }}</li>
                </ul>
                <p v-if="confirmDialog.hasFailedWork" class="local-service-page__dialog-note">
                    {{ text("localService.confirm.workFailedNote") }}
                </p>
            </template>
        </AlertDialog>
    </div>
</template>

<style scoped>
.local-service-page {
    min-width: 0;
}

.local-service-page__others-space {
    padding-top: 28px;
}

.local-service-page__row {
    display: flex;
    min-height: 52px;
    flex-direction: column;
    justify-content: center;
    padding-block: var(--space-4);
}

.local-service-page__loading {
    color: var(--text-muted);
    font-size: var(--text-sm);
    line-height: 20px;
}

.local-service-page__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-6);
    min-height: var(--control-h-md);
}

.local-service-page__info {
    display: flex;
    min-width: 0;
    flex: 1 1 240px;
    flex-direction: column;
    gap: var(--space-1);
}

.local-service-page__heading {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.local-service-page__dot {
    width: 8px;
    height: 8px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}

.local-service-page__dot--success {
    background: var(--status-success);
}

.local-service-page__dot--info {
    background: var(--status-info);
}

.local-service-page__name {
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    user-select: none;
}

.local-service-page__version {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
}

.local-service-page__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    user-select: text;
}

.local-service-page__mono {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
}

.local-service-page__tabular {
    font-variant-numeric: tabular-nums;
}

.local-service-page__shifted {
    color: var(--status-warning);
}

.local-service-page__note {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    user-select: text;
}

.local-service-page__controls {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    margin-left: auto;
}

@container (max-width: 600px) {
    .local-service-page__controls {
        flex: 1 0 100%;
        justify-content: flex-start;
        margin-left: 0;
    }
}

.local-service-page__feedback-wrap {
    display: grid;
    grid-template-rows: 0fr;
    margin-top: 0;
    transition-property: grid-template-rows, margin-top;
    transition-duration: var(--motion-move);
    transition-timing-function: var(--ease-layout);
}

.local-service-page__feedback-wrap[data-open] {
    grid-template-rows: 1fr;
    margin-top: var(--space-3);
}

.local-service-page__feedback {
    min-height: 0;
    overflow: hidden;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    user-select: text;
}

.local-service-page__feedback--info {
    color: var(--status-info);
}

.local-service-page__feedback--danger {
    color: var(--status-danger);
}

.local-service-page__dialog-text {
    margin: 0;
}

.local-service-page__work-list {
    margin: var(--space-3) 0 0;
    padding-inline-start: var(--space-6);
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 1.6;
}

.local-service-page__dialog-note {
    margin: var(--space-3) 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
