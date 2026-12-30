<script setup lang="ts">
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {
    LabFixtureControls,
    useLabDataSink,
    useLabSubject,
    type LabFixtureProps,
} from "nbook/plugins/lab/web/scene-kit";

import RadarDashboard from "../components/RadarDashboard.vue";
import {createRadarDashboardController} from "../dashboard-controller";
import {createDesignSampleRemote} from "./design-samples";
import {createMockRadarRemote} from "./mock-remote";
import {radarSceneLocale} from "./radar-text";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof RadarDashboard>(() => props.input, []);
const reportState = useLabDataSink();

function buildSceneController(sceneId: string) {
    const isCold = sceneId.startsWith("cold-start");
    const isDay1 = sceneId.startsWith("day1");
    const isError = sceneId.startsWith("error");
    const isLoading = sceneId.startsWith("loading");

    const isDesign = sceneId.startsWith("design-");

    const base = createMockRadarRemote({
        coldStart: isCold,
        day1Only: isDay1,
        ...(isError ? {failOverviewMessage: "SQLite snapshot file locked by external backup task"} : {}),
    });

    const remote = isDesign ? createDesignSampleRemote(base) : base;

    const controller = createRadarDashboardController(remote, {
        getLocale: () => radarSceneLocale(sceneId),
        openSettingsSection: () => {},
        backToShelf: () => {},
        copyText: async () => true,
        downloadTextFile: () => {},
    });

    if (isLoading) {
        controller.initialLoading.value = true;
    } else if (isDesign) {
        const platform = sceneId.startsWith("design-qidian") ? "qidian" : sceneId.startsWith("design-ciweimao") ? "ciweimao" : "fanqie";
        void controller.bootstrap(platform)
            .then(() => controller.selectWork(`${platform}:${platform === "qidian" ? "s2" : "s1"}`, {openDrawerOnMedium: false, switchNarrowPage: false}))
            .then(() => (sceneId.startsWith("design-export") ? controller.openStyleLabDialog().then(() => controller.toggleStyleLabSampleRows()) : undefined));
    } else if (sceneId.startsWith("qidian-drilldown")) {
        void controller.bootstrap("qidian").then(() => controller.selectWork("qidian:101"));
    } else if (sceneId.startsWith("custom-sixth")) {
        void controller.bootstrap("boluobao");
    } else if (sceneId.startsWith("jjwxc-degrade")) {
        void controller.bootstrap("jjwxc").then(() => controller.updateFilter({watchlistOnly: true}));
    } else if (sceneId.startsWith("qimao-partial")) {
        void controller.bootstrap("qimao");
    } else {
        void controller.bootstrap("fanqie");
    }

    return {controller, remote};
}

const active = shallowRef(buildSceneController(props.scene));
// 套一层普通对象避免 Vue 模板对顶层 Ref 自动解包
const controllerHolder = {ref: computed(() => active.value.controller)};

watch(
    () => props.scene,
    (nextScene) => {
        active.value.controller.dispose();
        active.value = buildSceneController(nextScene);
    },
);

watch(
    [() => active.value.controller.selectedPlatform.value, () => active.value.controller.selectedWorkUid.value],
    ([platform, workUid]) => {
        reportState({platform, workUid});
    },
    {immediate: true},
);

onBeforeUnmount(() => {
    active.value.controller.dispose();
});

function simulateBackgroundSlices(): void {
    active.value.remote.emitSlicesUpdated({
        runId: "run_bg_sim",
        sliceIds: ["slc_new"],
        platforms: [active.value.controller.selectedPlatform.value],
    });
}
</script>

<template>
    <RadarDashboard
        data-lab-subject
        class="h-full w-full"
        :controller="controllerHolder.ref"
        :show-back-to-shelf="Boolean(subject.bindings.value.showBackToShelf)"
    />

    <LabFixtureControls>
        <div class="flex items-center gap-2 text-xs">
            <button
                type="button"
                class="rounded-[var(--radius-button-sm)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1 text-[var(--text-main)]"
                @click="simulateBackgroundSlices"
            >
                推送后台新采集快照事件
            </button>
        </div>
    </LabFixtureControls>
</template>
