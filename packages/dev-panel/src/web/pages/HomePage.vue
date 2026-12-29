<script setup lang="ts">
import {Button, ViewSwitch, type ViewSwitchOption} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";
import {RouterLink, useRouter} from "vue-router";
import {daysSince, HERDR_STATUS_LABEL, relativeTime} from "../host/format.js";
import {groupInbox} from "../host/inbox.js";
import {byAttention, describeSwarmPosture, formatSwarmPhase} from "../host/nav.js";
import {attentionCount, useNotifyActions} from "../host/notify-actions.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {readAnswerDraftSummary, type AnswerDraftSummary} from "../host/prefs.js";
import {isPlainClick, swarmHref, swarmsHubHref, workHref} from "../host/routes.js";
import type {NotifyData, Overview, OverviewWork, SwarmSummary} from "../host/types.js";
import ActionLink from "../parts/ActionLink.vue";
import DeveloperMessageDialog from "../parts/DeveloperMessageDialog.vue";
import InboxList from "../parts/InboxList.vue";
import LoadState from "../parts/LoadState.vue";
import PageShell from "../parts/PageShell.vue";
import RecentSubmittedList from "../parts/RecentSubmittedList.vue";
import ScreenConfirmDialog from "../parts/ScreenConfirmDialog.vue";
import WorkCard from "../parts/WorkCard.vue";
import WriteResult from "../parts/WriteResult.vue";

/**
 * 首页与收件箱（融合 S01 宣纸浮岛双层壳）：
 * - 「等你拍板」支持无底槽胶囊筛选（全部 / 评审稿 / 蜂群待批），把有待批原语或待终审放行的蜂群自然汇入收件箱；
 * - 「此刻蜂群态势」横向卡片带（当仓库存在已配置蜂群时显示，含阶段、态势、预算条与一键进入总控台）；
 * - 完整保留「最近交过」与「Work 卡片网格」。
 */
type InboxFilter = "all" | "review" | "swarm";

const router = useRouter();
const overview = useResource<Overview>(() => "/api/overview", ["records", "activity"]);
const STALE_DAYS = 30;
const showRest = ref(false);
const inboxFilter = ref<InboxFilter>("all");

const sorted = computed(() => [...(overview.data.value?.works ?? [])].sort(byAttention));
const notify = useResource<NotifyData>(() => "/api/notify", ["notify", "sessions"]);
const notifyActions = useNotifyActions(() => notify.reload());
const attention = computed(() => attentionCount(notify.data.value));

const inboxRows = computed(() => groupInbox(overview.data.value?.inbox ?? []));
const swarms = computed<SwarmSummary[]>(() => overview.data.value?.swarms ?? []);
const pendingSwarms = computed<SwarmSummary[]>(() =>
    swarms.value.filter((sw) => sw.needsOwnerCount > 0 || sw.awaitingFinalMerge),
);
const runningSwarmCount = computed(() =>
    swarms.value.filter((sw) => sw.lifecyclePhase === "running" || sw.lifecyclePhase === "draining").length,
);
const totalSwarmNeedsOwner = computed(() =>
    swarms.value.reduce((sum, sw) => sum + sw.needsOwnerCount, 0),
);
const totalPendingCount = computed(() => inboxRows.value.length + pendingSwarms.value.length);

const inboxFilterOptions = computed<ViewSwitchOption[]>(() => [
    {value: "all", label: "全部", iconClass: "i-lucide-inbox", count: totalPendingCount.value},
    {value: "review", label: "评审稿", iconClass: "i-lucide-layers", count: inboxRows.value.length},
    {value: "swarm", label: "蜂群待批", iconClass: "i-lucide-network", count: pendingSwarms.value.length},
]);

const recentSubmitted = computed(() => overview.data.value?.recentSubmitted ?? []);

/** 跨标签页改了草稿时刷新本机草稿摘要。 */
const draftTick = ref(0);
const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith("nbdev-panel:answer-draft:")) draftTick.value += 1;
};
onMounted(() => window.addEventListener("storage", onStorage));
onBeforeUnmount(() => window.removeEventListener("storage", onStorage));

const draftSummaries = computed<Record<string, AnswerDraftSummary>>(() => {
    void draftTick.value;
    const found: Record<string, AnswerDraftSummary> = {};
    for (const row of inboxRows.value) {
        if (row.kind !== "artifact") continue;
        const summary = readAnswerDraftSummary(row.key);
        if (summary) found[row.key] = summary;
    }
    return found;
});

