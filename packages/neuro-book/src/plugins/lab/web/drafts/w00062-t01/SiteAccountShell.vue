<script setup lang="ts">
/**
 * 账号站 account.neurobook.net 两种外壳对比原型（w00062-t01 r4）。
 * - `layout="sidebar"`：232px 全高独立层级侧栏（`--bg-sidebar` + `--divider` 右线）+ 固定 48px 间距紧邻的内容列（不居中悬空）；
 * - `layout="header"`：1160px 居中站点顶栏（无搜索与一级导航）+ 208px 左导航 + 48px 固定间距紧邻的内容列；
 * - 与小说站用户中心共享同一套字号层级（24px 宋体 500 卡外页标题、16px 宋体 500 组标题、14px 无衬线正文与控件、12px 辅助）、
 *   零等宽字体、定宽行轨道、ghost 行尾操作与默认 `crossfade` 淡入淡出过渡。
 */
import {Badge, Button, Input, Progress, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SegmentedControlOption} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {useLabAppearanceSync} from "./appearance";
import NovelsShellAccountLayout from "./NovelsShellAccountLayout.vue";
import NovelsShellBrandMark from "./NovelsShellBrandMark.vue";
import NovelsShellHeader from "./NovelsShellHeader.vue";
import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import NovelsShellSkeleton from "./NovelsShellSkeleton.vue";
import NovelsShellUserMenu from "./NovelsShellUserMenu.vue";
import {
    ACCOUNT_ADMIN_SECTIONS,
    ACCOUNT_SECTION_ORDER,
    ACCOUNT_SHELL_SECTIONS,
    ACCOUNT_SHELL_USERS,
    SAMPLE_ACCOUNT_APPS,
    SAMPLE_ACCOUNT_INVITES,
    SAMPLE_ACCOUNT_SECURITY_ROWS,
    SAMPLE_ACCOUNT_SESSIONS,
    SAMPLE_ADMIN_PLACEHOLDER_ROWS,
    SAMPLE_DASHBOARD_CLIENTS,
    SAMPLE_DASHBOARD_FIGURES,
    SAMPLE_DASHBOARD_SERIES,
    type AccountShellLayout,
    type AccountShellSectionId,
    type SampleAccountSession,
    type ShellLatencyMs,
    type ShellSectionGroup,
    type ShellTransitionDirection,
    type ShellTransitionMode,
    type ShellTransitionPhase,
} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 外壳形态：sidebar 全高侧栏 / header 顶栏 + 左分节导航。 */
        layout?: AccountShellLayout;
        /** 初始身份：user 普通用户 / admin 管理员。 */
        initialRole?: "user" | "admin";
        /** 初始分节 id。 */
        initialSection?: AccountShellSectionId;
        /** 分节切换动效模式。 */
        transition?: ShellTransitionMode;
        /** 初始模拟网络延迟（ms）。 */
        initialLatencyMs?: ShellLatencyMs;
        /** 动效时长倍率。 */
        motionScale?: number;
        /** 是否展示待补邮箱提醒点。 */
        emailPending?: boolean;
    }>(),
    {
        layout: "sidebar",
        initialRole: "user",
        initialSection: "profile",
        transition: "fade-through",
        initialLatencyMs: 0,
        motionScale: 1,
        emailPending: false,
    },
);

const rootRef = useTemplateRef<HTMLElement>("rootRef");
const {appearance, setAppearance} = useLabAppearanceSync(rootRef);

const activeLayout = ref<AccountShellLayout>(props.layout);
const activeTransition = ref<ShellTransitionMode>(props.transition);
const latencyMs = ref<ShellLatencyMs>(props.initialLatencyMs);
const role = ref<"user" | "admin">(props.initialRole);
const isNarrow = ref(false);

watch(() => props.layout, (val) => {
    activeLayout.value = val;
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

let resizeObserver: ResizeObserver | null = null;
onMounted(() => {
    const el = rootRef.value;
    if (el === null || typeof ResizeObserver === "undefined") return;
    isNarrow.value = el.clientWidth <= 720;
    resizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? el.clientWidth;
        isNarrow.value = width <= 720;
    });
    resizeObserver.observe(el);
});

