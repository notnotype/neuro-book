<script setup lang="ts">
import {Badge, Button, Drawer, IconButton, Input, ModalDialog, Popover, Tooltip} from "@notnotype/nb-ui/components";
import {NB_Z_INDEX} from "@notnotype/nb-ui/theme";
import {computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch, watchEffect} from "vue";
import {RouterLink, RouterView, useRoute, useRouter} from "vue-router";
import {sendJson, streamLines} from "./host/api.js";
import {navigateFromLayers, useBackLayer} from "./host/back-layers.js";
import {relativeTime, taskLabel, workLabel} from "./host/format.js";
import {groupInbox, type InboxArtifact} from "./host/inbox.js";
import {
    byAttention,
    clampNavWidth,
    describeSwarmPosture,
    formatSwarmPhase,
    NAV_WIDTH_DEFAULT,
    navWidthMax,
    pageTitle,
    railContextForRoute,
    type NavArrange,
    type RailContext,
} from "./host/nav.js";
import {attentionCount} from "./host/notify-actions.js";
import {confirmRelogin, panelState, startPanelData, stopPanelData, useResource} from "./host/panel-data.js";
import {
    readAppearance,
    readDismissedAudit,
    readDismissedCode,
    readNavArrange,
    readNavOpen,
    readNavWidth,
    readSidebarExpandMode,
    readSidebarMode,
    writeAppearance,
    writeDismissedAudit,
    writeDismissedCode,
    writeNavArrange,
    writeNavOpen,
    writeNavWidth,
    writeSidebarExpandMode,
    writeSidebarMode,
    type Appearance,
    type SidebarMode,
} from "./host/prefs.js";
import {docHref, isPlainClick, pageKey, searchRecordHref, swarmHref, swarmsHubHref, workHref} from "./host/routes.js";
import {SHELL_HEADER_KEY, type SwarmIslandBridge} from "./host/shell-header.js";
import {isEditableTarget, wantsOverlayDismiss, wantsSearchFocus, wantsSidebarToggle} from "./host/shortcuts.js";
import {applyAppearance, followSystem} from "./host/theme.js";
import type {Meta, NotifyData, Overview, SearchHit, SearchRecordMatch, SwarmSummary} from "./host/types.js";
import IconRail from "./parts/IconRail.vue";
import PanelNav from "./parts/PanelNav.vue";
import ShellStatus, {type ShellNotice, type StatusLine} from "./parts/ShellStatus.vue";
import SidebarResizer from "./parts/SidebarResizer.vue";

/**
 * nbdev 外壳（S01 宣纸浮岛双层壳）：
 * - 最外层暖宣纸底盘 `--bg-main`（桌面四周呼吸留白）；
 * - 左缘 `52px` 常驻轻透图标轨（`IconRail`）；
 * - 第二座独立圆角次浮岛（缺省 `260px`、固定停靠时可拖宽，`PanelNav`，支持固定停靠 `docked` ↔ 浮层速览 `overlay` ↔ 收起 `collapsed`，`⌘\` 切换，`< 1024px` 转 `Drawer`）；
 * - 第三座 `12px` 圆角主纸面浮岛（`--bg-panel`）+ 顶部唯一 `44px` 一体化岛头（零双层顶栏，内置面包屑、多蜂群快切、`⌘K` 全局搜索、`ShellStatus` 与明暗三态同步）。
 */
startPanelData();
onBeforeUnmount(stopPanelData);

const route = useRoute();
const router = useRouter();
const overview = useResource<Overview>(() => "/api/overview", ["records", "activity"]);
const meta = useResource<Meta>(() => "/api/meta", ["records", "activity", "sessions", "notify"]);
const notify = useResource<NotifyData>(() => "/api/notify", ["notify"]);
const attention = computed(() => attentionCount(notify.data.value));

const restartHint = computed(() => {
    const command = meta.data.value?.service.restartCommand;
    return command ? `代码已更新：运行 ${command} 后生效` : "代码已更新：在终端重启 nbdev panel serve 后生效";
});

// ---- 登录失效阻挡层 ----
const authDialog = ref<HTMLElement | null>(null);
const AUTH_LAYER = {zIndex: NB_Z_INDEX.dialog + 40};
const relogging = ref(false);
const reloginError = ref<string | null>(null);
watch(() => panelState.unauthorized, (lost) => {
    reloginError.value = null;
    if (lost) void nextTick(() => authDialog.value?.querySelector("button")?.focus());
});
async function relogin(): Promise<void> {
    relogging.value = true;
    try {
        reloginError.value = await confirmRelogin();
    } finally {
        relogging.value = false;
    }
}

// ---- 明暗三态（system / light / dark） ----
const appearance = ref<Appearance>(readAppearance());
const appearanceLabel = computed(() => ({
    system: "明暗：跟随系统",
    light: "明暗：宣纸白（亮）",
    dark: "明暗：纸墨夜（暗）",
})[appearance.value]);

function cycleAppearance(): void {
    appearance.value = appearance.value === "system" ? "light" : appearance.value === "light" ? "dark" : "system";
    writeAppearance(appearance.value);
    applyAppearance(appearance.value);
}

let unfollow: () => void = () => undefined;
onMounted(() => {
    unfollow = followSystem(() => appearance.value);
});
onBeforeUnmount(() => unfollow());

// ---- Work 树展开与排列偏好 ----
const navOpen = ref<Record<string, boolean>>(readNavOpen());
const navArrange = ref<NavArrange>(readNavArrange());
function setNavArrange(value: NavArrange): void {
    navArrange.value = value;
    writeNavArrange(value);
}
function toggleWork(workId: string, open: boolean): void {
    navOpen.value = {...navOpen.value, [workId]: open};
    writeNavOpen(navOpen.value);
}

const navCurrent = computed(() => {
    const one = (value: unknown) => (typeof value === "string" ? value : null);
    const taskId = one(route.params.taskId);
    return {path: route.path, workId: one(route.params.workId), taskId: taskId === "-" ? null : taskId};
});

watch(() => navCurrent.value.workId, (workId) => {
    if (workId && navOpen.value[workId] === false) toggleWork(workId, true);
}, {immediate: true});

// ---- 窄屏抽屉与桌面 260px 次浮岛三态（docked / overlay / collapsed） ----
const drawerOpen = ref(false);
useBackLayer(() => drawerOpen.value, () => (drawerOpen.value = false));

const viewportWidth = ref(window.innerWidth);
const onViewportResize = () => {
    viewportWidth.value = window.innerWidth;
};
onMounted(() => window.addEventListener("resize", onViewportResize));
onBeforeUnmount(() => window.removeEventListener("resize", onViewportResize));

const narrow = computed(() => viewportWidth.value < 1024);
watch(narrow, (value) => {
    if (!value) drawerOpen.value = false;
});

const sidebarMode = ref<SidebarMode>(readSidebarMode());
const sidebarExpandMode = ref<"docked" | "overlay">(readSidebarExpandMode());
const focusCollapsed = ref(false);
const pinnedInFocus = ref(false);

watch(() => route.meta.focus === true, (focus) => {
    if (focus) {
        if (sidebarMode.value === "overlay") {
            setSidebarMode("collapsed", false);
        } else if (!pinnedInFocus.value && sidebarMode.value !== "collapsed") {
            focusCollapsed.value = true;
        }
    } else {
        focusCollapsed.value = false;
    }
}, {immediate: true});

const effectiveSidebarMode = computed<SidebarMode>(() => {
    if (narrow.value || focusCollapsed.value) return "collapsed";
    return sidebarMode.value;
});
const navFolded = computed(() => effectiveSidebarMode.value === "collapsed");
const sidebarHidden = computed(() => narrow.value || effectiveSidebarMode.value === "collapsed");

// 记下的是用户选的宽度，画出来的按当前视口收窄。
const navWidthChosen = ref(readNavWidth());
const navWidth = computed(() => clampNavWidth(navWidthChosen.value, viewportWidth.value));
const navResizing = ref(false);
function commitNavWidth(width: number): void {
    navWidthChosen.value = width;
    writeNavWidth(width);
}

