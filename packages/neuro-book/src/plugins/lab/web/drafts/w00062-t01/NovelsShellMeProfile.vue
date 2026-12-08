<script setup lang="ts">
/**
 * 用户中心 `/me/profile` 账号资料分节（w00062-t01 r4，仅保留已定稿的双卡 B 版式）。
 * - 页标题“账号资料”落在卡片外侧内容列顶部（24px 宋体 500），与左导航第一项顶端齐平。
 * - 上卡（身份扉页）：72px 圆形单字头像、28px 宋体显示名（全站唯一字号例外）、
 *   `@用户名 · 加入时间 · 已读章数` 单行辅助信息（无等宽字体）、短细横线与楷体签名、右上角“在账号中心编辑”；
 *   不再放三大数字统计条（书架与评论计数已移至左导航对应项右侧）。
 * - 下卡（作者公开主页）：72px 定宽标签定义列表（笔名、简介、主页地址），值列与上卡身份文字同轴，
 *   行间仅用 `--divider` 分隔线；右上角“查看主页”与“在设置中编辑”；未开通时为简洁开通入口。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import type {SampleAuthorProfile, ShellProfileVariant, ShellUser} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 保留向后兼容的 props（r4 已定稿 B 版式）。 */
        variant?: ShellProfileVariant;
        user: ShellUser;
        isAdmin?: boolean;
        shelfCount: number;
        chaptersRead: number;
        commentsCount: number;
        authorProfile: SampleAuthorProfile;
        /** true 时呈现空态：无签名、已读归零、作者公开主页未开通。 */
        empty?: boolean;
    }>(),
    {
        variant: "b",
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
const readCount = computed(() => (props.empty ? 0 : props.chaptersRead));

const authorStatusSummary = computed(() => {
    if (!authorActive.value) return "未开通";
    if (authorPublic.value) return `已公开 · ${props.authorProfile.publishedWorks} 部作品`;
    return "仅自己可见";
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

const identityMetaLine = computed(() => {
    const parts = [`@${props.user.username}`, joinedLabel.value];
    if (props.isAdmin) parts.push("管理员");
    parts.push(`已读 ${readCount.value} 章`);
    return parts.join(" · ");
});

function handleEditAccount(): void {
    emit("edit-account-center");
}
</script>

<template>
    <div class="ns-prof-page" data-shell-profile-variant="b">
        <header class="ns-prof-page__head select-none">
            <h1 id="shell-me-profile-heading" class="ns-prof-page__title">账号资料</h1>
        </header>

        <div class="ns-prof-stack">
            <!-- 上卡：扉页式身份卡 -->
            <NovelsShellSectionCard
                id="profile"
                aria-labelledby="shell-me-profile-heading"
                padding="spacious"
            >
                <div class="ns-prof-frontispiece">
                    <div class="ns-prof-avatar select-none" aria-hidden="true">
                        <span class="ns-prof-avatar__glyph">{{ props.user.initial }}</span>
                    </div>

                    <div class="ns-prof-identity">
                        <p class="ns-prof-name select-text">{{ props.user.displayName }}</p>
                        <p class="ns-prof-meta tabular-nums select-text">{{ identityMetaLine }}</p>
                        <span class="ns-prof-colophon-rule" aria-hidden="true" />
                        <p class="ns-prof-bio select-text" :class="{'is-empty': displayBio === ''}">
                            {{ displayBio || "尚未填写个人签名。" }}
                        </p>
                    </div>

                    <div class="ns-prof-action">
                        <Button
                            variant="ghost"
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
            </NovelsShellSectionCard>

            <!-- 下卡：作者公开主页定义列表 -->
            <NovelsShellSectionCard id="profile-author" title="作者公开主页">
                <template #header-meta>
                    <span class="ns-prof-author-meta tabular-nums select-none">{{ authorStatusSummary }}</span>
                </template>
                <template #header-extra>
                    <Button
                        v-if="authorPublic"
                        variant="ghost"
                        size="sm"
                        data-shell-action="profile-open-author"
                        @click="emit('open-author', props.authorProfile.handle)"
                    >
                        查看主页
                    </Button>
                    <Button
                        v-if="authorActive"
                        variant="ghost"
                        size="sm"
                        data-shell-action="profile-edit-author"
                        @click="emit('select-section', 'settings')"
                    >
                        在设置中编辑
                    </Button>
                </template>

                <dl v-if="authorActive" class="ns-prof-dl" data-shell-author-summary="active">
                    <div class="ns-prof-dl__row">
                        <dt class="ns-prof-dl__label select-none">笔名</dt>
                        <dd class="ns-prof-dl__value ns-prof-dl__value--pen select-text">
                            {{ props.authorProfile.penName }}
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
                        <dd class="ns-prof-dl__value ns-prof-dl__value--url select-text">{{ authorUrl }}</dd>
                    </div>
                </dl>

                <div v-else class="ns-prof-inactive" data-shell-author-summary="inactive">
                    <div class="ns-prof-inactive__text">
                        <p class="ns-prof-inactive__title">尚未开通作者公开主页</p>
                        <p class="ns-prof-inactive__desc">开通后可设置独立笔名与简介，对外展示公开作品。</p>
                    </div>
                    <Button
                        variant="secondary"
                        size="md"
                        data-shell-action="profile-enable-author"
                        @click="emit('enable-author-page')"
                    >
                        开通公开主页
                    </Button>
                </div>
            </NovelsShellSectionCard>
        </div>
    </div>
</template>

<style scoped>
.ns-prof-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.ns-prof-page__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-md);
}

.ns-prof-page__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-prof-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

/* ---- 上卡：扉页式身份区（72px 头像 + 24px 间距，与下卡 72px 标签 + 24px 间距同轴） ---- */

.ns-prof-frontispiece {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    align-items: start;
    gap: 24px;
}

.ns-prof-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
    line-height: 1;
}

