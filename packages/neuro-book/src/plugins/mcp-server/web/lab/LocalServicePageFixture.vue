<script setup lang="ts">
/**
 * `LocalServicePage` 的 Lab 夹具：覆盖桌面版托管单实例、桌面窗口连着外部 CLI 实例、多实例与端口顺延、浏览器无监督进程、
 * 读取中与读失败，以及英文界面。
 */
import {computed, ref} from "vue";

import {useLabEventSink, type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {LocalServiceOverview} from "../../shared/contracts";
import LocalServicePage from "../components/LocalServicePage.vue";
import type {LocalServiceDesktopBridge} from "../components/LocalServicePage.vue";
import {mcpServerCatalogs} from "../text";

const props = defineProps<{scene: string; input?: LabSceneInput}>();

const record = useLabEventSink();
const engine = createHostTextEngine({locale: /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN"});
engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
engine.register("nbook.mcp-server", mcpServerCatalogs.catalogs, mcpServerCatalogs.source);
provideHostText(engine.port);

const now = computed(() => (props.input?.props?.["now"] as number | undefined) ?? 1_760_000_000_000);
const baseOverview = computed(() => (props.input?.props?.["overview"] as LocalServiceOverview | null | undefined) ?? null);
const removedIds = ref<ReadonlySet<string>>(new Set());

const overview = computed((): LocalServiceOverview | null => {
    const raw = baseOverview.value;
    if (raw === null) return null;
    return {
        current: raw.current,
        others: raw.others.filter((item) => !removedIds.value.has(item.runId)),
    };
});

const loadError = computed(() => (props.input?.props?.["loadError"] as string | null | undefined) ?? null);
const desktop = computed((): LocalServiceDesktopBridge => {
    const raw = props.input?.props?.["desktop"] as {readonly inDesktop: boolean; readonly serverOwned: boolean | null} | undefined;
    const inDesktop = raw?.inDesktop ?? true;
    const serverOwned = raw?.serverOwned ?? true;
    return {
        inDesktop,
        serverOwned,
        ...(inDesktop && serverOwned === false
            ? {
                  adoptServer: async ({force}) => {
                      record("adoptServer", {force});
                      if (!force && props.scene === "external-cli-busy") {
                          return {
                              ok: false,
                              code: "work-running",
                              work: {items: [{plugin: "nbook.agent", project: "雾港", text: "外部会话正在审校《雾港》第三章"}], failed: []},
                          };
                      }
                      return {ok: true};
                  },
              }
            : {}),
    };
});

async function onRefresh(): Promise<void> {
    record("refresh", {});
}
async function onRestartCurrent({force}: {readonly force: boolean}) {
    record("restartCurrent", {force});
    return {ok: true as const};
}
async function onStopCurrent({force}: {readonly force: boolean}) {
    record("stopCurrent", {force});
    return {ok: true as const};
}
async function onStopInstance({runId, force}: {readonly runId: string; readonly force: boolean}) {
    record("stopInstance", {runId, force});
    if (!force && runId === "cli-busy") {
        return {
            ok: false as const,
            code: "work-running" as const,
            work: {items: [{plugin: "nbook.agent", project: "星瑕", text: "Claude Code 正在更新《星瑕》人物设定"}], failed: []},
        };
    }
    removedIds.value = new Set([...removedIds.value, runId]);
    return {ok: true as const};
}
function onOpenInstanceUrl(url: string): void {
    record("openInstanceUrl", {url});
}
</script>

<template>
    <div class="w-full" style="container-type: inline-size">
        <LocalServicePage
            :key="props.scene"
            data-lab-subject
            :overview="overview"
            :load-error="loadError"
            :now="now"
            :desktop="desktop"
            :on-refresh="onRefresh"
            :on-restart-current="onRestartCurrent"
            :on-stop-current="onStopCurrent"
            :on-stop-instance="onStopInstance"
            :on-open-instance-url="onOpenInstanceUrl"
        />
    </div>
</template>
