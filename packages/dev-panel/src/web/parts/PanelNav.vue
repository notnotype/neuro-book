<script setup lang="ts">
import {Badge, Input, Select, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";
import {statusDisplay, taskLabel, workLabel, type Tone} from "../host/format.js";
import {
    arrangeNavWorks,
    describeSwarmPosture,
    entryActive,
    foldNavTasks,
    formatSwarmPhase,
    LIVE_ENTRIES,
    NAV_ARRANGES,
    NAV_GROUPS,
    NAV_RECENT_DAYS,
    type NavArrange,
    type NavCount,
    type RailContext,
} from "../host/nav.js";
import {isPlainClick, swarmHref, swarmsHubHref, taskHref, workHref} from "../host/routes.js";
import type {OverviewWork, SwarmSummary} from "../host/types.js";

/** 面板上下文次浮岛与手机抽屉共用的导航零件。契约见同名 .md。 */
const props = withDefaults(defineProps<{
    works: OverviewWork[] | null;
    current: {path: string; workId: string | null; taskId: string | null};
    expanded: Record<string, boolean>;
    counts?: Partial<Record<NavCount, number>>;
    writable: {ok: boolean; code: string | null} | null;
    now?: Date;
    inset?: boolean;
    arrange?: NavArrange;
    context?: RailContext;
    swarms?: readonly SwarmSummary[];
    inDrawer?: boolean;
}>(), {
    counts: () => ({}),
    now: undefined,
    inset: true,
    arrange: "swarm",
    context: "works",
    swarms: () => [],
    inDrawer: false,
});

const emit = defineEmits<{
    navigate: [href: string];
    toggle: [workId: string, open: boolean];
    arrange: [value: NavArrange];
}>();

const worksHeadingId = `nbdev-nav-works-${useId()}`;

type Row = {
    key: string;
    kind: "work" | "task" | "fold";
    workId: string;
    href: string;
    number: string;
    title: string;
    current: boolean;
    ancestor: boolean;
    open: boolean;
    tone: Tone | null;
    marked: boolean;
    statusText: string;
    waiting: number;
    moving: boolean;
    hasSwarm: boolean;
    swarmTag: string | null;
    swarmTone: "running" | "warning" | "info" | "neutral" | null;
};

type Branch = {work: Row; tasks: Row[]; fold: Row | null};

const swarmByWorkId = computed(() => {
    const map = new Map<string, SwarmSummary>();
    for (const item of props.swarms) map.set(item.workId, item);
    return map;
});

const showWorkTree = computed(() =>
    props.inDrawer || (props.context !== "swarms" && props.context !== "live"),
);

const contextHeader = computed<{title: string; subtitle: string}>(() => {
    const totalWorks = props.works ? String(props.works.length) : "…";
    switch (props.context) {
    case "swarms":
        return {title: "蜂群导航", subtitle: `${props.swarms.length} 群`};
    case "live": {
        const liveSum = (props.counts.sessions ?? 0) + (props.counts.runs ?? 0);
        return {title: "实时现场", subtitle: liveSum > 0 ? `${liveSum} 活跃` : "4 入口"};
    }
    case "home":
        return {title: "工作区导航", subtitle: totalWorks};
    case "artifacts":
        return {title: "产物与工作树", subtitle: totalWorks};
    case "docs":
        return {title: "文档与工作树", subtitle: totalWorks};
    default:
        return {title: "工作树", subtitle: totalWorks};
    }
});

const activeSwarmSummary = computed(() => {
    if (props.current.workId && swarmByWorkId.value.has(props.current.workId)) {
        return swarmByWorkId.value.get(props.current.workId) ?? null;
    }
    return props.swarms[0] ?? null;
});

const query = ref("");
const groups = computed(() => arrangeNavWorks(props.works ?? [], props.arrange, query.value, props.now ?? new Date()));
const foldOpen = ref<Record<string, boolean>>({});
const groupOpen = (key: string, foldable: boolean) => !foldable || foldOpen.value[key] === true;
const currentFold = computed(() => groups.value.find((group) => group.foldable && group.works.some((work) => work.workId === props.current.workId))?.key ?? null);

watch(currentFold, (key) => {
    if (key) foldOpen.value = {...foldOpen.value, [key]: true};
}, {immediate: true});

const arrangeOptions = NAV_ARRANGES.map((entry) => ({value: entry.value, label: entry.label}));
const isOpen = (workId: string) => props.expanded[workId] ?? workId === props.current.workId;
const allTasksOpen = ref<Record<string, boolean>>({});
const IDLE_ROW = {
    current: false,
    ancestor: false,
    open: false,
    tone: null,
    marked: false,
    statusText: "",
    waiting: 0,
    moving: false,
    hasSwarm: false,
    swarmTag: null,
    swarmTone: null,
};

function branchesOf(works: readonly OverviewWork[]): Branch[] {
    return works.map((work) => {
        const href = workHref(work.workId);
        const open = isOpen(work.workId);
        const fold = foldNavTasks(work.tasks, props.current.workId === work.workId ? props.current.taskId : null);
        const showAll = allTasksOpen.value[work.workId] === true;
        const swarmPath = swarmHref(work.workId);
        const swarmSummary = swarmByWorkId.value.get(work.workId) ?? null;
        const phaseBadge = swarmSummary
            ? formatSwarmPhase(swarmSummary.lifecyclePhase, swarmSummary.needsOwnerCount)
            : null;
        // 待命、暂停、已结束不挂状态标：行首圆点与直达钮已经够了，260px 的行要把宽度留给标题。
        const running = swarmSummary?.lifecyclePhase === "running" || swarmSummary?.lifecyclePhase === "draining";
        const swarmTag = !work.hasSwarm || !swarmSummary
            ? null
            : swarmSummary.needsOwnerCount > 0
                ? `${swarmSummary.needsOwnerCount} 待批`
                : running ? phaseBadge!.label : null;

        const swarmRow: Row[] = open && work.hasSwarm
            ? [{
                ...IDLE_ROW,
                key: `s:${work.workId}`,
                kind: "task",
                workId: work.workId,
                href: swarmPath,
                number: "蜂群",
                title: "蜂群总控面板",
                current: props.current.path === swarmPath,
                ancestor: false,
            }]
            : [];
        const tasks = open ? [
            ...swarmRow,
            ...(showAll ? work.tasks : fold.shown).map((task): Row => {
                const taskPath = taskHref(work.workId, task.taskId);
                return {
                    ...IDLE_ROW,
                    key: `t:${work.workId}/${task.taskId}`,
                    kind: "task",
                    workId: work.workId,
                    href: taskPath,
                    number: taskLabel(task.taskId),
                    title: task.title ?? task.taskId,
                    current: props.current.path === taskPath,
                    ancestor: props.current.path !== taskPath && props.current.workId === work.workId && props.current.taskId === task.taskId,
                };
            }),
        ] : [];
        const foldRow: Row | null = open && fold.folded > 0
            ? {
                ...IDLE_ROW,
                key: `f:${work.workId}`,
                kind: "fold",
                workId: work.workId,
                href: "",
                number: "",
                title: showAll ? "收起一部分 Task" : `其余 ${fold.folded} 个 Task`,
                open: showAll,
            }
            : null;
        const status = statusDisplay(work.status);
        return {
            work: {
                key: `w:${work.workId}`,
                kind: "work",
                workId: work.workId,
                href,
                number: workLabel(work.workId),
                title: work.title ?? work.workId,
                current: props.current.path === href,
                ancestor: props.current.path !== href && props.current.workId === work.workId,
                open,
                tone: status.tone,
                marked: status.marked,
                statusText: status.label,
                waiting: work.waiting,
                moving: work.activeLeases.length > 0,
                hasSwarm: work.hasSwarm === true,
                swarmTag,
                swarmTone: phaseBadge?.tone ?? (work.hasSwarm ? "info" : null),
            },
            tasks,
            fold: foldRow,
        };
    });
}

const sections = computed(() =>
    groups.value
        .filter((group) => groupOpen(group.key, group.foldable))
        .map((group) => ({
            key: group.key,
            label: group.label,
            foldable: group.foldable,
            branches: branchesOf(group.works),
        })),
);
const folded = computed(() => groups.value.filter((group) => group.foldable));
const allRows = computed(() =>
    sections.value.flatMap((section) =>
        section.branches.flatMap((branch) => [
            branch.work,
            ...branch.tasks,
            ...(branch.fold ? [branch.fold] : []),
        ]),
    ),
);

const TONE_CLASS: Record<Tone, string> = {
    neutral: "nbdev-empty",
    accent: "nbdev-accent",
    success: "nbdev-ok",
    warning: "nbdev-warn",
    danger: "nbdev-danger",
};

function swarmDotClass(swarm: SwarmSummary): string {
    const phase = formatSwarmPhase(swarm.lifecyclePhase, swarm.needsOwnerCount);
    if (phase.tone === "running") return "bg-[var(--status-success)]";
    if (phase.tone === "warning") return "bg-[var(--status-warning)]";
    if (phase.tone === "info") return "bg-[var(--status-info)]";
    return "bg-[var(--text-muted)]";
}

function follow(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}

// ---- Work 树键盘漫游 ----
const tree = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const focusKey = ref<string | null>(null);
const rovingKey = computed(() => {
    const rows = allRows.value;
    if (focusKey.value && rows.some((row) => row.key === focusKey.value)) return focusKey.value;
    return (rows.find((row) => row.current) ?? rows.find((row) => row.ancestor) ?? rows[0])?.key ?? null;
});

function focusRow(key: string | undefined): void {
    if (!key) return;
    focusKey.value = key;
    void nextTick(() => tree.value?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)?.focus());
}

