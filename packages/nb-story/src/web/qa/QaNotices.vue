<script setup lang="ts">
/**
 * 问答页顶栏下的状态行（docs/specs/story/viewer.md 输出 45，同名 .md）：这个对话或这份配置此刻有什么不对。行的高度固定、
 * 一直占着，出现与消失时对话内容不移动。
 */
import {Popover} from "@notnotype/nb-ui/components";
import {computed} from "vue";

export type QaNotice = {
    readonly key: string;
    readonly tone: "warning" | "info";
    readonly text: string;
    readonly link?: {readonly to: string; readonly label: string};
};

const props = defineProps<{
    /** 按要紧程度排好：行里写第一条。 */
    notices: readonly QaNotice[];
}>();

const first = computed(() => props.notices[0] ?? null);
const icon = (tone: QaNotice["tone"]): string => (tone === "warning" ? "i-lucide-alert-triangle text-[var(--status-warning)]" : "i-lucide-info text-[var(--status-info)]");
</script>

<template>
    <div class="qa-notices" :class="first === null ? '' : `is-${first.tone}`" data-qa-notices>
        <!-- 播报区一直挂着；行里放不下的全文与其余几条在气泡里。 -->
        <div class="qa-notices-live" role="status">
            <Popover v-if="first !== null" align="start" content-class="w-[min(420px,92vw)]">
                <template #trigger>
                    <button type="button" class="qa-notices-text" :data-qa-notice="first.key">
                        <span class="size-3.5 shrink-0" :class="icon(first.tone)" aria-hidden="true" />
                        <span class="qa-notices-line">{{ first.text }}</span>
                        <span v-if="notices.length > 1" class="qa-notices-more">另有 {{ notices.length - 1 }} 条</span>
                    </button>
                </template>
                <ul class="qa-notices-list">
                    <li v-for="notice in notices" :key="notice.key">
                        <span class="mt-0.5 size-3.5 shrink-0" :class="icon(notice.tone)" aria-hidden="true" />
                        <span>{{ notice.text }}</span>
                    </li>
                </ul>
            </Popover>
        </div>
        <RouterLink v-if="first?.link" :to="first.link.to" class="qa-notices-link">{{ first.link.label }}</RouterLink>
    </div>
</template>

<style scoped>
.qa-notices { display: flex; flex-shrink: 0; align-items: center; gap: 8px; height: 32px; padding: 0 16px; font-size: var(--text-xs); color: var(--text-main); }
.qa-notices.is-warning { background: var(--status-warning-bg); }
.qa-notices.is-info { background: var(--status-info-bg); }
.qa-notices-live { display: flex; flex: 1; min-width: 0; }
.qa-notices-text { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 24px; border-radius: var(--radius-control); text-align: left; cursor: pointer; }
.qa-notices-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qa-notices-more { flex-shrink: 0; color: var(--text-muted); }
.qa-notices-link { flex-shrink: 0; min-height: 24px; display: inline-flex; align-items: center; color: var(--accent-text); }
.qa-notices-list { display: flex; flex-direction: column; gap: 8px; font-size: var(--text-sm); }
.qa-notices-list li { display: flex; align-items: flex-start; gap: 8px; }
</style>
