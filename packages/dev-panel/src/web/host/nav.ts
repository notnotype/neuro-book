import {daysSince} from "./format.js";
import type {OverviewTask, OverviewWork, SwarmLifecyclePhase, SwarmSummary} from "./types.js";

/**
 * 左栏的描述表、左轨上下文路由与 Work 树的取舍（t15 阶段 2b；w00076 t17 升级 S01 浮岛双层壳）。
 * 左栏的条目从这里来，路由仍在 `router.ts` 里显式声明；
 * 零件 `IconRail` 与 `PanelNav` 按它画，桌面次浮岛与手机抽屉共用。本文件不用 DOM 类型（L1 测试在 Node 类型下导入它）。
 */

/** 左侧导航浮岛可拖的宽度范围与缺省（CSS px）。 */
export const NAV_WIDTH_MIN = 200;
export const NAV_WIDTH_MAX = 440;
export const NAV_WIDTH_DEFAULT = 280;
/** 拖到比这还窄就当作要收起，而不是停在一个什么都读不了的宽度。 */
export const NAV_COLLAPSE_BELOW = 160;

/** 当前视口下能拖到的最大宽度：再宽就挤压主浮岛了。 */
export function navWidthMax(viewportWidth: number): number {
    return Math.max(NAV_WIDTH_MIN, Math.min(NAV_WIDTH_MAX, Math.floor(viewportWidth * 0.38)));
}

export function clampNavWidth(width: number, viewportWidth: number): number {
    return Math.round(Math.min(navWidthMax(viewportWidth), Math.max(NAV_WIDTH_MIN, width)));
}

/** 左缘 52px 图标轨的六大上下文维度。 */
export type RailContext = "home" | "now" | "works" | "artifacts" | "docs" | "live";

export function railContextForRoute(path: string): RailContext {
    if (path === "/") return "home";
    if (path === "/now" || path.startsWith("/swarm/")) return "now";
    if (path === "/artifacts" || path.startsWith("/artifact/")) return "artifacts";
    if (path === "/docs" || path.startsWith("/docs/")) return "docs";
    if (path.startsWith("/live/")) return "live";
    return "works";
}

export type SwarmPhaseBadge = {
    label: string;
    tone: "running" | "warning" | "info" | "neutral";
};

/** 次浮岛、首页、Work 页、此刻页与岛头快切共用的蜂群阶段展示文案与色调。 */
export function formatSwarmPhase(
    phase: SwarmLifecyclePhase,
    needsOwnerCount = 0,
): SwarmPhaseBadge {
    if (phase === "awaiting_owner_merge") return {label: "待终审放行", tone: "warning"};
    if (needsOwnerCount > 0 && phase !== "completed" && phase !== "aborted") {
        return {label: "待你拍板", tone: "warning"};
    }
    switch (phase) {
    case "running":
        return {label: "运行中", tone: "running"};
    case "draining":
        return {label: "排空收口", tone: "info"};
    case "paused":
        return {label: "已暂停", tone: "warning"};
    case "completed":
        return {label: "已完成", tone: "running"};
    case "aborted":
        return {label: "已中止", tone: "neutral"};
    default:
        return {label: "待命就绪", tone: "neutral"};
    }
}

export function describeSwarmPosture(swarm: SwarmSummary): string {
    const parts: string[] = [];
    if (swarm.lifecyclePhase === "running" || swarm.lifecyclePhase === "draining") {
        parts.push(`活跃 ${swarm.activeAgents} 席`);
    } else if (swarm.externalObserved > 0) {
        parts.push(`共 ${swarm.totalNodes} 节点（${swarm.externalObserved} 个外部交接）`);
    } else {
        parts.push(`共 ${swarm.totalNodes} 节点已登记`);
    }
    if (swarm.deliveredNodes > 0) {
        parts.push(`已交稿 ${swarm.deliveredNodes}/${swarm.totalNodes} 节点`);
    }
    if (swarm.mergedNodes > 0) {
        parts.push(`总装 ${swarm.mergedNodes}/${swarm.trainTotal}`);
    }
    if (swarm.awaitingFinalMerge) {
        parts.push("总装门禁等待终审合入");
    } else if (swarm.readyCrCount > 0) {
        parts.push(`${swarm.readyCrCount} 项变更等待拍板`);
    } else if (swarm.auditCrCount > 0) {
        parts.push(`${swarm.auditCrCount} 项变更申请待核对`);
    }
    return parts.join(" · ");
}

