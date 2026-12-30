<script setup lang="ts">
/**
 * w00039 t48 第 3 轮静态稿：「故事编排」双树工作台（承载树 ↔ 情节 ↔ 因果树）。
 *
 * 两种工作模式读写同一份情节状态（一物两坐标：唯一承载位置 + 0..N 条因果前因）：
 * - 模式 1「写章编排」（日常高频）：左承载树（前史 / 卷→章 / 未排章） + 中本章纸面（三层减噪，允许先游离） + 右可收起三段局部因果小窗。
 * - 模式 2「梳理推演」（构思与收编）：左抽屉（待收编[未接因/悬尾/无源] / 承载树） + 右因果树主区（缩进大纲树 / 纸面 SVG 因果画布双切）。
 */
import {computed, ref} from "vue";

import {Button, IconButton, Input, Select, ViewSwitch} from "@notnotype/nb-ui/components";

import {PLOTLINES} from "./samples";
import {BEATS_R3, CHAPTER_BY_ID, VOLUMES_R3, carrierLabel, carrierRank, type StoryBeatR3} from "./samples-r3";

export type WorkshopMode = "chapter" | "causal";
export type CausalView = "outline" | "canvas";
export type DrawerTab = "inbox" | "carrier";

const props = withDefaults(defineProps<{
    initialMode?: WorkshopMode;
    initialCausalView?: CausalView;
    initialDrawer?: DrawerTab;
    initialChapterId?: string;
    initialSelectedBeatId?: string;
    initialLine?: string;
    showLocalCausal?: boolean;
    /** 演示用：模拟把某条情节前移制造“早于前因”倒置并可选打开修复浮层。 */
    simulateInversion?: boolean;
    openAttachFor?: string;
    openFixFor?: string;
}>(), {
    initialMode: "chapter",
    initialCausalView: "outline",
    initialDrawer: "inbox",
    initialChapterId: "ch-4",
    initialSelectedBeatId: "c4-1",
    initialLine: "all",
    showLocalCausal: true,
    simulateInversion: false,
    openAttachFor: "",
    openFixFor: "",
});

interface MutableBeat {
    id: string;
    at: "backstory" | "chapter" | "unscheduled";
    chapterId?: string;
    order: number;
    status: "written" | "planned";
    summary: string;
    note: string;
    lines: string[];
    actors: string[];
    causedBy: string[];
    standalone: boolean;
    settingChange?: string;
    tags: string[];
}

function initBeats(): MutableBeat[] {
    const list = BEATS_R3.map((b) => ({
        id: b.id,
        at: b.at,
        chapterId: b.chapterId,
        order: b.order,
        status: b.status,
        summary: b.summary,
        note: b.note,
        lines: [...b.lines],
        actors: [...b.actors],
        causedBy: [...b.causedBy],
        standalone: Boolean(b.standalone),
        settingChange: b.settingChange,
        tags: [...(b.tags ?? [])],
    }));
    // 演示场景：把依赖第 4 章「家长会撞旧部下」的第 22 章节点临时挪到第 3 章，触发“早于前因”警示
    if (props.simulateInversion) {
        const target = list.find((b) => b.id === "c4-2");
        if (target) {
            // 让依赖第 2 章「办银行卡(c2-1)」的「悄悄动用银行卡(c4-2)」早于 c2-1（挪到第 1 章）
            target.chapterId = "ch-1";
            target.order = 3;
        }
    }
    return list;
}

const beats = ref<MutableBeat[]>(initBeats());
const mode = ref<WorkshopMode>(props.initialMode);
const causalView = ref<CausalView>(props.initialCausalView);
const drawerTab = ref<DrawerTab>(props.initialDrawer);
const activeScope = ref<string>(props.initialChapterId); // "backstory" | "unscheduled" | chapterId
const selectedBeatId = ref<string>(props.initialSelectedBeatId);
const localCausalOpen = ref<boolean>(props.showLocalCausal);
const lineFilter = ref<string>(props.initialLine);
const newBeatDraft = ref<string>("");
const attachPopoverId = ref<string>(props.openAttachFor);
const attachQuery = ref<string>("");
const fixPopoverId = ref<string>(props.openFixFor);
const schedulePopoverId = ref<string>("");
const expandedVolumes = ref<Record<string, boolean>>({"vol-1": true, "vol-2": true});
const collapsedNodes = ref<Record<string, boolean>>({});
const toastText = ref<string>("");

function flashToast(msg: string) {
    toastText.value = msg;
    setTimeout(() => {
        if (toastText.value === msg) toastText.value = "";
    }, 2600);
}

const beatById = computed(() => {
    const m = new Map<string, MutableBeat>();
    for (const b of beats.value) m.set(b.id, b);
    return m;
});

const childrenByParent = computed(() => {
    const map = new Map<string, MutableBeat[]>();
    for (const b of beats.value) {
        for (const p of b.causedBy) {
            let list = map.get(p);
            if (!list) {
                list = [];
                map.set(p, list);
            }
            list.push(b);
        }
    }
    return map;
});

function hasEffects(id: string): boolean {
    return (childrenByParent.value.get(id)?.length ?? 0) > 0;
}

/** 游离（未接因）：非前史、未标独立日常、既无前因也无后果。 */
function isUnlinked(b: MutableBeat): boolean {
    if (b.at === "backstory" || b.standalone) return false;
    return b.causedBy.length === 0 && !hasEffects(b.id);
}

/** 无源缺因：有下游依赖它，但自身既非前史又无前因。 */
function isRootless(b: MutableBeat): boolean {
    if (b.at === "backstory") return false;
    return b.causedBy.length === 0 && hasEffects(b.id);
}

/** 悬尾未接：已写情节有前因但尚未长出后果（且非独立日常、非未排）。 */
function isDangling(b: MutableBeat): boolean {
    if (b.standalone || b.at === "unscheduled" || b.status !== "written") return false;
    return b.causedBy.length > 0 && !hasEffects(b.id);
}

interface InversionInfo {
    causeId: string;
    causeLabel: string;
    selfLabel: string;
    causeSummary: string;
}

/** 检测某条情节是否排在其任一前因之前（因果倒置）。 */
function getInversion(b: MutableBeat): InversionInfo | null {
    const selfRank = carrierRank(b);
    if (selfRank === null) return null;
    for (const cid of b.causedBy) {
        const cause = beatById.value.get(cid);
        if (!cause) continue;
        const cRank = carrierRank(cause);
        if (cRank !== null && selfRank < cRank) {
            return {
                causeId: cause.id,
                causeLabel: carrierLabel(cause),
                selfLabel: carrierLabel(b),
                causeSummary: cause.summary,
            };
        }
    }
    return null;
}

const unlinkedList = computed(() => beats.value.filter(isUnlinked));
const danglingList = computed(() => beats.value.filter(isDangling));
const rootlessList = computed(() => beats.value.filter(isRootless));
const inboxTotal = computed(() => unlinkedList.value.length + danglingList.value.length + rootlessList.value.length);

const activeChapter = computed(() => CHAPTER_BY_ID[activeScope.value]);

const scopeBeats = computed(() => {
    const list = beats.value.filter((b) => {
        if (activeScope.value === "backstory") return b.at === "backstory";
        if (activeScope.value === "unscheduled") return b.at === "unscheduled";
        return b.at === "chapter" && b.chapterId === activeScope.value;
    });
    return [...list].sort((a, b) => a.order - b.order);
});

const chapterUnlinkedBeats = computed(() => scopeBeats.value.filter(isUnlinked));

/** 待承接候选：未排章但前因已落在更早章节的节点，作者进新章时可一键落入本章。 */
const incomingSuggestions = computed(() => {
    const ch = activeChapter.value;
    if (!ch) return [];
    return beats.value.filter((b) => {
        if (b.at !== "unscheduled" || b.causedBy.length === 0) return false;
        return b.causedBy.some((cid) => {
            const c = beatById.value.get(cid);
            if (!c) return false;
            if (c.at === "backstory") return true;
            if (c.at === "chapter" && c.chapterId) {
                const cCh = CHAPTER_BY_ID[c.chapterId];
                return cCh !== undefined && cCh.number < ch.number;
            }
            return false;
        });
    });
});

const selectedBeat = computed<MutableBeat | undefined>(() => {
    return beatById.value.get(selectedBeatId.value) ?? scopeBeats.value[0] ?? beats.value[0];
});

const localCauses = computed(() => {
    const b = selectedBeat.value;
    if (!b) return [];
    return b.causedBy.map((id) => beatById.value.get(id)).filter((x): x is MutableBeat => Boolean(x));
});