const isAdmin = computed(() => role.value === "admin");
const currentUser = computed(() => ACCOUNT_SHELL_USERS[role.value]);

const motionRootStyle = computed<Record<string, string> | undefined>(() =>
    props.motionScale !== 1 ? {"--ns-motion-scale": String(props.motionScale)} : undefined,
);

// ---- 分节导航与方向性切换 ----

const activeSection = ref<AccountShellSectionId>(
    props.initialRole !== "admin" && props.initialSection.startsWith("admin-")
        ? "profile"
        : props.initialSection,
);
const pendingSection = ref<AccountShellSectionId>(activeSection.value);
const isLoading = ref(false);
const progressValue = ref(0);
const sectionDirection = ref<ShellTransitionDirection>("forward");
const sectionPhase = ref<ShellTransitionPhase>("navigate");

let navSeq = 0;
let progressTimer: ReturnType<typeof setTimeout> | undefined;
let finishTimer: ReturnType<typeof setTimeout> | undefined;
let hideProgressTimer: ReturnType<typeof setTimeout> | undefined;

function clearTimers(): void {
    if (progressTimer !== undefined) {
        clearTimeout(progressTimer);
        progressTimer = undefined;
    }
    if (finishTimer !== undefined) {
        clearTimeout(finishTimer);
        finishTimer = undefined;
    }
    if (hideProgressTimer !== undefined) {
        clearTimeout(hideProgressTimer);
        hideProgressTimer = undefined;
    }
}

onBeforeUnmount(() => {
    clearTimers();
    resizeObserver?.disconnect();
    resizeObserver = null;
});

watch(role, (nextRole) => {
    if (nextRole !== "admin" && (activeSection.value.startsWith("admin-") || pendingSection.value.startsWith("admin-"))) {
        selectSection("profile");
    }
    resetProfileDraft();
});

function isAccountSectionId(id: string): id is AccountShellSectionId {
    return (ACCOUNT_SECTION_ORDER as readonly string[]).includes(id);
}

function selectSection(rawId: string): void {
    if (!isAccountSectionId(rawId)) return;
    if (!isAdmin.value && rawId.startsWith("admin-")) return;
    const currentId = isLoading.value ? pendingSection.value : activeSection.value;
    if (rawId === currentId) return;

    const fromIdx = ACCOUNT_SECTION_ORDER.indexOf(currentId);
    const toIdx = ACCOUNT_SECTION_ORDER.indexOf(rawId);
    sectionDirection.value = toIdx < fromIdx ? "back" : "forward";

    const delay = latencyMs.value;
    const seq = ++navSeq;
    clearTimers();

    if (delay <= 0) {
        sectionPhase.value = "navigate";
        isLoading.value = false;
        pendingSection.value = rawId;
        activeSection.value = rawId;
        progressValue.value = 0;
        return;
    }

    sectionPhase.value = "navigate";
    pendingSection.value = rawId;
    isLoading.value = true;
    progressValue.value = 24;

    progressTimer = setTimeout(() => {
        if (seq !== navSeq) return;
        progressValue.value = delay >= 1000 ? 78 : 72;
    }, Math.min(260, Math.round(delay * 0.32)));

    finishTimer = setTimeout(() => {
        if (seq !== navSeq) return;
        sectionPhase.value = "resolve";
        activeSection.value = rawId;
        isLoading.value = false;
        progressValue.value = 100;
        hideProgressTimer = setTimeout(() => {
            if (seq !== navSeq) return;
            progressValue.value = 0;
        }, 200);
    }, delay);
}

const displayedSectionId = computed<AccountShellSectionId>(() =>
    isLoading.value ? pendingSection.value : activeSection.value,
);

const currentArea = computed<"form" | "list" | "wide">(() => {
    if (displayedSectionId.value.startsWith("admin-")) return "wide";
    return displayedSectionId.value === "profile" ? "form" : "list";
});

const paneKey = computed(() =>
    isLoading.value ? `loading:${pendingSection.value}` : activeSection.value,
);

