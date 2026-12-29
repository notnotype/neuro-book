<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {
    buildNodeEvidenceItems,
    cleanTeamShortCode,
    computeSwimlaneBarLayout,
    groupNodesIntoSwimlanes,
    pickLeadRealCaptureIndex,
    SWARM_BTN_PAPER_SM,
    type SwarmApiStateData,
    type SwarmVisualTone,
    type SwimlaneBarLayout,
} from "../host/swarm.js";

/**
 * 蜂群总控台次级辅助视图容器：视觉展板（gallery）与四级组织架构（org）。
 * 默认主视图由 SwarmLiveGraph 活态树状裂变图谱承载，旧 6×4 表格泳道已彻底退役。
 * 契约见并列同名 SwarmTopologyView.md（受控零件 state:local，耦合度 0）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    activeView: "gallery" | "org";
    selectedNodeId: string | null;
    inspectorOpen: boolean;
}>();

const emit = defineEmits<{
    "inspect-node": [nodeId: string];
    "switch-view": [view: "graph"];
}>();

const snap = computed(() => props.data.snapshot);
const org = computed(() => props.data.topology.organization);
const teamRows = computed(() => groupNodesIntoSwimlanes(props.data));

const brokenThumbs = ref<Record<string, boolean>>({});
function onThumbError(url: string | null | undefined): void {
    if (!url) return;
    brokenThumbs.value = {...brokenThumbs.value, [url]: true};
}

const leadRealShotByNode = computed(() => {
    const map = new Map<string, {url: string; label: string; totalReal: number; totalDesign: number}>();
    for (const node of snap.value.nodes) {
        const ev = buildNodeEvidenceItems(node, props.data);
        const validReals = ev.realCaptures.filter((c) => Boolean(c.url && !brokenThumbs.value[c.url]));
        if (validReals.length > 0) {
            const leadIdx = pickLeadRealCaptureIndex(validReals, "light");
            const lead = validReals[leadIdx] ?? validReals[0]!;
            const validDesigns = [
                ...ev.references.filter((r) => r.isImage || r.openableInIframe),
                ...ev.designCaptures,
            ];
            map.set(node.nodeId, {
                url: lead.url!,
                label: lead.label,
                totalReal: validReals.length,
                totalDesign: validDesigns.length,
            });
        }
    }
    return map;
});

const layoutByNode = computed(() => {
    const map = new Map<string, SwimlaneBarLayout>();
    for (const node of snap.value.nodes) {
        map.set(node.nodeId, computeSwimlaneBarLayout(node, props.data));
    }
    return map;
});

const galleryNodes = computed(() =>
    snap.value.nodes
        .filter((n) => leadRealShotByNode.value.has(n.nodeId))
        .map((node) => ({
            node,
            shot: leadRealShotByNode.value.get(node.nodeId)!,
            layout: layoutByNode.value.get(node.nodeId)!,
        })),
);

function dotOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running": return "dot-running";
    case "review": return "dot-review";
    case "decision": return "dot-decision";
    case "merged": return "dot-merged";
    case "paused": return "dot-paused";
    case "external": return "dot-external";
    default: return "dot-standby";
    }
}

function pillOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running":
    case "external": return "pill-running";
    case "review":
    case "decision": return "pill-review";
    case "merged": return "pill-merged";
    case "paused": return "pill-paused";
    default: return "pill-standby";
    }
}
</script>

<template>
    <div class="workspace-scroll nbdev-scroll-y" data-testid="swarm-workspace-scroll">
        <!-- ==================== 辅助视图 A：已交稿 2× 真机实拍视觉展板 ==================== -->
        <section
            v-if="activeView === 'gallery'"
            aria-label="已交稿视觉展板"
            data-testid="swarm-gallery-view"
        >
            <div v-if="galleryNodes.length === 0" class="paper-box mx-auto max-w-[680px] px-8 py-12 text-center">
                <h2 class="font-serif-title m-0 text-[17px] font-semibold text-[var(--text-main)]">
                    当前暂无已登记的 2× 真机实拍截图
                </h2>
                <p class="mx-auto mt-2 max-w-[34em] text-[13px] text-[var(--text-secondary)]">
                    各席位完成界面实装并上传 2× 真机截图后将自动在此按 16:10 画幅平铺展示；你现在可以在活态图谱跟踪各专家团实时进展。
                </p>
                <div class="mt-5 flex items-center justify-center">
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-git-fork"
                        :class="SWARM_BTN_PAPER_SM"
                        @click="emit('switch-view', 'graph')"
                    >
                        返回活态图谱查看进度
                    </Button>
                </div>
            </div>

            <div v-else class="gallery-grid">
                <article
                    v-for="entry in galleryNodes"
                    :key="entry.node.nodeId"
                    class="gallery-card"
                    :data-selected="inspectorOpen && selectedNodeId === entry.node.nodeId ? 'true' : undefined"
                    tabindex="0"
                    role="button"
                    :aria-label="`打开 ${entry.node.nodeId} ${entry.node.title} 16:10 0ms 瞬切审片台`"
                    :data-testid="`swarm-gallery-card-${entry.node.nodeId}`"
                    @click="emit('inspect-node', entry.node.nodeId)"
                    @keydown.enter.prevent="emit('inspect-node', entry.node.nodeId)"
                    @keydown.space.prevent="emit('inspect-node', entry.node.nodeId)"
                >
                    <div class="gallery-img-frame">
                        <img
                            :src="entry.shot.url"
                            :alt="`${entry.node.title} 2× 真机实拍`"
                            @error="onThumbError(entry.shot.url)"
                        />
                    </div>
                    <div class="flex flex-col gap-2 p-4">
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex min-w-0 items-center gap-2">
                                <span class="status-dot" :class="dotOfTone(entry.layout.tone)" aria-hidden="true" />
                                <h3 class="font-serif-title m-0 truncate text-[15.5px] font-semibold text-[var(--text-main)]">
                                    {{ entry.node.nodeId }} · {{ entry.node.title }}
                                </h3>
                            </div>
                            <span class="state-pill shrink-0" :class="pillOfTone(entry.layout.tone)">
                                {{ entry.layout.badgeLabel }}
                            </span>
                        </div>
                        <p class="m-0 text-[12.5px] text-[var(--text-secondary)]">{{ entry.layout.actionText }}</p>
                        <div class="flex items-center justify-between border-t border-[var(--divider)] pt-2 text-[12px] text-[var(--text-muted)]">
                            <span class="tabular">
                                {{ cleanTeamShortCode(entry.node.parentTeamId) }} · {{ entry.shot.totalReal }} 张 2× 真机图 / {{ entry.shot.totalDesign }} 份原稿参照
                            </span>
                            <span class="font-medium text-[var(--accent-text,var(--accent-main))]">打开 0ms 瞬切舞台</span>
                        </div>
                    </div>
                </article>
            </div>
        </section>

        <!-- ==================== 辅助视图 B：四级组织架构 ==================== -->
        <section
            v-else
            class="org-wrap"
            aria-label="四级组织架构"
            data-testid="swarm-org-panel"
        >
            <div class="grid w-full grid-cols-1 gap-3.5 md:grid-cols-3">
                <div class="paper-box p-4">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">L00 · 最高决策层</span>
                        <span class="state-pill pill-merged">随时拍板与终裁</span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.owner.label }}
                    </div>
                    <div class="mt-1 text-[12px] text-[var(--text-secondary)]">
                        方案选型拍板、原语申购定夺、2× 视觉还原验收与总装合流放行。
                    </div>
                </div>

                <div class="paper-box p-4">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">L0 · 调度中枢</span>
                        <span class="state-pill pill-running tabular">
                            席位 {{ snap.cockpit.agents.active }}/{{ snap.cockpit.agents.effectiveCap }}
                        </span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.l0Chief.name }}
                    </div>
                    <div class="tabular mt-1 text-[12px] text-[var(--text-secondary)]">
                        统筹 {{ snap.cockpit.budget.totalCalls }} 预算池（余 {{ snap.cockpit.budget.availableCalls }}）、双闸滞回扩缩与单通道合流秩序。
                    </div>
                </div>

                <div class="paper-box p-4">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">{{ org.auditGroup.teamId }} · 独立只读审计</span>
                        <span class="state-pill pill-review tabular">
                            专用池 {{ snap.cockpit.budget.auditBudget.available }}/{{ snap.cockpit.budget.auditBudget.allocated }}
                        </span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.auditGroup.name }}
                    </div>
                    <div class="mt-1 text-[12px] text-[var(--text-secondary)]">
                        与实装隔离：执行公共原语查重、12 锚点计算样式核验与 Gate 3 视觉终审。
                    </div>
                </div>
            </div>

            <div class="org-teams-grid">
                <div
                    v-for="teamRow in teamRows"
                    :key="teamRow.teamId"
                    class="paper-box flex flex-col gap-2.5 p-4"
                >
                    <div>
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[13.5px] font-semibold text-[var(--text-main)]">
                                {{ teamRow.shortCode }} · {{ teamRow.displayName }}
                            </span>
                            <span class="tabular shrink-0 text-[11.5px] text-[var(--text-muted)]">
                                预算 {{ teamRow.spentCalls }}/{{ teamRow.allocatedCalls }} · 上限 {{ teamRow.maxParallelAgents }}
                            </span>
                        </div>
                        <div class="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]" :title="teamRow.roleSummary">
                            {{ teamRow.roleSummary }}
                        </div>
                    </div>

                    <div class="space-y-1.5">
                        <button
                            v-for="m in teamRow.nodes"
                            :key="m.nodeId"
                            type="button"
                            class="org-member-btn flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-button-md)] border border-transparent bg-[var(--bg-subtle)] px-2.5 py-2 text-left hover:bg-[var(--bg-hover)]"
                            :data-selected="inspectorOpen && selectedNodeId === m.nodeId ? 'true' : undefined"
                            :aria-pressed="inspectorOpen && selectedNodeId === m.nodeId"
                            @click="emit('inspect-node', m.nodeId)"
                        >
                            <span class="flex min-w-0 items-center gap-2">
                                <span
                                    class="status-dot"
                                    :class="dotOfTone(layoutByNode.get(m.nodeId)?.tone ?? 'standby')"
                                    aria-hidden="true"
                                />
                                <span class="truncate text-[12.5px] font-medium text-[var(--text-main)]">
                                    {{ m.nodeId }} · {{ m.title }}
                                </span>
                            </span>
                            <span
                                class="state-pill shrink-0"
                                :class="pillOfTone(layoutByNode.get(m.nodeId)?.tone ?? 'standby')"
                            >
                                {{ layoutByNode.get(m.nodeId)?.badgeLabel }}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </section>
    </div>
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

.workspace-scroll {
    flex: 1 1 0%;
    min-width: 0;
    min-height: 0;
    overflow-x: hidden;
    padding: 14px 18px 20px 18px;
    background-color: color-mix(in srgb, var(--bg-subtle) 35%, var(--bg-panel));
}
@container nbdev-main (max-width: 1120px) {
    .workspace-scroll {
        padding: 12px 14px 18px 14px;
    }
}

.paper-box {
    background-color: var(--bg-panel);
    border-radius: var(--radius-panel);
    border: 1px solid var(--nbdev-island-border);
    box-shadow: var(--nbdev-subisland-shadow);
}

.gallery-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    max-width: 1360px;
    margin: 0 auto;
}
@container nbdev-main (max-width: 1040px) {
    .gallery-grid {
        grid-template-columns: 1fr;
    }
}

.gallery-card {
    background-color: var(--bg-panel);
    border-radius: var(--radius-panel);
    border: 1px solid var(--nbdev-island-border);
    box-shadow: var(--nbdev-subisland-shadow);
    display: flex;
    flex-direction: column;
    cursor: pointer;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.gallery-card:hover {
    border-color: color-mix(in srgb, var(--text-main) 26%, transparent);
    box-shadow: 0 10px 26px -10px color-mix(in srgb, var(--shadow-color) 18%, transparent);
}
.gallery-card[data-selected="true"] {
    border-color: var(--accent-main);
    box-shadow:
        0 0 0 1px var(--accent-main),
        var(--nbdev-subisland-shadow);
}

.gallery-img-frame {
    aspect-ratio: 16 / 10;
    width: 100%;
    background-color: var(--bg-subtle);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    overflow: hidden;
    border-bottom: 1px solid var(--divider);
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.gallery-img-frame img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: calc(var(--radius-control) - 1px);
    display: block;
}

.org-wrap {
    max-width: 1260px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}
.org-teams-grid {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
}
@container nbdev-main (max-width: 1120px) {
    .org-teams-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
@container nbdev-main (max-width: 720px) {
    .org-teams-grid {
        grid-template-columns: 1fr;
    }
}

.org-member-btn {
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.org-member-btn[data-selected="true"] {
    border-color: var(--accent-main);
    background-color: var(--accent-bg);
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    display: inline-block;
}
.dot-running { background-color: var(--status-info); box-shadow: 0 0 0 2.5px var(--status-info-bg); }
.dot-review { background-color: var(--status-warning); box-shadow: 0 0 0 2.5px var(--status-warning-bg); }
.dot-decision { background-color: var(--status-warning); }
.dot-merged { background-color: var(--status-success); }
.dot-paused { background-color: var(--status-danger); }
.dot-standby { background-color: var(--text-muted); opacity: 0.65; }
.dot-external { background-color: transparent; border: 1.5px solid var(--status-info); }

.state-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 19px;
    padding: 0 6.5px;
    border-radius: var(--radius-pill);
    font-size: 11px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.pill-running { background-color: var(--status-info-bg); color: var(--status-info); }
.pill-review { background-color: var(--status-warning-bg); color: var(--status-warning); }
.pill-merged { background-color: var(--status-success-bg); color: var(--status-success); }
.pill-paused { background-color: var(--status-danger-bg); color: var(--status-danger); }
.pill-standby { background-color: color-mix(in srgb, var(--text-main) 7%, transparent); color: var(--text-muted); }
</style>
