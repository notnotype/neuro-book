<script setup lang="ts">
/**
 * `/me/history` 阅读历史：登录后读服务端的分页接口（按最近阅读时间倒序），行点进上次读到的章。
 *
 * 删除都先问服务端、成功后再删本机存档（`host/storage.ts`）：反过来的话，服务端没删成时下次同步会把本机已删的记录当成
 * 没同步过的本机新记录推回去。失败就什么都不删、在标题行状态槽里说明，不做离线删除队列（t04 plan 的已知限制）。
 * 清空历史同理：服务端成功后，遍历本机全部存档逐个删掉。
 */
import type {ReadingHistoryItem} from "@notnotype/nb-site-novels-contract/constants";
import {novelsPagePath} from "@notnotype/nb-site-novels-contract/constants";
import {AlertDialog, Button, EmptyState} from "@notnotype/nb-ui/components";
import {computed, onMounted, shallowRef} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../../app-context";
import {listReadingPositions, removeReadingPosition as removeLocalReadingPosition} from "../../host/storage";
import {useNovelsText} from "../../text";
import {ageText} from "./format";
import MeListFrame from "./MeListFrame.vue";
import MeRow from "./MeRow.vue";
import {useMeSummary} from "./me-summary";
import {usePagedList} from "./use-paged-list";

const PAGE_SIZE = 20;

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();
const summary = useMeSummary();

const list = usePagedList<ReadingHistoryItem>({
    fetch: (cursor, signal) => ctx.api.getReadingHistory({...(cursor === null ? {} : {cursor}), limit: PAGE_SIZE}, signal),
    key: (item) => item.workId,
});

const status = shallowRef<{readonly text: string; readonly tone: "neutral" | "danger"}>({text: "", tone: "neutral"});
/** 正在向服务端删的作品：那一行的操作转圈、整行淡一档，别的行照常能点。 */
const removing = shallowRef<ReadonlySet<string>>(new Set());
const clearOpen = shallowRef(false);

const failureText = computed(() => (list.failure.value === null ? "" : ctx.formatFailure(list.failure.value)));
const moreFailureText = computed(() => (list.moreFailure.value === null ? "" : `${t("me.list.moreFailed")}${ctx.formatFailure(list.moreFailure.value)}`));
const isEmpty = computed(() => list.phase.value === "ready" && list.items.value.length === 0);

/** 章名取章标题原文（与首页“继续阅读”主条一致）；标题为空时退回已发布章序号。 */
function chapterText(item: ReadingHistoryItem): string {
    return item.chapterTitle || t("resume.chapterOrdinal", {n: String(item.chapterIndex)});
}

const subOf = (item: ReadingHistoryItem): string => `${item.authorName} · ${t("resume.readTo", {chapter: chapterText(item)})}`;

function setRemoving(workId: string, on: boolean): void {
    const next = new Set(removing.value);
    if (on) next.add(workId);
    else next.delete(workId);
    removing.value = next;
}

async function removeItem(item: ReadingHistoryItem): Promise<void> {
    if (removing.value.has(item.workId)) return;
    setRemoving(item.workId, true);
    status.value = {text: "", tone: "neutral"};
    const res = await ctx.api.removeReadingPosition(item.workId);
    setRemoving(item.workId, false);
    if (!res.ok) {
        status.value = {text: t("me.history.removeFailed", {title: item.title, reason: ctx.formatFailure(res.failure)}), tone: "danger"};
        return;
    }
    removeLocalReadingPosition(ctx.storage, item.workId);
    list.remove(item.workId);
    status.value = {text: t("me.history.removed", {title: item.title}), tone: "neutral"};
    void summary.reload();
}

/** `AlertDialog` 的 `run`：返回 `null` 关框，返回文字就留在框里显示失败原因。 */
async function runClear(): Promise<string | null> {
    const res = await ctx.api.clearReadingPositions();
    if (!res.ok) return ctx.formatFailure(res.failure);
    for (const {workId} of listReadingPositions(ctx.storage)) removeLocalReadingPosition(ctx.storage, workId);
    list.clear();
    status.value = {text: t("me.history.cleared"), tone: "neutral"};
    void summary.reload();
    return null;
}

onMounted(() => {
    void list.load();
});
</script>

<template>
    <div>
        <MeListFrame
            section="history"
            :title="t('me.nav.history')"
            :phase="list.phase.value"
            :failure-title="t('me.history.loadFailed')"
            :failure-text="failureText"
            :count-text="list.phase.value === 'ready' ? t('me.history.count', {count: list.total.value}) : ''"
            :status-text="status.text"
            :status-tone="status.tone"
            :is-empty="isEmpty"
            :has-more="list.hasMore.value"
            :loading-more="list.loadingMore.value"
            :more-failure-text="moreFailureText"
            @retry="list.load()"
            @more="list.loadMore()"
        >
            <template #actions>
                <Button v-if="list.phase.value === 'ready' && !isEmpty" variant="ghost" size="sm" class="me-history__clear" data-me-clear @click="clearOpen = true">
                    {{ t("me.history.clear") }}
                </Button>
            </template>

            <MeRow
                v-for="item in list.items.value"
                :key="item.workId"
                :to="novelsPagePath.chapter(item.workId, item.chapterId)"
                :title="item.title"
                :sub="subOf(item)"
                :date="ageText(t, item.updatedAt)"
                :cover="{title: item.title, authorName: item.authorName, coverUrl: item.coverUrl, themeColor: item.themeColor}"
                :busy="removing.has(item.workId)"
                :data-me-work="item.workId"
            >
                <template #action>
                    <Button
                        variant="ghost"
                        size="sm"
                        :loading="removing.has(item.workId)"
                        :aria-label="t('me.history.removeLabel', {title: item.title})"
                        data-me-remove
                        @click="removeItem(item)"
                    >
                        {{ t("me.history.remove") }}
                    </Button>
                </template>
            </MeRow>

            <template #empty>
                <EmptyState icon-class="i-lucide-history" :title="t('me.history.emptyTitle')" :description="t('me.history.emptyDesc')" data-me-empty>
                    <template #action>
                        <Button variant="secondary" data-me-browse @click="router.push('/')">{{ t("me.browse") }}</Button>
                    </template>
                </EmptyState>
            </template>
        </MeListFrame>

        <AlertDialog
            v-model:open="clearOpen"
            :title="t('me.history.clearTitle')"
            :description="t('me.history.clearDesc')"
            :confirm-label="t('me.history.clearConfirm')"
            :run="runClear"
        />
    </div>
</template>

<style scoped>
/* 标题行右端的按钮靠内边距留出的点击面，文字与右边的卡片边对齐。 */
.me-history__clear {
    margin-right: -10px;
}
</style>
