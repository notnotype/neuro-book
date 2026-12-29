<script setup lang="ts">
/**
 * `WorkbenchStatusBar` 的 Lab 夹具：
 * 为带底部向上弹层（`AnchoredPopover` `side="top"`）的场景提供贴底舞台空间，保证弹层向上完整展开不顶边翻转；
 * `external-quota-popover` 与 `external-quota-english` 场景在挂载后自动点开外部 Agent 额度总览弹层供直嵌检视。
 */
import {computed, nextTick, onMounted, ref} from "vue";

import {useLabEventSink, type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {StatusBarExternalQuota} from "nbook/plugins/workbench/shared/contracts";
import WorkbenchStatusBar from "nbook/plugins/workbench/web/components/WorkbenchStatusBar.vue";
import type {StatusBarLocalService, StatusBarProblem} from "nbook/plugins/workbench/web/components/WorkbenchStatusBar.vue";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

const props = defineProps<{scene: string; input?: LabSceneInput}>();
const record = useLabEventSink();

const isEnglish = props.scene === "hidden" || /(?:^|-)english$/u.test(props.scene);
const engine = createHostTextEngine({locale: isEnglish ? "en-US" : "zh-CN"});
engine.register("nbook.workbench", workbenchCatalogs.catalogs, workbenchCatalogs.source);
provideHostText(engine.port);

const rootEl = ref<HTMLElement | null>(null);
const needsPopoverStage = computed(() => props.scene.startsWith("external-quota") || props.scene === "external-cli" || props.scene === "multi-instance");
const autoOpenQuota = computed(() => props.scene === "external-quota-popover" || props.scene === "external-quota-english");

const rawProps = computed(() => (props.input?.props ?? {}) as Record<string, unknown>);
const project = computed(() => (rawProps.value["project"] as string | null | undefined) ?? null);
const panelHidden = computed(() => (rawProps.value["panelHidden"] as boolean | undefined) ?? false);
const panelToggleDisabled = computed(() => (rawProps.value["panelToggleDisabled"] as boolean | undefined) ?? false);
const problems = computed(() => (rawProps.value["problems"] as ReadonlyArray<StatusBarProblem> | undefined) ?? []);
const unreadNotifications = computed(() => (rawProps.value["unreadNotifications"] as number | undefined) ?? 0);
const localService = computed(() => (rawProps.value["localService"] as StatusBarLocalService | null | undefined) ?? null);
const externalQuota = computed(() => (rawProps.value["externalQuota"] as StatusBarExternalQuota | null | undefined) ?? null);

onMounted(async () => {
    if (!autoOpenQuota.value) return;
    await nextTick();
    rootEl.value?.querySelector<HTMLButtonElement>("[data-status-external-quota]")?.click();
});
</script>

<template>
    <div
        ref="rootEl"
        class="w-full"
        :class="needsPopoverStage ? 'flex min-h-[372px] flex-col justify-end pt-4' : ''"
    >
        <WorkbenchStatusBar
            data-lab-subject
            :project="project"
            :panel-hidden="panelHidden"
            :panel-toggle-disabled="panelToggleDisabled"
            :problems="problems"
            :unread-notifications="unreadNotifications"
            :external-quota="externalQuota"
            :local-service="localService"
            :popover-boundary="rootEl"
            @toggle-panel="record('toggle-panel', {})"
            @retry="(rec) => record('retry', {record: rec})"
            @discard="(rec) => record('discard', {record: rec})"
            @open-notifications="record('open-notifications', {})"
            @refresh-external-quota="record('refresh-external-quota', {})"
            @open-external-quota-settings="record('open-external-quota-settings', {})"
            @adopt-local-service="record('adopt-local-service', {})"
            @open-local-service-settings="record('open-local-service-settings', {})"
        />
    </div>
</template>
