<script setup lang="ts">
import {Button, DropdownMenu, IconButton, Separator, Skeleton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {novelsPagePath, NOVELS_LIMITS, type ReadingResumeItem} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";
import {RouterLink, useRouter} from "vue-router";

import {useAppContext} from "../../app-context";
import {listReadingPositions, removeReadingPosition, writeReadingPosition, type ReadingPosition} from "../../host/storage";
import {useNovelsText} from "../../text";
import WorkCover from "../WorkCover.vue";
import {relativeAge, resumeOrdinal} from "./resume";
import {useNarrowViewport} from "./use-narrow-viewport";

interface ResumeRow {
    readonly workId: string;
    readonly position: ReadingPosition;
    readonly item: ReadingResumeItem;
}

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();
const narrow = useNarrowViewport();

/**
 * 进入首页时读一次本机存档，之后的增删都由本组件自己改：槽位的生命周期跟着这份快照走，没有存档就不挂载、不占高度。
 * 取前 20 条与批量接口的上限一致，其余的留在存档里给书架的历史记录用。
 */
const local = listReadingPositions(ctx.storage).slice(0, NOVELS_LIMITS.resumeItemsMax);
const nowMs = Date.now();

/** hydrating：有存档、书名与章名还在路上；ready：水合回来了（可能因移除而一条不剩，只留撤销回执）；hidden：整条不出现。 */
const stage = ref<"hydrating" | "ready" | "hidden">(local.length === 0 ? "hidden" : "hydrating");
const rows = ref<ResumeRow[]>([]);
/** 最近一次移除的一条：撤销把它写回存档。再移除别的会顶掉它，只保留一层。 */
const lastRemoved = ref<ResumeRow | null>(null);

let controller: AbortController | null = null;

const view = computed<"hydrating" | "card" | "receipt">(() => {
    if (stage.value === "hydrating") return "hydrating";
    return rows.value.length > 0 ? "card" : "receipt";
});
const primary = computed(() => rows.value[0] ?? null);
const others = computed(() => rows.value.slice(1));

const sortRows = (list: readonly ResumeRow[]): ResumeRow[] =>
    [...list].sort((a, b) => b.position.updatedAt - a.position.updatedAt || (a.workId < b.workId ? -1 : a.workId > b.workId ? 1 : 0));

const ageText = (row: ResumeRow): string => {
    const age = relativeAge(row.position.updatedAt, nowMs);
    return t(age.key, age.count === undefined ? undefined : {count: age.count});
};

/** 主条的章名：章标题原文；标题为空时退回章序。 */
const chapterText = (row: ResumeRow): string => row.item.chapterTitle || t("resume.chapterOrdinal", {n: String(row.item.chapterIndex)});

/** 下拉单行里的章：有“第N章”写序号，序章之类没有序号的写标题，标题也空才退回已发布章序号。 */
const shortChapterText = (row: ResumeRow): string => {
    const ordinal = resumeOrdinal(row.item);
    return ordinal === null ? chapterText(row) : t("resume.chapterOrdinal", {n: ordinal});
};

const primaryMeta = computed(() => (primary.value === null ? "" : `${primary.value.item.authorName} · ${ageText(primary.value)}`));

/** 下拉项两行：书名是名称，“章 · 多久以前读的”是说明行。 */
const otherItems = computed<DropdownMenuItemData[]>(() =>
    others.value.map((row) => ({
        id: row.workId,
        label: row.item.title,
        description: `${shortChapterText(row)} · ${ageText(row)}`,
        iconClass: "i-lucide-book-open",
    })),
);

function open(row: ResumeRow): void {
    void router.push(novelsPagePath.chapter(row.workId, row.item.chapterId));
}

function selectOther(workId: string): void {
    const row = others.value.find((candidate) => candidate.workId === workId);
    if (row !== undefined) open(row);
}

/** 先删本机存档再收起，撤销时按移除前的内容写回：存档里的 `updatedAt` 原样回去，排位不变。 */
function remove(row: ResumeRow): void {
    removeReadingPosition(ctx.storage, row.workId);
    // 登录用户的记录也在账号里，一并删。这里先收起再等服务端（与历史页“先服务端后本机”不同，条上的移除要马上有反馈）；
    // 服务端删除失败时账号里那份还在，下次拉取会把它写回本机，不为这个弹错（已知限制，Spec 输出 21）
    if (ctx.user.value !== null) serverRemoval = ctx.api.removeReadingPosition(row.workId);
    rows.value = rows.value.filter((candidate) => candidate.workId !== row.workId);
    lastRemoved.value = row;
}

/** 最近一次移除发给服务端的删除请求；撤销后的推送要等它落定，免得删除标记晚到、把刚恢复的位置又盖掉。 */
let serverRemoval: Promise<unknown> | null = null;

function undo(): void {
    const row = lastRemoved.value;
    if (row === null) return;
    // 登录用户：账号里已有比原记录更晚的删除标记，原时间戳会被判为旧而再次删掉，所以按现在重写并推上去，排位随之回到最前
    const restored = ctx.user.value === null ? row : {...row, position: {...row.position, updatedAt: Date.now()}};
    writeReadingPosition(ctx.storage, restored.workId, restored.position);
    if (ctx.user.value !== null) {
        const note = (): void => ctx.noteReadingPosition(restored.workId);
        if (serverRemoval === null) note();
        else void serverRemoval.finally(note);
    }
    rows.value = sortRows([...rows.value, restored]);
    lastRemoved.value = null;
}

async function hydrate(): Promise<void> {
    const own = new AbortController();
    controller = own;
    const res = await ctx.api.resolveReadingResume({items: local.map(({workId, position}) => ({workId, chapterId: position.chapterId}))}, own.signal);
    if (own.signal.aborted) return;
    if (!res.ok) {
        // 首页其余内容不受影响：这一条取不到就不出现，不弹错。
        stage.value = "hidden";
        return;
    }
    // 结果里没有的项（作品不可见、章没了）不显示，也不删本机存档：可能只是暂时下架。顺序按本机的阅读时间，不按接口返回的顺序。
    const byWork = new Map(res.value.items.map((item) => [item.workId, item]));
    rows.value = local.flatMap(({workId, position}) => {
        const item = byWork.get(workId);
        return item === undefined ? [] : [{workId, position, item}];
    });
    stage.value = rows.value.length > 0 ? "ready" : "hidden";
}

onMounted(() => {
    if (stage.value === "hydrating") void hydrate();
});

onBeforeUnmount(() => controller?.abort());
</script>

<template>
    <section v-if="stage !== 'hidden'" class="dr" :aria-label="t('resume.label')" data-discover-resume :data-resume-state="view">
        <Transition name="dr-swap" mode="out-in">
            <div v-if="view === 'hydrating'" key="hydrating" class="dr__body" role="status" aria-busy="true" data-resume-skeleton>
                <span class="sr-only">{{ t("resume.loading") }}</span>
                <div class="dr__main" aria-hidden="true">
                    <div class="dr__cover-skeleton">
                        <Skeleton shape="block" width="100%" height="100%" />
                    </div>
                    <div class="dr__info">
                        <Skeleton shape="text" width="148px" height="22px" />
                        <Skeleton shape="text" width="216px" height="16px" />
                    </div>
                </div>
                <div class="dr__actions" aria-hidden="true">
                    <Skeleton shape="block" width="108px" height="34px" class="dr__cta-skeleton" />
                </div>
            </div>

            <div v-else-if="view === 'card' && primary !== null" :key="`card:${primary.workId}:${primary.item.chapterId}`" class="dr__body" data-resume-card :data-resume-work-id="primary.workId">
                <div class="dr__main">
                    <WorkCover :title="primary.item.title" :author-name="primary.item.authorName" :cover-url="primary.item.coverUrl" :theme-color="primary.item.themeColor" size="xs" />
                    <div class="dr__info">
                        <h2 class="dr__title" data-resume-field="title">{{ primary.item.title }}</h2>
                        <div class="dr__meta">
                            <span class="dr__chapter" data-resume-field="chapter">{{ t("resume.readTo", {chapter: chapterText(primary)}) }}</span>
                            <span class="dr__age" data-resume-field="age">{{ primaryMeta }}</span>
                        </div>
                    </div>
                    <IconButton
                        v-if="narrow"
                        class="dr__remove-narrow"
                        icon-class="i-lucide-x"
                        size="sm"
                        :title="t('resume.remove')"
                        :aria-label="t('resume.removeLabel', {title: primary.item.title})"
                        data-resume-action="remove"
                        @click="remove(primary)"
                    />
                </div>

                <div class="dr__actions">
                    <Button v-if="lastRemoved !== null && !narrow" variant="ghost" size="sm" icon-class="i-lucide-undo-2" data-resume-action="undo" @click="undo">
                        {{ t("resume.undo") }}
                    </Button>

                    <DropdownMenu v-if="others.length > 0" :items="otherItems" align="end" side="bottom" @select="selectOther">
                        <Button variant="ghost" size="md" class="dr__others" :aria-label="t('resume.others')" data-resume-action="others">
                            <span>{{ t("resume.othersCount", {count: others.length}) }}</span>
                            <span class="i-lucide-chevron-down dr__chevron" aria-hidden="true" />
                        </Button>
                    </DropdownMenu>

                    <Button
                        :as="RouterLink"
                        :to="novelsPagePath.chapter(primary.workId, primary.item.chapterId)"
                        variant="primary"
                        size="md"
                        icon-class="i-lucide-book-open"
                        class="dr__cta"
                        data-resume-action="open"
                    >
                        {{ t("resume.open") }}
                    </Button>

                    <div v-if="!narrow" class="dr__remove-wide">
                        <Separator orientation="vertical" class="dr__sep" />
                        <IconButton
                            icon-class="i-lucide-x"
                            size="sm"
                            :title="t('resume.remove')"
                            :aria-label="t('resume.removeLabel', {title: primary.item.title})"
                            data-resume-action="remove"
                            @click="remove(primary)"
                        />
                    </div>
                </div>
            </div>

            <div v-else key="receipt" class="dr__receipt" role="status" data-resume-receipt>
                <span class="dr__receipt-text">{{ t("resume.removed", {title: lastRemoved?.item.title ?? ""}) }}</span>
                <Button variant="secondary" size="sm" icon-class="i-lucide-undo-2" data-resume-action="undo" @click="undo">{{ t("resume.undo") }}</Button>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
/*
 * 外框定高：骨架、在读内容、下一条接棒与最后一条移除后的撤销回执共用这个高度，
 * 所以水合回来、移除、撤销都不推动下面的列表。
 */
.dr {
    --dr-h: 100px;
    box-sizing: border-box;
    height: var(--dr-h);
    margin-bottom: var(--space-8);
    padding: 13px 18px 13px 16px;
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background-color: var(--page-surface);
    box-shadow: var(--shell-card-shadow);
}

.dr__body {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
    height: 100%;
    min-width: 0;
}

.dr__main {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-6);
    min-width: 0;
}

