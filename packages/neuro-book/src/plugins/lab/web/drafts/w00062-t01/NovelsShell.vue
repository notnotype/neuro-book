<script setup lang="ts">
/**
 * novels.neurobook.net 站点外壳可交互原型（w00062-t01 R2）。
 *
 * 三层外壳架构：
 * 1. 常规站点壳（home / categories / search / work-detail / author / me / studio / admin / not-found）：
 *    常驻全宽 NovelsShellHeader + 独立滚动内容区（内含方向性交叠过渡与同版式 Skeleton）+ 常驻 NovelsShellFooter + 可选移动端底部标签栏。
 *    在这些页之间跳转时顶栏、页脚与底栏不卸载、不动，只过渡内容区。
 * 2. 创作工作台壳（workbench）：紧凑顶栏 + 目录树 + 稿面占满剩余高度。
 * 3. 沉浸阅读器壳（reader）：无站点顶栏，桌面端 720px 正文列宽稿纸。
 *
 * 用户中心 /me 与管理页 /admin 复用 NovelsShellAccountLayout（对照 nb-site-web SiteShell.vue），一节一页，
 * 左导航与手机横滑标签保持静止，只过渡右侧单张分节卡片。
 * 所有跳转走统一 `navigate()` 函数，慢网时先横移进骨架，数据到达后原地淡入换成内容。
 */
import {
    Badge,
    Breadcrumb,
    Button,
    Dialog,
    EmptyState,
    Field,
    IconButton,
    Input,
    SegmentedControl,
    Select,
    Separator,
    Switch,
    Textarea,
    Tooltip,
} from "@notnotype/nb-ui/components";
import type {
    BreadcrumbItemData,
    DropdownMenuItemData,
    SegmentedControlOption,
    SelectOption,
} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {useLabAppearanceSync} from "./appearance";

import NovelsShellAccountLayout from "./NovelsShellAccountLayout.vue";
import NovelsShellBookCard from "./NovelsShellBookCard.vue";
import NovelsShellBottomTabs from "./NovelsShellBottomTabs.vue";
import NovelsShellBrandMark from "./NovelsShellBrandMark.vue";
import NovelsShellFooter from "./NovelsShellFooter.vue";
import NovelsShellHeader from "./NovelsShellHeader.vue";
import NovelsShellReader from "./NovelsShellReader.vue";
import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import NovelsShellSkeleton from "./NovelsShellSkeleton.vue";
import NovelsShellTransition from "./NovelsShellTransition.vue";
import NovelsShellUserMenu from "./NovelsShellUserMenu.vue";
import NovelsShellWorkbench from "./NovelsShellWorkbench.vue";
import {
    ADMIN_SECTIONS,
    formatWordCount,
    INITIAL_SHELF_IDS,
    ME_SECTIONS,
    MOBILE_TAB_ITEMS,
    ROUTE_DEPTH,
    SAMPLE_ADMIN_REPORTS,
    SAMPLE_ADMIN_REVIEWS,
    SAMPLE_AUTHORS,
    SAMPLE_CATEGORIES,
    SAMPLE_COMMENTS,
    SAMPLE_HISTORY,
    SAMPLE_USERS,
    SAMPLE_WORKS,
    serialStatusTone,
    SITE_FOOTER_LINKS,
    SITE_NAV_ITEMS,
    TOP_LEVEL_ORDER,
    visibilityTone,
    type ShellAppearance,
    type ShellLatencyMs,
    type ShellMobileNav,
    type ShellRole,
    type ShellRouteKind,
    type ShellTransitionDirection,
    type ShellTransitionMode,
    type ShellTransitionPhase,
} from "./samples";

interface RouteState {
    kind: ShellRouteKind;
    workId: string;
    chapterId: string;
    authorHandle: string;
    categoryId: string;
    searchTerm: string;
    meSection: string;
    adminSection: string;
    missingPath: string;
}

const props = withDefaults(
    defineProps<{
        /** 初始页面。 */
        initialRoute?: ShellRouteKind;
        /** 初始身份：guest 未登录 / user 普通用户 / admin 管理员。 */
        initialRole?: ShellRole;
        /** 移动端（<= 720px）导航形态。 */
        mobileNav?: ShellMobileNav;
        /** 页面切换动效模式。 */
        transition?: ShellTransitionMode;
        /** 动效时长倍率；仅慢放截帧场景传入（如 8）。 */
        motionScale?: number;
        /** 初始模拟网络延迟（ms）。 */
        initialLatencyMs?: ShellLatencyMs;
        /** 初始保持在慢网加载中途（用于 r1-loading 静态截图与评审）。 */
        initialLoading?: boolean;
        /** 初始抽屉是否展开（用于抽屉态检视）。 */
        initialDrawerOpen?: boolean;
        /** 初始作品 id。 */
        initialWorkId?: string;
        /** 初始用户中心分节 id。 */
        initialMeSection?: string;
        /** 初始管理页分节 id。 */
        initialAdminSection?: string;
        /** 初始分类 id。 */
        initialCategoryId?: string;
        /** 初始搜索词。 */
        initialSearchTerm?: string;
    }>(),
    {
        initialRoute: "home",
        initialRole: "admin",
        mobileNav: "tabs",
        transition: "fade",
        motionScale: 1,
        initialLatencyMs: 0,
        initialDrawerOpen: false,
        initialWorkId: "fog-harbor",
        initialMeSection: "profile",
        initialAdminSection: "reviews",
        initialCategoryId: "all",
        initialSearchTerm: "",
    },
);

const rootRef = useTemplateRef<HTMLElement>("rootRef");
const mainScrollRef = useTemplateRef<HTMLElement>("mainScrollRef");

// ---- 可切换外壳演示状态 ----

const activeMobileNav = ref<ShellMobileNav>(props.mobileNav);
const activeTransition = ref<ShellTransitionMode>(props.transition);
const latencyMs = ref<ShellLatencyMs>(props.initialLatencyMs);
const role = ref<ShellRole>(props.initialRole);
const {appearance, setAppearance} = useLabAppearanceSync(rootRef);
const drawerOpen = ref<boolean>(props.initialDrawerOpen);
const mainScrolled = ref(false);

watch(() => props.mobileNav, (val) => {
    activeMobileNav.value = val;
    if (val !== "drawer") drawerOpen.value = false;
});
watch(() => props.transition, (val) => {
    activeTransition.value = val;
});
watch(() => props.initialLatencyMs, (val) => {
    latencyMs.value = val;
});
watch(() => props.initialRole, (val) => {
    role.value = val;
});

const currentUser = computed(() => {
    if (role.value === "guest") return null;
    return SAMPLE_USERS[role.value];
});
const isAdmin = computed(() => role.value === "admin");

const motionRootStyle = computed<Record<string, string> | undefined>(() =>
    props.motionScale !== 1 ? {"--ns-motion-scale": String(props.motionScale)} : undefined,
);
// ---- 模拟路由、统一跳转与进度条/骨架调度 ----

const route = ref<RouteState>({
    kind: props.initialRoute,
    workId: props.initialWorkId,
    chapterId: "ch-1",
    authorHandle: "laomao",
    categoryId: props.initialCategoryId,
    searchTerm: props.initialSearchTerm,
    meSection: props.initialMeSection,
    adminSection: props.initialAdminSection,
    missingPath: "/works/unknown-404",
});

const searchDraft = ref<string>(props.initialSearchTerm);
const backStack = ref<RouteState[]>([]);
const navDirection = ref<ShellTransitionDirection>("forward");
const transitionPhase = ref<ShellTransitionPhase>("navigate");
const isLoading = ref<boolean>(props.initialLoading);
const loadingTarget = ref<ShellRouteKind>(props.initialRoute);
const sectionDirection = ref<ShellTransitionDirection>("forward");
const sectionPhase = ref<ShellTransitionPhase>("navigate");
const sectionLoading = ref<boolean>(false);
const pendingSectionId = ref<string>(
    props.initialRoute === "admin" ? props.initialAdminSection : props.initialMeSection,
);
const progressValue = ref<number>(props.initialLoading ? 64 : 0);
let navSeq = 0;
let finishTimer: ReturnType<typeof setTimeout> | undefined;
let progressTimer: ReturnType<typeof setTimeout> | undefined;
let hideProgressTimer: ReturnType<typeof setTimeout> | undefined;

function clearNavTimers(): void {
    if (finishTimer !== undefined) {
        clearTimeout(finishTimer);
        finishTimer = undefined;
    }
    if (progressTimer !== undefined) {
        clearTimeout(progressTimer);
        progressTimer = undefined;
    }
    if (hideProgressTimer !== undefined) {
        clearTimeout(hideProgressTimer);
        hideProgressTimer = undefined;
    }
}

onBeforeUnmount(() => {
    clearNavTimers();
});

