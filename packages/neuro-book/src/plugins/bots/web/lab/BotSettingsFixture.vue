<script setup lang="ts">
/**
 * “Bot”页的夹具：按场景建页面模型（samples.ts），卸载时 dispose；改名、换头像、恢复都能在 Lab 里点。以 `project` 开头的场景是绑定作品的窗口，
 * 多一组人设与记忆（Lab 里没有编辑器与资源管理器，两个按钮只在控制台记一行）；其余场景是书房窗口，没有这一组。
 */
import {onBeforeUnmount} from "vue";

import {loadAvatarSource} from "nbook/plugins/bots/web/avatar-image";
import BotSettingsPage from "nbook/plugins/bots/web/components/BotSettingsPage.vue";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";

import LabApprovalControl from "./LabApprovalControl.vue";
import {sampleAvatar, sampleMemory, sampleModel} from "./samples";

const props = defineProps<{scene: string; input?: LabSceneInput}>();
const model = sampleModel(props.scene, LabApprovalControl);
const memory = props.scene.startsWith("project") ? sampleMemory : undefined;
onBeforeUnmount(() => model.dispose());
</script>

<template>
    <div class="bot-settings-fixture" :class="{'is-narrow': scene.startsWith('narrow')}" data-lab-subject>
        <BotSettingsPage :model="model" :avatar-source="sampleAvatar" :report-write-failure="() => undefined" :load-image="loadAvatarSource" :memory="memory" />
    </div>
</template>

<style scoped>
/* 宽度同设置窗口的内容区；视口更窄（390）时跟着视口收。 */
.bot-settings-fixture {
    width: 760px;
    max-width: 100%;
    height: 100%;
    min-height: 560px;
    box-sizing: border-box;
    padding: 16px;
    background: var(--surface-panel, var(--surface-base));
}

.bot-settings-fixture.is-narrow {
    width: 480px;
}
</style>
