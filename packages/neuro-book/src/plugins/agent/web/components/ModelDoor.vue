<script setup lang="ts">
/**
 * 还没有模型时聊天区的第一屏（同名 .md，agent/conversation.md 输出 79）：一张图、一句话、一个“接上模型”。按钮只发事件，宿主据此
 * 打开接上模型面板（没有面板服务时回落到设置里的“服务商与模型”）。
 */
import {Button} from "@notnotype/nb-ui/components";

import {useAgentPageText} from "../text";

defineOptions({name: "ModelDoor"});

defineProps<{
    /** 联系人的名字（“星璃就能陪你……”）。 */
    name: string;
}>();
const emit = defineEmits<{(e: "connect"): void}>();
const t = useAgentPageText();
const doorImage = new URL("../assets/model-door.webp", import.meta.url).href;
</script>

<template>
    <div class="model-door" data-model-door>
        <img class="model-door__image" :src="doorImage" alt="" width="112" height="112">
        <h2 class="model-door__title">{{ t("conversation.messages.noModel.title") }}</h2>
        <p class="model-door__body">{{ t("conversation.messages.noModel.body", {name}) }}</p>
        <Button variant="accent" class="model-door__action" data-model-door-connect @click="emit('connect')">{{ t("conversation.messages.noModel.action") }}</Button>
    </div>
</template>

<style scoped>
.model-door {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 0;
    padding: 0 24px 11vh;
    text-align: center;
}
.model-door__image {
    display: block;
    width: 112px;
    height: 112px;
}
:global(html[data-nb-appearance="dark"]) .model-door__image {
    filter: brightness(0.92);
}
.model-door__title {
    margin-top: 16px;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    line-height: 32px;
    color: var(--text-main);
}
.model-door__body {
    margin-top: 8px;
    line-height: 24px;
    color: var(--text-secondary);
    white-space: pre-line;
}
.model-door__action {
    height: 36px;
    margin-top: 24px;
    padding: 0 22px;
}
</style>
