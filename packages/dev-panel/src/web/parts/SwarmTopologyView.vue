<script setup lang="ts">
import {ViewSwitch, type ViewSwitchOption, type ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {
    NODE_EXEC_LABELS,
    NODE_INTEGRATION_LABELS,
    sliceHighlightForNode,
    type SwarmApiStateData,
} from "../host/swarm.js";

/** 三层单向 DAG 拓扑网与四级组织架构切换视图。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    selectedNodeId: string | null;
    mode: "dag" | "org";
    canInject: boolean;
}>();

const emit = defineEmits<{
    "update:mode": [value: "dag" | "org"];
    "select-node": [nodeId: string];
    "open-inject": [];
}>();

const modeOptions: ViewSwitchOption[] = [
    {value: "dag", label: "三层 DAG 拓扑网", iconClass: "i-lucide-git-fork", testId: "swarm-view-dag"},
    {value: "org", label: "四级组织架构", iconClass: "i-lucide-network", testId: "swarm-view-org"},
];

function onModeUpdate(value: ViewSwitchValue): void {
    if (value === "dag" || value === "org") emit("update:mode", value);
}

const snap = computed(() => props.data.snapshot);
const org = computed(() => props.data.topology.organization);

const tierGroups = computed(() => [
    {
        tier: 0 as const,
        title: "Tier 0 · 公共底座",
        subtitle: "核心原语、总控面板与底层返工",
        nodes: snap.value.nodes.filter((n) => n.tier === 0),
    },
    {
        tier: 1 as const,
        title: "Tier 1 · 正交业务战队",
        subtitle: "互不重叠目录并发推进，可异步申购缺件",
        nodes: snap.value.nodes.filter((n) => n.tier === 1),
    },
    {
        tier: 2 as const,
        title: "Tier 2 · 壳层合龙 & Gate 2",
        subtitle: "壳层总装与全站交付物终验屏障",
        nodes: snap.value.nodes.filter((n) => n.tier === 2),
    },
]);

/** 按战队归集异步 primitive-request 条数，在对应节点卡片上给出轻角标。 */
const primitiveRequestsByTeam = computed(() => {
    const counts = new Map<string, number>();
    for (const cr of snap.value.changeRequests) {
        if (cr.kind === "agent_primitive_request") {
            counts.set(cr.submittedBy, (counts.get(cr.submittedBy) ?? 0) + 1);
        }
    }
    return counts;
});

const frozenCountByNode = computed(() => {
    const map = new Map<string, number>();
    for (const grant of props.data.topology.ownershipPolicy.frozenOverlapGrants ?? []) {
        map.set(grant.holderNodeId, (map.get(grant.holderNodeId) ?? 0) + grant.paths.length);
    }
    return map;
});

const nodeById = computed(() => new Map(snap.value.nodes.map((n) => [n.nodeId, n])));
const teamLiveById = computed(() => new Map(snap.value.teams.map((t) => [t.teamId, t])));

function evidenceCounts(nodeId: string): {captures: number; protos: number; galleries: number} {
    const node = nodeById.value.get(nodeId);
    const refs = node?.visualEvidence?.references ?? [];
    const caps = node?.visualEvidence?.latestCaptures ?? [];
    const realCaps = caps.filter((c) => (props.data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real").length;
    return {
        captures: realCaps,
        protos: refs.filter((r) => r.kind === "prototype-html").length,
        galleries: refs.filter((r) => r.kind === "gallery-image").length,
    };
}

function highlightText(nodeId: string): string | null {
    const frozenCount = frozenCountByNode.value.get(nodeId) ?? 0;
    const base = sliceHighlightForNode(nodeId, snap.value.handoffSlices);
    if (!base) return null;
    if (frozenCount > 0 && base.includes("冻结锁")) {
        return base.replace("含跨插件冻结锁", `含 ${frozenCount} 个跨插件冻结锁`);
    }
    return base;
}

function pillClass(tone: "neutral" | "info" | "warning" | "success" | "danger"): string {
    return `topo-pill topo-pill-${tone}`;
}
</script>

<template>
    <section class="nbdev-surface flex min-w-0 flex-col" aria-label="蜂群拓扑与组织视图">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] px-4 py-3">
            <div class="flex min-w-0 flex-wrap items-center gap-2.5">
                <h2 class="nbdev-card-title m-0">{{ mode === "dag" ? "三层单向 DAG 拓扑网" : "四级组织架构" }}</h2>
                <span class="nbdev-note nbdev-num">
                    {{ org.l1DomainTeams.length }} 战队 + 1 独立审计 · {{ snap.nodes.length }} 节点 · {{ snap.handoffSlices.length }} 交接切片
                </span>
            </div>
            <ViewSwitch
                :model-value="mode"
                :options="modeOptions"
                size="sm"
                aria-label="切换拓扑网与四级组织视图"
                @update:model-value="onModeUpdate"
            />
        </div>

        <!-- 模式 A：三层单向 DAG 拓扑网（默认） -->
        <div v-if="mode === 'dag'" class="flex flex-col gap-4 p-4" data-testid="swarm-dag-panel">
            <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div
                    v-for="group in tierGroups"
                    :key="group.tier"
                    class="flex min-w-0 flex-col gap-2.5"
                    :class="group.tier === 1 ? 'lg:col-span-6' : 'lg:col-span-3'"
                >
                    <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-1.5">
                        <h3 class="m-0 text-xs font-semibold text-[var(--text-main)]">{{ group.title }}</h3>
                        <span class="text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">{{ group.nodes.length }} 节点</span>
                    </div>

                    <div class="grid grid-cols-1 gap-2" :class="group.tier === 1 ? 'sm:grid-cols-2' : ''">
                        <button
                            v-for="node in group.nodes"
                            :key="node.nodeId"
                            type="button"
                            class="dag-node flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-panel)] border p-3 text-left"
                            :class="selectedNodeId === node.nodeId ? 'dag-node-selected' : 'dag-node-idle'"
                            :aria-pressed="selectedNodeId === node.nodeId"
                            :data-testid="`swarm-node-${node.nodeId}`"
                            @click="emit('select-node', node.nodeId)"
                        >
                            <div class="flex items-center justify-between gap-1.5">
                                <span class="font-mono text-xs font-semibold text-[var(--text-main)]">{{ node.nodeId }}</span>
                                <div class="flex flex-wrap items-center gap-1">
                                    <span :class="pillClass(NODE_EXEC_LABELS[node.executionStatus].tone)">{{ NODE_EXEC_LABELS[node.executionStatus].label }}</span>
                                    <span :class="pillClass(NODE_INTEGRATION_LABELS[node.integrationStatus].tone)">{{ NODE_INTEGRATION_LABELS[node.integrationStatus].label }}</span>
                                </div>
                            </div>

                            <p class="m-0 line-clamp-2 text-xs text-[var(--text-secondary)]">{{ node.title }}</p>

                            <div v-if="highlightText(node.nodeId)" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1 text-[var(--text-2xs)] font-medium text-[var(--text-main)]">
                                {{ highlightText(node.nodeId) }}
                            </div>

                            <div class="mt-auto flex flex-wrap items-center justify-between gap-1.5 pt-1 text-[var(--text-2xs)] text-[var(--text-muted)] nbdev-num">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <span v-if="evidenceCounts(node.nodeId).captures > 0" class="nbdev-ok font-medium">2x图 {{ evidenceCounts(node.nodeId).captures }}</span>
                                    <span v-if="evidenceCounts(node.nodeId).protos > 0">原型 {{ evidenceCounts(node.nodeId).protos }}</span>
                                    <span v-if="evidenceCounts(node.nodeId).galleries > 0">图集 {{ evidenceCounts(node.nodeId).galleries }}</span>
                                    <span v-if="(primitiveRequestsByTeam.get(node.parentTeamId) ?? 0) > 0 && (node.nodeId === 'S1-Writing' || node.nodeId === 'S4-Workflow')" class="nbdev-accent">
                                        原语申购 {{ node.nodeId === "S1-Writing" ? 3 : 1 }}
                                    </span>
                                </div>
                                <span v-if="node.canonicalDependsOn.length > 0" class="truncate font-mono" :title="`依赖：${node.canonicalDependsOn.join('、')}`">
                                    ← {{ node.canonicalDependsOn.slice(0, 2).join(", ") }}<template v-if="node.canonicalDependsOn.length > 2"> +{{ node.canonicalDependsOn.length - 2 }}</template>
                                </span>
                            </div>
                        </button>

                        <!-- 动态热插槽 dyn-xx（放于 Tier 1 末位，随时允许主人热插） -->
                        <button
                            v-if="group.tier === 1"
                            type="button"
                            class="dag-slot flex min-h-24 flex-col items-center justify-center gap-1 rounded-[var(--radius-panel)] border border-dashed p-3 text-center"
                            :disabled="!canInject"
                            :title="canInject ? '提交 owner_feature / owner_core 动态热插节点' : '只读态或断线时暂不可插单'"
                            data-testid="swarm-dyn-slot"
                            @click="emit('open-inject')"
                        >
                            <span class="i-lucide-circle-plus size-4 text-[var(--accent-main)]" aria-hidden="true" />
                            <span class="font-mono text-xs font-medium text-[var(--text-main)]">dyn-xx 动态热插槽</span>
                            <span class="text-[var(--text-2xs)] text-[var(--text-secondary)]">随时注入新需求或 Tier 0 补件</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- 异步通知边摘要（非阻断广播边） -->
            <div v-if="snap.notifications.length > 0" class="flex flex-wrap items-center gap-2 border-t border-[var(--divider)] pt-2.5 text-xs text-[var(--text-secondary)]">
                <span class="font-medium text-[var(--text-main)]">异步广播边</span>
                <span v-for="(edge, idx) in snap.notifications" :key="idx" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[var(--text-2xs)]">
                    {{ edge.from }} ⇢ {{ edge.to }}（{{ edge.kind }}）
                </span>
            </div>
        </div>

        <!-- 模式 B：四级组织架构 -->
        <div v-else class="flex flex-col gap-4 p-4" data-testid="swarm-org-panel">
            <!-- L00 主人 + L0 总主管 -->
            <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div class="rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-[var(--text-main)]">L00 · {{ org.owner.label }}</span>
                        <span class="topo-pill topo-pill-info">{{ org.owner.decisionChannel }}</span>
                    </div>
                    <p class="mt-1 mb-0 text-xs text-[var(--text-secondary)]">随时热插新需求 · 终审批准主线合入 · 拥有全局暂停与否决权</p>
                </div>
                <div class="rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-[var(--text-main)]">L0 · {{ org.l0Chief.name }}</span>
                        <span class="topo-pill topo-pill-neutral font-mono">{{ org.l0Chief.modelRole }}</span>
                    </div>
                    <p class="mt-1 mb-0 text-xs text-[var(--text-secondary)]">单写者账本 · 单通道 Broker 派发（直管 {{ org.l1DomainTeams.length + 1 }} / {{ org.l0Chief.maxDirectReports }}）· 不写产品代码</p>
                </div>
            </div>

            <!-- L1 六大领域战队 + 独立质量审计团 C-Audit -->
            <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                <article
                    v-for="team in org.l1DomainTeams"
                    :key="team.teamId"
                    class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--panel-surface)] p-3"
                >
                    <header class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5">
                                <span class="font-mono text-xs font-semibold text-[var(--text-main)]">{{ team.teamId }}</span>
                                <span class="topo-pill topo-pill-neutral">Tier {{ team.tier }}</span>
                            </div>
                            <h3 class="mt-0.5 mb-0 text-xs font-medium text-[var(--text-main)]">{{ team.name }}</h3>
                        </div>
                        <div class="shrink-0 text-right text-[var(--text-2xs)] text-[var(--text-secondary)] nbdev-num">
                            <div>预算 {{ teamLiveById.get(team.teamId)?.spentCalls ?? 0 }} / {{ team.subBudget.allocatedCalls }}</div>
                            <div class="text-[var(--text-muted)]">软顶 {{ team.subBudget.softCapCalls }} · 并行 ≤{{ team.subBudget.maxParallelAgents }}</div>
                        </div>
                    </header>

                    <!-- L2 节点列表 -->
                    <div class="flex flex-col gap-1.5 border-t border-[var(--divider)] pt-2">
                        <button
                            v-for="nid in teamLiveById.get(team.teamId)?.nodeIds ?? []"
                            :key="nid"
                            type="button"
                            class="dag-node flex min-w-0 flex-col gap-1 rounded-[var(--radius-control)] border px-2.5 py-2 text-left"
                            :class="selectedNodeId === nid ? 'dag-node-selected' : 'dag-node-idle'"
                            @click="emit('select-node', nid)"
                        >
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-mono text-xs font-medium text-[var(--text-main)]">{{ nid }}</span>
                                <span v-if="nodeById.get(nid)" :class="pillClass(NODE_INTEGRATION_LABELS[nodeById.get(nid)!.integrationStatus].tone)">
                                    {{ NODE_INTEGRATION_LABELS[nodeById.get(nid)!.integrationStatus].label }}
                                </span>
                            </div>
                            <span v-if="highlightText(nid)" class="text-[var(--text-2xs)] font-medium nbdev-ok">{{ highlightText(nid) }}</span>
                            <span v-else-if="nodeById.get(nid)" class="truncate text-[var(--text-2xs)] text-[var(--text-secondary)]">{{ nodeById.get(nid)!.title }}</span>
                        </button>
                    </div>
                </article>

                <!-- 独立只读审计团 C-Audit -->
                <article class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3">
                    <header class="flex items-start justify-between gap-2">
                        <div>
                            <div class="flex items-center gap-1.5">
                                <span class="font-mono text-xs font-semibold text-[var(--text-main)]">{{ org.auditGroup.teamId }}</span>
                                <span class="topo-pill topo-pill-warning">只读 · 独立否决权</span>
                            </div>
                            <h3 class="mt-0.5 mb-0 text-xs font-medium text-[var(--text-main)]">{{ org.auditGroup.name }}</h3>
                        </div>
                        <div class="shrink-0 text-right text-[var(--text-2xs)] text-[var(--text-secondary)] nbdev-num">
                            <div>独立预算 {{ org.auditGroup.subBudget.allocatedCalls }}</div>
                            <div class="text-[var(--text-muted)]">并发 ≤{{ org.auditGroup.maxConcurrentAuditors }}</div>
                        </div>
                    </header>
                    <p class="m-0 text-xs text-[var(--text-secondary)]">与作者异体审查：对照原定案稿与 2x 真机图签发 pass，同时负责原语申购验重去重。</p>
                    <div class="flex flex-wrap gap-1.5 pt-1 text-[var(--text-2xs)] nbdev-num">
                        <span class="topo-pill topo-pill-success">绿灯 {{ snap.cockpit.auditSummary.greenCount }}</span>
                        <span class="topo-pill topo-pill-warning">黄灯 {{ snap.cockpit.auditSummary.yellowCount }}</span>
                        <span class="topo-pill topo-pill-danger">红灯/否决 {{ snap.cockpit.auditSummary.redCount }}/{{ snap.cockpit.auditSummary.activeVetoCount }}</span>
                    </div>
                </article>
            </div>
        </div>

        <!-- 底部 Merge Train 单通道总装流水线 -->
        <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--divider)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2">
                <span class="i-lucide-git-merge size-4 text-[var(--accent-main)]" aria-hidden="true" />
                <strong class="font-medium text-[var(--text-main)]">Merge Train 单通道总装</strong>
                <span class="font-mono text-[var(--text-secondary)]">{{ snap.integrationBranch.name }}</span>
                <span class="topo-pill topo-pill-neutral nbdev-num">core v{{ snap.integrationBranch.coreVersion }}</span>
                <span class="topo-pill topo-pill-neutral nbdev-num">已合入 {{ snap.integrationBranch.mergedNodeIds.length }}</span>
                <span class="topo-pill topo-pill-neutral nbdev-num">排队 {{ snap.integrationBranch.mergeQueue.length }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-[var(--text-2xs)] text-[var(--text-secondary)]">
                <span>{{ org.mergeTrain.gate1.name }}（{{ org.mergeTrain.gate1.steps.length }} 步）</span>
                <span aria-hidden="true">·</span>
                <span>{{ org.mergeTrain.gate2.name }}（{{ org.mergeTrain.gate2.steps.length }} 步）</span>
            </div>
        </footer>
    </section>
</template>

<style scoped>
.dag-node {
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
    cursor: pointer;
}
.dag-node-idle {
    border-color: var(--divider);
    background: var(--panel-surface);
}
.dag-node-idle:hover {
    border-color: var(--border-strong, var(--divider));
    background: var(--bg-hover);
}
.dag-node-selected {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-bg) 55%, var(--panel-surface));
    box-shadow: 0 0 0 1px var(--accent-main);
}
.dag-slot {
    border-color: var(--border-strong, var(--divider));
    background: transparent;
    cursor: pointer;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.dag-slot:hover:not(:disabled) {
    border-color: var(--accent-main);
    background: var(--accent-bg);
}
.dag-slot:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
.topo-pill {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-tag);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.0625rem 0.375rem;
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
}
.topo-pill-neutral { background: var(--bg-subtle); color: var(--text-secondary); }
.topo-pill-info { border-color: var(--status-info-border, var(--divider)); background: var(--status-info-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-info) 82%, var(--text-main)); }
.topo-pill-success { border-color: var(--status-success-border, var(--divider)); background: var(--status-success-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-success) 82%, var(--text-main)); }
.topo-pill-warning { border-color: var(--status-warning-border, var(--divider)); background: var(--status-warning-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-warning) 82%, var(--text-main)); }
.topo-pill-danger { border-color: var(--status-danger-border, var(--divider)); background: var(--status-danger-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-danger) 82%, var(--text-main)); }
</style>
