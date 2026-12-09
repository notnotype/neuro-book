<script setup lang="ts">
/**
 * 书籍详情页原型（嵌入站点 1160px 容器中）。
 * - 版式 A（layout="a"）：单列纵排。头区铺满 1160px（左素纸护封、中主信息与动作、右静默数据列）；
 *   目录铺满 1160px 三列等高网格；作品评论位于目录下方并默认折叠收起。
 * - 版式 B（layout="b"）：桌面两栏（336px 粘性左扉 + 伸缩右栏），右栏以 Tabs 切换常驻目录与作品评论。
 * - 窄屏（<= 720px）两种版式均退回单列。
 * - 全部交互元件消费 nb-ui，不写裸原生按钮或字面颜色。
 */
import {
    Badge,
    Button,
    Collapsible,
    CopyButton,
    Progress,
    SegmentedControl,
    Separator,
    Tabs,
} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue, TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import NovelsReadingComments from "./NovelsReadingComments.vue";
import NovelsReadingCover from "./NovelsReadingCover.vue";
import {
    aiDisclosureIcon,
    aiDisclosureLabel,
    buildVolumeGroups,
    formatCount,
    formatWordCount,
    serialStatusLabel,
    serialStatusTone,
    sliceVolumeChapters,
    type ReaderRole,
    type ReadingRecord,
    type SampleCommentThread,
    type SampleWork,
    type WorkLayoutVariant,
} from "./model";

const props = defineProps<{
    readonly work: SampleWork;
    readonly layout: WorkLayoutVariant;
    readonly role: ReaderRole;
    readonly inShelf: boolean;
    readonly shelfCount: number;
    readonly readingRecord: ReadingRecord | null;
    readonly comments: readonly SampleCommentThread[];
}>();

const commentDraft = defineModel<string>("commentDraft", {default: ""});

