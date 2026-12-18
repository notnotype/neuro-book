<script setup lang="ts">
/**
 * 顶栏的状态槽（同名 .md）：状态点、最要紧的一条提示；点开看全部提示与各项状态。槽的宽度固定，提示出现与消失时顶栏和
 * 页面都不移动。
 */
import {Button, Popover} from "@notnotype/nb-ui/components";
import {computed} from "vue";

export type StatusLine = {label: string; text: string; ok: boolean};
export type ShellNotice = {key: string; tone: "info" | "warning" | "danger"; icon: string; text: string; dismiss?: () => void; action?: {label: string; run: () => void}};

const props = defineProps<{
    lines: readonly StatusLine[];
    notices: readonly ShellNotice[];
}>();

const RANK: Record<ShellNotice["tone"], number> = {danger: 0, warning: 1, info: 2};
const TONE_TEXT: Record<ShellNotice["tone"], string> = {danger: "text-[var(--status-danger)]", warning: "text-[var(--status-warning)]", info: "text-[var(--status-info)]"};
const sorted = computed(() => [...props.notices].sort((left, right) => RANK[left.tone] - RANK[right.tone]));
const top = computed(() => sorted.value[0] ?? null);
const problem = computed(() => props.lines.find((line) => !line.ok) ?? null);
/** 槽里写的那一句：有提示写最要紧的提示，没有提示但某项状态不正常写那一项。 */
const headline = computed(() => top.value?.text ?? (problem.value ? `${problem.value.label}${problem.value.text}` : ""));
const dot = computed(() => {
    if (top.value?.tone === "danger") return "bg-[var(--status-danger)]";
    if (top.value?.tone === "warning" || problem.value) return "bg-[var(--status-warning)]";
    return top.value ? "bg-[var(--status-info)]" : "bg-[var(--status-success)]";
});
const label = computed(() => `状态：${headline.value || "正常"}${sorted.value.length > 1 ? `（共 ${sorted.value.length} 条提示）` : ""}`);
</script>

<template>
    <div class="shell-status flex w-12 shrink-0 justify-end xl:w-72" data-shell="status">
        <!-- 两个播报区一直挂着：出错立即播报，其余等当前朗读完。 -->
        <span class="sr-only" role="alert">{{ top?.tone === "danger" ? top.text : "" }}</span>
        <span class="sr-only" role="status">{{ top !== null && top.tone !== "danger" ? top.text : "" }}</span>
        <Popover side="bottom" align="end" content-class="w-[min(28rem,92vw)] max-h-[70vh] overflow-y-auto">
            <template #trigger>
                <button type="button" class="nbdev-status nbdev-hit flex min-h-6 min-w-6 max-w-full items-center justify-end gap-1.5 rounded-[var(--radius-control)] px-1.5 py-1" :aria-label="label">
                    <span class="size-2 shrink-0 rounded-full" :class="dot" aria-hidden="true" />
                    <span v-if="headline !== ''" class="min-w-0 truncate max-xl:hidden" :class="top?.tone === 'danger' ? 'nbdev-danger' : top?.tone === 'info' ? '' : 'nbdev-warn'">{{ headline }}</span>
                    <span v-if="sorted.length > 1" class="shrink-0 tabular-nums nbdev-secondary">+{{ sorted.length - 1 }}</span>
                </button>
            </template>
            <ul v-if="sorted.length > 0" class="mb-2 flex flex-col gap-3 border-b border-[var(--divider)] pb-2 nbdev-small">
                <li v-for="notice in sorted" :key="notice.key" class="flex items-start gap-2" :data-shell-notice="notice.key">
                    <span class="mt-0.5 size-3.5 shrink-0" :class="[notice.icon, TONE_TEXT[notice.tone]]" aria-hidden="true" />
                    <div class="flex min-w-0 flex-1 flex-col items-start gap-1">
                        <p class="min-w-0 break-words">{{ notice.text }}</p>
                        <div v-if="notice.action || notice.dismiss" class="flex flex-wrap gap-2">
                            <Button v-if="notice.action" size="sm" variant="secondary" icon-class="i-lucide-copy" @click="notice.action.run">{{ notice.action.label }}</Button>
                            <Button v-if="notice.dismiss" size="sm" variant="ghost" @click="notice.dismiss">知道了</Button>
                        </div>
                    </div>
                </li>
            </ul>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 nbdev-small">
                <template v-for="line in lines" :key="line.label">
                    <dt class="nbdev-secondary">{{ line.label }}</dt>
                    <dd :class="{'nbdev-warn': !line.ok}">{{ line.text }}</dd>
                </template>
            </dl>
        </Popover>
    </div>
</template>