const navGroups = computed<readonly ShellSectionGroup[]>(() => {
    const accountItems = ACCOUNT_SHELL_SECTIONS.map((item) =>
        props.emailPending
            ? {...item, dot: item.id === "profile"}
            : item,
    );
    const groups: ShellSectionGroup[] = [
        {id: "account", title: "我的账号", items: accountItems},
    ];
    if (isAdmin.value) {
        groups.push({id: "admin", title: "管理", items: ACCOUNT_ADMIN_SECTIONS});
    }
    return groups;
});

const userMenuItems: readonly DropdownMenuItemData[] = [];
const userMenuFooterItems: readonly DropdownMenuItemData[] = [
    {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out", tone: "danger"},
];

const shellNotice = ref("");
function onUserMenuSelect(id: string): void {
    if (id === "sign-out") {
        shellNotice.value = "演示原型已拦截退出登录";
    }
}

// ---- 资料页可编辑表单（对照 ProfileSection.vue） ----

const displayName = ref(currentUser.value.displayName);
const email = ref(currentUser.value.email ?? "");
const website = ref(currentUser.value.website);
const avatarUrl = ref(currentUser.value.avatarUrl ?? "");
const bio = ref(currentUser.value.bio);
const savedSnapshot = ref({
    displayName: displayName.value,
    email: email.value,
    website: website.value,
    avatarUrl: avatarUrl.value,
    bio: bio.value,
});
const profileStatus = ref("");

function resetProfileDraft(): void {
    const u = currentUser.value;
    displayName.value = u.displayName;
    email.value = u.email ?? "";
    website.value = u.website;
    avatarUrl.value = u.avatarUrl ?? "";
    bio.value = u.bio;
    savedSnapshot.value = {
        displayName: u.displayName,
        email: u.email ?? "",
        website: u.website,
        avatarUrl: u.avatarUrl ?? "",
        bio: u.bio,
    };
    profileStatus.value = "";
}

const profileDirty = computed(() => {
    const s = savedSnapshot.value;
    return (
        displayName.value !== s.displayName ||
        email.value !== s.email ||
        website.value !== s.website ||
        avatarUrl.value !== s.avatarUrl ||
        bio.value !== s.bio
    );
});

function saveProfile(): void {
    if (!profileDirty.value) return;
    savedSnapshot.value = {
        displayName: displayName.value,
        email: email.value,
        website: website.value,
        avatarUrl: avatarUrl.value,
        bio: bio.value,
    };
    profileStatus.value = "已保存";
}

function clearProfileStatus(): void {
    if (profileStatus.value !== "") profileStatus.value = "";
}

// ---- 已登录的设备（对照 SessionsSection.vue） ----

const sessions = ref<SampleAccountSession[]>([...SAMPLE_ACCOUNT_SESSIONS]);
const sessionsStatus = ref("");
const otherSessions = computed(() => sessions.value.filter((item) => !item.current));

function endSession(id: string): void {
    sessions.value = sessions.value.filter((item) => item.id !== id);
    sessionsStatus.value = "已退出该设备";
}

function endOtherSessions(): void {
    sessions.value = sessions.value.filter((item) => item.current);
    sessionsStatus.value = "已退出其它所有设备";
}

// ---- 看板（宽内容占位） ----

const dashboardRange = ref<"7d" | "30d" | "90d">("7d");
const rangeOptions: SegmentedControlOption[] = [
    {value: "7d", label: "7 天"},
    {value: "30d", label: "30 天"},
    {value: "90d", label: "90 天"},
];

function setDashboardRange(val: string | number | boolean | null): void {
    if (val === "7d" || val === "30d" || val === "90d") {
        dashboardRange.value = val;
    }
}

const dashboardFigures = computed(() => SAMPLE_DASHBOARD_FIGURES[dashboardRange.value]);
const dashboardSeries = computed(() => SAMPLE_DASHBOARD_SERIES[dashboardRange.value]);

const activeAdminPlaceholder = computed(() => {
    const id = activeSection.value;
    if (
        id === "admin-surveys" ||
        id === "admin-users" ||
        id === "admin-codes" ||
        id === "admin-clients" ||
        id === "admin-audit"
    ) {
        return SAMPLE_ADMIN_PLACEHOLDER_ROWS[id];
    }
    return null;
});

defineExpose({
    activeLayout,
    activeTransition,
    latencyMs,
    role,
    activeSection,
    selectSection,
    setAppearance,
});
</script>

<template>
    <div
        ref="rootRef"
        class="sa-shell-root"
        :style="motionRootStyle"
        :data-account-layout="activeLayout"
        :data-account-role="role"
        :data-account-section="activeSection"
        :data-account-transition="activeTransition"
        :data-shell-loading="isLoading ? 'true' : 'false'"
    >
        <!-- header 外壳：复用站点顶栏（无搜索、无首页与分类） -->
        <NovelsShellHeader
            v-if="activeLayout === 'header'"
            brand-title="NeuroBook"
            brand-sub="账号"
            brand-aria-label="NeuroBook 账号"
            :nav-items="[]"
            :searchable="false"
            :loading="isLoading"
            :progress="progressValue"
            :show-rule-on-mobile="false"
            max-width="1160px"
            @brand-click="selectSection('profile')"
        >
            <template #brand-mark>
                <NovelsShellBrandMark decorative />
            </template>
            <template #user>
                <NovelsShellUserMenu
                    :user="currentUser"
                    :items="userMenuItems"
                    :footer-items="userMenuFooterItems"
                    :appearance="appearance"
                    display-field="username"
                    show-name-on-mobile
                    side="bottom"
                    align="end"
                    trigger-tag="account-header-menu"
                    @select="onUserMenuSelect"
                    @update:appearance="setAppearance"
                />
            </template>
        </NovelsShellHeader>

        <!-- sidebar 模式顶部细进度条（仅慢网加载时淡入） -->
        <div
            v-else
            class="sa-sidebar-progress"
            :class="{'is-active': isLoading}"
            aria-hidden="true"
            data-shell-progress
        >
            <Progress :model-value="progressValue" size="sm" tone="accent" class="sa-sidebar-progress__bar" />
        </div>

        <NovelsShellAccountLayout
            :groups="navGroups"
            :active-section-id="displayedSectionId"
            nav-aria-label="账号导航"
            :content-width="currentArea"
            scroll-mode="self"
            href-prefix="/account"
            :transition="activeTransition"
            :transition-direction="sectionDirection"
            :transition-phase="sectionPhase"
            :pane-key="paneKey"
            @update:active-section-id="selectSection"
        >
            <template v-if="activeLayout === 'sidebar'" #rail-header>
                <Button
                    variant="ghost"
                    size="md"
                    class="sa-brand-btn"
                    aria-label="NeuroBook 账号"
                    data-shell-action="account-brand"
                    @click="selectSection('profile')"
                >
                    <NovelsShellBrandMark decorative />
                    <span class="sa-brand-btn__wordmark">NeuroBook</span>
                </Button>
            </template>

            <template v-if="activeLayout === 'sidebar'" #rail-footer>
                <NovelsShellUserMenu
                    :user="currentUser"
                    :items="userMenuItems"
                    :footer-items="userMenuFooterItems"
                    :appearance="appearance"
                    display-field="username"
                    :block="!isNarrow"
                    show-name-on-mobile
                    :chevron-direction="isNarrow ? 'down' : 'up'"
                    :side="isNarrow ? 'bottom' : 'top'"
                    :align="isNarrow ? 'end' : 'start'"
                    trigger-tag="account-sidebar-menu"
                    @select="onUserMenuSelect"
                    @update:appearance="setAppearance"
                />
            </template>

            <!-- 慢网单节骨架 -->
            <NovelsShellSkeleton v-if="isLoading" :route="currentArea === 'wide' ? 'admin' : 'me'" section-only />

            <!-- 资料（可编辑表单，对照 ProfileSection.vue；卡外页标题 + 统一 72px 左定宽标签） -->
            <div v-else-if="activeSection === 'profile'" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 id="sa-heading-profile" class="sa-page__title">资料</h1>
                </header>
                <NovelsShellSectionCard
                    id="profile"
                    aria-labelledby="sa-heading-profile"
                    :status-text="profileStatus || shellNotice"
                    :status-tone="profileStatus ? 'success' : 'neutral'"
                    actions-inset="96px"
                >
                    <form id="sa-profile-form" class="sa-form" novalidate @submit.prevent="saveProfile">
                        <div class="sa-form-row">
                            <label class="sa-form-row__label select-none" for="sa-f-username">用户名</label>
                            <Input id="sa-f-username" :model-value="currentUser.username" name="username" readonly />
                        </div>
                        <div class="sa-form-row">
                            <label class="sa-form-row__label select-none" for="sa-f-display">显示名</label>
                            <Input id="sa-f-display" v-model="displayName" name="displayName" @update:model-value="clearProfileStatus" />
                        </div>
                        <div class="sa-form-row">
                            <label class="sa-form-row__label select-none" for="sa-f-email">邮箱</label>
                            <div class="sa-email-field">
                                <Input id="sa-f-email" v-model="email" name="email" @update:model-value="clearProfileStatus" />
                                <Badge v-if="props.emailPending" tone="warning" variant="soft" size="md">待补</Badge>
                            </div>
                        </div>
                        <div class="sa-form-row">
                            <label class="sa-form-row__label select-none" for="sa-f-website">网站</label>
                            <Input id="sa-f-website" v-model="website" name="website" inputmode="url" @update:model-value="clearProfileStatus" />
                        </div>
                        <div class="sa-form-row">
                            <label class="sa-form-row__label select-none" for="sa-f-avatar">头像地址</label>
                            <Input id="sa-f-avatar" v-model="avatarUrl" name="avatarUrl" inputmode="url" @update:model-value="clearProfileStatus" />
                        </div>
                        <div class="sa-form-row sa-form-row--top">
                            <label class="sa-form-row__label sa-form-row__label--top select-none" for="sa-f-bio">签名</label>
                            <Textarea id="sa-f-bio" v-model="bio" name="bio" :rows="3" autosize :max-rows="6" @update:model-value="clearProfileStatus" />
                        </div>
                    </form>
                    <template #actions>
                        <Button
                            variant="primary"
                            type="submit"
                            form="sa-profile-form"
                            :disabled="!profileDirty"
                            data-account-save-profile
                        >
                            保存
                        </Button>
                    </template>
                </NovelsShellSectionCard>
            </div>

            <!-- 登录与安全 -->
            <div v-else-if="activeSection === 'security'" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 id="sa-heading-security" class="sa-page__title">登录与安全</h1>
                </header>
                <NovelsShellSectionCard id="security" aria-labelledby="sa-heading-security" padding="list">
                    <ul class="sa-rows">
                        <li v-for="row in SAMPLE_ACCOUNT_SECURITY_ROWS" :key="row.id">
                            <span class="sa-rows__main">
                                <span class="sa-rows__title">{{ row.main }}</span>
                            </span>
                            <span class="sa-rows__badge">
                                <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="md">
                                    {{ row.badge }}
                                </Badge>
                            </span>
                            <span class="sa-rows__meta">{{ row.meta }}</span>
                            <span class="sa-rows__actions">
                                <Button v-if="row.actionLabel" variant="ghost" size="sm">{{ row.actionLabel }}</Button>
                            </span>
                        </li>
                    </ul>
                </NovelsShellSectionCard>
            </div>

            <!-- 已登录的设备（对照 SessionsSection.vue） -->
            <div v-else-if="activeSection === 'sessions'" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 id="sa-heading-sessions" class="sa-page__title">已登录的设备</h1>
                    <span class="sa-page__count tabular-nums">{{ sessions.length }} 台</span>
                </header>
                <NovelsShellSectionCard
                    id="sessions"
                    aria-labelledby="sa-heading-sessions"
                    padding="list"
                    :status-text="sessionsStatus"
                    status-tone="success"
                >
                    <ul class="sa-rows">
                        <li v-for="session in sessions" :key="session.id" :data-account-session="session.id">
                            <span class="sa-rows__main">
                                <span class="sa-rows__title">{{ session.device }}</span>
                            </span>
                            <span class="sa-rows__badge">
                                <Badge v-if="session.current" tone="accent" variant="soft" size="md">这台设备</Badge>
                            </span>
                            <span class="sa-rows__meta tabular-nums">{{ session.lastUsedLabel }}</span>
                            <span class="sa-rows__actions">
                                <Button v-if="!session.current" variant="ghost" size="sm" @click="endSession(session.id)">
                                    退出
                                </Button>
                            </span>
                        </li>
                    </ul>
                    <template #actions>
                        <Button
                            variant="secondary"
                            :disabled="otherSessions.length === 0"
                            data-account-end-others
                            @click="endOtherSessions"
                        >
                            退出其它所有设备
                        </Button>
                    </template>
                </NovelsShellSectionCard>
            </div>

            <!-- 邀请码 -->
            <div v-else-if="activeSection === 'invites'" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 id="sa-heading-invites" class="sa-page__title">邀请码</h1>
                    <span class="sa-page__count tabular-nums">{{ SAMPLE_ACCOUNT_INVITES.length }} 个</span>
                </header>
                <NovelsShellSectionCard id="invites" aria-labelledby="sa-heading-invites" padding="list">
                    <ul class="sa-rows">
                        <li v-for="row in SAMPLE_ACCOUNT_INVITES" :key="row.id">
                            <span class="sa-rows__main">
                                <span class="sa-rows__title tabular-nums">{{ row.main }}</span>
                            </span>
                            <span class="sa-rows__badge">
                                <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="md">
                                    {{ row.badge }}
                                </Badge>
                            </span>
                            <span class="sa-rows__meta tabular-nums">{{ row.meta }}</span>
                            <span class="sa-rows__actions">
                                <Button v-if="row.actionLabel" variant="ghost" size="sm">{{ row.actionLabel }}</Button>
                            </span>
                        </li>
                    </ul>
                    <template #actions>
                        <Button variant="secondary">生成邀请码</Button>
                    </template>
                </NovelsShellSectionCard>
            </div>

            <!-- 已授权的应用 -->
            <div v-else-if="activeSection === 'apps'" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 id="sa-heading-apps" class="sa-page__title">已授权的应用</h1>
                    <span class="sa-page__count tabular-nums">{{ SAMPLE_ACCOUNT_APPS.length }} 个</span>
                </header>
                <NovelsShellSectionCard id="apps" aria-labelledby="sa-heading-apps" padding="list">
                    <ul class="sa-rows">
                        <li v-for="row in SAMPLE_ACCOUNT_APPS" :key="row.id">
                            <span class="sa-rows__main">
                                <span class="sa-rows__title">{{ row.main }}</span>
                            </span>
                            <span class="sa-rows__badge" />
                            <span class="sa-rows__meta">{{ row.meta }}</span>
                            <span class="sa-rows__actions">
                                <Button v-if="row.actionLabel" variant="ghost" size="sm">{{ row.actionLabel }}</Button>
                            </span>
                        </li>
                    </ul>
                </NovelsShellSectionCard>
            </div>

            <!-- 管理员看板（宽内容占位，对照 DashboardPage.vue） -->
            <div v-else-if="activeSection === 'admin-dashboard'" class="sa-dashboard" data-shell-section="admin-dashboard">
                <header class="sa-admin-head select-none">
                    <h1 class="sa-admin-head__title">看板</h1>
                    <Badge tone="neutral" variant="soft" size="sm">实时样本</Badge>
                    <div class="sa-admin-head__spacer" />
                    <SegmentedControl
                        :model-value="dashboardRange"
                        :options="rangeOptions"
                        size="xs"
                        aria-label="统计范围"
                        @update:model-value="setDashboardRange"
                    />
                </header>

                <section class="sa-panel sa-panel--strip" aria-label="核心指标">
                    <div class="sa-figures">
                        <div v-for="fig in dashboardFigures" :key="fig.id" class="sa-figure">
                            <div class="sa-figure__label">{{ fig.label }}</div>
                            <div class="sa-figure__value tabular-nums">{{ fig.value }}</div>
                            <div class="sa-figure__note">{{ fig.note }}</div>
                        </div>
                    </div>
                </section>

                <div class="sa-dashboard-charts">
                    <section class="sa-panel" aria-label="活跃趋势">
                        <div class="sa-panel__head">
                            <h2 class="sa-panel__title">活跃趋势</h2>
                            <span class="sa-panel__meta">日活账号</span>
                        </div>
                        <div class="sa-chart-bars" role="img" aria-label="活跃趋势柱状占位">
                            <div v-for="bar in dashboardSeries" :key="bar.label" class="sa-chart-bars__col">
                                <div class="sa-chart-bars__track">
                                    <div class="sa-chart-bars__fill" :style="{height: `${bar.pct}%`}" />
                                </div>
                                <span class="sa-chart-bars__label tabular-nums">{{ bar.label }}</span>
                            </div>
                        </div>
                    </section>

                    <section class="sa-panel" aria-label="客户端分布">
                        <div class="sa-panel__head">
                            <h2 class="sa-panel__title">客户端分布</h2>
                            <span class="sa-panel__meta">近 {{ dashboardRange === "7d" ? "7" : dashboardRange === "30d" ? "30" : "90" }} 天</span>
                        </div>
                        <div class="sa-clients">
                            <div v-for="client in SAMPLE_DASHBOARD_CLIENTS" :key="client.id" class="sa-clients__row">
                                <div class="sa-clients__top">
                                    <span class="sa-clients__label">{{ client.label }}</span>
                                    <span class="sa-clients__pct tabular-nums">{{ client.share }}%</span>
                                </div>
                                <Progress :model-value="client.share" size="sm" tone="accent" />
                            </div>
                        </div>
                    </section>
                </div>
            </div>

            <!-- 管理员其余分节占位 -->
            <div v-else-if="activeAdminPlaceholder !== null" class="sa-page">
                <header class="sa-page__head select-none">
                    <h1 :id="`sa-heading-${activeSection}`" class="sa-page__title">{{ activeAdminPlaceholder.title }}</h1>
                    <span class="sa-page__count tabular-nums">{{ activeAdminPlaceholder.rows.length }} 项</span>
                </header>
                <NovelsShellSectionCard
                    :id="activeSection"
                    :aria-labelledby="`sa-heading-${activeSection}`"
                    padding="list"
                >
                    <ul class="sa-rows">
                        <li v-for="row in activeAdminPlaceholder.rows" :key="row.id">
                            <span class="sa-rows__main">
                                <span class="sa-rows__title tabular-nums">{{ row.main }}</span>
                            </span>
                            <span class="sa-rows__badge">
                                <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="md">
                                    {{ row.badge }}
                                </Badge>
                            </span>
                            <span class="sa-rows__meta tabular-nums">{{ row.meta }}</span>
                            <span class="sa-rows__actions">
                                <Button v-if="row.actionLabel" variant="ghost" size="sm">{{ row.actionLabel }}</Button>
                            </span>
                        </li>
                    </ul>
                </NovelsShellSectionCard>
            </div>
        </NovelsShellAccountLayout>
    </div>
</template>

<style scoped>
.sa-shell-root {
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

.sa-sidebar-progress {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 12;
    height: 2px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sa-sidebar-progress.is-active {
    opacity: 1;
}

.sa-sidebar-progress__bar {
    height: 2px;
}

.sa-brand-btn {
    justify-content: flex-start;
    gap: 10px;
    padding-inline: 10px;
    color: var(--text-main);
}

.sa-brand-btn__wordmark {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    letter-spacing: var(--tracking-ui);
    color: var(--text-main);
}

/* ---- 统一卡外页标题 ---- */

.sa-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.sa-page__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-md);
}

.sa-page__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.sa-page__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

/* ---- 资料表单（与小说站设置页同轴：72px 左定宽标签 + 24px 间距） ---- */

.sa-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.sa-form-row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: center;
    gap: 24px;
    min-height: var(--control-h-md);
}