const shellMode = computed<"site" | "workbench" | "reader">(() => {
    const activeKind = isLoading.value ? loadingTarget.value : route.value.kind;
    if (activeKind === "workbench") return "workbench";
    if (activeKind === "reader") return "reader";
    return "site";
});

function inferDirection(from: ShellRouteKind, to: ShellRouteKind, explicit?: ShellTransitionDirection): ShellTransitionDirection {
    if (explicit !== undefined) return explicit;
    const fromDepth = ROUTE_DEPTH[from];
    const toDepth = ROUTE_DEPTH[to];
    if (toDepth > fromDepth) return "forward";
    if (toDepth < fromDepth) return "back";
    const fromIdx = TOP_LEVEL_ORDER.indexOf(from);
    const toIdx = TOP_LEVEL_ORDER.indexOf(to);
    if (fromIdx >= 0 && toIdx >= 0 && toIdx < fromIdx) return "back";
    return "forward";
}

function inferSectionDirection(
    kind: "me" | "admin",
    fromId: string,
    toId: string,
    explicit?: ShellTransitionDirection,
): ShellTransitionDirection {
    if (explicit !== undefined) return explicit;
    const list = kind === "me" ? ME_SECTIONS : ADMIN_SECTIONS;
    const fromIdx = list.findIndex((item) => item.id === fromId);
    const toIdx = list.findIndex((item) => item.id === toId);
    if (fromIdx >= 0 && toIdx >= 0 && toIdx < fromIdx) return "back";
    return "forward";
}

function navigate(
    patch: Partial<RouteState> & {kind: ShellRouteKind},
    options: {direction?: ShellTransitionDirection; pushHistory?: boolean; forceDelay?: number} = {},
): void {
    drawerOpen.value = false;
    const current = route.value;
    const next: RouteState = {
        ...current,
        ...patch,
    };

    if (
        !isLoading.value &&
        next.kind === current.kind &&
        (next.kind === "me" || next.kind === "admin")
    ) {
        const hostKind = next.kind;
        const currentSec = sectionLoading.value
            ? pendingSectionId.value
            : hostKind === "me"
              ? current.meSection
              : current.adminSection;
        const targetSec = hostKind === "me" ? next.meSection : next.adminSection;
        if (targetSec === currentSec) return;

        if (options.pushHistory !== false && !sectionLoading.value) {
            backStack.value.push({...current});
            if (backStack.value.length > 20) backStack.value.shift();
        }

        sectionDirection.value = inferSectionDirection(hostKind, currentSec, targetSec, options.direction);
        const delay = options.forceDelay ?? latencyMs.value;
        const seq = ++navSeq;
        clearNavTimers();

        if (delay <= 0) {
            sectionPhase.value = "navigate";
            sectionLoading.value = false;
            pendingSectionId.value = targetSec;
            route.value = next;
            progressValue.value = 0;
            void nextTick(() => {
                if (mainScrollRef.value !== null) {
                    mainScrollRef.value.scrollTop = 0;
                    mainScrolled.value = false;
                }
            });
            return;
        }

        sectionPhase.value = "navigate";
        pendingSectionId.value = targetSec;
        sectionLoading.value = true;
        progressValue.value = 24;

        progressTimer = setTimeout(() => {
            if (seq !== navSeq) return;
            progressValue.value = delay >= 1000 ? 78 : 72;
        }, Math.min(260, Math.round(delay * 0.32)));

        finishTimer = setTimeout(() => {
            if (seq !== navSeq) return;
            sectionPhase.value = "resolve";
            route.value = next;
            sectionLoading.value = false;
            progressValue.value = 100;
            void nextTick(() => {
                if (mainScrollRef.value !== null) {
                    mainScrollRef.value.scrollTop = 0;
                    mainScrolled.value = false;
                }
            });
            hideProgressTimer = setTimeout(() => {
                if (seq !== navSeq) return;
                progressValue.value = 0;
            }, 200);
        }, delay);
        return;
    }

    if (
        !isLoading.value &&
        next.kind === current.kind &&
        next.workId === current.workId &&
        next.chapterId === current.chapterId &&
        next.authorHandle === current.authorHandle &&
        next.categoryId === current.categoryId &&
        next.searchTerm === current.searchTerm
    ) {
        return;
    }

    if (options.pushHistory !== false && !isLoading.value) {
        backStack.value.push({...current});
        if (backStack.value.length > 20) backStack.value.shift();
    }

    navDirection.value = inferDirection(current.kind, next.kind, options.direction);
    sectionLoading.value = false;
    if (next.kind === "me") pendingSectionId.value = next.meSection;
    else if (next.kind === "admin") pendingSectionId.value = next.adminSection;

    const delay = options.forceDelay ?? latencyMs.value;
    const seq = ++navSeq;
    clearNavTimers();

    if (delay <= 0) {
        transitionPhase.value = "navigate";
        isLoading.value = false;
        loadingTarget.value = next.kind;
        route.value = next;
        progressValue.value = 0;
        void nextTick(() => {
            if (mainScrollRef.value !== null) {
                mainScrollRef.value.scrollTop = 0;
                mainScrolled.value = false;
            }
        });
        return;
    }

    transitionPhase.value = "navigate";
    loadingTarget.value = next.kind;
    isLoading.value = true;
    progressValue.value = 24;

    progressTimer = setTimeout(() => {
        if (seq !== navSeq) return;
        progressValue.value = delay >= 1000 ? 78 : 72;
    }, Math.min(260, Math.round(delay * 0.32)));

    finishTimer = setTimeout(() => {
        if (seq !== navSeq) return;
        transitionPhase.value = "resolve";
        route.value = next;
        progressValue.value = 100;
        isLoading.value = false;
        void nextTick(() => {
            if (mainScrollRef.value !== null) {
                mainScrollRef.value.scrollTop = 0;
                mainScrolled.value = false;
            }
        });
        hideProgressTimer = setTimeout(() => {
            if (seq !== navSeq) return;
            progressValue.value = 0;
        }, 200);
    }, delay);
}

function goBack(fallback: Partial<RouteState> & {kind: ShellRouteKind}): void {
    const prev = backStack.value.pop();
    if (prev !== undefined) {
        navigate(prev, {direction: "back", pushHistory: false});
        return;
    }
    navigate(fallback, {direction: "back", pushHistory: false});
}

// ---- 未登录守卫与登录引导 Dialog ----

const loginDialogOpen = ref(false);
const pendingAction = ref<(() => void) | null>(null);
const loginIntentText = ref("");

function requireSignedIn(intent: string, action: () => void): void {
    if (role.value !== "guest") {
        action();
        return;
    }
    loginIntentText.value = intent;
    pendingAction.value = action;
    drawerOpen.value = false;
    loginDialogOpen.value = true;
}

function openLoginDialog(): void {
    loginIntentText.value = "";
    pendingAction.value = null;
    drawerOpen.value = false;
    loginDialogOpen.value = true;
}

function completeLogin(targetRole: "user" | "admin"): void {
    role.value = targetRole;
    loginDialogOpen.value = false;
    const action = pendingAction.value;
    pendingAction.value = null;
    loginIntentText.value = "";
    if (action !== null) {
        action();
    }
}

function signOut(): void {
    drawerOpen.value = false;
    role.value = "guest";
    if (route.value.kind === "me" || route.value.kind === "studio" || route.value.kind === "workbench" || route.value.kind === "admin") {
        navigate({kind: "home"}, {direction: "back"});
    }
}

// ---- 业务交互与占位数据 ----

const shelfIds = ref<string[]>([...INITIAL_SHELF_IDS]);
const reviewItems = ref([...SAMPLE_ADMIN_REVIEWS]);
const readingFont = ref<string>("serif");
const readingWidth = ref<string>("standard");
const showParagraphComments = ref<boolean>(true);
const authorBio = ref<string>(SAMPLE_USERS.admin.bio);
const authorNotice = ref<string>("每周三、周六晚八点更新。");
const settingsStatus = ref<string>("");
const footerNotice = ref<string>("");

const activeWork = computed(() => SAMPLE_WORKS.find((w) => w.id === route.value.workId) ?? SAMPLE_WORKS[0]!);
const activeAuthor = computed(() => SAMPLE_AUTHORS.find((a) => a.handle === route.value.authorHandle) ?? SAMPLE_AUTHORS[0]!);
const publicWorks = computed(() => SAMPLE_WORKS.filter((w) => w.visibility === "public"));
const studioWorks = computed(() => SAMPLE_WORKS.filter((w) => w.authorHandle === "laomao"));

const categoryWorks = computed(() => {
    if (route.value.categoryId === "all") return publicWorks.value;
    return publicWorks.value.filter((w) => w.categoryId === route.value.categoryId);
});

