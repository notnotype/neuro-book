<script setup lang="ts">
/** “动手前先问”页的夹具：配置在内存里，档位、几类事与规则都真的写进去，能在 Lab 里点着试。 */
import {onBeforeUnmount} from "vue";

import PermissionRulesPage from "nbook/plugins/agent/web/components/PermissionRulesPage.vue";
import type {Rule} from "nbook/plugins/agent/shared/permissions";
import {agentSettings} from "nbook/plugins/agent/shared/settings";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";

import {type LabSceneInput, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<{scene: string; input?: LabSceneInput}>();
const page = (props.input?.props ?? {}) as {rules?: Rule[]; projectRules?: Rule[] | "invalid" | "unavailable"; hasBots?: boolean; initialEdit?: number | "new"};
const record = useLabEventSink();
const {approvalMode, modeWriteAction, permissionRules} = agentSettings.settings;

/** 场景 → 新对话的档位；没写的是缺省的“每次先问”。 */
const MODES: Readonly<Record<string, string>> = {rules: "allow-writes", auto: "auto", yolo: "yolo", project: "allow-writes"};
const english = props.scene.endsWith("english");
const values = {...(MODES[props.scene] === undefined ? {} : {[approvalMode.key]: MODES[props.scene]}), ...(page.rules === undefined ? {} : {[permissionRules.key]: page.rules})};
const {host, settings, context} = createSettingsPageScene({
    plugin: "nbook.agent",
    settings: [approvalMode, permissionRules, modeWriteAction],
    layer: props.scene === "project" ? "project" : "user",
    user: {values, ...(props.scene === "readonly" ? {invalid: "第 3 行：缺少逗号"} : {})},
    ...(page.projectRules === undefined ? {} : {project: {}, projectTitle: english ? "Rainy Night" : "雨夜"}),
    locale: english ? "en-US" : "zh-CN",
    onWriteFailure: (subject, failure) => record("reportWriteFailure", {subject, ...failure}),
});
onBeforeUnmount(() => host.dispose());
</script>

<template>
    <div class="permission-rules-fixture">
        <PermissionRulesPage
            :context="context"
            :settings="settings"
            :rules="settings.get(permissionRules)"
            :project-rules="page.projectRules ?? null"
            :has-bots="page.hasBots ?? false"
            :initial-edit="page.initialEdit ?? null"
            data-lab-subject
            @change="(rules: Rule[]) => settings.update(permissionRules, rules)"
            @open-bots="record('open-bots', null)"
        />
    </div>
</template>

<style scoped>
/* 同设置窗口的内容栏：页面里的容器查询按它的宽度算。 */
.permission-rules-fixture {
    width: 100%;
    container-type: inline-size;
}
</style>
