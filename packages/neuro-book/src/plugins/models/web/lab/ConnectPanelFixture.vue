<script setup lang="ts">
/**
 * 接上模型面板的 Lab 场景：面板状态是真的（`createConnectPanel`），远程合同用内存替身（`fake-remote.ts`）。场景 id 决定走到哪一页：
 * `pick`、`ask`、`all`、`key`（DeepSeek）、`relay`、`local`、`regional`（Kimi，有地区）、`model`、`models`；`fail-<码>` 停在填密钥页的那种失败。
 * 失败与选模型页是直接把状态写成那样（替身不会真的失败），只给 Lab 看样子用；`-english` 结尾的用英文界面。
 */
import {onBeforeUnmount, onMounted, ref} from "vue";
import type {Ref} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import ConnectPanel from "nbook/plugins/models/web/components/connect/ConnectPanel.vue";
import {createConnectPanel, LOCAL_TARGET, RELAY_TARGET} from "nbook/plugins/models/web/connect/panel-state";
import type {PanelView} from "nbook/plugins/models/web/connect/panel-state";

import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import {createFakeModelsRemote} from "./fake-remote";
import {SAMPLE_ROWS, SAMPLE_SNAPSHOT} from "./sample";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const scene = props.scene.replace(/-english$/u, "").replace(/-narrow$/u, "");
const narrow = props.scene.endsWith("-narrow");
const fake = createFakeModelsRemote({providers: [], roles: SAMPLE_SNAPSHOT.roles.map((role) => ({...role, model: null, status: "unbound"})), catalog: SAMPLE_SNAPSHOT.catalog});
const panel = createConnectPanel({remote: fake.remote, clock: systemClock});
onBeforeUnmount(() => panel.dispose());
const ready = ref(false);
const write = (next: Partial<PanelView>): void => {
    const view = panel.view as Ref<PanelView>;
    view.value = {...view.value, ...next};
};

const RAW: Readonly<Record<string, string>> = {auth: "401 invalid_api_key", quota: "402 Insufficient Balance", network: "ETIMEDOUT", model: "404 model_not_found", busy: "429 Too Many Requests", local: "ECONNREFUSED", address: "404 Not Found: /v1/chat/completions"};
onMounted(async () => {
    await panel.load();
    if (scene === "ask" || scene === "all") panel.go(scene);
    else if (scene === "key") await panel.choose("deepseek");
    else if (scene === "regional") await panel.choose("moonshot");
    else if (scene === "relay") await panel.choose(RELAY_TARGET);
    else if (scene === "local") await panel.choose(LOCAL_TARGET);
    else if (scene.startsWith("fail-")) {
        const failure = scene.slice("fail-".length) as NonNullable<PanelView["failure"]>;
        await panel.choose(failure === "network" ? "openai" : failure === "local" ? LOCAL_TARGET : failure === "model" || failure === "address" ? RELAY_TARGET : "deepseek");
        if (failure === "model") panel.set("modelName", "gpt-6-sol-max");
        if (failure !== "local") panel.set("key", "sk-3f9c0b7e21d84a6f");
        if (failure === "model" || failure === "address") panel.set("url", "https://api.example.com/v1");
        write({failure, raw: RAW[failure] ?? null});
    } else if (scene === "model" || scene === "models") {
        await panel.choose("deepseek");
        const row = SAMPLE_ROWS.deepseek![0]!;
        write({page: scene === "model" ? "pick-model" : "all-models", connected: {provider: "deepseek", row}, chosen: row});
    }
    ready.value = true;
});
</script>

<template>
    <div class="h-full min-h-0 bg-[var(--bg-sidebar)]" :style="narrow ? {width: '320px'} : {maxWidth: '380px'}">
        <ConnectPanel v-if="ready" :panel="panel" @leave="record('leave', {})" />
    </div>
</template>