.dr__cover-skeleton {
    flex: none;
    width: 48px;
    height: 72px;
    overflow: hidden;
    border-radius: var(--radius-control);
}

.dr__info {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
    min-width: 0;
}

.dr__title {
    margin: 0;
    overflow: hidden;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 26px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.dr__meta {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    min-width: 0;
}

.dr__chapter {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.dr__age {
    flex: none;
    max-width: 50%;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.dr__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
}

.dr__others {
    gap: var(--space-2);
}

.dr__chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.dr__remove-wide {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-left: var(--space-2);
}

.dr__sep {
    height: 18px;
}

.dr__receipt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 100%;
    padding-inline: var(--space-2);
}

.dr__receipt-text {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 三种内容换手只动不透明度与 4px 位移；进来的慢一点、出去的快一点。 */
.dr-swap-enter-active {
    transition:
        opacity var(--motion-move) var(--ease-layout),
        transform var(--motion-move) var(--ease-layout);
}

.dr-swap-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-dialog-leave),
        transform var(--motion-fast) var(--ease-dialog-leave);
}

.dr-swap-enter-from {
    opacity: 0;
    transform: translateY(4px);
}

.dr-swap-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .dr-swap-enter-from,
    .dr-swap-leave-to {
        transform: none;
    }
}

