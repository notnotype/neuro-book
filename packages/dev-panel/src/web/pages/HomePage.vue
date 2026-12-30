<script setup lang="ts">
import {Button, ViewSwitch, type ViewSwitchOption} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";
import {useRouter} from "vue-router";
import {daysSince, HERDR_STATUS_LABEL, relativeTime} from "../host/format.js";
import {groupInbox, pendingCount} from "../host/inbox.js";
import {byAttention, formatSwarmPhase} from "../host/nav.js";
import {attentionCount, useNotifyActions} from "../host/notify-actions.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {readAnswerDraftSummary, type AnswerDraftSummary} from "../host/prefs.js";
import {isPlainClick, nowHref, swarmHref} from "../host/routes.js";
import type {LiveAgent, NotifyData, NowData, Overview, OverviewWork, SwarmSummary} from "../host/types.js";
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
 * 首页与收件箱：顶上一行“此刻”直连 `/now`，下面依次是等你拍板、蜂群、最近交过、Work。
 * 等你拍板的总数与左轨、此刻页同一个口径（`pendingCount`）；筛选只分来源，各项相加等于总数。
 */
type InboxFilter = "all" | "review" | "swarm" | "agent";

const router = useRouter();
const overview = useResource<Overview>(() => "/api/overview", ["records", "activity", "now"]);
const now = useResource<NowData>(() => "/api/now", ["now", "records"]);
const STALE_DAYS = 30;
const showRest = ref(false);
const inboxFilter = ref<InboxFilter>("all");

const sorted = computed(() => [...(overview.data.value?.works ?? [])].sort(byAttention));
const notify = useResource<NotifyData>(() => "/api/notify", ["notify", "sessions"]);
const notifyActions = useNotifyActions(() => notify.reload());
const attention = computed(() => attentionCount(notify.data.value));