const emit = defineEmits<{
    (event: "start-reading", chapterId: string): void;
    (event: "toggle-shelf"): void;
    (event: "submit-comment", body: string): void;
    (event: "reply-comment", payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void;
    (event: "require-login", reason: string): void;
    (event: "back-home"): void;
}>();

const reversed = ref(false);
const openVolumes = ref<Record<string, boolean>>({});
const fullVolumes = ref<Record<string, boolean>>({});
/** 版式 A：作品评论位于目录下方，默认收起。 */
const commentsExpanded = ref(false);
/** 版式 B：右栏标签页默认停留在目录。 */
const activeRightTab = ref("toc");

const sortOptions: SegmentedControlOption[] = [
    {value: "asc", label: "正序", testId: "toc-sort-asc"},
    {value: "desc", label: "倒序", testId: "toc-sort-desc"},
];

const firstChapter = computed(() => props.work.chapters[0] ?? null);
const latestChapter = computed(() => props.work.chapters[props.work.chapters.length - 1] ?? null);
const resumeTarget = computed(() => {
    if (props.readingRecord === null) return firstChapter.value;
    return props.work.chapters.find((ch) => ch.id === props.readingRecord?.chapterId) ?? firstChapter.value;
});

const primaryCtaLabel = computed(() => {
    if (props.readingRecord !== null) {
        return `继续阅读 第${props.readingRecord.chapterIndex}章`;
    }
    return "开始阅读";
});

const recentChapterLimit = computed(() => (props.layout === "a" ? 9 : 8));

const volumeGroups = computed(() => buildVolumeGroups(props.work, reversed.value));

const recordVolumeId = computed(() => {
    if (props.readingRecord === null) return null;
    return props.work.chapters.find((ch) => ch.id === props.readingRecord?.chapterId)?.volumeId ?? null;
});

const allExpanded = computed(
    () =>
        volumeGroups.value.length > 0 &&
        volumeGroups.value.every((group) => openVolumes.value[group.id] === true && (!group.isLatestVolume || fullVolumes.value[group.id] === true)),
);

const rightTabs = computed<TabsItem[]>(() => [
    {
        value: "toc",
        label: `目录 ${props.work.chapters.length}`,
        id: "nr-work-tab-toc",
        controls: "nr-work-panel-toc",
        attrs: {"data-work-tab": "toc"},
    },
    {
        value: "comments",
        label: props.work.commentsEnabled ? `作品评论 ${props.comments.length}` : "作品评论",
        id: "nr-work-tab-comments",
        controls: "nr-work-panel-comments",
        attrs: {"data-work-tab": "comments"},
    },
]);

function resetVolumeExpansion(): void {
    const groups = buildVolumeGroups(props.work, false);
    const nextOpen: Record<string, boolean> = {};
    for (const group of groups) {
        nextOpen[group.id] = group.isLatestVolume;
    }
    openVolumes.value = nextOpen;
    fullVolumes.value = {};
    reversed.value = false;
    commentsExpanded.value = false;
    activeRightTab.value = "toc";
}

watch(
    () => props.work.id,
    () => {
        resetVolumeExpansion();
    },
    {immediate: true},
);

function setVolumeOpen(volumeId: string, open: boolean): void {
    openVolumes.value = {...openVolumes.value, [volumeId]: open};
}

function expandVolumeFull(volumeId: string): void {
    fullVolumes.value = {...fullVolumes.value, [volumeId]: true};
}

function toggleAllVolumes(): void {
    const target = !allExpanded.value;
    const nextOpen: Record<string, boolean> = {};
    const nextFull: Record<string, boolean> = {};
    for (const group of volumeGroups.value) {
        nextOpen[group.id] = target;
        nextFull[group.id] = target;
    }
    openVolumes.value = nextOpen;
    fullVolumes.value = nextFull;
}

function updateSort(val: SegmentedControlValue): void {
    if (val === "asc" || val === "desc") {
        reversed.value = val === "desc";
    }
}

function triggerPrimaryReading(): void {
    if (resumeTarget.value === null) return;
    emit("start-reading", resumeTarget.value.id);
}
</script>

<template>
    <div class="nr-work" :class="`nr-work--${layout}`" :data-work-page="work.id" :data-work-layout="layout">
        <div class="nr-work__crumb select-none">
            <Button variant="ghost" size="sm" icon-class="i-lucide-arrow-left" data-work-action="back-home" @click="emit('back-home')">
                书库首页
            </Button>
        </div>

        <!-- 主体容器：A 版单列纵排；B 版桌面两栏（左粘性扉页 + 右标签内容） -->
        <div class="nr-work__grid">
            <!-- 作品头区纸面 -->
            <section class="nr-paper-card nr-hero" aria-labelledby="nr-work-title" data-work-hero>
                <div class="nr-hero__body">
                    <div class="nr-hero__identity">
                        <div class="nr-hero__cover">
                            <NovelsReadingCover
                                :title="work.title"
                                :subtitle="work.subtitle"
                                :author-name="work.authorName"
                                :size="layout === 'b' ? 'md' : 'lg'"
                            />
                        </div>
                        <div class="nr-hero__head-meta">
                            <div class="nr-hero__titles">
                                <h1 id="nr-work-title" class="nr-hero__title select-text">{{ work.title }}</h1>
                                <p v-if="work.subtitle" class="nr-hero__subtitle">{{ work.subtitle }}</p>
                            </div>

                            <div class="nr-hero__byline select-none">
                                <span class="nr-hero__author">{{ work.authorName }}</span>
                                <Badge tone="neutral" variant="outline" size="sm" :icon-class="aiDisclosureIcon(work.aiDisclosure)">
                                    {{ aiDisclosureLabel(work.aiDisclosure) }}
                                </Badge>
                                <Badge :tone="serialStatusTone(work.serialStatus)" variant="soft" size="sm" dot>
                                    {{ serialStatusLabel(work.serialStatus) }}
                                </Badge>
                                <Badge v-if="!work.commentsEnabled" tone="neutral" variant="soft" size="sm" icon-class="i-lucide-message-square-off">
                                    评论已关闭
                                </Badge>
                            </div>
                        </div>

                        <div v-if="layout === 'a'" class="nr-hero__extra">
                            <p class="nr-hero__synopsis select-text">{{ work.synopsis }}</p>

                            <div class="nr-hero__tags select-none">
                                <Badge v-for="tag in work.tags" :key="tag" tone="neutral" variant="soft" size="sm">
                                    {{ tag }}
                                </Badge>
                            </div>

                            <div class="nr-hero__actions select-none">
                                <Button
                                    variant="primary"
                                    size="lg"
                                    icon-class="i-lucide-book-open"
                                    :disabled="resumeTarget === null"
                                    data-work-action="primary-read"
                                    @click="triggerPrimaryReading"
                                >
                                    {{ primaryCtaLabel }}
                                </Button>
                                <Button
                                    :variant="inShelf ? 'subtle' : 'secondary'"
                                    size="lg"
                                    :icon-class="inShelf ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'"
                                    :aria-pressed="inShelf"
                                    data-work-action="toggle-shelf"
                                    @click="emit('toggle-shelf')"
                                >
                                    <span>{{ inShelf ? "已在书架" : "加入书架" }}</span>
                                    <span class="nr-btn-count tabular-nums" data-work-shelf-count>{{ formatCount(shelfCount) }}</span>
                                </Button>
                                <CopyButton :text="work.shareUrl" label="复制链接" data-work-action="copy-link" />
                            </div>
                        </div>
                    </div>

                    <!-- A 版右侧安静数据与续读进度轨 -->
                    <template v-if="layout === 'a'">
                        <Separator orientation="vertical" class="nr-hero__vline" />
                        <aside class="nr-hero__facts select-none" aria-label="作品概览">
                            <div v-if="readingRecord !== null" class="nr-progress-block" data-work-progress>
                                <div class="nr-progress-block__head">
                                    <span class="nr-fact__label">上次读至</span>
                                    <span class="nr-progress-block__pct tabular-nums">{{ readingRecord.progressPercent }}%</span>
                                </div>
                                <Progress :model-value="readingRecord.progressPercent" :max="100" size="sm" tone="accent" />
                                <span class="nr-progress-block__chapter">{{ readingRecord.chapterTitle }}</span>
                            </div>

                            <Separator v-if="readingRecord !== null" />

                            <dl class="nr-facts-list tabular-nums">
                                <div class="nr-fact">
                                    <dt class="nr-fact__label">全书字数</dt>
                                    <dd class="nr-fact__value">{{ formatWordCount(work.wordCount) }}</dd>
                                </div>
                                <div class="nr-fact">
                                    <dt class="nr-fact__label">已发布</dt>
                                    <dd class="nr-fact__value">{{ work.chapters.length }} 章</dd>
                                </div>
                                <div class="nr-fact">
                                    <dt class="nr-fact__label">最近更新</dt>
                                    <dd class="nr-fact__value">{{ work.updatedAt }}</dd>
                                </div>
                            </dl>
                        </aside>
                    </template>

                    <!-- B 版左栏纵向排布的简介、进度与主次动作 -->
                    <template v-else>
                        <p class="nr-hero__synopsis select-text">{{ work.synopsis }}</p>

                        <div class="nr-hero__tags select-none">
                            <Badge v-for="tag in work.tags" :key="tag" tone="neutral" variant="soft" size="sm">
                                {{ tag }}
                            </Badge>
                        </div>

                        <div v-if="readingRecord !== null" class="nr-progress-block select-none" data-work-progress>
                            <div class="nr-progress-block__head">
                                <span class="nr-fact__label">{{ readingRecord.chapterTitle }}</span>
                                <span class="nr-progress-block__pct tabular-nums">{{ readingRecord.progressPercent }}%</span>
                            </div>
                            <Progress :model-value="readingRecord.progressPercent" :max="100" size="sm" tone="accent" />
                        </div>

                        <div class="nr-hero__actions nr-hero__actions--stack select-none">
                            <Button
                                variant="primary"
                                size="lg"
                                block
                                icon-class="i-lucide-book-open"
                                :disabled="resumeTarget === null"
                                data-work-action="primary-read"
                                @click="triggerPrimaryReading"
                            >
                                {{ primaryCtaLabel }}
                            </Button>
                            <div class="nr-hero__sub-actions">
                                <Button
                                    :variant="inShelf ? 'subtle' : 'secondary'"
                                    size="md"
                                    block
                                    :icon-class="inShelf ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'"
                                    :aria-pressed="inShelf"
                                    data-work-action="toggle-shelf"
                                    @click="emit('toggle-shelf')"
                                >
                                    <span>{{ inShelf ? "已在书架" : "加入书架" }}</span>
                                    <span class="nr-btn-count tabular-nums" data-work-shelf-count>{{ formatCount(shelfCount) }}</span>
                                </Button>
                                <CopyButton :text="work.shareUrl" icon-only label="复制链接" data-work-action="copy-link" />
                            </div>
                        </div>

                        <Separator />

                        <dl class="nr-facts-list nr-facts-list--compact tabular-nums select-none">
                            <div class="nr-fact">
                                <dt class="nr-fact__label">字数</dt>
                                <dd class="nr-fact__value">{{ formatWordCount(work.wordCount) }}</dd>
                            </div>
                            <div class="nr-fact">
                                <dt class="nr-fact__label">章节</dt>
                                <dd class="nr-fact__value">{{ work.chapters.length }} 章</dd>
                            </div>
                            <div class="nr-fact">
                                <dt class="nr-fact__label">更新</dt>
                                <dd class="nr-fact__value">{{ work.updatedAt }}</dd>
                            </div>
                        </dl>
                    </template>
                </div>
            </section>

            <!-- 内容区：B 版用 Tabs 切目录与作品评论；A 版目录常驻、评论在下方独立折叠卡 -->
            <div class="nr-work__content">
                <section class="nr-paper-card nr-section-panel" :aria-label="layout === 'b' ? '目录与评论' : '章节目录'">
                    <template v-if="layout === 'b'">
                        <div class="nr-panel-tabs select-none">
                            <Tabs v-model="activeRightTab" :items="rightTabs" aria-label="作品内容导航" />
                        </div>
                    </template>
                    <template v-else>
                        <div class="nr-section-head select-none">
                            <div class="nr-section-head__title-row">
                                <h2 class="nr-section-title">目录</h2>
                                <span class="nr-section-count tabular-nums">共 {{ work.chapters.length }} 章</span>
                            </div>
                            <div class="nr-section-head__tools">
                                <SegmentedControl
                                    :model-value="reversed ? 'desc' : 'asc'"
                                    :options="sortOptions"
                                    variant="raised"
                                    size="xs"
                                    aria-label="目录排序"
                                    data-work-toc-sort
                                    @update:model-value="updateSort"
                                />
                                <Button variant="ghost" size="sm" data-work-action="toggle-all-volumes" @click="toggleAllVolumes">
                                    {{ allExpanded ? "全部收起" : "展开全部" }}
                                </Button>
                            </div>
                        </div>
                        <Separator />
                    </template>

                    <!-- 目录主体 -->
                    <div
                        v-show="layout === 'a' || activeRightTab === 'toc'"
                        id="nr-work-panel-toc"
                        :role="layout === 'b' ? 'tabpanel' : undefined"
                        :aria-labelledby="layout === 'b' ? 'nr-work-tab-toc' : undefined"
                        class="nr-toc"
                        data-work-toc
                    >
                        <div class="nr-toc__bar select-none">
                            <div v-if="latestChapter !== null" class="nr-toc__latest">
                                <span class="nr-toc__latest-label">最新</span>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    class="nr-toc__latest-btn"
                                    :data-toc-latest="latestChapter.id"
                                    @click="emit('start-reading', latestChapter.id)"
                                >
                                    <span class="nr-truncate">{{ latestChapter.title }}</span>
                                </Button>
                                <span class="nr-toc__latest-date tabular-nums">{{ latestChapter.publishedAt }}</span>
                            </div>
                            <div v-if="layout === 'b'" class="nr-section-head__tools">
                                <SegmentedControl
                                    :model-value="reversed ? 'desc' : 'asc'"
                                    :options="sortOptions"
                                    variant="raised"
                                    size="xs"
                                    aria-label="目录排序"
                                    data-work-toc-sort
                                    @update:model-value="updateSort"
                                />
                                <Button variant="ghost" size="sm" data-work-action="toggle-all-volumes" @click="toggleAllVolumes">
                                    {{ allExpanded ? "全部收起" : "展开全部" }}
                                </Button>
                            </div>
                        </div>

                        <div class="nr-volumes">
                            <template v-for="(group, gIdx) in volumeGroups" :key="group.id">
                                <Separator v-if="gIdx > 0" />
                                <Collapsible
                                    :open="openVolumes[group.id] === true"
                                    class="nr-volume"
                                    :data-volume-id="group.id"
                                    @update:open="setVolumeOpen(group.id, $event)"
                                >
                                    <template #trigger>
                                        <Button
                                            variant="ghost"
                                            size="md"
                                            block
                                            focus-ring="inset"
                                            class="nr-volume__trigger"
                                            :data-volume-toggle="group.id"
                                        >
                                            <span class="nr-volume__left">
                                                <span
                                                    class="i-lucide-chevron-right nr-chevron"
                                                    :class="{'is-open': openVolumes[group.id] === true}"
                                                    aria-hidden="true"
                                                />
                                                <span class="nr-volume__title">{{ group.title }}</span>
                                                <Badge
                                                    v-if="recordVolumeId === group.id && readingRecord !== null"
                                                    tone="accent"
                                                    variant="soft"
                                                    size="sm"
                                                >
                                                    读至第{{ readingRecord.chapterIndex }}章
                                                </Badge>
                                            </span>
                                            <span class="nr-volume__meta tabular-nums">
                                                {{ group.totalCount }} 章
                                            </span>
                                        </Button>
                                    </template>

                                    <div class="nr-volume__body">
                                        <div
                                            v-if="
                                                group.isLatestVolume &&
                                                !reversed &&
                                                sliceVolumeChapters(group.chapters, fullVolumes[group.id] === true, recentChapterLimit, reversed).hiddenCount > 0
                                            "
                                            class="nr-volume__more select-none"
                                        >
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                icon-class="i-lucide-chevrons-up-down"
                                                :data-volume-expand-all="group.id"
                                                @click="expandVolumeFull(group.id)"
                                            >
                                                展开本卷较早的
                                                {{ sliceVolumeChapters(group.chapters, false, recentChapterLimit, reversed).hiddenCount }}
                                                章
                                            </Button>
                                        </div>

                                        <div class="nr-chapter-grid" :class="`nr-chapter-grid--${layout}`">
                                            <Button
                                                v-for="chapter in sliceVolumeChapters(
                                                    group.chapters,
                                                    !group.isLatestVolume || fullVolumes[group.id] === true,
                                                    recentChapterLimit,
                                                    reversed,
                                                ).visible"
                                                :key="chapter.id"
                                                :variant="readingRecord?.chapterId === chapter.id ? 'subtle' : 'ghost'"
                                                size="md"
                                                block
                                                focus-ring="inset"
                                                class="nr-chapter-row"
                                                :class="{'is-current': readingRecord?.chapterId === chapter.id}"
                                                :data-toc-chapter="chapter.id"
                                                @click="emit('start-reading', chapter.id)"
                                            >
                                                <span class="nr-chapter-row__grid">
                                                    <span class="nr-chapter-row__title nr-truncate">{{ chapter.title }}</span>
                                                    <span class="nr-chapter-row__words tabular-nums">{{ formatCount(chapter.wordCount) }}字</span>
                                                    <span class="nr-chapter-row__date tabular-nums">{{ chapter.publishedAt.slice(5, 10) }}</span>
                                                </span>
                                            </Button>
                                        </div>

                                        <div
                                            v-if="
                                                group.isLatestVolume &&
                                                reversed &&
                                                sliceVolumeChapters(group.chapters, fullVolumes[group.id] === true, recentChapterLimit, reversed).hiddenCount > 0
                                            "
                                            class="nr-volume__more select-none"
                                        >
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                icon-class="i-lucide-chevrons-up-down"
                                                :data-volume-expand-all="group.id"
                                                @click="expandVolumeFull(group.id)"
                                            >
                                                展开本卷较早的
                                                {{ sliceVolumeChapters(group.chapters, false, recentChapterLimit, reversed).hiddenCount }}
                                                章
                                            </Button>
                                        </div>
                                    </div>
                                </Collapsible>
                            </template>
                        </div>
                    </div>

                    <!-- B 版右栏：作品评论标签面板 -->
                    <div
                        v-if="layout === 'b' && activeRightTab === 'comments'"
                        id="nr-work-panel-comments"
                        role="tabpanel"
                        aria-labelledby="nr-work-tab-comments"
                        class="nr-work-comments-wrap"
                    >
                        <div class="nr-comments-column">
                            <NovelsReadingComments
                                v-model:draft="commentDraft"
                                scope="work"
                                :threads="comments"
                                :comments-enabled="work.commentsEnabled"
                                :role="role"
                                placeholder="写下对这部作品的想法…"
                                @submit="emit('submit-comment', $event)"
                                @reply="emit('reply-comment', $event)"
                                @require-login="emit('require-login', $event)"
                            />
                        </div>
                    </div>
                </section>

                <!-- A 版：作品评论独立放在目录下方，默认收起 -->
                <section v-if="layout === 'a'" class="nr-paper-card nr-comments-card" aria-label="作品评论">
                    <Collapsible v-model:open="commentsExpanded">
                        <template #trigger>
                            <Button
                                variant="ghost"
                                size="lg"
                                block
                                focus-ring="inset"
                                class="nr-comments-card__trigger"
                                data-work-tab="comments"
                            >
                                <span class="nr-section-head__title-row">
                                    <span class="nr-section-title">作品评论</span>
                                    <Badge v-if="work.commentsEnabled" tone="neutral" variant="soft" size="sm">
                                        <span class="tabular-nums">{{ comments.length }}</span>
                                    </Badge>
                                    <Badge v-else tone="neutral" variant="soft" size="sm">已关闭</Badge>
                                </span>
                                <span class="nr-comments-card__toggle">
                                    <span>{{ commentsExpanded ? "收起" : "展开查看" }}</span>
                                    <span class="i-lucide-chevron-right nr-chevron" :class="{'is-open': commentsExpanded}" aria-hidden="true" />
                                </span>
                            </Button>
                        </template>

                        <div class="nr-comments-card__body">
                            <Separator />
                            <div class="nr-comments-column nr-comments-column--spaced">
                                <NovelsReadingComments
                                    v-model:draft="commentDraft"
                                    scope="work"
                                    :threads="comments"
                                    :comments-enabled="work.commentsEnabled"
                                    :role="role"
                                    placeholder="写下对这部作品的想法…"
                                    @submit="emit('submit-comment', $event)"
                                    @reply="emit('reply-comment', $event)"
                                    @require-login="emit('require-login', $event)"
                                />
                            </div>
                        </div>
                    </Collapsible>
                </section>
            </div>
        </div>
    </div>
