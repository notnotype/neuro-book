<script setup lang="ts">
/** 状态栏的注册表是运行期能力，场景数据只给 ctx。 */
import {AgentStatusBar} from "@notnotype/nb-agent-ui/lab";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {labAgentRegistry, provideLabAgentHost} from "./host";

const props = defineProps<LabFixtureProps>();

// 场景 id 含 `-en` 的换英文界面；`narrow` 开头的框宽 280px，`phone` 开头的 390px。
provideLabAgentHost({}, () => props.scene.includes("-en") ? "en-US" : "zh-CN");
const subject = useLabSubject<typeof AgentStatusBar>(() => props.input, []);
const registry = labAgentRegistry();
</script>

<template>
    <div :class="props.scene.startsWith('narrow') ? 'w-[280px]' : props.scene.startsWith('phone') ? 'w-[390px] max-w-full' : 'w-full'">
        <AgentStatusBar data-lab-subject class="w-full" v-bind="subject.bindings.value" :registry="registry" />
    </div>
</template>