const inboxRows = computed(() => groupInbox(overview.data.value?.inbox ?? []));
const swarms = computed<SwarmSummary[]>(() => overview.data.value?.swarms ?? []);
const pendingSwarms = computed<SwarmSummary[]>(() => swarms.value.filter((sw) => sw.needsOwnerCount > 0));
const swarmItemCount = computed(() => pendingSwarms.value.reduce((sum, sw) => sum + sw.needsOwnerCount, 0));
const waitingAgents = computed<LiveAgent[]>(() => (now.data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" ? [item.agent] : [])));
const totalPending = computed(() => pendingCount(overview.data.value) ?? 0);

const inboxFilterOptions = computed<ViewSwitchOption[]>(() => [
    {value: "all", label: "全部", iconClass: "i-lucide-inbox", count: totalPending.value},
    {value: "review", label: "评审稿", iconClass: "i-lucide-layers", count: inboxRows.value.length},
    {value: "swarm", label: "蜂群", iconClass: "i-lucide-network", count: swarmItemCount.value},
    ...(waitingAgents.value.length > 0 ? [{value: "agent", label: "代理", iconClass: "i-lucide-terminal", count: waitingAgents.value.length}] : []),
]);
const shows = (kind: Exclude<InboxFilter, "all">) => inboxFilter.value === "all" || inboxFilter.value === kind;
const shownSwarms = computed(() => (shows("swarm") ? pendingSwarms.value : []));
const shownAgents = computed(() => (shows("agent") ? waitingAgents.value : []));
const shownInbox = computed(() => (shows("review") ? overview.data.value?.inbox ?? [] : []));
const nothingShown = computed(() => shownSwarms.value.length + shownAgents.value.length + shownInbox.value.length === 0);

/** “此刻”一行：读不到 Orca 时不写“在动 0”。 */
const nowLine = computed(() => {
    const counts = overview.data.value?.nowCounts;
    const working = counts?.orcaAvailable ? counts.workingCount : null;
    const delivered = now.data.value?.deliveredTotal ?? null;
    return {
        working,
        text: [working === null ? "读不到 Orca" : `在动 ${working}`, `等你 ${totalPending.value}`, ...(delivered === null ? [] : [`刚交付 ${delivered}`])],
    };
});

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

function swarmPhaseChipClass(sw: SwarmSummary): string {
    const tone = formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).tone;
    if (tone === "running") return "nbdev-chip-running";
    if (tone === "warning") return "nbdev-chip-warning";
    if (tone === "info") return "nbdev-chip-info";
    return "nbdev-chip-neutral";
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
    <PageShell :crumbs="[{label: '首页与收件箱'}]" title="首页与收件箱">
        <LoadState v-bind="loadStateOf(overview)" label="正在读取 Work 与待审列表" @retry="overview.reload()" />

        <template v-if="overview.data.value">
            <a :href="nowHref()" class="nbdev-now-strip nb-ui-focus-ring" data-home-now="true" @click="follow($event, nowHref())">
                <span class="size-2 shrink-0 rounded-full" :class="nowLine.working ? 'nbdev-now-dot' : 'bg-[var(--text-muted)]'" aria-hidden="true" />
                <span class="font-semibold">此刻</span>
                <span class="min-w-0 flex-1 truncate tabular-nums text-[var(--text-secondary)]">{{ nowLine.text.join(" · ") }}</span>
                <span class="i-lucide-chevron-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </a>

            <!-- 等你拍板 -->
            <section class="nbdev-stack" aria-labelledby="inbox-title">
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                    <h2 id="inbox-title" class="nbdev-heading flex items-center gap-2">
                        等你拍板
                        <span class="nbdev-num text-[13px] font-semibold" :class="totalPending > 0 ? 'nbdev-warn' : 'nbdev-secondary font-normal'">
                            {{ totalPending }}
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
                    <ul
                        v-if="shownSwarms.length > 0"
                        class="flex flex-col"
                        :class="shownAgents.length + shownInbox.length > 0 ? 'border-b border-[var(--divider)]' : ''"
                    >
                        <li
                            v-for="(sw, index) in shownSwarms"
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
                                            {{ sw.needsOwnerCount }} 件等你
                                        </span>
                                    </span>
                                    <span class="min-w-0 truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                        {{ sw.ownerItems.slice(0, 3).map((item) => item.title).join("；") }}<template v-if="sw.ownerItems.length > 3">；等 {{ sw.ownerItems.length }} 件</template>
                                    </span>
                                    <span class="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                                        {{ sw.workId }}<template v-if="sw.updatedAt"> · 更新于 {{ relativeTime(sw.updatedAt) }}</template>
                                    </span>
                                </span>
                                <span
                                    class="inline-flex h-7 shrink-0 items-center justify-center self-end rounded-[var(--radius-button-sm)] px-2.5 text-[length:var(--text-xs)] font-medium sm:self-center"
                                    :class="index === 0 ? 'bg-[var(--accent-main)] text-[var(--text-inverse)]' : 'border border-[var(--control-outline)] bg-[var(--bg-panel)] text-[var(--text-main)]'"
                                    aria-hidden="true"
                                >
                                    去看
                                </span>
                            </a>
                        </li>
                    </ul>

                    <ul v-if="shownAgents.length > 0" class="flex flex-col" :class="shownInbox.length > 0 ? 'border-b border-[var(--divider)]' : ''">
                        <li v-for="agent in shownAgents" :key="agent.sessionId" class="border-b border-[var(--divider)] last:border-b-0">
                            <a :href="nowHref()" class="flex min-w-0 items-center gap-2 px-4 py-3 no-underline transition-colors [transition-duration:var(--motion-fast)] hover:bg-[var(--overlay-item-active)]" :data-inbox-agent="agent.sessionId" @click="follow($event, nowHref())">
                                <span class="size-2 shrink-0 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />
                                <span class="min-w-0 flex-1 truncate font-semibold text-[var(--text-main)]">{{ agent.title ?? agent.branch ?? agent.agentType }}</span>
                                <span class="shrink-0 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">{{ agent.agentType }}<template v-if="agent.quietMinutes !== null"> · 停了 {{ agent.quietMinutes }} 分钟</template></span>
                            </a>
                        </li>
                    </ul>
                    <p v-if="nothingShown" class="nbdev-empty px-4 py-6 text-center text-[length:var(--text-sm)]">没有等你拍板的事</p>
                    <InboxList
                        v-if="shownInbox.length > 0"
                        :items="shownInbox"
                        :session-titles="overview.data.value.sessionTitles"
                        :drafts="draftSummaries"
                        :lead="shownSwarms.length === 0"
                        @navigate="navigate"
                    />
                </div>
            </section>

            <!-- 蜂群 -->
            <section v-if="swarms.length > 0" class="nbdev-stack" aria-labelledby="home-swarms-title" data-home-swarms="true">
                <h2 id="home-swarms-title" class="nbdev-heading flex items-center gap-2">
                    蜂群<span class="nbdev-secondary nbdev-num font-normal">{{ swarms.length }}</span>
                </h2>

                <div class="nbdev-home-swarm-grid" :data-single="swarms.length === 1 || undefined">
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
                            </div>
                        </div>

                        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums">
                            <span class="font-medium text-[var(--text-main)]">已交稿 {{ sw.deliveredNodes }}/{{ sw.totalNodes }} · 已合入 {{ sw.mergedNodes }}/{{ sw.trainTotal }}</span>
                            <span class="text-[11.5px] text-[var(--text-muted)]">调用已用 {{ Math.max(0, sw.budgetTotal - sw.budgetAvailable) }}/{{ sw.budgetTotal }}</span>
                        </div>
                    </a>
                </div>
            </section>

            <!-- 最近交过 -->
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

            <!-- Work 卡片 -->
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

<style scoped>
.nbdev-now-strip {
    display: flex;
    min-height: 40px;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    border-radius: var(--radius-button-lg);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: 13px;
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-now-strip:hover {
    background: var(--bg-hover);
}
.nbdev-now-dot {
    background: var(--status-success);
}
</style>