const categoriesWithCounts = computed(() =>
    SAMPLE_CATEGORIES.map((cat) => ({
        ...cat,
        count:
            cat.id === "all"
                ? publicWorks.value.length
                : publicWorks.value.filter((w) => w.categoryId === cat.id).length,
    })),
);

const searchWorks = computed(() => {
    const q = route.value.searchTerm.trim().toLowerCase();
    if (q === "") return publicWorks.value;
    return publicWorks.value.filter(
        (w) =>
            w.title.toLowerCase().includes(q) ||
            w.authorName.toLowerCase().includes(q) ||
            w.categoryLabel.toLowerCase().includes(q) ||
            w.summary.toLowerCase().includes(q),
    );
});

const authorWorks = computed(() => publicWorks.value.filter((w) => w.authorHandle === activeAuthor.value.handle));
const shelfWorks = computed(() => SAMPLE_WORKS.filter((w) => shelfIds.value.includes(w.id)));

function isOnShelf(workId: string): boolean {
    return shelfIds.value.includes(workId);
}

function toggleShelf(workId: string): void {
    requireSignedIn("加入书架", () => {
        if (shelfIds.value.includes(workId)) {
            shelfIds.value = shelfIds.value.filter((id) => id !== workId);
        } else {
            shelfIds.value = [...shelfIds.value, workId];
        }
    });
}

function approveReview(id: string): void {
    reviewItems.value = reviewItems.value.filter((item) => item.id !== id);
}

function saveSettings(): void {
    settingsStatus.value = "已保存";
}

function handleSearchSubmit(value: string): void {
    searchDraft.value = value;
    navigate({kind: "search", searchTerm: value.trim()});
}

function handleHeaderNav(id: string): void {
    if (id === "home") navigate({kind: "home"});
    else if (id === "categories") navigate({kind: "categories"});
}

function openShelf(): void {
    requireSignedIn("查看书架", () => {
        navigate({kind: "me", meSection: "shelf"});
    });
}

function openStudio(): void {
    requireSignedIn("进入创作中心", () => {
        navigate({kind: "studio"});
    });
}

function openMe(section = "profile"): void {
    requireSignedIn("进入用户中心", () => {
        navigate({kind: "me", meSection: section});
    });
}

function openAdmin(section = "reviews"): void {
    if (!isAdmin.value) return;
    navigate({kind: "admin", adminSection: section});
}

function handleMobileTab(id: string): void {
    if (id === "home") navigate({kind: "home"});
    else if (id === "categories") navigate({kind: "categories"});
    else if (id === "shelf") openShelf();
    else if (id === "me") openMe("profile");
}

function handleUserMenuSelect(id: string): void {
    if (id === "me") openMe("profile");
    else if (id === "history") openMe("history");
    else if (id === "studio") openStudio();
    else if (id === "admin") openAdmin("reviews");
    else if (id === "sign-out") signOut();
}

function handleFooterLink(id: string): void {
    if (id === "account-center") {
        footerNotice.value = "account.neurobook.net";
    } else if (id === "terms" || id === "privacy") {
        navigate({kind: "not-found", missingPath: `/${id}`});
    }
}

const activeHeaderNavId = computed(() => {
    const kind = isLoading.value ? loadingTarget.value : route.value.kind;
    if (kind === "home") return "home";
    if (kind === "categories") return "categories";
    return "";
});

const activeMeSectionId = computed(() =>
    sectionLoading.value && route.value.kind === "me" ? pendingSectionId.value : route.value.meSection,
);

const activeAdminSectionId = computed(() =>
    sectionLoading.value && route.value.kind === "admin" ? pendingSectionId.value : route.value.adminSection,
);

const mePaneKey = computed(() =>
    sectionLoading.value && route.value.kind === "me" ? `loading:${pendingSectionId.value}` : route.value.meSection,
);

const adminPaneKey = computed(() =>
    sectionLoading.value && route.value.kind === "admin" ? `loading:${pendingSectionId.value}` : route.value.adminSection,
);

const headerLoading = computed(() => isLoading.value || sectionLoading.value);

const activeMobileTabId = computed(() => {
    const kind = isLoading.value ? loadingTarget.value : route.value.kind;
    if (kind === "home") return "home";
    if (kind === "categories") return "categories";
    if (kind === "me") return activeMeSectionId.value === "shelf" ? "shelf" : "me";
    return "";
});

