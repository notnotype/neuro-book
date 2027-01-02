<script setup lang="ts">
/**
 * 多 Bot 快切与 QQ 式双栏独立浮窗的完整宿主 Lab 夹具：
 * 提供 Markdown 显示、提示词编辑器与服务商图标端口，供 `/lab?embed=1&c=BotMultibotShowcase&s=<scene>` 实机交互与 2× 截图验收。
 */
import {computed} from "vue";
import {MarkdownDisplay} from "@notnotype/nb-markdown/display";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {PromptEditor, PromptTextView} from "@notnotype/nb-markdown/prompt";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import BotMultibotShowcase, {type BotMultibotScene, type BotMultibotWorkbenchParts} from "nbook/plugins/agent/web/components/BotMultibotShowcase.vue";
import {type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {nbookMarkdownHost} from "nbook/plugins/markdown/web/host";
import WorkbenchAuxiliaryHeader from "nbook/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue";
import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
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

const workbenchParts: BotMultibotWorkbenchParts = {
    auxiliaryHeader: WorkbenchAuxiliaryHeader,
    panelHead: WorkbenchPanelHead,
};

const SCENES = new Set<BotMultibotScene>(["quick-switch", "quick-switch-320", "rich", "rich-360", "rich-wide", "fault", "qq-float-wide", "qq-float-narrow", "quick-switch-english"]);
const activeScene = computed<BotMultibotScene>(() => {
    const raw = (props.input?.props?.["scene"] as string | undefined) ?? props.scene;
    return SCENES.has(raw as BotMultibotScene) ? (raw as BotMultibotScene) : "quick-switch";
});
</script>

<template>
    <BotMultibotShowcase class="h-full w-full" data-lab-subject :scene="activeScene" :renderers="renderers" :workbench="workbenchParts" />
</template>
