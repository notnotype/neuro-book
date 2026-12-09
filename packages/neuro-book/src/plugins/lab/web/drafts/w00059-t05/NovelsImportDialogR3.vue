<script setup lang="ts">
/**
 * w00059 t05 第 3 轮静态稿：`.txt` / `.md` 导入核对宽屏 Dialog（定案 B2，彻底去除 `<Banner>`）。
 *
 * 零布局重排合同（`ui-development-spec.md` 第 3 节第 4 条）：
 * - 标题下方常驻 `36px` 编码与解析状态轨（无告警态与 GB18030 `U+FFFD` 告警态原位换底/色/按钮，0px 位移）；
 * - 中间主从双栏固定高度，任何提示切换都不改变表头与正文预览起止 Y 坐标；
 * - 底部常驻 `60px` footer 动作与冲突轨（常态 / 超 200 章直发上限 / `409 toc_conflict` 原位切换，0px 位移）。
 */

import {
    Badge,
    Button,
    Checkbox,
    ModalDialog,
    IconButton,
    SegmentedControl,
    Select,
} from "@notnotype/nb-ui/components";
import type {BadgeTone, BadgeVariant, SegmentedControlOption, SelectOption} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {formatWordCount} from "./samples";
import {STUDIO_IMPORT_ITEMS, type ImportItemFlag, type StudioImportItem} from "./samples-r2";

interface EditableImportItem extends Omit<StudioImportItem, "previewParagraphs" | "flags"> {
    included: boolean;
    title: string;
    flags: ImportItemFlag[];
    previewParagraphs: string[];
}

const props = withDefaults(
    defineProps<{
        /** 编码告警态：true 时 36px 顶部固定轨原位切警示态（模拟 GB18030 检测到 3 处无法识别字符）。 */
        encodingWarning?: boolean;
        /** 超过 200 章单次直发上限态（60px 底部固定轨单行警示 + 禁用直接发布）。 */
        over200Limit?: boolean;
        /** `409 toc_conflict` 目录版本冲突态（60px 底部固定轨原位切危险态，保留全部核对改动）。 */
        tocConflict?: boolean;
        /** 初始选中的章节 id。 */
        initialSelectedId?: string;
        /** 初始目标分卷。 */
        initialVolume?: string;
    }>(),
    {
        encodingWarning: false,
        over200Limit: false,
        tocConflict: false,
        initialSelectedId: "imp-2",
        initialVolume: "vol-2",
    },
);

const dialogOpen = ref(true);
const items = ref<EditableImportItem[]>(
    STUDIO_IMPORT_ITEMS.map((item) => ({
        ...item,
        flags: [...item.flags],
        previewParagraphs: [...item.previewParagraphs],
    })),
);
const selectedItemId = ref(props.initialSelectedId);
const onlyWarnings = ref(false);
const targetVolume = ref(props.initialVolume);
const initialStatus = ref<"draft" | "published">("draft");
const tocConflictVisible = ref(props.tocConflict);
const encodingWarnActive = ref(props.encodingWarning);

const volumeOptions: SelectOption[] = [
    {value: "vol-2", label: "第二卷 失时货轮"},
    {value: "vol-1", label: "第一卷 秋雾封港"},
    {value: "__unvol", label: "未分卷（卷前/独立）"},
    {value: "__new", label: "新建分卷…"},
];

const initialStatusOptions = computed<SegmentedControlOption[]>(() => [
    {value: "draft", label: "存为草稿"},
    {value: "published", label: "直接发布", disabled: props.over200Limit},
]);

const totalCount = computed(() => (props.over200Limit ? 248 : items.value.length));
const includedCount = computed(() => {
    const localIncluded = items.value.filter((item) => item.included).length;
    if (props.over200Limit) return 248 - (items.value.length - localIncluded);
    return localIncluded;
});
const includedWords = computed(() => {
    const localWords = items.value
        .filter((item) => item.included)
        .reduce((sum, item) => sum + item.wordCount, 0);
    return props.over200Limit ? 742800 + localWords : localWords;
});
const garbledItemCount = computed(() =>
    items.value.filter((item) => item.flags.includes("garbled")).length,
);
const warningItemCount = computed(() =>
    items.value.filter((item) => item.flags.some((f) => f === "garbled" || f === "empty")).length,
);