const userMenuItems = computed<DropdownMenuItemData[]>(() => {
    const list: DropdownMenuItemData[] = [
        {id: "me", label: "用户中心", iconClass: "i-lucide-user-round"},
        {id: "history", label: "阅读历史", iconClass: "i-lucide-history"},
        {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
    ];
    if (isAdmin.value) {
        list.push({id: "admin", label: "管理", iconClass: "i-lucide-shield"});
    }
    return list;
});

const userMenuFooterItems: DropdownMenuItemData[] = [
    {id: "sign-out", label: "退出", iconClass: "i-lucide-log-out", tone: "danger"},
];

function selectMeSection(id: string): void {
    navigate({kind: "me", meSection: id});
}

function selectAdminSection(id: string): void {
    navigate({kind: "admin", adminSection: id});
}
const contentViewKey = computed(() => {
    if (isLoading.value) return `loading:${loadingTarget.value}`;
    const r = route.value;
    if (r.kind === "work-detail") return `work:${r.workId}`;
    if (r.kind === "author") return `author:${r.authorHandle}`;
    if (r.kind === "search") return "search";
    if (r.kind === "categories") return "categories";
    return r.kind;
});

const detailBreadcrumbs = computed<BreadcrumbItemData[]>(() => [
    {label: "首页", href: "#home"},
    {label: activeWork.value.categoryLabel, href: `#cat-${activeWork.value.categoryId}`},
    {label: activeWork.value.title, current: true},
]);

function onDetailCrumbClick(item: BreadcrumbItemData, event: MouseEvent): void {
    event.preventDefault();
    if (item.href === "#home") {
        navigate({kind: "home"}, {direction: "back"});
    } else if (item.href?.startsWith("#cat-")) {
        navigate({kind: "categories", categoryId: item.href.slice(5)}, {direction: "back"});
    }
}

function onMainScroll(): void {
    mainScrolled.value = (mainScrollRef.value?.scrollTop ?? 0) > 4;
}

const latencyOptions: SegmentedControlOption[] = [
    {value: 0, label: "0ms"},
    {value: 400, label: "400ms"},
    {value: 1500, label: "1500ms"},
];

const appearanceOptions: SegmentedControlOption[] = [
    {value: "light", label: "浅色"},
    {value: "dark", label: "深色"},
    {value: "system", label: "系统"},
];

const fontOptions: SelectOption[] = [
    {value: "serif", label: "宋体"},
    {value: "sans", label: "黑体"},
];

const widthOptions: SegmentedControlOption[] = [
    {value: "compact", label: "680px"},
    {value: "standard", label: "720px"},
    {value: "wide", label: "760px"},
];

const adminSectionsLive = computed(() =>
    ADMIN_SECTIONS.map((sec) => ({
        id: sec.id,
        label: sec.label,
        iconClass: sec.iconClass,
        dot: sec.id === "reviews" ? reviewItems.value.length > 0 : false,
    })),
);

const meSectionsLive = computed(() =>
    ME_SECTIONS.map((sec) => ({
        id: sec.id,
        label: sec.label,
        iconClass: sec.iconClass,
    })),
);

const currentPathLabel = computed(() => {
    const r = route.value;
    if (r.kind === "home") return "/";
    if (r.kind === "categories") return r.categoryId === "all" ? "/categories" : `/categories/${r.categoryId}`;
    if (r.kind === "search") return r.searchTerm ? `/search?q=${r.searchTerm}` : "/search";
    if (r.kind === "work-detail") return `/works/${r.workId}`;
    if (r.kind === "author") return `/authors/${r.authorHandle}`;
    if (r.kind === "me") return `/me/${r.meSection}`;
    if (r.kind === "studio") return "/studio";
    if (r.kind === "workbench") return `/studio/${r.workId}`;
    if (r.kind === "admin") return `/admin/${r.adminSection}`;
    if (r.kind === "reader") return `/works/${r.workId}/${r.chapterId}`;
    return r.missingPath;
});

function setLatency(value: string | number | boolean | null): void {
    if (value === 0 || value === 400 || value === 1500) {
        latencyMs.value = value;
    }
}

function setAppearanceFromSegment(value: string | number | boolean | null): void {
    if (value === "light" || value === "dark" || value === "system") {
        setAppearance(value);
    }
}

function setReadingWidth(value: string | number | boolean | null): void {
    if (typeof value === "string") {
        readingWidth.value = value;
        settingsStatus.value = "";
    }
}

defineExpose({
    activeMobileNav,
    activeTransition,
    latencyMs,
    role,
    route,
    isLoading,
    currentPathLabel,
    navigate,
    goBack,
    setAppearance,
});
</script>

<template>
    <div
        ref="rootRef"
        class="ns-shell-root"
        :style="motionRootStyle"
        :data-shell-mode="shellMode"
        :data-shell-route="route.kind"
        :data-shell-path="currentPathLabel"
        :data-shell-mobile-nav="activeMobileNav"
        :data-shell-transition="activeTransition"
        :data-shell-role="role"
        :data-shell-loading="headerLoading ? 'true' : 'false'"
        :data-shell-motion-scale="props.motionScale"
    >
        <NovelsShellTransition :mode="activeTransition" :direction="navDirection" fill>
            <!-- 1. 创作工作台壳 -->
            <div v-if="shellMode === 'workbench'" key="mode-workbench" class="ns-mode-frame" data-shell-layer="workbench">
                <NovelsShellTransition mode="fade" phase="resolve" fill>
                    <div v-if="isLoading" key="wb-loading" class="ns-mode-inner">
                        <NovelsShellSkeleton route="workbench" />
                    </div>
                    <div v-else key="wb-ready" class="ns-mode-inner">
                        <NovelsShellWorkbench
                            :work="activeWork"
                            @back="goBack({kind: 'studio'})"
                        />
                    </div>
                </NovelsShellTransition>
            </div>

            <!-- 2. 沉浸阅读器壳 -->
            <div v-else-if="shellMode === 'reader'" key="mode-reader" class="ns-mode-frame" data-shell-layer="reader">
                <NovelsShellTransition mode="fade" phase="resolve" fill>
                    <div v-if="isLoading" key="rd-loading" class="ns-mode-inner">
                        <NovelsShellSkeleton route="reader" />
                    </div>
                    <div v-else key="rd-ready" class="ns-mode-inner">
                        <NovelsShellReader
                            :work="activeWork"
                            :chapter-id="route.chapterId"
                            @back="goBack({kind: 'work-detail', workId: activeWork.id})"
                            @select-chapter="navigate({kind: 'reader', workId: activeWork.id, chapterId: $event}, {pushHistory: false})"
                        />
                    </div>
                </NovelsShellTransition>
            </div>
            <!-- 3. 常规站点壳（顶栏与页脚常驻，只过渡内容区） -->
            <div v-else key="mode-site" class="ns-site-frame" data-shell-layer="site">
                <NovelsShellHeader
                    brand-title="NeuroBook"
                    brand-sub="小说"
                    brand-aria-label="NeuroBook 小说首页"
                    :nav-items="SITE_NAV_ITEMS"
                    :active-nav-id="activeHeaderNavId"
                    :search-query="searchDraft"
                    search-placeholder="搜索书名、作者或分类"
                    :mobile-nav="activeMobileNav"
                    :drawer-open="drawerOpen"
                    drawer-title="NeuroBook 小说"
                    :loading="headerLoading"
                    :progress="progressValue"
                    :scrolled="mainScrolled"
                    @brand-click="navigate({kind: 'home'})"
                    @navigate="handleHeaderNav"
                    @update:search-query="searchDraft = $event"
                    @search-submit="handleSearchSubmit"
                    @update:drawer-open="drawerOpen = $event"
                >
                    <template #brand-mark>
                        <NovelsShellBrandMark decorative />
                    </template>

                    <template #actions>
                        <Tooltip text="书架" side="bottom">
                            <IconButton
                                icon-class="i-lucide-bookmark"
                                size="md"
                                :variant="route.kind === 'me' && route.meSection === 'shelf' ? 'accent' : 'default'"
                                aria-label="书架"
                                data-shell-action="header-shelf"
                                @click="openShelf"
                            />
                        </Tooltip>
                        <Button
                            :variant="route.kind === 'studio' ? 'secondary' : 'subtle'"
                            size="md"
                            icon-class="i-lucide-pen-line"
                            data-shell-action="header-write"
                            @click="openStudio"
                        >
                            写作
                        </Button>
                    </template>

                    <template #user>
                        <NovelsShellUserMenu
                            :user="currentUser"
                            :items="userMenuItems"
                            :footer-items="userMenuFooterItems"
                            :appearance="appearance"
                            trigger-tag="header-user"
                            @select="handleUserMenuSelect"
                            @update:appearance="setAppearance"
                            @login="openLoginDialog"
                        />
                    </template>

                    <template #drawer-header>
                        <div class="ns-drawer-brand select-none">
                            <NovelsShellBrandMark decorative />
                            <span class="ns-drawer-brand__name">NeuroBook</span>
                            <span class="ns-drawer-brand__sep" aria-hidden="true">/</span>
                            <span class="ns-drawer-brand__sub">小说</span>
                        </div>
                    </template>

                    <template #drawer-body>
                        <div class="ns-drawer-content select-none" data-shell-drawer-body>
                            <div class="ns-drawer-group">
                                <Button
                                    v-for="item in SITE_NAV_ITEMS"
                                    :key="item.id"
                                    :variant="activeHeaderNavId === item.id ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    :icon-class="item.iconClass ?? ''"
                                    :data-shell-drawer-nav="item.id"
                                    @click="handleHeaderNav(item.id)"
                                >
                                    {{ item.label }}
                                </Button>
                                <Button
                                    :variant="route.kind === 'me' && route.meSection === 'shelf' ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    icon-class="i-lucide-bookmark"
                                    data-shell-drawer-nav="shelf"
                                    @click="openShelf"
                                >
                                    书架
                                </Button>
                            </div>

                            <Button
                                variant="primary"
                                size="md"
                                block
                                icon-class="i-lucide-pen-line"
                                data-shell-drawer-nav="write"
                                @click="openStudio"
                            >
                                写作
                            </Button>

                            <Separator />

                            <div v-if="currentUser !== null" class="ns-drawer-group">
                                <div class="ns-drawer-user">
                                    <span class="ns-drawer-avatar" aria-hidden="true">{{ currentUser.initial }}</span>
                                    <div class="ns-drawer-user__text">
                                        <span class="ns-drawer-user__name">{{ currentUser.displayName }}</span>
                                        <span class="ns-drawer-user__handle">@{{ currentUser.username }}</span>
                                    </div>
                                </div>
                                <Button
                                    :variant="route.kind === 'me' && route.meSection !== 'shelf' && route.meSection !== 'history' ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    icon-class="i-lucide-user-round"
                                    data-shell-drawer-nav="me"
                                    @click="openMe('profile')"
                                >
                                    用户中心
                                </Button>
                                <Button
                                    :variant="route.kind === 'me' && route.meSection === 'history' ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    icon-class="i-lucide-history"
                                    data-shell-drawer-nav="history"
                                    @click="openMe('history')"
                                >
                                    阅读历史
                                </Button>
                                <Button
                                    :variant="route.kind === 'studio' ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    icon-class="i-lucide-folder-pen"
                                    data-shell-drawer-nav="studio"
                                    @click="openStudio"
                                >
                                    创作中心
                                </Button>
                                <Button
                                    v-if="isAdmin"
                                    :variant="route.kind === 'admin' ? 'secondary' : 'ghost'"
                                    size="md"
                                    block
                                    class="ns-drawer-btn"
                                    icon-class="i-lucide-shield"
                                    data-shell-drawer-nav="admin"
                                    @click="openAdmin('reviews')"
                                >
                                    管理
                                </Button>
                            </div>
                            <div v-else class="ns-drawer-group">
                                <Button
                                    variant="secondary"
                                    size="md"
                                    block
                                    icon-class="i-lucide-log-in"
                                    data-shell-drawer-nav="login"
                                    @click="openLoginDialog"
                                >
                                    登录
                                </Button>
                            </div>

                            <Separator />

                            <div class="ns-drawer-appearance">
                                <span class="ns-drawer-label">外观</span>
                                <SegmentedControl
                                    :model-value="appearance"
                                    :options="appearanceOptions"
                                    size="xs"
                                    variant="raised"
                                    full-width
                                    aria-label="外观"
                                    @update:model-value="setAppearanceFromSegment"
                                />
                            </div>
                        </div>
                    </template>

                    <template v-if="currentUser !== null" #drawer-footer>
                        <Button
                            variant="ghost"
                            size="md"
                            block
                            class="ns-drawer-btn ns-drawer-signout"
                            icon-class="i-lucide-log-out"
                            data-shell-drawer-nav="sign-out"
                            @click="signOut"
                        >
                            退出
                        </Button>
                    </template>
                </NovelsShellHeader>

                <div
                    ref="mainScrollRef"
                    class="ns-site-scroll"
                    data-shell-scroll
                    @scroll="onMainScroll"
                >
                    <main class="ns-site-main">
                        <NovelsShellTransition
                            :mode="activeTransition"
                            :direction="navDirection"
                            :phase="transitionPhase"
                        >
                            <!-- 加载骨架 -->
                            <div v-if="isLoading" :key="contentViewKey" class="ns-route-pane" data-shell-page="loading">
                                <NovelsShellSkeleton :route="loadingTarget" />
                            </div>

                            <!-- 首页 -->
                            <div v-else-if="route.kind === 'home'" key="home" class="ns-route-pane" data-shell-page="home">
                                <div class="ns-page">
                                    <div class="ns-page__head select-none">
                                        <h1 class="ns-page__title">公开书库</h1>
                                        <span class="ns-page__count tabular-nums">{{ publicWorks.length }} 部作品</span>
                                    </div>
                                    <div class="ns-card-grid">
                                        <NovelsShellBookCard
                                            v-for="work in publicWorks"
                                            :key="work.id"
                                            :work="work"
                                            @open-work="navigate({kind: 'work-detail', workId: $event})"
                                            @open-author="navigate({kind: 'author', authorHandle: $event})"
                                        />
                                    </div>
                                </div>
                            </div>

                            <!-- 分类 -->
                            <div v-else-if="route.kind === 'categories'" :key="contentViewKey" class="ns-route-pane" data-shell-page="categories">
                                <div class="ns-page">
                                    <div class="ns-page__head select-none">
                                        <h1 class="ns-page__title">分类</h1>
                                        <span class="ns-page__count tabular-nums">{{ categoryWorks.length }} 部作品</span>
                                    </div>
                                    <div class="ns-chip-row select-none" role="group" aria-label="作品分类">
                                        <Button
                                            v-for="cat in categoriesWithCounts"
                                            :key="cat.id"
                                            :variant="route.categoryId === cat.id ? 'primary' : 'secondary'"
                                            size="sm"
                                            :aria-pressed="route.categoryId === cat.id"
                                            :data-shell-category="cat.id"
                                            @click="navigate({kind: 'categories', categoryId: cat.id}, {pushHistory: false})"
                                        >
                                            <span>{{ cat.label }}</span>
                                            <span class="ns-chip-count tabular-nums">{{ cat.count }}</span>
                                        </Button>
                                    </div>
                                    <div v-if="categoryWorks.length > 0" class="ns-card-grid">
                                        <NovelsShellBookCard
                                            v-for="work in categoryWorks"
                                            :key="work.id"
                                            :work="work"
                                            @open-work="navigate({kind: 'work-detail', workId: $event})"
                                            @open-author="navigate({kind: 'author', authorHandle: $event})"
                                        />
                                    </div>
                                    <EmptyState v-else icon-class="i-lucide-book-open" title="该分类暂无公开作品">
                                        <template #action>
                                            <Button variant="secondary" @click="navigate({kind: 'categories', categoryId: 'all'})">
                                                查看全部
                                            </Button>
                                        </template>
                                    </EmptyState>
                                </div>
                            </div>

                            <!-- 搜索结果 -->
                            <div v-else-if="route.kind === 'search'" :key="contentViewKey" class="ns-route-pane" data-shell-page="search">
                                <div class="ns-page">
                                    <div class="ns-page__head select-none">
                                        <h1 class="ns-page__title">
                                            {{ route.searchTerm ? `“${route.searchTerm}”` : "全部作品" }}
                                        </h1>
                                        <div class="ns-page__head-right">
                                            <span class="ns-page__count tabular-nums">{{ searchWorks.length }} 条结果</span>
                                            <Button
                                                v-if="route.searchTerm"
                                                variant="ghost"
                                                size="sm"
                                                data-shell-action="clear-search"
                                                @click="handleSearchSubmit('')"
                                            >
                                                清除筛选
                                            </Button>
                                        </div>
                                    </div>
                                    <div v-if="searchWorks.length > 0" class="ns-card-grid">
                                        <NovelsShellBookCard
                                            v-for="work in searchWorks"
                                            :key="work.id"
                                            :work="work"
                                            @open-work="navigate({kind: 'work-detail', workId: $event})"
                                            @open-author="navigate({kind: 'author', authorHandle: $event})"
                                        />
                                    </div>
                                    <EmptyState v-else icon-class="i-lucide-search-x" title="没有匹配的作品">
                                        <template #action>
                                            <Button variant="secondary" @click="handleSearchSubmit('')">
                                                清除筛选
                                            </Button>
                                        </template>
                                    </EmptyState>
                                </div>
                            </div>

                            <!-- 作品详情 -->
                            <div v-else-if="route.kind === 'work-detail'" :key="contentViewKey" class="ns-route-pane" data-shell-page="work-detail">
                                <div class="ns-page">
                                    <Breadcrumb :items="detailBreadcrumbs" @click="onDetailCrumbClick" />

                                    <section class="ns-panel ns-detail-hero">
                                        <div class="ns-detail-cover select-none" aria-hidden="true">
                                            <span class="ns-detail-cover__title">{{ activeWork.title }}</span>
                                            <span class="ns-detail-cover__rule" />
                                            <span class="ns-detail-cover__author">{{ activeWork.authorName }}</span>
                                        </div>

                                        <div class="ns-detail-info">
                                            <div class="ns-detail-title-row">
                                                <h1 class="ns-detail-title">{{ activeWork.title }}</h1>
                                                <Badge :tone="serialStatusTone(activeWork.serialStatus)" variant="soft" size="sm" dot>
                                                    {{ activeWork.serialLabel }}
                                                </Badge>
                                            </div>
                                            <div class="ns-detail-meta">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    class="ns-detail-author"
                                                    icon-class="i-lucide-user-round"
                                                    :data-shell-author-link="activeWork.authorHandle"
                                                    @click="navigate({kind: 'author', authorHandle: activeWork.authorHandle})"
                                                >
                                                    {{ activeWork.authorName }}
                                                </Button>
                                                <Badge tone="neutral" variant="outline" size="sm">{{ activeWork.categoryLabel }}</Badge>
                                                <Badge tone="neutral" variant="soft" size="sm">{{ activeWork.aiLabel }}</Badge>
                                                <span class="ns-detail-stat tabular-nums">
                                                    {{ formatWordCount(activeWork.words) }} · {{ activeWork.chapterCount }} 章
                                                </span>
                                            </div>
                                            <p class="ns-detail-summary select-text">{{ activeWork.summary }}</p>
                                            <div class="ns-detail-actions select-none">
                                                <Button
                                                    variant="primary"
                                                    size="md"
                                                    icon-class="i-lucide-book-open"
                                                    data-shell-action="start-reading"
                                                    @click="navigate({kind: 'reader', workId: activeWork.id, chapterId: activeWork.chapters[0]?.id ?? 'ch-1'})"
                                                >
                                                    开始阅读
                                                </Button>
                                                <Button
                                                    variant="secondary"
                                                    size="md"
                                                    :icon-class="isOnShelf(activeWork.id) ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark-plus'"
                                                    data-shell-action="toggle-shelf"
                                                    @click="toggleShelf(activeWork.id)"
                                                >
                                                    {{ isOnShelf(activeWork.id) ? "已在书架" : "加入书架" }}
                                                </Button>
                                            </div>
                                        </div>
                                    </section>

                                    <section class="ns-panel">
                                        <div class="ns-panel__head select-none">
                                            <h2 class="ns-panel__title">目录</h2>
                                            <span class="ns-panel__meta tabular-nums">{{ activeWork.chapters.length }} 章</span>
                                        </div>
                                        <div class="ns-row-list">
                                            <template v-for="(ch, index) in activeWork.chapters" :key="ch.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-chapter-row">
                                                    <Button
                                                        variant="ghost"
                                                        size="md"
                                                        class="ns-chapter-row__btn"
                                                        :data-shell-chapter="ch.id"
                                                        @click="navigate({kind: 'reader', workId: activeWork.id, chapterId: ch.id})"
                                                    >
                                                        <span class="ns-chapter-row__title">{{ ch.title }}</span>
                                                    </Button>
                                                    <span class="ns-chapter-row__words tabular-nums">{{ formatWordCount(ch.words) }}</span>
                                                    <span class="ns-chapter-row__date tabular-nums">{{ ch.updatedAt }}</span>
                                                </div>
                                            </template>
                                        </div>
                                    </section>
                                </div>
                            </div>

                            <!-- 作者主页 -->
                            <div v-else-if="route.kind === 'author'" :key="contentViewKey" class="ns-route-pane" data-shell-page="author">
                                <div class="ns-page">
                                    <section class="ns-panel ns-author-head">
                                        <span class="ns-author-avatar select-none" aria-hidden="true">{{ activeAuthor.initial }}</span>
                                        <div class="ns-author-info">
                                            <div class="ns-author-title-row">
                                                <h1 class="ns-detail-title">{{ activeAuthor.name }}</h1>
                                                <span class="ns-author-handle">@{{ activeAuthor.handle }}</span>
                                            </div>
                                            <p class="ns-author-bio select-text">{{ activeAuthor.bio }}</p>
                                            <div class="ns-author-stats tabular-nums">
                                                <span>{{ authorWorks.length }} 部公开作品</span>
                                                <span>{{ formatWordCount(activeAuthor.totalWords) }}</span>
                                                <span>加入于 {{ activeAuthor.joinedAt }}</span>
                                            </div>
                                        </div>
                                    </section>
                                    <div class="ns-card-grid">
                                        <NovelsShellBookCard
                                            v-for="work in authorWorks"
                                            :key="work.id"
                                            :work="work"
                                            @open-work="navigate({kind: 'work-detail', workId: $event})"
                                            @open-author="navigate({kind: 'author', authorHandle: $event})"
                                        />
                                    </div>
                                </div>
                            </div>

                            <!-- 用户中心 /me（216px 左分节导航 + 右侧单节卡片，对照账号站 SiteShell） -->
                            <div v-else-if="route.kind === 'me'" key="me" class="ns-route-pane" data-shell-page="me">
                                <NovelsShellAccountLayout
                                    :sections="meSectionsLive"
                                    :active-section-id="activeMeSectionId"
                                    nav-aria-label="用户中心分节"
                                    content-width="narrow"
                                    scroll-mode="outer"
                                    href-prefix="/me"
                                    :transition="activeTransition"
                                    :transition-direction="sectionDirection"
                                    :transition-phase="sectionPhase"
                                    :pane-key="mePaneKey"
                                    @update:active-section-id="selectMeSection"
                                >
                                    <NovelsShellSkeleton v-if="sectionLoading" route="me" section-only />

                                    <NovelsShellSectionCard v-else-if="route.meSection === 'profile'" id="profile" title="账号资料">
                                        <dl class="ns-profile-rows">
                                            <div class="ns-profile-rows__item">
                                                <dt class="ns-profile-rows__label">头像</dt>
                                                <dd class="ns-profile-rows__value ns-profile-rows__value--avatar">
                                                    <span class="ns-profile-rows__avatar select-none" aria-hidden="true">
                                                        {{ currentUser?.initial ?? "访" }}
                                                    </span>
                                                    <Badge v-if="isAdmin" tone="accent" variant="soft" size="sm">管理员</Badge>
                                                </dd>
                                            </div>
                                            <div class="ns-profile-rows__item">
                                                <dt class="ns-profile-rows__label">显示名</dt>
                                                <dd class="ns-profile-rows__value select-text">{{ currentUser?.displayName }}</dd>
                                            </div>
                                            <div class="ns-profile-rows__item">
                                                <dt class="ns-profile-rows__label">用户名</dt>
                                                <dd class="ns-profile-rows__value ns-profile-rows__value--mono select-text">{{ currentUser?.username }}</dd>
                                            </div>
                                            <div class="ns-profile-rows__item">
                                                <dt class="ns-profile-rows__label">签名</dt>
                                                <dd
                                                    class="ns-profile-rows__value select-text"
                                                    :class="{'ns-profile-rows__value--empty': !currentUser?.bio}"
                                                >
                                                    {{ currentUser?.bio || "未填写" }}
                                                </dd>
                                            </div>
                                        </dl>
                                        <template #actions>
                                            <a
                                                href="https://account.neurobook.net/account/profile"
                                                target="_blank"
                                                rel="noreferrer"
                                                class="ns-ext-link nb-ui-focus-ring"
                                                data-shell-action="edit-account-center"
                                            >
                                                <span>在账号中心编辑</span>
                                                <span class="i-lucide-arrow-up-right ns-ext-link__icon" aria-hidden="true" />
                                            </a>
                                        </template>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else-if="route.meSection === 'shelf'" id="shelf" title="书架">
                                        <template #header-extra>
                                            <span class="ns-panel__meta tabular-nums">{{ shelfWorks.length }} 本</span>
                                        </template>
                                        <div v-if="shelfWorks.length > 0" class="ns-row-list">
                                            <template v-for="(work, index) in shelfWorks" :key="work.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--shelf">
                                                    <div class="ns-list-row__main">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            class="ns-list-row__title-btn"
                                                            :data-shell-shelf-work="work.id"
                                                            @click="navigate({kind: 'work-detail', workId: work.id})"
                                                        >
                                                            {{ work.title }}
                                                        </Button>
                                                        <span class="ns-list-row__sub">{{ work.authorName }}</span>
                                                    </div>
                                                    <Badge :tone="serialStatusTone(work.serialStatus)" variant="soft" size="sm">
                                                        {{ work.serialLabel }}
                                                    </Badge>
                                                    <span class="ns-list-row__meta tabular-nums">{{ work.updatedAt }}</span>
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        @click="navigate({kind: 'reader', workId: work.id, chapterId: work.chapters[0]?.id ?? 'ch-1'})"
                                                    >
                                                        阅读
                                                    </Button>
                                                </div>
                                            </template>
                                        </div>
                                        <EmptyState v-else icon-class="i-lucide-bookmark" title="书架为空">
                                            <template #action>
                                                <Button variant="secondary" @click="navigate({kind: 'home'})">
                                                    浏览书库
                                                </Button>
                                            </template>
                                        </EmptyState>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else-if="route.meSection === 'history'" id="history" title="阅读历史">
                                        <div class="ns-row-list">
                                            <template v-for="(item, index) in SAMPLE_HISTORY" :key="item.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--history">
                                                    <div class="ns-list-row__main">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            class="ns-list-row__title-btn"
                                                            @click="navigate({kind: 'work-detail', workId: item.workId})"
                                                        >
                                                            {{ item.workTitle }}
                                                        </Button>
                                                        <span class="ns-list-row__sub">{{ item.chapterTitle }}</span>
                                                    </div>
                                                    <span class="ns-list-row__meta tabular-nums">{{ item.progress }}%</span>
                                                    <span class="ns-list-row__meta tabular-nums">{{ item.readAt }}</span>
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        @click="navigate({kind: 'reader', workId: item.workId, chapterId: item.chapterId})"
                                                    >
                                                        继续阅读
                                                    </Button>
                                                </div>
                                            </template>
                                        </div>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else-if="route.meSection === 'comments'" id="comments" title="我的评论">
                                        <div class="ns-row-list">
                                            <template v-for="(item, index) in SAMPLE_COMMENTS" :key="item.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-comment-row">
                                                    <div class="ns-comment-row__head">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            class="ns-list-row__title-btn"
                                                            @click="navigate({kind: 'work-detail', workId: item.workId})"
                                                        >
                                                            {{ item.workTitle }}
                                                        </Button>
                                                        <span class="ns-list-row__sub">{{ item.chapterTitle }}</span>
                                                        <span class="ns-comment-row__date tabular-nums">{{ item.createdAt }}</span>
                                                    </div>
                                                    <p class="ns-comment-row__body select-text">{{ item.excerpt }}</p>
                                                </div>
                                            </template>
                                        </div>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard
                                        v-else
                                        id="settings"
                                        title="小说站设置"
                                        :status-text="settingsStatus"
                                        status-tone="success"
                                    >
                                        <div class="ns-form-grid">
                                            <Field label="正文字体">
                                                <Select
                                                    v-model="readingFont"
                                                    :options="fontOptions"
                                                    @update:model-value="settingsStatus = ''"
                                                />
                                            </Field>
                                            <Field label="正文列宽" group>
                                                <SegmentedControl
                                                    :model-value="readingWidth"
                                                    :options="widthOptions"
                                                    size="sm"
                                                    full-width
                                                    @update:model-value="setReadingWidth"
                                                />
                                            </Field>
                                            <div class="ns-form-grid__wide ns-switch-row">
                                                <label class="ns-switch-label" for="ns-pref-comments">显示段评</label>
                                                <Switch
                                                    id="ns-pref-comments"
                                                    v-model="showParagraphComments"
                                                    aria-label="显示段评"
                                                    @update:model-value="settingsStatus = ''"
                                                />
                                            </div>
                                            <div class="ns-form-grid__wide">
                                                <Separator />
                                            </div>
                                            <Field class="ns-form-grid__wide" label="作者主页简介">
                                                <Textarea
                                                    v-model="authorBio"
                                                    :rows="2"
                                                    autosize
                                                    :max-rows="4"
                                                    @update:model-value="settingsStatus = ''"
                                                />
                                            </Field>
                                            <Field class="ns-form-grid__wide" label="更新公告">
                                                <Input
                                                    v-model="authorNotice"
                                                    @update:model-value="settingsStatus = ''"
                                                />
                                            </Field>
                                        </div>
                                        <template #actions>
                                            <Button variant="primary" size="md" data-shell-action="save-settings" @click="saveSettings">
                                                保存
                                            </Button>
                                        </template>
                                    </NovelsShellSectionCard>
                                </NovelsShellAccountLayout>
                            </div>

                            <!-- 创作中心作品列表（站点顶栏常驻） -->
                            <div v-else-if="route.kind === 'studio'" key="studio" class="ns-route-pane" data-shell-page="studio">
                                <div class="ns-page">
                                    <div class="ns-page__head select-none">
                                        <h1 class="ns-page__title">创作中心</h1>
                                        <Button
                                            variant="primary"
                                            size="md"
                                            icon-class="i-lucide-plus"
                                            data-shell-action="studio-new-work"
                                            @click="navigate({kind: 'workbench', workId: 'winter-tram'})"
                                        >
                                            新建作品
                                        </Button>
                                    </div>
                                    <section class="ns-panel">
                                        <div class="ns-row-list">
                                            <template v-for="(work, index) in studioWorks" :key="work.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--studio">
                                                    <div class="ns-list-row__main">
                                                        <span class="ns-studio-title">{{ work.title }}</span>
                                                        <span class="ns-list-row__sub tabular-nums">
                                                            {{ formatWordCount(work.words) }} · {{ work.chapterCount }} 章
                                                        </span>
                                                    </div>
                                                    <Badge :tone="visibilityTone(work.visibility)" variant="soft" size="sm" dot>
                                                        {{ work.visibilityLabel }}
                                                    </Badge>
                                                    <span class="ns-list-row__meta tabular-nums">{{ work.updatedAt }}</span>
                                                    <div class="ns-studio-actions">
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            icon-class="i-lucide-pen-line"
                                                            :data-shell-studio-work="work.id"
                                                            @click="navigate({kind: 'workbench', workId: work.id})"
                                                        >
                                                            进入工作台
                                                        </Button>
                                                    </div>
                                                </div>
                                            </template>
                                        </div>
                                    </section>
                                </div>
                            </div>

                            <!-- 管理页 /admin（共用左导航 + 右单节卡片布局） -->
                            <div v-else-if="route.kind === 'admin'" key="admin" class="ns-route-pane" data-shell-page="admin">
                                <NovelsShellAccountLayout
                                    :sections="adminSectionsLive"
                                    :active-section-id="activeAdminSectionId"
                                    nav-aria-label="管理分节"
                                    content-width="wide"
                                    scroll-mode="outer"
                                    href-prefix="/admin"
                                    :transition="activeTransition"
                                    :transition-direction="sectionDirection"
                                    :transition-phase="sectionPhase"
                                    :pane-key="adminPaneKey"
                                    @update:active-section-id="selectAdminSection"
                                >
                                    <NovelsShellSkeleton v-if="sectionLoading" route="admin" section-only />

                                    <NovelsShellSectionCard v-else-if="route.adminSection === 'reviews'" id="reviews" title="待审队列">
                                        <template #header-extra>
                                            <Badge :tone="reviewItems.length > 0 ? 'warning' : 'success'" variant="soft" size="sm">
                                                {{ reviewItems.length }} 项
                                            </Badge>
                                        </template>
                                        <div v-if="reviewItems.length > 0" class="ns-row-list">
                                            <template v-for="(item, index) in reviewItems" :key="item.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--admin">
                                                    <div class="ns-list-row__main">
                                                        <span class="ns-studio-title">{{ item.workTitle }}</span>
                                                        <span class="ns-list-row__sub">{{ item.authorName }} · {{ item.typeLabel }}</span>
                                                    </div>
                                                    <Badge :tone="item.statusTone" variant="soft" size="sm" dot>
                                                        {{ item.statusLabel }}
                                                    </Badge>
                                                    <span class="ns-list-row__meta tabular-nums">{{ item.submittedAt }}</span>
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        :data-shell-admin-approve="item.id"
                                                        @click="approveReview(item.id)"
                                                    >
                                                        通过
                                                    </Button>
                                                </div>
                                            </template>
                                        </div>
                                        <EmptyState v-else icon-class="i-lucide-check-circle-2" title="待审队列已清空" />
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else-if="route.adminSection === 'reports'" id="reports" title="举报处理">
                                        <div class="ns-row-list">
                                            <template v-for="(item, index) in SAMPLE_ADMIN_REPORTS" :key="item.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--admin">
                                                    <div class="ns-list-row__main">
                                                        <span class="ns-studio-title">{{ item.workTitle }}</span>
                                                        <span class="ns-list-row__sub">{{ item.typeLabel }}</span>
                                                    </div>
                                                    <Badge :tone="item.statusTone" variant="soft" size="sm" dot>
                                                        {{ item.statusLabel }}
                                                    </Badge>
                                                    <span class="ns-list-row__meta tabular-nums">{{ item.submittedAt }}</span>
                                                    <Button variant="secondary" size="sm">查看</Button>
                                                </div>
                                            </template>
                                        </div>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else-if="route.adminSection === 'works'" id="works" title="公开作品">
                                        <div class="ns-row-list">
                                            <template v-for="(work, index) in publicWorks" :key="work.id">
                                                <Separator v-if="index > 0" />
                                                <div class="ns-list-row ns-list-row--admin">
                                                    <div class="ns-list-row__main">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            class="ns-list-row__title-btn"
                                                            @click="navigate({kind: 'work-detail', workId: work.id})"
                                                        >
                                                            {{ work.title }}
                                                        </Button>
                                                        <span class="ns-list-row__sub">{{ work.authorName }} · {{ work.categoryLabel }}</span>
                                                    </div>
                                                    <Badge :tone="serialStatusTone(work.serialStatus)" variant="soft" size="sm">
                                                        {{ work.serialLabel }}
                                                    </Badge>
                                                    <span class="ns-list-row__meta tabular-nums">{{ formatWordCount(work.words) }}</span>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        @click="navigate({kind: 'work-detail', workId: work.id})"
                                                    >
                                                        打开
                                                    </Button>
                                                </div>
                                            </template>
                                        </div>
                                    </NovelsShellSectionCard>

                                    <NovelsShellSectionCard v-else id="overview" title="站点概览">
                                        <div class="ns-stat-grid tabular-nums">
                                            <div class="ns-stat-cell">
                                                <span class="ns-stat-cell__label">公开作品</span>
                                                <span class="ns-stat-cell__value">{{ publicWorks.length }}</span>
                                            </div>
                                            <div class="ns-stat-cell">
                                                <span class="ns-stat-cell__label">活跃作者</span>
                                                <span class="ns-stat-cell__value">{{ SAMPLE_AUTHORS.length }}</span>
                                            </div>
                                            <div class="ns-stat-cell">
                                                <span class="ns-stat-cell__label">待审条目</span>
                                                <span class="ns-stat-cell__value">{{ reviewItems.length }}</span>
                                            </div>
                                            <div class="ns-stat-cell">
                                                <span class="ns-stat-cell__label">待处理举报</span>
                                                <span class="ns-stat-cell__value">{{ SAMPLE_ADMIN_REPORTS.length }}</span>
                                            </div>
                                        </div>
                                    </NovelsShellSectionCard>
                                </NovelsShellAccountLayout>
                            </div>

                            <!-- 404 占位（站点顶栏常驻） -->
                            <div v-else key="not-found" class="ns-route-pane ns-route-pane--center" data-shell-page="not-found">
                                <EmptyState
                                    icon-class="i-lucide-file-question"
                                    title="页面不存在"
                                    :description="route.missingPath"
                                >
                                    <template #action>
                                        <Button
                                            variant="primary"
                                            size="md"
                                            data-shell-action="not-found-home"
                                            @click="navigate({kind: 'home'}, {direction: 'back'})"
                                        >
                                            返回首页
                                        </Button>
                                    </template>
                                </EmptyState>
                            </div>
                        </NovelsShellTransition>
                    </main>

                    <NovelsShellFooter
                        brand-label="NeuroBook 小说"
                        :links="SITE_FOOTER_LINKS"
                        @link-click="handleFooterLink"
                    >
                        <template #extra>
                            <div class="ns-latency-control">
                                <span v-if="footerNotice" class="ns-footer-notice" role="status">{{ footerNotice }}</span>
                                <span class="ns-latency-label">延迟</span>
                                <SegmentedControl
                                    :model-value="latencyMs"
                                    :options="latencyOptions"
                                    size="xs"
                                    variant="raised"
                                    aria-label="模拟网络延迟"
                                    data-shell-latency
                                    @update:model-value="setLatency"
                                />
                            </div>
                        </template>
                    </NovelsShellFooter>
                </div>

                <NovelsShellBottomTabs
                    v-if="activeMobileNav === 'tabs'"
                    :items="MOBILE_TAB_ITEMS"
                    :active-id="activeMobileTabId"
                    @select="handleMobileTab"
                />
            </div>
        </NovelsShellTransition>

        <!-- 登录引导对话框（复用 nb-ui Dialog） -->
        <Dialog
            :open="loginDialogOpen"
            size="sm"
            title="登录 NeuroBook"
            :show-footer="false"
            data-shell-login-dialog
            @update:open="loginDialogOpen = $event"
        >
            <div class="ns-login-body">
                <p v-if="loginIntentText" class="ns-login-intent">登录后继续{{ loginIntentText }}。</p>
                <div class="ns-login-actions">
                    <Button
                        variant="primary"
                        size="md"
                        block
                        data-shell-action="login-as-admin"
                        @click="completeLogin('admin')"
                    >
                        以管理员身份登录（老猫）
                    </Button>
                    <Button
                        variant="secondary"
                        size="md"
                        block
                        data-shell-action="login-as-user"
                        @click="completeLogin('user')"
                    >
                        以普通用户登录（林汐写字）
                    </Button>
                    <Button
                        variant="ghost"
                        size="md"
                        block
                        data-shell-action="login-cancel"
                        @click="loginDialogOpen = false"
                    >
                        取消
                    </Button>
                </div>
            </div>
        </Dialog>
    </div>
</template>

<style scoped>
.ns-shell-root {
    container-name: ns-shell;
    container-type: inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.ns-mode-frame,
.ns-site-frame,
.ns-mode-inner {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
    width: 100%;
}

.ns-site-scroll {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-gutter: stable;
    scroll-padding-top: var(--space-7);
}

.ns-site-main {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
}

.ns-route-pane {
    display: flex;
    flex-direction: column;
    flex: 1 0 auto;
    min-width: 0;
}

.ns-route-pane--center {
    align-items: center;
    justify-content: center;
    padding: var(--space-8) var(--space-6);
}

/* ---- 常规页面与面板布局 ---- */

.ns-page {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    width: 100%;
    max-width: 1120px;
    margin-inline: auto;
    padding: var(--space-7) var(--space-7) 48px;
}

.ns-page__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    min-height: var(--control-h-md);
}

.ns-page__head-right {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.ns-page__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-page__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
}

.ns-chip-count {
    opacity: 0.72;
    font-size: var(--text-2xs);
}

.ns-card-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-6);
}

