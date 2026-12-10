<script setup lang="ts">
/**
 * `/me/profile` 账号资料：只读。显示名、用户名与角色来自会话（`ctx.user`），修改要去账号站，所以“在账号中心编辑”是外跳。
 * 下半是四个计数（书架、在读作品、我的评论、公开作品），每个点进对应的一节；公开作品没有自己的一节，进设置里的作者资料。
 *
 * 账号站的头像、邮箱与加入时间不在小说站的会话里，这里不画；头像位只画显示名的首字。
 */
import {PageHeader, SectionCard} from "@notnotype/nb-site-shell/shell";
import {Button} from "@notnotype/nb-ui/components";
import {computed, onMounted} from "vue";

import {useAppContext} from "../../app-context";
import {useNovelsText} from "../../text";
import {useMeSummary} from "./me-summary";

const ctx = useAppContext();
const t = useNovelsText();
const summary = useMeSummary();

const user = computed(() => ctx.user.value);
const initial = computed(() => {
    const source = (user.value?.displayName.trim() || user.value?.username) ?? "";
    // 按码点取首字：显示名可以是增补平面字符。
    return [...source][0] ?? "";
});
const metaLine = computed(() =>
    user.value === null ? "" : [`@${user.value.username}`, user.value.role === "admin" ? t("me.profile.roleAdmin") : t("me.profile.roleUser")].join(" · "),
);

const counts = computed(() => {
    const state = summary.state.value;
    const value = state.kind === "ready" ? state.value : null;
    const show = (n: number | undefined): string => (n === undefined ? "–" : String(n));
    return [
        {id: "shelf", to: "/me/shelf", label: t("me.profile.countShelf"), text: show(value?.bookshelfCount)},
        {id: "reading", to: "/me/history", label: t("me.profile.countReading"), text: show(value?.readingWorkCount)},
        {id: "comments", to: "/me/comments", label: t("me.profile.countComments"), text: show(value?.commentCount)},
        {id: "works", to: "/me/settings", label: t("me.profile.countWorks"), text: show(value?.publicWorkCount)},
    ] as const;
});

function editAccount(): void {
    const base = ctx.meta.value?.accountUrl;
    if (base) ctx.navigateExternal(`${base.replace(/\/+$/u, "")}/account/profile`);
}

onMounted(() => {
    // 计数在 `MePage` 进页时已经取过；这里只补上失败过的那一次。
    if (summary.state.value.kind === "failed") void summary.reload();
});
</script>

<template>
    <div class="mp" data-me-section="profile">
        <PageHeader :title="t('me.nav.profile')" title-id="me-profile-title" />

        <SectionCard aria-labelledby="me-profile-title">
            <div class="mp__identity" data-me-identity>
                <div class="mp__avatar" aria-hidden="true">{{ initial }}</div>
                <div class="mp__who">
                    <p class="mp__name" data-me-display-name>{{ user?.displayName }}</p>
                    <p class="mp__meta" data-me-account-meta>{{ metaLine }}</p>
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    icon-class="i-lucide-arrow-up-right"
                    class="mp__edit"
                    :disabled="ctx.meta.value === null"
                    data-me-edit-account
                    @click="editAccount"
                >
                    {{ t("me.profile.editAccount") }}
                </Button>
            </div>

            <nav class="mp__counts" :aria-label="t('me.profile.countsLabel')" data-me-counts>
                <RouterLink v-for="count in counts" :key="count.id" :to="count.to" class="mp__count nb-ui-focus-ring-inset" :data-me-stat="count.id">
                    <span class="mp__count-value tabular-nums">{{ count.text }}</span>
                    <span class="mp__count-label">{{ count.label }}</span>
                </RouterLink>
            </nav>

            <p v-if="summary.state.value.kind === 'failed'" class="mp__failed" role="status" data-me-counts-failed>
                {{ t("me.profile.countsFailed") }}
                <Button variant="ghost" size="sm" data-me-counts-retry @click="summary.reload()">{{ t("common.retry") }}</Button>
            </p>
        </SectionCard>
    </div>
</template>

<style scoped>
.mp {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 720px;
}

.mp__identity {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    align-items: start;
    gap: 24px;
}

.mp__avatar {
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.4);
    font-weight: var(--weight-medium);
    line-height: 1;
    user-select: none;
}

.mp__who {
    min-width: 0;
    padding-top: 2px;
}

.mp__name {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.4);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    overflow-wrap: anywhere;
}

.mp__meta {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.mp__edit {
    margin-top: -2px;
    margin-right: -10px;
}

.mp__counts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin-top: 28px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--divider);
}

.mp__count {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 8px 12px;
    border-radius: var(--radius-control);
    color: inherit;
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.mp__count:hover {
    background-color: var(--overlay-item-active);
}

.mp__count-value {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.mp__count-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.mp__failed {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 0 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

@media (max-width: 720px) {
    .mp__identity {
        grid-template-columns: 56px minmax(0, 1fr);
        gap: 16px;
    }

    .mp__avatar {
        width: 56px;
        height: 56px;
    }

    .mp__edit {
        grid-column: 1 / -1;
        margin: 0 0 0 -10px;
        justify-self: start;
    }

    .mp__counts {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 4px;
    }
}
</style>