const visibleItems = computed(() => {
    if (!onlyWarnings.value) return items.value;
    return items.value.filter((item) => item.flags.some((f) => f === "garbled" || f === "empty"));
});

const selectedItem = computed<EditableImportItem>(() => {
    return (
        visibleItems.value.find((item) => item.id === selectedItemId.value) ??
        items.value.find((item) => item.id === selectedItemId.value) ??
        items.value[0]
    );
});

const targetVolumeLabel = computed(
    () => volumeOptions.find((v) => v.value === targetVolume.value)?.label ?? "目标分卷",
);

const dialogTitle = computed(() =>
    props.over200Limit ? "导入章节 · 白雾港典藏全集.txt" : "导入章节 · 白雾港全本.txt",
);

const footerStatusText = computed(() => {
    if (includedCount.value === 0) return "至少保留 1 章才可导入";
    if (props.over200Limit) return "单次直发上限 200 章，已自动切为存草稿";
    const action = initialStatus.value === "published" ? "将直接发布" : "将存为草稿";
    return `${action} · ${includedCount.value} 章至「${targetVolumeLabel.value}」`;
});

const commitButtonLabel = computed(() => {
    if (includedCount.value === 0) return "导入 0 章";
    if (props.over200Limit || initialStatus.value === "draft") {
        return `导入 ${includedCount.value} 章为草稿`;
    }
    return `直接发布 ${includedCount.value} 章`;
});

function flagMeta(flag: ImportItemFlag): {label: string; tone: BadgeTone; variant: BadgeVariant} {
    switch (flag) {
        case "preface":
            return {label: "前言", tone: "accent", variant: "outline"};
        case "empty":
            return {label: "空章", tone: "neutral", variant: "soft"};
        case "comment":
            return {label: "含批注", tone: "neutral", variant: "outline"};
        case "garbled":
            return {label: "乱码", tone: "warning", variant: "soft"};
    }
}

function toggleIncluded(item: EditableImportItem, value: boolean): void {
    item.included = value;
}

function mergeIntoPrevious(idx: number): void {
    if (idx <= 0) return;
    const current = visibleItems.value[idx];
    const prev = visibleItems.value[idx - 1];
    if (!current || !prev) return;
    prev.previewParagraphs = [...prev.previewParagraphs, ...current.previewParagraphs];
    items.value = items.value.filter((it) => it.id !== current.id);
    selectedItemId.value = prev.id;
}

function focusGarbledItems(): void {
    onlyWarnings.value = !onlyWarnings.value;
    const firstGarbled = items.value.find((item) => item.flags.includes("garbled"));
    if (firstGarbled) selectedItemId.value = firstGarbled.id;
}

function splitGarbledSegments(text: string): Array<{text: string; garbled: boolean}> {
    const parts = text.split(/(\uFFFD+)/g).filter((seg) => seg.length > 0);
    return parts.map((seg) => ({text: seg, garbled: seg.startsWith("\uFFFD")}));
}

function resolveTocConflict(): void {
    tocConflictVisible.value = false;
}
</script>