/** 条目右边的计数从宿主给的哪一项来。 */
export type NavCount = "inbox" | "working" | "sessions" | "runs";
export type NavEntry = {
    key: string;
    label: string;
    icon: string;
    href: string;
    /** 高亮的判定：`exact` 只在这一页，`prefix` 在它下面的页也算。 */
    match: "exact" | "prefix";
    count?: NavCount;
    /** 只在主工作区能写时给（新建的入口）。 */
    needsWritable?: boolean;
};
export type NavGroup = {title: string | null; entries: NavEntry[]};

export const LIVE_ENTRIES: NavEntry[] = [
    {key: "sessions", label: "会话", icon: "i-lucide-terminal", href: "/live/sessions", match: "prefix", count: "sessions"},
    {key: "runs", label: "在跑", icon: "i-lucide-activity", href: "/live/runs", match: "prefix", count: "runs"},
    {key: "checkouts", label: "checkout", icon: "i-lucide-git-fork", href: "/live/checkouts", match: "prefix"},
    {key: "github", label: "GitHub", icon: "i-lucide-git-pull-request", href: "/live/github", match: "prefix"},
];

/** 上段固定的条目：首页、此刻与新建、资料、现场。Work 树在它们下面，单独滚动。 */
export const NAV_GROUPS: NavGroup[] = [
    {title: null, entries: [
        {key: "home", label: "首页与收件箱", icon: "i-lucide-inbox", href: "/", match: "exact", count: "inbox"},
        {key: "now", label: "此刻", icon: "i-lucide-radio", href: "/now", match: "prefix", count: "working"},
        {key: "new", label: "新建 Work 或 Task", icon: "i-lucide-plus", href: "/new", match: "exact", needsWritable: true},
    ]},
    {title: "资料", entries: [
        {key: "artifacts", label: "产物", icon: "i-lucide-layers", href: "/artifacts", match: "prefix"},
        {key: "docs", label: "文档", icon: "i-lucide-book-open", href: "/docs", match: "prefix"},
    ]},
    {title: "现场", entries: LIVE_ENTRIES},
];

export function entryActive(entry: NavEntry, path: string): boolean {
    if (entry.key === "now" && path.startsWith("/swarm/")) return true;
    if (entry.key === "artifacts" && path.startsWith("/artifact/")) return true;
    return entry.match === "exact" ? path === entry.href : path === entry.href || path.startsWith(`${entry.href}/`);
}

/** 30 天内更新过的未标 Work 列在树里；更早的、完成的、搁置的收进“更多”（D4）。 */
export const NAV_RECENT_DAYS = 30;

/** Work 树的取舍（D4）：进行中的都列；未标的只列 30 天内更新过的；其余（完成、搁置、更早的未标、状态写坏的）收进“更多”。 */
export function splitNavWorks(works: readonly OverviewWork[], now: Date = new Date()): {shown: OverviewWork[]; more: OverviewWork[]} {
    const shown: OverviewWork[] = [];
    const more: OverviewWork[] = [];
    for (const work of works) {
        const status = work.status.value;
        const recent = work.updated.value !== null && daysSince(work.updated.value, now) <= NAV_RECENT_DAYS;
        if (status === "active" || (status === null && work.status.origin !== "invalid" && recent)) shown.push(work);
        else more.push(work);
    }
    return {shown, more};
}

/** 左栏 Work 列表的排列方式；缺省“有事等我在前”。只用记录里已有的字段。 */
export type NavArrange = "swarm" | "number" | "updated" | "attention" | "status";
export const NAV_ARRANGES: ReadonlyArray<{value: NavArrange; label: string}> = [
    {value: "attention", label: "有事等我在前"},
    {value: "updated", label: "最近更新在前"},
    {value: "number", label: "按编号"},
    {value: "swarm", label: "含蜂群置顶"},
    {value: "status", label: "按状态分组"},
];

const updatedOf = (work: OverviewWork) => work.updated.value ?? "";
/** 最近更新的在前；没有更新日期的排后面；同一天按编号。 */
export function byUpdated(left: OverviewWork, right: OverviewWork): number {
    return updatedOf(right).localeCompare(updatedOf(left)) || left.workId.localeCompare(right.workId);
}
/** 有会话持着租约，或 Orca 里有归到它的代理在干活。 */
export function isMoving(work: Pick<OverviewWork, "activeLeases" | "liveAgents">): boolean {
    return work.activeLeases.length > 0 || (work.liveAgents ? work.liveAgents.inSwarm + work.liveAgents.outside > 0 : false);
}