const isCurrent = (work: OverviewWork) =>
    (work.status.value === null || work.status.value === "active")
    && work.updated.value !== null
    && daysSince(work.updated.value) <= STALE_DAYS;
const current = computed(() => sorted.value.filter(isCurrent));
const rest = computed(() => sorted.value.filter((work) => !isCurrent(work)));
const sessionLine = computed(() => {
    const sessions = overview.data.value?.sessions;
    if (!sessions) return "";
    const parts = Object.entries(sessions.byStatus).map(
        ([status, count]) => `${HERDR_STATUS_LABEL[status] ?? status} ${count}`,
    );
    return `${sessions.total} 个会话${parts.length > 0 ? `（${parts.join("、")}）` : ""}${sessions.unownedRuns > 0 ? `，${sessions.unownedRuns} 个无主的运行` : ""}`;
});

const primarySwarm = computed(() => swarms.value[0] ?? null);

function swarmPhaseChipClass(sw: SwarmSummary): string {
    const tone = formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).tone;
    if (tone === "running") return "nbdev-chip-running";
    if (tone === "warning") return "nbdev-chip-warning";
    if (tone === "info") return "nbdev-chip-info";
    return "nbdev-chip-neutral";
}

function budgetFillPercent(sw: SwarmSummary): number {
    if (sw.budgetTotal <= 0) return 0;
    return Math.min(100, Math.round((sw.budgetAvailable / sw.budgetTotal) * 100));
}

function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    void router.push(href);
}

async function runNotifyConfirm(): Promise<null> {
    await notifyActions.confirmRun();
    return null;
}

const navigate = (href: string) => void router.push(href);
</script>