</template>

<style scoped>
.nr-work {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
    max-width: 1160px;
    margin: 0 auto;
    padding: 20px var(--space-6) 48px;
}

.nr-work__crumb {
    display: flex;
    align-items: center;
    margin-left: calc(var(--space-4) * -1);
}

.nr-work__grid {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
}

.nr-work--b .nr-work__grid {
    display: grid;
    grid-template-columns: 336px minmax(0, 1fr);
    align-items: start;
    gap: 24px;
}

.nr-work__content {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
}

.nr-paper-card {
    background-color: var(--panel-surface);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    min-width: 0;
}

/* ---- 头区 ---- */
.nr-hero {
    padding: 28px;
}

.nr-work--b .nr-hero {
    position: sticky;
    top: 76px;
    padding: 24px;
}

.nr-hero__body {
    display: flex;
    align-items: stretch;
    gap: 28px;
    min-width: 0;
}

.nr-work--b .nr-hero__body {
    flex-direction: column;
    gap: 18px;
}

.nr-hero__identity {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 24px;
    row-gap: 12px;
    align-items: start;
    flex: 1 1 0;
    min-width: 0;
}

.nr-hero__cover {
    grid-row: 1 / span 2;
    grid-column: 1;
}

.nr-hero__head-meta {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.nr-hero__extra {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.nr-work--b .nr-hero__identity {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.nr-work--b .nr-hero__cover {
    grid-row: auto;
    grid-column: auto;
}

.nr-hero__titles {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.nr-hero__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-medium);
    line-height: 1.25;
    color: var(--page-ink);
}

.nr-hero__subtitle {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 20px;
    color: var(--text-muted);
}

.nr-hero__byline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
}

.nr-hero__author {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.nr-hero__synopsis {
    margin: 2px 0 0;
    max-width: 38em;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 1.65;
    color: var(--text-secondary);
}

.nr-hero__tags {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
}

.nr-hero__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-5);
    padding-top: var(--space-3);
}

