<script setup lang="ts">
/** 输入框旁“额度”按钮的弹层（同名 .md）：按当前外部引擎（Codex 或 Antigravity）打开时取一次最新的，能再刷新。 */
import {IconButton} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref} from "vue";

import type {CodexOverview, ExternalRuntime} from "../../shared/external-chats";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {useAgentPageText} from "../text";
import CodexUsage from "./CodexUsage.vue";

defineOptions({name: "CodexUsagePopover"});

const props = withDefaults(defineProps<{
    overview: CodexOverview | null;
    loading: boolean;
    formatTime: (at: number) => string;
    runtime?: ExternalRuntime;
    /** 连 NeuroBook 后端都没问到时的错误码；有值且还没有 `overview` 时不再一直画骨架。 */
    unreachable?: string | null;
}>(), {
    runtime: "codex",
    unreachable: null,
});

const emit = defineEmits<{
    refresh: [];
    /** `escape` 时焦点该回输入框；`blur` 时焦点已经在别处。 */
    close: [reason: "escape" | "blur"];
}>();

const text = useAgentPageText();
const title = computed(() => text("externalChats.usage.title", {agent: EXTERNAL_RUNTIME_META[props.runtime].name}));
const root = ref<HTMLElement | null>(null);
onMounted(() => {
    emit("refresh");
    root.value?.focus({preventScroll: true});
});

function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    // 切到别的窗口时弹层留着：那时 relatedTarget 也是空的，靠页面还有没有焦点分辨。
    if (next === null ? document.hasFocus() : next instanceof Node && root.value?.contains(next) === false) emit("close", "blur");
}
</script>

<template>
    <div ref="root" class="codex-usage-popover" role="dialog" tabindex="-1" :aria-label="title" data-codex-usage-popover @keydown.esc.stop.prevent="emit('close', 'escape')" @focusout="onFocusOut">
        <div class="codex-usage-popover__head">
            <span class="codex-usage-popover__title">{{ title }}</span>
            <IconButton size="sm" :icon-class="loading ? 'i-lucide-refresh-cw animate-spin motion-reduce:animate-none' : 'i-lucide-refresh-cw'" :aria-busy="loading" :title="text('externalChats.usage.refresh')" :aria-label="text('externalChats.usage.refresh')" data-codex-usage-refresh @click="emit('refresh')" />
        </div>
        <CodexUsage :overview="overview" :loading="loading" :unreachable="unreachable" :format-time="formatTime" :runtime="runtime" />
    </div>
</template>

<style scoped>
.codex-usage-popover {
    width: min(320px, calc(100vw - 32px));
    padding: var(--space-4) var(--space-6) var(--space-6);
    outline: none;
}

.codex-usage-popover__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-bottom: var(--space-3);
}

.codex-usage-popover__title {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}
</style>