.sa-form-row--top {
    align-items: start;
}

.sa-form-row__label {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    white-space: nowrap;
}

.sa-form-row__label--top {
    padding-top: 7px;
}

.sa-email-field {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.sa-email-field > :first-child {
    flex: 1 1 0;
    min-width: 0;
}

@container (max-width: 560px) {
    .sa-form-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        min-height: 0;
    }

    .sa-form-row__label--top {
        padding-top: 0;
    }
}

/* ---- 账号行列表（定宽列轨道：主信息 / 徽标 / 右对齐等宽时间 / ghost 动作） ---- */

.sa-rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

.sa-rows > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 84px 128px 72px;
    align-items: center;
    gap: 20px;
    min-height: 60px;
}

.sa-rows > li + li {
    border-top: var(--border-w) solid var(--divider);
}

.sa-rows__main {
    display: flex;
    align-items: center;
    min-width: 0;
}

.sa-rows__title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sa-rows__badge {
    display: flex;
    align-items: center;
    justify-content: flex-start;
}

.sa-rows__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

.sa-rows__actions {
    display: flex;
    justify-content: flex-end;
    margin-right: -10px;
}

@container (max-width: 560px) {
    .sa-rows > li {
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        gap: 4px 12px;
        min-height: 0;
        padding-block: 14px;
    }

    .sa-rows__main {
        grid-column: 1;
        grid-row: 1;
    }

    .sa-rows__title {
        white-space: normal;
        overflow-wrap: anywhere;
    }

    .sa-rows__badge {
        display: none;
    }

    .sa-rows__meta {
        grid-column: 1;
        grid-row: 2;
        text-align: left;
        white-space: normal;
    }

    .sa-rows__actions {
        grid-column: 2;
        grid-row: 1 / 3;
        align-self: center;
    }
}
/* ---- 管理员看板（对照 DashboardPage.vue） ---- */

