<script setup lang="ts">
/**
 * 完整 Bot 面板整体大画布的 Lab 夹具：提供与主应用一致的 Markdown 显示、提示词编辑器与服务商图标端口，
 * 让 `/lab?embed=1&c=BotPanelShowcase&s=<scene>` 呈现真实交互体验。
 */
import {computed} from "vue";
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {PromptEditor, PromptTextView} from "@notnotype/nb-markdown/prompt";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import BotPanelShowcase, {type BotPanelShowcaseScene} from "nbook/plugins/agent/web/components/BotPanelShowcase.vue";
import {type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {nbookMarkdownHost} from "nbook/plugins/markdown/web/host";
import {providerIcon} from "nbook/ui/provider-icons";

const props = defineProps<LabFixtureProps>();

provideMarkdownHost(nbookMarkdownHost({}));

const icons: NonNullable<AgentViewRenderers["icons"]> = (icon) => (icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null);
const renderers: AgentViewRenderers = {
    icons,
    markdown: MarkdownDisplay,
    promptEditor: PromptEditor,
    promptTextView: PromptTextView,
};

const SCENES = new Set<BotPanelShowcaseScene>(["approval", "approval-third-party", "question", "running", "files", "files-empty", "subchat"]);
const activeScene = computed<BotPanelShowcaseScene>(() => {
    const raw = (props.input?.props?.["scene"] as string | undefined) ?? props.scene;
    return SCENES.has(raw as BotPanelShowcaseScene) ? (raw as BotPanelShowcaseScene) : "approval";
});
</script>

<template>
    <BotPanelShowcase class="h-full w-full" data-lab-subject :scene="activeScene" :renderers="renderers" />
</template>
