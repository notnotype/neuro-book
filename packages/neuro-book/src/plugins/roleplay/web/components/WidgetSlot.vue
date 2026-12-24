<script setup lang="ts">
import {useText} from "@notnotype/nb-ui/text-port";
import {onErrorCaptured, ref} from "vue";

import type {StageWidgetContext} from "../../shared/points";
import type {StageWidget} from "../widgets";
import {useRoleplayText} from "../text";

/** 插件贡献的一块界面（同名 .md）。 */
defineProps<{widget: StageWidget; context: StageWidgetContext}>();
const emit = defineEmits<{(e: "broken", error: unknown): void}>();

const text = useRoleplayText();
const port = useText();
const broken = ref(false);
/** 插件的组件出错只收起它自己这一块。 */
onErrorCaptured((error) => {
    broken.value = true;
    emit("broken", error);
    return false;
});
</script>

<template>
    <section class="rp-widget" :aria-label="port.t(widget.title)" :data-rp-widget="widget.id">
        <p v-if="broken" class="rp-widget__broken" role="status">{{ text("widgets.broken", {title: port.t(widget.title)}) }}</p>
        <component :is="widget.component" v-else :context="context" />
    </section>
</template>

<style scoped>
.rp-widget {
    min-width: 0;
    font-size: var(--text-sm);
}

.rp-widget__broken {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
</style>
