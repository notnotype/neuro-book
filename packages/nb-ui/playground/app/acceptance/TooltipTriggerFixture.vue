<script setup lang="ts">
import {ref} from "vue";
import Button from "../../../src/components/controls/Button.vue";
import Popover from "../../../src/components/feedback/Popover.vue";
import Tooltip from "../../../src/components/feedback/Tooltip.vue";
import DropdownMenu from "../../../src/components/popup/DropdownMenu.vue";
import FixtureShell from "./AcceptanceShell.vue";
import type {LabComponentDefinition} from "./definitions";

/**
 * 浮层触发器里直接放 `Tooltip`（e2e/tooltip-trigger.spec.ts）：看点击开合、浮层贴着按钮定位、焦点归还。
 * 两个按钮离窗口边缘都够远，浮层不用翻转。
 */
defineProps<{
    definition: LabComponentDefinition;
    sceneId: string;
}>();

const controls = ref<Record<string, string | boolean>>({});
const open = ref(false);
const picked = ref("");
</script>

<template>
    <FixtureShell v-model:controls="controls" :definition="definition" :scene-id="sceneId">
        <div id="nb-lab-target" class="tooltip-stage">
            <Popover v-model:open="open" align="start">
                <template #trigger>
                    <Tooltip text="颜色">
                        <Button variant="secondary" data-fixture-popover>颜色</Button>
                    </Tooltip>
                </template>
                <div data-fixture-panel>色板</div>
            </Popover>
            <DropdownMenu :items="[{id: 'h2', label: '二级标题'}]" align="start" @select="picked = $event">
                <Tooltip text="段落类型">
                    <Button variant="secondary" data-fixture-menu>正文</Button>
                </Tooltip>
            </DropdownMenu>
            <output data-fixture-picked>{{ picked }}</output>
        </div>
    </FixtureShell>
</template>

<style scoped>
.tooltip-stage {
    display: flex;
    gap: 240px;
    min-height: 320px;
    padding: 80px 120px;
}
</style>
