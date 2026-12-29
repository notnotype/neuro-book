<script setup lang="ts">
import {Spinner} from "@notnotype/nb-ui/components";
import {isPlainClick, swarmHref, taskHref, workHref} from "../host/routes.js";
import type {AgentTailData, DiffStatData, LiveAgent} from "../host/types.js";

/** 一列正在跑的代理，点一行看最近输出与改动。此刻页与蜂群页共用；契约见同名 .md。 */
defineProps<{
    agents: readonly LiveAgent[];
    openId: string | null;
    tail: AgentTailData | null;
    diff: DiffStatData | null;
    error: string | null;
}>();
const emit = defineEmits<{toggle: [agent: LiveAgent]; navigate: [href: string]}>();

const nameOf = (agent: LiveAgent) => agent.title ?? agent.branch ?? agent.agentType;
/** 显示归属时蜂群在前：它在蜂群里的位置比 Task 号更能说明它在做哪一块。 */
function placeOf(agent: LiveAgent): {label: string; href: string} | null {
    if (agent.swarmWorkId !== null) return {label: `${agent.swarmWorkId.slice(0, 6)}${agent.nodeId ? ` · ${agent.nodeId}` : ""}`, href: swarmHref(agent.swarmWorkId)};
    if (agent.workId !== null && agent.taskId !== null) return {label: `${agent.workId.slice(0, 6)} · ${agent.taskId.split("-")[0]}`, href: taskHref(agent.workId, agent.taskId)};
    if (agent.workId !== null) return {label: agent.workId.slice(0, 6), href: workHref(agent.workId)};
    return null;
}
function timeOf(agent: LiveAgent): string {
    if (agent.state === "waiting") return agent.quietMinutes === null ? "等你" : `等了 ${agent.quietMinutes} 分钟`;
    return agent.runningMinutes === null ? "" : agent.runningMinutes < 1 ? "刚开始" : `已跑 ${agent.runningMinutes} 分钟`;
}
function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <ul class="m-0 list-none p-0">
        <li v-for="agent in agents" :key="agent.sessionId" class="border-b border-[var(--divider)] last:border-b-0" :data-live-agent="agent.sessionId">
            <div class="flex min-w-0 items-center gap-2 pr-4">
                <button
                    type="button"
                    class="live-row nb-ui-focus-ring"
                    :aria-expanded="openId === agent.sessionId"
                    @click="emit('toggle', agent)"
                >
                    <span class="size-2 shrink-0 rounded-full" :class="agent.state === 'waiting' ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-success)]'" aria-hidden="true" />
                    <span class="min-w-0 flex-1">
                        <span class="block truncate font-semibold">{{ nameOf(agent) }}</span>
                        <span class="block truncate text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                            {{ [agent.agentType, agent.action, timeOf(agent)].filter(Boolean).join(" · ") }}
                        </span>
                    </span>
                    <span class="i-lucide-chevron-right size-4 shrink-0 text-[var(--text-muted)] transition-transform [transition-duration:var(--motion-fast)]" :class="openId === agent.sessionId ? 'rotate-90' : ''" aria-hidden="true" />
                </button>
                <a
                    v-if="placeOf(agent)"
                    :href="placeOf(agent)!.href"
                    class="nb-ui-focus-ring shrink-0 rounded-[var(--radius-control)] text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-main)] hover:underline"
                    @click="follow($event, placeOf(agent)!.href)"
                >{{ placeOf(agent)!.label }}</a>
                <span v-else class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-muted)]">未归属</span>
            </div>

            <div v-if="openId === agent.sessionId" class="grid gap-3 bg-[var(--bg-subtle)] px-4 py-3 text-[length:var(--text-xs)] md:grid-cols-2" :data-live-agent-detail="agent.sessionId">
                <p v-if="error" role="alert" class="nbdev-danger m-0 md:col-span-2">{{ error }}</p>
                <section class="min-w-0">
                    <h3 class="m-0 mb-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">最近输出</h3>
                    <Spinner v-if="!tail && !error" size="sm" label="正在读取最近输出" />
                    <template v-else-if="tail">
                        <p v-if="!tail.available" class="nbdev-warn m-0">{{ tail.error ?? "读不到这个会话的输出" }}</p>
                        <p v-else-if="tail.entries.length === 0" class="nbdev-secondary m-0">还没有输出</p>
                        <ol v-else class="nbdev-scroll-y m-0 flex max-h-64 list-none flex-col gap-1.5 p-0" tabindex="0" aria-label="最近输出">
                            <li v-for="(entry, index) in tail.entries" :key="index" class="min-w-0 break-words">
                                <template v-if="entry.kind === 'message'">{{ entry.text }}</template>
                                <span v-else class="font-mono text-[var(--text-muted)]">{{ entry.name }}<template v-if="entry.state"> · {{ entry.state }}</template></span>
                            </li>
                        </ol>
                    </template>
                </section>
                <section class="min-w-0">
                    <h3 class="m-0 mb-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">相对 master 的改动</h3>
                    <p v-if="agent.checkoutKey === null" class="nbdev-secondary m-0">这个会话没有对应的工作树</p>
                    <Spinner v-else-if="!diff && !error" size="sm" label="正在读取改动" />
                    <template v-else-if="diff">
                        <p v-if="diff.error || diff.timedOut" class="nbdev-warn m-0">{{ diff.error ?? "统计超时" }}</p>
                        <template v-else>
                            <p class="m-0 tabular-nums">
                                {{ diff.fileCount }} 个文件
                                <span class="nbdev-ok">+{{ diff.added }}</span>
                                <span class="nbdev-danger">−{{ diff.removed }}</span>
                                <template v-if="diff.tracked || diff.untracked"> · 未提交 {{ (diff.tracked ?? 0) + (diff.untracked ?? 0) }}</template>
                            </p>
                            <ul v-if="diff.files.length > 0" class="nbdev-scroll-y m-0 mt-1.5 max-h-56 list-none p-0" tabindex="0" aria-label="改动的文件">
                                <li v-for="file in diff.files" :key="file.path" class="flex min-w-0 items-baseline gap-2 tabular-nums">
                                    <span class="min-w-0 flex-1 truncate font-mono" :title="file.path">{{ file.path }}</span>
                                    <span v-if="file.added !== null" class="nbdev-ok shrink-0">+{{ file.added }}</span>
                                    <span v-if="file.removed !== null" class="nbdev-danger shrink-0">−{{ file.removed }}</span>
                                </li>
                            </ul>
                            <p v-if="diff.truncated" class="nbdev-secondary m-0 mt-1">还有 {{ diff.fileCount - diff.files.length }} 个文件</p>
                        </template>
                    </template>
                </section>
            </div>
        </li>
    </ul>
</template>

<style scoped>
.live-row {
    display: flex;
    min-width: 0;
    min-height: 44px;
    flex: 1 1 auto;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 8px 16px;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
}
.live-row:hover {
    background: var(--bg-hover);
}
</style>
