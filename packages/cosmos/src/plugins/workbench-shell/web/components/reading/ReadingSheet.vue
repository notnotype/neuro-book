<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";

import {Button, IconButton, ModalDialog, ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";

import {READING_LINE_HEIGHT_VALUES, READING_WIDTH_VALUES} from "cosmos/shared/preferences";
import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {ClusterSiblingSummary} from "cosmos/plugins/workbench-shell/shared/dto";

import type {ReadingRequest, Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";
import ResearchPanel from "../panels/ResearchPanel.vue";
import {articleSections} from "./article-sections";
import ArticleReader from "./ArticleReader.vue";
import BriefReader from "./BriefReader.vue";
import {flipVariables, SHEET_HEIGHT, SHEET_WIDTH} from "./flip";
import {loadReadingDetail} from "./reading-detail";
import type {ReadingDetail} from "./reading-detail";
import ReadingCapsule from "./ReadingCapsule.vue";
import ReadingToc from "./ReadingToc.vue";
import TopicReader from "./TopicReader.vue";
import VocabReader from "./VocabReader.vue";

const props = defineProps<{
    workbench: Workbench;
}>();

const text = useCosmosText();

const open = computed(() => props.workbench.reading.value !== null);
// 关闭时面板还在收回去，内容要留到下一次打开才换。
const request = shallowRef<ReadingRequest | null>(null);
const detail = shallowRef<ReadingDetail | null>(null);
const failure = ref("");
const flip = shallowRef<Record<string, string>>({});
const now = ref(Date.now());
let latestLoad = 0;

const size = computed<"sm" | "md" | "lg">({
    get() {
        const px = props.workbench.preferences.value.readingFontSize;
        if (px <= 15) return "sm";
        if (px >= 19) return "lg";
        return "md";
    },
    set(next) {
        const targetPx = next === "sm" ? 15 : next === "lg" ? 20 : 17;
        void props.workbench.updatePreferences({readingFontSize: targetPx});
    },
});
const readingStyle = computed(() => {
    const prefs = props.workbench.preferences.value;
    return {
        "--cosmos-reading-size": `${String(prefs.readingFontSize)}px`,
        "--cosmos-reading-leading": READING_LINE_HEIGHT_VALUES[prefs.readingLineHeight],
        maxWidth: READING_WIDTH_VALUES[prefs.readingWidth],
    };
});
const sizeOptions = computed<readonly ViewSwitchOption[]>(() => [
    {value: "sm", label: text.t("sheet.sizeSm")},
    {value: "md", label: text.t("sheet.sizeMd")},
    {value: "lg", label: text.t("sheet.sizeLg")},
]);

function selectSize(value: ViewSwitchValue): void {
    if (value === "sm" || value === "md" || value === "lg") size.value = value;
}

const researchOpen = ref(false);
const scroller = ref<HTMLElement | null>(null);
const content = ref<HTMLElement | null>(null);
const activeSection = ref("");
const progress = ref(0);
const scrolled = ref(false);
const activeArticleId = ref<string | null>(null);

// 阅读会话埋点状态：打开上报 open，滚动到 >= 60% 即时记深度正反馈并标已读，关闭/切换时收口停留时长与秒关信号。
let readSessionItemId: string | null = null;
let readOpenedAt = 0;
let readMaxRatio = 0;
let readDeepReported = false;

function flushReadSession(): void {
    if (readSessionItemId === null) return;
    const itemId = readSessionItemId;
    const dwellMs = Math.max(0, Date.now() - readOpenedAt);
    const scrollRatio = Math.min(1, Math.max(0, readMaxRatio));
    const alreadyDeep = readDeepReported;
    readSessionItemId = null;
    readOpenedAt = 0;
    readMaxRatio = 0;
    readDeepReported = false;
    if (alreadyDeep) return;
    if (scrollRatio >= 0.6 || dwellMs >= 45_000) {
        props.workbench.reportReadingEvent({itemId, eventType: "read_progress", dwellMs, scrollRatio});
    } else if (dwellMs > 0 && dwellMs < 5_000 && scrollRatio < 0.15) {
        props.workbench.reportReadingEvent({itemId, eventType: "quick_bounce", dwellMs, scrollRatio});
    }
}

function beginReadSession(itemId: string): void {
    flushReadSession();
    readSessionItemId = itemId;
    readOpenedAt = Date.now();
    readMaxRatio = 0;
    readDeepReported = false;
    props.workbench.reportReadingEvent({itemId, eventType: "open"});
}

const card = computed(() => request.value?.card ?? null);
const title = computed(() => {
    if (detail.value?.kind === "deep_article") return detail.value.view.title;
    return card.value === null ? "" : card.value.kind === "vocab_app" ? text.t("channel.vocab_app") : feedCardTitle(card.value);
});
const categoryLabel = computed(() => (card.value === null ? "" : text.t(`card.${card.value.kind}`)));
const sourceLabel = computed(() => {
    const value = detail.value;
    if (value?.kind === "deep_article") return value.view.provenance.sourceName;
    if (value?.kind === "qq_topic") return value.view.groups.join(" · ");
    if (value?.kind === "interactive_brief") return value.view.day;
    return "";
});

// 跨源多视角成员列表（含当前文章本身 + 同簇其余平台视角）
const clusterPerspectives = computed<ReadonlyArray<ClusterSiblingSummary>>(() => {
    if (detail.value?.kind !== "deep_article") return [];
    const view = detail.value.view;
    const cluster = view.cluster ?? (card.value?.kind === "deep_article" ? card.value.cluster : null);
    if (!cluster || cluster.count <= 1) return [];
    const currentKind = view.provenance.kind === "qq" ? "qq_group" : view.provenance.kind;
    const selfEntry: ClusterSiblingSummary = {
        itemId: view.itemId,
        title: view.title,
        sourceName: view.provenance.sourceName,
        sourceKind: currentKind,
        publishedAt: view.provenance.publishedAt,
        readMinutes: Math.max(1, Math.round(view.paragraphs.join("\n").length / 500)),
    };
    const seen = new Set<string>([selfEntry.itemId]);
    const list: ClusterSiblingSummary[] = [selfEntry];
    for (const sibling of cluster.siblings) {
        if (!seen.has(sibling.itemId)) {
            seen.add(sibling.itemId);
            list.push(sibling);
        }
    }
    return list;
});
// 订阅源抓来的正文是纯文本；只有示例条目按 Markdown 写。
const plain = computed(() => props.workbench.source.value?.kind === "live");
const sections = computed(() => (detail.value?.kind === "deep_article" ? articleSections(detail.value.view.paragraphs, plain.value) : []));
const toc = computed<ReadonlyArray<{id: string; label: string}>>(() => {
    switch (detail.value?.kind) {
        case "deep_article":
            return [{id: "guide", label: text.t("sheet.guide")}, ...sections.value.map((section) => ({id: section.id, label: section.heading ?? text.t("sheet.top")}))];
        case "interactive_brief":
            return [{id: "brief", label: text.t("card.interactive_brief")}, {id: "evidence", label: text.t("sheet.evidence")}];
        case "qq_topic":
            return [{id: "consensus", label: text.t("sheet.consensus")}, {id: "chat", label: text.t("sheet.chat")}];
        case "vocab_app":
            return [{id: "card", label: text.t("vocab.label")}, {id: "list", label: text.t("channel.vocab_app")}];
        default:
            return [];
    }
});

async function load(overrideArticleId?: string): Promise<void> {
    const loadId = ++latestLoad;
    const source = props.workbench.source.value;
    const current = request.value;
    if (source === null || current === null) return;
    detail.value = null;
    failure.value = "";
    try {
        const result = overrideArticleId !== undefined
            ? {kind: "deep_article" as const, view: await source.article(overrideArticleId)}
            : await loadReadingDetail(source, current.card);
        if (loadId !== latestLoad) return;
        detail.value = result;
        if (result.kind === "deep_article") {
            activeArticleId.value = result.view.itemId;
            beginReadSession(result.view.itemId);
        } else {
            activeArticleId.value = null;
        }
        await nextTick();
        if (scroller.value !== null) scroller.value.scrollTop = 0;
        measure();
    } catch (error) {
        if (loadId === latestLoad) failure.value = error instanceof Error ? error.message : String(error);
    }
}

function switchPerspective(itemId: string): void {
    if (itemId === activeArticleId.value) return;
    progress.value = 0;
    scrolled.value = false;
    activeSection.value = "";
    void load(itemId);
}

watch(() => props.workbench.reading.value, (next) => {
    if (next === null) {
        flushReadSession();
        return;
    }
    request.value = next;
    activeArticleId.value = next.card.kind === "deep_article" ? next.card.itemId : null;
    now.value = Date.now();
    flip.value = next.origin === null ? {} : flipVariables(next.origin, {width: window.innerWidth, height: window.innerHeight});
    researchOpen.value = false;
    progress.value = 0;
    scrolled.value = false;
    activeSection.value = "";
    void load();
}, {immediate: true});

// 位置取布局偏移量，不取 `getBoundingClientRect`：弹层从卡片展开时带缩放变换，动画中量到的矩形是缩小过的。
function offsetWithin(mark: HTMLElement, container: HTMLElement): number {
    let top = 0;
    for (let node: Element | null = mark; node instanceof HTMLElement && node !== container; node = node.offsetParent) {
        top += node.offsetTop;
    }
    return top;
}

function measure(): void {
    const element = scroller.value;
    if (element === null) return;
    const max = element.scrollHeight - element.clientHeight;
    scrolled.value = element.scrollTop > 4;
    const ratio = max <= 0 ? (element.scrollTop > 0 ? 1 : 0) : Math.min(1, Math.max(0, element.scrollTop / max));
    progress.value = max <= 0 ? 100 : Math.min(100, Math.round(ratio * 100));
    if (readSessionItemId !== null) {
        if (ratio > readMaxRatio) readMaxRatio = ratio;
        if (!readDeepReported && readMaxRatio >= 0.6) {
            readDeepReported = true;
            props.workbench.reportReadingEvent({
                itemId: readSessionItemId,
                eventType: "read_progress",
                dwellMs: Math.max(0, Date.now() - readOpenedAt),
                scrollRatio: Math.round(readMaxRatio * 100) / 100,
            });
        }
    }
    const line = element.scrollTop + 96;
    const marks = [...element.querySelectorAll<HTMLElement>("[data-toc-section]")];
    let current = marks[0];
    for (const mark of marks) {
        if (offsetWithin(mark, element) <= line) current = mark;
    }
    // 末节太短时滚到底也越不过判定线
    if (max > 0 && element.scrollTop >= max - 2) current = marks[marks.length - 1];
    activeSection.value = current?.dataset["tocSection"] ?? "";
}

// 沙箱简报、图片与代码块会在出现之后改变高度
let observer: ResizeObserver | null = null;
watch(content, (element) => {
    observer?.disconnect();
    observer = null;
    if (element === null || typeof ResizeObserver !== "function") return;
    observer = new ResizeObserver(() => measure());
    observer.observe(element);
});
onBeforeUnmount(() => {
    flushReadSession();
    observer?.disconnect();
});

function jump(id: string): void {
    const element = scroller.value;
    const target = element?.querySelector<HTMLElement>(`[data-toc-section="${id}"]`);
    if (!element || !target) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    element.scrollTo({top: offsetWithin(target, element) - 16, behavior: reduced ? "auto" : "smooth"});
}

function selectedText(): string {
    const selection = window.getSelection();
    if (selection === null || selection.isCollapsed || !content.value?.contains(selection.anchorNode)) return "";
    return selection.toString().trim();
}

function excerpt(quote?: string, source?: string): void {
    const value = detail.value;
    if (value === null || value.kind === "vocab_app") return;
    const fallback = value.kind === "deep_article" ? value.view.guide.summary : value.view.summary;
    const selected = quote ?? selectedText();
    void props.workbench.excerpt(selected === "" ? fallback : selected, title.value, source ?? sourceLabel.value);
}

function less(): void {
    if (card.value === null) return;
    props.workbench.mute(card.value);
    props.workbench.close();
}

function onUpdateOpen(value: boolean): void {
    if (!value) props.workbench.close();
}
</script>

<template>
    <!-- 挡页面：只看，精读一条内容；没有表单，关闭后焦点回到打开它的卡片 -->
    <ModalDialog
        :open="open"
        :title="title"
        :dirty="false"
        :show-header="false"
        :show-footer="false"
        flush
        :width="SHEET_WIDTH"
        :height="SHEET_HEIGHT"
        max-height="calc(100cqh - 24px)"
        :class="request?.origin ? 'cosmos-sheet cosmos-sheet-from-card' : 'cosmos-sheet'"
        content-class="!rounded-[var(--cosmos-radius-sheet,24px)] !bg-[var(--bg-main)] !border !border-[var(--border-color)] overflow-hidden"
        body-class="!p-0 flex min-h-0 flex-row !overflow-hidden"
        :style="flip"
        initial-focus="[data-cosmos-sheet-scroller]"
        :data-cosmos-sheet="card?.kind"
        @update:open="onUpdateOpen"
    >
        <!-- 左侧独立纸墨目录栏（进度卡片收进目录顶部，零顶边圆角进度线 bug） -->
        <aside
            class="cosmos-scroll w-[236px] shrink-0 overflow-y-auto px-[18px] py-[22px] max-[960px]:hidden"
            :class="researchOpen ? 'max-[1440px]:hidden' : ''"
            style="background: var(--bg-sidebar);"
        >
            <ReadingToc
                :entries="toc"
                :active="activeSection"
                :progress="progress"
                :source-label="sourceLabel"
                :category-label="categoryLabel"
                @jump="jump"
            />
        </aside>

        <!-- 中央精读主栏（零硬横线、零评论区、底部居中悬浮磨砂胶囊条） -->
        <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" style="background: var(--bg-main);">
            <header
                class="relative z-10 flex shrink-0 flex-wrap items-center gap-3 px-8 py-4 transition-shadow duration-[var(--motion-base)] max-[1240px]:px-6"
                :style="{background: 'var(--bg-main)', boxShadow: scrolled ? 'var(--shadow-panel)' : 'none'}"
            >
                <span v-if="card !== null" class="cosmos-pill cosmos-pill-pine font-semibold">{{ categoryLabel }}</span>
                <span class="min-w-0 truncate text-xs" style="color: var(--text-muted);">{{ sourceLabel }}</span>
                <div class="ml-auto flex items-center gap-2">
                    <ViewSwitch :model-value="size" size="sm" :options="sizeOptions" :aria-label="text.t('sheet.size')" data-cosmos-sheet-size @update:model-value="selectSize" />
                    <IconButton
                        size="sm"
                        :icon-class="props.workbench.appearance.value === 'light' ? 'i-lucide-moon' : 'i-lucide-sun'"
                        :title="text.t(props.workbench.appearance.value === 'light' ? 'masthead.toDark' : 'masthead.toLight')"
                        @click="props.workbench.toggleAppearance()"
                    />
                    <IconButton size="sm" icon-class="i-lucide-x" :title="text.t('sheet.close')" data-cosmos-sheet-close @click="props.workbench.close()" />
                </div>
            </header>

            <!-- 跨源多视角切换胶囊：当当前文章属于跨源事件聚类时，可在同一精读浮岛内平滑切换不同平台视角 -->
            <div
                v-if="clusterPerspectives.length > 1"
                class="flex shrink-0 flex-wrap items-center gap-2 px-8 pb-3 max-[1240px]:px-6"
                data-cosmos-cluster-switcher
            >
                <span class="cosmos-pill cosmos-pill-pine font-semibold">
                    <span class="i-lucide-layers size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.multiPerspective", {n: clusterPerspectives.length}) }}</span>
                </span>
                <div class="flex min-w-0 flex-wrap items-center gap-1.5" role="tablist" :aria-label="text.t('rec.multiPerspective', {n: clusterPerspectives.length})">
                    <button
                        v-for="item in clusterPerspectives"
                        :key="item.itemId"
                        type="button"
                        role="tab"
                        class="cosmos-perspective-btn"
                        :aria-selected="activeArticleId === item.itemId"
                        :data-active="activeArticleId === item.itemId"
                        :data-cosmos-cluster-option="item.itemId"
                        @click="switchPerspective(item.itemId)"
                    >
                        <span class="font-semibold">{{ text.t(`rec.platform.${item.sourceKind}`) }}</span>
                        <span class="opacity-65">·</span>
                        <span class="max-w-[200px] truncate">{{ item.sourceName }}</span>
                    </button>
                </div>
            </div>

            <div class="relative min-h-0 flex-1">
                <div
                    ref="scroller"
                    class="cosmos-scroll relative h-full overflow-x-hidden overflow-y-auto px-12 pt-3 pb-32 outline-none max-[1240px]:px-7"
                    tabindex="0"
                    data-cosmos-sheet-scroller
                    @scroll.passive="measure"
                >
                    <p v-if="failure !== ''" role="alert" class="mx-auto flex max-w-md flex-col items-center gap-3 py-24 text-center text-sm" data-cosmos-sheet-failed>
                        <span>{{ text.t("sheet.failed", {reason: failure}) }}</span>
                        <Button variant="primary" @click="() => void load(activeArticleId ?? undefined)">{{ text.t("state.retry") }}</Button>
                    </p>
                    <div v-else-if="detail === null" class="mx-auto flex max-w-[740px] flex-col gap-4 py-4" role="status" aria-busy="true" data-cosmos-sheet-loading>
                        <span class="sr-only">{{ text.t("sheet.loading") }}</span>
                        <div class="cosmos-skeleton h-8 w-3/4" />
                        <div class="cosmos-skeleton h-3 w-1/3" />
                        <div class="cosmos-skeleton h-28 w-full" />
                        <div class="cosmos-skeleton h-3 w-full" />
                        <div class="cosmos-skeleton h-3 w-11/12" />
                    </div>
                    <div
                        v-else
                        ref="content"
                        class="cosmos-enter mx-auto w-full"
                        :style="readingStyle"
                    >
                        <ArticleReader v-if="detail.kind === 'deep_article'" :view="detail.view" :sections="sections" :plain="plain" :now="now" />
                        <BriefReader v-else-if="detail.kind === 'interactive_brief'" :view="detail.view" :appearance="props.workbench.appearance.value" :theme-id="props.workbench.themeId.value" @excerpt="excerpt" @escape="props.workbench.close()" />
                        <TopicReader v-else-if="detail.kind === 'qq_topic'" :view="detail.view" :now="now" @excerpt="excerpt" />
                        <VocabReader
                            v-else-if="props.workbench.vocab.value !== null"
                            :today="props.workbench.vocab.value"
                            :index="props.workbench.vocabIndex.value"
                            :flipped="props.workbench.vocabFlipped.value"
                            :saved="props.workbench.vocabSaved.value"
                            :busy="props.workbench.vocabBusy.value"
                            @flip="(flipped) => (props.workbench.vocabFlipped.value = flipped)"
                            @next="props.workbench.nextWord()"
                            @review="(choice) => void props.workbench.reviewVocab(choice)"
                        />
                    </div>
                </div>

                <div class="pointer-events-none absolute inset-x-0 bottom-0 h-24" style="background: linear-gradient(transparent, var(--bg-main) 58%);" />
                <div v-if="card !== null" class="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
                    <ReadingCapsule
                        class="pointer-events-auto"
                        :progress="progress"
                        :can-rate="props.workbench.source.value?.canRate(card) === true"
                        :can-share="card.kind !== 'vocab_app'"
                        :research-open="researchOpen"
                        :pushing="props.workbench.pushing.value.has(feedCardKey(card))"
                        :push-targets="props.workbench.pushChoice.value?.key === feedCardKey(card) ? props.workbench.pushChoice.value.targets : null"
                        @push-to="(ruleId) => void props.workbench.pushToQq(card!, ruleId)"
                        @push-cancel="props.workbench.cancelPushChoice()"
                        @research="researchOpen = !researchOpen"
                        @more="void props.workbench.boost(card!)"
                        @less="less"
                        @push="void props.workbench.pushToQq(card!)"
                        @excerpt="excerpt()"
                    />
                </div>
            </div>
        </div>

        <!-- 右侧可展开的研究 Bot 追问栏 -->
        <aside
            class="shrink-0 overflow-hidden transition-[width] duration-[var(--motion-layout)] ease-[var(--ease-layout)] motion-reduce:transition-none"
            :style="{width: researchOpen ? '360px' : '0px', background: 'var(--bg-sidebar)'}"
            :inert="!researchOpen"
            data-cosmos-sheet-research
        >
            <div class="h-full w-[360px]">
                <ResearchPanel
                    v-if="researchOpen"
                    :session="props.workbench.research"
                    :editor="props.workbench.memoryEditor"
                    :context="text.t('sheet.askAbout', {title})"
                    @close="researchOpen = false"
                    @saved="props.workbench.notifications.notify({tone: 'success', message: text.t('toast.saved')})"
                    @conflict="props.workbench.notifications.notify({tone: 'warning', message: text.t('toast.conflict')})"
                    @failed="(reason) => props.workbench.notifications.notify({tone: 'danger', message: reason})"
                />
            </div>
        </aside>
    </ModalDialog>
</template>
