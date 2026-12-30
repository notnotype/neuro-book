<script setup lang="ts">
import {Badge} from "@notnotype/nb-ui/components";
import {relativeDay, sessionName, taskLabel, workLabel} from "../host/format.js";
import {inlineMarkdownText} from "../host/markdown.js";
import {isPlainClick, sessionHref, swarmHref, workHref} from "../host/routes.js";
import type {OverviewWork, SessionTitle} from "../host/types.js";
import BranchNote from "./BranchNote.vue";
import LeaseChip from "./LeaseChip.vue";
import StatusBar from "./StatusBar.vue";
import StatusChip from "./StatusChip.vue";

defineProps<{
    work: OverviewWork;
    /** 会话标题（首页数据的 `sessionTitles`，t17），“谁在动”写标题加短键。 */
    sessionTitles: Readonly<Record<string, SessionTitle>>;
}>();
const emit = defineEmits<{navigate: [href: string]}>();
function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <article class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-panel)] px-3.5 py-3 nbdev-surface">
        <header class="flex min-w-0 items-start gap-2">
            <StatusChip :status="work.status" />
            <a :href="workHref(work.workId)" class="nbdev-card-title min-w-0 flex-1 hover:underline focus-visible:underline" @click="follow($event, workHref(work.workId))">
                <span class="nbdev-secondary">{{ workLabel(work.workId) }}</span>
                {{ work.title ?? work.workId }}
            </a>
        </header>
        <p class="line-clamp-2" :class="work.goal.value ? 'nbdev-secondary' : 'nbdev-empty'">
            <!-- 只放得下两行：去掉 Markdown 标记（链接的地址、反引号）只留文字（t22）。 -->
            {{ work.goal.value ? inlineMarkdownText(work.goal.value) : "目标：未标" }}
        </p>
        <StatusBar :counts="work.taskCounts" />
        <div class="flex flex-wrap items-center gap-2 nbdev-note">
            <Badge v-if="work.waiting > 0" tone="warning" variant="soft" size="sm" icon-class="i-lucide-message-circle-question">待答 {{ work.waiting }}</Badge>
            <a v-if="work.hasSwarm" :href="swarmHref(work.workId)" class="inline-flex items-center gap-1 nbdev-accent hover:underline focus-visible:underline" @click="follow($event, swarmHref(work.workId))"><span class="i-lucide-network size-3.5" aria-hidden="true" />蜂群</a>
            <span v-if="work.updated.value">最近更新 {{ relativeDay(work.updated.value) }}</span>
            <span class="nbdev-empty" v-else>最近更新：未标</span>
            <span v-if="work.uncommitted">· 有未提交的改动</span>
        </div>
        <BranchNote v-if="work.source === 'branch'" :branch="work.branch" :checkout-key="work.checkoutKey" />
        <div v-if="work.activeLeases.length > 0" class="flex flex-wrap items-center gap-1.5" role="group" aria-label="谁在动">
            <span class="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" aria-hidden="true" />
            <LeaseChip v-for="lease in work.activeLeases" :key="`${lease.sessionKey}/${lease.taskId}`" :href="sessionHref(lease.sessionKey)" @navigate="(href) => emit('navigate', href)" :session="sessionName(lease.sessionKey, lease.label, sessionTitles)" :task="taskLabel(lease.taskId)" :stale="lease.stale" />
        </div>
    </article>
</template>