const localEffects = computed(() => {
    const b = selectedBeat.value;
    if (!b) return [];
    return childrenByParent.value.get(b.id) ?? [];
});

const lineOptions = computed(() => [
    {value: "all", label: "全部剧情线"},
    ...PLOTLINES.map((l) => ({value: l.name, label: `${l.name}（${l.tier === "main" ? "主" : "支"}）`})),
]);

const lineTier = (name: string) => PLOTLINES.find((l) => l.name === name)?.tier ?? "side";

function scopeCount(scopeId: string): number {
    if (scopeId === "backstory") return beats.value.filter((b) => b.at === "backstory").length;
    if (scopeId === "unscheduled") return beats.value.filter((b) => b.at === "unscheduled").length;
    return beats.value.filter((b) => b.at === "chapter" && b.chapterId === scopeId).length;
}

function selectScope(scopeId: string) {
    activeScope.value = scopeId;
    const first = beats.value.find((b) =>
        scopeId === "backstory" ? b.at === "backstory"
            : scopeId === "unscheduled" ? b.at === "unscheduled"
                : b.at === "chapter" && b.chapterId === scopeId,
    );
    if (first) selectedBeatId.value = first.id;
}

function jumpToBeat(id: string, switchMode?: WorkshopMode) {
    const b = beatById.value.get(id);
    if (!b) return;
    selectedBeatId.value = b.id;
    activeScope.value = b.at === "backstory" ? "backstory" : b.at === "unscheduled" ? "unscheduled" : (b.chapterId ?? "ch-4");
    if (switchMode) mode.value = switchMode;
}

function addBeatInCurrentScope() {
    const text = newBeatDraft.value.trim();
    if (!text) return;
    const id = `new-${Date.now()}`;
    const isBack = activeScope.value === "backstory";
    const isUn = activeScope.value === "unscheduled";
    const ch = activeChapter.value;
    const item: MutableBeat = {
        id,
        at: isBack ? "backstory" : isUn ? "unscheduled" : "chapter",
        chapterId: isBack || isUn ? undefined : activeScope.value,
        order: scopeBeats.value.length + 1,
        status: isBack || ch?.written ? "written" : "planned",
        summary: text,
        note: "",
        lines: ["做个好哥哥"],
        actors: ["星瑕"],
        causedBy: [],
        standalone: false,
        tags: [],
    };
    beats.value.push(item);
    newBeatDraft.value = "";
    selectedBeatId.value = id;
    flashToast(isBack ? "已补入前史" : "已新增情节（未接因，可随时顺手连接）");
}

function attachCause(beatId: string, causeId: string) {
    const b = beatById.value.get(beatId);
    if (!b || beatId === causeId) return;
    if (!b.causedBy.includes(causeId)) {
        b.causedBy.push(causeId);
        b.standalone = false;
    }
    attachPopoverId.value = "";
    attachQuery.value = "";
    flashToast("已接上前因");
}

function detachCause(beatId: string, causeId: string) {
    const b = beatById.value.get(beatId);
    if (!b) return;
    b.causedBy = b.causedBy.filter((x) => x !== causeId);
    fixPopoverId.value = "";
    flashToast("已断开该条因果边");
}

function markStandalone(beatId: string) {
    const b = beatById.value.get(beatId);
    if (!b) return;
    b.standalone = true;
    attachPopoverId.value = "";
    flashToast("已标为独立日常，不再进未接因提醒");
}

function scheduleBeatToChapter(beatId: string, chapterId: string) {
    const b = beatById.value.get(beatId);
    const ch = CHAPTER_BY_ID[chapterId];
    if (!b || !ch) return;
    b.at = "chapter";
    b.chapterId = chapterId;
    b.order = beats.value.filter((x) => x.at === "chapter" && x.chapterId === chapterId).length + 1;
    schedulePopoverId.value = "";
    fixPopoverId.value = "";
    flashToast(`已落入第 ${ch.number} 章「${ch.title}」`);
}

function moveToUnscheduled(beatId: string) {
    const b = beatById.value.get(beatId);
    if (!b) return;
    b.at = "unscheduled";
    b.chapterId = undefined;
    flashToast("已移出本章至未排章（因果连线完好保留）");
}

function growChildBeat(parentId: string) {
    const parent = beatById.value.get(parentId);
    if (!parent) return;
    const id = `ef-${Date.now()}`;
    const item: MutableBeat = {
        id,
        at: "unscheduled",
        order: beats.value.filter((x) => x.at === "unscheduled").length + 1,
        status: "planned",
        summary: `由「${parent.summary.slice(0, 8)}…」引发的新后果`,
        note: "",
        lines: [...parent.lines],
        actors: [...parent.actors],
        causedBy: [parentId],
        standalone: false,
        tags: [],
    };
    beats.value.push(item);
    selectedBeatId.value = id;
    flashToast("已长出后果节点（暂存未排章，可随时落章）");
}

function insertCauseBefore(targetId: string) {
    const target = beatById.value.get(targetId);
    if (!target) return;
    const id = `ca-${Date.now()}`;
    const item: MutableBeat = {
        id,
        at: "unscheduled",
        order: beats.value.filter((x) => x.at === "unscheduled").length + 1,
        status: "planned",
        summary: `为「${target.summary.slice(0, 8)}…」补铺垫前因`,
        note: "",
        lines: [...target.lines],
        actors: [...target.actors],
        causedBy: [],
        standalone: false,
        tags: [],
    };
    beats.value.push(item);
    target.causedBy.unshift(id);
    selectedBeatId.value = id;
    flashToast("已在前方补入前因节点");
}

function attachCandidates(targetId: string): MutableBeat[] {
    const q = attachQuery.value.trim();
    const target = beatById.value.get(targetId);
    return beats.value.filter((b) => {
        if (b.id === targetId) return false;
        if (target?.causedBy.includes(b.id)) return false;
        if (q && !b.summary.includes(q) && !carrierLabel(b).includes(q)) return false;
        return true;
    }).slice(0, 6);
}

// ---- 模式 2A：缩进因果大纲树构建 ----
interface CausalTreeRow {
    beat: MutableBeat;
    depth: number;
    secondaryCauses: MutableBeat[];
    hasChildren: boolean;
    collapsed: boolean;
    inversion: InversionInfo | null;
}

const causalTreeRows = computed<CausalTreeRow[]>(() => {
    const visibleSet = new Set(
        beats.value
            .filter((b) => {
                if (isUnlinked(b) || b.standalone) return false;
                if (lineFilter.value === "all") return true;
                return b.lines.includes(lineFilter.value);
            })
            .map((b) => b.id),
    );
    // 切片时保留直接上游 1 跳上下文
    if (lineFilter.value !== "all") {
        for (const id of [...visibleSet]) {
            const b = beatById.value.get(id);
            if (!b) continue;
            for (const p of b.causedBy) visibleSet.add(p);
        }
    }

    // 主父边 = 第一个在 visibleSet 里的前因
    const primaryParent = new Map<string, string | null>();
    const primaryChildren = new Map<string, MutableBeat[]>();
    const roots: MutableBeat[] = [];

    for (const id of visibleSet) {
        const b = beatById.value.get(id);
        if (!b) continue;
        const p = b.causedBy.find((cid) => visibleSet.has(cid)) ?? null;
        primaryParent.set(id, p);
        if (p === null) {
            roots.push(b);
        } else {
            let list = primaryChildren.get(p);
            if (!list) {
                list = [];
                primaryChildren.set(p, list);
            }
            list.push(b);
        }
    }

    const sortKey = (b: MutableBeat) => carrierRank(b) ?? 999999 + b.order;
    roots.sort((a, b) => sortKey(a) - sortKey(b));
    for (const list of primaryChildren.values()) list.sort((a, b) => sortKey(a) - sortKey(b));

    const out: CausalTreeRow[] = [];
    const visited = new Set<string>();
    const walk = (b: MutableBeat, depth: number) => {
        if (visited.has(b.id)) return;
        visited.add(b.id);
        const kids = primaryChildren.get(b.id) ?? [];
        const pMain = primaryParent.get(b.id) ?? null;
        const secondaryCauses = b.causedBy
            .filter((cid) => cid !== pMain)
            .map((cid) => beatById.value.get(cid))
            .filter((x): x is MutableBeat => Boolean(x));
        const isCol = Boolean(collapsedNodes.value[b.id]);
        out.push({
            beat: b,
            depth,
            secondaryCauses,
            hasChildren: kids.length > 0,
            collapsed: isCol,
            inversion: getInversion(b),
        });
        if (!isCol) {
            for (const child of kids) walk(child, depth + 1);
        }
    };
    for (const r of roots) walk(r, 0);
    return out;
});