<template>
    <div class="nid-page">
        <!-- 底层弱化背景：模拟从融合工作台「目录」页触发导入 Dialog -->
        <main class="nid-backdrop-page" aria-hidden="true">
            <header class="nid-bg-bar">
                <span class="nid-bg-brand">白雾港的钟表师</span>
                <span class="nid-bg-tabs">写作 · 目录 64 · 设置</span>
                <span class="nid-bg-meta">已发布 62 章 · 18.6 万字</span>
            </header>
            <div class="nid-bg-canvas">
                <div class="nid-bg-ghost-rail" />
                <div class="nid-bg-ghost-row" />
                <div class="nid-bg-ghost-row" />
                <div class="nid-bg-ghost-row" />
                <div class="nid-bg-ghost-row nid-bg-ghost-row--short" />
            </div>
        </main>

        <ModalDialog :dirty="false"
            v-model:open="dialogOpen"
            size="xl"
            :title="dialogTitle"
            :closable="true"
            :show-footer="true"
            body-class="!p-0"
        >
            <div class="nid-body">
                <!-- 常驻 36px 顶部编码与解析状态轨：无告警态 / GB18030 乱码告警态原位替换，0px 位移 -->
                <div
                    class="nid-top-rail"
                    :class="{'nid-top-rail--warning': encodingWarnActive}"
                    :role="encodingWarnActive ? 'alert' : 'status'"
                    aria-live="polite"
                >
                    <div class="nid-top-rail__left">
                        <span
                            class="nid-top-rail__icon"
                            :class="encodingWarnActive ? 'i-lucide-alert-triangle' : 'i-lucide-check-circle-2'"
                            aria-hidden="true"
                        />
                        <span v-if="encodingWarnActive" class="nid-top-rail__text">
                            <strong>检测到 3 处无法识别的字符</strong>
                            <span class="nid-top-rail__sub">已按 GB18030 解码，请核对标有「乱码」的 {{ garbledItemCount }} 章或转 UTF-8 重传</span>
                        </span>
                        <span v-else class="nid-top-rail__text">
                            <span>UTF-8</span>
                            <span class="nid-dot" aria-hidden="true">·</span>
                            <span class="nid-top-rail__sub">共识别 {{ totalCount }} 章（{{ formatWordCount(includedWords) }}）· 编码正常</span>
                        </span>
                    </div>
                    <div class="nid-top-rail__actions">
                        <Button
                            v-if="encodingWarnActive"
                            variant="ghost"
                            size="sm"
                            class="nid-rail-btn"
                            @click="focusGarbledItems"
                        >
                            {{ onlyWarnings ? "显示全部" : "仅看乱码" }}
                        </Button>
                        <Button variant="ghost" size="sm" class="nid-rail-btn" icon-class="i-lucide-upload">
                            重新上传
                        </Button>
                    </div>
                </div>

                <!-- 固定高度主从双栏：起止 Y 坐标在所有状态下严格保持 0px 位移 -->
                <div class="nid-split">
                    <section class="nid-list-pane" aria-label="待导入章节清单">
                        <div class="nid-pane-head">
                            <div class="nid-pane-head__stats">
                                <span>已选 {{ includedCount }} / {{ totalCount }} 章</span>
                                <span class="nid-dot" aria-hidden="true">·</span>
                                <span>{{ formatWordCount(includedWords) }}</span>
                            </div>
                            <button
                                v-if="warningItemCount > 0"
                                type="button"
                                class="nid-filter-toggle"
                                :class="{'nid-filter-toggle--on': onlyWarnings}"
                                @click="onlyWarnings = !onlyWarnings"
                            >
                                仅看异常（{{ warningItemCount }}）
                            </button>
                        </div>

                        <ul class="nid-item-list">
                            <li
                                v-for="(item, idx) in visibleItems"
                                :key="item.id"
                                class="nid-item-row"
                                :class="{
                                    'nid-item-row--active': item.id === selectedItem.id,
                                    'nid-item-row--excluded': !item.included,
                                }"
                            >
                                <div class="nid-item-check">
                                    <Checkbox
                                        class="nid-checkbox"
                                        :model-value="item.included"
                                        @update:model-value="(v) => toggleIncluded(item, v)"
                                    >
                                        <span class="sr-only">导入 {{ item.title }}</span>
                                    </Checkbox>
                                </div>

                                <button
                                    type="button"
                                    class="nid-item-select-btn"
                                    @click="selectedItemId = item.id"
                                >
                                    <span class="nid-item-line1">
                                        <Badge
                                            v-if="item.flags.includes('preface')"
                                            size="sm"
                                            variant="outline"
                                            tone="accent"
                                        >
                                            前言
                                        </Badge>
                                        <span class="nid-item-title">{{ item.title }}</span>
                                    </span>
                                    <span class="nid-item-line2">
                                        <span class="nid-item-excerpt">{{ item.excerpt }}</span>
                                        <span class="nid-item-words">{{ formatWordCount(item.wordCount) }}</span>
                                    </span>
                                </button>

                                <div class="nid-item-flags">
                                    <Badge
                                        v-for="flag in item.flags.filter((f) => f !== 'preface')"
                                        :key="flag"
                                        size="sm"
                                        :variant="flagMeta(flag).variant"
                                        :tone="flagMeta(flag).tone"
                                    >
                                        {{ flagMeta(flag).label }}
                                    </Badge>
                                </div>

                                <div class="nid-item-actions">
                                    <IconButton
                                        icon-class="i-lucide-pencil"
                                        aria-label="重命名章节"
                                        title="重命名章节"
                                        size="sm"
                                    />
                                    <IconButton
                                        icon-class="i-lucide-merge"
                                        aria-label="并入上一章"
                                        title="并入上一章"
                                        size="sm"
                                        :disabled="idx === 0 || !item.included"
                                        @click="mergeIntoPrevious(idx)"
                                    />
                                </div>
                            </li>
                        </ul>
                    </section>

                    <section class="nid-preview-pane" aria-label="单章全文预览">
                        <div class="nid-preview-head">
                            <div class="nid-preview-head__main">
                                <h2 class="nid-preview-title">{{ selectedItem.title }}</h2>
                                <span class="nid-preview-meta">
                                    {{ selectedItem.sourceRange }} · {{ formatWordCount(selectedItem.wordCount) }}
                                </span>
                            </div>
                            <div class="nid-preview-head__badges">
                                <Badge
                                    v-for="flag in selectedItem.flags"
                                    :key="flag"
                                    size="sm"
                                    :variant="flagMeta(flag).variant"
                                    :tone="flagMeta(flag).tone"
                                >
                                    {{ flagMeta(flag).label }}
                                </Badge>
                            </div>
                        </div>
                        <div class="nid-preview-scroll">
                            <article
                                v-if="selectedItem.previewParagraphs.length > 0"
                                class="nid-preview-paper select-text"
                            >
                                <p v-for="(para, pIdx) in selectedItem.previewParagraphs" :key="pIdx">
                                    <template v-for="(seg, sIdx) in splitGarbledSegments(para)" :key="sIdx">
                                        <mark v-if="seg.garbled" class="nid-garbled-mark">{{ seg.text }}</mark>
                                        <template v-else>{{ seg.text }}</template>
                                    </template>
                                </p>
                            </article>
                            <p v-else class="nid-preview-empty">
                                本章正文为空，默认已取消勾选；如确需保留空章可在左侧重新勾选。
                            </p>
                        </div>
                    </section>
                </div>
            </div>

            <!-- 常驻 60px footer 动作与冲突轨：常态 / 超 200 章 / 409 toc_conflict 原位切换，0px 位移 -->
            <template #footer>
                <div
                    class="nid-footer"
                    :class="{'nid-footer--danger': tocConflictVisible}"
                    :role="tocConflictVisible ? 'alert' : 'status'"
                    aria-live="polite"
                >
                    <template v-if="tocConflictVisible">
                        <div class="nid-footer__conflict">
                            <span class="i-lucide-circle-alert nid-footer__conflict-icon" aria-hidden="true" />
                            <div class="nid-footer__conflict-copy">
                                <strong>目录顺序已在其他位置更新</strong>
                                <span>本次改名、合并与剔除均已保留，刷新目录版本后即可继续导入。</span>
                            </div>
                        </div>
                        <div class="nid-footer__right">
                            <Button variant="ghost" size="sm" @click="dialogOpen = false">放弃导入</Button>
                            <Button variant="danger" size="sm" icon-class="i-lucide-refresh-cw" @click="resolveTocConflict">
                                刷新目录并重试
                            </Button>
                        </div>
                    </template>

                    <template v-else>
                        <div class="nid-footer__left">
                            <div class="nid-vol-select">
                                <Select
                                    v-model="targetVolume"
                                    size="sm"
                                    :options="volumeOptions"
                                    aria-label="目标分卷"
                                />
                            </div>
                            <SegmentedControl
                                v-model="initialStatus"
                                :options="initialStatusOptions"
                                size="sm"
                                aria-label="导入后初始状态"
                            />
                            <span
                                class="nid-footer__status"
                                :class="{'nid-footer__status--warn': over200Limit || includedCount === 0}"
                                :title="footerStatusText"
                            >
                                <span
                                    v-if="over200Limit"
                                    class="i-lucide-alert-triangle nid-footer__status-icon"
                                    aria-hidden="true"
                                />
                                <span class="nid-footer__status-text">{{ footerStatusText }}</span>
                            </span>
                        </div>
                        <div class="nid-footer__right">
                            <Button variant="ghost" size="sm" @click="dialogOpen = false">放弃导入</Button>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="includedCount === 0"
                                @click="dialogOpen = false"
                            >
                                {{ commitButtonLabel }}
                            </Button>
                        </div>
                    </template>
                </div>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.nid-page {
    container-type: size;
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
    overflow: hidden;
}

