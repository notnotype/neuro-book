<script setup lang="ts">
/** 页面按需加载期间顶上的细进度条。很快完成的换页看不见它（淡入有延迟）。 */
import {Progress} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, shallowRef} from "vue";
import {useRouter} from "vue-router";

import {useNovelsText} from "../text";

const router = useRouter();
const t = useNovelsText();
const pending = shallowRef(false);

const stop = [
    router.beforeEach(() => {
        pending.value = true;
    }),
    router.afterEach(() => {
        pending.value = false;
    }),
    router.onError(() => {
        pending.value = false;
    }),
];
onBeforeUnmount(() => stop.forEach((remove) => remove()));
</script>

<template>
    <div v-if="pending" class="novels-progress" data-novels-progress>
        <!-- 下载进度拿不到，固定画到一段长度。 -->
        <Progress :model-value="70" size="sm" :aria-label="t('common.loading')" />
    </div>
</template>

<style scoped>
.novels-progress {
    position: fixed;
    inset: 0 0 auto;
    z-index: 20;
    animation: novels-progress-in var(--motion-fast) linear var(--motion-base) both;
}

@keyframes novels-progress-in {
    from {
        opacity: 0;
    }
}
</style>
