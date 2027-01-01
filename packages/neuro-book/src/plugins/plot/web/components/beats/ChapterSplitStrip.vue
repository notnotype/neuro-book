<script setup lang="ts">
/** 纸卡里标题下面那块说明（同名 .md）：没拆成时说出了什么事、粗纲动没动；还没接模型时说现在能做什么。 */
import {computed, inject} from "vue";

import {isNoModel} from "../../beats/chapter-split";
import {SPLIT_PLACE} from "../../beats/split-place";
import {splitFailureWords} from "../../beats/split-words";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitStrip"});

const props = defineProps<{
    code: string;
    /** 眼前就是粗纲：不给“回到粗纲修改”与卡片内重试（底栏本身就是拆出/更新节拍）。 */
    onDraft: boolean;
    /** 这里没有节拍可记（粗纲单独摆着）：不给“自己记节拍”。 */
    noteless?: boolean;
    /** 只读或断线时停用“再试一次”。 */
    retryDisabled?: boolean;
}>();
const emit = defineEmits<{back: []; retry: []; note: []; /** 去服务商页接模型、换密钥；要改的是“拆节拍”设置时不发，直接打开那一处。 */ models: []; /** 收起这次失败说明。 */ dismiss: []}>();

const text = usePlotText();
const place = inject(SPLIT_PLACE, null);
const choices = computed(() => place?.choices());
const noModel = computed(() => isNoModel(props.code));
const words = computed(() => (noModel.value ? {title: text("cheat.split.noModelTitle"), detail: text("cheat.split.noModelDetail"), settings: "models" as const} : splitFailureWords(props.code, text, choices.value)));
function toSettings(): void {
    if (words.value.settings === "split" && place !== null) place.open();
    else if (words.value.settings === "role" && place !== null) place.openRole();
    else emit("models");
}
</script>

<template>
    <div class="css cp-scope" :data-kind="noModel ? 'no-model' : 'failed'" :role="noModel ? 'status' : 'alert'" data-cheat-split-strip>
        <span class="css-icon" :class="noModel ? 'i-lucide-plug' : 'i-lucide-circle-alert'" aria-hidden="true" />
        <p class="css-words"><b>{{ words.title }}</b><span>{{ words.detail }}</span></p>
        <button type="button" class="css-close cp-hit nb-ui-focus-ring" :aria-label="text('cheat.split.dismiss')" :title="text('cheat.split.dismiss')" data-cheat-split-dismiss @click="emit('dismiss')"><span class="i-lucide-x" aria-hidden="true" /></button>
        <p v-if="words.settings !== null || !props.onDraft || (noModel && !props.noteless)" class="css-acts">
            <button v-if="words.settings !== null" type="button" class="css-act nb-ui-focus-ring" :data-primary="noModel && props.onDraft ? '' : undefined" data-cheat-split-models @click="toSettings">{{ text("cheat.split.toModels") }}</button>
            <button v-if="noModel && !props.noteless" type="button" class="css-act nb-ui-focus-ring" data-cheat-split-note-self @click="emit('note')">{{ text("cheat.split.noModelNote") }}</button>
            <button v-if="!noModel && !props.onDraft" type="button" class="css-act nb-ui-focus-ring" data-cheat-split-back @click="emit('back')">{{ text("cheat.split.backToDraft") }}</button>
            <button v-if="!noModel && !props.onDraft" type="button" class="css-act nb-ui-focus-ring" :disabled="props.retryDisabled" data-cheat-split-retry @click="emit('retry')">{{ text("cheat.split.retryAgain") }}</button>
        </p>
    </div>
</template>

<style scoped>
.css {
    display: grid;
    padding: 10px 10px 10px 14px;
    border-block: 1px solid var(--cp-line);
    background: color-mix(in srgb, var(--status-danger) 7%, transparent);
    font-size: 12px;
    gap: 8px;
    grid-template-columns: 15px minmax(0, 1fr) auto;
    line-height: 1.5;
}

.css[data-kind="no-model"] {
    background: color-mix(in srgb, var(--bg-subtle) 78%, transparent);
}

.css-icon {
    width: 15px;
    height: 15px;
    margin-top: 2px;
    color: var(--status-danger);
}

.css[data-kind="no-model"] .css-icon {
    color: var(--accent-main);
}

.css-words {
    margin: 0;
    color: var(--text-secondary);
}

.css-words b {
    display: block;
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 600;
}

.css-words span {
    display: block;
    margin-top: 1px;
}

.css-acts {
    display: flex;
    flex-wrap: wrap;
    margin: 0;
    gap: 6px;
    grid-column: 2 / -1;
}

.css-close {
    display: grid;
    width: 22px;
    height: 22px;
    margin: -2px -2px 0 0;
    border-radius: 6px;
    color: var(--text-muted);
    place-items: center;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.css-close:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.css-close > span {
    width: 13px;
    height: 13px;
}

.css-act {
    height: 26px;
    padding: 0 10px;
    border-radius: 7px;
    background: var(--bg-panel);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    color: var(--text-main);
    font-size: 12px;
    font-weight: 500;
    transition: background-color var(--motion-fast);
}

.css-act:hover:not(:disabled) {
    background: color-mix(in srgb, var(--bg-panel) 94%, var(--text-main));
}

.css-act:disabled {
    color: var(--text-muted);
    cursor: default;
    opacity: 0.65;
}

.css-act[data-primary] {
    background: var(--accent-main);
    box-shadow: none;
    color: var(--text-inverse);
}

.css-act[data-primary]:hover {
    background: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
}
</style>