.nr-hero__actions--stack {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-4);
    padding-top: var(--space-2);
}

.nr-hero__sub-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-4);
}

.nr-btn-count {
    margin-left: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
}

.nr-hero__vline {
    height: auto;
    align-self: stretch;
    margin: var(--space-2) 0;
}

.nr-hero__facts {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 16px;
    width: 224px;
    flex: none;
}

.nr-progress-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nr-progress-block__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    min-width: 0;
}

.nr-progress-block__pct {
    flex: none;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nr-progress-block__chapter {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nr-facts-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
}

.nr-fact {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    line-height: 20px;
}

.nr-fact__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nr-fact__value {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
}

/* ---- 目录与评论卡 ---- */
.nr-section-panel {
    display: flex;
    flex-direction: column;
}

.nr-panel-tabs {
    padding: var(--space-3) 24px 0;
}

.nr-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 16px 28px;
}

.nr-section-head__title-row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.nr-section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    color: var(--page-ink);
}

.nr-section-count {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-section-head__tools {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex: none;
}

.nr-toc {
    display: flex;
    flex-direction: column;
    padding: 8px 20px 20px;
}

.nr-work--b .nr-toc {
    padding: 12px 16px 20px;
}

.nr-toc__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4) var(--space-5);
}

.nr-toc__latest {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 220px;
}