.sa-dashboard {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 100%;
}

.sa-admin-head {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    padding-left: 4px;
}

.sa-admin-head__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    white-space: nowrap;
}

.sa-admin-head__spacer {
    flex: 1 1 0;
}

.sa-panel {
    padding: 18px 22px;
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.sa-panel--strip {
    padding: 18px 0;
}

.sa-panel__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
}

.sa-panel__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.sa-panel__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.sa-figures {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
}

.sa-figure {
    min-width: 0;
    padding: 0 22px;
}

.sa-figure + .sa-figure {
    border-left: var(--border-w) solid var(--border-color);
}

.sa-figure__label {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.sa-figure__value {
    margin-top: 4px;
    color: var(--text-main);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.sa-figure__note {
    margin-top: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.sa-dashboard-charts {
    display: grid;
    grid-template-columns: minmax(0, 2.1fr) minmax(0, 1fr);
    gap: 12px;
}

.sa-chart-bars {
    display: flex;
    align-items: flex-end;
    gap: 14px;
    height: 220px;
    padding-top: 8px;
}

.sa-chart-bars__col {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    height: 100%;
    min-width: 0;
}

.sa-chart-bars__track {
    display: flex;
    align-items: flex-end;
    width: 100%;
    max-width: 48px;
    flex: 1 1 0;
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    overflow: hidden;
}

.sa-chart-bars__fill {
    width: 100%;
    border-radius: var(--radius-control);
    background-color: var(--accent-main);
    opacity: 0.78;
    transition: height var(--motion-move) var(--ease-layout);
}

.sa-chart-bars__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.sa-clients {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding-top: 8px;
}

.sa-clients__row {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.sa-clients__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.sa-clients__label {
    color: var(--text-main);
    font-size: var(--text-sm);
}

.sa-clients__pct {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@container (max-width: 820px) {
    .sa-dashboard-charts {
        grid-template-columns: minmax(0, 1fr);
    }
}

@container (max-width: 560px) {
    .sa-figures {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 16px;
    }

    .sa-figure:nth-child(odd) {
        border-left: none;
    }

    .sa-figure {
        padding: 0 16px;
    }

    .sa-panel {
        padding: 16px;
    }

    .sa-panel--strip {
        padding: 16px 0;
    }

    .sa-chart-bars {
        gap: 8px;
        height: 170px;
    }
}

@container ns-shell (max-width: 720px) {
    .sa-brand-btn {
        gap: var(--space-3);
        margin-left: -4px;
        padding-inline: 4px;
    }
}
</style>
