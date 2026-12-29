<script setup lang="ts">
import {computed} from "vue";
import {useRouter} from "vue-router";
import {relativeTime} from "../host/format.js";
import {useAgentDetails} from "../host/live-agent.js";
import {formatSwarmPhase} from "../host/nav.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {artifactHref, isPlainClick, swarmHref, taskHref, workHref} from "../host/routes.js";
import type {LiveAgent, NowData, NowDeliveredItem, NowWaitingItem} from "../host/types.js";
import LiveAgentList from "../parts/LiveAgentList.vue";
import LoadState from "../parts/LoadState.vue";
import PageShell from "../parts/PageShell.vue";

/** “此刻”（`/now`）：等你拍板、正在干活、刚交付、编排项目，全部来自 `GET /api/now`，只读。契约见同名 .md。 */
const router = useRouter();
const now = useResource<NowData>(() => "/api/now", ["now", "records", "activity"]);
const details = useAgentDetails();
const data = computed(() => now.data.value);

type RecordItem = Exclude<NowWaitingItem, {kind: "agent"}>;
type Row = {key: string; title: string; sub: string; href: string | null; icon: string};

function recordRow(item: RecordItem): Row {
    if (item.kind === "board") {
        return {
            key: `board:${item.workId}/${item.taskId}/${item.artifactId}`, title: item.title ?? item.artifactId,
            sub: `${item.workId.slice(0, 6)} · ${item.taskId.split("-")[0]} · ${item.questionCount} 题待答`,
            href: artifactHref(item.workId, item.taskId, item.artifactId), icon: "i-lucide-layers",
        };
    }
    if (item.kind === "conflict") return {key: `conflict:${item.label}`, title: `编号撞了：${item.label}`, sub: item.ids.join("、"), href: null, icon: "i-lucide-triangle-alert"};
    return {
        key: `swarm:${item.workId}:${item.item.kind}:${item.item.id}`, title: item.item.title,
        sub: [item.swarmTitle, item.item.detail].filter(Boolean).join(" · "), href: swarmHref(item.workId), icon: "i-lucide-network",
    };
}
const waitingRows = computed(() => (data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" ? [] : [recordRow(item)])));
const waitingAgents = computed<LiveAgent[]>(() => (data.value?.waitingForOwner ?? []).flatMap((item) => (item.kind === "agent" ? [item.agent] : [])));

function deliveredRow(item: NowDeliveredItem): Row & {at: string; done: boolean | null} {
    if (item.kind === "board") {
        return {
            key: `board:${item.workId}/${item.taskId ?? "-"}/${item.artifactId}`, title: item.title ?? item.artifactId,
            sub: `${item.workId.slice(0, 6)}${item.taskId ? ` · ${item.taskId.split("-")[0]}` : ""}${item.waiting > 0 ? ` · ${item.waiting} 题待答` : ""}`,
            href: artifactHref(item.workId, item.taskId, item.artifactId), icon: "i-lucide-layers", at: item.at, done: null,
        };
    }
    const href = item.workId === null ? null : item.taskId === null ? workHref(item.workId) : taskHref(item.workId, item.taskId);
    return {key: `branch:${item.branch}`, title: item.subject, sub: `${item.branch} · ${item.sha.slice(0, 8)}`, href, icon: "i-lucide-git-branch", at: item.at, done: item.merged};
}
const deliveredRows = computed(() => (data.value?.recentDelivered ?? []).map(deliveredRow));

const orca = computed(() => data.value?.sources.orca ?? null);
const git = computed(() => data.value?.sources.git ?? null);
/** 来源读不到时写原因与上次读到的时间；这时的列表是旧的或空的，不能让人当成“没有代理在动”。 */
const sourceTrouble = computed(() => [
    ...(orca.value && !orca.value.available ? [{name: "Orca", ...orca.value}] : []),
    ...(git.value && !git.value.available ? [{name: "Git", ...git.value}] : []),
]);

function chipClass(tone: string): string {
    return tone === "running" ? "nbdev-chip-running" : tone === "warning" ? "nbdev-chip-warning" : tone === "info" ? "nbdev-chip-info" : "nbdev-chip-neutral";
}
function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    navigate(href);
}
const navigate = (href: string) => void router.push(href);
</script>

<template>
    <PageShell :crumbs="[{label: '首页', href: '/'}, {label: '此刻'}]" title="此刻" @navigate="navigate">
        <LoadState v-bind="loadStateOf(now)" label="正在读取此刻的代理" @retry="now.reload()" />

        <template v-if="data">
            <p v-for="source in sourceTrouble" :key="source.name" role="status" class="nbdev-hint nbdev-hint-warn flex flex-wrap items-center gap-2" :data-now-source-error="source.name">
                <span class="i-lucide-unplug nbdev-warn size-3.5" aria-hidden="true" />
                <span class="min-w-0 break-words">读不到 {{ source.name }}<template v-if="source.error">：{{ source.error }}</template>。{{ source.fetchedAt ? `下面是${relativeTime(source.fetchedAt)}读到的` : "还没有读到过" }}</span>
            </p>

            <section class="nbdev-stack" aria-labelledby="now-waiting" data-now-section="waiting">
                <h2 id="now-waiting" class="nbdev-heading flex items-center gap-2">等你拍板<span class="nbdev-num font-normal" :class="data.waitingForOwner.length > 0 ? 'nbdev-warn' : 'nbdev-secondary'">{{ data.waitingForOwner.length }}</span></h2>
                <div class="nbdev-paper-card overflow-hidden">
                    <p v-if="data.waitingForOwner.length === 0" class="nbdev-empty m-0 px-4 py-5 text-center">没有等你拍板的事</p>
                    <div v-if="waitingAgents.length > 0" :class="waitingRows.length > 0 ? 'border-b border-[var(--divider)]' : ''">
                        <LiveAgentList :agents="waitingAgents" :open-id="details.openId.value" :tail="details.tail.value" :diff="details.diff.value" :error="details.error.value" @toggle="details.toggle" @navigate="navigate" />
                    </div>
                    <ul v-if="waitingRows.length > 0" class="m-0 list-none p-0">
                        <li v-for="row in waitingRows" :key="row.key" class="border-b border-[var(--divider)] last:border-b-0">
                            <component :is="row.href ? 'a' : 'div'" :href="row.href ?? undefined" class="now-row" @click="row.href && follow($event, row.href)">
                                <span class="size-4 shrink-0 text-[var(--text-muted)]" :class="row.icon" aria-hidden="true" />
                                <span class="min-w-0 flex-1">
                                    <span class="block truncate font-semibold">{{ row.title }}</span>
                                    <span class="now-sub">{{ row.sub }}</span>
                                </span>
                                <span v-if="row.href" class="i-lucide-chevron-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                            </component>
                        </li>
                    </ul>
                </div>
            </section>

            <section class="nbdev-stack" aria-labelledby="now-working" data-now-section="working">
                <h2 id="now-working" class="nbdev-heading flex items-center gap-2">
                    正在干活<span v-if="orca?.available" class="nbdev-secondary nbdev-num font-normal">{{ data.workingNow.length }}</span>
                </h2>
                <div class="nbdev-paper-card overflow-hidden">
                    <LiveAgentList v-if="data.workingNow.length > 0" :agents="data.workingNow" :open-id="details.openId.value" :tail="details.tail.value" :diff="details.diff.value" :error="details.error.value" @toggle="details.toggle" @navigate="navigate" />
                    <p v-else class="nbdev-empty m-0 px-4 py-5 text-center">{{ orca?.available ? "没有代理在动" : "读不到 Orca，不知道有没有代理在动" }}</p>
                </div>
            </section>

            <section class="nbdev-stack" aria-labelledby="now-delivered" data-now-section="delivered">
                <h2 id="now-delivered" class="nbdev-heading flex items-center gap-2">刚交付<span class="nbdev-secondary nbdev-num font-normal">{{ data.deliveredTotal }}</span><span class="nbdev-secondary text-[length:var(--text-xs)] font-normal">24 小时内</span></h2>
                <div class="nbdev-paper-card overflow-hidden">
                    <p v-if="deliveredRows.length === 0" class="nbdev-empty m-0 px-4 py-5 text-center">{{ git?.available ? "24 小时内没有交付" : "读不到 Git，不知道有没有新提交" }}</p>
                    <ul v-else class="m-0 list-none p-0">
                        <li v-for="row in deliveredRows" :key="row.key" class="border-b border-[var(--divider)] last:border-b-0">
                            <component :is="row.href ? 'a' : 'div'" :href="row.href ?? undefined" class="now-row" @click="row.href && follow($event, row.href)">
                                <span class="size-4 shrink-0 text-[var(--text-muted)]" :class="row.icon" aria-hidden="true" />
                                <span class="min-w-0 flex-1">
                                    <span class="block truncate font-semibold">{{ row.title }}</span>
                                    <span class="now-sub">{{ row.sub }}</span>
                                </span>
                                <span v-if="row.done !== null" class="nbdev-status-chip shrink-0" :class="row.done ? 'nbdev-chip-running' : 'nbdev-chip-neutral'">{{ row.done ? "已合入" : "未合入" }}</span>
                                <span class="shrink-0 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">{{ relativeTime(row.at) }}</span>
                            </component>
                        </li>
                    </ul>
                    <p v-if="data.deliveredTotal > deliveredRows.length" class="nbdev-secondary m-0 border-t border-[var(--divider)] px-4 py-2 text-[length:var(--text-xs)]">只列最新 {{ deliveredRows.length }} 条</p>
                </div>
            </section>

            <section v-if="data.swarms.length > 0" class="nbdev-stack" aria-labelledby="now-swarms" data-now-section="swarms">
                <h2 id="now-swarms" class="nbdev-heading flex items-center gap-2">编排项目<span class="nbdev-secondary nbdev-num font-normal">{{ data.swarms.length }}</span></h2>
                <div class="nbdev-paper-card overflow-hidden">
                    <ul class="m-0 list-none p-0">
                        <li v-for="sw in data.swarms" :key="sw.workId" class="border-b border-[var(--divider)] last:border-b-0">
                            <a :href="swarmHref(sw.workId)" class="now-row" :data-now-swarm="sw.workId" @click="follow($event, swarmHref(sw.workId))">
                                <span class="i-lucide-network size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                <span class="min-w-0 flex-1">
                                    <span class="block truncate font-semibold">{{ sw.workNumber }} · {{ sw.title }}</span>
                                    <span class="now-sub">
                                        {{ orca?.available ? `在动 ${sw.liveAgentCount}` : "读不到 Orca" }} · 已交稿 {{ sw.deliveredNodes }}/{{ sw.totalNodes }} · 已合入 {{ sw.mergedNodes }}/{{ sw.trainTotal }} · {{ sw.source === "live-ledger" ? "账本" : "配置" }}更新于{{ relativeTime(sw.updatedAt) }}
                                    </span>
                                </span>
                                <span class="nbdev-status-chip shrink-0" :class="chipClass(formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).tone)">{{ formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).label }}</span>
                            </a>
                        </li>
                    </ul>
                </div>
            </section>
        </template>
    </PageShell>
</template>

<style scoped>
.now-row {
    display: flex;
    min-width: 0;
    min-height: 44px;
    align-items: center;
    gap: 10px;
    padding: 8px 16px;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-decoration: none;
}
a.now-row:hover {
    background: var(--bg-hover);
}
a.now-row:focus-visible {
    outline: 2px solid var(--accent-main);
    outline-offset: -2px;
}
.now-sub {
    display: block;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