// ---- 模式 2B：纸面 SVG 因果画布布局（按因果深度分列，水平贝塞尔连线） ----
interface CanvasNode {
    beat: MutableBeat;
    x: number;
    y: number;
    w: number;
    h: number;
    col: number;
    inversion: InversionInfo | null;
}

interface CanvasEdge {
    key: string;
    fromId: string;
    toId: string;
    d: string;
    endX: number;
    endY: number;
    midX: number;
    midY: number;
    primary: boolean;
    inverted: boolean;
    highlighted: boolean;
}

const NODE_W = 166;
const NODE_H = 74;
const COL_GAP = 32;
const ROW_GAP = 18;

const canvasLayout = computed(() => {
    const activeBeats = beats.value.filter((b) => {
        if (isUnlinked(b) || b.standalone) return false;
        if (lineFilter.value === "all") return true;
        return b.lines.includes(lineFilter.value);
    });
    const ids = new Set(activeBeats.map((b) => b.id));
    if (lineFilter.value !== "all") {
        for (const b of [...activeBeats]) {
            for (const cid of b.causedBy) {
                if (!ids.has(cid)) {
                    const parent = beatById.value.get(cid);
                    if (parent) {
                        activeBeats.push(parent);
                        ids.add(parent.id);
                    }
                }
            }
        }
    }

    // 计算拓扑层级（列）
    const depthMemo = new Map<string, number>();
    const depthOf = (id: string, stack = new Set<string>()): number => {
        const cached = depthMemo.get(id);
        if (cached !== undefined) return cached;
        if (stack.has(id)) return 0;
        stack.add(id);
        const b = beatById.value.get(id);
        if (!b) return 0;
        const parents = b.causedBy.filter((cid) => ids.has(cid));
        const d = parents.length === 0 ? 0 : Math.max(...parents.map((p) => depthOf(p, stack))) + 1;
        stack.delete(id);
        depthMemo.set(id, d);
        return d;
    };

    const cols = new Map<number, MutableBeat[]>();
    for (const b of activeBeats) {
        const c = depthOf(b.id);
        let list = cols.get(c);
        if (!list) {
            list = [];
            cols.set(c, list);
        }
        list.push(b);
    }
    const sortKey = (b: MutableBeat) => carrierRank(b) ?? 999999 + b.order;
    for (const list of cols.values()) list.sort((a, b) => sortKey(a) - sortKey(b));

    const nodes: CanvasNode[] = [];
    const nodeMap = new Map<string, CanvasNode>();
    let maxCol = 0;
    let maxRows = 1;
    for (const [col, list] of cols.entries()) {
        if (col > maxCol) maxCol = col;
        if (list.length > maxRows) maxRows = list.length;
        list.forEach((beat, idx) => {
            const x = 16 + col * (NODE_W + COL_GAP);
            const y = 20 + idx * (NODE_H + ROW_GAP);
            const n: CanvasNode = {beat, x, y, w: NODE_W, h: NODE_H, col, inversion: getInversion(beat)};
            nodes.push(n);
            nodeMap.set(beat.id, n);
        });
    }

    // 选中节点相关上下游高亮集
    const relatedIds = new Set<string>();
    const sel = selectedBeatId.value;
    if (sel && nodeMap.has(sel)) {
        relatedIds.add(sel);
        const sBeat = beatById.value.get(sel);
        if (sBeat) for (const c of sBeat.causedBy) relatedIds.add(c);
        for (const ch of childrenByParent.value.get(sel) ?? []) relatedIds.add(ch.id);
    }

    const edges: CanvasEdge[] = [];
    for (const n of nodes) {
        n.beat.causedBy.forEach((cid, idx) => {
            const src = nodeMap.get(cid);
            if (!src) return;
            const x1 = src.x + src.w;
            const y1 = src.y + src.h / 2;
            const x2 = n.x;
            const y2 = n.y + n.h / 2;
            const dx = Math.max(22, Math.abs(x2 - x1) * 0.48);
            const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
            const sRank = carrierRank(src.beat);
            const tRank = carrierRank(n.beat);
            const inverted = sRank !== null && tRank !== null && tRank < sRank;
            edges.push({
                key: `${cid}->${n.beat.id}`,
                fromId: cid,
                toId: n.beat.id,
                d,
                endX: x2,
                endY: y2,
                midX: (x1 + x2) / 2,
                midY: (y1 + y2) / 2,
                primary: idx === 0,
                inverted,
                highlighted: relatedIds.has(cid) && relatedIds.has(n.beat.id),
            });
        });
    }

    const width = Math.max(960, (maxCol + 1) * (NODE_W + COL_GAP) + 16);
    const height = Math.max(460, maxRows * (NODE_H + ROW_GAP) + 40);
    return {nodes, edges, width, height, relatedIds};
});
</script>

