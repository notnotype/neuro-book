<script setup lang="ts">
/**
 * 账号站 account.neurobook.net 两种外壳对比原型（w00062-t01 R2）。
 * - `layout="sidebar"`：全高左侧栏（品牌图标 + NeuroBook、分组导航、左下角头像菜单）+ 右侧单节内容；
 * - `layout="header"`：站点顶栏（品牌图标 + NeuroBook / 账号、右侧头像菜单，无搜索与主导航）+ 左侧分节导航 + 右侧单节内容；
 * - 两种形态在桌面端保持完全一致的 216px 左栏与右侧卡片宽度/水平位置（账号分节 640px 净宽居中，管理区 1280px 封顶居中），
 *   在手机端（<= 720px）均收为 54px 顶行 + 一排可横滑的圆角分节标签。
 */
import {Badge, Button, Field, Input, Progress, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";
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
        transition: "slide-short",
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

const currentArea = computed<"narrow" | "wide">(() =>
    displayedSectionId.value.startsWith("admin-") ? "wide" : "narrow",
);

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
            max-width="none"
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

            <!-- 资料（可编辑表单，对照 ProfileSection.vue） -->
            <NovelsShellSectionCard
                v-else-if="activeSection === 'profile'"
                id="profile"
                title="资料"
                :status-text="profileStatus || shellNotice"
                :status-tone="profileStatus ? 'success' : 'neutral'"
            >
                <form id="sa-profile-form" class="sa-profile-form" novalidate @submit.prevent="saveProfile">
                    <Field label="用户名">
                        <Input :model-value="currentUser.username" name="username" readonly />
                    </Field>
                    <Field label="显示名">
                        <Input v-model="displayName" name="displayName" @update:model-value="clearProfileStatus" />
                    </Field>
                    <Field label="邮箱">
                        <div class="sa-email-field">
                            <Input v-model="email" name="email" @update:model-value="clearProfileStatus" />
                            <Badge v-if="props.emailPending" tone="warning" variant="soft" size="sm">待补</Badge>
                        </div>
                    </Field>
                    <Field label="网站">
                        <Input v-model="website" name="website" inputmode="url" @update:model-value="clearProfileStatus" />
                    </Field>
                    <Field class="sa-profile-form__wide" label="头像地址">
                        <Input v-model="avatarUrl" name="avatarUrl" inputmode="url" @update:model-value="clearProfileStatus" />
                    </Field>
                    <Field class="sa-profile-form__wide" label="签名">
                        <Textarea v-model="bio" name="bio" :rows="2" autosize :max-rows="6" @update:model-value="clearProfileStatus" />
                    </Field>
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

            <!-- 登录与安全 -->
            <NovelsShellSectionCard v-else-if="activeSection === 'security'" id="security" title="登录与安全">
                <ul class="sa-rows">
                    <li v-for="row in SAMPLE_ACCOUNT_SECURITY_ROWS" :key="row.id">
                        <span class="sa-rows__main">
                            <span>{{ row.main }}</span>
                            <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="sm">
                                {{ row.badge }}
                            </Badge>
                        </span>
                        <span class="sa-rows__meta">{{ row.meta }}</span>
                        <span v-if="row.actionLabel" class="sa-rows__actions">
                            <Button variant="secondary" size="sm">{{ row.actionLabel }}</Button>
                        </span>
                    </li>
                </ul>
            </NovelsShellSectionCard>

            <!-- 已登录的设备（对照 SessionsSection.vue） -->
            <NovelsShellSectionCard
                v-else-if="activeSection === 'sessions'"
                id="sessions"
                title="已登录的设备"
                :status-text="sessionsStatus"
                status-tone="success"
            >
                <ul class="sa-rows">
                    <li v-for="session in sessions" :key="session.id" :data-account-session="session.id">
                        <span class="sa-rows__main">
                            <span>{{ session.device }}</span>
                            <Badge v-if="session.current" tone="accent" variant="soft" size="sm">这台设备</Badge>
                        </span>
                        <span class="sa-rows__meta tabular-nums">{{ session.lastUsedLabel }}</span>
                        <span v-if="!session.current" class="sa-rows__actions">
                            <Button variant="secondary" size="sm" @click="endSession(session.id)">退出</Button>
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

            <!-- 邀请码 -->
            <NovelsShellSectionCard v-else-if="activeSection === 'invites'" id="invites" title="邀请码">
                <ul class="sa-rows">
                    <li v-for="row in SAMPLE_ACCOUNT_INVITES" :key="row.id">
                        <span class="sa-rows__main">
                            <span :class="{'sa-mono': row.mono}">{{ row.main }}</span>
                            <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="sm">
                                {{ row.badge }}
                            </Badge>
                        </span>
                        <span class="sa-rows__meta tabular-nums">{{ row.meta }}</span>
                        <span v-if="row.actionLabel" class="sa-rows__actions">
                            <Button variant="secondary" size="sm">{{ row.actionLabel }}</Button>
                        </span>
                    </li>
                </ul>
                <template #actions>
                    <Button variant="secondary">生成邀请码</Button>
                </template>
            </NovelsShellSectionCard>

            <!-- 已授权的应用 -->
            <NovelsShellSectionCard v-else-if="activeSection === 'apps'" id="apps" title="已授权的应用">
                <ul class="sa-rows">
                    <li v-for="row in SAMPLE_ACCOUNT_APPS" :key="row.id">
                        <span class="sa-rows__main">{{ row.main }}</span>
                        <span class="sa-rows__meta">{{ row.meta }}</span>
                        <span v-if="row.actionLabel" class="sa-rows__actions">
                            <Button variant="secondary" size="sm">{{ row.actionLabel }}</Button>
                        </span>
                    </li>
                </ul>
            </NovelsShellSectionCard>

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
            <NovelsShellSectionCard
                v-else-if="activeAdminPlaceholder !== null"
                :id="activeSection"
                :title="activeAdminPlaceholder.title"
            >
                <ul class="sa-rows">
                    <li v-for="row in activeAdminPlaceholder.rows" :key="row.id">
                        <span class="sa-rows__main">
                            <span :class="{'sa-mono': row.mono}">{{ row.main }}</span>
                            <Badge v-if="row.badge" :tone="row.badgeTone ?? 'neutral'" variant="soft" size="sm">
                                {{ row.badge }}
                            </Badge>
                        </span>
                        <span class="sa-rows__meta tabular-nums">{{ row.meta }}</span>
                        <span v-if="row.actionLabel" class="sa-rows__actions">
                            <Button variant="secondary" size="sm">{{ row.actionLabel }}</Button>
                        </span>
                    </li>
                </ul>
            </NovelsShellSectionCard>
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
    gap: var(--space-4);
    margin-left: -10px;
    padding-inline: 10px;
    color: var(--text-main);
}

