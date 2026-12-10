<script setup lang="ts">
import {Button, EmptyState} from "@notnotype/nb-ui/components";
import {RouterLink} from "vue-router";

import {useNovelsText} from "../text";

const t = useNovelsText();
</script>

<template>
    <section class="not-found-page" data-not-found>
        <EmptyState
            title="页面不存在"
            description="你访问的地址没有对应页面，或内容已不可见。"
        >
            <template #action>
                <Button :as="RouterLink" to="/" variant="primary">{{ t("brand.home") }}</Button>
            </template>
        </EmptyState>
    </section>
</template>

<style scoped>
.not-found-page {
    padding: 48px 20px;
}
</style>