<template>
    <div class="ws-root">
        <!-- 顶栏 -->
        <header class="ws-bar">
            <div class="ws-bar__left">
                <h2 class="ws-title">故事编排</h2>
                <ViewSwitch
                    v-model="mode"
                    size="sm"
                    aria-label="编排模式"
                    :options="[
                        {value: 'chapter', label: '写章编排', iconClass: 'i-lucide-book-open'},
                        {value: 'causal', label: '因果梳理', iconClass: 'i-lucide-git-fork'},
                    ]"
                />
                <template v-if="mode === 'causal'">
                    <ViewSwitch
                        v-model="causalView"
                        size="sm"
                        aria-label="因果树载体"
                        :options="[
                            {value: 'outline', label: '大纲树', iconClass: 'i-lucide-list-tree'},
                            {value: 'canvas', label: '连线画布', iconClass: 'i-lucide-workflow'},
                        ]"
                    />
                    <div class="ws-line-filter">
                        <Select v-model="lineFilter" size="sm" :options="lineOptions" aria-label="按剧情线切片" />
                    </div>
                </template>
            </div>

            <div class="ws-bar__right">
                <span v-if="toastText" class="ws-toast">{{ toastText }}</span>
                <Button
                    v-if="mode === 'chapter'"
                    size="sm"
                    :variant="localCausalOpen ? 'secondary' : 'ghost'"
                    @click="localCausalOpen = !localCausalOpen"
                >
                    <span class="i-lucide-git-branch ws-ico" aria-hidden="true" />
                    局部因果
                </Button>
                <Button
                    v-if="mode === 'chapter' && inboxTotal > 0"
                    size="sm"
                    variant="ghost"
                    @click="mode = 'causal'; drawerTab = 'inbox'"
                >
                    待收编 <span class="ws-num">{{ inboxTotal }}</span>
                </Button>
                <Button size="sm" variant="primary" @click="mode === 'chapter' ? addBeatInCurrentScope() : (selectedBeat && growChildBeat(selectedBeat.id))">
                    <span class="i-lucide-plus ws-ico" aria-hidden="true" />
                    {{ mode === "chapter" ? "记一拍" : "长出后果" }}
                </Button>
            </div>
        </header>

        <!-- 模式 1：写章编排（左承载树 200px · 中本章纸面 · 右局部因果 264px） -->
        <div v-if="mode === 'chapter'" class="ws-write" :class="{'ws-write--with-side': localCausalOpen}">
            <!-- 左栏：承载树 -->
            <aside class="ws-carrier">
                <button
                    type="button"
                    class="ws-tree-row"
                    :class="{'ws-tree-row--active': activeScope === 'backstory'}"
                    @click="selectScope('backstory')"
                >
                    <span class="i-lucide-history ws-ico ws-muted" aria-hidden="true" />
                    <span class="ws-tree-row__name">前史</span>
                    <span class="ws-num ws-tree-row__count">{{ scopeCount("backstory") }}</span>
                </button>

                <div v-for="vol in VOLUMES_R3" :key="vol.id" class="ws-vol">
                    <button
                        type="button"
                        class="ws-vol__head"
                        @click="expandedVolumes[vol.id] = !expandedVolumes[vol.id]"
                    >
                        <span :class="expandedVolumes[vol.id] ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="ws-ico-xs" aria-hidden="true" />
                        <span>{{ vol.title }}</span>
                    </button>
                    <div v-if="expandedVolumes[vol.id]" class="ws-vol__list">
                        <div
                            v-for="ch in vol.chapters"
                            :key="ch.id"
                            class="ws-ch-item"
                            :class="{'ws-ch-item--active': activeScope === ch.id}"
                        >
                            <button type="button" class="ws-ch-item__main" @click="selectScope(ch.id)">
                                <span class="ws-dot-status" :data-written="ch.written ? 'yes' : 'no'" />
                                <span class="ws-num ws-ch-item__no">第{{ ch.number }}章</span>
                                <span class="ws-ch-item__title">{{ ch.title }}</span>
                            </button>
                            <span class="ws-num ws-ch-item__cnt">{{ scopeCount(ch.id) }}</span>
                            <IconButton
                                class="ws-ch-item__write"
                                size="sm"
                                aria-label="打开本章正文"
                                title="直跳本章正文编辑"
                                @click.stop="flashToast(`打开第 ${ch.number} 章「${ch.title}」正文`)"
                            >
                                <span class="i-lucide-pen-line ws-ico-xs" aria-hidden="true" />
                            </IconButton>
                        </div>
                    </div>
                </div>

                <div class="ws-carrier__sep" />
                <button
                    type="button"
                    class="ws-tree-row"
                    :class="{'ws-tree-row--active': activeScope === 'unscheduled'}"
                    @click="selectScope('unscheduled')"
                >
                    <span class="i-lucide-inbox ws-ico ws-muted" aria-hidden="true" />
                    <span class="ws-tree-row__name">未排章</span>
                    <span class="ws-num ws-tree-row__count">{{ scopeCount("unscheduled") }}</span>
                </button>
            </aside>

            <!-- 中栏：本章纸面（三层减噪、零胶囊、无左色条） -->
            <main class="ws-paper">
                <div class="ws-paper__inner">
                    <div class="ws-paper__head">
                        <div>
                            <h3 class="ws-paper__title">
                                <template v-if="activeScope === 'backstory'">前史 · 开篇之前</template>
                                <template v-else-if="activeScope === 'unscheduled'">未排章池</template>
                                <template v-else-if="activeChapter">
                                    <span class="ws-num">第 {{ activeChapter.number }} 章</span>
                                    <span class="ws-paper__subtitle">{{ activeChapter.title }}</span>
                                </template>
                            </h3>
                        </div>
                        <div class="ws-paper__head-right">
                            <span v-if="activeChapter" class="ws-state-label">{{ activeChapter.written ? "已写" : "计划中" }}</span>
                            <Button
                                v-if="activeChapter"
                                size="sm"
                                variant="ghost"
                                @click="flashToast(`直跳第 ${activeChapter.number} 章正文`)"
                            >
                                <span class="i-lucide-pen-line ws-ico-xs" aria-hidden="true" />
                                写正文
                            </Button>
                        </div>
                    </div>

                    <!-- 进章待承接极轻提示条 -->
                    <div v-if="incomingSuggestions.length > 0" class="ws-incoming">
                        <span class="ws-incoming__label">
                            <span class="i-lucide-corner-down-right ws-ico-xs" aria-hidden="true" />
                            上游已有 <strong class="ws-num">{{ incomingSuggestions.length }}</strong> 条未落章下游可接
                        </span>
                        <div class="ws-incoming__items">
                            <div v-for="sug in incomingSuggestions" :key="sug.id" class="ws-incoming__row">
                                <span class="ws-incoming__text">{{ sug.summary }}</span>
                                <button
                                    type="button"
                                    class="ws-text-btn ws-text-btn--accent"
                                    @click="activeChapter && scheduleBeatToChapter(sug.id, activeChapter.id)"
                                >
                                    落入本章
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- 本章情节纸面流 -->
                    <div class="ws-beats">
                        <article
                            v-for="(b, idx) in scopeBeats"
                            :key="b.id"
                            class="ws-beat"
                            :class="{
                                'ws-beat--selected': selectedBeatId === b.id,
                                'ws-beat--planned': b.status === 'planned',
                            }"
                            @click="selectedBeatId = b.id"
                        >
                            <!-- 第 1 层：主干行（拍号 + 原地直打摘要 + 右端纯文字因果锚点） -->
                            <div class="ws-beat__row1">
                                <span class="ws-num ws-beat__idx">{{ String(idx + 1).padStart(2, "0") }}</span>
                                <input v-model="b.summary" class="ws-beat__title" aria-label="情节摘要" />

                                <div class="ws-beat__anchors">
                                    <!-- 因果倒置警示（仅文字与图标用 danger） -->
                                    <div v-if="getInversion(b)" class="ws-pop-wrap">
                                        <button
                                            type="button"
                                            class="ws-danger-link"
                                            @click.stop="fixPopoverId = fixPopoverId === b.id ? '' : b.id"
                                        >
                                            <span class="i-lucide-alert-triangle ws-ico-xs" aria-hidden="true" />
                                            早于前因（{{ getInversion(b)!.selfLabel }}←{{ getInversion(b)!.causeLabel }}）
                                        </button>
                                        <div v-if="fixPopoverId === b.id" class="ws-popover nb-ui-popover-surface" @click.stop>
                                            <div class="ws-pop__title">因果倒置</div>
                                            <div class="ws-pop__desc">
                                                本拍排在 {{ getInversion(b)!.selfLabel }}，但前因「{{ getInversion(b)!.causeSummary.slice(0, 14) }}…」在 {{ getInversion(b)!.causeLabel }}。
                                            </div>
                                            <div class="ws-pop__actions">
                                                <Button size="sm" variant="secondary" @click="scheduleBeatToChapter(b.id, 'ch-4')">后移至第 4 章</Button>
                                                <Button size="sm" variant="ghost" @click="detachCause(b.id, getInversion(b)!.causeId)">断开此因果</Button>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- 正常前后因果锚点 -->
                                    <template v-else-if="!isUnlinked(b)">
                                        <button
                                            v-if="b.causedBy.length > 0"
                                            type="button"
                                            class="ws-anchor-link"
                                            @click.stop="jumpToBeat(b.causedBy[0]!)"
                                        >
                                            ← {{ carrierLabel(beatById.get(b.causedBy[0]!)!) }}<template v-if="b.causedBy.length > 1"> +{{ b.causedBy.length - 1 }}</template>
                                        </button>
                                        <button
                                            v-if="(childrenByParent.get(b.id)?.length ?? 0) > 0"
                                            type="button"
                                            class="ws-anchor-link"
                                            @click.stop="jumpToBeat(childrenByParent.get(b.id)![0]!.id)"
                                        >
                                            → {{ carrierLabel(childrenByParent.get(b.id)![0]!) }}
                                        </button>
                                        <span v-if="b.standalone" class="ws-quiet-tag">独立日常</span>
                                    </template>

                                    <!-- 未接因（中性弱态，绝不用红黄警示） -->
                                    <div v-else class="ws-pop-wrap">
                                        <button
                                            type="button"
                                            class="ws-unlinked-btn"
                                            @click.stop="attachPopoverId = attachPopoverId === b.id ? '' : b.id"
                                        >
                                            <span class="ws-unlinked-ring" aria-hidden="true" />
                                            未接因
                                        </button>
                                        <div v-if="attachPopoverId === b.id" class="ws-popover nb-ui-popover-surface" @click.stop>
                                            <div class="ws-pop__title">为本拍接上前因</div>
                                            <Input v-model="attachQuery" size="sm" placeholder="搜前文或前史情节…" />
                                            <div class="ws-pop__list">
                                                <button
                                                    v-for="cand in attachCandidates(b.id)"
                                                    :key="cand.id"
                                                    type="button"
                                                    class="ws-pop__item"
                                                    @click="attachCause(b.id, cand.id)"
                                                >
                                                    <span class="ws-num ws-pop__ch">{{ carrierLabel(cand) }}</span>
                                                    <span class="ws-pop__txt">{{ cand.summary }}</span>
                                                </button>
                                            </div>
                                            <div class="ws-pop__foot">
                                                <button type="button" class="ws-text-btn" @click="markStandalone(b.id)">标为独立日常</button>
                                                <button type="button" class="ws-text-btn" @click="attachPopoverId = ''">关闭</button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <!-- 第 2 层：细纲备注（默认 2 行，聚焦展开，无框无底） -->
                            <textarea
                                v-model="b.note"
                                :rows="b.note.length > 34 ? 2 : 1"
                                class="ws-beat__note"
                                placeholder="补充经过、动机或情绪转折…"
                                aria-label="细纲备注"
                            />

                            <!-- 第 3 层：极轻注脚行（无胶囊，纯文字 + 微图标平铺） -->
                            <div class="ws-beat__foot">
                                <span v-for="l in b.lines" :key="l" class="ws-foot-item">
                                    <span class="ws-dot-line" :data-tier="lineTier(l)" />
                                    {{ l }}
                                </span>
                                <span class="ws-foot-sep" aria-hidden="true">·</span>
                                <span class="ws-foot-item">{{ b.actors.join("、") }}</span>
                                <template v-if="b.settingChange">
                                    <span class="ws-foot-sep" aria-hidden="true">·</span>
                                    <span class="ws-foot-change">
                                        <span class="i-lucide-sliders-horizontal ws-ico-xs" aria-hidden="true" />
                                        {{ b.settingChange }}
                                    </span>
                                </template>
                                <template v-for="t in b.tags" :key="t">
                                    <span class="ws-foot-sep" aria-hidden="true">·</span>
                                    <span class="ws-foot-item">{{ t }}</span>
                                </template>
                                <span class="ws-beat__hover-ops">
                                    <button
                                        v-if="b.at === 'chapter'"
                                        type="button"
                                        class="ws-text-btn"
                                        @click.stop="moveToUnscheduled(b.id)"
                                    >
                                        移至未排章
                                    </button>
                                    <button
                                        type="button"
                                        class="ws-text-btn"
                                        @click.stop="mode = 'causal'; selectedBeatId = b.id"
                                    >
                                        在因果树中看
                                    </button>
                                </span>
                            </div>
                        </article>

                        <!-- 章末回车即续写（自然游离，不弹窗） -->
                        <div class="ws-ghost">
                            <span class="i-lucide-plus ws-ico-xs" aria-hidden="true" />
                            <input
                                v-model="newBeatDraft"
                                class="ws-ghost__input"
                                placeholder="写下一拍，回车落入本章…"
                                @keydown.enter.prevent="addBeatInCurrentScope"
                            />
                        </div>
                    </div>
                </div>
            </main>

            <!-- 右栏：局部因果小窗（264px，纵向三段简表 + 本章未接因） -->
            <aside v-if="localCausalOpen" class="ws-local">
                <div class="ws-local__head">
                    <span class="ws-local__title">局部因果</span>
                    <IconButton size="sm" aria-label="收起局部因果" @click="localCausalOpen = false">
                        <span class="i-lucide-x ws-ico-xs" aria-hidden="true" />
                    </IconButton>
                </div>

                <div v-if="selectedBeat" class="ws-chain">
                    <!-- 上段：前因 -->
                    <div class="ws-chain__sec">
                        <div class="ws-chain__label">前因</div>
                        <div v-if="localCauses.length === 0" class="ws-chain__empty">暂无上游前因</div>
                        <button
                            v-for="c in localCauses"
                            :key="c.id"
                            type="button"
                            class="ws-chain__node"
                            @click="jumpToBeat(c.id)"
                        >
                            <span class="ws-num ws-chain__ch">{{ carrierLabel(c) }}</span>
                            <span class="ws-chain__txt">{{ c.summary }}</span>
                        </button>
                    </div>

                    <div class="ws-chain__rail" aria-hidden="true" />

                    <!-- 中段：当前拍 -->
                    <div class="ws-chain__current">
                        <div class="ws-chain__cur-meta">
                            <span class="ws-num">{{ carrierLabel(selectedBeat) }}</span>
                            <span>当前拍</span>
                        </div>
                        <div class="ws-chain__cur-txt">{{ selectedBeat.summary }}</div>
                    </div>

                    <div class="ws-chain__rail" aria-hidden="true" />

                    <!-- 下段：后果 -->
                    <div class="ws-chain__sec">
                        <div class="ws-chain__label">后果</div>
                        <div v-if="localEffects.length === 0" class="ws-chain__empty">
                            暂无下游
                            <button type="button" class="ws-text-btn ws-text-btn--accent" @click="growChildBeat(selectedBeat.id)">+ 长后果</button>
                        </div>
                        <button
                            v-for="e in localEffects"
                            :key="e.id"
                            type="button"
                            class="ws-chain__node"
                            @click="jumpToBeat(e.id)"
                        >
                            <span class="ws-num ws-chain__ch">{{ carrierLabel(e) }}</span>
                            <span class="ws-chain__txt">{{ e.summary }}</span>
                        </button>
                    </div>
                </div>

                <!-- 底部：本章未接因轻动作 -->
                <div class="ws-local__unlinked">
                    <div class="ws-local__subhead">
                        <span>本章未接因</span>
                        <span class="ws-num">{{ chapterUnlinkedBeats.length }}</span>
                    </div>
                    <div v-if="chapterUnlinkedBeats.length === 0" class="ws-chain__empty">本章情节均已接入因果或归档</div>
                    <div v-for="ub in chapterUnlinkedBeats" :key="ub.id" class="ws-unlinked-row">
                        <div class="ws-unlinked-row__txt">{{ ub.summary }}</div>
                        <div class="ws-unlinked-row__ops">
                            <button
                                type="button"
                                class="ws-text-btn ws-text-btn--accent"
                                @click="selectedBeatId = ub.id; attachPopoverId = ub.id"
                            >
                                接前因
                            </button>
                            <button type="button" class="ws-text-btn" @click="markStandalone(ub.id)">标日常</button>
                        </div>
                    </div>
                </div>
            </aside>
        </div>

        <!-- 模式 2：因果梳理（左抽屉[待收编 / 承载树] · 右主区[缩进大纲树 / 纸面 SVG 画布]） -->
        <div v-else class="ws-causal">
            <!-- 左抽屉 -->
            <aside class="ws-drawer">
                <div class="ws-drawer__tabs">
                    <button
                        type="button"
                        class="ws-dtab"
                        :class="{'ws-dtab--active': drawerTab === 'inbox'}"
                        @click="drawerTab = 'inbox'"
                    >
                        待收编 <span class="ws-num">{{ inboxTotal }}</span>
                    </button>
                    <button
                        type="button"
                        class="ws-dtab"
                        :class="{'ws-dtab--active': drawerTab === 'carrier'}"
                        @click="drawerTab = 'carrier'"
                    >
                        承载树
                    </button>
                </div>

                <!-- 待收编三栏 -->
                <div v-if="drawerTab === 'inbox'" class="ws-inbox">
                    <div class="ws-inbox__sec">
                        <div class="ws-inbox__head">
                            <span>未接因</span>
                            <span class="ws-num">{{ unlinkedList.length }}</span>
                        </div>
                        <div v-for="b in unlinkedList" :key="b.id" class="ws-inbox__item">
                            <div class="ws-inbox__line">
                                <span class="ws-num ws-inbox__ch">{{ carrierLabel(b) }}</span>
                                <span class="ws-inbox__txt">{{ b.summary }}</span>
                            </div>
                            <div class="ws-inbox__ops">
                                <button
                                    type="button"
                                    class="ws-text-btn ws-text-btn--accent"
                                    @click="attachCause(b.id, selectedBeatId === b.id ? 'c4-1' : selectedBeatId)"
                                >
                                    接到选中拍下
                                </button>
                                <button type="button" class="ws-text-btn" @click="markStandalone(b.id)">标日常</button>
                            </div>
                        </div>
                    </div>

                    <div class="ws-inbox__sec">
                        <div class="ws-inbox__head">
                            <span>悬尾未接</span>
                            <span class="ws-num">{{ danglingList.length }}</span>
                        </div>
                        <div v-for="b in danglingList" :key="b.id" class="ws-inbox__item">
                            <div class="ws-inbox__line">
                                <span class="ws-num ws-inbox__ch">{{ carrierLabel(b) }}</span>
                                <span class="ws-inbox__txt">{{ b.summary }}</span>
                            </div>
                            <div class="ws-inbox__ops">
                                <button type="button" class="ws-text-btn ws-text-btn--accent" @click="growChildBeat(b.id)">+ 长后果</button>
                                <button type="button" class="ws-text-btn" @click="selectedBeatId = b.id">定位</button>
                            </div>
                        </div>
                    </div>

                    <div class="ws-inbox__sec">
                        <div class="ws-inbox__head">
                            <span>无源缺因</span>
                            <span class="ws-num">{{ rootlessList.length }}</span>
                        </div>
                        <div v-for="b in rootlessList" :key="b.id" class="ws-inbox__item">
                            <div class="ws-inbox__line">
                                <span class="ws-num ws-inbox__ch">{{ carrierLabel(b) }}</span>
                                <span class="ws-inbox__txt">{{ b.summary }}</span>
                            </div>
                            <div class="ws-inbox__ops">
                                <button type="button" class="ws-text-btn ws-text-btn--accent" @click="insertCauseBefore(b.id)">+ 补前因</button>
                                <button type="button" class="ws-text-btn" @click="selectedBeatId = b.id">定位</button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 承载树（方便边看因果边把节点落入具体章节） -->
                <div v-else class="ws-drawer-carrier">
                    <div v-for="vol in VOLUMES_R3" :key="vol.id" class="ws-vol">
                        <div class="ws-vol__head">{{ vol.title }}</div>
                        <div v-for="ch in vol.chapters" :key="ch.id" class="ws-ch-drop">
                            <span class="ws-num ws-ch-drop__no">第{{ ch.number }}章</span>
                            <span class="ws-ch-drop__name">{{ ch.title }}</span>
                            <button
                                v-if="selectedBeat && selectedBeat.chapterId !== ch.id"
                                type="button"
                                class="ws-text-btn ws-text-btn--accent"
                                @click="scheduleBeatToChapter(selectedBeat.id, ch.id)"
                            >
                                落入
                            </button>
                        </div>
                    </div>
                </div>
            </aside>

            <!-- 右主区 2A：缩进因果大纲树（左自由缩进 + 右定宽 76px 章标轨） -->
            <main v-if="causalView === 'outline'" class="ws-ctree">
                <div class="ws-ctree__head">
                    <span>因果大纲树</span>
                    <span class="ws-ctree__head-right">
                        <span class="ws-ctree__kbd">Tab 长后果 · Shift+Tab 补前因</span>
                        <span class="ws-ctree__col-label">承载章节</span>
                    </span>
                </div>

                <div class="ws-ctree__list">
                    <div
                        v-for="row in causalTreeRows"
                        :key="row.beat.id"
                        class="ws-cnode"
                        :class="{'ws-cnode--active': selectedBeatId === row.beat.id}"
                        @click="selectedBeatId = row.beat.id"
                    >
                        <div class="ws-cnode__left" :style="{paddingLeft: `${row.depth * 24}px`}">
                            <!-- 每级缩进的 1px 垂直引导线 -->
                            <span
                                v-for="g in row.depth"
                                :key="g"
                                class="ws-guide"
                                :style="{left: `${(g - 1) * 24 + 9}px`}"
                                aria-hidden="true"
                            />

                            <button
                                v-if="row.hasChildren"
                                type="button"
                                class="ws-cnode__toggle"
                                :aria-label="row.collapsed ? '展开下游' : '折叠下游'"
                                @click.stop="collapsedNodes[row.beat.id] = !collapsedNodes[row.beat.id]"
                            >
                                <span :class="row.collapsed ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" class="ws-ico-xs" />
                            </button>
                            <span v-else class="ws-cnode__spacer" />

                            <span class="ws-dot-status" :data-written="row.beat.status === 'written' ? 'yes' : 'no'" />

                            <div class="ws-cnode__content">
                                <div class="ws-cnode__mainline">
                                    <input
                                        v-model="row.beat.summary"
                                        class="ws-cnode__input"
                                        aria-label="节点摘要"
                                        @keydown.tab.exact.prevent="growChildBeat(row.beat.id)"
                                        @keydown.shift.tab.prevent="insertCauseBefore(row.beat.id)"
                                    />
                                    <span class="ws-cnode__inline-ops">
                                        <button type="button" class="ws-text-btn" @click.stop="growChildBeat(row.beat.id)">+后果</button>
                                        <button type="button" class="ws-text-btn" @click.stop="insertCauseBefore(row.beat.id)">+前因</button>
                                    </span>
                                </div>

                                <!-- 第二前因汇合次行（严格对齐正文左缘） -->
                                <div v-for="sec in row.secondaryCauses" :key="sec.id" class="ws-cnode__sec">
                                    <button type="button" class="ws-sec-link" @click.stop="selectedBeatId = sec.id">
                                        ↳ 另源于：<span class="ws-num">{{ carrierLabel(sec) }}</span> {{ sec.summary.slice(0, 24) }}
                                    </button>
                                </div>

                                <!-- 设定变更 / 伏笔轻注脚 -->
                                <div v-if="row.beat.settingChange || row.beat.tags.length" class="ws-cnode__meta">
                                    <span v-if="row.beat.settingChange" class="ws-foot-change">{{ row.beat.settingChange }}</span>
                                    <span v-for="t in row.beat.tags" :key="t" class="ws-foot-item">{{ t }}</span>
                                </div>
                            </div>
                        </div>

                        <!-- 右侧倒置警示 + 固定 76px 右对齐章标轨 -->
                        <div class="ws-cnode__right">
                            <div v-if="row.inversion" class="ws-pop-wrap">
                                <button
                                    type="button"
                                    class="ws-danger-link"
                                    @click.stop="fixPopoverId = fixPopoverId === row.beat.id ? '' : row.beat.id"
                                >
                                    <span class="i-lucide-alert-triangle ws-ico-xs" aria-hidden="true" />
                                    早于前因（{{ row.inversion.selfLabel }}←{{ row.inversion.causeLabel }}）
                                </button>
                                <div v-if="fixPopoverId === row.beat.id" class="ws-popover nb-ui-popover-surface" @click.stop>
                                    <div class="ws-pop__title">修复因果倒置</div>
                                    <div class="ws-pop__desc">
                                        本拍在 {{ row.inversion.selfLabel }}，早于前因「{{ row.inversion.causeSummary.slice(0, 12) }}…」（{{ row.inversion.causeLabel }}）。
                                    </div>
                                    <div class="ws-pop__actions">
                                        <Button size="sm" variant="secondary" @click="scheduleBeatToChapter(row.beat.id, 'ch-4')">后移至第 4 章</Button>
                                        <Button size="sm" variant="ghost" @click="detachCause(row.beat.id, row.inversion.causeId)">断开因果</Button>
                                    </div>
                                </div>
                            </div>

                            <div class="ws-pop-wrap ws-ch-rail">
                                <button
                                    type="button"
                                    class="ws-num ws-ch-badge"
                                    :class="{'ws-ch-badge--unscheduled': row.beat.at === 'unscheduled'}"
                                    @click.stop="schedulePopoverId = schedulePopoverId === row.beat.id ? '' : row.beat.id"
                                >
                                    {{ carrierLabel(row.beat) }}
                                </button>
                                <div v-if="schedulePopoverId === row.beat.id" class="ws-popover ws-popover--sm nb-ui-popover-surface" @click.stop>
                                    <div class="ws-pop__title">排入章节</div>
                                    <button
                                        v-for="ch in VOLUMES_R3.flatMap((v) => v.chapters)"
                                        :key="ch.id"
                                        type="button"
                                        class="ws-pop__item"
                                        @click="scheduleBeatToChapter(row.beat.id, ch.id)"
                                    >
                                        <span class="ws-num ws-pop__ch">第{{ ch.number }}章</span>
                                        <span class="ws-pop__txt">{{ ch.title }}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            <!-- 右主区 2B：纸面 SVG 因果画布（透出底纹 + 纸片节点 + 水平平滑三次贝塞尔） -->
            <main v-else class="ws-canvas-area">
                <div class="ws-canvas-scroll">
                    <div class="ws-canvas-stage" :style="{width: `${canvasLayout.width}px`, height: `${canvasLayout.height}px`}">
                        <svg class="ws-canvas-svg" :width="canvasLayout.width" :height="canvasLayout.height">
                            <g v-for="e in canvasLayout.edges" :key="e.key">
                                <path
                                    :d="e.d"
                                    fill="none"
                                    :class="[
                                        'ws-edge',
                                        e.inverted ? 'ws-edge--danger' : e.highlighted ? 'ws-edge--active' : '',
                                        !e.primary ? 'ws-edge--secondary' : '',
                                    ]"
                                />
                                <circle
                                    :cx="e.endX"
                                    :cy="e.endY"
                                    r="3"
                                    :class="[
                                        'ws-edge-dot',
                                        e.inverted ? 'ws-edge-dot--danger' : e.highlighted ? 'ws-edge-dot--active' : '',
                                    ]"
                                />
                                <!-- 倒置曲线中点警示菱标（不只靠颜色） -->
                                <g v-if="e.inverted" :transform="`translate(${e.midX}, ${e.midY})`">
                                    <rect x="-7" y="-7" width="14" height="14" rx="2" transform="rotate(45)" class="ws-edge-warn-bg" />
                                    <text x="0" y="3.5" text-anchor="middle" class="ws-edge-warn-txt">!</text>
                                </g>
                            </g>
                        </svg>

                        <button
                            v-for="n in canvasLayout.nodes"
                            :key="n.beat.id"
                            type="button"
                            class="ws-paper-card"
                            :class="{
                                'ws-paper-card--planned': n.beat.status === 'planned',
                                'ws-paper-card--selected': selectedBeatId === n.beat.id,
                                'ws-paper-card--dim': canvasLayout.relatedIds.size > 0 && !canvasLayout.relatedIds.has(n.beat.id) && !n.inversion,
                            }"
                            :style="{left: `${n.x}px`, top: `${n.y}px`, width: `${n.w}px`, minHeight: `${n.h}px`}"
                            @click="selectedBeatId = n.beat.id"
                        >
                            <div class="ws-paper-card__txt">{{ n.beat.summary }}</div>
                            <div class="ws-paper-card__foot">
                                <span class="ws-paper-card__line">
                                    <span class="ws-dot-line" :data-tier="lineTier(n.beat.lines[0] ?? '')" />
                                    {{ n.beat.lines[0] }}
                                </span>
                                <span v-if="n.inversion" class="ws-paper-card__danger">早于前因</span>
                                <span v-else class="ws-num ws-paper-card__ch">{{ carrierLabel(n.beat) }}</span>
                            </div>
                        </button>
                    </div>
                </div>

                <!-- 画布底停靠细编条（不遮画布，选中任意纸片立刻改详情或跳写章） -->
                <footer v-if="selectedBeat" class="ws-canvas-dock">
                    <div class="ws-dock__main">
                        <span class="ws-num ws-dock__ch">{{ carrierLabel(selectedBeat) }}</span>
                        <input v-model="selectedBeat.summary" class="ws-dock__title" aria-label="画布选中节点摘要" />
                        <span v-if="selectedBeat.settingChange" class="ws-foot-change">{{ selectedBeat.settingChange }}</span>
                    </div>
                    <div class="ws-dock__ops">
                        <Button size="sm" variant="ghost" @click="growChildBeat(selectedBeat.id)">+ 长后果</Button>
                        <Button size="sm" variant="secondary" @click="jumpToBeat(selectedBeat.id, 'chapter')">去本章编排</Button>
                    </div>
                </footer>
            </main>
        </div>
    </div>