.nr-toc__latest-label {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nr-toc__latest-btn {
    min-width: 0;
    max-width: 100%;
    justify-content: flex-start;
}

.nr-toc__latest-date {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-volumes {
    display: flex;
    flex-direction: column;
}

.nr-volume {
    display: flex;
    flex-direction: column;
}

.nr-volume__trigger {
    justify-content: space-between;
    min-height: 44px;
    padding-inline: var(--space-4);
}

.nr-volume__left {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
}

.nr-volume__title {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nr-volume__meta {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-chevron {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.nr-chevron.is-open {
    transform: rotate(90deg);
}

.nr-volume__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-2) 0 var(--space-5);
}

.nr-volume__more {
    display: flex;
    justify-content: flex-start;
    padding-inline: var(--space-2);
}

.nr-chapter-grid {
    display: grid;
    gap: var(--space-2) var(--space-5);
}

.nr-chapter-grid--a {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.nr-chapter-grid--b {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

.nr-chapter-row {
    justify-content: flex-start;
    min-height: 40px;
    padding-inline: var(--space-4);
}

.nr-chapter-row__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 56px 42px;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    min-width: 0;
    text-align: left;
}

.nr-chapter-row__title {
    font-weight: var(--weight-normal);
    color: var(--text-main);
}

.nr-chapter-row.is-current .nr-chapter-row__title {
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nr-chapter-row__words,
.nr-chapter-row__date {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    text-align: right;
    white-space: nowrap;
}

.nr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 作品评论折叠卡（A 版）与标签体（B 版） ---- */
.nr-comments-card {
    padding: var(--space-3) var(--space-4);
}

.nr-comments-card__trigger {
    justify-content: space-between;
    min-height: 44px;
    padding-inline: var(--space-5);
}

.nr-comments-card__toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-comments-card__body {
    padding: var(--space-2) var(--space-5) var(--space-5);
}

.nr-work-comments-wrap {
    padding: 20px 24px 28px;
}

.nr-comments-column {
    max-width: 720px;
}

.nr-comments-column--spaced {
    padding-top: 20px;
}

/* ---- 响应式收敛（容器宽度 / 视口 <= 1024 与 <= 720） ---- */
@container ns-shell (max-width: 1040px) {
    .nr-hero__body {
        flex-direction: column;
        gap: 20px;
    }

    .nr-hero__vline {
        display: none;
    }

    .nr-hero__facts {
        width: 100%;
    }

    .nr-facts-list {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-5);
    }

    .nr-fact {
        flex-direction: column;
        gap: 2px;
    }

    .nr-chapter-grid--a {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container ns-shell (max-width: 720px) {
    .nr-work {
        padding: var(--space-4) var(--space-5) 32px;
        gap: var(--space-4);
    }

    .nr-work--b .nr-work__grid {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-5);
    }

    .nr-work--b .nr-hero {
        position: static;
    }

    .nr-hero {
        padding: var(--space-6);
    }

    .nr-hero__identity,
    .nr-work--b .nr-hero__identity {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: start;
        gap: var(--space-5);
    }

    .nr-hero__cover {
        grid-row: 1;
        grid-column: 1;
    }

    .nr-hero__head-meta {
        grid-row: 1;
        grid-column: 2;
    }

    .nr-hero__extra {
        grid-row: 2;
        grid-column: 1 / -1;
    }

    .nr-hero__title {
        font-size: 24px;
    }

    .nr-hero__actions {
        width: 100%;
        gap: var(--space-4);
    }

    .nr-hero__actions > :first-child {
        width: 100%;
    }
    .nr-section-head {
        padding: var(--space-5) var(--space-6);
    }

    .nr-panel-tabs {
        padding: var(--space-2) var(--space-5) 0;
    }

    .nr-toc,
    .nr-work--b .nr-toc {
        padding: var(--space-3) var(--space-3) var(--space-5);
    }

    .nr-toc__bar {
        padding: var(--space-2) var(--space-3) var(--space-4);
    }

    .nr-toc__latest-date {
        display: none;
    }

    .nr-chapter-grid--a,
    .nr-chapter-grid--b {
        grid-template-columns: minmax(0, 1fr);
    }

    .nr-chapter-row {
        min-height: 44px;
    }

    .nr-chapter-row__grid {
        grid-template-columns: minmax(0, 1fr) 56px;
    }

    .nr-chapter-row__date {
        display: none;
    }

    .nr-comments-card {
        padding: var(--space-2);
    }

    .nr-comments-card__trigger {
        padding-inline: var(--space-4);
    }

    .nr-comments-card__body {
        padding: var(--space-2) var(--space-4) var(--space-5);
    }

    .nr-work-comments-wrap {
        padding: var(--space-5) var(--space-6) var(--space-6);
    }
}

@media (prefers-reduced-motion: reduce) {
    .nr-chevron {
        transition-duration: 0ms;
    }
}
</style>