.nid-backdrop-page {
    display: flex;
    flex-direction: column;
    height: 100%;
    opacity: 0.55;
}

.nid-bg-bar {
    height: 52px;
    padding: 0 24px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.nid-bg-brand {
    font-weight: 600;
    color: var(--text-main);
}

.nid-bg-tabs,
.nid-bg-meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nid-bg-canvas {
    width: min(920px, 100% - 48px);
    margin: 28px auto 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.nid-bg-ghost-rail {
    height: 40px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
}

.nid-bg-ghost-row {
    height: 48px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    border: 1px solid var(--divider);
}

.nid-bg-ghost-row--short {
    width: 68%;
}

/* Dialog 主体：常驻 36px 顶轨 + 固定高主从双栏 */
.nid-body {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
}

.nid-top-rail {
    height: 36px;
    padding: 0 16px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
    font-size: var(--text-xs);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.nid-top-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    color: var(--text-main);
    box-shadow: inset 3px 0 0 var(--status-warning);
}

.nid-top-rail__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.nid-top-rail__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--status-success);
}

.nid-top-rail--warning .nid-top-rail__icon {
    color: var(--status-warning);
}

.nid-top-rail__text {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
}

.nid-top-rail__text strong {
    font-weight: 600;
    color: var(--text-main);
    flex-shrink: 0;
}

