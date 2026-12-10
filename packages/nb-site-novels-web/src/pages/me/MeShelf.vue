<script setup lang="ts">
/**
 * `/me/shelf` 书架：按加入时间倒序分页。行内容照 t01 定稿：封面、书名、作者与进度、状态徽标（只给例外）、相对时间、行尾“移出”。
 *
 * - “有更新”= 读过这本书（有阅读位置）且已发布章数超过读到的章序号；没读过的书不标。
 * - 移出是乐观的：条目立刻消失，接口失败再放回原位并在标题行状态槽里说明；成功后重取计数。
 * - 分页游标是偏移量，移出后再“加载更多”会漏条数，见 `use-paged-list.ts`。
 */
import type {BookshelfItem} from "@notnotype/nb-site-novels-contract/constants";
import {novelsPagePath} from "@notnotype/nb-site-novels-contract/constants";
import {Badge, Button, EmptyState} from "@notnotype/nb-ui/components";
import type {BadgeTone} from "@notnotype/nb-ui/components";
import {computed, onMounted, shallowRef} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../../app-context";
import {useNovelsText} from "../../text";
import {ageText, isoToMs} from "./format";
import MeListFrame from "./MeListFrame.vue";
import MeRow from "./MeRow.vue";
import {useMeSummary} from "./me-summary";
import {usePagedList} from "./use-paged-list";

const PAGE_SIZE = 20;

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();
const summary = useMeSummary();

const list = usePagedList<BookshelfItem>({
    fetch: (cursor, signal) => ctx.api.listBookshelf({...(cursor === null ? {} : {cursor}), limit: PAGE_SIZE}, signal),
    key: (item) => item.workId,
});

const status = shallowRef<{readonly text: string; readonly tone: "neutral" | "danger"}>({text: "", tone: "neutral"});

const failureText = computed(() => (list.failure.value === null ? "" : ctx.formatFailure(list.failure.value)));
const moreFailureText = computed(() => (list.moreFailure.value === null ? "" : `${t("me.list.moreFailed")}${ctx.formatFailure(list.moreFailure.value)}`));
const isEmpty = computed(() => list.phase.value === "ready" && list.items.value.length === 0);

function hasUpdate(item: BookshelfItem): boolean {
    return item.readChapterIndex !== null && item.publishedChapterCount > item.readChapterIndex;
}

/** 状态徽标只给例外：有更新、已完结、暂停、断更；常态“连载中”写进副行。 */
function badgeOf(item: BookshelfItem): {readonly label: string; readonly tone: BadgeTone} | null {
    if (hasUpdate(item)) return {label: t("me.shelf.hasUpdate"), tone: "accent"};
    if (item.serialStatus === "completed") return {label: t("serialStatus.completed"), tone: "success"};
    if (item.serialStatus === "hiatus") return {label: t("serialStatus.hiatus"), tone: "warning"};
    if (item.serialStatus === "dropped") return {label: t("serialStatus.dropped"), tone: "neutral"};
    return null;
}

function subOf(item: BookshelfItem): string {
    const parts = [item.authorName];
    if (item.serialStatus === "ongoing" && !hasUpdate(item)) parts.push(t("serialStatus.ongoing"));
    parts.push(t("me.shelf.chapters", {count: item.publishedChapterCount}));
    return parts.join(" · ");
}

function dateOf(item: BookshelfItem): string {
    return ageText(t, isoToMs(item.lastChapterPublishedAt ?? item.addedAt));
}

async function removeItem(item: BookshelfItem): Promise<void> {
    const restore = list.remove(item.workId);
    if (restore === null) return;
    status.value = {text: "", tone: "neutral"};
    const res = await ctx.api.removeFromBookshelf(item.workId);
    if (res.ok) {
        status.value = {text: t("me.shelf.removed", {title: item.title}), tone: "neutral"};
        void summary.reload();
        return;
    }
    restore();
    status.value = {text: t("me.shelf.removeFailed", {title: item.title, reason: ctx.formatFailure(res.failure)}), tone: "danger"};
}

onMounted(() => {
    void list.load();
});
</script>

<template>
    <MeListFrame
        section="shelf"
        :title="t('me.nav.shelf')"
        :phase="list.phase.value"
        :failure-title="t('me.shelf.loadFailed')"
        :failure-text="failureText"
        :count-text="list.phase.value === 'ready' ? t('me.shelf.count', {count: list.total.value}) : ''"
        :status-text="status.text"
        :status-tone="status.tone"
        :is-empty="isEmpty"
        :has-more="list.hasMore.value"
        :loading-more="list.loadingMore.value"
        :more-failure-text="moreFailureText"
        @retry="list.load()"
        @more="list.loadMore()"
    >
        <MeRow
            v-for="item in list.items.value"
            :key="item.workId"
            :to="novelsPagePath.work(item.workId)"
            :title="item.title"
            :sub="subOf(item)"
            :date="dateOf(item)"
            :cover="{title: item.title, authorName: item.authorName, coverUrl: item.coverUrl, themeColor: item.themeColor}"
            badge-column
            :data-me-work="item.workId"
        >
            <template #badge>
                <Badge v-if="badgeOf(item) !== null" :tone="badgeOf(item)!.tone" variant="soft" size="md" data-me-badge>{{ badgeOf(item)!.label }}</Badge>
            </template>
            <template #action>
                <Button
                    variant="ghost"
                    size="sm"
                    :aria-label="t('me.shelf.removeLabel', {title: item.title})"
                    data-me-remove
                    @click="removeItem(item)"
                >
                    {{ t("me.shelf.remove") }}
                </Button>
            </template>
        </MeRow>

        <template #empty>
            <EmptyState icon-class="i-lucide-bookmark" :title="t('me.shelf.emptyTitle')" :description="t('me.shelf.emptyDesc')" data-me-empty>
                <template #action>
                    <Button variant="secondary" data-me-browse @click="router.push('/')">{{ t("me.browse") }}</Button>
                </template>
            </EmptyState>
        </template>
    </MeListFrame>
</template>
