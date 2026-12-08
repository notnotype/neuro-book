<script setup lang="ts">
/**
 * “会发送什么”的说明（同名 .md；docs/specs/telemetry/client.md 输出 3、13）：向导那一步的“会发送什么”与设置页“隐私”的“查看完整说明”
 * 打开的是这同一份，文字只在这里一处。受控：开合经 `v-model:open`。
 */
import {Button, ModalDialog} from "@notnotype/nb-ui/components";

import {useTelemetryText} from "../text";

const open = defineModel<boolean>("open", {required: true});

const text = useTelemetryText();
const SUMMARY = ["basic", "heartbeat", "usage", "never", "server"] as const;
</script>

<template>
    <!-- 挡页面：只看，只读一段说明；首次启动向导（本身挡页面）里也会打开它，浮动窗口落在模态之下用不了 -->
    <ModalDialog v-model:open="open" size="md" :width="560" :title="text('notice.full.title')" data-telemetry-details-dialog>
        <div class="telemetry-details">
            <p v-for="line in SUMMARY" :key="line">{{ text(`notice.full.summary.${line}`) }}</p>
        </div>
        <template #footer>
            <Button variant="primary" @click="open = false">{{ text("notice.full.close") }}</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.telemetry-details {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-main);
    text-align: left;
}

.telemetry-details p {
    margin: 0;
}
</style>