</template>

<style scoped>
.ws-root {
    background: var(--bg-panel);
    color: var(--text-main);
    min-height: 856px;
    display: flex;
    flex-direction: column;
}
.ws-ico {
    display: inline-block;
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}
.ws-ico-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    flex-shrink: 0;
}
.ws-num {
    font-variant-numeric: tabular-nums;
}
.ws-muted {
    color: var(--text-muted);
}

/* 顶栏 */
.ws-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    border-bottom: var(--border-w) solid var(--divider);
}
.ws-bar__left,
.ws-bar__right {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}
.ws-title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
}
.ws-line-filter {
    width: 176px;
}
.ws-toast {
    font-size: var(--text-xs);
    color: var(--accent-main);
}

/* 共享微点 */
.ws-dot-status {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    background: var(--text-main);
}
.ws-dot-status[data-written="no"] {
    background: transparent;
    border: 1.5px dashed var(--text-secondary);
}
.ws-dot-line {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--text-muted);
    flex-shrink: 0;
}
.ws-dot-line[data-tier="main"] {
    background: var(--accent-main);
}

/* 文字轻按钮 */
.ws-text-btn {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    border: 0;
    padding: 3px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}
.ws-text-btn:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.ws-text-btn--accent {
    color: var(--accent-main);
}

