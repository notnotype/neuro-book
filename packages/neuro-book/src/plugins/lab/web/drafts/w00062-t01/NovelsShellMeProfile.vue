<script setup lang="ts">
/**
 * 用户中心 `/me/profile` 账号资料分节（w00062-t01 r3）。
 * 账号基础信息由账号中心维护，本页只读展示、不放输入框；提供 `a` / `b` 两种版式供评审挑选：
 * - `a`（单卡名刺）：左对齐大头像身份区 + 右上外链编辑按钮 + 三列阅读足迹数字带 + 底部作者公开主页摘要。
 * - `b`（双卡分离）：居中藏书票式账号身份卡 + 独立“作者公开主页”卡，直观区分账号中心资料与小说站公开资料。
 */
import {Badge, Button, EmptyState, Separator} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import type {SampleAuthorProfile, ShellProfileVariant, ShellUser} from "./samples";

const props = withDefaults(
    defineProps<{
        variant?: ShellProfileVariant;
        user: ShellUser;
        isAdmin?: boolean;
        shelfCount: number;
        chaptersRead: number;
        commentsCount: number;
        authorProfile: SampleAuthorProfile;
        /** true 时呈现空态：无签名、统计归零、作者公开主页未开通。 */
        empty?: boolean;
    }>(),
    {
        variant: "a",
        isAdmin: false,
        empty: false,
    },
);

const emit = defineEmits<{
    (event: "select-section", sectionId: "shelf" | "history" | "comments" | "settings"): void;
    (event: "open-author", handle: string): void;
    (event: "enable-author-page"): void;
    (event: "edit-account-center"): void;
}>();

const displayBio = computed(() => (props.empty ? "" : props.user.bio.trim()));
const authorActive = computed(() => !props.empty && props.authorProfile.enabled);
const authorPublic = computed(() => authorActive.value && props.authorProfile.isPublic);

const authorBadge = computed<{label: string; tone: "success" | "neutral"}>(() => {
    if (!authorActive.value) return {label: "未开通", tone: "neutral"};
    if (authorPublic.value) return {label: "已公开", tone: "success"};
    return {label: "未公开", tone: "neutral"};
});

const authorUrl = computed(() => `novels.neurobook.net/authors/${props.authorProfile.handle}`);

const joinedLabel = computed(() => {
    const parts = props.user.joinedAt.split("-");
    if (parts.length >= 2) {
        const month = Number.parseInt(parts[1] ?? "1", 10);
        return `${parts[0]} 年 ${month} 月加入`;
    }
    return `${props.user.joinedAt} 加入`;
});

const metrics = computed(() => [
    {
        id: "shelf" as const,
        label: "书架藏书",
        unit: "本",
        value: props.empty ? 0 : props.shelfCount,
    },
    {
        id: "history" as const,
        label: "读过章节",
        unit: "章",
        value: props.empty ? 0 : props.chaptersRead,
    },
    {
        id: "comments" as const,
        label: "发表评论",
        unit: "条",
        value: props.empty ? 0 : props.commentsCount,
    },
]);

function handleEditAccount(): void {
    emit("edit-account-center");
}
</script>

