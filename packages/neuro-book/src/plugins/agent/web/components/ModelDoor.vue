<script setup lang="ts">
/**
 * 还没有模型时聊天区的第一屏（同名 .md，agent/conversation.md 输出 79）：一张图、一句话、一个“接上模型”。按钮只发事件，宿主据此
 * 打开接上模型面板（没有面板服务时回落到设置里的“服务商与模型”）。
 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {useAgentPageText} from "../text";

defineOptions({name: "ModelDoor"});

const props = defineProps<{
    /** 联系人的名字（“星璃就能陪你……”）；没有联系人时为空串，写“AI”。 */
    name: string;
    /** 别的 bot 的头像（conversation.md 输出 79）；星璃与没有头像的为 null，画星璃的立绘。 */
    avatar?: string | null;
}>();
const emit = defineEmits<{(e: "connect"): void}>();
const t = useAgentPageText();
const doorImage = new URL("../assets/model-door.webp", import.meta.url).href;
const image = computed(() => props.avatar ?? doorImage);
const shownName = computed(() => (props.name === "" ? "AI" : props.name));
</script>

<template>
    <div class="model-door" data-model-door>
        <img class="model-door__image" :class="{'model-door__image--avatar': props.avatar != null}" :src="image" alt="" width="112" height="112">
        <h2 class="model-door__title">{{ t("conversation.messages.noModel.title") }}</h2>
        <p class="model-door__body">{{ t("conversation.messages.noModel.body", {name: shownName}) }}</p>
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
/* 头像是方图：裁成圆，与联系人列表里的头像同一形状。 */
.model-door__image--avatar {
    border-radius: 50%;
    object-fit: cover;
}
/* 选择器整个写在 `:global()` 里：`:global(a) .b` 在 scoped 样式里会被编译成只剩 `a`，滤镜就落到整个页面上。 */
:global(html[data-nb-appearance="dark"] .model-door__image) {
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
/* 定稿的浅底强调按钮：accent 变体是透明底的文字按钮，这里铺强调色浅底、字加粗，悬停加深一档。 */
.model-door .model-door__action {
    background: var(--accent-bg);
    font-weight: 600;
}
.model-door .model-door__action:hover {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}
</style>