.sa-brand-btn__wordmark {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    letter-spacing: var(--tracking-ui);
    color: var(--text-main);
}

/* ---- 资料表单 ---- */

.sa-profile-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px 16px;
}

.sa-profile-form__wide {
    grid-column: 1 / -1;
}

.sa-email-field {
    display: flex;
    align-items: center;
    gap: 8px;
}

.sa-email-field > :first-child {
    flex: 1 1 0;
    min-width: 0;
}

@container (max-width: 480px) {
    .sa-profile-form {
        grid-template-columns: minmax(0, 1fr);
    }
}

/* ---- 账号行列表（对照 account.css .account-rows） ---- */

.sa-rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

.sa-rows > li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
}

.sa-rows > li + li {
    border-top: var(--border-w) solid var(--border-color);
}

.sa-rows__main {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
}

.sa-rows__meta {
    margin-left: auto;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: right;
    white-space: nowrap;
}

.sa-rows__actions {
    display: flex;
    flex: none;
    gap: 8px;
}

.sa-mono {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

@container (max-width: 480px) {
    .sa-rows > li {
        flex-wrap: wrap;
        row-gap: 2px;
        padding: 10px 0;
    }

    .sa-rows__main {
        flex: 1 1 0;
    }

    .sa-rows__meta {
        order: 3;
        flex: 1 1 100%;
        margin-left: 0;
        text-align: left;
        white-space: normal;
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
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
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
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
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
    font-weight: var(--weight-strong);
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