.ns-panel {
    padding: 20px 24px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-bottom: var(--space-5);
}

.ns-panel__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
}

.ns-panel__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* ---- 作品详情与作者主页 ---- */

.ns-detail-hero {
    display: grid;
    grid-template-columns: 128px minmax(0, 1fr);
    gap: var(--space-7);
}

.ns-detail-cover {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 128px;
    height: 192px;
    padding: var(--space-5);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    font-family: var(--font-display);
}

.ns-detail-cover__title {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-detail-cover__rule {
    width: 24px;
    height: var(--border-w);
    background-color: var(--border-strong);
}

.ns-detail-cover__author {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
}

.ns-detail-info {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
}

.ns-detail-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
}

.ns-detail-title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-detail-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.ns-detail-author {
    margin-left: calc(var(--space-2) * -1);
    padding-inline: var(--space-2);
}

.ns-detail-stat {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-detail-summary {
    margin: 0;
    max-width: 38em;
    color: var(--text-secondary);
    line-height: var(--leading-ui);
}

.ns-detail-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
    margin-top: auto;
    padding-top: var(--space-2);
}

.ns-author-head {
    display: flex;
    align-items: center;
    gap: var(--space-6);
}

.ns-author-avatar,
.ns-profile-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

.ns-author-info {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
}