<template>
    <!-- 方案 A：单卡名刺（左对齐身份区 + 阅读足迹 + 作者公开主页摘要） -->
    <NovelsShellSectionCard
        v-if="props.variant === 'a'"
        id="profile"
        title="账号资料"
        data-shell-profile-variant="a"
    >
        <div class="ns-prof-a">
            <div class="ns-prof-a__hero">
                <div class="ns-prof-avatar ns-prof-avatar--a select-none" aria-hidden="true">
                    <span class="ns-prof-avatar__glyph">{{ props.user.initial }}</span>
                </div>

                <div class="ns-prof-a__identity">
                    <div class="ns-prof-a__name-row">
                        <h3 class="ns-prof-name select-text">{{ props.user.displayName }}</h3>
                        <Badge v-if="props.isAdmin" tone="accent" variant="soft" size="sm">管理员</Badge>
                    </div>
                    <div class="ns-prof-meta-row">
                        <span class="ns-prof-handle select-text">@{{ props.user.username }}</span>
                        <span class="ns-prof-joined tabular-nums select-none">{{ joinedLabel }}</span>
                    </div>
                    <p class="ns-prof-bio select-text" :class="{'is-empty': displayBio === ''}">
                        {{ displayBio || "未填写签名" }}
                    </p>
                </div>

                <div class="ns-prof-a__action">
                    <Button
                        variant="secondary"
                        size="sm"
                        title="前往 account.neurobook.net/account/profile"
                        data-shell-action="edit-account-center"
                        @click="handleEditAccount"
                    >
                        <span>在账号中心编辑</span>
                        <span class="i-lucide-arrow-up-right ns-prof-ext-icon" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            <Separator />

            <div class="ns-prof-metrics" role="group" aria-label="小说站阅读足迹">
                <a
                    v-for="item in metrics"
                    :key="item.id"
                    :href="`/me/${item.id}`"
                    class="ns-prof-metric nb-ui-focus-ring select-none"
                    :data-shell-profile-metric="item.id"
                    @click.prevent="emit('select-section', item.id)"
                >
                    <span class="ns-prof-metric__value tabular-nums" :class="{'is-zero': item.value === 0}">
                        {{ item.value }}
                    </span>
                    <span class="ns-prof-metric__label">{{ item.label }}</span>
                </a>
            </div>

            <Separator />

            <div class="ns-prof-author">
                <div class="ns-prof-author__head select-none">
                    <div class="ns-prof-author__title-wrap">
                        <h3 class="ns-prof-author__title">作者公开主页</h3>
                        <Badge :tone="authorBadge.tone" variant="soft" size="sm">{{ authorBadge.label }}</Badge>
                    </div>
                    <Button
                        v-if="authorPublic"
                        variant="ghost"
                        size="sm"
                        data-shell-action="profile-open-author"
                        @click="emit('open-author', props.authorProfile.handle)"
                    >
                        查看主页
                    </Button>
                </div>

                <div v-if="authorActive" class="ns-prof-author__surface" data-shell-author-summary="active">
                    <div class="ns-prof-author__top">
                        <span class="ns-prof-author__pen select-text">{{ props.authorProfile.penName }}</span>
                        <span class="ns-prof-author__works tabular-nums select-none">
                            公开 {{ props.authorProfile.publishedWorks }} 部作品
                        </span>
                    </div>
                    <p class="ns-prof-author__bio select-text" :class="{'is-empty': props.authorProfile.bio.trim() === ''}">
                        {{ props.authorProfile.bio.trim() || "未填写作者简介" }}
                    </p>
                    <div class="ns-prof-author__foot">
                        <span class="ns-prof-author__url select-text">{{ authorUrl }}</span>
                        <Button
                            variant="secondary"
                            size="sm"
                            data-shell-action="profile-edit-author"
                            @click="emit('select-section', 'settings')"
                        >
                            在设置中编辑
                        </Button>
                    </div>
                </div>

                <div v-else class="ns-prof-author__empty" data-shell-author-summary="inactive">
                    <span class="ns-prof-author__empty-text select-none">尚未开通作者公开主页</span>
                    <Button
                        variant="secondary"
                        size="sm"
                        data-shell-action="profile-enable-author"
                        @click="emit('enable-author-page')"
                    >
                        开通公开主页
                    </Button>
                </div>
            </div>
        </div>
    </NovelsShellSectionCard>

    <!-- 方案 B：双卡分离（居中藏书票式账号身份卡 + 独立作者公开主页卡） -->
    <div v-else class="ns-prof-b-stack" data-shell-profile-variant="b">
        <section
            id="shell-section-profile"
            class="ns-prof-b-card"
            aria-labelledby="shell-section-profile-title"
            data-shell-section="profile"
        >
            <h2 id="shell-section-profile-title" class="sr-only">账号资料</h2>

            <div class="ns-prof-b__hero">
                <div class="ns-prof-avatar-ring select-none" aria-hidden="true">
                    <div class="ns-prof-avatar ns-prof-avatar--b">
                        <span class="ns-prof-avatar__glyph ns-prof-avatar__glyph--b">{{ props.user.initial }}</span>
                    </div>
                </div>

                <div class="ns-prof-b__name-row">
                    <p class="ns-prof-name ns-prof-name--b select-text">{{ props.user.displayName }}</p>
                    <Badge v-if="props.isAdmin" tone="accent" variant="soft" size="sm">管理员</Badge>
                </div>

                <div class="ns-prof-meta-row ns-prof-meta-row--center">
                    <span class="ns-prof-handle select-text">@{{ props.user.username }}</span>
                    <span class="ns-prof-joined tabular-nums select-none">{{ joinedLabel }}</span>
                </div>

                <p class="ns-prof-bio ns-prof-bio--center select-text" :class="{'is-empty': displayBio === ''}">
                    {{ displayBio || "未填写签名" }}
                </p>

                <div class="ns-prof-b__action">
                    <Button
                        variant="secondary"
                        size="sm"
                        title="前往 account.neurobook.net/account/profile"
                        data-shell-action="edit-account-center"
                        @click="handleEditAccount"
                    >
                        <span>在账号中心编辑</span>
                        <span class="i-lucide-arrow-up-right ns-prof-ext-icon" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            <Separator />

            <div class="ns-prof-metrics ns-prof-metrics--center" role="group" aria-label="小说站阅读足迹">
                <a
                    v-for="item in metrics"
                    :key="item.id"
                    :href="`/me/${item.id}`"
                    class="ns-prof-metric ns-prof-metric--center nb-ui-focus-ring select-none"
                    :data-shell-profile-metric="item.id"
                    @click.prevent="emit('select-section', item.id)"
                >
                    <span class="ns-prof-metric__value tabular-nums" :class="{'is-zero': item.value === 0}">
                        {{ item.value }}
                    </span>
                    <span class="ns-prof-metric__label">{{ item.label }}</span>
                </a>
            </div>
        </section>

        <NovelsShellSectionCard id="profile-author" title="作者公开主页">
            <template #header-extra>
                <Badge :tone="authorBadge.tone" variant="soft" size="sm">{{ authorBadge.label }}</Badge>
                <Button
                    v-if="authorPublic"
                    variant="ghost"
                    size="sm"
                    data-shell-action="profile-open-author"
                    @click="emit('open-author', props.authorProfile.handle)"
                >
                    查看主页
                </Button>
            </template>

            <dl v-if="authorActive" class="ns-prof-dl" data-shell-author-summary="active">
                <div class="ns-prof-dl__row">
                    <dt class="ns-prof-dl__label select-none">笔名</dt>
                    <dd class="ns-prof-dl__value ns-prof-dl__value--pen select-text">
                        <span>{{ props.authorProfile.penName }}</span>
                        <span class="ns-prof-author__works tabular-nums select-none">
                            公开 {{ props.authorProfile.publishedWorks }} 部作品
                        </span>
                    </dd>
                </div>
                <div class="ns-prof-dl__row">
                    <dt class="ns-prof-dl__label select-none">简介</dt>
                    <dd class="ns-prof-dl__value select-text" :class="{'is-empty': props.authorProfile.bio.trim() === ''}">
                        {{ props.authorProfile.bio.trim() || "未填写作者简介" }}
                    </dd>
                </div>
                <div class="ns-prof-dl__row">
                    <dt class="ns-prof-dl__label select-none">主页地址</dt>
                    <dd class="ns-prof-dl__value ns-prof-dl__value--mono select-text">{{ authorUrl }}</dd>
                </div>
            </dl>

            <EmptyState
                v-else
                icon-class="i-lucide-feather"
                title="尚未开通作者公开主页"
                data-shell-author-summary="inactive"
            >
                <template #action>
                    <Button
                        variant="secondary"
                        size="sm"
                        data-shell-action="profile-enable-author"
                        @click="emit('enable-author-page')"
                    >
                        开通公开主页
                    </Button>
                </template>
            </EmptyState>

            <template v-if="authorActive" #actions>
                <Button
                    variant="secondary"
                    size="sm"
                    data-shell-action="profile-edit-author"
                    @click="emit('select-section', 'settings')"
                >
                    在设置中编辑
                </Button>
            </template>
        </NovelsShellSectionCard>
    </div>
