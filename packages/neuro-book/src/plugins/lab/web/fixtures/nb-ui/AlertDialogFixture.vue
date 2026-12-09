<script setup lang="ts">
import {AlertDialog, Button} from "@notnotype/nb-ui/components";

import LabFixtureControls from "../../LabFixtureControls.vue";
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";

const props = defineProps<LabFixtureProps>();
// 关闭由组件自己发 `update:open`，model 层回写；重新打开靠控制区的按钮。
const subject = useLabSubject<typeof AlertDialog>(() => props.input, ["confirm", "cancel", "alternate", "closed"]);

let attempts = 0;
/**
 * 等结果的场景：停一会儿让“进行中”看得见；`run-fails` 第一次交回失败原因、再点一次才成功（AlertDialog.md 的 `run`）。
 * 只给需要的场景：没给 `run` 时点确认就关。
 */
async function run(): Promise<string | null> {
    attempts += 1;
    await new Promise((resolve) => setTimeout(resolve, 900));
    return props.scene === "run-fails" && attempts % 2 === 1 ? "回收站满了，先清空再删。" : null;
}
const waits = (): boolean => props.scene === "run" || props.scene === "run-fails";
</script>

<template>
    <AlertDialog v-bind="subject.bindings.value" :run="waits() ? run : undefined" />
    <LabFixtureControls>
        <Button size="sm" variant="secondary" @click="subject.write('model', 'open', true)">打开确认框</Button>
    </LabFixtureControls>
</template>
