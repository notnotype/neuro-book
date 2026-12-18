<script setup lang="ts">
/**
 * 三种页面与三个视图顶上的世界状态槽（docs/specs/canon/author-ui.md 输出 27、28）：世界已断开（带“重试”）、世界只读（写原因）。
 * 受控：原因由宿主按读取层算好（`writable.ts`）。
 *
 * 槽一直占着固定高度，没有要说的就空着：断开与只读出现、消失时下面的内容不移动。说明只有一行，放不下时省略，全文在
 * `title` 里。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    disconnected?: boolean;
    /** 世界只读的原因；可以写时为空。 */
    readOnly?: string;
}>(), {disconnected: false, readOnly: ""});

const emit = defineEmits<{(event: "retry"): void}>();

const text = useCanonText();
const active = computed(() => props.disconnected || props.readOnly !== "");
const full = computed(() => [props.disconnected ? text("world.disconnected") : "", props.readOnly].filter((part) => part !== "").join(" "));
</script>

<template>
    <div
        class="flex h-7 w-full min-w-0 shrink-0 items-center gap-2 rounded-[var(--radius-control)] px-2 text-[length:var(--text-xs)]"
        :class="active ? 'bg-[var(--status-warning-bg)]' : ''"
        data-world-status
    >
        <span v-if="active" class="i-lucide-alert-triangle size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
        <!-- 播报区一直挂着，读屏才念得到后来出现的文字（输出 30）。 -->
        <span role="status" class="flex min-w-0 flex-1 gap-3 text-[var(--text-main)]" :title="full || undefined">
            <span v-if="props.disconnected" class="shrink-0">{{ text("world.disconnected") }}</span>
            <span v-if="props.readOnly !== ''" class="min-w-0 truncate" data-read-only>{{ props.readOnly }}</span>
        </span>
        <Button v-if="props.disconnected" variant="primary" size="sm" class="shrink-0" @click="emit('retry')">{{ text("world.retry") }}</Button>
    </div>
</template>