/** 有事等我在前：有待答题的，其次有会话在动的、进行中的，再按最近更新。首页的 Work 卡片与左栏的“有事等我在前”共用。 */
export function byAttention(left: OverviewWork, right: OverviewWork): number {
    const rank = (work: OverviewWork) => (work.waiting > 0 ? 0 : isMoving(work) ? 1 : work.status.value === "active" ? 2 : 3);
    return rank(left) - rank(right) || byUpdated(left, right);
}

/** 一个 Work 的 Task 超过这么多才折叠；只多一两个时折叠比全列还费事。 */
export const NAV_TASK_FOLD_ABOVE = 8;
/** 折叠时最少留几个。 */
export const NAV_TASK_SHOWN = 6;

/**
 * Task 多的 Work 缺省只列要看的（开发者 11-05）：当前 Task、有题待答、有会话在动、进行中的总留着，再按编号从新到旧补到 `NAV_TASK_SHOWN` 个，
 * 其余收起。列出来的保持原来的顺序。
 */
export function foldNavTasks(tasks: readonly OverviewTask[], currentTaskId: string | null): {shown: OverviewTask[]; folded: number} {
    if (tasks.length <= NAV_TASK_FOLD_ABOVE) return {shown: [...tasks], folded: 0};
    const keep = new Set(tasks.filter((task) => task.taskId === currentTaskId || task.waiting > 0 || task.leaseCount > 0 || task.status.value === "active").map((task) => task.taskId));
    for (const task of [...tasks].sort((left, right) => right.taskId.localeCompare(left.taskId, "en"))) {
        if (keep.size >= NAV_TASK_SHOWN) break;
        keep.add(task.taskId);
    }
    const shown = tasks.filter((task) => keep.has(task.taskId));
    return {shown, folded: tasks.length - shown.length};
}

/** 筛选：编号（含 w00022 这种前缀）或标题里有这段文字，不分大小写。 */
export function matchesWork(work: OverviewWork, query: string): boolean {
    const needle = query.trim().toLowerCase();
    return needle === "" || work.workId.toLowerCase().includes(needle) || (work.title ?? "").toLowerCase().includes(needle);
}

/** 左栏里的一组 Work：`label` 为 null 的是不带标题的那组；`foldable` 的一组缺省收起（D4 的“更多”、完成与搁置）。 */
export type NavWorkGroup = {key: string; label: string | null; works: OverviewWork[]; foldable: boolean};

const STATUS_GROUPS: ReadonlyArray<{key: string; label: string; foldable: boolean; test: (work: OverviewWork) => boolean}> = [
    {key: "active", label: "进行中", foldable: false, test: (work) => work.status.value === "active"},
    {key: "unset", label: "未标", foldable: false, test: (work) => work.status.value === null && work.status.origin !== "invalid"},
    {key: "done", label: "完成", foldable: true, test: (work) => work.status.value === "done"},
    {key: "shelved", label: "搁置", foldable: true, test: (work) => work.status.value === "shelved"},
    {key: "invalid", label: "状态写坏的", foldable: true, test: (work) => work.status.origin === "invalid"},
];

/**
 * 左栏 Work 列表按排列方式分组与排序。有筛选词时不再收进“更多”：筛出来的都列出来（找的往往正是不活跃的那个）。
 * `attention`（缺省）分成“有事等我”“在动”“近期”三组；`swarm`（含蜂群置顶）把所有 `hasSwarm === true` 的 Work 永远置顶成组且不被收进“更多”，其余按活跃/最近更新列在下方；
 * 按编号保持服务端的顺序；按状态分组时组内按最近更新。
 */