/* ========== 模式 1：写章编排 ========== */
.ws-write {
    display: grid;
    grid-template-columns: 204px minmax(540px, 1fr);
    flex: 1;
}
.ws-write--with-side {
    grid-template-columns: 204px minmax(540px, 1fr) 264px;
}

/* 左承载树（plain 无框列表，右侧缩进细竖线） */
.ws-carrier {
    padding: var(--space-4) var(--space-3);
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.ws-carrier::after {
    content: "";
    position: absolute;
    right: 0;
    top: 16px;
    bottom: 16px;
    width: var(--border-w);
    background: var(--divider);
}
.ws-tree-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    border: 0;
    padding: 6px var(--space-2);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    cursor: pointer;
    text-align: left;
}
.ws-tree-row:hover {
    background: var(--overlay-item-active);
}
.ws-tree-row--active {
    background: var(--accent-soft);
    color: var(--accent-main);
    font-weight: 500;
}
.ws-tree-row__name {
    flex: 1;
}
.ws-tree-row__count {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}
.ws-vol {
    margin-top: var(--space-2);
}
.ws-vol__head {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    border: 0;
    padding: 4px var(--space-2);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: 600;
    cursor: pointer;
    text-align: left;
}
.ws-vol__list {
    display: flex;
    flex-direction: column;
    gap: 1px;
}
.ws-ch-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 4px 2px var(--space-2);
    border-radius: var(--radius-control);
}
.ws-ch-item:hover {
    background: var(--overlay-item-active);
}
.ws-ch-item--active {
    background: var(--accent-soft);
}
.ws-ch-item__main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    border: 0;
    padding: 4px 0;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    cursor: pointer;
    text-align: left;
}
.ws-ch-item--active .ws-ch-item__main {
    color: var(--accent-main);
    font-weight: 500;
}
.ws-ch-item__no {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}
.ws-ch-item--active .ws-ch-item__no {
    color: var(--accent-main);
}
.ws-ch-item__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ws-ch-item__cnt {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.ws-ch-item__write {
    opacity: 0;
}
.ws-ch-item:hover .ws-ch-item__write,
.ws-ch-item--active .ws-ch-item__write {
    opacity: 1;
}
.ws-carrier__sep {
    height: var(--border-w);
    background: var(--divider);
    margin: var(--space-3) var(--space-2);
}

/* 中栏：本章纸面 */
.ws-paper {
    padding: var(--space-5) var(--space-6) var(--space-7);
    min-width: 0;
}
.ws-paper__inner {
    max-width: 680px;
    margin: 0 auto;
}
.ws-paper__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-4);
}
.ws-paper__title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
}
.ws-paper__subtitle {
    font-weight: 500;
    color: var(--text-secondary);
}
.ws-paper__head-right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
.ws-state-label {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 待承接极轻条 */
.ws-incoming {
    padding: var(--space-2) var(--space-3);
    margin-bottom: var(--space-4);
    border-radius: var(--radius-control);
    border: var(--border-w) dashed var(--divider);
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.ws-incoming__label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ws-incoming__items {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ws-incoming__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-xs);
}
.ws-incoming__text {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 三层减噪节拍行（无边框卡片、无左色条、零胶囊） */
.ws-beats {
    display: flex;
    flex-direction: column;
}
.ws-beat {
    padding: var(--space-3) var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ws-beat--planned {
    border-bottom-style: dashed;
}
.ws-beat:hover,
.ws-beat--selected {
    background: var(--bg-surface);
}
.ws-beat__row1 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}
.ws-beat__idx {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    width: 18px;
    flex-shrink: 0;
}
.ws-beat__title {
    flex: 1;
    min-width: 0;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    font: 600 var(--text-sm)/1.45 inherit;
    outline: none;
}
.ws-beat__anchors {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}
.ws-anchor-link {
    border: 0;
    padding: 1px 4px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}
.ws-anchor-link:hover {
    background: var(--overlay-item-active);
    color: var(--accent-main);
}
.ws-quiet-tag {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.ws-unlinked-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 0;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}
.ws-unlinked-btn:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.ws-unlinked-ring {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-pill);
    border: 1.5px dashed var(--text-muted);
}
.ws-danger-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: 0;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}
.ws-danger-link:hover {
    background: var(--status-danger-bg);
}