const shellButton = (name: "collapse-nav" | "toggle-nav" | "open-nav") =>
    document.querySelector<HTMLElement>(`[data-shell="${name}"]`);

function setSidebarMode(next: SidebarMode, fromUser = true): void {
    sidebarMode.value = next;
    if (next !== "collapsed") {
        focusCollapsed.value = false;
        sidebarExpandMode.value = next;
        writeSidebarExpandMode(next);
        if (route.meta.focus === true && next === "docked") {
            pinnedInFocus.value = true;
        }
    } else if (route.meta.focus === true) {
        pinnedInFocus.value = false;
    }
    writeSidebarMode(next);
    if (!fromUser) return;
    // 要在主浮岛变成 inert 之前读：之后焦点已经掉到 body 上。
    const fromMain = document.activeElement?.closest("[data-main-island]") != null;
    void nextTick(() => {
        const active = document.activeElement;
        if (next === "collapsed" && active && active.closest("[data-context-island]") !== null) {
            shellButton("toggle-nav")?.focus();
        }
        if (next === "overlay" && fromMain) shellButton("collapse-nav")?.focus();
    });
}

function toggleSidebar(fromUser = true): void {
    if (narrow.value) {
        drawerOpen.value = !drawerOpen.value;
        return;
    }
    if (effectiveSidebarMode.value === "collapsed") {
        setSidebarMode(sidebarExpandMode.value, fromUser);
    } else {
        setSidebarMode("collapsed", fromUser);
    }
}

function toggleSidebarPin(): void {
    if (effectiveSidebarMode.value === "docked") {
        pinnedInFocus.value = false;
        setSidebarMode("overlay", true);
    } else {
        setSidebarMode("docked", true);
    }
}

// ---- 左轨上下文选择 ----
const manualRailContext = ref<RailContext | null>(null);
watch(() => route.path, () => {
    manualRailContext.value = null;
    drawerOpen.value = false;
    if (sidebarMode.value === "overlay") {
        setSidebarMode("collapsed", false);
    }
});

const activeRailContext = computed<RailContext>(() =>
    manualRailContext.value ?? railContextForRoute(route.path),
);

function onSelectRailContext(context: RailContext, href: string | null): void {
    const sameContext = activeRailContext.value === context;
    manualRailContext.value = context;

    if (href === null) {
        // 「工作树」轨钮不改当前页面，只展开/切换次浮岛到工作树
        if (sameContext && effectiveSidebarMode.value !== "collapsed") {
            setSidebarMode("collapsed", true);
        } else if (effectiveSidebarMode.value === "collapsed") {
            setSidebarMode(sidebarExpandMode.value, true);
        }
        return;
    }

    const onSwarmFamily = context === "swarms" && (route.path === "/swarms" || route.path.startsWith("/swarm/"));
    if (onSwarmFamily) {
        if (sameContext && effectiveSidebarMode.value !== "collapsed") {
            setSidebarMode("collapsed", true);
        } else {
            setSidebarMode(route.meta.focus === true && !pinnedInFocus.value ? "overlay" : sidebarExpandMode.value, true);
        }
        return;
    }

    const resolved = router.resolve(href);
    if (resolved.fullPath === route.fullPath) {
        toggleSidebar(true);
        return;
    }
    navigateFromLayers(router, href);
}

// ---- 窄屏抽屉关闭后归还焦点 ----
let drawerReturn: ReturnType<typeof setTimeout> | null = null;
watch(drawerOpen, (open, wasOpen) => {
    if (drawerReturn) clearTimeout(drawerReturn);
    drawerReturn = null;
    if (open || !wasOpen) return;
    const path = route.fullPath;
    let tries = 0;
    const settle = () => {
        drawerReturn = null;
        if (route.fullPath !== path || drawerOpen.value) return;
        const active = document.activeElement;
        if (!active || active === document.body) {
            shellButton("open-nav")?.focus();
            return;
        }
        if (active.closest(".nbdev-drawer") && (tries += 1) < 40) drawerReturn = setTimeout(settle, 50);
    };
    drawerReturn = setTimeout(settle, 50);
});
onBeforeUnmount(() => {
    if (drawerReturn) clearTimeout(drawerReturn);
});

// ---- 聚合蜂群摘要与收件箱计数 ----
const mainWritable = computed(() => meta.data.value?.mainWritable ?? null);
const swarms = computed<SwarmSummary[]>(() => overview.data.value?.swarms ?? []);
const runningSwarmCount = computed(() =>
    swarms.value.filter((sw) => sw.lifecyclePhase === "running" || sw.lifecyclePhase === "draining").length,
);
const swarmPendingCount = computed(() =>
    swarms.value.reduce((sum, sw) => sum + sw.needsOwnerCount, 0),
);
const inboxRows = computed(() => groupInbox(overview.data.value?.inbox ?? []));
const inboxArtifacts = computed<InboxArtifact[]>(() =>
    inboxRows.value.filter((row): row is InboxArtifact => row.kind === "artifact"),
);
const totalInboxPending = computed(() => inboxRows.value.length + swarmPendingCount.value);
const liveCount = computed(() =>
    (overview.data.value?.sessions.total ?? 0) + (overview.data.value?.runs ?? 0),
);
const navCounts = computed(() => ({
    inbox: totalInboxPending.value,
    swarms: swarmPendingCount.value > 0 ? swarmPendingCount.value : swarms.value.length || undefined,
    sessions: overview.data.value?.sessions.total,
    runs: overview.data.value?.runs,
}));
const navWritable = computed(() =>
    mainWritable.value ? {ok: mainWritable.value.ok, code: mainWritable.value.code} : null,
);

// ---- 总控台 44px 岛头桥接与多蜂群快速切换下拉 ----
const swarmBridge = ref<SwarmIslandBridge | null>(null);
function registerSwarmBridge(bridge: SwarmIslandBridge | null): void {
    swarmBridge.value = bridge;
}
const swarmSwitcherOpen = ref(false);

const currentWork = computed(() => {
    const wid = navCurrent.value.workId;
    if (!wid) return null;
    return overview.data.value?.works.find((w) => w.workId === wid) ?? null;
});

const currentSwarmSummary = computed(() => {
    const wid = navCurrent.value.workId;
    if (!wid) return null;
    return swarms.value.find((sw) => sw.workId === wid) ?? null;
});

const activeSwarmHeader = computed(() => {
    if (route.name !== "swarm") return null;
    const wid = navCurrent.value.workId ?? "";
    const bridge = swarmBridge.value?.workId === wid ? swarmBridge.value : null;
    const summary = currentSwarmSummary.value;
    const phase = bridge?.lifecyclePhase ?? summary?.lifecyclePhase ?? "standby";
    const needsOwner = bridge?.needsOwnerCount ?? summary?.needsOwnerCount ?? 0;
    const badge = formatSwarmPhase(phase, needsOwner);
    return {
        workId: wid,
        workNumber: summary?.workNumber ?? workLabel(wid),
        title: bridge?.title ?? summary?.title ?? currentWork.value?.title ?? wid,
        badge,
        bridge,
    };
});

function swarmChipToneClass(tone: "running" | "warning" | "info" | "neutral"): string {
    if (tone === "running") return "nbdev-chip-running";
    if (tone === "warning") return "nbdev-chip-warning";
    if (tone === "info") return "nbdev-chip-info";
    return "nbdev-chip-neutral";
}

function switchSwarmTo(targetWorkId: string): void {
    swarmSwitcherOpen.value = false;
    const href = swarmHref(targetWorkId);
    if (route.path === href) return;
    navigateFromLayers(router, href);
}

// ---- 全局搜索与快速直达命令面板 (⌘K / Ctrl+K / /) ----
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
watch(() => route.query.q, (value) => {
    if (typeof value === "string") query.value = value;
});

