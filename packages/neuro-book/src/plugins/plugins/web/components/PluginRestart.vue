<script setup lang="ts">
/** 有改动等着重启时的一句话与“现在重启”（同名 .md）。请求、确认框与失败归页面。 */
import {Button} from "@notnotype/nb-ui/components";
import {ref} from "vue";

import {usePluginsText} from "../text";

defineProps<{
    /** 等着重启才生效的改动有几处。 */
    count: number;
    /** 服务端能不能自己重启；不能时只有这句话。 */
    available: boolean;
    /** 重启请求在路上。 */
    requesting: boolean;
    /** 请求已被受理，等着断开。 */
    restarting: boolean;
    /** 页面有别的写操作在进行。 */
    blocked: boolean;
}>();

const emit = defineEmits<{(event: "restart"): void}>();

const text = usePluginsText();
const status = ref<HTMLElement | null>(null);

defineExpose({
    /** 按钮停用之后由页面把焦点放到这句话上，键盘用户不回到文档起点。 */
    focusStatus: (): void => status.value?.focus(),
});
</script>

<template>
    <div class="plugin-restart" data-plugins-restart data-plugins-restart-pending>
        <span ref="status" class="plugin-restart__status" role="status" tabindex="-1">{{ restarting ? text("restart.restarting") : text("page.pendingNote", {count}) }}</span>
        <Button
            v-if="available"
            size="sm"
            variant="primary"
            :loading="requesting"
            :disabled="restarting || blocked"
            :data-plugins-restarting="restarting ? '' : undefined"
            data-plugins-restart-now
            @click="emit('restart')"
        >{{ text("restart.now") }}</Button>
    </div>
</template>

<style scoped>
.plugin-restart {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-4);
}

/* 只为接住焦点（tabindex=-1），不是可操作的控件：不画焦点环。 */
.plugin-restart__status {
    min-width: 0;
    outline: none;
    font-size: var(--text-xs);
    line-height: 18px;
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}
</style>