.ns-prof-avatar__glyph {
    font-size: calc(var(--text-xl) * 1.4);
}

.ns-prof-identity {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding-top: 2px;
}

/* 全站唯一字号例外：28px 宋体（500）。 */
.ns-prof-name {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.4);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-prof-meta {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.ns-prof-colophon-rule {
    display: block;
    width: 32px;
    height: var(--border-w);
    margin-block: 16px;
    background-color: var(--page-rule);
}

.ns-prof-bio {
    margin: 0;
    max-width: 34em;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.is-empty {
    color: var(--text-muted);
}

.ns-prof-action {
    flex: none;
    margin-top: -2px;
    margin-right: -10px;
}

.ns-prof-ext-icon {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

/* ---- 下卡：作者公开主页定义列表 ---- */

.ns-prof-author-meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.ns-prof-dl {
    margin: 0;
    padding: 0;
}

.ns-prof-dl__row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: baseline;
    gap: 24px;
    padding-block: 14px;
}

.ns-prof-dl__row:first-child {
    padding-top: 2px;
}

.ns-prof-dl__row:last-child {
    padding-bottom: 2px;
}

.ns-prof-dl__row + .ns-prof-dl__row {
    border-top: var(--border-w) solid var(--divider);
}

.ns-prof-dl__label {
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.ns-prof-dl__value {
    margin: 0;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.ns-prof-dl__value--pen {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-prof-dl__value--url {
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
}

/* ---- 未开通态：直接落在纸面上，不套灰框 ---- */

.ns-prof-inactive {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-block: 8px;
}

.ns-prof-inactive__text {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.ns-prof-inactive__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
}

.ns-prof-inactive__desc {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

@container (max-width: 520px) {
    .ns-prof-frontispiece {
        grid-template-columns: 56px minmax(0, 1fr);
        gap: 16px;
    }

    .ns-prof-avatar {
        width: 56px;
        height: 56px;
    }

    .ns-prof-action {
        grid-column: 1 / -1;
        margin-top: 0;
        margin-right: 0;
        margin-left: -10px;
    }

    .ns-prof-dl__row {
        grid-template-columns: minmax(0, 1fr);
        gap: 4px;
    }
}
</style>
