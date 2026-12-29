<script setup lang="ts">
/**
 * 设置窗口“外部 Agent”页首屏的本地服务与本机活跃实例总控台（同名 .md；docs/specs/agent/mcp-server.md）。
 */
import {AlertDialog, Button, Collapsible} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, shallowRef, useId} from "vue";

import type {AdoptServerResult, ServerOwnershipMode} from "nbook/shared/desktop-bridge";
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
    readonly ownershipMode?: ServerOwnershipMode | null;
    readonly targetRunId?: string | null;
    readonly adoptServer?: (options: {readonly force: boolean; readonly expectedRunId?: string}) => Promise<AdoptServerResult>;
}

defineOptions({name: "LocalServicePage"});

const props = withDefaults(defineProps<{
    overview: LocalServiceOverview | null;
    loadError?: string | null;
    now: number;
    desktop: LocalServiceDesktopBridge;
    defaultExpanded?: boolean;
    onRefresh?: () => Promise<void>;
    onRestartCurrent?: (options: {readonly force: boolean}) => Promise<RestartCurrentResult>;
    onStopCurrent?: (options: {readonly force: boolean}) => Promise<StopCurrentResult>;
    onStopInstance?: (options: {readonly runId: string; readonly force: boolean}) => Promise<StopOtherInstanceResult>;
    onOpenInstanceUrl?: (url: string) => void;
    context?: unknown;
}>(), {
    loadError: null,
    defaultExpanded: false,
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
let opGeneration = 0;

type ConfirmIntent =
    | {readonly kind: "stop-current"; readonly targetRunId: string; readonly targetRunForm: InstanceRunForm; readonly work: RunningWorkReport | null}
    | {readonly kind: "adopt-work"; readonly targetRunId: string | undefined; readonly work: RunningWorkReport}
    | {readonly kind: "restart-work"; readonly targetRunId: string; readonly work: RunningWorkReport}
    | {readonly kind: "stop-other-work"; readonly target: OtherLocalInstance; readonly work: RunningWorkReport};

const confirmOpen = ref(false);
const confirmIntent = shallowRef<ConfirmIntent | null>(null);
const actionLocked = computed(() => busy.value !== null || confirmOpen.value);

const current = computed(() => props.overview?.current ?? null);
const others = computed(() => props.overview?.others ?? []);
const detailsOpen = ref(props.defaultExpanded);

const resolvedOwnershipMode = computed((): ServerOwnershipMode | null => {
    if (!props.desktop.inDesktop) return null;
    if (props.desktop.ownershipMode !== undefined && props.desktop.ownershipMode !== null) {
        return props.desktop.ownershipMode;
    }
    if (props.desktop.serverOwned === true) return "owned";
    if (props.desktop.serverOwned === false) return "external";
    return null;
});

const isExternalInDesktop = computed(() => {
    if (!props.desktop.inDesktop || resolvedOwnershipMode.value !== "external") return false;
    const targetRunId = props.desktop.targetRunId ?? null;
    if (targetRunId !== null && current.value !== null && current.value.runId !== targetRunId) {
        return false;
    }
    return true;
});

function formLabel(runForm: InstanceRunForm, desktopOwned = false): string {
    if (desktopOwned || runForm === "desktop") return text("localService.forms.desktop");
    if (runForm === "service") return text("localService.forms.service");
    if (runForm === "development") return text("localService.forms.development");
    return text("localService.forms.cli");
}

const currentTitle = computed(() => {
    const srv = current.value;
    if (srv === null) return text("localService.title");
    if (props.desktop.inDesktop && resolvedOwnershipMode.value === "owned") return text("localService.forms.desktop");
    if (isExternalInDesktop.value && srv.runForm === "desktop") {
        return text("localService.forms.cli");
    }
    return formLabel(srv.runForm);
});

const currentDotTone = computed((): "success" | "info" => {
    if (isExternalInDesktop.value) return "info";
    const srv = current.value;
    if (srv === null) return "info";
    return srv.runForm === "desktop" || srv.runForm === "service" || (props.desktop.inDesktop && resolvedOwnershipMode.value === "owned")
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
    if (url !== null) {
        try {
            return new URL(url).host;
        } catch {
            if (httpPort === null) return url;
        }
    }
    if (httpPort !== null) return `127.0.0.1:${String(httpPort)}`;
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
        case "stop-current": {
            const stopTitle = isExternalInDesktop.value
                ? intent.targetRunForm === "service"
                    ? text("localService.confirm.stopCurrentServiceTitle")
                    : text("localService.confirm.stopCurrentDesktopTitle")
                : text("localService.confirm.stopCurrentBrowserTitle");
            return {
                title: stopTitle,
                body: isExternalInDesktop.value ? text("localService.confirm.stopCurrentDesktopBody") : text("localService.confirm.stopCurrentBrowserBody"),
                confirmLabel: text("localService.confirm.stopCurrentConfirm"),
                tone: "danger" as const,
                items: workItemsOf(intent.work),
                hasFailedWork: (intent.work?.failed.length ?? 0) > 0,
            };
        }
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

function stopOtherErrorMessage(code: "not-found" | "cannot-stop-self" | "stop-unsupported" | "stop-timeout" | "failed"): string {
    if (code === "stop-unsupported") return text("localService.status.otherStopUnsupported");
    if (code === "stop-timeout") return text("localService.status.otherStopTimeout");
    return text("localService.status.otherStopFailed");
}

async function handleRefresh(): Promise<void> {
    if (props.onRefresh === undefined || actionLocked.value) return;
    const gen = ++opGeneration;
    busy.value = "refresh";
    feedback.value = null;
    try {
        await props.onRefresh();
    } finally {
        if (gen === opGeneration) busy.value = null;
    }
}

async function handleAdopt(): Promise<void> {
    const adopt = props.desktop.adoptServer;
    if (adopt === undefined || actionLocked.value) return;
    const targetRunId = current.value?.runId;
    const gen = ++opGeneration;
    busy.value = "adopt";
    feedback.value = null;
    try {
        const result = await adopt({force: false, ...(targetRunId === undefined ? {} : {expectedRunId: targetRunId})});
        if (gen !== opGeneration) return;
        if (result.ok) {
            feedback.value = {tone: "info", message: text("localService.status.restarting")};
            await props.onRefresh?.();
            return;
        }
        if (result.code === "work-running") {
            openConfirm({kind: "adopt-work", targetRunId, work: result.work});
            return;
        }
        if (result.code === "instance-changed") {
            await props.onRefresh?.();
            if (gen === opGeneration) {
                feedback.value = {tone: "danger", message: text("localService.status.instanceChanged")};
            }
            return;
        }
        feedback.value = {tone: "danger", message: text("localService.status.adoptFailed")};
    } finally {
        if (gen === opGeneration) busy.value = null;
    }
}

async function handleRestart(): Promise<void> {
    const srv = current.value;
    if (props.onRestartCurrent === undefined || srv === null || actionLocked.value) return;
    const gen = ++opGeneration;
    busy.value = "restart";
    feedback.value = null;
    try {
        const result = await props.onRestartCurrent({force: false});
        if (gen !== opGeneration) return;
        if (result.ok) {
            feedback.value = {tone: "info", message: text("localService.status.restarting")};
            return;
        }
        if (result.code === "work-running") {
            openConfirm({kind: "restart-work", targetRunId: srv.runId, work: result.work});
            return;
        }
        feedback.value = {tone: "danger", message: text("localService.status.restartFailed")};
    } finally {
        if (gen === opGeneration) busy.value = null;
    }
}

function askStopCurrent(): void {
    const srv = current.value;
    if (actionLocked.value || srv === null) return;
    ++opGeneration;
    feedback.value = null;
    openConfirm({kind: "stop-current", targetRunId: srv.runId, targetRunForm: srv.runForm, work: null});
}

async function handleStopOther(target: OtherLocalInstance): Promise<void> {
    if (props.onStopInstance === undefined || actionLocked.value) return;
    const gen = ++opGeneration;
    busy.value = `stop:${target.runId}`;
    feedback.value = null;
    try {
        const result = await props.onStopInstance({runId: target.runId, force: false});
        if (gen !== opGeneration) return;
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
            message: stopOtherErrorMessage(result.code),
        };
    } finally {
        if (gen === opGeneration) busy.value = null;
    }
}

async function runConfirmed(): Promise<string | null> {
    const intent = confirmIntent.value;
    if (intent === null || busy.value !== null) return null;
    const gen = ++opGeneration;
    switch (intent.kind) {
        case "stop-current": {
            if (props.onStopCurrent === undefined) return null;
            if (current.value !== null && current.value.runId !== intent.targetRunId) {
                await props.onRefresh?.();
                return text("localService.status.instanceChanged");
            }
            busy.value = "stop-current";
            try {
                const first = await props.onStopCurrent({force: intent.work !== null});
                if (first.ok) {
                    feedback.value = {tone: "info", message: text("localService.status.stoppingCurrent")};
                    return null;
                }
                if (first.code === "work-running") {
                    confirmIntent.value = {
                        kind: "stop-current",
                        targetRunId: intent.targetRunId,
                        targetRunForm: intent.targetRunForm,
                        work: first.work,
                    };
                    return text("localService.confirm.workRunningIntro");
                }
                return text("localService.status.stopFailed");
            } finally {
                if (gen === opGeneration) busy.value = null;
            }
        }
        case "adopt-work": {
            const adopt = props.desktop.adoptServer;
            if (adopt === undefined) return null;
            busy.value = "adopt";
            try {
                const result = await adopt({
                    force: true,
                    ...(intent.targetRunId === undefined ? {} : {expectedRunId: intent.targetRunId}),
                });
                if (result.ok) {
                    feedback.value = {tone: "info", message: text("localService.status.restarting")};
                    await props.onRefresh?.();
                    return null;
                }
                if (result.code === "instance-changed") {
                    await props.onRefresh?.();
                    return text("localService.status.instanceChanged");
                }
                return text("localService.status.adoptFailed");
            } finally {
                if (gen === opGeneration) busy.value = null;
            }
        }
        case "restart-work": {
            if (props.onRestartCurrent === undefined) return null;
            if (current.value !== null && current.value.runId !== intent.targetRunId) {
                await props.onRefresh?.();
                return text("localService.status.instanceChanged");
            }
            busy.value = "restart";
            try {
                const result = await props.onRestartCurrent({force: true});
                if (result.ok) {
                    feedback.value = {tone: "info", message: text("localService.status.restarting")};
                    return null;
                }
                return text("localService.status.restartFailed");
            } finally {
                if (gen === opGeneration) busy.value = null;
            }
        }
        case "stop-other-work": {
            if (props.onStopInstance === undefined) return null;
            busy.value = `stop:${intent.target.runId}`;
            try {
                const result = await props.onStopInstance({runId: intent.target.runId, force: true});
                if (result.ok) {
                    await props.onRefresh?.();
                    return null;
                }
                if (result.code === "work-running") {
                    confirmIntent.value = {kind: "stop-other-work", target: intent.target, work: result.work};
                    return text("localService.confirm.workRunningIntro");
                }
                return stopOtherErrorMessage(result.code);
            } finally {
                if (gen === opGeneration) busy.value = null;
            }
        }
    }
}
</script>

<template>
    <div class="local-service-page" data-local-service-page>
        <SettingsGroup :title="text('localService.title')">
            <template #actions>
                <Button
                    v-if="current !== null"
                    size="sm"
                    variant="ghost"
                    :aria-expanded="detailsOpen ? 'true' : 'false'"
                    data-local-service-toggle-details
                    @click="detailsOpen = !detailsOpen"
                >
                    {{ detailsOpen ? text("localService.hideDetails") : text("localService.details") }}
                </Button>
                <Button
                    v-if="onRefresh !== undefined"
                    size="sm"
                    variant="ghost"
                    :disabled="actionLocked && busy !== 'refresh'"
                    :loading="busy === 'refresh'"
                    data-local-service-refresh
                    @click="handleRefresh"
                >
                    {{ text("localService.refresh") }}
                </Button>
            </template>

            <SettingsActionRow
                v-if="current === null && loadError !== null"
                :title="text('localService.loadFailed')"
                tone="danger"
            >
                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="actionLocked && busy !== 'refresh'"
                    :loading="busy === 'refresh'"
                    @click="handleRefresh"
                >
                    {{ text("localService.retry") }}
                </Button>
            </SettingsActionRow>

            <div v-else-if="current === null" class="local-service-page__row" role="status" aria-live="polite">
                <span class="local-service-page__loading">{{ text("localService.loading") }}</span>
            </div>

            <template v-else>
                <div class="local-service-page__current-wrap">
                    <div v-if="!detailsOpen" class="local-service-page__row local-service-page__summary" data-local-service-summary>
                        <div class="local-service-page__summary-line">
                            <span
                                class="local-service-page__dot"
                                :class="`local-service-page__dot--${currentDotTone}`"
                                aria-hidden="true"
                            ></span>
                            <span class="local-service-page__name">{{ currentTitle }}</span>
                            <span class="local-service-page__summary-meta local-service-page__tabular">{{ formatUptime(current.startedAt) }}</span>
                            <span v-if="others.length > 0" class="local-service-page__summary-tag local-service-page__tabular">
                                {{ text("localService.meta.othersShort", {count: others.length}) }}
                            </span>
                            <span v-else-if="current.portShifted" class="local-service-page__shifted local-service-page__summary-meta">
                                {{ text("localService.meta.portShifted") }}
                            </span>
                        </div>
                    </div>

                    <Collapsible :open="detailsOpen">
                    <div class="local-service-page__row" data-local-service-current>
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
                                <p v-if="restartDisabledReason !== null" :id="disabledReasonId" class="local-service-page__note">
                                    {{ restartDisabledReason }}
                                </p>
                            </div>

                            <div class="local-service-page__controls">
                                <Button
                                    v-if="isExternalInDesktop && desktop.adoptServer !== undefined"
                                    size="sm"
                                    variant="primary"
                                    :disabled="actionLocked && busy !== 'adopt'"
                                    :loading="busy === 'adopt'"
                                    data-local-service-adopt
                                    @click="handleAdopt"
                                >
                                    {{ text("localService.actions.adopt") }}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    :disabled="!current.restartAvailable || (actionLocked && busy !== 'restart')"
                                    :aria-describedby="restartDisabledReason !== null ? disabledReasonId : undefined"
                                    :loading="busy === 'restart'"
                                    data-local-service-restart
                                    @click="handleRestart"
                                >
                                    {{ text("localService.actions.restart") }}
                                </Button>
                                <Button
                                    v-if="isExternalInDesktop || !desktop.inDesktop"
                                    size="sm"
                                    variant="secondary"
                                    :disabled="actionLocked && busy !== 'stop-current'"
                                    :loading="busy === 'stop-current'"
                                    data-local-service-stop
                                    @click="askStopCurrent"
                                >
                                    {{ text("localService.actions.stop") }}
                                </Button>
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
                    </Collapsible>
                </div>

                <SettingsActionRow
                    v-if="loadError !== null"
                    :title="text('localService.staleError')"
                    tone="danger"
                    data-local-service-stale-error
                >
                    <Button
                        size="sm"
                        variant="secondary"
                        :disabled="actionLocked && busy !== 'refresh'"
                        :loading="busy === 'refresh'"
                        @click="handleRefresh"
                    >
                        {{ text("localService.retry") }}
                    </Button>
                </SettingsActionRow>
            </template>
        </SettingsGroup>

        <Collapsible :open="detailsOpen && others.length > 0">
            <div class="local-service-page__others-space" data-local-service-others>
                <SettingsGroup :title="text('localService.others.title')">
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
                                    :disabled="actionLocked"
                                    data-local-service-open-other
                                    @click="onOpenInstanceUrl(item.url)"
                                >
                                    {{ text("localService.actions.openPage") }}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    :disabled="item.status === 'stopping' || (actionLocked && busy !== `stop:${item.runId}`)"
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
    min-height: 48px;
    flex-direction: column;
    justify-content: center;
    padding-block: var(--space-3);
}

.local-service-page__summary-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
}

.local-service-page__summary-meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.local-service-page__summary-tag {
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 18px;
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