.ws-beat__note {
    margin-left: 26px;
    border: 0;
    padding: 0;
    resize: none;
    background: transparent;
    color: var(--text-secondary);
    font: 400 var(--text-xs)/1.6 inherit;
    outline: none;
}
.ws-beat__foot {
    margin-left: 26px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ws-foot-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}
.ws-foot-sep {
    opacity: 0.45;
}
.ws-foot-change {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent-main);
}
.ws-beat__hover-ops {
    margin-left: auto;
    display: inline-flex;
    gap: 6px;
    opacity: 0;
}
.ws-beat:hover .ws-beat__hover-ops,
.ws-beat--selected .ws-beat__hover-ops {
    opacity: 1;
}

.ws-ghost {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-2) var(--space-3) 26px;
    color: var(--text-muted);
}
.ws-ghost__input {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
    outline: none;
}

/* 锚定浮层 */
.ws-pop-wrap {
    position: relative;
}
.ws-popover {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    z-index: 30;
    width: 304px;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.ws-popover--sm {
    width: 224px;
}
.ws-pop__title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
}
.ws-pop__desc {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    line-height: 1.5;
}
.ws-pop__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 180px;
    overflow-y: auto;
}
.ws-pop__item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    border: 0;
    padding: 5px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
}
.ws-pop__item:hover {
    background: var(--overlay-item-active);
}
.ws-pop__ch {
    flex-shrink: 0;
    color: var(--text-muted);
    width: 44px;
}
.ws-pop__txt {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ws-pop__actions,
.ws-pop__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding-top: 4px;
    border-top: var(--border-w) solid var(--divider);
}

