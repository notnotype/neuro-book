<script setup lang="ts">
import {computed} from "vue";
import {sessionName, taskLabel, workLabel} from "../host/format.js";
import {groupInbox} from "../host/inbox.js";
import type {AnswerDraftSummary} from "../host/prefs.js";
import {artifactHref, docHref, isPlainClick} from "../host/routes.js";
import type {ConflictLocation, InboxItem, SessionTitle} from "../host/types.js";
import ActionLink from "./ActionLink.vue";
import LeaseChip from "./LeaseChip.vue";

/** 首页「等你拍板」列表：待答的提问按产物合并成一行（有未交草稿时提示），正在发生的撞号一条一行。契约见同名 .md。 */
const props = withDefaults(defineProps<{
    items: InboxItem[];
    /** 会话标题（首页数据的 `sessionTitles`，t17），提问者写标题加短键。 */
    sessionTitles: Readonly<Record<string, SessionTitle>>;
    /** 本机未交草稿摘要（键为 `workId/taskId/artifactId`，由宿主读取后传入，t29 第 1 批）。 */
    drafts?: Readonly<Record<string, AnswerDraftSummary>>;
    /** 第一行给实心主按钮；一页只有一个主按钮，前面已经有别的待办时传 false。 */
    lead?: boolean;
}>(), {
    drafts: () => ({}),
    lead: false,
});
const emit = defineEmits<{navigate: [href: string]}>();
const rows = computed(() => groupInbox(props.items));
/** 撞号的处理办法写在 .agents/works/README.md（先定保留哪个，另一个领新号）。 */
const CONFLICT_HELP = docHref("main", ".agents/works/README.md");

function conflictPlaces(locations: readonly ConflictLocation[]): string {
    const places = new Set<string>();
    const branches: string[] = [];
    let otherRefs = 0;
    for (const location of locations) {
        if (location.source === "main") places.add("主工作区");
        else if (location.source === "worktree") places.add(`worktree ${(location.checkout ?? "").split("/").filter(Boolean).at(-1) ?? ""}`);
        else if (location.ref?.startsWith("refs/heads/") && branches.length < 2) branches.push(location.ref.slice("refs/heads/".length));
        else otherRefs += 1;
    }
    if (branches.length > 0) places.add(`已提交在 ${branches.join("、")}${otherRefs > 0 ? ` 等 ${branches.length + otherRefs} 个 ref` : ""}`);
    else if (otherRefs > 0) places.add(`已提交在 ${otherRefs} 个 ref`);
    return [...places].join("、") || "位置未知";
}

function draftTooltip(draft: AnswerDraftSummary): string {
    const parts: string[] = [];
    if (draft.questionCount > 0) parts.push(`${draft.questionCount} 题`);
    if (draft.annotationCount > 0) parts.push(`${draft.annotationCount} 条标注`);
    if (draft.hasNote) parts.push("整份备注");
    return `本机未交草稿：${parts.join("、")}`;
}

