<script setup lang="ts">
import {computed} from "vue";
import type {HostComponentEmits, ToolComponentProps} from "../../registry";
import AgentCodeBlock from "../parts/AgentCodeBlock.vue";
import {argString} from "../../tool-args";
import {fileContentLines} from "../../tool-detail-lines";
import {useAgentText} from "../host";

const props = defineProps<ToolComponentProps>();
// 宿主组件的事件形状（`HostComponentEmits`）；内置的这个组件不发，声明出来免得 `@action` 落成根元素的原生监听。
defineEmits<HostComponentEmits>();


const {t} = useAgentText();

const content = computed(() => fileContentLines(props.call));
const hasImages = computed(() => (props.call.result?.images?.length ?? 0) > 0);
const showCodeBlock = computed(() => props.call.result !== undefined && (!hasImages.value || props.call.result.text.trim() !== ""));
</script>

<template>
    <AgentCodeBlock
        v-if="showCodeBlock && props.call.result"
        :label="argString(props.call, 'path')"
        :lines="content.lines"
        :start-line="content.startLine"
        :truncated="props.call.result.truncated"
    />
    <p v-else-if="!props.call.result && !props.call.error" class="agent-file-content-detail__pending">{{ t("toolDetail.pending") }}</p>
</template>

<style scoped>
.agent-file-content-detail__pending {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}
</style>