function submitSearch(): void {
    const q = query.value.trim();
    if (q.length >= 2) {
        searchModalOpen.value = false;
        navigateFromLayers(router, {name: "search", query: {q}});
    }
}

function navigateFromNav(href: string): void {
    if (router.resolve(href).fullPath === route.fullPath) {
        drawerOpen.value = false;
        return;
    }
    navigateFromLayers(router, href);
}

function followHeaderLink(event: MouseEvent, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    navigateFromNav(href);
}

type CommandEntry = {
    key: string;
    group: string;
    icon: string;
    label: string;
    sub: string;
    href?: string;
    run: () => void;
};

const searchModalOpen = ref(false);
const modalQuery = ref("");
const modalSelectedIndex = ref(0);
const modalRecords = shallowRef<SearchRecordMatch[]>([]);
const modalHits = shallowRef<SearchHit[]>([]);
const modalSearching = ref(false);
let modalSearchController: AbortController | null = null;
let modalSearchTimer: ReturnType<typeof setTimeout> | null = null;

function openGlobalSearch(initialQuery?: string): void {
    modalQuery.value = initialQuery !== undefined ? initialQuery : "";
    modalSelectedIndex.value = 0;
    searchModalOpen.value = true;
}

const KIND_META: Record<SearchRecordMatch["kind"], {label: string; icon: string}> = {
    swarm: {label: "蜂群", icon: "i-lucide-network"},
    work: {label: "Work", icon: "i-lucide-folder-git-2"},
    task: {label: "Task", icon: "i-lucide-file-text"},
    artifact: {label: "产物", icon: "i-lucide-layers"},
    session: {label: "会话", icon: "i-lucide-terminal"},
};

function formatSearchRecordLabel(match: SearchRecordMatch): {label: string; sub: string} {
    if (match.kind === "session") {
        return {label: match.label ?? match.key ?? "会话", sub: match.key ?? "实时会话"};
    }
    const ids = [
        match.workId ? workLabel(match.workId) : null,
        match.taskId ? taskLabel(match.taskId) : null,
    ].filter((v): v is string => v !== null);
    const prefix = ids.join(" / ");
    const title = match.title ?? match.artifactId ?? match.taskId ?? match.workId ?? "";
    if (match.kind === "swarm") {
        return {
            label: `${prefix} · ${title}`,
            sub: "蜂群总控台 · 一键进入",
        };
    }
    return {
        label: prefix ? `${prefix} · ${title}` : title,
        sub: match.workId ?? "",
    };
}

async function runModalSearch(raw: string): Promise<void> {
    modalSearchController?.abort();
    const q = raw.trim();
    if (q.length < 2) {
        modalRecords.value = [];
        modalHits.value = [];
        modalSearching.value = false;
        return;
    }
    const local = new AbortController();
    modalSearchController = local;
    modalSearching.value = true;
    const recBuf: SearchRecordMatch[] = [];
    const hitBuf: SearchHit[] = [];
    try {
        await streamLines(`/api/search?q=${encodeURIComponent(q)}`, (line) => {
            if (line.type === "record" && recBuf.length < 24) {
                recBuf.push(line as SearchRecordMatch);
            } else if (line.type === "hit" && hitBuf.length < 12) {
                const hit = line as SearchHit;
                if (hit.path.endsWith(".md") && !hit.path.startsWith(".agents/tasks/")) {
                    hitBuf.push(hit);
                }
            }
        }, local.signal);
    } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
    } finally {
        if (modalSearchController === local) {
            modalRecords.value = recBuf;
            modalHits.value = hitBuf;
            modalSearching.value = false;
        }
    }
}

watch(modalQuery, (val) => {
    modalSelectedIndex.value = 0;
    if (modalSearchTimer) clearTimeout(modalSearchTimer);
    if (val.trim().length < 2) {
        modalSearchController?.abort();
        modalRecords.value = [];
        modalHits.value = [];
        modalSearching.value = false;
        return;
    }
    modalSearchTimer = setTimeout(() => void runModalSearch(val), 120);
});

watch(searchModalOpen, (open) => {
    if (!open) {
        modalSearchController?.abort();
        if (modalSearchTimer) clearTimeout(modalSearchTimer);
    }
});

onBeforeUnmount(() => {
    modalSearchController?.abort();
    if (modalSearchTimer) clearTimeout(modalSearchTimer);
});

const quickCommandEntries = computed<CommandEntry[]>(() => {
    const entries: CommandEntry[] = [
        {
            key: "nav:home",
            group: "页面跳转",
            icon: "i-lucide-inbox",
            label: "首页与收件箱",
            sub: totalInboxPending.value > 0 ? `${totalInboxPending.value} 项待拍板` : "待拍板与此刻蜂群态势",
            href: "/",
            run: () => navigateFromNav("/"),
        },
        {
            key: "nav:swarms",
            group: "页面跳转",
            icon: "i-lucide-network",
            label: "蜂群中枢 (/swarms)",
            sub: swarms.value.length > 0 ? `共 ${swarms.value.length} 个蜂群全景巡检` : "查看全部蜂群编排",
            href: swarmsHubHref(),
            run: () => navigateFromNav(swarmsHubHref()),
        },
    ];

    for (const sw of swarms.value) {
        const phase = formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount);
        entries.push({
            key: `swarm:${sw.workId}`,
            group: "蜂群总控台",
            icon: "i-lucide-network",
            label: `${sw.workNumber} · ${sw.title}`,
            sub: `${phase.label} · ${describeSwarmPosture(sw)}`,
            href: swarmHref(sw.workId),
            run: () => navigateFromNav(swarmHref(sw.workId)),
        });
    }

    const topWorks = [...(overview.data.value?.works ?? [])].sort(byAttention).slice(0, 6);
    for (const w of topWorks) {
        entries.push({
            key: `work:${w.workId}`,
            group: "近期工作树",
            icon: "i-lucide-folder-git-2",
            label: `${workLabel(w.workId)} · ${w.title ?? w.workId}`,
            sub: `${w.tasks.length} 个 Task${w.hasSwarm ? " · 含蜂群" : ""}`,
            href: workHref(w.workId),
            run: () => navigateFromNav(workHref(w.workId)),
        });
    }

    entries.push(
        {
            key: "nav:artifacts",
            group: "页面跳转",
            icon: "i-lucide-layers",
            label: "产物与评审板",
            sub: "浏览全部设计稿、报告与问答板",
            href: "/artifacts",
            run: () => navigateFromNav("/artifacts"),
        },
        {
            key: "nav:docs",
            group: "页面跳转",
            icon: "i-lucide-book-open",
            label: "规范与架构文档",
            sub: "按 checkout 查阅仓库文档与差异",
            href: "/docs",
            run: () => navigateFromNav("/docs"),
        },
        {
            key: "nav:sessions",
            group: "实时现场",
            icon: "i-lucide-terminal",
            label: "活跃会话与通知",
            sub: `${overview.data.value?.sessions.total ?? 0} 个会话`,
            href: "/live/sessions",
            run: () => navigateFromNav("/live/sessions"),
        },
        {
            key: "act:sidebar",
            group: "外壳控制",
            icon: "i-lucide-panel-left",
            label: "展开 / 收起上下文侧栏",
            sub: "快捷键 ⌘\\",
            run: () => toggleSidebar(true),
        },
        {
            key: "act:theme",
            group: "外壳控制",
            icon: "i-lucide-sun-moon",
            label: `切换明暗外观（当前 ${appearanceLabel.value.replace(/^明暗：/u, "")}）`,
            sub: "宣纸白 / 纸墨夜 / 跟随系统",
            run: () => cycleAppearance(),
        },
    );
    return entries;
});

