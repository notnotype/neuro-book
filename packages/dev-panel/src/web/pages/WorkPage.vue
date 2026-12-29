<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {RouterLink, useRouter} from "vue-router";
import {readSection} from "../../core/sections.js";
import {HERDR_STATUS_LABEL, relativeDay, relativeTime, sessionName, taskLabel, workLabel} from "../host/format.js";
import {renderInlineMarkdown, renderMarkdown} from "../host/markdown.js";
import {describeSwarmPosture, formatSwarmPhase} from "../host/nav.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {taskPeekHref} from "../host/peek.js";
import {docHref, editHref, newHref, sessionHref, swarmHref, swarmsHubHref} from "../host/routes.js";
import {useStatusChange} from "../host/status-change.js";
import {emptyExpansion, MAX_EXPANDED, toggleExpansion, type TaskTableDetail} from "../host/task-expand.js";
import type {Meta, SwarmSummary, TaskPageData, WorkView} from "../host/types.js";
import ActionLink from "../parts/ActionLink.vue";
import BranchNote from "../parts/BranchNote.vue";
import EphemeralFrame from "../parts/EphemeralFrame.vue";
import LeaseChip from "../parts/LeaseChip.vue";
import LoadState from "../parts/LoadState.vue";
import MarkdownView from "../parts/MarkdownView.vue";
import PageShell from "../parts/PageShell.vue";
import StatusBar from "../parts/StatusBar.vue";
import StatusChip from "../parts/StatusChip.vue";
import StatusSwitch from "../parts/StatusSwitch.vue";
import TaskTable from "../parts/TaskTable.vue";
import UncommittedDialog from "../parts/UncommittedDialog.vue";
import WriteResult from "../parts/WriteResult.vue";

/** Work 页：目标、纸面关联蜂群编排横幅卡（S01）、Task 表、现在谁在动、Work 级文档与产物。 */
const props = defineProps<{workId: string}>();
const router = useRouter();
const work = useResource<WorkView>(() => `/api/work/${encodeURIComponent(props.workId)}`, ["records", "activity"]);
const meta = useResource<Meta>(() => "/api/meta", ["records"]);
const WORK_STATUSES = ["active", "done", "shelved"];

const writeBlocked = computed(() => {
    const writable = meta.data.value?.mainWritable;
    if (writable && !writable.ok) return `主工作区现在不能写（${writable.message ?? writable.code}）`;
    const current = work.data.value;
    if (current?.source === "branch") return `记录在分支 ${current.branch ?? ""} 上维护，在那里改或先迁移`;
    return null;
});
const status = useStatusChange(
    () => `/api/works/${encodeURIComponent(props.workId)}/status`,
    () => work.data.value?.readmeHash ?? null,
    () => work.reload(),
);
const navigate = (href: string) => void router.push(href);

const swarmSummary = computed<SwarmSummary | null>(() => work.data.value?.swarm ?? null);
const swarmPhase = computed(() =>
    swarmSummary.value
        ? formatSwarmPhase(swarmSummary.value.lifecyclePhase, swarmSummary.value.needsOwnerCount)
        : null,
);
const swarmChipClass = computed(() => {
    const tone = swarmPhase.value?.tone;
    if (tone === "running") return "nbdev-chip-running";
    if (tone === "warning") return "nbdev-chip-warning";
    if (tone === "info") return "nbdev-chip-info";
    return "nbdev-chip-neutral";
});
const swarmBudgetPercent = computed(() => {
    const sw = swarmSummary.value;
    if (!sw || sw.budgetTotal <= 0) return 0;
    return Math.min(100, Math.round((sw.budgetAvailable / sw.budgetTotal) * 100));
});