/* 右栏：局部因果小窗（纵向三段简表） */
.ws-local {
    padding: var(--space-4) var(--space-4);
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}
.ws-local::before {
    content: "";
    position: absolute;
    left: 0;
    top: 16px;
    bottom: 16px;
    width: var(--border-w);
    background: var(--divider);
}
.ws-local__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.ws-local__title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
}
.ws-chain {
    display: flex;
    flex-direction: column;
}
.ws-chain__sec {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ws-chain__label {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.ws-chain__empty {
    font-size: var(--text-xs);
    color: var(--text-muted);
    display: flex;
    align-items: center;
    gap: 6px;
}
.ws-chain__node {
    display: flex;
    align-items: baseline;
    gap: 6px;
    border: 0;
    padding: 4px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
}
.ws-chain__node:hover {
    background: var(--overlay-item-active);
}
.ws-chain__ch {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}
.ws-chain__txt {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ws-chain__rail {
    width: var(--border-w);
    height: 16px;
    margin: 4px 0 4px 12px;
    background: var(--divider);
}
.ws-chain__current {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg-surface);
}
.ws-chain__cur-meta {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-2xs);
    color: var(--accent-main);
    margin-bottom: 2px;
}
.ws-chain__cur-txt {
    font-size: var(--text-xs);
    font-weight: 500;
    line-height: 1.45;
}
.ws-local__unlinked {
    padding-top: var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.ws-local__subhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
}
.ws-unlinked-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 0;
    border-bottom: var(--border-w) dashed var(--divider);
}
.ws-unlinked-row__txt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    line-height: 1.45;
}
.ws-unlinked-row__ops {
    display: flex;
    gap: 8px;
}

/* ========== 模式 2：因果梳理 ========== */
.ws-causal {
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    flex: 1;
}
.ws-drawer {
    padding: var(--space-3);
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}
.ws-drawer::after {
    content: "";
    position: absolute;
    right: 0;
    top: 16px;
    bottom: 16px;
    width: var(--border-w);
    background: var(--divider);
}
.ws-drawer__tabs {
    display: flex;
    gap: 4px;
    border-bottom: var(--border-w) solid var(--divider);
    padding-bottom: var(--space-2);
}
.ws-dtab {
    flex: 1;
    border: 0;
    padding: 5px 8px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}
.ws-dtab--active {
    background: var(--accent-soft);
    color: var(--accent-main);
    font-weight: 500;
}
.ws-inbox {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}
.ws-inbox__sec {
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.ws-inbox__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--text-muted);
}
.ws-inbox__item {
    padding: 6px 8px;
    border-radius: var(--radius-control);
    background: var(--bg-surface);
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ws-inbox__line {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: var(--text-xs);
}
.ws-inbox__ch {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.ws-inbox__txt {
    color: var(--text-main);
    line-height: 1.4;
}
.ws-inbox__ops {
    display: flex;
    gap: 8px;
}
.ws-drawer-carrier {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.ws-ch-drop {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
}
.ws-ch-drop:hover {
    background: var(--overlay-item-active);
}
.ws-ch-drop__no {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    flex-shrink: 0;
}
.ws-ch-drop__name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 2A：缩进因果大纲树 */
.ws-ctree {
    padding: var(--space-4) var(--space-6) var(--space-7);
    min-width: 0;
}
.ws-ctree__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ws-ctree__head-right {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
}
.ws-ctree__kbd {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    opacity: 0.78;
}
.ws-ctree__col-label {
    width: 76px;
    text-align: right;
}
.ws-ctree__list {
    display: flex;
    flex-direction: column;
}
.ws-cnode {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 8px 6px;
    border-bottom: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
}
.ws-cnode:hover,
.ws-cnode--active {
    background: var(--bg-surface);
}
.ws-cnode__left {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 6px;
}
.ws-guide {
    position: absolute;
    top: -8px;
    bottom: -8px;
    width: var(--border-w);
    background: var(--divider);
}
.ws-cnode__toggle {
    width: 18px;
    height: 18px;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
}
.ws-cnode__spacer {
    width: 18px;
    flex-shrink: 0;
}
.ws-cnode__left .ws-dot-status {
    margin-top: 6px;
}
.ws-cnode__content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.ws-cnode__mainline {
    display: flex;
    align-items: center;
    gap: 6px;
}
.ws-cnode__input {
    flex: 1;
    min-width: 0;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    font: 500 var(--text-sm)/1.45 inherit;
    outline: none;
}
.ws-cnode__inline-ops {
    display: inline-flex;
    gap: 4px;
    opacity: 0;
    flex-shrink: 0;
}
.ws-cnode:hover .ws-cnode__inline-ops,
.ws-cnode--active .ws-cnode__inline-ops {
    opacity: 1;
}
.ws-cnode__sec {
    padding-top: 1px;
}
.ws-sec-link {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
    text-align: left;
}
.ws-sec-link:hover {
    color: var(--accent-main);
}
.ws-cnode__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    padding-top: 2px;
}
.ws-cnode__right {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-shrink: 0;
}
.ws-ch-rail {
    width: 76px;
    display: flex;
    justify-content: flex-end;
}
.ws-ch-badge {
    border: var(--border-w) solid transparent;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
    white-space: nowrap;
}
.ws-ch-badge:hover {
    background: var(--overlay-item-active);
}
.ws-ch-badge--unscheduled {
    border-style: dashed;
    border-color: var(--divider);
    color: var(--text-muted);
}

/* 2B：纸面 SVG 因果画布 */
.ws-canvas-area {
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--bg-main);
}
.ws-canvas-scroll {
    flex: 1;
    overflow: auto;
    background-image: radial-gradient(color-mix(in srgb, var(--text-main) 10%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
}
.ws-canvas-stage {
    position: relative;
}
.ws-canvas-svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
}
.ws-edge {
    stroke: color-mix(in srgb, var(--text-main) 26%, transparent);
    stroke-width: 1.5;
}
.ws-edge--secondary {
    stroke-width: 1.25;
    stroke-dasharray: 4 4;
}
.ws-edge--active {
    stroke: var(--accent-main);
}
.ws-edge--danger {
    stroke: var(--status-danger);
    stroke-width: 1.75;
}
.ws-edge-dot {
    fill: color-mix(in srgb, var(--text-main) 34%, transparent);
}
.ws-edge-dot--active {
    fill: var(--accent-main);
}
.ws-edge-dot--danger {
    fill: var(--status-danger);
}
.ws-edge-warn-bg {
    fill: var(--status-danger);
}
.ws-edge-warn-txt {
    fill: var(--bg-panel);
    font-size: 10px;
    font-weight: 700;
}

.ws-paper-card {
    position: absolute;
    padding: 9px 11px;
    border-radius: var(--radius-panel);
    border: var(--border-w) solid var(--panel-outline);
    background: var(--bg-panel);
    box-shadow: var(--shell-card-shadow);
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
}
.ws-paper-card--planned {
    border-style: dashed;
    background: color-mix(in srgb, var(--bg-panel) 84%, var(--bg-main));
    box-shadow: none;
}
.ws-paper-card--selected {
    border-color: var(--accent-main);
    box-shadow: 0 0 0 1px var(--accent-main);
}
.ws-paper-card--dim {
    opacity: 0.56;
}
.ws-paper-card__txt {
    font-size: var(--text-xs);
    line-height: 1.4;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.ws-paper-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.ws-paper-card__line {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ws-paper-card__ch {
    flex-shrink: 0;
}
.ws-paper-card__danger {
    color: var(--status-danger);
    font-weight: 600;
    flex-shrink: 0;
}

.ws-canvas-dock {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
}
.ws-dock__main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
}
.ws-dock__ch {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}
.ws-dock__title {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font: 600 var(--text-sm)/1.4 inherit;
    outline: none;
}
.ws-dock__ops {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
}
</style>