const modalEntries = computed<CommandEntry[]>(() => {
    const q = modalQuery.value.trim();
    const lower = q.toLowerCase();
    if (q.length < 2) {
        if (!lower) return quickCommandEntries.value;
        return quickCommandEntries.value.filter(
            (e) =>
                e.label.toLowerCase().includes(lower)
                || e.sub.toLowerCase().includes(lower)
                || e.group.toLowerCase().includes(lower),
        );
    }

    const list: CommandEntry[] = [];
    const seenHrefs = new Set<string>();

    // 先合并本地蜂群即时命中（保证即使搜索流刚发出，搜“蜂群”/编号也零延迟呈现）
    const swarmKeywordHit = lower.includes("swarm") || lower.includes("蜂群");
    for (const sw of swarms.value) {
        if (
            swarmKeywordHit
            || sw.workId.toLowerCase().includes(lower)
            || sw.workNumber.toLowerCase().includes(lower)
            || sw.title.toLowerCase().includes(lower)
        ) {
            const href = swarmHref(sw.workId);
            seenHrefs.add(href);
            const phase = formatSwarmPhase(sw.lifecyclePhase, sw.needsOwnerCount);
            list.push({
                key: `instant-swarm:${sw.workId}`,
                group: "蜂群",
                icon: "i-lucide-network",
                label: `${sw.workNumber} · ${sw.title}`,
                sub: `${phase.label} · ${describeSwarmPosture(sw)}`,
                href,
                run: () => navigateFromNav(href),
            });
        }
    }

    for (const rec of modalRecords.value) {
        const href = searchRecordHref(rec);
        if (seenHrefs.has(href)) continue;
        seenHrefs.add(href);
        const metaInfo = KIND_META[rec.kind];
        const formatted = formatSearchRecordLabel(rec);
        list.push({
            key: `rec:${rec.kind}:${href}`,
            group: metaInfo.label,
            icon: metaInfo.icon,
            label: formatted.label,
            sub: formatted.sub,
            href,
            run: () => navigateFromNav(href),
        });
    }

    for (const hit of modalHits.value) {
        const href = docHref(hit.checkout, hit.path);
        if (seenHrefs.has(href)) continue;
        seenHrefs.add(href);
        list.push({
            key: `doc:${hit.checkout}:${hit.path}`,
            group: "文档",
            icon: "i-lucide-book-open",
            label: hit.path,
            sub: `${hit.checkout}${hit.text ? ` · ${hit.text.trim().slice(0, 48)}` : ""}`,
            href,
            run: () => navigateFromNav(href),
        });
    }

    list.push({
        key: `full-search:${q}`,
        group: "全文检索",
        icon: "i-lucide-search",
        label: `在全文搜索页查看“${q}”全部代码与文件命中`,
        sub: `/search?q=${q}`,
        run: () => {
            query.value = q;
            navigateFromLayers(router, {name: "search", query: {q}});
        },
    });

    return list;
});

function executeModalEntry(entry: CommandEntry | undefined): void {
    if (!entry) return;
    searchModalOpen.value = false;
    entry.run();
}

function onModalInputKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const total = modalEntries.value.length;
    if (event.key === "ArrowDown") {
        event.preventDefault();
        if (total > 0) modalSelectedIndex.value = (modalSelectedIndex.value + 1) % total;
    } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (total > 0) modalSelectedIndex.value = (modalSelectedIndex.value - 1 + total) % total;
    } else if (event.key === "Enter") {
        event.preventDefault();
        if (total > 0 && modalEntries.value[modalSelectedIndex.value]) {
            executeModalEntry(modalEntries.value[modalSelectedIndex.value]);
        } else if (modalQuery.value.trim().length >= 2) {
            query.value = modalQuery.value.trim();
            submitSearch();
        }
    }
}

const canvasHeader = computed(() => route.meta.canvasHeader === true);
/**
 * 产物全屏（`fixed inset-0`）与 Task 页速览面板（`PeekPanel` `position: fixed`）依赖视口坐标系；
 * `container-type: inline-size` 会建立包含块困住 `fixed` 后代，因此在 `artifact` 与 `task` 路由仅对岛头启用容器查询，
 * 其余页面（首页、蜂群中枢、Work 页、蜂群总控台）在整座主浮岛开启 `@container nbdev-main`。
 */
const enableMainIslandContainer = computed(
    () => route.name !== "artifact" && route.name !== "task",
);