// ---- 就地展开 Task：3 个固定的资源槽，展开时才取 Task 接口 ----
const expansion = ref(emptyExpansion());
const slotResources = Array.from({length: MAX_EXPANDED}, (_, index) =>
    useResource<TaskPageData>(() => {
        const taskId = expansion.value.slots[index];
        return taskId ? `/api/task/${encodeURIComponent(props.workId)}/${encodeURIComponent(taskId)}` : null;
    }, ["records", "activity"]),
);
const artifactBase = computed(() => meta.data.value?.artifactBase ?? null);
const FRONTMATTER = /^---\n[\s\S]*?\n---\n/u;

const details = computed<Record<string, TaskTableDetail>>(() => {
    const result: Record<string, TaskTableDetail> = {};
    expansion.value.slots.forEach((taskId, index) => {
        if (!taskId) return;
        const resource = slotResources[index]!;
        const data = resource.data.value?.task.taskId === taskId ? resource.data.value : null;
        const state = {...loadStateOf(resource), hasData: data !== null};
        if (!data) {
            result[taskId] = {state, currentHtml: null, nextHtml: null, artifacts: [], evidences: []};
            return;
        }
        const checkoutKey = data.task.checkoutKey ?? "main";
        const body = (data.detail.readme.text ?? "").replace(FRONTMATTER, "");
        const section = (heading: string) => {
            const text = readSection(body, heading);
            return text ? renderMarkdown(text, {checkoutKey, path: data.detail.readme.path, artifactBase: artifactBase.value}) : null;
        };
        result[taskId] = {
            state,
            currentHtml: section("当前状态"),
            nextHtml: section("下一步"),
            artifacts: [
                ...data.task.artifacts.map((artifact) => ({
                    key: `a:${artifact.artifactId}`,
                    label: artifact.title ?? artifact.artifactId,
                    href: taskPeekHref(props.workId, taskId, {kind: "artifact", artifactId: artifact.artifactId}),
                    waiting: artifact.waiting,
                })),
                ...data.task.documents.map((document) => ({
                    key: `d:${document.path}`,
                    label: document.title ?? document.path.slice(document.path.lastIndexOf("/") + 1),
                    href: taskPeekHref(props.workId, taskId, {kind: "doc", checkout: checkoutKey, path: document.path}),
                    waiting: 0,
                })),
            ],
            evidences: data.detail.evidences.map((evidence) => ({
                key: evidence.path,
                label: `${evidence.name}${evidence.kind === "dir" ? "/" : ""}`,
                href: evidence.kind === "file" ? taskPeekHref(props.workId, taskId, {kind: "evidence", path: evidence.path}) : null,
            })),
        };
    });
    return result;
});

function retryDetail(taskId: string): void {
    const index = expansion.value.slots.indexOf(taskId);
    if (index >= 0) slotResources[index]!.reload();
}

const goalHtml = computed(() => {
    const data = work.data.value;
    return data?.goal.value
        ? renderInlineMarkdown(data.goal.value, {
            checkoutKey: data.checkoutKey ?? "main",
            path: data.readmePath,
            artifactBase: artifactBase.value,
        })
        : null;
});
const currentHtml = computed<Record<string, string>>(() =>
    Object.fromEntries(
        (work.data.value?.tasks ?? [])
            .filter((task) => task.currentState)
            .map((task) => [
                task.taskId,
                renderInlineMarkdown(task.currentState!, {
                    checkoutKey: task.checkoutKey ?? "main",
                    path: task.readmePath,
                    artifactBase: artifactBase.value,
                }),
            ]),
    ),
);
</script>

