<script setup lang="ts">
/**
 * 表单与操作区底下固定的一行状态：本地检查的提示、服务端的失败说明，或“登录已过期”加重新登录。
 * 这一行一直占着位置，出现与消失都不推动下面的内容（UI 规范第 3 节第 4 条）。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {useRoute} from "vue-router";

import {useMarketText} from "../text";
import type {WriteState} from "./use-write";

const props = defineProps<{
    readonly write: WriteState;
    /** 本地检查没通过时的提示；有它时优先于服务端的失败说明。 */
    readonly problem?: string | null;
}>();
const t = useMarketText();
const route = useRoute();
const failureText = computed(() => (props.write.failure.value === null ? "" : t(props.write.failure.value.key, props.write.failure.value.params)));
</script>

<template>
    <div class="market-write-status" role="status" data-write-status>
        <template v-if="write.expired.value">
            <span class="market-write-status__text" data-session-expired>{{ t("console.expired") }}</span>
            <Button variant="subtle" size="sm" data-reauth @click="write.reauth(route.fullPath.split('#')[0] ?? '/')">{{ t("console.reauth") }}</Button>
        </template>
        <span v-else-if="problem" class="market-write-status__text market-write-status__text--problem" data-field-problem>{{ problem }}</span>
        <span v-else-if="failureText !== ''" class="market-write-status__text market-write-status__text--problem" data-write-error>{{ failureText }}</span>
    </div>
</template>

<style scoped>
.market-write-status {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 28px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-write-status__text--problem {
    color: var(--status-danger);
}
</style>
