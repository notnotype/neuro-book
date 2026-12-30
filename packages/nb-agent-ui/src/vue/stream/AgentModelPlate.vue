<script setup lang="ts">
/** 消息头里的模型铭牌（同名 .md）：左格是服务商图标与模型名，右格是思考档的星标与档名。常驻，只写事实，不可点。 */
import {computed} from "vue";

import {THINKING_LEVEL_KEYS} from "../../composer-actions";
import {modelFaceOf} from "../../model-face";
import type {ComposerView} from "../../types";
import AgentIcon from "../composer/AgentIcon.vue";
import AgentThinkingMark from "../composer/AgentThinkingMark.vue";
import {useAgentText} from "../host";

defineOptions({name: "AgentModelPlate"});

const props = withDefaults(defineProps<{
    /** 这条回复记下的模型引用。 */
    model: string;
    /** 这条回复实际用的思考档；没记（旧会话、外部 Agent、不支持思考的模型）时没有右格。 */
    effort?: string | null;
    composer: ComposerView;
}>(), {effort: null});

const {t} = useAgentText();
const face = computed(() => modelFaceOf(props.model, props.composer));
const level = computed(() => {
    if (props.effort === null) return null;
    const key = THINKING_LEVEL_KEYS[props.effort];
    return key === undefined ? props.effort : t(key);
});
const title = computed(() => (level.value === null ? props.model : t("turn.modelPlate", {model: props.model, level: level.value})));
</script>

<template>
    <span class="acv-plate" :title="title" data-model-plate>
        <AgentIcon v-if="face.icon !== null" :icon="face.icon" :size="12" />
        <span class="acv-plate__name" data-model-plate-name>{{ face.label }}</span>
        <template v-if="level !== null">
            <span class="acv-plate__sep" aria-hidden="true" />
            <span class="acv-plate__level" data-model-plate-level><AgentThinkingMark :level="props.effort!" :sky-style="props.composer.thinkingStyle ?? 'armillary'" :size="13" />{{ level }}</span>
        </template>
    </span>
</template>

<style scoped>
.acv-plate {
    display: inline-flex;
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    height: 21px;
    align-items: center;
    gap: 5px;
    padding: 0 6px 0 5px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--border-color) 88%, transparent);
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--bg-subtle) 58%, var(--panel-surface));
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 1.4;
    white-space: nowrap;
}

/* 名字写全；只有名字本身比整行还长时才省略。 */
.acv-plate__name {
    min-width: 0;
    overflow: hidden;
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
}

.acv-plate__sep {
    flex: none;
    width: 1px;
    height: 10px;
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.acv-plate__level {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 3px;
    color: var(--text-secondary);
}
</style>