function onTreeKey(event: KeyboardEvent): void {
    const key = (event.target as HTMLElement | null)?.dataset.rowKey;
    const rows = allRows.value;
    const index = rows.findIndex((row) => row.key === key);
    if (index < 0) return;
    const row = rows[index]!;
    let handled = true;
    if (event.key === "ArrowDown") focusRow(rows[index + 1]?.key);
    else if (event.key === "ArrowUp") focusRow(rows[index - 1]?.key);
    else if (event.key === "Home") focusRow(rows[0]?.key);
    else if (event.key === "End") focusRow(rows.at(-1)?.key);
    else if (event.key === "ArrowRight" && row.kind === "work") {
        if (!row.open) emit("toggle", row.workId, true);
        else if (rows[index + 1]?.kind === "task") focusRow(rows[index + 1]!.key);
    } else if (event.key === "ArrowLeft") {
        if (row.kind !== "work") focusRow(`w:${row.workId}`);
        else if (row.open) emit("toggle", row.workId, false);
    } else handled = false;
    if (handled) event.preventDefault();
}

// ---- 截断检测 ----
const truncated = ref<ReadonlySet<string>>(new Set());
function measure(): void {
    const next = new Set<string>();
    for (const label of tree.value?.querySelectorAll<HTMLElement>("[data-label-key]") ?? []) {
        if (label.scrollWidth > label.clientWidth) next.add(label.dataset.labelKey!);
    }
    const same = next.size === truncated.value.size && [...next].every((key) => truncated.value.has(key));
    if (!same) truncated.value = next;
}
let observer: ResizeObserver | null = null;