/* 窄屏：上排是封面、书名与章名、右上角的移除；下排是主按钮与“其余 N 部”。 */
@media (max-width: 720px) {
    .dr {
        --dr-h: 136px;
        margin-bottom: var(--space-7);
        padding: 11px 12px;
    }

    .dr__body {
        flex-direction: column;
        align-items: stretch;
        gap: var(--space-5);
    }

    .dr__main {
        align-items: flex-start;
        gap: var(--space-5);
    }

    .dr__cover-skeleton {
        width: 44px;
        height: 66px;
    }

    .dr__info {
        gap: var(--space-2);
        padding-top: var(--space-1);
    }

    .dr__title {
        font-size: var(--text-lg);
        line-height: 22px;
    }

    .dr__meta {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-1);
    }

    .dr__chapter {
        width: 100%;
        font-size: var(--text-xs);
        line-height: 18px;
    }

    .dr__age {
        max-width: 100%;
        line-height: 16px;
    }

    .dr__remove-narrow {
        flex: none;
        margin-top: calc(var(--space-1) * -1);
        margin-right: calc(var(--space-2) * -1);
    }

    .dr__actions {
        width: 100%;
    }

    .dr__cta {
        flex: 1 1 0;
    }

    .dr__others {
        flex: none;
    }

    .dr__cta-skeleton {
        width: 100%;
    }
}
</style>