</template>

<style scoped>
/* ---- 共用身份排版 ---- */

.ns-prof-avatar {
    display: grid;
    flex: none;
    place-items: center;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 20%, transparent);
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
    line-height: 1;
}

.ns-prof-avatar--a {
    width: 64px;
    height: 64px;
}

.ns-prof-avatar--b {
    width: 68px;
    height: 68px;
}

.ns-prof-avatar-ring {
    display: grid;
    place-items: center;
    width: 78px;
    height: 78px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-pill);
    background-color: var(--bg-main);
}

.ns-prof-avatar__glyph {
    font-size: calc(var(--text-xl) * 1.15);
}

.ns-prof-avatar__glyph--b {
    font-size: calc(var(--text-xl) * 1.25);
}

.ns-prof-name {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.ns-prof-name--b {
    font-size: calc(var(--text-xl) * 1.1);
}

.ns-prof-meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-4);
}

.ns-prof-meta-row--center {
    justify-content: center;
}

.ns-prof-handle {
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.ns-prof-joined {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.ns-prof-bio {
    margin: 0;
    max-width: 34em;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.ns-prof-bio--center {
    max-width: 28em;
    text-align: center;
}

.is-empty {
    color: var(--text-muted);
}

.ns-prof-ext-icon {
    width: 13px;
    height: 13px;
    margin-left: var(--space-1);
    color: var(--text-muted);
}

/* ---- 阅读足迹三列数字带（竖向短线两端留白，不碰上下横线） ---- */

.ns-prof-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.ns-prof-metric {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
    min-height: 60px;
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-control);
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ns-prof-metric:first-child {
    padding-left: var(--space-3);
}

.ns-prof-metric--center,
.ns-prof-metric--center:first-child {
    align-items: center;
    padding-inline: var(--space-4);
    text-align: center;
}

.ns-prof-metric + .ns-prof-metric::before {
    content: "";
    position: absolute;
    top: var(--space-4);
    bottom: var(--space-4);
    left: 0;
    width: var(--border-w);
    background-color: var(--divider);
    pointer-events: none;
}

.ns-prof-metric:hover {
    background-color: var(--bg-hover);
}

.ns-prof-metric:hover .ns-prof-metric__value {
    color: var(--accent-text);
}

.ns-prof-metric__value {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
    transition: color var(--motion-fast) var(--ease-layout);
}

.ns-prof-metric__value.is-zero {
    color: var(--text-muted);
}

.ns-prof-metric__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

/* ---- 方案 A：单卡名刺 ---- */

.ns-prof-a {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.ns-prof-a__hero {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr) auto;
    align-items: start;
    gap: var(--space-6);
    padding-top: var(--space-2);
}

.ns-prof-a__identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
}

.ns-prof-a__name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.ns-prof-a__action {
    flex: none;
}

.ns-prof-author {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.ns-prof-author__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--control-h-sm);
}

.ns-prof-author__title-wrap {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.ns-prof-author__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.ns-prof-author__surface {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-5) var(--space-6);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
}

.ns-prof-author__top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
}