function revealCurrent(): boolean {
    const box = scroller.value;
    const row = box?.querySelector<HTMLElement>("[aria-current='page']")
        ?? box?.querySelector<HTMLElement>("[data-ancestor='true']:not([data-row-key^='w:'])")
        ?? box?.querySelector<HTMLElement>("[data-ancestor='true']");
    if (!box || !row) return false;
    const outer = box.getBoundingClientRect();
    const inner = row.getBoundingClientRect();
    if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
    else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
    return true;
}

let revealedFor: string | null = null;
function revealOnce(): void {
    if (revealedFor === props.current.path) return;
    if (revealCurrent()) revealedFor = props.current.path;
}

watch(() => props.current.path, () => {
    revealedFor = null;
    revealOnce();
}, {flush: "post"});

watch(allRows, () => {
    measure();
    revealOnce();
}, {flush: "post"});

watch(tree, (el) => {
    observer?.disconnect();
    observer = null;
    if (el) {
        observer = new ResizeObserver(() => measure());
        observer.observe(el);
        measure();
    }
});

onMounted(() => {
    measure();
    revealOnce();
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <nav class="flex h-full min-h-0 flex-col select-none" aria-label="面板导航">
        <!-- 桌面 260px 次浮岛 44px 标题头 -->
        <div
            v-if="!inDrawer"
            class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] pl-3.5 pr-2"
        >
            <div class="flex min-w-0 items-center gap-2">
                <span class="truncate text-[13px] font-semibold text-[var(--text-main)]">{{ contextHeader.title }}</span>
                <span class="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">{{ contextHeader.subtitle }}</span>
            </div>
            <div class="flex shrink-0 items-center gap-0.5">
                <slot name="actions" />
            </div>
        </div>

        <!-- 窄屏 Drawer 模式：没有 52px 左轨，完整展示全部顶层入口分组 -->
        <div v-if="inDrawer" class="flex shrink-0 flex-col gap-2.5 pt-2 pb-2" :class="inset ? 'px-2.5' : ''">
            <section
                v-for="group in NAV_GROUPS"
                :key="group.title ?? 'top'"
                class="flex flex-col gap-0.5"
                :aria-label="group.title ?? undefined"
            >
                <h2 v-if="group.title" class="nbdev-nav-heading">{{ group.title }}</h2>
                <template v-for="entry in group.entries" :key="entry.key">
                    <template v-if="entry.needsWritable && writable?.ok !== true">
                        <p v-if="writable" class="px-2 nbdev-empty nbdev-small">
                            主工作区现在不能写（{{ writable.code }}），写入口已隐藏
                        </p>
                    </template>
                    <a
                        v-else
                        :href="entry.href"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': entryActive(entry, current.path)}"
                        :aria-current="entryActive(entry, current.path) ? 'page' : undefined"
                        @click="follow($event, entry.href)"
                    >
                        <span :class="entry.icon" class="size-4 shrink-0" aria-hidden="true" />
                        <span class="min-w-0 truncate">{{ entry.label }}</span>
                        <template v-if="entry.count && counts[entry.count] !== undefined">
                            <Badge
                                v-if="(entry.count === 'inbox' || entry.count === 'swarms') && (counts[entry.count] ?? 0) > 0"
                                :tone="entry.count === 'inbox' ? 'warning' : 'info'"
                                variant="soft"
                                size="sm"
                                class="ml-auto"
                            >{{ counts[entry.count] }}</Badge>
                            <span v-else-if="entry.count !== 'inbox' && entry.count !== 'swarms'" class="ml-auto nbdev-note tabular-nums">
                                {{ counts[entry.count] }}
                            </span>
                        </template>
                    </a>
                </template>
            </section>
        </div>

        <!-- 桌面次浮岛上下文 1：蜂群导航 -->
        <div
            v-if="!inDrawer && context === 'swarms'"
            class="nbdev-scroll-y flex min-h-0 flex-1 flex-col gap-3 py-2.5"
            :class="inset ? 'px-2.5' : ''"
        >
            <div>
                <div class="flex items-center justify-between px-1.5 pb-1.5">
                    <span class="text-[11.5px] font-medium text-[var(--text-muted)]">全部蜂群</span>
                    <a
                        :href="swarmsHubHref()"
                        class="rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--accent-main)] no-underline hover:bg-[var(--bg-hover)]"
                        :aria-current="current.path === '/swarms' ? 'page' : undefined"
                        @click="follow($event, swarmsHubHref())"
                    >全景大厅</a>
                </div>

                <p v-if="swarms.length === 0" class="px-2 py-3 text-[12px] text-[var(--text-secondary)]">
                    当前仓库尚未登记蜂群编排
                </p>

                <div v-else class="flex flex-col gap-1">
                    <a
                        v-for="sw in swarms"
                        :key="sw.workId"
                        :href="swarmHref(sw.workId)"
                        class="nbdev-side-card"
                        :data-active="current.path === swarmHref(sw.workId)"
                        :aria-current="current.path === swarmHref(sw.workId) ? 'page' : undefined"
                        @click="follow($event, swarmHref(sw.workId))"
                    >
                        <span class="mt-1.5 size-1.5 shrink-0 rounded-full" :class="swarmDotClass(sw)" aria-hidden="true" />
                        <span class="min-w-0 flex-1">
                            <span class="flex items-center justify-between gap-1.5">
                                <span class="font-mono text-[12px] font-semibold tabular-nums text-[var(--text-main)]">{{ sw.workNumber }}</span>
                                <span
                                    v-if="sw.needsOwnerCount > 0"
                                    class="text-[11px] font-semibold tabular-nums nbdev-warn"
                                >{{ sw.needsOwnerCount }} 待批</span>
                                <span v-else class="text-[11px] text-[var(--text-muted)]">
                                    {{ formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount).label }}
                                </span>
                            </span>
                            <span class="mt-0.5 block truncate text-[12px] text-[var(--text-secondary)]">{{ sw.title }}</span>
                            <span class="mt-0.5 block truncate text-[11px] tabular-nums text-[var(--text-muted)]">
                                {{ describeSwarmPosture(sw) }}
                            </span>
                        </span>
                    </a>
                </div>
            </div>

            <template v-if="activeSwarmSummary">
                <div class="mx-1.5 h-px bg-[var(--divider)]" aria-hidden="true" />
                <div class="flex flex-col gap-1">
                    <span class="px-1.5 pb-0.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                        {{ activeSwarmSummary.workNumber }} 快捷跳转
                    </span>
                    <a
                        :href="swarmHref(activeSwarmSummary.workId)"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === swarmHref(activeSwarmSummary.workId)}"
                        @click="follow($event, swarmHref(activeSwarmSummary.workId))"
                    >
                        <span class="i-lucide-network size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">进入蜂群总控台</span>
                    </a>
                    <a
                        :href="workHref(activeSwarmSummary.workId)"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === workHref(activeSwarmSummary.workId)}"
                        @click="follow($event, workHref(activeSwarmSummary.workId))"
                    >
                        <span class="i-lucide-folder-git-2 size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">查看 {{ activeSwarmSummary.workNumber }} Work 详情</span>
                    </a>
                </div>
            </template>
        </div>

        <!-- 桌面次浮岛上下文 2：实时现场 -->
        <div
            v-else-if="!inDrawer && context === 'live'"
            class="nbdev-scroll-y flex min-h-0 flex-1 flex-col gap-3 py-2.5"
            :class="inset ? 'px-2.5' : ''"
        >
            <div class="flex flex-col gap-0.5">
                <span class="px-2 pb-1 text-[11.5px] font-medium text-[var(--text-muted)]">运行与协作现场</span>
                <a
                    v-for="entry in LIVE_ENTRIES"
                    :key="entry.key"
                    :href="entry.href"
                    class="nbdev-nav-item"
                    :class="{'nbdev-nav-current': entryActive(entry, current.path)}"
                    :aria-current="entryActive(entry, current.path) ? 'page' : undefined"
                    @click="follow($event, entry.href)"
                >
                    <span :class="entry.icon" class="size-4 shrink-0" aria-hidden="true" />
                    <span class="min-w-0 truncate">{{ entry.label }}</span>
                    <span
                        v-if="entry.count && counts[entry.count] !== undefined"
                        class="ml-auto nbdev-note tabular-nums"
                    >{{ counts[entry.count] }}</span>
                </a>
            </div>

            <div class="mx-1.5 h-px bg-[var(--divider)]" aria-hidden="true" />

            <div class="flex flex-col gap-0.5">
                <template v-if="writable?.ok === true">
                    <a
                        href="/new"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/new'}"
                        @click="follow($event, '/new')"
                    >
                        <span class="i-lucide-plus size-4 shrink-0" aria-hidden="true" />
                        <span class="min-w-0 truncate">新建 Work 或 Task</span>
                    </a>
                </template>
                <p v-else-if="writable" class="px-2 nbdev-empty nbdev-small">
                    主工作区现在不能写（{{ writable.code }}），写入口已隐藏
                </p>
            </div>
        </div>

        <!-- Work 树（桌面 home / works / artifacts / docs 上下文，以及窄屏 Drawer） -->
        <template v-if="showWorkTree">
            <div class="flex shrink-0 flex-col gap-2 pt-2.5 pb-2" :class="inset ? 'px-2.5' : ''">
                <!-- 桌面 home / artifacts / docs 顶部附紧凑快捷入口 -->
                <div v-if="!inDrawer && context === 'home'" class="flex flex-col gap-0.5">
                    <a
                        href="/"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/'}"
                        :aria-current="current.path === '/' ? 'page' : undefined"
                        @click="follow($event, '/')"
                    >
                        <span class="i-lucide-inbox size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">首页与收件箱</span>
                        <Badge v-if="(counts.inbox ?? 0) > 0" tone="warning" variant="soft" size="sm">{{ counts.inbox }}</Badge>
                    </a>
                    <a
                        :href="swarmsHubHref()"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/swarms' || current.path.startsWith('/swarm/')}"
                        @click="follow($event, swarmsHubHref())"
                    >
                        <span class="i-lucide-network size-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">蜂群中枢</span>
                        <span v-if="swarms.length > 0" class="nbdev-note tabular-nums">{{ swarms.length }}</span>
                    </a>
                    <a
                        v-if="writable?.ok === true"
                        href="/new"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/new'}"
                        @click="follow($event, '/new')"
                    >
                        <span class="i-lucide-plus size-4 shrink-0" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">新建 Work 或 Task</span>
                    </a>
                    <p v-else-if="writable" class="px-2 nbdev-empty nbdev-small">
                        主工作区只读（{{ writable.code }}）
                    </p>
                    <div class="my-1 h-px bg-[var(--divider)]" aria-hidden="true" />
                </div>

                <div v-else-if="!inDrawer && context === 'artifacts'" class="flex flex-col gap-0.5">
                    <a
                        href="/artifacts"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/artifacts'}"
                        :aria-current="current.path === '/artifacts' ? 'page' : undefined"
                        @click="follow($event, '/artifacts')"
                    >
                        <span class="i-lucide-layers size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">全部产物与评审板</span>
                    </a>
                    <div class="my-1 h-px bg-[var(--divider)]" aria-hidden="true" />
                </div>

                <div v-else-if="!inDrawer && context === 'docs'" class="flex flex-col gap-0.5">
                    <a
                        href="/docs"
                        class="nbdev-nav-item"
                        :class="{'nbdev-nav-current': current.path === '/docs'}"
                        :aria-current="current.path === '/docs' ? 'page' : undefined"
                        @click="follow($event, '/docs')"
                    >
                        <span class="i-lucide-book-open size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate">规范与架构文档浏览</span>
                    </a>
                    <div class="my-1 h-px bg-[var(--divider)]" aria-hidden="true" />
                </div>

                <div class="flex items-center gap-1.5">
                    <h2 :id="worksHeadingId" class="nbdev-nav-heading flex-1 pb-0">工作树</h2>
                    <div class="w-34">
                        <Select
                            :model-value="arrange"
                            :options="arrangeOptions"
                            size="sm"
                            aria-label="Work 的排列方式"
                            @update:model-value="(value: string) => emit('arrange', value as NavArrange)"
                        />
                    </div>
                </div>
                <Input
                    v-model="query"
                    size="sm"
                    clearable
                    icon-class="i-lucide-search"
                    placeholder="筛选编号或标题…"
                    aria-label="筛选 Work"
                />
            </div>

            <div ref="scroller" class="nbdev-scroll-y min-h-0 flex-1 pb-3" :class="inset ? 'px-2.5' : ''">
                <p v-if="works === null" class="px-2 nbdev-empty nbdev-small">正在读取</p>
                <p
                    v-else-if="query.trim() !== '' && groups.every((group) => group.works.length === 0)"
                    class="px-2 nbdev-empty nbdev-small"
                >没有编号或标题含“{{ query.trim() }}”的 Work</p>
                <p
                    v-else-if="query.trim() === '' && groups.every((group) => group.foldable)"
                    class="px-2 nbdev-empty nbdev-small"
                >没有进行中或 {{ NAV_RECENT_DAYS }} 天内更新过的 Work</p>

                <div ref="tree" role="tree" :aria-labelledby="worksHeadingId" @keydown="onTreeKey">
                    <div
                        v-for="section in sections"
                        :key="section.key"
                        :role="section.label ? 'group' : 'none'"
                        :aria-label="section.label ?? undefined"
                        class="flex flex-col"
                    >
                        <p
                            v-if="section.label"
                            aria-hidden="true"
                            class="nbdev-nav-heading mt-1.5"
                            :class="section.key === 'swarm' ? '!text-[var(--accent-main)] font-semibold' : ''"
                        >{{ section.label }}</p>
                        <div v-for="branch in section.branches" :key="branch.work.key" role="none" class="flex flex-col">
                            <div role="none" class="flex items-center gap-0.5">
                                <button
                                    type="button"
                                    tabindex="-1"
                                    aria-hidden="true"
                                    class="nbdev-nav-toggle nbdev-hit"
                                    @click="emit('toggle', branch.work.workId, !branch.work.open)"
                                >
                                    <span
                                        :class="branch.work.open ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                        class="size-3.5"
                                        aria-hidden="true"
                                    />
                                </button>
                                <Tooltip
                                    :text="`${branch.work.number} ${branch.work.title}`"
                                    side="right"
                                    :disabled="!truncated.has(branch.work.key)"
                                >
                                    <a
                                        role="treeitem"
                                        aria-level="1"
                                        :aria-expanded="branch.work.open"
                                        :href="branch.work.href"
                                        class="nbdev-nav-item min-w-0 flex-1"
                                        :class="{
                                            'nbdev-nav-with-jump': branch.work.hasSwarm,
                                            'nbdev-nav-current': branch.work.current,
                                            'nbdev-nav-ancestor': branch.work.ancestor,
                                        }"
                                        :aria-current="branch.work.current ? 'page' : undefined"
                                        :data-ancestor="branch.work.ancestor || undefined"
                                        :data-row-key="branch.work.key"
                                        :tabindex="branch.work.key === rovingKey ? 0 : -1"
                                        @focus="focusKey = branch.work.key"
                                        @click="follow($event, branch.work.href)"
                                    >
                                        <span
                                            class="nbdev-nav-dot shrink-0"
                                            :class="[TONE_CLASS[branch.work.tone ?? 'neutral'], branch.work.marked ? 'bg-current' : 'border border-current']"
                                            aria-hidden="true"
                                        />
                                        <span class="min-w-0 flex-1 truncate" :data-label-key="branch.work.key">
                                            <span class="font-mono text-[11.5px] font-semibold nbdev-secondary">{{ branch.work.number }}</span>
                                            {{ branch.work.title }}
                                        </span>
                                        <span class="sr-only">
                                            ，{{ branch.work.statusText }}
                                            <template v-if="branch.work.hasSwarm">，含蜂群编排</template>
                                            <template v-if="branch.work.moving">，有会话在动</template>
                                            <template v-if="branch.work.waiting > 0">，待答 {{ branch.work.waiting }}</template>
                                        </span>
                                        <span
                                            v-if="branch.work.swarmTag"
                                            class="nbdev-swarm-mini-tag shrink-0"
                                            :data-tone="branch.work.swarmTone ?? 'info'"
                                            aria-hidden="true"
                                        >{{ branch.work.swarmTag }}</span>
                                        <span
                                            v-if="branch.work.moving"
                                            class="i-lucide-activity nbdev-accent size-3.5 shrink-0"
                                            title="有会话在动"
                                            aria-hidden="true"
                                        />
                                        <Badge
                                            v-if="branch.work.waiting > 0"
                                            class="shrink-0"
                                            tone="warning"
                                            variant="soft"
                                            size="sm"
                                            aria-hidden="true"
                                        >{{ branch.work.waiting }}</Badge>
                                    </a>
                                </Tooltip>
                                <a
                                    v-if="branch.work.hasSwarm"
                                    :href="swarmHref(branch.work.workId)"
                                    tabindex="-1"
                                    class="nbdev-swarm-jump nbdev-hit"
                                    :class="current.path === swarmHref(branch.work.workId) ? 'is-active' : ''"
                                    :title="`直达 ${branch.work.number} 蜂群总控台`"
                                    :aria-label="`直达 ${branch.work.number} 蜂群总控台`"
                                    data-swarm-jump="true"
                                    @click="follow($event, swarmHref(branch.work.workId))"
                                >
                                    <span class="i-lucide-network size-3.5" aria-hidden="true" />
                                </a>
                            </div>

                            <div v-if="branch.tasks.length > 0 || branch.fold" role="group" class="flex flex-col pl-5">
                                <Tooltip
                                    v-for="row in branch.tasks"
                                    :key="row.key"
                                    :text="`${row.number} ${row.title}`"
                                    side="right"
                                    :disabled="!truncated.has(row.key)"
                                >
                                    <a
                                        role="treeitem"
                                        aria-level="2"
                                        :href="row.href"
                                        class="nbdev-nav-item min-w-0"
                                        :class="{
                                            'nbdev-nav-current': row.current,
                                            'nbdev-nav-ancestor': row.ancestor,
                                        }"
                                        :aria-current="row.current ? 'page' : undefined"
                                        :data-ancestor="row.ancestor || undefined"
                                        :data-row-key="row.key"
                                        :tabindex="row.key === rovingKey ? 0 : -1"
                                        @focus="focusKey = row.key"
                                        @click="follow($event, row.href)"
                                    >
                                        <span
                                            v-if="row.key.startsWith('s:')"
                                            class="i-lucide-network size-3.5 shrink-0 text-[var(--accent-main)]"
                                            aria-hidden="true"
                                        />
                                        <span class="min-w-0 truncate" :data-label-key="row.key">
                                            <span class="nbdev-secondary">{{ row.number }}</span> {{ row.title }}
                                        </span>
                                    </a>
                                </Tooltip>
                                <button
                                    v-if="branch.fold"
                                    type="button"
                                    role="treeitem"
                                    aria-level="2"
                                    :aria-expanded="branch.fold.open"
                                    class="nbdev-nav-item nbdev-nav-more w-full"
                                    :data-row-key="branch.fold.key"
                                    :tabindex="branch.fold.key === rovingKey ? 0 : -1"
                                    @focus="focusKey = branch.fold!.key"
                                    @click="allTasksOpen = {...allTasksOpen, [branch.work.workId]: !branch.fold!.open}"
                                >
                                    <span
                                        :class="branch.fold.open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                                        class="size-3.5 shrink-0"
                                        aria-hidden="true"
                                    />
                                    <span class="min-w-0 truncate">{{ branch.fold.title }}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <button
                    v-for="group in folded"
                    :key="group.key"
                    type="button"
                    class="nbdev-nav-item nbdev-nav-more mt-1 w-full"
                    :aria-expanded="groupOpen(group.key, true)"
                    @click="foldOpen = {...foldOpen, [group.key]: !groupOpen(group.key, true)}"
                >
                    <span
                        :class="groupOpen(group.key, true) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                        class="size-3.5 shrink-0"
                        aria-hidden="true"
                    />
                    <span class="min-w-0 truncate">
                        {{ groupOpen(group.key, true) ? "收起" : group.key === "more" ? "更多" : "展开" }}
                        {{ group.key === "more" ? group.label : `${group.label} ${group.works.length} 个` }}
                    </span>
                </button>
            </div>
        </template>
    </nav>