export function arrangeNavWorks(works: readonly OverviewWork[], arrange: NavArrange, query: string, now: Date = new Date()): NavWorkGroup[] {
    const matched = works.filter((work) => matchesWork(work, query));
    if (arrange === "swarm") {
        const swarmWorks = matched.filter((work) => work.hasSwarm === true).sort(byAttention);
        const plainWorks = matched.filter((work) => work.hasSwarm !== true);
        if (query.trim() !== "") {
            return [
                ...(swarmWorks.length > 0 ? [{key: "swarm", label: `含蜂群编排（${swarmWorks.length}）`, works: swarmWorks, foldable: false}] : []),
                ...(plainWorks.length > 0 ? [{key: "matched", label: swarmWorks.length > 0 ? "其余匹配 Work" : null, works: plainWorks, foldable: false}] : []),
            ];
        }
        const {shown, more} = splitNavWorks(plainWorks, now);
        const orderedShown = [...shown].sort(byUpdated);
        return [
            ...(swarmWorks.length > 0 ? [{key: "swarm", label: `含蜂群编排 · 置顶（${swarmWorks.length}）`, works: swarmWorks, foldable: false}] : []),
            ...(orderedShown.length > 0 || swarmWorks.length === 0
                ? [{key: "shown", label: swarmWorks.length > 0 ? `近期工作树（${orderedShown.length}）` : null, works: orderedShown, foldable: false}]
                : []),
            ...(more.length > 0 ? [{key: "more", label: `${more.length} 个（完成、搁置或 ${NAV_RECENT_DAYS} 天没有更新）`, works: more, foldable: true}] : []),
        ];
    }
    const sorter = arrange === "updated" ? byUpdated : arrange === "attention" ? byAttention : null;
    const sort = (list: OverviewWork[]) => (sorter ? [...list].sort(sorter) : list);
    if (arrange === "status") {
        return STATUS_GROUPS.map((group) => ({key: group.key, label: group.label, works: [...matched.filter(group.test)].sort(byUpdated), foldable: group.foldable && query.trim() === ""}))
            .filter((group) => group.works.length > 0);
    }
    if (query.trim() !== "") return [{key: "matched", label: null, works: sort(matched), foldable: false}];
    const {shown, more} = splitNavWorks(matched, now);
    if (arrange === "attention") {
        // 完成的 Work 还有题没答、还有会话在动时也要露出来，不收进“更多”。
        const waiting = sort(matched.filter((work) => work.waiting > 0));
        const moving = sort(matched.filter((work) => work.waiting === 0 && isMoving(work)));
        const listed = new Set([...waiting, ...moving]);
        const recent = sort(shown.filter((work) => !listed.has(work)));
        const older = sort(more.filter((work) => !listed.has(work)));
        return [
            ...(waiting.length > 0 ? [{key: "waiting", label: `有事等我（${waiting.length}）`, works: waiting, foldable: false}] : []),
            ...(moving.length > 0 ? [{key: "moving", label: `在动（${moving.length}）`, works: moving, foldable: false}] : []),
            ...(recent.length > 0 || listed.size === 0 ? [{key: "shown", label: listed.size > 0 ? `近期（${recent.length}）` : null, works: recent, foldable: false}] : []),
            ...(older.length > 0 ? [{key: "more", label: `${older.length} 个（完成、搁置或 ${NAV_RECENT_DAYS} 天没有更新）`, works: older, foldable: true}] : []),
        ];
    }
    return [{key: "shown", label: null, works: sort(shown), foldable: false}, ...(more.length > 0 ? [{key: "more", label: `${more.length} 个（完成、搁置或 ${NAV_RECENT_DAYS} 天没有更新）`, works: sort(more), foldable: true}] : [])];
}

/**
 * 标签页标题（t15 阶段 2e）：“页面名 · nbdev”。页面名写在路由元信息的 `title` 里（`router.ts`）；Work、Task 页取
 * `/api/overview` 里的标题（还没读到时用编号），产物页用产物 id，文档页与编辑页带上文件名，搜索页带上搜索词。
 */
export function pageTitle(route: {name: string | null; title: string | null; params: Record<string, string | undefined>; query: Record<string, string | undefined>}, works: readonly OverviewWork[] | null): string {
    const {workId, taskId, artifactId} = route.params;
    const work = workId ? works?.find((entry) => entry.workId === workId) : undefined;
    const base = (path: string | undefined) => path?.split("/").filter(Boolean).at(-1);
    let name: string;
    if (route.name === "work" && workId) name = work?.title ?? workId;
    else if (route.name === "swarm" && workId) name = `${work?.title ?? workId} · 蜂群总控`;
    else if (route.name === "task" && workId && taskId) name = work?.tasks.find((task) => task.taskId === taskId)?.title ?? `${workId}/${taskId}`;
    else if (route.name === "artifact" && artifactId) name = artifactId;
    else if ((route.name === "docs" || route.name === "edit") && base(route.query.path)) name = `${route.name === "edit" ? "编辑 " : ""}${base(route.query.path)}`;
    else if (route.name === "search" && route.query.q) name = `搜索 ${route.query.q}`;
    else if (route.title) name = route.title;
    else return "nbdev";
    return `${name} · nbdev`;
}