.ns-author-title-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-4);
}

.ns-author-handle {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-author-bio {
    margin: 0;
    color: var(--text-secondary);
}

.ns-author-stats {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* ---- 共用列表行与同列轨道 ---- */

.ns-row-list {
    display: flex;
    flex-direction: column;
}

.ns-chapter-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 82px 92px;
    align-items: center;
    gap: var(--space-4);
    min-height: 46px;
}

.ns-chapter-row__btn {
    justify-content: flex-start;
    padding-inline: var(--space-2);
    margin-left: calc(var(--space-2) * -1);
    min-width: 0;
}

.ns-chapter-row__title {
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-chapter-row__words,
.ns-chapter-row__date {
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
    white-space: nowrap;
}

.ns-list-row {
    display: grid;
    align-items: center;
    gap: var(--space-4);
    min-height: 52px;
    padding-block: var(--space-2);
}

.ns-list-row--shelf {
    grid-template-columns: minmax(0, 1fr) 72px 86px 64px;
}

.ns-list-row--history {
    grid-template-columns: minmax(0, 1fr) 48px 86px 84px;
}

.ns-list-row--studio {
    grid-template-columns: minmax(0, 1fr) 98px 92px 116px;
}

.ns-list-row--admin {
    grid-template-columns: minmax(0, 1fr) 78px 84px 68px;
}

.ns-list-row--shelf > :nth-child(2),
.ns-list-row--studio > :nth-child(2),
.ns-list-row--admin > :nth-child(2) {
    justify-self: start;
}

.ns-list-row__main {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
}

.ns-list-row__title-btn {
    max-width: 100%;
    padding-inline: var(--space-2);
    margin-left: calc(var(--space-2) * -1);
    height: auto;
    min-height: 24px;
}

.ns-studio-title {
    max-width: 100%;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-list-row__sub {
    max-width: 100%;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-list-row__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
    white-space: nowrap;
}

.ns-studio-actions {
    display: flex;
    justify-content: flex-end;
}

.ns-comment-row {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-block: var(--space-4);
}

.ns-comment-row__head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.ns-comment-row__date {
    margin-left: auto;
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-comment-row__body {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

/* ---- 用户中心表单与管理概览 ---- */

.ns-profile-rows {
    margin: 0;
    padding: 0;
}

.ns-profile-rows__item {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: center;
    gap: 16px;
    min-height: 48px;
    padding: 10px 0;
}

.ns-profile-rows__item + .ns-profile-rows__item {
    border-top: var(--border-w) solid var(--border-color);
}

.ns-profile-rows__label {
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.ns-profile-rows__value {
    margin: 0;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.ns-profile-rows__value--avatar {
    display: flex;
    align-items: center;
    gap: 10px;
}

.ns-profile-rows__avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1;
}

.ns-profile-rows__value--mono {
    font-family: var(--font-mono);
}

.ns-profile-rows__value--empty {
    color: var(--text-muted);
}

.ns-form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 16px;
}

.ns-form-grid__wide {
    grid-column: 1 / -1;
}

@container (max-width: 480px) {
    .ns-profile-rows__item {
        grid-template-columns: minmax(0, 1fr);
        gap: 4px;
    }

    .ns-form-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

.ns-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--control-h-md);
}

.ns-switch-label {
    color: var(--text-main);
    font-size: var(--text-sm);
    cursor: pointer;
}

.ns-ext-link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-h-md);
    color: var(--accent-text);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-decoration: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-ext-link:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.ns-ext-link__icon {
    width: 14px;
    height: 14px;
}

.ns-stat-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-5);
}

.ns-stat-cell {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-5);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
}

