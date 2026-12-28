<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {relativeTime, taskLabel, workLabel} from "../host/format.js";
import {artifactHref, isPlainClick} from "../host/routes.js";
import type {NotifyJob, RecentSubmittedItem} from "../host/types.js";

/** 首页「最近交过」列表（t29 第 1 批）：写清最近交了什么、会话采纳没有，并提供快捷通知与查看答复入口。契约见同名 .md。 */
const props = withDefaults(defineProps<{
    items: readonly RecentSubmittedItem[];
    jobs?: readonly NotifyJob[];
    notifyPending?: boolean;
}>(), {
    jobs: () => [],
    notifyPending: false,
});

const emit = defineEmits<{
    navigate: [href: string];
    notify: [job: NotifyJob, target: {paneId: string; sessionKey: string}];
    replaced: [job: NotifyJob];
}>();

const INITIAL_LIMIT = 6;
const expanded = ref(false);
const visible = computed(() => (expanded.value ? props.items : props.items.slice(0, INITIAL_LIMIT)));

function keyOf(item: RecentSubmittedItem): string {
    return `${item.workId}/${item.taskId}/${item.artifactId}`;
}

function historyHref(item: RecentSubmittedItem): string {
    return `${artifactHref(item.workId, item.taskId, item.artifactId)}?sheet=history`;
}

function summaryText(item: RecentSubmittedItem): string {
    const last = item.lastAnswer;
    const parts: string[] = [];
    if (last.valueCount > 0) parts.push(`答了 ${last.valueCount} 题`);
    if (last.annotationCount > 0) parts.push(`${last.annotationCount} 条标注`);
    if (last.attachmentCount > 0) parts.push(`${last.attachmentCount} 张图`);
    if (parts.length === 0) {
        parts.push(last.noteExcerpt ? "提交了备注" : "跳过提交");
    }
    const prefix = last.submittedBy === "agent-transcribed" ? "代录 · " : "";
    return `${relativeTime(last.submittedAt)} · ${prefix}${parts.join("、")}`;
}

function detailText(item: RecentSubmittedItem): string {
    const last = item.lastAnswer;
    const chunks = last.items.map((entry) => `${entry.label}：${entry.answer}`);
    if (last.valueCount > last.items.length) chunks.push(`等 ${last.valueCount} 题`);
    if (last.noteExcerpt) chunks.push(`备注：${last.noteExcerpt}`);
    return chunks.join("；");
}

function matchingJob(item: RecentSubmittedItem): NotifyJob | null {
    if (item.adoption !== "waiting") return null;
    return props.jobs.find((job) =>
        job.workId === item.workId
        && job.taskId === item.taskId
        && job.artifacts.includes(item.artifactId)
        && (job.state === "replaced" || (job.paneId !== null && ["legacy", "manual_only", "waiting_input"].includes(job.state))),
    ) ?? null;
}

function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <p v-if="items.length === 0" class="nbdev-empty px-4 py-5 text-center text-[length:var(--text-sm)]">最近还没有交过答复</p>
    <div v-else class="flex flex-col">
        <ul class="flex flex-col">
            <li
                v-for="item in visible"
                :key="keyOf(item)"
                class="nbdev-submitted-row nbdev-divider flex flex-col gap-2.5 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
                :data-recent-submitted="keyOf(item)"
            >
                <a
                    :href="historyHref(item)"
                    class="flex min-w-0 flex-1 flex-col gap-1 no-underline"
                    @click="follow($event, historyHref(item))"
                >
                    <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="truncate font-medium text-[var(--text-main)]">{{ item.title ?? item.artifactId }}</span>
                        <span class="nbdev-num text-[length:var(--text-xs)] text-[var(--text-muted)]">
                            {{ workLabel(item.workId) }} / {{ taskLabel(item.taskId) }} · v{{ item.lastAnswer.version }}
                        </span>
                        <span v-if="item.waiting > 0" class="nbdev-tag nbdev-tag-warn nbdev-num">另有待答 {{ item.waiting }}</span>
                    </span>
                    <span v-if="detailText(item)" class="truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]" :title="detailText(item)">
                        {{ detailText(item) }}
                    </span>
                    <span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        <span class="nbdev-num">{{ summaryText(item) }}</span>
                        <span
                            class="inline-flex items-center gap-1.5 font-medium"
                            :class="item.adoption === 'adopted' ? 'nbdev-ok' : 'nbdev-warn'"
                        >
                            <span
                                class="size-1.5 shrink-0 rounded-full"
                                :class="item.adoption === 'adopted' ? 'bg-[var(--status-success)]' : 'bg-[var(--status-warning)]'"
                                aria-hidden="true"
                            />
                            <template v-if="item.adoption === 'adopted'">
                                会话已采纳<template v-if="item.lastAnswer.ackedAt">（{{ relativeTime(item.lastAnswer.ackedAt) }}）</template>
                            </template>
                            <template v-else>等待会话采纳</template>
                        </span>
                    </span>
                </a>

                <div class="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    <template v-for="job in [matchingJob(item)]" :key="'job'">
                        <Button
                            v-if="job && job.state === 'replaced'"
                            size="sm"
                            variant="secondary"
                            :disabled="notifyPending"
                            @click="emit('replaced', job)"
                        >
                            发给新会话
                        </Button>
                        <Button
                            v-else-if="job && job.paneId"
                            size="sm"
                            variant="secondary"
                            :disabled="notifyPending"
                            @click="emit('notify', job, {paneId: job.paneId, sessionKey: job.sessionKey})"
                        >
                            通知会话
                        </Button>
                    </template>
                    <a
                        :href="historyHref(item)"
                        class="nbdev-recent-view inline-flex h-7 items-center rounded-[var(--radius-button-sm)] px-2.5 text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)] no-underline"
                        @click="follow($event, historyHref(item))"
                    >
                        看答复
                    </a>
                </div>
            </li>
        </ul>
        <div v-if="items.length > INITIAL_LIMIT" class="nbdev-divider border-t px-3 py-1.5">
            <Button
                size="sm"
                variant="ghost"
                :icon-class="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                :aria-expanded="expanded"
                @click="expanded = !expanded"
            >
                {{ expanded ? "收起较早记录" : `展开其余 ${items.length - INITIAL_LIMIT} 条` }}
            </Button>
        </div>
    </div>
</template>

<style scoped>
.nbdev-submitted-row {
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-submitted-row:hover {
    background: var(--overlay-item-active);
}
.nbdev-tag {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}
.nbdev-tag-warn {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: color-mix(in srgb, var(--status-warning) 80%, var(--text-main));
}
.nbdev-recent-view {
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.nbdev-recent-view:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
</style>