.ns-prof-author__pen {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.ns-prof-author__works {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.ns-prof-author__bio {
    display: -webkit-box;
    margin: 0;
    max-width: 34em;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

.ns-prof-author__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding-top: var(--space-3);
    border-top: var(--border-w) solid var(--divider);
}

.ns-prof-author__url {
    min-width: 0;
    flex: 1 1 180px;
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-prof-author__empty {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
}

.ns-prof-author__empty-text {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

/* ---- 方案 B：双卡分离（居中藏书票 + 独立作者主页卡） ---- */

.ns-prof-b-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.ns-prof-b-card {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding: var(--space-8) var(--space-7) var(--space-5);
    border-radius: var(--radius-panel);
    background-color: var(--bg-panel);
}

.ns-prof-b__hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
}

.ns-prof-b__name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    margin-top: var(--space-2);
}

.ns-prof-b__action {
    margin-top: var(--space-2);
}

.ns-prof-dl {
    margin: 0;
    padding: 0;
}

.ns-prof-dl__row {
    display: grid;
    grid-template-columns: 80px minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-5);
    padding: var(--space-4) 0;
}

.ns-prof-dl__row:first-child {
    padding-top: var(--space-1);
}

.ns-prof-dl__row + .ns-prof-dl__row {
    border-top: var(--border-w) solid var(--divider);
}

.ns-prof-dl__label {
    color: var(--text-muted);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.ns-prof-dl__value {
    margin: 0;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.ns-prof-dl__value--pen {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
}

.ns-prof-dl__value--mono {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

/* ---- 窄容器响应式（按卡片宽度，不按视口） ---- */

@container (max-width: 480px) {
    .ns-prof-a__hero {
        grid-template-columns: 56px minmax(0, 1fr);
        gap: var(--space-5);
    }

    .ns-prof-avatar--a {
        width: 56px;
        height: 56px;
    }

    .ns-prof-a__action {
        grid-column: 1 / -1;
    }

    .ns-prof-metric {
        align-items: center;
        padding: var(--space-3) var(--space-2);
        text-align: center;
    }

    .ns-prof-metric:first-child {
        padding-left: var(--space-2);
    }

    .ns-prof-author__surface,
    .ns-prof-author__empty {
        padding: var(--space-5);
    }

    .ns-prof-b-card {
        padding: var(--space-7) var(--space-6) var(--space-5);
    }

    .ns-prof-dl__row {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-1);
    }
}
</style>
