<script setup lang="ts">
import {computed, reactive, watch} from "vue";

import type {StudyNoteTag} from "@notnotype/nb-radar/contracts";
import {
    Button,
    FloatingWindow,
    SegmentedControl,
    Textarea,
    type SegmentedControlOption,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatWordCount} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarTriptychDialog"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();

const isOpen = computed(() => props.controller.activeDialog.value === "triptych");
const triptych = computed(() => props.controller.triptychData.value);

const noteDrafts = reactive<Record<string, {tag: StudyNoteTag; text: string}>>({});

function draftKeyOf(studyKey: string, workUid: string): string {
    return `${studyKey}::${workUid}`;
}

function getColumnDraft(workUid: string): {tag: StudyNoteTag; text: string} | undefined {
    const sk = triptych.value?.studyKey;
    if (!sk) return undefined;
    return noteDrafts[draftKeyOf(sk, workUid)];
}

watch(
    () => triptych.value,
    (data) => {
        if (!data) return;
        for (const col of data.columns) {
            const key = draftKeyOf(data.studyKey, col.work.workUid);
            // 仅初始化尚未建立草稿的新列，严禁在单列保存刷新响应时清空其他列尚未提交的草稿文本或标签
            if (noteDrafts[key] === undefined) {
                const latest = col.studyNotes[0];
                noteDrafts[key] = {
                    tag: latest?.tag ?? "my_judgment",
                    text: "",
                };
            }
        }
    },
    {immediate: true},
);

const hasDirtyNotes = computed(() => {
    const data = triptych.value;
    if (!data) return false;
    return data.columns.some((col) => {
        const d = noteDrafts[draftKeyOf(data.studyKey, col.work.workUid)];
        return d !== undefined && d.text.trim() !== "";
    });
});

const noteTagOptions = computed<SegmentedControlOption[]>(() => [
    {value: "my_judgment", label: t("triptych.noteTagJudgment")},
    {value: "counter_example", label: t("triptych.noteTagCounter")},
    {value: "to_verify", label: t("triptych.noteTagVerify")},
]);

const alignedChapterIndices = computed(() => {
    const data = triptych.value;
    if (!data) return [1, 2, 3];
    const set = new Set<number>();
    for (const col of data.columns) {
        for (const ch of col.chapters) set.add(ch.chapterIndex);
    }
    const sorted = [...set].sort((a, b) => a - b);
    return sorted.length > 0 ? sorted : [1, 2, 3];
});

async function handleSaveColumnNote(workUid: string): Promise<void> {
    const data = triptych.value;
    if (!data) return;
    const key = draftKeyOf(data.studyKey, workUid);
    const draft = noteDrafts[key];
    if (!draft || draft.text.trim() === "") return;
    const submittedText = draft.text;
    const ok = await props.controller.saveTriptychStudyNote(workUid, draft.tag, submittedText);
    if (ok && noteDrafts[key] && noteDrafts[key]!.text === submittedText) {
        noteDrafts[key]!.text = "";
    }
}

function handleOpenChange(next: boolean): void {
    if (!next) {
        props.controller.activeDialog.value = null;
    }
}

function handleJumpSampleWork(workUid: string): void {
    props.controller.activeDialog.value = null;
    void (async () => {
        await props.controller.selectWork(workUid);
        await props.controller.requestSamplingPreview(3);
    })();
}

function handleExportTriptychBrief(): void {
    const data = triptych.value;
    const uids = data?.columns.map((c) => c.work.workUid) ?? [];
    void props.controller.openExportDialog("markdown_brief", uids, data?.studyKey);
}

function handleTriptychGenesis(): void {
    const cols = triptych.value?.columns ?? [];
    const first = cols[0]?.work;
    void props.controller.openGenesisDialog({
        mainCategory: first?.mainCategory,
        subCategory: first?.subCategory,
        tags: first?.tags,
        referenceWorks: cols.map((c) => ({workUid: c.work.workUid, title: c.work.title})),
    });
}
</script>