.nid-top-rail__sub {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-top-rail__actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nid-rail-btn {
    height: 24px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
}

.nid-dot {
    color: var(--text-muted);
}

/* 固定高主从双栏 */
.nid-split {
    display: grid;
    grid-template-columns: minmax(340px, 44%) minmax(0, 1fr);
    height: min(492px, 56cqh);
    min-height: 360px;
}

.nid-list-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--divider);
    background: var(--bg-panel);
}

.nid-pane-head {
    height: 40px;
    padding: 0 14px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
}

.nid-pane-head__stats {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.nid-filter-toggle {
    min-height: 24px;
    padding: 0 8px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.nid-filter-toggle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nid-filter-toggle--on {
    background: var(--status-warning-bg);
    border-color: var(--status-warning-border);
    color: var(--status-warning);
}

.nid-item-list {
    list-style: none;
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    scrollbar-gutter: stable;
}

.nid-item-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 6px;
    height: 60px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nid-item-row:hover {
    background: var(--bg-hover);
}

.nid-item-row--active {
    background: var(--accent-bg);
}

.nid-item-row--excluded {
    opacity: 0.56;
}

.nid-item-check {
    display: flex;
    align-items: center;
    justify-content: center;
}

.nid-checkbox {
    gap: 0;
    min-width: 24px;
    min-height: 24px;
    justify-content: center;
    align-items: center;
}

.nid-checkbox :deep(span:first-of-type) {
    margin-top: 0;
}

.nid-item-select-btn {
    border: 0;
    background: transparent;
    padding: 4px 2px;
    text-align: left;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
    cursor: pointer;
    color: inherit;
    font-family: inherit;
}

.nid-item-line1 {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.nid-item-title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-item-row--active .nid-item-title {
    color: var(--accent-text);
}

.nid-item-line2 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.nid-item-excerpt {
    flex: 1 1 0;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-item-words {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}

.nid-item-flags {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nid-item-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    opacity: 0.72;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nid-item-row:hover .nid-item-actions,
.nid-item-row--active .nid-item-actions {
    opacity: 1;
}

/* 右侧单章预览 */
.nid-preview-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--bg-main);
}

.nid-preview-head {
    height: 54px;
    padding: 0 20px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
}

.nid-preview-head__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nid-preview-title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-preview-meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nid-preview-head__badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.nid-preview-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 24px 28px;
    scrollbar-gutter: stable;
}

.nid-preview-paper {
    background: var(--page-surface, var(--bg-panel));
    border: 1px solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: 4px;
    padding: 22px 28px;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.88;
    color: var(--page-ink, var(--text-main));
    text-align: justify;
    text-justify: inter-ideograph;
}

.nid-preview-paper p {
    margin: 0 0 0.9em;
    text-indent: 2em;
}

.nid-preview-paper p:last-child {
    margin-bottom: 0;
}

.nid-garbled-mark {
    background: var(--status-warning-bg);
    color: var(--status-warning);
    border: 1px solid var(--status-warning-border);
    border-radius: 3px;
    padding: 0 3px;
    font-family: var(--font-mono);
    font-size: 0.9em;
}

.nid-preview-empty {
    margin: 48px auto;
    max-width: 300px;
    text-align: center;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.7;
}

/* 常驻 60px footer 动作与冲突轨：严格固定高 */
.nid-footer {
    width: 100%;
    min-height: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-radius: var(--radius-control);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.nid-footer--danger {
    background: var(--status-danger-bg);
    box-shadow:
        inset 3px 0 0 var(--status-danger),
        0 0 0 8px var(--status-danger-bg);
    padding: 0 4px 0 10px;
}

.nid-footer__left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
}

.nid-vol-select {
    width: 164px;
    flex-shrink: 0;
}

.nid-footer__status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 1 1 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.nid-footer__status--warn {
    color: var(--status-warning);
    font-weight: 500;
}

.nid-footer__status-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}

.nid-footer__status-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-footer__conflict {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.nid-footer__conflict-icon {
    width: 16px;
    height: 16px;
    color: var(--status-danger);
    flex-shrink: 0;
}

.nid-footer__conflict-copy {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: var(--text-xs);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-footer__conflict-copy strong {
    color: var(--status-danger);
    font-weight: 600;
    flex-shrink: 0;
}

.nid-footer__conflict-copy span {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-footer__right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
}

@container (max-width: 820px) {
    .nid-split {
        grid-template-columns: minmax(0, 1fr);
        height: auto;
        max-height: 60cqh;
        overflow-y: auto;
    }

    .nid-list-pane {
        border-right: 0;
        border-bottom: 1px solid var(--divider);
        max-height: 240px;
    }

    .nid-footer {
        height: auto;
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
    }

    .nid-footer__left {
        width: 100%;
        flex-wrap: wrap;
        gap: 6px;
    }

    .nid-vol-select {
        width: 140px;
    }

    .nid-footer__status {
        flex: 1 0 100%;
    }
    .nid-footer__right {
        width: 100%;
        justify-content: flex-end;
    }
    .nid-top-rail {
        height: auto;
        min-height: 36px;
        padding: 6px 12px;
        flex-wrap: wrap;
    }
}
</style>