.ns-stat-cell__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-stat-cell__value {
    color: var(--text-main);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

/* ---- 抽屉内容 ---- */

.ns-drawer-brand {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-main);
}

.ns-drawer-brand__name {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
}

.ns-drawer-brand__sep {
    color: var(--border-strong);
}

.ns-drawer-brand__sub {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.ns-drawer-content {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.ns-drawer-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.ns-drawer-btn {
    justify-content: flex-start;
    gap: var(--space-4);
}

.ns-drawer-signout {
    color: var(--status-danger);
}

.ns-drawer-user {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
}

.ns-drawer-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.ns-drawer-user__text {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.ns-drawer-user__name {
    color: var(--text-main);
    font-weight: var(--weight-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-drawer-user__handle {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-drawer-appearance {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.ns-drawer-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* ---- 页脚延迟控件 ---- */

.ns-latency-control {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.ns-latency-label,
.ns-footer-notice {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* ---- 登录对话框 ---- */

.ns-login-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.ns-login-intent {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.ns-login-actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}


/* ---- 容器响应式 ---- */

@container ns-shell (max-width: 860px) {
    .ns-card-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

@container ns-shell (max-width: 720px) {
    .ns-page {
        padding: var(--space-5) var(--space-6) var(--space-8);
    }

    .ns-panel {
        padding: var(--space-6);
    }

    .ns-detail-hero {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-5);
    }

    .ns-detail-cover {
        width: 96px;
        height: 144px;
    }

    .ns-chapter-row {
        grid-template-columns: minmax(0, 1fr) 74px;
    }

    .ns-chapter-row__date {
        display: none;
    }

    .ns-list-row--shelf,
    .ns-list-row--history,
    .ns-list-row--studio,
    .ns-list-row--admin {
        grid-template-columns: minmax(0, 1fr) auto;
    }

    .ns-list-row__meta {
        display: none;
    }

    .ns-list-row--shelf > :nth-child(2),
    .ns-list-row--studio > :nth-child(2),
    .ns-list-row--admin > :nth-child(2) {
        display: none;
    }

    .ns-form-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-stat-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