<template>
    <FloatingWindow
        :open="isOpen"
        :title="t('triptych.windowTitle')"
        closable
        resizable
        :width="1120"
        max-height="86vh"
        :dirty="hasDirtyNotes"
        :show-footer="false"
        @update:open="handleOpenChange"
    >
        <div data-testid="radar-triptych-window" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
            <!-- 顶栏摘要与简报/开书出口 -->
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] pb-2.5 select-none">
                <p class="text-[var(--text-secondary)]">
                    {{ t("triptych.subtitle", {count: triptych?.columns.length ?? 0}) }}
                </p>
                <div class="flex flex-wrap items-center gap-1.5">
                    <Button
                        size="sm"
                        variant="secondary"
                        icon-class="i-lucide-file-text"
                        data-testid="radar-triptych-export-brief-btn"
                        @click="handleExportTriptychBrief"
                    >
                        {{ t("triptych.exportBriefBtn") }}
                    </Button>
                    <Button
                        size="sm"
                        variant="primary"
                        data-testid="radar-triptych-genesis-btn"
                        @click="handleTriptychGenesis"
                    >
                        {{ t("triptych.openGenesisBtn") }}
                    </Button>
                </div>
            </div>

            <div
                v-if="controller.triptychLoading.value"
                role="status"
                aria-busy="true"
                class="flex h-48 items-center justify-center text-[var(--text-muted)]"
            >
                {{ t("common.loading") }}
            </div>

            <!-- 纵横滚动都在这一层，书名表头才能吸顶；高度扣掉浮窗标题栏与上面那行出口 -->
            <div
                v-else-if="triptych"
                data-testid="radar-triptych-scroll"
                class="max-h-[calc(86vh-10rem)] overflow-auto pb-1 nb-ui-scrollbar-thin"
            >
                <div
                    class="grid min-w-[640px] gap-3"
                    :style="{gridTemplateColumns: `repeat(${Math.max(2, triptych.columns.length)}, minmax(260px, 1fr))`}"
                >
                    <!-- 各书档案头 -->
                    <div
                        v-for="col in triptych.columns"
                        :key="`head-${col.work.workUid}`"
                        data-testid="radar-triptych-book-head"
                        class="sticky top-0 z-10 rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-3"
                    >
                        <div class="font-[family-name:var(--font-display)] text-[length:var(--text-md)] font-semibold text-[var(--text-main)]">
                            {{ col.work.title }}
                        </div>
                        <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                            <span>{{ col.work.authorRaw }}</span>
                            <span v-if="col.work.mainCategory">· {{ col.work.mainCategory }}</span>
                            <span class="tabular-nums">· {{ formatWordCount(col.work.wordCount, controller.locale.value) }}</span>
                        </div>
                    </div>

                    <!-- 按真实章号对齐的开篇三章横排对照 -->
                    <template v-for="chIdx in alignedChapterIndices" :key="`ch-row-${chIdx}`">
                        <div
                            v-for="col in triptych.columns"
                            :key="`${col.work.workUid}-ch-${chIdx}`"
                            class="flex flex-col gap-2 rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-3"
                        >
                            <template v-if="col.chapters.find((c) => c.chapterIndex === chIdx)">
                                <template v-for="ch in [col.chapters.find((c) => c.chapterIndex === chIdx)!]" :key="ch.chapterId">
                                    <div class="flex items-baseline justify-between gap-2 border-b border-[var(--divider)] pb-1.5">
                                        <span class="font-semibold text-[var(--text-main)]">
                                            {{ t("triptych.chapterRowHeading", {index: ch.chapterIndex, title: ch.chapterTitle}) }}
                                        </span>
                                        <div class="flex shrink-0 items-center gap-1.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                                            <span v-if="ch.charCount !== null">
                                                {{ t("triptych.wordCountMetric", {chars: ch.charCount.toLocaleString("en-US")}) }}
                                            </span>
                                            <span v-if="ch.dialogueCharRatio !== null">
                                                · {{ t("triptych.dialogueRatioMetric", {pct: Math.round(ch.dialogueCharRatio * 100)}) }}
                                            </span>
                                        </div>
                                    </div>

                                    <!-- 锁章或未采缺口：绝不跳章冒充 -->
                                    <div
                                        v-if="ch.isLockedGap"
                                        data-testid="radar-triptych-locked-gap"
                                        class="flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5"
                                    >
                                        <p class="text-[length:var(--text-2xs)] text-[var(--text-main)]">
                                            {{ t("triptych.lockedGapCard", {index: ch.chapterIndex, title: ch.chapterTitle}) }}
                                        </p>
                                        <div>
                                            <Button size="xs" variant="secondary" @click="handleJumpSampleWork(col.work.workUid)">
                                                {{ t("triptych.sampleMissingBtn") }}
                                            </Button>
                                        </div>
                                    </div>

                                    <!-- 已采完整章：首段、章末悬念段、互动峰值段、同章普通对照段与章评摘要 -->
                                    <template v-else>
                                        <div v-if="ch.openingParagraphText" class="space-y-0.5">
                                            <div class="text-[length:var(--text-2xs)] font-medium text-[var(--text-muted)] select-none">
                                                {{ t("triptych.openingParaLabel") }}
                                            </div>
                                            <p class="line-clamp-4 font-[family-name:var(--font-display)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                                {{ ch.openingParagraphText }}
                                            </p>
                                        </div>

                                        <div v-if="ch.endingCliffhangerText" class="space-y-0.5 border-t border-[var(--divider)] pt-1.5">
                                            <div class="text-[length:var(--text-2xs)] font-medium text-[var(--text-muted)] select-none">
                                                {{ t("triptych.endingParaLabel") }}
                                            </div>
                                            <p class="line-clamp-3 font-[family-name:var(--font-display)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                                {{ ch.endingCliffhangerText }}
                                            </p>
                                        </div>

                                        <template v-if="ch.peakParagraph?.paragraphText">
                                            <div
                                                data-testid="radar-triptych-peak-para"
                                                class="rounded-[var(--radius-control)] bg-[var(--accent-bg)] p-2"
                                            >
                                                <div class="mb-0.5 text-[length:var(--text-2xs)] font-medium tabular-nums text-[var(--accent-text)] select-none">
                                                    {{
                                                        t("triptych.peakParaLabel", {
                                                            index: ch.peakParagraph.paraIndex + 1,
                                                            count: ch.peakParagraph.commentCount,
                                                        })
                                                    }}
                                                </div>
                                                <p class="line-clamp-3 font-[family-name:var(--font-display)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                                    {{ ch.peakParagraph.paragraphText }}
                                                </p>
                                            </div>

                                            <!-- 同章同长度档普通过渡段对照（证伪防幸存者偏差；无合格候选时如实注明） -->
                                            <div
                                                v-if="ch.controlParagraph?.paragraphText"
                                                data-testid="radar-triptych-control-para"
                                                class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2"
                                            >
                                                <div class="mb-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                                    {{
                                                        t("triptych.controlParaLabel", {
                                                            index: ch.controlParagraph.paraIndex + 1,
                                                            len: ch.controlParagraph.paraCharLen,
                                                        })
                                                    }}
                                                </div>
                                                <p class="line-clamp-3 font-[family-name:var(--font-display)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] select-text">
                                                    {{ ch.controlParagraph.paragraphText }}
                                                </p>
                                            </div>
                                            <p
                                                v-else
                                                data-testid="radar-triptych-no-control-note"
                                                class="text-[length:var(--text-2xs)] text-[var(--text-muted)] select-none"
                                            >
                                                {{ t("triptych.noMatchedControlPara") }}
                                            </p>
                                        </template>

                                        <!-- 无有效段评观测或实测全零章：仅展示章中中性叙事摘段，绝不伪造 0 评峰值标签 -->
                                        <div
                                            v-else-if="ch.neutralExcerptParagraph?.paragraphText"
                                            data-testid="radar-triptych-neutral-para"
                                            class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2"
                                        >
                                            <div class="mb-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                                {{
                                                    t("triptych.neutralExcerptParaLabel", {
                                                        index: ch.neutralExcerptParagraph.paraIndex + 1,
                                                        len: ch.neutralExcerptParagraph.paraCharLen,
                                                    })
                                                }}
                                            </div>
                                            <p class="line-clamp-3 font-[family-name:var(--font-display)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] select-text">
                                                {{ ch.neutralExcerptParagraph.paragraphText }}
                                            </p>
                                        </div>

                                        <div v-if="ch.featuredChapterComments.length > 0" class="space-y-1 border-t border-[var(--divider)] pt-1.5">
                                            <div class="text-[length:var(--text-2xs)] text-[var(--text-muted)] select-none">
                                                {{ t("triptych.chapterCommentsLabel") }}
                                            </div>
                                            <p
                                                v-for="cmt in ch.featuredChapterComments.slice(0, 2)"
                                                :key="cmt.commentIdHash"
                                                class="radar-triptych-kaiti line-clamp-2 text-[length:var(--text-2xs)] text-[var(--text-secondary)] select-text"
                                            >
                                                {{ cmt.textRedacted }}
                                            </p>
                                        </div>
                                    </template>
                                </template>
                            </template>
                            <div v-else class="flex flex-1 flex-col items-start justify-between gap-2 text-[var(--text-muted)]">
                                <span>{{ t("triptych.chapterMissing", {index: chIdx}) }}</span>
                                <Button size="xs" variant="secondary" @click="handleJumpSampleWork(col.work.workUid)">
                                    {{ t("triptych.sampleMissingBtn") }}
                                </Button>
                            </div>
                        </div>
                    </template>

                    <!-- 每列作者本人结构化研究手记（我的判断 / 反例 / 待验证） -->
                    <div
                        v-for="col in triptych.columns"
                        :key="`notes-${col.work.workUid}`"
                        class="flex flex-col gap-2 rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--panel-surface)] p-3"
                    >
                        <div v-if="col.studyNotes.length > 0" class="space-y-1">
                            <div
                                v-for="n in col.studyNotes.slice(0, 3)"
                                :key="n.noteId"
                                class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2 py-1.5"
                            >
                                <span class="mr-1.5 rounded-[var(--radius-inline)] bg-[var(--accent-bg)] px-1 text-[length:var(--text-2xs)] text-[var(--accent-text)]">
                                    {{
                                        n.tag === "counter_example"
                                            ? t("triptych.noteTagCounter")
                                            : n.tag === "to_verify"
                                                ? t("triptych.noteTagVerify")
                                                : t("triptych.noteTagJudgment")
                                    }}
                                </span>
                                <span class="text-[var(--text-main)] select-text">{{ n.bodyText }}</span>
                            </div>
                        </div>

                        <template v-if="getColumnDraft(col.work.workUid)">
                            <SegmentedControl
                                size="xs"
                                :model-value="getColumnDraft(col.work.workUid)!.tag"
                                :options="noteTagOptions"
                                :aria-label="t('triptych.noteTagJudgment')"
                                @update:model-value="(val) => (getColumnDraft(col.work.workUid)!.tag = val as StudyNoteTag)"
                            />
                            <Textarea
                                v-model="getColumnDraft(col.work.workUid)!.text"
                                size="sm"
                                :rows="2"
                                :placeholder="t('triptych.notePlaceholder')"
                                :data-testid="`radar-triptych-note-input-${col.work.workUid}`"
                            />
                            <div class="flex items-center justify-between">
                                <span class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ t("triptych.noteSavedHint") }}
                                </span>
                                <Button
                                    size="xs"
                                    variant="secondary"
                                    :disabled="getColumnDraft(col.work.workUid)!.text.trim() === ''"
                                    :data-testid="`radar-triptych-note-save-${col.work.workUid}`"
                                    @click="handleSaveColumnNote(col.work.workUid)"
                                >
                                    {{ t("triptych.saveNoteBtn") }}
                                </Button>
                            </div>
                        </template>
                    </div>
                </div>
            </div>
        </div>
    </FloatingWindow>
</template>

<style scoped>
.radar-triptych-kaiti {
    font-family: var(--font-emphasis, var(--font-display));
    font-style: normal;
}
</style>
