<script setup lang="ts">
import {Badge, Input, Select, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";
import {statusDisplay, taskLabel, workLabel} from "../host/format.js";
import {
    arrangeNavWorks,
    describeSwarmPosture,
    entryActive,
    foldNavTasks,
    isMoving,
    formatSwarmPhase,
    LIVE_ENTRIES,
    NAV_ARRANGES,
    NAV_GROUPS,
    NAV_RECENT_DAYS,
    type NavArrange,
    type NavCount,
    type RailContext,
} from "../host/nav.js";
import {isPlainClick, swarmHref, taskHref, workHref} from "../host/routes.js";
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
    arrange: "attention",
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
    /** 状态写坏了，行首画红点；正常的状态只写给读屏，不画点。 */
    broken: boolean;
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
    props.inDrawer || (props.context !== "now" && props.context !== "live"),
);

const contextHeader = computed<{title: string; subtitle: string}>(() => {
    const totalWorks = props.works ? String(props.works.length) : "…";
    switch (props.context) {
    case "now":
        return {title: "蜂群", subtitle: String(props.swarms.length)};
    case "live": {
        const liveSum = (props.counts.sessions ?? 0) + (props.counts.runs ?? 0);
        return {title: "现场", subtitle: liveSum > 0 ? `${liveSum} 活跃` : ""};
    }
    default:
        return {title: "工作树", subtitle: totalWorks};
    }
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
    broken: false,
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
        // 待命、暂停、已结束不挂状态标，把宽度留给标题。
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
                broken: work.status.origin === "invalid",
                statusText: status.label,
                waiting: work.waiting,
                moving: isMoving(work),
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
        <!-- 桌面次浮岛 44px 标题头 -->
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
                                v-if="entry.count === 'inbox' && (counts.inbox ?? 0) > 0"
                                tone="warning"
                                variant="soft"
                                size="sm"
                                class="ml-auto"
                            >{{ counts[entry.count] }}</Badge>
                            <span v-else-if="entry.count !== 'inbox'" class="ml-auto nbdev-note tabular-nums">
                                {{ counts[entry.count] }}
                            </span>
                        </template>
                    </a>
                </template>
            </section>
        </div>

        <!-- 桌面次浮岛上下文 1：此刻（各蜂群） -->
        <div
            v-if="!inDrawer && context === 'now'"
            class="nbdev-scroll-y flex min-h-0 flex-1 flex-col gap-3 py-2.5"
            :class="inset ? 'px-2.5' : ''"
        >
            <div>
                <p v-if="swarms.length === 0" class="px-2 py-3 text-[12px] text-[var(--text-secondary)]">
                    还没有蜂群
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

        </div>

        <!-- 桌面次浮岛上下文 2：实时现场 -->
        <div
            v-else-if="!inDrawer && context === 'live'"
            class="nbdev-scroll-y flex min-h-0 flex-1 flex-col gap-3 py-2.5"
            :class="inset ? 'px-2.5' : ''"
        >
            <div class="flex flex-col gap-0.5">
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

        </div>

        <!-- Work 树（桌面 home / works / artifacts / docs 上下文，以及窄屏 Drawer） -->
        <template v-if="showWorkTree">
            <div class="flex shrink-0 flex-col gap-2 pt-2.5 pb-2" :class="inset ? 'px-2.5' : ''">
                <div class="flex items-center gap-1.5">
                    <!-- 桌面的标题已经写在次浮岛头上，这里只留给读屏。 -->
                    <h2 :id="worksHeadingId" :class="inDrawer ? 'nbdev-nav-heading flex-1 pb-0' : 'sr-only'">工作树</h2>
                    <div :class="inDrawer ? 'w-34' : 'flex-1'">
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
                            :class="section.key === 'waiting' ? 'nbdev-warn font-semibold' : ''"
                        >{{ section.label }}</p>
                        <div v-for="branch in section.branches" :key="branch.work.key" role="none" class="flex flex-col">
                            <div role="none" class="nbdev-nav-row flex items-center gap-0.5">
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
                                        <!-- 圆点只留给要看一眼的：在动画绿色呼吸点，状态写坏画红点；正常的不画。 -->
                                        <span
                                            v-if="branch.work.moving || branch.work.broken"
                                            class="nbdev-nav-dot shrink-0"
                                            :data-kind="branch.work.broken ? 'broken' : 'moving'"
                                            aria-hidden="true"
                                        />
                                        <span class="min-w-0 flex-1 truncate" :data-label-key="branch.work.key">
                                            <span class="font-mono text-[11.5px] font-semibold nbdev-secondary">{{ branch.work.number }}</span>
                                            {{ branch.work.title }}
                                        </span>
                                        <span class="sr-only">
                                            ，{{ branch.work.statusText }}
                                            <template v-if="branch.work.hasSwarm">，含蜂群编排</template>
                                            <template v-if="branch.work.moving">，有代理在动</template>
                                            <template v-if="branch.work.waiting > 0">，待答 {{ branch.work.waiting }}</template>
                                        </span>
                                        <span
                                            v-if="branch.work.swarmTag"
                                            class="nbdev-swarm-mini-tag shrink-0"
                                            :data-tone="branch.work.swarmTone ?? 'info'"
                                            aria-hidden="true"
                                        >{{ branch.work.swarmTag }}</span>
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
                                    :title="`直达 ${branch.work.number} 蜂群`"
                                    :aria-label="`直达 ${branch.work.number} 蜂群`"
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
    background: var(--status-danger);
}
.nbdev-nav-dot[data-kind="moving"] {
    background: var(--status-success);
    animation: nbdev-nav-breathe 2.6s var(--ease-loop, ease-in-out) infinite;
}
@keyframes nbdev-nav-breathe {
    50% {
        opacity: 0.4;
    }
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-nav-dot[data-kind="moving"] {
        animation: none;
    }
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
    /* 平时藏着，占位不变，免得悬停时标题重新截断。 */
    opacity: 0;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-nav-row:hover .nbdev-swarm-jump,
.nbdev-nav-row:focus-within .nbdev-swarm-jump,
.nbdev-swarm-jump.is-active {
    opacity: 1;
}
/* 触屏没有悬停。 */
@media (hover: none) {
    .nbdev-swarm-jump {
        opacity: 1;
    }
}
.nbdev-swarm-jump:hover {
    background: var(--accent-bg);
}
.nbdev-swarm-jump.is-active {
    background: var(--bg-panel);
    box-shadow: var(--nbdev-pill-shadow);
}
</style>