function onShortcut(event: KeyboardEvent): void {
    if (panelState.unauthorized) return;
    const target = event.target instanceof HTMLElement ? event.target : null;

    // Ctrl+K / ⌘K 在全站（含已打开的搜索框自身）对称开合全局搜索面板，绝不与页面局部快捷键死锁
    if (
        !event.isComposing
        && !event.defaultPrevented
        && (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === "k"
        && !target?.closest(".xterm")
    ) {
        if (searchModalOpen.value) {
            event.preventDefault();
            searchModalOpen.value = false;
            return;
        }
        if (!target?.closest("[role='dialog'], [role='alertdialog']")) {
            event.preventDefault();
            openGlobalSearch();
            return;
        }
    }

    if (effectiveSidebarMode.value === "overlay" && !searchModalOpen.value && !drawerOpen.value && wantsOverlayDismiss(event, target)) {
        event.preventDefault();
        setSidebarMode("collapsed", false);
        // 主浮岛要先解除 inert，开关才能拿到焦点。
        void nextTick(() => shellButton("toggle-nav")?.focus());
        return;
    }

    if (wantsSidebarToggle(event, target)) {
        event.preventDefault();
        toggleSidebar(true);
        return;
    }

    if (wantsSearchFocus(event, target)) {
        event.preventDefault();
        openGlobalSearch();
    }
}
onMounted(() => document.addEventListener("keydown", onShortcut));
onBeforeUnmount(() => document.removeEventListener("keydown", onShortcut));

// ---- 可访问性与焦点引导 ----
const mainEl = ref<HTMLElement | null>(null);
function focusHeading(heading: HTMLElement): void {
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({preventScroll: true});
}
function skipToMain(): void {
    const main = mainEl.value;
    if (!main) return;
    const heading = main.querySelector<HTMLElement>("h1");
    if (heading) focusHeading(heading);
    else main.focus();
}
let headingObserver: MutationObserver | null = null;
let headingTimer: ReturnType<typeof setTimeout> | null = null;
function stopHeadingWait(): void {
    headingObserver?.disconnect();
    headingObserver = null;
    if (headingTimer) clearTimeout(headingTimer);
    headingTimer = null;
}
function focusPageHeading(): void {
    stopHeadingWait();
    const main = mainEl.value;
    if (!main) return;
    main.scrollTop = 0;
    const origin = document.activeElement;
    const attempt = (): boolean => {
        const active = document.activeElement;
        if (active !== origin && active !== null && active !== document.body) return true;
        if (active instanceof HTMLElement && isEditableTarget(active)) return true;
        const heading = main.querySelector<HTMLElement>("h1");
        if (!heading) return false;
        focusHeading(heading);
        return true;
    };
    if (attempt()) return;
    headingObserver = new MutationObserver(() => {
        if (attempt()) stopHeadingWait();
    });
    headingObserver.observe(main, {childList: true, subtree: true});
    headingTimer = setTimeout(stopHeadingWait, 5_000);
}
watch(() => ({key: pageKey(route), named: route.name !== undefined && route.name !== null}), (next, previous) => {
    if (previous?.named && next.key !== previous.key) void nextTick(focusPageHeading);
});
onBeforeUnmount(stopHeadingWait);

const asStrings = (value: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
watchEffect(() => {
    document.title = pageTitle(
        {
            name: typeof route.name === "string" ? route.name : null,
            title: route.meta.title ?? null,
            params: asStrings(route.params),
            query: asStrings(route.query),
        },
        overview.data.value?.works ?? null,
    );
});

// ---- ShellStatus 运行现场与代码/审计提醒 ----
const tick = ref(Date.now());
const ticker = setInterval(() => {
    tick.value = Date.now();
}, 15_000);
onBeforeUnmount(() => clearInterval(ticker));

const freshness = computed(() => {
    void tick.value;
    const at = meta.data.value?.parts.records?.at;
    return at ? `${relativeTime(at)}读到` : "还没有读到";
});
const PART_LABEL: Record<string, string> = {records: "记录", activity: "活动"};

const shellResources = [
    {label: "左栏与收件箱", resource: overview},
    {label: "面板状态", resource: meta},
    {label: "通知", resource: notify},
];
const statusLines = computed<StatusLine[]>(() => {
    const connection = panelState.connection;
    const herdr = meta.data.value?.herdr;
    const lines: StatusLine[] = [
        {
            label: "推送",
            text: connection === "open" ? "已连接" : connection === "connecting" ? "正在连接" : "断开了，正在重连",
            ok: connection === "open",
            short: connection === "connecting" ? "WS 连接中" : "WS 重连中",
        },
    ];
    if (herdr) {
        lines.push({
            label: "herdr",
            text: !herdr.available
                ? `不可用${herdr.error ? `：${herdr.error}` : ""}`
                : herdr.mode === "subscribed"
                    ? `已订阅${herdr.version ? `（${herdr.version}）` : ""}`
                    : "轮询中",
            ok: herdr.available,
            short: "herdr 不可用",
        });
    }
    const failed = shellResources.find((entry) => entry.resource.error.value !== null);
    if (failed) {
        const {error, receivedAt} = failed.resource;
        lines.push({
            label: "数据",
            text: `（${failed.label}）重取失败：${error.value!.message}${receivedAt.value ? `，显示的是${relativeTime(receivedAt.value)}读到的` : "，还没有读到过"}`,
            ok: false,
            short: "数据重取失败",
        });
    } else {
        lines.push({label: "数据", text: freshness.value, ok: true});
    }
    if (meta.data.value?.codeChanged) {
        lines.push({label: "代码", text: restartHint.value.replace(/^代码已更新：/u, "已更新，"), ok: true});
    }
    const audit = meta.data.value?.audit;
    if (audit && !audit.enabled) {
        lines.push({
            label: "审计",
            text: audit.reason === "not_initialized"
                ? "未开启（运行 bun run --cwd packages/dev-panel audit-init 开启）"
                : `不可用：${audit.detail}`,
            ok: audit.reason === "not_initialized",
            short: "审计不可用",
        });
    }
    return lines;
});

const codeDismissed = ref(readDismissedCode());
const codeCopy = ref<"idle" | "copied" | "failed">("idle");
function dismissCode(): void {
    const instance = meta.data.value?.instance;
    if (!instance) return;
    codeDismissed.value = instance;
    writeDismissedCode(instance);
}
async function copyRestartCommand(): Promise<void> {
    const command = meta.data.value?.service.restartCommand;
    if (!command) return;
    try {
        await navigator.clipboard.writeText(command);
        codeCopy.value = "copied";
    } catch (error) {
        console.warn("复制重启命令失败", error);
        codeCopy.value = "failed";
    }
}

const auditDismissed = ref(readDismissedAudit());
const auditKey = computed(() => {
    const audit = meta.data.value?.audit;
    return audit && !audit.enabled ? `${audit.reason}:${audit.path}` : null;
});
function dismissAudit(): void {
    if (!auditKey.value) return;
    auditDismissed.value = auditKey.value;
    writeDismissedAudit(auditKey.value);
}

const notices = computed<ShellNotice[]>(() => {
    const data = meta.data.value;
    const list: ShellNotice[] = [];
    if (data?.codeChanged && codeDismissed.value !== data.instance) {
        const action = data.service.restartCommand
            ? {
                label: codeCopy.value === "copied" ? "已复制" : codeCopy.value === "failed" ? "复制失败" : "复制命令",
                run: () => void copyRestartCommand(),
            }
            : undefined;
        list.push({key: "code", tone: "info", icon: "i-lucide-refresh-cw", text: restartHint.value, dismiss: dismissCode, action});
    }
    if (data?.build.failed) {
        list.push({
            key: "build",
            tone: "danger",
            short: "构建失败",
            icon: "i-lucide-triangle-alert",
            text: `前端构建失败，用的是旧版${data.build.message ? `：${data.build.message}` : ""}`,
        });
    }
    if (data && !data.audit.enabled) {
        if (data.audit.reason !== "not_initialized") {
            list.push({
                key: "audit",
                tone: "danger",
                short: "审计不可用",
                icon: "i-lucide-shield-alert",
                text: `审计不可用：不发通知，也不能替你打字或按键。${data.audit.detail}`,
            });
        } else if (auditDismissed.value !== auditKey.value) {
            list.push({
                key: "audit",
                tone: "warning",
                short: "审计未开启",
                icon: "i-lucide-shield-off",
                text: "审计未开启：不发通知，也不能替你打字或按键。运行 bun run --cwd packages/dev-panel audit-init 开启",
                dismiss: dismissAudit,
            });
        }
    }
    for (const [name, part] of Object.entries(data?.parts ?? {})) {
        if (part.error !== null) {
            list.push({
                key: `part-${name}`,
                tone: "warning",
                short: "后台重算失败",
                icon: "i-lucide-history",
                text: `后台重算${PART_LABEL[name] ?? name}失败，显示的是上一份：${part.error}`,
            });
        }
    }
    return list;
});

const labPool = computed(() => meta.data.value?.labPool ?? null);
const labSleeping = ref(false);
async function sleepLabPool(): Promise<void> {
    if (labSleeping.value) return;
    labSleeping.value = true;
    try {
        await sendJson("POST", "/api/lab/sleep", {});
        meta.reload();
        overview.reload();
    } catch (error) {
        console.warn("休眠真机画布受管服务失败", error);
    } finally {
        labSleeping.value = false;
    }
}

provide(SHELL_HEADER_KEY, {
    narrow,
    navFolded,
    sidebarMode: effectiveSidebarMode,
    openDrawer: () => {
        drawerOpen.value = true;
    },
    expandNav: () => setSidebarMode(sidebarExpandMode.value, true),
    toggleSidebar: () => toggleSidebar(true),
    openGlobalSearch,
    query,
    submitSearch,
    attention,
    statusLines,
    notices,
    labPool,
    labSleeping,
    sleepLabPool: () => void sleepLabPool(),
    appearance,
    appearanceLabel,
    cycleAppearance,
    inboxArtifacts,
    swarms,
    registerSwarmBridge,
});
</script>

<template>
    <!-- 登录失效阻挡层 -->
    <div v-if="panelState.unauthorized" class="shell-scrim fixed inset-0 flex items-center justify-center p-6" :style="AUTH_LAYER">
        <section
            ref="authDialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="auth-lost-title"
            aria-describedby="auth-lost-message"
            class="flex max-w-md flex-col gap-3 rounded-[var(--radius-panel)] p-5 nbdev-surface"
        >
            <h2 id="auth-lost-title" class="font-semibold">没有登录，或登录已失效</h2>
            <p id="auth-lost-message" class="nbdev-secondary">
                在终端运行 <code>nbdev panel open</code>，用它给的一次性链接登录（在这个浏览器的另一个标签页里打开也行；面板重启后要重新登录）。这一页还开着，没保存的改动都在；登录后点下面的按钮接着用。
            </p>
            <p v-if="reloginError" class="nbdev-warn nbdev-small" role="status">{{ reloginError }}</p>
            <Button variant="primary" :loading="relogging" @click="relogin">我已重新登录</Button>
        </section>
    </div>

    <a href="#nbdev-main" class="nbdev-skip" :inert="panelState.unauthorized || undefined" @click.prevent="skipToMain">
        跳到主内容
    </a>

    <!-- S01 三层宣纸浮岛案台：暖宣纸底盘 -> 52px 左轨 + 260px 次浮岛 + 12px 圆角主浮岛 -->
    <div
        class="nbdev-desk"
        :style="{'--nbdev-nav-width': `${navWidth}px`}"
        :data-resizing="navResizing || undefined"
        :inert="panelState.unauthorized || undefined"
        data-shell-desk="true"
    >
        <!-- 1. 左缘 52px 常驻轻透图标轨 -->
        <IconRail
            :active-context="activeRailContext"
            :inbox-count="totalInboxPending"
            :running-swarm-count="runningSwarmCount"
            :swarm-pending-count="swarmPendingCount"
            :swarm-total-count="swarms.length"
            :work-count="overview.data.value?.works.length ?? 0"
            :live-count="liveCount"
            :writable="mainWritable"
            :appearance="appearance"
            :appearance-label="appearanceLabel"
            @select-context="onSelectRailContext"
            @navigate="navigateFromNav"
            @open-search="openGlobalSearch()"
            @cycle-appearance="cycleAppearance"
        >
            <template #status>
                <ShellStatus
                    compact
                    :announce="false"
                    :lines="statusLines"
                    :notices="notices"
                    :attention="attention"
                    :lab-pool="labPool"
                    :lab-sleeping="labSleeping"
                    @navigate="navigateFromNav"
                    @sleep-lab="sleepLabPool"
                />
            </template>
        </IconRail>

        <!-- 浮层速览遮罩（仅桌面 overlay 态启用） -->
        <div
            class="nbdev-overlay-scrim hidden lg:block"
            :class="effectiveSidebarMode === 'overlay' ? 'is-open' : ''"
            aria-hidden="true"
            @click="setSidebarMode('collapsed', true)"
        />

        <!-- 2. 第二座独立圆角次浮岛（支持 docked / overlay / collapsed） -->
        <aside
            class="nbdev-context-slot hidden lg:block"
            :data-mode="effectiveSidebarMode"
            aria-label="上下文侧栏"
            :inert="sidebarHidden || undefined"
        >
            <div class="nbdev-context-island" data-context-island="true">
                <PanelNav
                    :works="overview.data.value?.works ?? null"
                    :current="navCurrent"
                    :expanded="navOpen"
                    :counts="navCounts"
                    :writable="navWritable"
                    :arrange="navArrange"
                    :context="activeRailContext"
                    :swarms="swarms"
                    @navigate="navigateFromNav"
                    @toggle="toggleWork"
                    @arrange="setNavArrange"
                >
                    <template #actions>
                        <Tooltip :text="effectiveSidebarMode === 'docked' ? '当前固定停靠，点击切换为浮层速览' : '固定停靠在左侧（不遮挡主画布）'">
                            <IconButton
                                size="xs"
                                :variant="effectiveSidebarMode === 'docked' ? 'accent' : 'default'"
                                :icon-class="effectiveSidebarMode === 'docked' ? 'i-lucide-pin' : 'i-lucide-pin-off'"
                                :aria-label="effectiveSidebarMode === 'docked' ? '切换为浮层速览' : '固定停靠侧栏'"
                                data-shell="pin-nav"
                                @click="toggleSidebarPin"
                            />
                        </Tooltip>
                        <Tooltip text="收起侧栏 (⌘\)">
                            <IconButton
                                size="xs"
                                icon-class="i-lucide-panel-left-close"
                                aria-label="收起侧栏"
                                data-shell="collapse-nav"
                                @click="setSidebarMode('collapsed', true)"
                            />
                        </Tooltip>
                    </template>
                </PanelNav>
            </div>
            <SidebarResizer
                v-if="effectiveSidebarMode === 'docked'"
                :width="navWidth"
                :max="navWidthMax(viewportWidth)"
                :default-width="NAV_WIDTH_DEFAULT"
                @resize="navWidthChosen = $event"
                @commit="commitNavWidth"
                @dragging="navResizing = $event"
            />
        </aside>

        <!-- 3. 第三座主内容圆角纸面浮岛 + 唯一 44px 一体化岛头 -->
        <div
            class="nbdev-main-island"
            :class="{'nbdev-main-container': enableMainIslandContainer}"
            data-main-island="true"
            :inert="effectiveSidebarMode === 'overlay' || undefined"
        >
            <!-- 零双层顶栏：44px 一体化岛头 -->
            <header
                v-if="!canvasHeader"
                class="nbdev-island-header nbdev-main-container"
                data-island-header="true"
            >
                <div class="flex min-w-0 flex-1 items-center gap-1.5">
                    <IconButton
                        v-if="narrow"
                        size="sm"
                        icon-class="i-lucide-menu"
                        aria-label="打开导航"
                        data-shell="open-nav"
                        @click="drawerOpen = true"
                    />
                    <Tooltip v-else :text="navFolded ? '展开侧栏 (⌘\\)' : '收起侧栏 (⌘\\)'">
                        <IconButton
                            size="sm"
                            :variant="!navFolded ? 'accent' : 'default'"
                            icon-class="i-lucide-panel-left"
                            :aria-label="navFolded ? '展开侧栏' : '收起侧栏'"
                            :aria-expanded="!navFolded"
                            data-shell="toggle-nav"
                            @click="toggleSidebar(true)"
                        />
                    </Tooltip>

                    <!-- 路由上下文区：在 /swarm/:workId 内置多蜂群一步快速切换器 -->
                    <div class="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
                        <template v-if="activeSwarmHeader">
                            <a
                                :href="swarmsHubHref()"
                                class="shrink-0 rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[12.5px] text-[var(--text-muted)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]"
                                @click="followHeaderLink($event, swarmsHubHref())"
                            >蜂群</a>
                            <span class="shrink-0 text-[12px] text-[var(--text-muted)]" aria-hidden="true">/</span>

                            <Popover
                                v-model:open="swarmSwitcherOpen"
                                side="bottom"
                                align="start"
                                content-class="w-80 p-1.5"
                                label="快速切换活跃蜂群"
                            >
                                <template #trigger>
                                    <button
                                        type="button"
                                        class="nbdev-swarm-switcher-btn"
                                        data-swarm-switcher="true"
                                        aria-label="快速切换活跃蜂群"
                                    >
                                        <span class="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-[var(--accent-main)]">
                                            {{ activeSwarmHeader.workNumber }}
                                        </span>
                                        <span class="nbdev-island-crumb-title truncate font-semibold text-[var(--text-main)]">
                                            {{ activeSwarmHeader.title }}
                                        </span>
                                        <span class="i-lucide-chevron-down size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                    </button>
                                </template>

                                <div class="px-2 pt-1 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                                    快速切换活跃蜂群（{{ swarms.length }}）
                                </div>
                                <div class="nbdev-scroll-y flex max-h-72 flex-col gap-0.5">
                                    <button
                                        v-for="item in swarms"
                                        :key="item.workId"
                                        type="button"
                                        class="nbdev-switcher-item"
                                        :data-active="item.workId === activeSwarmHeader.workId"
                                        @click="switchSwarmTo(item.workId)"
                                    >
                                        <span
                                            class="mt-1.5 size-1.5 shrink-0 rounded-full"
                                            :class="
                                                formatSwarmPhase(item.lifecyclePhase, item.needsOwnerCount).tone === 'running'
                                                    ? 'bg-[var(--status-success)]'
                                                    : formatSwarmPhase(item.lifecyclePhase, item.needsOwnerCount).tone === 'warning'
                                                        ? 'bg-[var(--status-warning)]'
                                                        : 'bg-[var(--text-muted)]'
                                            "
                                            aria-hidden="true"
                                        />
                                        <span class="min-w-0 flex-1 text-left">
                                            <span class="flex items-center justify-between gap-2">
                                                <span class="truncate text-[12.5px] font-semibold text-[var(--text-main)]">
                                                    {{ item.workNumber }} · {{ item.title }}
                                                </span>
                                                <span
                                                    v-if="item.needsOwnerCount > 0"
                                                    class="shrink-0 text-[11px] font-semibold tabular-nums nbdev-warn"
                                                >{{ item.needsOwnerCount }} 待批</span>
                                                <span v-else class="shrink-0 text-[11px] text-[var(--text-muted)]">
                                                    {{ formatSwarmPhase(item.lifecyclePhase, item.needsOwnerCount).label }}
                                                </span>
                                            </span>
                                            <span class="mt-0.5 block truncate text-[11.5px] tabular-nums text-[var(--text-muted)]">
                                                {{ describeSwarmPosture(item) }}
                                            </span>
                                        </span>
                                    </button>
                                </div>
                                <div class="mt-1 border-t border-[var(--divider)] pt-1">
                                    <a
                                        :href="swarmsHubHref()"
                                        class="nbdev-switcher-item items-center text-[12px] font-medium text-[var(--accent-main)] no-underline"
                                        @click="swarmSwitcherOpen = false; followHeaderLink($event, swarmsHubHref())"
                                    >
                                        <span class="i-lucide-layout-grid size-3.5 shrink-0" aria-hidden="true" />
                                        打开蜂群中枢全景大厅
                                    </a>
                                </div>
                            </Popover>

                            <span
                                class="nbdev-status-chip nbdev-swarm-inline-only shrink-0"
                                :class="swarmChipToneClass(activeSwarmHeader.badge.tone)"
                            >
                                <span class="nbdev-status-dot" aria-hidden="true" />
                                {{ activeSwarmHeader.badge.label }}
                            </span>
                        </template>

                        <template v-else-if="route.name === 'home'">
                            <span class="font-semibold text-[var(--text-main)]">首页与收件箱</span>
                            <span class="hidden text-[12px] text-[var(--text-muted)] sm:inline" aria-hidden="true">/</span>
                            <span class="hidden truncate text-[12.5px] text-[var(--text-muted)] sm:inline">nbdev 工作区总览</span>
                        </template>

                        <template v-else-if="route.name === 'swarms'">
                            <a
                                href="/"
                                class="shrink-0 rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[12.5px] text-[var(--text-muted)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]"
                                @click="followHeaderLink($event, '/')"
                            >首页</a>
                            <span class="text-[12px] text-[var(--text-muted)]" aria-hidden="true">/</span>
                            <span class="font-semibold text-[var(--text-main)]">蜂群中枢</span>
                            <span v-if="runningSwarmCount > 0" class="nbdev-status-chip nbdev-chip-running ml-1">
                                <span class="nbdev-status-dot" aria-hidden="true" />
                                {{ runningSwarmCount }} 运行中
                            </span>
                        </template>

                        <template v-else-if="route.name === 'work' && navCurrent.workId">
                            <a
                                href="/"
                                class="shrink-0 rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[12.5px] text-[var(--text-muted)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]"
                                @click="followHeaderLink($event, '/')"
                            >工作树</a>
                            <span class="text-[12px] text-[var(--text-muted)]" aria-hidden="true">/</span>
                            <span class="shrink-0 font-mono text-[12.5px] font-semibold tabular-nums text-[var(--accent-main)]">
                                {{ workLabel(navCurrent.workId) }}
                            </span>
                            <span v-if="currentWork?.title" class="nbdev-island-crumb-title truncate font-semibold text-[var(--text-main)]">
                                {{ currentWork.title }}
                            </span>
                        </template>

                        <template v-else-if="route.name === 'task' && navCurrent.workId">
                            <a
                                :href="workHref(navCurrent.workId)"
                                class="shrink-0 font-mono text-[12.5px] font-medium text-[var(--text-muted)] no-underline hover:text-[var(--text-main)]"
                                @click="followHeaderLink($event, workHref(navCurrent.workId))"
                            >{{ workLabel(navCurrent.workId) }}</a>
                            <span class="text-[12px] text-[var(--text-muted)]" aria-hidden="true">/</span>
                            <span class="truncate font-semibold text-[var(--text-main)]">
                                {{ navCurrent.taskId ? taskLabel(navCurrent.taskId) : "Task" }}
                            </span>
                        </template>

                        <template v-else>
                            <a
                                href="/"
                                class="shrink-0 rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[12.5px] text-[var(--text-muted)] no-underline hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]"
                                @click="followHeaderLink($event, '/')"
                            >首页</a>
                            <span class="text-[12px] text-[var(--text-muted)]" aria-hidden="true">/</span>
                            <span class="truncate font-semibold text-[var(--text-main)]">
                                {{ route.meta.title ?? "nbdev" }}
                            </span>
                        </template>
                    </div>
                </div>

                <!-- 岛头右侧：上下文动作 + ⌘K 搜索触发器 + ShellStatus + 明暗三态切换 -->
                <div class="flex shrink-0 items-center gap-1.5">
                    <template v-if="activeSwarmHeader">
                        <Button
                            :as="RouterLink"
                            :to="workHref(activeSwarmHeader.workId)"
                            variant="ghost"
                            size="sm"
                            icon-class="i-lucide-folder-git-2"
                            class="nbdev-swarm-inline-only"
                            title="打开关联 Work 详情页"
                        >
                            Work 页
                        </Button>
                        <Tooltip
                            v-if="activeSwarmHeader.bridge"
                            :text="activeSwarmHeader.bridge.writeDisabledReason ?? '向当前蜂群新增需求切片'"
                            :disabled="activeSwarmHeader.bridge.canWrite"
                        >
                            <span class="inline-flex">
                                <Button
                                    variant="primary"
                                    size="sm"
                                    icon-class="i-lucide-plus"
                                    :disabled="!activeSwarmHeader.bridge.canWrite"
                                    data-swarm-header-inject="true"
                                    @click="activeSwarmHeader.bridge.onOpenInject()"
                                >
                                    新增需求
                                </Button>
                            </span>
                        </Tooltip>
                    </template>

                    <button
                        type="button"
                        class="nbdev-search-trigger"
                        aria-label="全局搜索与直达（⌘K 或 /）"
                        aria-keyshortcuts="/ Control+K Meta+K"
                        data-shell="search-trigger"
                        @click="openGlobalSearch()"
                    >
                        <span class="i-lucide-search size-3.5 shrink-0" aria-hidden="true" />
                        <span class="nbdev-header-search-text hidden sm:inline">搜 Work、蜂群、产物</span>
                        <kbd class="nbdev-kbd-hint hidden sm:inline">⌘K</kbd>
                    </button>

                    <ShellStatus
                        labeled
                        :lines="statusLines"
                        :notices="notices"
                        :attention="attention"
                        :lab-pool="labPool"
                        :lab-sleeping="labSleeping"
                        @navigate="navigateFromNav"
                        @sleep-lab="sleepLabPool"
                    />

                    <Tooltip :text="appearanceLabel">
                        <IconButton
                            size="sm"
                            :icon-class="appearance === 'dark' ? 'i-lucide-moon' : appearance === 'light' ? 'i-lucide-sun' : 'i-lucide-sun-moon'"
                            :aria-label="appearanceLabel"
                            data-shell="appearance-toggle"
                            @click="cycleAppearance"
                        />
                    </Tooltip>
                </div>
            </header>

            <!-- 页面滚动区：单页单滚动所有者 -->
            <main id="nbdev-main" ref="mainEl" tabindex="-1" class="relative min-h-0 flex-1" :class="route.meta.layout === 'fill' ? 'overflow-hidden' : 'nbdev-scroll-y'">
                <RouterView v-slot="{Component, route: viewRoute}">
                    <component :is="Component" :key="pageKey(viewRoute)" />
                </RouterView>
            </main>
        </div>
    </div>

    <!-- 窄屏（< 1024px）左侧抽屉导航 -->
    <Drawer v-model:open="drawerOpen" direction="left" title="面板导航" content-class="nbdev-drawer">
        <PanelNav
            :inset="false"
            in-drawer
            :works="overview.data.value?.works ?? null"
            :current="navCurrent"
            :expanded="navOpen"
            :counts="navCounts"
            :writable="navWritable"
            :arrange="navArrange"
            :swarms="swarms"
            @navigate="navigateFromNav"
            @toggle="toggleWork"
            @arrange="setNavArrange"
        />
    </Drawer>

    <!-- 挡页面：只看，全局搜索与快速直达命令面板 -->
    <ModalDialog
        v-model:open="searchModalOpen"
        title="全局搜索与快速直达"
        :show-header="false"
        :show-footer="false"
        :dirty="false"
        size="md"
        flush
    >
        <div class="flex flex-col" data-global-search-modal="true">
            <div class="flex items-center gap-2.5 border-b border-[var(--divider)] px-3.5 py-2.5">
                <span class="i-lucide-search size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <div class="min-w-0 flex-1">
                    <Input
                        v-model="modalQuery"
                        variant="bare"
                        size="md"
                        autofocus
                        clearable
                        placeholder="搜索 Work、蜂群、Task、产物、会话或文件…"
                        aria-label="全局搜索关键词"
                        @keydown="onModalInputKeydown"
                    />
                </div>
                <span v-if="modalSearching" class="i-lucide-loader-2 size-3.5 shrink-0 animate-spin text-[var(--text-muted)]" aria-label="搜索中" />
                <kbd class="nbdev-kbd-hint">ESC</kbd>
            </div>

            <div class="nbdev-scroll-y max-h-[360px] p-2">
                <p v-if="modalEntries.length === 0" class="px-3 py-6 text-center text-[13px] text-[var(--text-secondary)]">
                    没有匹配的 Work、蜂群或动作
                </p>
                <div v-else class="flex flex-col gap-0.5" role="listbox" aria-label="搜索与直达结果">
                    <button
                        v-for="(entry, idx) in modalEntries"
                        :key="entry.key"
                        type="button"
                        role="option"
                        :aria-selected="idx === modalSelectedIndex"
                        class="nbdev-cmd-item"
                        :data-active="idx === modalSelectedIndex"
                        :data-cmd-href="entry.href ?? undefined"
                        @mouseenter="modalSelectedIndex = idx"
                        @click="executeModalEntry(entry)"
                    >
                        <span :class="entry.icon" class="size-4 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block truncate text-[13px] font-medium text-[var(--text-main)]">{{ entry.label }}</span>
                            <span v-if="entry.sub" class="block truncate text-[11.5px] text-[var(--text-muted)]">{{ entry.sub }}</span>
                        </span>
                        <span class="shrink-0 text-[11px] text-[var(--text-muted)]">{{ entry.group }}</span>
                    </button>
                </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[11.5px] text-[var(--text-muted)]">
                <span>↑↓ 选择 · ⏎ 直达</span>
                <span>⌘\ 收放侧栏 · ⌘. 聚焦蜂群指挥条</span>
            </div>
        </div>
    </ModalDialog>
</template>

<style scoped>
.shell-scrim {
    background: color-mix(in srgb, var(--bg-main) 75%, transparent);
}

.nbdev-desk {
    display: flex;
    width: 100%;
    height: 100%;
    background: var(--bg-main);
    position: relative;
    overflow: hidden;
}
@media (min-width: 1024px) {
    .nbdev-desk {
        padding: 8px 8px 8px 0;
    }
}

/* 次浮岛槽位（固定停靠按用户宽度 / 0px 浮层速览 / 0px 收起） */
.nbdev-context-slot {
    flex: 0 0 0px;
    width: 0px;
    margin-right: 0px;
    position: relative;
    z-index: 25;
    transition:
        flex-basis var(--motion-layout) var(--ease-layout),
        width var(--motion-layout) var(--ease-layout),
        margin-right var(--motion-layout) var(--ease-layout);
}
.nbdev-context-slot[data-mode="docked"] {
    flex: 0 0 var(--nbdev-nav-width);
    width: var(--nbdev-nav-width);
    margin-right: 8px;
}

.nbdev-context-island {
    width: var(--nbdev-nav-width);
    height: 100%;
    background: var(--bg-sidebar);
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    border-radius: var(--radius-panel);
    box-shadow: var(--nbdev-subisland-shadow);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
    transform: translateX(-10px);
    transition:
        opacity var(--motion-move) var(--ease-layout),
        transform var(--motion-move) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-context-slot[data-mode="docked"] .nbdev-context-island {
    opacity: 1;
    pointer-events: auto;
    transform: translateX(0);
}
.nbdev-context-slot[data-mode="overlay"] .nbdev-context-island {
    position: absolute;
    top: 0;
    left: 0;
    bottom: 0;
    background: var(--bg-panel);
    box-shadow: var(--elevation-dialog);
    opacity: 1;
    pointer-events: auto;
    transform: translateX(0);
    z-index: 45;
}

/* 拖宽时宽度要跟手，过渡会让浮岛落后指针。 */
.nbdev-desk[data-resizing] {
    cursor: col-resize;
    user-select: none;
}
.nbdev-desk[data-resizing] .nbdev-context-slot,
.nbdev-desk[data-resizing] .nbdev-context-island {
    transition: none;
}

.nbdev-overlay-scrim {
    position: fixed;
    inset: 0;
    left: 52px;
    background: var(--overlay-bg);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
    z-index: 20;
}
.nbdev-overlay-scrim.is-open {
    opacity: 1;
    pointer-events: auto;
}

/* 主纸面浮岛 */
.nbdev-main-island {
    flex: 1 1 0%;
    min-width: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg-panel);
    overflow: hidden;
    position: relative;
}
@media (min-width: 1024px) {
    .nbdev-main-island {
        border: var(--border-w, 1px) solid var(--nbdev-island-border);
        border-radius: var(--radius-panel);
        box-shadow: var(--nbdev-island-shadow);
    }
}

/* 44px 一体化岛头 */
.nbdev-island-header {
    height: 44px;
    flex: 0 0 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 14px 0 10px;
    border-bottom: var(--border-w, 1px) solid var(--divider);
    background: var(--bg-panel);
    z-index: 15;
}

.nbdev-island-crumb-title {
    max-width: 42em;
}
@container nbdev-main (max-width: 1120px) {
    .nbdev-island-crumb-title {
        max-width: 32em;
    }
}
@container nbdev-main (max-width: 920px) {
    .nbdev-island-crumb-title {
        max-width: 22em;
    }
}
@container nbdev-main (max-width: 640px) {
    .nbdev-island-crumb-title {
        max-width: 12em;
    }
}

.nbdev-swarm-switcher-btn {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
    height: 28px;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    border: var(--border-w, 1px) solid transparent;
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: 13px;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.nbdev-swarm-switcher-btn:hover {
    background: var(--bg-hover);
    border-color: var(--nbdev-island-border);
}

.nbdev-switcher-item {
    display: flex;
    width: 100%;
    align-items: flex-start;
    gap: 8px;
    padding: 7px 9px;
    border: none;
    border-radius: var(--radius-button-md);
    background: transparent;
    color: var(--text-main);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-switcher-item:hover {
    background: var(--overlay-item-active);
}
.nbdev-switcher-item[data-active="true"] {
    background: var(--bg-panel);
    box-shadow: var(--nbdev-pill-shadow);
}

.nbdev-search-trigger {
    height: 28px;
    padding: 0 9px;
    border-radius: var(--radius-control);
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: var(--text-xs);
    display: inline-flex;
    align-items: center;
    gap: 7px;
    cursor: pointer;
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.nbdev-search-trigger:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nbdev-kbd-hint {
    font-family: var(--font-mono);
    font-size: 10.5px;
    padding: 1px 5px;
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--bg-panel);
    color: var(--text-muted);
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    line-height: 1.3;
}

.nbdev-cmd-item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: none;
    border-radius: var(--radius-button-md);
    background: transparent;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-cmd-item:hover,
.nbdev-cmd-item[data-active="true"] {
    background: var(--overlay-item-active);
}

@media (prefers-reduced-motion: reduce) {
    .nbdev-context-slot,
    .nbdev-context-island {
        transition: opacity var(--motion-fast) var(--ease-layout);
        transform: none !important;
    }
}
</style>
