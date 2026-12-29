<script setup lang="ts">
/** 设置里外部引擎管理分区（Codex / Antigravity）的 Lab 夹具：按场景给一份全貌（`codex-samples.ts`），重新检查与刷新过一会儿再交回同一份。 */
import {onBeforeUnmount} from "vue";

import type {ExternalRuntime} from "nbook/plugins/agent/shared/external-chats";
import CodexPage from "nbook/plugins/agent/web/components/CodexPage.vue";
import {createCodexStatus} from "nbook/plugins/agent/web/codex-status";
import {createModelPicks} from "nbook/plugins/agent/web/model-picks";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";

import {codexOverviewSample, sampleMoment} from "./codex-samples";
import type {CodexSample} from "./codex-samples";

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    sample: CodexSample | "checking";
    runtime?: ExternalRuntime;
}>(), {
    runtime: "codex",
});
const emit = defineEmits<{guide: []}>();

const picks = createModelPicks(async () => null, () => undefined);
picks.star(props.runtime === "antigravity" ? "external:antigravity/gemini-4-neon" : "external:codex/gpt-6-luna", true);

const LATENCY_MS = 600;
let answers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const codex = createCodexStatus({
    prepare: () => new Promise(() => undefined),
    login: async () => ({ok: true, value: {ok: true}}) as never,
    // 头一次马上交回，画面直接是场景说的样子；“正在检查”那一格一直不回。
    overview: () => new Promise((resolve) => {
        const {sample} = props;
        if (sample === "checking") return;
        answers += 1;
        timer = setTimeout(() => resolve({ok: true, value: codexOverviewSample(sample)} as never), answers === 1 ? 0 : LATENCY_MS);
    }),
}, () => undefined, props.runtime);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
    <CodexPage :context="context" :settings="settings" :codex="codex" :picks="picks" :runtime="runtime" :format-time="sampleMoment" @guide="emit('guide')" />
</template>