</template>

<style scoped>
.nbdev-nav-item {
    display: flex;
    min-height: 1.875rem;
    align-items: center;
    gap: 0.45rem;
    border-radius: var(--radius-button-md);
    padding: 0.25rem 0.5rem;
    color: var(--text-secondary);
    text-align: left;
    text-decoration: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
/* 行外还有蜂群直达钮，行内间距收紧，把宽度让给标题。 */
.nbdev-nav-with-jump {
    gap: 0.3rem;
    padding-inline-end: 0.125rem;
}
.nbdev-nav-item:hover,
.nbdev-nav-item:focus-visible {
    background: var(--bg-hover);
    color: var(--text-main);
}
.nbdev-nav-current {
    background: var(--bg-panel);
    color: var(--text-main);
    font-weight: 500;
    box-shadow: var(--nbdev-pill-shadow);
}
.nbdev-nav-ancestor {
    color: var(--text-main);
    background: color-mix(in srgb, var(--accent-bg) 55%, transparent);
}
.nbdev-nav-more {
    font-size: var(--text-xs);
}
.nbdev-nav-heading {
    padding: 0 0.5rem 0.25rem;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.nbdev-nav-dot {
    width: 0.425rem;
    height: 0.425rem;
    border-radius: var(--radius-pill);
}
.nbdev-nav-toggle {
    --nbdev-hit-x: 0px;
    --nbdev-hit-x-coarse: 0px;
    --nbdev-hit-y: -5px;
    --nbdev-hit-y-coarse: -5px;
    display: inline-flex;
    width: 1.25rem;
    height: 1.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
}
.nbdev-nav-toggle:hover {
    background: var(--bg-hover);
}

.nbdev-side-card {
    display: flex;
    width: 100%;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: var(--radius-button-md);
    padding: 0.45rem 0.55rem;
    text-align: left;
    text-decoration: none;
    color: var(--text-main);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-side-card:hover {
    background: var(--bg-hover);
}
.nbdev-side-card[data-active="true"] {
    background: var(--bg-panel);
    box-shadow: var(--nbdev-pill-shadow);
}

.nbdev-swarm-mini-tag {
    font-size: 10.5px;
    line-height: 16px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    background: var(--accent-bg);
    color: var(--accent-main);
}
.nbdev-swarm-mini-tag[data-tone="running"] {
    background: color-mix(in srgb, var(--status-success) 13%, transparent);
    color: var(--status-success);
}
.nbdev-swarm-mini-tag[data-tone="warning"] {
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: color-mix(in srgb, var(--status-warning) 85%, var(--text-main));
}
.nbdev-swarm-mini-tag[data-tone="neutral"] {
    background: var(--bg-subtle);
    color: var(--text-secondary);
}

.nbdev-swarm-jump {
    display: inline-flex;
    width: 26px;
    height: 26px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    color: var(--accent-main);
    text-decoration: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.nbdev-swarm-jump:hover {
    background: var(--accent-bg);
}
.nbdev-swarm-jump.is-active {
    background: var(--bg-panel);
    box-shadow: var(--nbdev-pill-shadow);
}
</style>
