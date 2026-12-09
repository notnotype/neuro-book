<script setup lang="ts">
/** 没有内容可画的两种空态：内容来源不支持，或章节不存在。各带一个返回操作，由宿主决定回哪。 */
import {Button, EmptyState} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useReaderText} from "../text";

const props = defineProps<{
    readonly kind: "unsupported" | "missing";
    /** 宿主给的标题与说明；没给时用目录里的默认文字。 */
    readonly title?: string;
    readonly description?: string;
}>();

const emit = defineEmits<{
    (event: "back"): void;
}>();

const {t} = useReaderText();

const texts = computed(() =>
    props.kind === "missing"
        ? {title: props.title ?? t("stage.missing.title"), description: props.description ?? t("stage.missing.description"), action: t("stage.missing.action")}
        : {title: t("stage.unsupported.title"), description: t("stage.unsupported.description"), action: t("stage.unsupported.action")},
);
</script>

<template>
    <div class="nbr-state" :data-reader-state="kind">
        <EmptyState :icon-class="kind === 'missing' ? 'i-lucide-book-x' : 'i-lucide-file-warning'" :title="texts.title" :description="texts.description">
            <template #action>
                <Button variant="secondary" size="md" data-reader-interactive @click="emit('back')">{{ texts.action }}</Button>
            </template>
        </EmptyState>
    </div>
</template>

<style scoped>
.nbr-state {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: var(--space-7);
    box-sizing: border-box;
}
</style>