<template>
    <PageShell :crumbs="[{label: '首页', href: '/'}, {label: workLabel(props.workId)}]" :title="work.data.value?.title ?? props.workId" @navigate="navigate">
        <template #title>
            <span class="font-[family-name:var(--font-display)] text-[23px] font-semibold leading-[1.28]">
                {{ work.data.value?.title ?? props.workId }}
            </span>
        </template>
        <template v-if="work.data.value" #status><StatusChip :status="work.data.value.status" size="md" /></template>
        <template v-if="work.data.value" #actions>
            <StatusSwitch
                :status="work.data.value.status.value"
                :options="WORK_STATUSES"
                :subject="workLabel(work.data.value.workId)"
                :disabled-reason="writeBlocked"
                :pending="status.write.pending.value"
                :slow-text="status.write.slowText.value"
                @confirm="status.change"
            />
            <template v-if="!writeBlocked">
                <ActionLink :href="editHref(work.data.value.readmePath)" icon="i-lucide-pencil" @navigate="navigate">编辑 README</ActionLink>
                <ActionLink
                    :href="newHref(work.data.value.workId)"
                    icon="i-lucide-plus"
                    :primary="!swarmSummary"
                    @navigate="navigate"
                >新建 Task</ActionLink>
            </template>
            <ActionLink :href="docHref('main', work.data.value.readmePath)" icon="i-lucide-book-open" @navigate="navigate">看 README</ActionLink>
        </template>
        <template v-if="work.data.value" #meta>
            <span class="font-mono">{{ work.data.value.workId }}</span>
            <span>{{ work.data.value.updated.value ? `最近更新 ${relativeDay(work.data.value.updated.value)}` : "最近更新：未标" }}</span>
            <span>记录：{{ work.data.value.source === "branch" ? `分支 ${work.data.value.branch ?? ""}` : "master" }}</span>
        </template>
        <template v-if="status.notice.value" #feedback>
            <WriteResult :notice="status.notice.value" @dismiss="status.notice.value = null" @retry="status.retry" />
        </template>

        <LoadState
            v-bind="loadStateOf(work)"
            label="正在读取 Work"
            :subject="`${props.workId} 这个 Work`"
            up-href="/"
            up-label="回到首页"
            @navigate="navigate"
            @retry="work.reload()"
        />

        <template v-if="work.data.value">
            <section class="nbdev-stack">
                <p v-if="goalHtml" class="max-w-[72ch] whitespace-pre-line nbdev-secondary">
                    <MarkdownView inline :html="goalHtml" @navigate="navigate" />
                </p>
                <p v-else class="nbdev-empty">目标：未标</p>
                <BranchNote v-if="work.data.value.source === 'branch'" :branch="work.data.value.branch" :checkout-key="work.data.value.checkoutKey" />
                <div class="max-w-md"><StatusBar :counts="work.data.value.taskCounts" /></div>
            </section>

            <!-- S01 纸面关联蜂群编排状态横幅卡（替代原先淹没在灰字里的弱链接，且承载唯一实心主按钮） -->
            <section
                v-if="swarmSummary && swarmPhase"
                class="nbdev-paper-card nbdev-paper-card--tinted p-4 md:px-5"
                aria-label="关联蜂群编排"
                data-work-swarm-banner="true"
            >
                <div class="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="i-lucide-network size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                            <span class="text-[13.5px] font-semibold text-[var(--text-main)]">关联蜂群编排</span>
                            <span class="nbdev-status-chip" :class="swarmChipClass">
                                <span class="nbdev-status-dot" aria-hidden="true" />
                                {{ swarmPhase.label }}
                            </span>
                            <span v-if="swarmSummary.needsOwnerCount > 0" class="nbdev-status-chip nbdev-chip-warning">
                                {{ swarmSummary.needsOwnerCount }} 项待拍板
                            </span>
                            <span v-if="swarmSummary.auditCrCount > 0" class="nbdev-status-chip nbdev-chip-info">
                                {{ swarmSummary.auditCrCount }} 原语待查重
                            </span>
                        </div>

                        <p class="m-0 text-[13px] text-[var(--text-secondary)]">
                            {{ describeSwarmPosture(swarmSummary) }}
                        </p>

                        <div class="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] tabular-nums text-[var(--text-muted)]">
                            <span>席位 {{ swarmSummary.activeAgents }}/{{ swarmSummary.maxAgents }}</span>
                            <span>已交稿 {{ swarmSummary.deliveredNodes }}/{{ swarmSummary.totalNodes }} 席</span>
                            <span class="inline-flex items-center gap-2">
                                <span>预算余量 {{ swarmSummary.budgetAvailable }}/{{ swarmSummary.budgetTotal }}</span>
                                <span class="nbdev-budget-track inline-block w-20">
                                    <span class="nbdev-budget-fill block" :style="{width: `${swarmBudgetPercent}%`}" />
                                </span>
                            </span>
                            <span v-if="swarmSummary.updatedAt">同步于 {{ relativeTime(swarmSummary.updatedAt) }}</span>
                        </div>
                    </div>

                    <div class="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                            :as="RouterLink"
                            :to="swarmsHubHref()"
                            variant="secondary"
                            size="sm"
                        >
                            蜂群中枢
                        </Button>
                        <Button
                            :as="RouterLink"
                            :to="swarmHref(work.data.value.workId)"
                            variant="primary"
                            size="sm"
                            icon-class="i-lucide-network"
                        >
                            进入蜂群总控台
                        </Button>
                    </div>
                </div>
            </section>

            <section class="nbdev-stack" aria-labelledby="tasks-title">
                <h2 id="tasks-title" class="nbdev-heading">Task</h2>
                <TaskTable
                    :work-id="props.workId"
                    :tasks="work.data.value.tasks"
                    :expanded="expansion.order"
                    :details="details"
                    :current-html="currentHtml"
                    :session-titles="work.data.value.sessionTitles"
                    @navigate="navigate"
                    @toggle="(taskId) => (expansion = toggleExpansion(expansion, taskId))"
                    @retry="retryDetail"
                />
            </section>

            <UncommittedDialog
                :open="status.pending.value !== null"
                :path="status.pending.value?.path ?? ''"
                :changes="status.pending.value?.changes ?? null"
                :run="status.confirmUncommitted"
                @cancel="status.pending.value = null"
            />

            <EphemeralFrame title="现在谁在动">
                <p v-if="work.data.value.sessions.length === 0" class="nbdev-empty">没有会话持有这个 Work 的租约</p>
                <ul v-else class="nbdev-stack-tight">
                    <li v-for="session in work.data.value.sessions" :key="session.key" class="flex flex-wrap items-center gap-2">
                        <LeaseChip
                            :href="sessionHref(session.key)"
                            :session="sessionName(session.key, session.label, work.data.value.sessionTitles)"
                            :ended="session.alive === false"
                            @navigate="navigate"
                        />
                        <span class="nbdev-note">
                            {{ session.herdr ? HERDR_STATUS_LABEL[session.herdr.status] ?? session.herdr.status : "不在 herdr 里" }}
                            · 在动 {{ session.leases.map((lease) => taskLabel(lease.taskId)).join("、") }}
                            · 最近 {{ relativeTime(session.leases[0]?.lastActivityAt ?? new Date().toISOString()) }}
                            <template v-if="session.runs > 0"> · {{ session.runs }} 个运行</template>
                        </span>
                    </li>
                </ul>
            </EphemeralFrame>

            <section v-if="work.data.value.documents.length > 0 || work.data.value.artifacts.length > 0" class="nbdev-stack">
                <h2 class="nbdev-heading">Work 级的文档与产物</h2>
                <ul class="nbdev-stack-tight">
                    <li v-for="document in work.data.value.documents" :key="document.path">
                        <RouterLink :to="{name: 'docs', query: {checkout: work.data.value.checkoutKey ?? 'main', path: document.path}}">
                            {{ document.title ?? document.path }}
                        </RouterLink>
                    </li>
                    <li v-for="artifact in work.data.value.artifacts" :key="artifact.artifactId">
                        <RouterLink :to="`/artifact/${work.data.value.workId}/-/${artifact.artifactId}`">
                            {{ artifact.title ?? artifact.artifactId }}
                        </RouterLink>
                    </li>
                </ul>
            </section>
        </template>
    </PageShell>
</template>