<template>
    <PageShell :crumbs="[{label: '首页'}]" title="首页与收件箱">
        <template #title>
            <span class="font-[family-name:var(--font-display)] text-[24px] font-semibold leading-[1.25] tracking-[-0.01em]">
                首页与收件箱
            </span>
        </template>
        <template v-if="primarySwarm" #actions>
            <Button
                :as="RouterLink"
                :to="workHref(primarySwarm.workId)"
                variant="secondary"
                size="sm"
                icon-class="i-lucide-folder-git-2"
            >
                打开 {{ primarySwarm.workNumber }}
            </Button>
            <Button
                :as="RouterLink"
                :to="swarmsHubHref()"
                variant="primary"
                size="sm"
                icon-class="i-lucide-network"
            >
                进入蜂群中枢
            </Button>
        </template>

        <LoadState v-bind="loadStateOf(overview)" label="正在读取 Work 与待审列表" @retry="overview.reload()" />

        <template v-if="overview.data.value">
            <!-- 区块 1：等你拍板（支持无底槽胶囊筛选 全部 / 评审稿 / 蜂群待批） -->
            <section class="nbdev-stack" aria-labelledby="inbox-title">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <h2 id="inbox-title" class="nbdev-heading flex items-center gap-2">
                        等你拍板
                        <span class="nbdev-num text-[13px] font-semibold" :class="totalPendingCount > 0 ? 'nbdev-warn' : 'nbdev-secondary font-normal'">
                            {{ totalPendingCount }}
                        </span>
                    </h2>
                    <ViewSwitch
                        :model-value="inboxFilter"
                        size="sm"
                        aria-label="筛选待拍板类型"
                        :options="inboxFilterOptions"
                        @update:model-value="(val) => (inboxFilter = val as InboxFilter)"
                    />
                </div>

                <p v-if="attention > 0" class="nbdev-hint nbdev-hint-warn flex flex-wrap items-center gap-2">
                    <span class="i-lucide-bell nbdev-warn size-3.5" aria-hidden="true" />
                    通知要处理 {{ attention }} 条（会话换了、找不到要通知的会话，或投递没成功）
                    <ActionLink href="/live/sessions?view=notify" icon="i-lucide-arrow-right" @navigate="navigate">去处理</ActionLink>
                </p>

                <div class="nbdev-paper-card overflow-hidden">
                    <!-- 蜂群待拍板行（在“全部”或“蜂群待批”筛选下展示） -->
                    <ul
                        v-if="inboxFilter !== 'review' && pendingSwarms.length > 0"
                        class="flex flex-col"
                        :class="inboxFilter === 'all' && overview.data.value.inbox.length > 0 ? 'border-b border-[var(--divider)]' : ''"
                    >
                        <li
                            v-for="sw in pendingSwarms"
                            :key="sw.workId"
                            class="border-b border-[var(--divider)] last:border-b-0"
                        >
                            <a
                                :href="swarmHref(sw.workId)"
                                class="flex w-full min-w-0 flex-col gap-2.5 px-4 py-3.5 no-underline transition-colors [transition-duration:var(--motion-fast)] hover:bg-[var(--overlay-item-active)] sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                                :data-inbox-swarm="sw.workId"
                                @click="follow($event, swarmHref(sw.workId))"
                            >
                                <span class="flex min-w-0 flex-1 flex-col gap-1">
                                    <span class="flex min-w-0 flex-wrap items-center gap-2">
                                        <span class="size-2 shrink-0 rounded-full bg-[var(--accent-main)]" aria-hidden="true" />
                                        <span class="truncate font-semibold text-[var(--text-main)]">
                                            {{ sw.workNumber }} · {{ sw.title }}
                                        </span>
                                        <span class="nbdev-status-chip nbdev-chip-warning">
                                            <span class="nbdev-status-dot" aria-hidden="true" />
                                            {{ sw.awaitingFinalMerge ? "待终审放行" : `${sw.needsOwnerCount} 项待拍板` }}
                                        </span>
                                    </span>
                                    <span class="min-w-0 truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                        {{ describeSwarmPosture(sw) }}
                                    </span>
                                    <span class="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                                        {{ sw.workId }}<template v-if="sw.updatedAt"> · 更新于 {{ relativeTime(sw.updatedAt) }}</template>
                                    </span>
                                </span>
                                <span class="inline-flex h-7 shrink-0 items-center justify-center self-end rounded-[var(--radius-button-sm)] border border-[var(--control-outline)] bg-[var(--bg-panel)] px-2.5 text-[length:var(--text-xs)] font-medium text-[var(--text-main)] sm:self-center">
                                    {{ sw.awaitingFinalMerge ? "进入终审" : "进总控拍板" }}
                                </span>
                            </a>
                        </li>
                    </ul>

                    <p
                        v-if="inboxFilter === 'swarm' && pendingSwarms.length === 0"
                        class="nbdev-empty px-4 py-6 text-center text-[length:var(--text-sm)]"
                    >
                        当前没有等待拍板的蜂群原语申购或终审合入
                    </p>

                    <InboxList
                        v-if="inboxFilter !== 'swarm' && !(inboxFilter === 'all' && overview.data.value.inbox.length === 0 && pendingSwarms.length > 0)"
                        :items="overview.data.value.inbox"
                        :session-titles="overview.data.value.sessionTitles"
                        :drafts="draftSummaries"
                        @navigate="navigate"
                    />
                </div>
            </section>

            <!-- 区块 2：此刻蜂群态势（S01 横向态势卡片带） -->
            <section v-if="swarms.length > 0" class="nbdev-stack" aria-labelledby="home-swarms-title" data-home-swarms="true">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex flex-wrap items-baseline gap-2.5">
                        <h2 id="home-swarms-title" class="nbdev-heading">此刻蜂群态势</h2>
                        <span class="text-[12px] tabular-nums text-[var(--text-muted)]">
                            {{ swarms.length }} 个蜂群<template v-if="runningSwarmCount > 0"> · {{ runningSwarmCount }} 个运行中</template><template v-if="totalSwarmNeedsOwner > 0"> · {{ totalSwarmNeedsOwner }} 项待拍板</template>
                        </span>
                    </div>
                    <ActionLink :href="swarmsHubHref()" icon="i-lucide-chevron-right" @navigate="navigate">
                        查看全景大厅
                    </ActionLink>
                </div>

                <div class="nbdev-home-swarm-grid">
                    <a
                        v-for="sw in swarms"
                        :key="sw.workId"
                        :href="swarmHref(sw.workId)"
                        class="nbdev-paper-card nbdev-paper-card--interactive flex flex-col justify-between gap-3 p-3.5 no-underline"
                        :data-home-swarm-card="sw.workId"
                        @click="follow($event, swarmHref(sw.workId))"
                    >
                        <div class="flex flex-col gap-2">
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-mono text-[12px] font-semibold tabular-nums text-[var(--accent-main)]">
                                    {{ sw.workNumber }}
                                </span>
                                <span class="nbdev-status-chip" :class="swarmPhaseChipClass(sw)">
                                    <span class="nbdev-status-dot" aria-hidden="true" />
                                    {{ formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).label }}
                                </span>
                            </div>
                            <div>
                                <div class="line-clamp-2 text-[14px] font-semibold leading-[1.35] text-[var(--text-main)]">
                                    {{ sw.title }}
                                </div>
                                <div class="mt-1 truncate text-[12px] tabular-nums text-[var(--text-muted)]">
                                    {{ describeSwarmPosture(sw) }}
                                </div>
                            </div>
                        </div>

                        <div>
                            <div class="mb-1.5 flex items-center justify-between text-[11.5px] tabular-nums">
                                <span class="text-[var(--text-muted)]">
                                    预算余量 {{ sw.budgetAvailable }}/{{ sw.budgetTotal }}
                                </span>
                                <span
                                    v-if="sw.needsOwnerCount > 0"
                                    class="font-semibold nbdev-warn"
                                >{{ sw.needsOwnerCount }} 项待拍板</span>
                                <span
                                    v-else-if="sw.auditCrCount > 0"
                                    class="font-medium text-[var(--accent-main)]"
                                >{{ sw.auditCrCount }} 原语待查重</span>
                                <span v-else class="text-[var(--text-muted)]">进入总控台 →</span>
                            </div>
                            <div class="nbdev-budget-track">
                                <div
                                    class="nbdev-budget-fill"
                                    :style="{
                                        width: `${budgetFillPercent(sw)}%`,
                                        background:
                                            sw.lifecyclePhase === 'running'
                                                ? 'var(--status-success)'
                                                : sw.needsOwnerCount > 0
                                                    ? 'var(--status-warning)'
                                                    : 'var(--accent-main)',
                                    }"
                                />
                            </div>
                        </div>
                    </a>
                </div>
            </section>

            <!-- 区块 3：最近交过 -->
            <section class="nbdev-stack" aria-labelledby="recent-submitted-title">
                <h2 id="recent-submitted-title" class="nbdev-heading flex items-center gap-2">
                    最近交过<span class="nbdev-secondary nbdev-num font-normal">{{ recentSubmitted.length }}</span>
                </h2>
                <WriteResult v-if="notifyActions.notice.value" :notice="notifyActions.notice.value" @dismiss="notifyActions.notice.value = null" />
                <div class="nbdev-paper-card overflow-hidden">
                    <RecentSubmittedList
                        :items="recentSubmitted"
                        :jobs="notify.data.value?.jobs ?? []"
                        :notify-pending="notifyActions.pending.value"
                        @navigate="navigate"
                        @notify="(job, target) => notifyActions.request(job, target)"
                        @replaced="(job) => notifyActions.openReplaced(job)"
                    />
                </div>
            </section>

            <!-- 区块 4：Work 卡片网格 -->
            <section class="nbdev-stack" aria-labelledby="works-title">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 id="works-title" class="nbdev-heading">Work</h2>
                    <ActionLink href="/live/sessions" icon="i-lucide-terminal" @navigate="navigate">{{ sessionLine }}</ActionLink>
                </div>
                <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <WorkCard v-for="work in current" :key="work.workId" :work="work" :session-titles="overview.data.value.sessionTitles" @navigate="navigate" />
                </div>
                <p v-if="current.length === 0" class="nbdev-empty">最近 {{ STALE_DAYS }} 天没有在动的 Work</p>
                <div v-if="rest.length > 0" class="nbdev-stack">
                    <Button
                        variant="ghost"
                        size="sm"
                        :icon-class="showRest ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                        class="self-start"
                        :aria-expanded="showRest"
                        @click="showRest = !showRest"
                    >
                        其余 {{ rest.length }} 个 Work（完成、搁置或超过 {{ STALE_DAYS }} 天没有更新）
                    </Button>
                    <div v-if="showRest" class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        <WorkCard v-for="work in rest" :key="work.workId" :work="work" :session-titles="overview.data.value.sessionTitles" @navigate="navigate" />
                    </div>
                </div>
            </section>
        </template>

        <DeveloperMessageDialog
            :open="notifyActions.compose.value !== null"
            :compose="notifyActions.compose.value"
            :pending="notifyActions.pending.value"
            @send="(job, target, text) => notifyActions.deliver(job, target, text)"
            @skip="(job) => notifyActions.skip(job)"
            @cancel="notifyActions.compose.value = null"
        />
        <ScreenConfirmDialog
            :open="notifyActions.confirm.value !== null"
            :title="notifyActions.confirm.value?.title ?? ''"
            :message="notifyActions.confirm.value?.message ?? ''"
            :screen="notifyActions.confirm.value?.screen ?? null"
            :confirm-label="notifyActions.confirm.value?.confirmLabel ?? '确认'"
            :run="runNotifyConfirm"
            @cancel="notifyActions.confirm.value = null"
        />
    </PageShell>
</template>
