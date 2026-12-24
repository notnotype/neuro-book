<script setup lang="ts">
/** 设置里 Codex 一段的 Lab 夹具：按场景给一份全貌（`codex-samples.ts`），重新检查与刷新过一会儿再交回同一份。 */
import {onBeforeUnmount} from "vue";

import CodexPage from "nbook/plugins/agent/web/components/CodexPage.vue";
import {createCodexStatus} from "nbook/plugins/agent/web/codex-status";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";

import {codexOverviewSample} from "./codex-samples";
import type {CodexSample} from "./codex-samples";

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    sample: CodexSample | "checking";
}>();
const emit = defineEmits<{guide: []}>();

const LATENCY_MS = 600;
let answers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const codex = createCodexStatus({
    prepare: () => new Promise(() => undefined),
    // 头一次马上交回，画面直接是场景说的样子；“正在检查”那一格一直不回。
    overview: () => new Promise((resolve) => {
        const {sample} = props;
        if (sample === "checking") return;
        answers += 1;
        timer = setTimeout(() => resolve({ok: true, value: codexOverviewSample(sample)} as never), answers === 1 ? 0 : LATENCY_MS);
    }),
}, () => undefined);
onBeforeUnmount(() => clearTimeout(timer));

const formatTime = (at: number): string => new Intl.DateTimeFormat("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}).format(at);
</script>

<template>
    <CodexPage :context="context" :settings="settings" :codex="codex" :format-time="formatTime" @guide="emit('guide')" />
</template>