/** 一行里列出的题数上限，其余写“等 N 道”。 */
const SHOWN = 3;
function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <p v-if="items.length === 0" class="nbdev-empty px-4 py-6 text-center text-[length:var(--text-sm)]">
        当前没有等你拍板的评审，也没有正在发生的撞号
    </p>
    <ul v-else class="flex flex-col">
        <li
            v-for="(row, index) in rows"
            :key="row.kind === 'artifact' ? row.key : `conflict:${row.label}`"
            class="nbdev-divider border-b last:border-b-0"
        >
            <a
                v-if="row.kind === 'artifact'"
                :href="artifactHref(row.workId, row.taskId, row.artifactId)"
                class="nbdev-inbox-row flex w-full min-w-0 flex-col gap-2.5 px-4 py-3.5 no-underline sm:flex-row sm:items-center sm:gap-4"
                :data-inbox-artifact="row.key"
                @click="follow($event, artifactHref(row.workId, row.taskId, row.artifactId))"
            >
                <span class="flex min-w-0 flex-1 flex-col gap-1">
                    <span class="flex min-w-0 flex-wrap items-center gap-2">
                        <span
                            class="size-2 shrink-0 rounded-full"
                            :class="drafts[row.key] ? 'bg-[var(--accent-main)]' : 'bg-[var(--status-warning)]'"
                            aria-hidden="true"
                        />
                        <span class="truncate font-semibold text-[var(--text-main)]">{{ row.title ?? row.artifactId }}</span>
                        <span
                            v-if="drafts[row.key]"
                            class="nbdev-inbox-tag nbdev-inbox-tag-accent nbdev-num"
                            :title="draftTooltip(drafts[row.key]!)"
                            data-inbox-draft="true"
                        >
                            草稿 · 已动 {{ drafts[row.key]!.totalChanges }} 项
                        </span>
                        <span
                            class="nbdev-inbox-tag nbdev-num"
                            :class="drafts[row.key] ? 'nbdev-inbox-tag-neutral' : 'nbdev-inbox-tag-warn'"
                        >
                            待答 {{ row.questions.length }}
                        </span>
                        <span v-if="row.requiredCount > 0" class="nbdev-inbox-tag nbdev-inbox-tag-danger nbdev-num">
                            必答 {{ row.requiredCount }}
                        </span>
                    </span>
                    <span class="min-w-0 truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        {{ row.questions.slice(0, SHOWN).map((question) => question.label).join("；") }}<template v-if="row.questions.length > SHOWN">；等 {{ row.questions.length }} 道</template>
                    </span>
                    <span class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        <span class="nbdev-num">{{ workLabel(row.workId) }} / {{ taskLabel(row.taskId) }} · v{{ row.questions[0]?.version ?? 1 }}</span>
                        <LeaseChip
                            v-for="asker in row.askers"
                            :key="asker.key"
                            :session="sessionName(asker.key, null, sessionTitles)"
                            :ended="asker.active === false"
                            :hint="asker.active === false ? '提问的会话已经不在（租约失效），答了要等别的会话来采纳' : '提问的会话'"
                        />
                        <span v-if="row.askers.length === 0" class="nbdev-empty">提问者未知</span>
                    </span>
                </span>
                <span
                    class="nbdev-inbox-cta self-end sm:self-center"
                    :class="lead && index === 0 ? 'is-primary' : 'is-secondary'"
                    aria-hidden="true"
                >
                    {{ drafts[row.key] ? "继续审阅" : "开始审阅" }}
                </span>
            </a>

            <div v-else class="flex min-w-0 flex-col gap-1 px-4 py-3">
                <span class="flex min-w-0 flex-wrap items-center gap-2">
                    <span class="i-lucide-triangle-alert nbdev-danger size-4 shrink-0" aria-hidden="true" />
                    <span class="font-medium text-[var(--text-main)]">撞号 {{ row.label }}</span>
                    <span class="nbdev-inbox-tag nbdev-inbox-tag-danger">正在发生</span>
                </span>
                <span class="nbdev-secondary min-w-0 break-words pl-6">{{ row.ids.length }} 个名字用了同一个号：</span>
                <ul class="nbdev-note min-w-0 pl-6">
                    <li v-for="entry in row.ids" :key="entry.id" class="break-words">
                        <span class="font-mono">{{ entry.id }}</span>：{{ conflictPlaces(entry.locations) }}<template v-if="!entry.live">（只在改名或删除后留下的旧副本里）</template>
                    </li>
                </ul>
                <span class="pl-5"><ActionLink :href="CONFLICT_HELP" icon="i-lucide-book-open" @navigate="(href) => emit('navigate', href)">怎么处理</ActionLink></span>
            </div>
        </li>
    </ul>
</template>

<style scoped>
.nbdev-inbox-row {
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-inbox-row:hover,
.nbdev-inbox-row:focus-visible {
    background: var(--overlay-item-active);
}
.nbdev-inbox-tag {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    flex: none;
}
.nbdev-inbox-tag-warn {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: color-mix(in srgb, var(--status-warning) 80%, var(--text-main));
}
.nbdev-inbox-tag-accent {
    background: var(--accent-bg);
    color: var(--accent-text, var(--accent-main));
}
.nbdev-inbox-tag-danger {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: color-mix(in srgb, var(--status-danger) 80%, var(--text-main));
}
.nbdev-inbox-tag-neutral {
    background: var(--bg-subtle);
    color: var(--text-secondary);
}
.nbdev-inbox-cta {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    padding: 0 11px;
    border-radius: var(--radius-button-sm);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    flex: none;
}
.nbdev-inbox-cta.is-primary {
    background: var(--accent-main);
    color: var(--text-inverse);
}
.nbdev-inbox-cta.is-secondary {
    background: var(--bg-panel);
    color: var(--text-main);
    border: var(--border-w, 1px) solid var(--control-outline);
}
</style>
