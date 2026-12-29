<script setup lang="ts">
/**
 * 顶栏的状态槽（同名 .md）：默认槽宽固定并显示最要紧的一条提示；`compact` 模式收成单个图标按钮，
 * 把待处理通知、“代码已更新”与状态详情合并进同一气泡（左轨、窄屏顶栏）；
 * `alert` 模式只在有告警或状态不正常时出现一枚带短句的胶囊（主浮岛岛头），正常时不渲染、不占位。
 */
import {Button, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import type {LabPoolMeta} from "../host/types.js";

export type StatusLine = {label: string; text: string; ok: boolean; short?: string};
export type ShellNotice = {key: string; tone: "info" | "warning" | "danger"; icon: string; text: string; short?: string; dismiss?: () => void; action?: {label: string; run: () => void}};

const props = withDefaults(defineProps<{
    lines: readonly StatusLine[];
    notices: readonly ShellNotice[];
    compact?: boolean;
    alert?: boolean;
    /** 气泡朝哪边开；左轨贴着屏幕左缘，要朝右。 */
    side?: "bottom" | "right";
    /** 同屏挂两份时只让一份播报，否则读屏把同一条提示读两遍。 */
    announce?: boolean;
    attention?: number;
    suppressTooltip?: boolean;
    labPool?: LabPoolMeta | null;
    labSleeping?: boolean;
}>(), {compact: false, alert: false, side: "bottom", announce: true, attention: 0, suppressTooltip: false, labPool: null, labSleeping: false});

const emit = defineEmits<{navigate: [href: string]; "sleep-lab": []}>();

const open = ref(false);
const RANK: Record<ShellNotice["tone"], number> = {danger: 0, warning: 1, info: 2};
const TONE_TEXT: Record<ShellNotice["tone"], string> = {danger: "text-[var(--status-danger)]", warning: "text-[var(--status-warning)]", info: "text-[var(--status-info)]"};
const sorted = computed(() => [...props.notices].sort((left, right) => RANK[left.tone] - RANK[right.tone]));
const top = computed(() => sorted.value[0] ?? null);
const problem = computed(() => props.lines.find((line) => !line.ok) ?? null);
/** 槽里写的那一句：有提示写最要紧的提示，没有提示但某项状态不正常写那一项。 */
const headline = computed(() => top.value?.text ?? (problem.value ? `${problem.value.label}${problem.value.text}` : ""));
const dot = computed(() => {
    if (top.value?.tone === "danger") return "bg-[var(--status-danger)]";
    if (top.value?.tone === "warning" || problem.value || (props.compact && props.attention > 0)) return "bg-[var(--status-warning)]";
    return top.value ? "bg-[var(--status-info)]" : "bg-[var(--status-success)]";
});
/** 紧凑图标上只在有提示、待处理通知或状态异常时挂右上角状态点，常态保持干净。 */
const compactDot = computed(() => {
    if (top.value?.tone === "danger") return "bg-[var(--status-danger)]";
    if (top.value?.tone === "warning" || problem.value || props.attention > 0) return "bg-[var(--status-warning)]";
    if (top.value) return "bg-[var(--status-info)]";
    return null;
});
/** 告警胶囊的短句：危险或警告提示优先，其次不正常的状态项；都没有就是 null，胶囊不出现。 */
const brief = computed(() => {
    const urgent = top.value && top.value.tone !== "info" ? top.value : null;
    if (urgent) return urgent.short ?? urgent.text;
    return problem.value ? problem.value.short ?? `${problem.value.label}不正常` : null;
});
const label = computed(() => {
    if (props.alert) {
        const parts = [brief.value ?? "正常", headline.value];
        if (sorted.value.length > 1) parts.push(`共 ${sorted.value.length} 条提示`);
        return `状态：${parts.join("；")}`;
    }
    if (props.compact) {
        const parts: string[] = [];
        if (props.attention > 0) parts.push(`${props.attention} 条待处理通知`);
        if (headline.value !== "") parts.push(headline.value);
        if (sorted.value.length > 1) parts.push(`共 ${sorted.value.length} 条提示`);
        return parts.length > 0 ? `通知与状态：${parts.join("；")}` : "通知与状态：正常";
    }
    return `状态：${headline.value || "正常"}${sorted.value.length > 1 ? `（共 ${sorted.value.length} 条提示）` : ""}`;
});
function formatPort(url: string | null): string {
    if (!url) return "";
    try {
        const port = new URL(url).port;
        return port ? ` :${port}` : "";
    } catch {
        return "";
    }
}

const labPoolSummary = computed(() => {
    const pool = props.labPool;
    if (!pool) return null;
    const managedText = pool.managed.length === 0
        ? "已休眠"
        : pool.managed
            .map((run) => `${run.checkoutKey}${formatPort(run.url)}${run.lightMode ? " 轻模式" : ""}${run.state === "starting" ? " 启动中" : ""}`)
            .join("、");
    const memText = pool.availableMiB === null ? null : `内存余量 ${(pool.availableMiB / 1024).toFixed(1)} GiB`;
    return {
        activeCount: pool.managed.length,
        managedText,
        memText,
    };
});

function goNotify(): void {
    open.value = false;
    emit("navigate", "/live/sessions?view=notify");
}
</script>

<template>
    <div v-if="!alert || brief !== null || open" :class="compact || alert ? 'inline-flex shrink-0 items-center' : 'shell-status flex w-12 shrink-0 justify-end xl:w-72'" data-shell="status">
        <!-- 两个播报区一直挂着：出错立即播报，其余等当前朗读完。 -->
        <template v-if="announce">
            <span class="sr-only" role="alert">{{ top?.tone === "danger" ? top.text : "" }}</span>
            <span class="sr-only" role="status">{{ top !== null && top.tone !== "danger" ? top.text : "" }}</span>
        </template>
        <Popover v-model:open="open" :side="side" align="end" content-class="relative w-[min(28rem,92vw)] max-h-[70vh] overflow-y-auto">
            <template #trigger>
                <button v-if="alert" type="button" class="status-pill nbdev-hit" :aria-label="label">
                    <span class="size-2 shrink-0 rounded-full" :class="dot" aria-hidden="true" />
                    <span class="status-pill-text" :class="top?.tone === 'danger' ? 'nbdev-danger' : 'nbdev-warn'">{{ brief ?? "已恢复" }}</span>
                    <span class="status-pill-icon i-lucide-triangle-alert size-3.5 shrink-0" aria-hidden="true" />
                </button>
                <Tooltip v-else-if="compact" :text="label" :disabled="open || suppressTooltip">
                    <IconButton size="sm" icon-class="i-lucide-bell" :aria-label="label" class="relative">
                        <span v-if="compactDot" class="pointer-events-none absolute right-1 top-1 size-2 rounded-full ring-2 ring-[var(--toolbar-surface,var(--bg-main))]" :class="compactDot" aria-hidden="true" />
                    </IconButton>
                </Tooltip>
                <button v-else type="button" class="nbdev-status nbdev-hit flex min-h-6 min-w-6 max-w-full items-center justify-end gap-1.5 rounded-[var(--radius-control)] px-1.5 py-1" :aria-label="label">
                    <span class="size-2 shrink-0 rounded-full" :class="dot" aria-hidden="true" />
                    <span v-if="headline !== ''" class="min-w-0 truncate max-xl:hidden" :class="top?.tone === 'danger' ? 'nbdev-danger' : top?.tone === 'info' ? '' : 'nbdev-warn'">{{ headline }}</span>
                    <span v-if="sorted.length > 1" class="shrink-0 tabular-nums nbdev-secondary">+{{ sorted.length - 1 }}</span>
                </button>
            </template>
            <div v-if="(compact || alert) && attention > 0" class="mb-2 flex items-center justify-between gap-2 border-b border-[var(--divider)] pb-2 nbdev-small">
                <span class="nbdev-warn flex items-center gap-1.5 font-medium"><span class="i-lucide-bell size-3.5 shrink-0" aria-hidden="true" />{{ attention }} 条通知待处理</span>
                <Button size="sm" variant="secondary" @click="goNotify">去会话页</Button>
            </div>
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
            <div v-if="labPoolSummary" class="mb-2 flex items-center justify-between gap-2 border-b border-[var(--divider)] pb-2 nbdev-small" data-shell-lab-pool="true">
                <div class="min-w-0 flex-1">
                    <p class="truncate font-medium">真机画布：{{ labPoolSummary.managedText }}</p>
                    <p v-if="labPoolSummary.memText" class="nbdev-secondary tabular-nums">{{ labPoolSummary.memText }}</p>
                </div>
                <Button
                    v-if="labPoolSummary.activeCount > 0"
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-moon"
                    :loading="labSleeping"
                    data-shell-action="lab-sleep"
                    @click="emit('sleep-lab')"
                >
                    立即休眠
                </Button>
            </div>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 nbdev-small">
                <template v-for="line in lines" :key="line.label">
                    <dt class="nbdev-secondary">{{ line.label }}</dt>
                    <dd :class="{'nbdev-warn': !line.ok}">{{ line.text }}</dd>
                </template>
            </dl>
        </Popover>
    </div>
</template>

<style scoped>
.status-pill {
    display: inline-flex;
    height: 28px;
    align-items: center;
    gap: 6px;
    padding: 0 9px;
    border-radius: var(--radius-control);
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.status-pill-text {
    max-width: 16em;
    overflow: hidden;
    text-overflow: ellipsis;
}
.status-pill:hover {
    background: var(--bg-hover);
}
.status-pill-icon {
    display: none;
}
@container nbdev-main (max-width: 920px) {
    .status-pill-text {
        display: none;
    }
    .status-pill-icon {
        display: inline-block;
    }
}
</style>
