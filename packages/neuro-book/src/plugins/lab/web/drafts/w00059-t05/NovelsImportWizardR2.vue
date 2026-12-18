<script setup lang="ts">
/**
 * w00059 t05 第 2 轮静态稿：`.txt` / `.md` 两步导入向导与分叉 B 对照（B1 独立主从双栏子页 vs B2 宽屏 Dialog）。
 * 覆盖智能上传区、解析进度可取消、GB18030 U+FFFD 编码告警、前言保留、空章/含批注/乱码徽标、
 * 剔除留位划线、改名、并入上一章与撤销、右侧全文抽查 U+FFFD 高亮、>200 章禁用直发与 409 toc_conflict 保留态。
 */

import {
    Badge,
    Button,
    Checkbox,
    ModalDialog,
    DropdownMenu,
    IconButton,
    Progress,
    SegmentedControl,
    Select,
} from "@notnotype/nb-ui/components";
import type {BadgeTone, DropdownMenuItemData, SegmentedControlOption, SelectOption} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {formatWordCount} from "./samples";
import {STUDIO_IMPORT_ITEMS, type ImportItemFlag, type StudioImportItem} from "./samples-r2";

type MutableImportItem = {
    id: string;
    title: string;
    included: boolean;
    wordCount: number;
    sourceRange: string;
    excerpt: string;
    flags: ImportItemFlag[];
    previewParagraphs: string[];
};

const props = withDefaults(
    defineProps<{
        /** 向导阶段与分叉 B 容器形态。 */
        stage?: "step1-upload" | "step1-parsing" | "b1-page" | "b2-dialog";
        /** 是否演示 GB18030 回退 U+FFFD 编码告警。 */
        encodingWarning?: boolean;
        /** 是否演示超过 200 章单次直接发布上限。 */
        over200Limit?: boolean;
        /** 是否演示落盘遇 409 toc_conflict 冲突保留态。 */
        tocConflict?: boolean;
    }>(),
    {
        stage: "b1-page",
        encodingWarning: true,
        over200Limit: false,
        tocConflict: false,
    },
);

const items = ref<MutableImportItem[]>(
    STUDIO_IMPORT_ITEMS.map((item) => ({
        ...item,
        flags: [...item.flags],
        previewParagraphs: [...item.previewParagraphs],
    })),
);

const selectedItemId = ref<string>(STUDIO_IMPORT_ITEMS[2]!.id);
const onlyWarnings = ref(false);
const targetVolume = ref<string>("vol-2");
const initialStatus = ref<string>(props.over200Limit ? "draft" : "draft");
const dialogOpen = ref(props.stage === "b2-dialog");
const mobileTab = ref<string>("list");
const lastMergedNotice = ref<string | null>(null);
const tocConflictVisible = ref(props.tocConflict);

const userMenuItems: DropdownMenuItemData[] = [
    {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
    {id: "account", label: "账号中心", iconClass: "i-lucide-user"},
    {id: "sep", label: "", separator: true},
    {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out"},
];

const volumeOptions: SelectOption[] = [
    {value: "__unvol", label: "未分卷"},
    {value: "vol-1", label: "第一卷 停摆的钟楼"},
    {value: "vol-2", label: "第二卷 潮汐簿与暗门"},
];

const mobileTabOptions: SegmentedControlOption[] = [
    {value: "list", label: "待导入清单"},
    {value: "preview", label: "单章预览"},
];

const includedCount = computed(() => {
    const localCount = items.value.filter((it) => it.included).length;
    return props.over200Limit ? 248 : localCount;
});

const totalCount = computed(() => (props.over200Limit ? 251 : items.value.length));

const includedWords = computed(() => {
    if (props.over200Limit) return 764200;
    return items.value.reduce((acc, it) => (it.included ? acc + it.wordCount : acc), 0);
});

const warningItemCount = computed(() => items.value.filter((it) => it.flags.length > 0).length);

const visibleItems = computed(() =>
    onlyWarnings.value ? items.value.filter((it) => it.flags.length > 0) : items.value,
);

const selectedItem = computed<MutableImportItem>(
    () => items.value.find((it) => it.id === selectedItemId.value) ?? items.value[0]!,
);

const directPublishBlocked = computed(() => includedCount.value > 200);

const initialStatusOptions = computed<SegmentedControlOption[]>(() => [
    {value: "draft", label: "存为草稿"},
    {
        value: "published",
        label: "直接发布",
        disabled: directPublishBlocked.value,
        title: directPublishBlocked.value ? "单次直接发布上限 200 章，请先存为草稿" : "直接发布",
    },
]);

const targetVolumeLabel = computed(() => {
    const found = volumeOptions.find((o) => o.value === targetVolume.value);
    return found ? found.label : "未分卷";
});

const footerStatusText = computed(() => {
    if (directPublishBlocked.value) {
        return `单次直接发布上限 200 章（当前已选 ${includedCount.value} 章），请先存为草稿再分批发布`;
    }
    return `将导入 ${includedCount.value} 章至「${targetVolumeLabel.value}」`;
});

const commitButtonLabel = computed(() =>
    initialStatus.value === "published" && !directPublishBlocked.value
        ? `导入并发布 ${includedCount.value} 章`
        : `导入 ${includedCount.value} 章`,
);

function flagMeta(flag: ImportItemFlag): {label: string; tone: BadgeTone; variant: "soft" | "outline"} {
    switch (flag) {
        case "preface":
            return {label: "前言", tone: "accent", variant: "outline"};
        case "empty":
            return {label: "空章", tone: "warning", variant: "soft"};
        case "comment":
            return {label: "含批注", tone: "neutral", variant: "outline"};
        case "garbled":
            return {label: "乱码", tone: "danger", variant: "soft"};
    }
}

function toggleIncluded(item: MutableImportItem, value: boolean): void {
    item.included = value;
}

function mergeIntoPrevious(index: number): void {
    if (index <= 0) return;
    const current = items.value[index];
    const prev = items.value[index - 1];
    if (!current || !prev) return;
    prev.wordCount += current.wordCount;
    prev.previewParagraphs = [...prev.previewParagraphs, ...current.previewParagraphs];
    lastMergedNotice.value = `已将「${current.title}」并入「${prev.title}」`;
    items.value.splice(index, 1);
    if (selectedItemId.value === current.id) {
        selectedItemId.value = prev.id;
    }
}

function splitGarbledSegments(text: string): Array<{text: string; garbled: boolean}> {
    const parts = text.split(/(\uFFFD+)/g);
    return parts.filter((p) => p.length > 0).map((part) => ({text: part, garbled: part.includes("\uFFFD")}));
}
</script>

<template>
    <div class="ni-page" :class="{'ni-page--step1': stage === 'step1-upload' || stage === 'step1-parsing'}">
        <!-- 共享 52px 顶栏 -->
        <header class="ni-topbar">
            <div class="ni-topbar__inner" :class="{'ni-topbar__inner--fluid': stage === 'b1-page'}">
                <div class="ni-topbar__left">
                    <a href="#library" class="ni-brand" @click.prevent>
                        <span class="ni-brand__en">NeuroBook</span>
                        <span class="ni-brand__sep" aria-hidden="true">/</span>
                        <span class="ni-brand__cn">小说</span>
                    </a>
                    <nav class="ni-nav" aria-label="主导航">
                        <a href="#library" class="ni-nav__link" @click.prevent>书库</a>
                        <a href="#studio" class="ni-nav__link" aria-current="page" @click.prevent>创作中心</a>
                    </nav>
                </div>
                <div class="ni-topbar__right">
                    <DropdownMenu :items="userMenuItems" align="end">
                        <Button variant="ghost" size="sm" class="ni-user-trigger">
                            <span class="ni-avatar" aria-hidden="true">沈</span>
                            <span class="ni-user-name">沈砚</span>
                            <span class="i-lucide-chevron-down ni-chevron" aria-hidden="true" />
                        </Button>
                    </DropdownMenu>
                </div>
            </div>
        </header>

        <!-- ==================== 步骤 1：上传 / 解析进行中 ==================== -->
        <main v-if="stage === 'step1-upload' || stage === 'step1-parsing'" class="ni-step1-main">
            <div class="ni-step-rail">
                <a href="#work-toc" class="ni-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left" aria-hidden="true" />
                    <span>返回《白雾港的钟表师》目录</span>
                </a>
                <ol class="ni-steps" aria-label="导入步骤">
                    <li class="ni-step ni-step--active">
                        <span class="ni-step__num">1</span>
                        <span>上传与解析</span>
                    </li>
                    <li class="ni-step__arrow" aria-hidden="true">→</li>
                    <li class="ni-step">
                        <span class="ni-step__num">2</span>
                        <span>核对与导入</span>
                    </li>
                </ol>
            </div>

            <section class="ni-upload-panel" aria-label="上传稿件">
                <template v-if="stage === 'step1-upload'">
                    <div class="ni-dropzone" role="region" aria-label="文件上传区域">
                        <span class="i-lucide-file-up ni-dropzone__icon" aria-hidden="true" />
                        <h1 class="ni-dropzone__title">拖入 .txt 或 .md 稿件</h1>
                        <p class="ni-dropzone__spec">
                            单本 .txt 自动拆章，或多文件 .txt / .md 批量导入 · ≤ 15 MB · ≤ 500 文件 · ≤ 2,000 章
                        </p>
                        <div class="ni-dropzone__actions">
                            <Button variant="primary" size="md" icon-class="i-lucide-folder-open">选择文件</Button>
                        </div>
                    </div>
                </template>

                <template v-else>
                    <div class="ni-parsing-box" role="status" aria-live="polite">
                        <div class="ni-parsing-head">
                            <span class="ni-parsing-file">白雾港全本.txt（4.8 MB）</span>
                            <span class="ni-parsing-pct">64%</span>
                        </div>
                        <Progress :model-value="64" :max="100" tone="accent" size="md" />
                        <div class="ni-parsing-foot">
                            <span class="ni-parsing-stage">正在识别编码并切分章节（已检出 128 章）…</span>
                            <Button variant="secondary" size="sm">取消解析</Button>
                        </div>
                    </div>
                </template>
            </section>
        </main>

        <!-- ==================== 候选 B1（推荐）：独立主从双栏子页 ==================== -->
        <div v-else-if="stage === 'b1-page'" class="ni-b1-shell">
            <div class="ni-b1-subbar">
                <a href="#work-toc" class="ni-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left" aria-hidden="true" />
                    <span>返回《白雾港的钟表师》目录</span>
                </a>
                <ol class="ni-steps" aria-label="导入步骤">
                    <li class="ni-step ni-step--done">
                        <span class="ni-step__num">1</span>
                        <span>上传与解析</span>
                    </li>
                    <li class="ni-step__arrow" aria-hidden="true">→</li>
                    <li class="ni-step ni-step--active">
                        <span class="ni-step__num">2</span>
                        <span>核对与导入</span>
                    </li>
                </ol>
                <span class="ni-b1-file-tag">白雾港全本.txt</span>
            </div>

            <!-- 窄屏列表/预览切换条 -->
            <div class="ni-mobile-switch">
                <SegmentedControl v-model="mobileTab" :options="mobileTabOptions" size="sm" full-width />
            </div>

            <!-- 主从双栏 -->
            <div class="ni-split" :data-mobile-tab="mobileTab">
                <section class="ni-list-pane" aria-label="待导入章节清单">
                    <div class="ni-pane-head">
                        <div class="ni-pane-head__stats">
                            <span>已选 {{ includedCount }} / {{ totalCount }} 章</span>
                            <span class="ni-dot-sep" aria-hidden="true">·</span>
                            <span>{{ formatWordCount(includedWords) }}</span>
                            <span v-if="!encodingWarning" class="ni-encoding-tag">UTF-8</span>
                        </div>
                        <button
                            v-if="warningItemCount > 0"
                            type="button"
                            class="ni-filter-toggle"
                            :class="{'ni-filter-toggle--on': onlyWarnings}"
                            @click="onlyWarnings = !onlyWarnings"
                        >
                            仅看异常（{{ warningItemCount }}）
                        </button>
                    </div>

                    <div v-if="lastMergedNotice" class="ni-undo-bar" role="status">
                        <span>{{ lastMergedNotice }}</span>
                        <button type="button" class="ni-undo-btn" @click="lastMergedNotice = null">撤销</button>
                    </div>

                    <ul class="ni-item-list">
                        <li
                            v-for="(item, idx) in visibleItems"
                            :key="item.id"
                            class="ni-item-row"
                            :class="{
                                'ni-item-row--active': item.id === selectedItem.id,
                                'ni-item-row--excluded': !item.included,
                            }"
                        >
                            <div class="ni-item-check">
                                <Checkbox
                                    class="ni-checkbox"
                                    :model-value="item.included"
                                    @update:model-value="(v) => toggleIncluded(item, v)"
                                >
                                    <span class="sr-only">导入 {{ item.title }}</span>
                                </Checkbox>
                            </div>

                            <button
                                type="button"
                                class="ni-item-select-btn"
                                @click="selectedItemId = item.id; mobileTab = 'preview'"
                            >
                                <span class="ni-item-line1">
                                    <Badge
                                        v-if="item.flags.includes('preface')"
                                        size="sm"
                                        variant="outline"
                                        tone="accent"
                                    >
                                        前言
                                    </Badge>
                                    <span class="ni-item-title">{{ item.title }}</span>
                                </span>
                                <span class="ni-item-line2">
                                    <span class="ni-item-excerpt">{{ item.excerpt }}</span>
                                    <span class="ni-item-words">{{ formatWordCount(item.wordCount) }}</span>
                                </span>
                            </button>

                            <div class="ni-item-flags">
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

                            <div class="ni-item-actions">
                                <IconButton icon-class="i-lucide-pencil" aria-label="重命名章节" title="重命名章节" size="sm" />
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

                <section class="ni-preview-pane" aria-label="单章全文预览">
                    <div class="ni-preview-head">
                        <div class="ni-preview-head__main">
                            <h2 class="ni-preview-title">{{ selectedItem.title }}</h2>
                            <span class="ni-preview-meta">
                                {{ selectedItem.sourceRange }} · {{ formatWordCount(selectedItem.wordCount) }}
                            </span>
                        </div>
                        <div class="ni-preview-head__badges">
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

                    <div class="ni-preview-scroll">
                        <article v-if="selectedItem.previewParagraphs.length > 0" class="ni-preview-paper select-text">
                            <p v-for="(para, pIdx) in selectedItem.previewParagraphs" :key="pIdx">
                                <template v-for="(seg, sIdx) in splitGarbledSegments(para)" :key="sIdx">
                                    <mark v-if="seg.garbled" class="ni-garbled-mark">{{ seg.text }}</mark>
                                    <template v-else>{{ seg.text }}</template>
                                </template>
                            </p>
                        </article>
                        <p v-else class="ni-preview-empty">本章正文为空，默认已取消勾选；如确需保留空章可在左侧重新勾选。</p>
                    </div>
                </section>
            </div>

            <!-- 64px 固定底部落盘条（零位移状态槽） -->
            <footer class="ni-commit-bar">
                <div class="ni-commit-bar__left">
                    <div class="ni-vol-select">
                        <Select v-model="targetVolume" size="sm" :options="volumeOptions" aria-label="目标分卷" />
                    </div>
                    <SegmentedControl
                        v-model="initialStatus"
                        :options="initialStatusOptions"
                        size="sm"
                        aria-label="导入后初始状态"
                    />
                    <span
                        class="ni-commit-status"
                        :class="{'ni-commit-status--warn': directPublishBlocked}"
                        role="status"
                    >
                        {{ footerStatusText }}
                    </span>
                </div>

                <div class="ni-commit-bar__right">
                    <Button variant="ghost" size="sm">放弃导入</Button>
                    <Button variant="primary" size="sm" :disabled="includedCount === 0 || tocConflictVisible">
                        {{ commitButtonLabel }}
                    </Button>
                </div>
            </footer>
            <div v-if="tocConflictVisible" class="r2-notice r2-notice--danger" role="status">
                <p class="r2-notice__text"><strong>目录顺序已在其他位置更新</strong> 你在本次导入中完成的改名、合并与剔除均已保留，刷新目录版本后即可重新导入。</p>
                <div class="r2-notice__actions">
                    <Button variant="primary" size="sm" @click="tocConflictVisible = false">刷新目录版本并重试</Button>
                </div>
            </div>
            <div v-if="encodingWarning" class="r2-notice r2-notice--warning" role="status">
                <p class="r2-notice__text"><strong>检测到 3 处无法识别的字符（已按 GB18030 解码）</strong> 请核对标有「乱码」的章节，或在本地转为 UTF-8 后重新上传。</p>
                <div class="r2-notice__actions">
                    <Button variant="secondary" size="sm">重新上传文件</Button>
                </div>
            </div>
        </div>

        <!-- ==================== 候选 B2（备选）：宽屏 Dialog 承载导入核对 ==================== -->
        <main v-else class="ni-b2-backdrop-page">
            <div class="ni-b2-bg-hint">
                <h1 class="ni-b2-bg-title">白雾港的钟表师 · 目录与卷章</h1>
                <p class="ni-b2-bg-sub">已发布 62 章 · 未发布 2 章 · 18.6 万字</p>
            </div>

            <ModalDialog :dirty="false"
                v-model:open="dialogOpen"
                size="xl"
                title="导入章节 · 白雾港全本.txt"
                :closable="true"
                :show-footer="true"
                body-class="!p-0"
            >
                <div class="ni-b2-dialog-body">
                    <div class="ni-split ni-split--dialog">
                        <section class="ni-list-pane" aria-label="待导入章节清单">
                            <div class="ni-pane-head">
                                <div class="ni-pane-head__stats">
                                    <span>已选 {{ includedCount }} / {{ totalCount }} 章</span>
                                    <span class="ni-dot-sep" aria-hidden="true">·</span>
                                    <span>{{ formatWordCount(includedWords) }}</span>
                                </div>
                                <button
                                    v-if="warningItemCount > 0"
                                    type="button"
                                    class="ni-filter-toggle"
                                    :class="{'ni-filter-toggle--on': onlyWarnings}"
                                    @click="onlyWarnings = !onlyWarnings"
                                >
                                    仅看异常（{{ warningItemCount }}）
                                </button>
                            </div>
                            <ul class="ni-item-list">
                                <li
                                    v-for="(item, idx) in visibleItems"
                                    :key="item.id"
                                    class="ni-item-row"
                                    :class="{
                                        'ni-item-row--active': item.id === selectedItem.id,
                                        'ni-item-row--excluded': !item.included,
                                    }"
                                >
                                    <div class="ni-item-check">
                                        <Checkbox
                                            class="ni-checkbox"
                                            :model-value="item.included"
                                            @update:model-value="(v) => toggleIncluded(item, v)"
                                        >
                                            <span class="sr-only">导入 {{ item.title }}</span>
                                        </Checkbox>
                                    </div>
                                    <button
                                        type="button"
                                        class="ni-item-select-btn"
                                        @click="selectedItemId = item.id"
                                    >
                                        <span class="ni-item-line1">
                                            <Badge
                                                v-if="item.flags.includes('preface')"
                                                size="sm"
                                                variant="outline"
                                                tone="accent"
                                            >
                                                前言
                                            </Badge>
                                            <span class="ni-item-title">{{ item.title }}</span>
                                        </span>
                                        <span class="ni-item-line2">
                                            <span class="ni-item-excerpt">{{ item.excerpt }}</span>
                                            <span class="ni-item-words">{{ formatWordCount(item.wordCount) }}</span>
                                        </span>
                                    </button>
                                    <div class="ni-item-flags">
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
                                    <div class="ni-item-actions">
                                        <IconButton icon-class="i-lucide-pencil" aria-label="重命名章节" title="重命名章节" size="sm" />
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

                        <section class="ni-preview-pane" aria-label="单章全文预览">
                            <div class="ni-preview-head">
                                <div class="ni-preview-head__main">
                                    <h2 class="ni-preview-title">{{ selectedItem.title }}</h2>
                                    <span class="ni-preview-meta">
                                        {{ selectedItem.sourceRange }} · {{ formatWordCount(selectedItem.wordCount) }}
                                    </span>
                                </div>
                                <div class="ni-preview-head__badges">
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
                            <div class="ni-preview-scroll">
                                <article v-if="selectedItem.previewParagraphs.length > 0" class="ni-preview-paper select-text">
                                    <p v-for="(para, pIdx) in selectedItem.previewParagraphs" :key="pIdx">
                                        <template v-for="(seg, sIdx) in splitGarbledSegments(para)" :key="sIdx">
                                            <mark v-if="seg.garbled" class="ni-garbled-mark">{{ seg.text }}</mark>
                                            <template v-else>{{ seg.text }}</template>
                                        </template>
                                    </p>
                                </article>
                                <p v-else class="ni-preview-empty">本章正文为空，默认已取消勾选；如确需保留空章可在左侧重新勾选。</p>
                            </div>
                        </section>
                    </div>
                    <div v-if="tocConflictVisible" class="r2-notice r2-notice--danger" role="status">
                        <p class="r2-notice__text"><strong>目录顺序已在其他位置更新</strong> 你在本次导入中完成的改名、合并与剔除均已保留，刷新目录版本后即可重新导入。</p>
                        <div class="r2-notice__actions">
                            <Button variant="primary" size="sm" @click="tocConflictVisible = false">刷新目录版本并重试</Button>
                        </div>
                    </div>
                    <div v-if="encodingWarning" class="r2-notice r2-notice--warning" role="status">
                        <p class="r2-notice__text"><strong>检测到 3 处无法识别的字符（已按 GB18030 解码）</strong> 请核对标有「乱码」的章节，或在本地转为 UTF-8 后重新上传。</p>
                        <div class="r2-notice__actions">
                            <Button variant="secondary" size="sm">重新上传</Button>
                        </div>
                    </div>
                </div>

                <template #footer>
                    <div class="ni-b2-footer">
                        <div class="ni-b2-footer__left">
                            <div class="ni-vol-select">
                                <Select v-model="targetVolume" size="sm" :options="volumeOptions" aria-label="目标分卷" />
                            </div>
                            <SegmentedControl
                                v-model="initialStatus"
                                :options="initialStatusOptions"
                                size="sm"
                                aria-label="导入后初始状态"
                            />
                            <span
                                class="ni-commit-status"
                                :class="{'ni-commit-status--warn': directPublishBlocked}"
                                role="status"
                            >
                                {{ footerStatusText }}
                            </span>
                        </div>
                        <div class="ni-b2-footer__right">
                            <Button variant="ghost" size="sm" @click="dialogOpen = false">放弃导入</Button>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="includedCount === 0 || tocConflictVisible"
                                @click="dialogOpen = false"
                            >
                                {{ commitButtonLabel }}
                            </Button>
                        </div>
                    </div>
                </template>
            </ModalDialog>
        </main>
    </div>
</template>

<style scoped>
.ni-page {
    container-type: size;
    height: 100%;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-sans);
}

.ni-page--step1 {
    height: auto;
    container-type: inline-size;
}

/* 共享顶栏 */
.ni-topbar {
    flex: none;
    height: 52px;
    background: var(--toolbar-surface);
    border-bottom: 1px solid var(--divider);
    backdrop-filter: blur(12px);
}

.ni-topbar__inner {
    max-width: 1120px;
    height: 100%;
    margin: 0 auto;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.ni-topbar__inner--fluid {
    max-width: none;
    padding: 0 20px;
}

.ni-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
}

.ni-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
}

.ni-brand__en {
    font-size: 15px;
    font-weight: 600;
}

.ni-brand__sep {
    color: var(--text-subtle);
    font-size: 13px;
}

.ni-brand__cn {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-secondary);
}

.ni-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ni-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-button-sm);
    font-size: 14px;
    color: var(--text-secondary);
    text-decoration: none;
}

.ni-nav__link[aria-current="page"] {
    color: var(--text-main);
    font-weight: 600;
}

.ni-user-trigger {
    gap: 8px;
}

.ni-avatar {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent-main) 14%, var(--bg-panel));
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.ni-user-name {
    font-size: 13px;
}

.ni-chevron {
    font-size: 14px;
    color: var(--text-muted);
}

/* 步骤轨 */
.ni-back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 8px 0 4px;
    border-radius: var(--radius-button-sm);
    font-size: 13px;
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
}

.ni-back-link:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ni-steps {
    list-style: none;
    margin: 0;
    padding: 0;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--text-muted);
}

.ni-step {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.ni-step__num {
    width: 20px;
    height: 20px;
    border-radius: 999px;
    border: 1px solid var(--divider);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
}

.ni-step--active {
    color: var(--text-main);
    font-weight: 600;
}

.ni-step--active .ni-step__num {
    background: var(--accent-main);
    border-color: var(--accent-main);
    color: var(--text-inverse);
}

.ni-step--done .ni-step__num {
    background: color-mix(in srgb, var(--status-success) 16%, var(--bg-panel));
    border-color: var(--status-success);
    color: var(--status-success);
}

.ni-step__arrow {
    color: var(--text-subtle);
}

/* 步骤 1 */
.ni-step1-main {
    max-width: 760px;
    width: 100%;
    margin: 0 auto;
    padding: 20px 24px 56px;
}

.ni-step-rail {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    min-height: 44px;
    margin-bottom: 16px;
}

.ni-upload-panel {
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    padding: 36px 28px;
}

.ni-dropzone {
    border: 1.5px dashed var(--divider);
    border-radius: var(--radius-panel);
    padding: 52px 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    background: color-mix(in srgb, var(--bg-main) 50%, var(--bg-panel));
}

.ni-dropzone__icon {
    font-size: 32px;
    color: var(--text-muted);
}

.ni-dropzone__title {
    margin: 4px 0 0;
    font-size: 17px;
    font-weight: 600;
    color: var(--text-main);
}

.ni-dropzone__spec {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ni-dropzone__actions {
    margin-top: 10px;
}

.ni-parsing-box {
    max-width: 520px;
    margin: 28px auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ni-parsing-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
}

.ni-parsing-file {
    font-size: 14px;
    font-weight: 600;
}

.ni-parsing-pct {
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ni-parsing-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 4px;
}

.ni-parsing-stage {
    font-size: 13px;
    color: var(--text-secondary);
}

/* ==================== B1 独立主从双栏子页 ==================== */
.ni-b1-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.ni-b1-subbar {
    flex: none;
    height: 44px;
    padding: 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: var(--bg-panel);
    border-bottom: 1px solid var(--divider);
}

.ni-b1-file-tag {
    font-size: 12px;
    color: var(--text-muted);
    font-family: var(--font-mono);
}

.ni-mobile-switch {
    display: none;
    padding: 8px 14px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
}

.ni-split {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(420px, 46%) minmax(0, 1fr);
    overflow: hidden;
}

.ni-split--dialog {
    height: min(560px, calc(100cqh - 210px));
    min-height: 360px;
    grid-template-columns: minmax(380px, 48%) minmax(0, 1fr);
}

.ni-list-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--bg-panel);
    border-right: 1px solid var(--divider);
}

.ni-pane-head {
    flex: none;
    min-height: 42px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: color-mix(in srgb, var(--bg-main) 45%, var(--bg-panel));
}

.ni-pane-head__stats {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.ni-dot-sep {
    color: var(--text-subtle);
}

.ni-encoding-tag {
    font-size: 11px;
    color: var(--text-muted);
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid var(--divider);
}

.ni-filter-toggle {
    border: 1px solid var(--divider);
    background: var(--bg-panel);
    color: var(--text-secondary);
    border-radius: var(--radius-button-sm);
    padding: 3px 9px;
    min-height: 26px;
    font-size: 12px;
    cursor: pointer;
    font-variant-numeric: tabular-nums;
}

.ni-filter-toggle--on {
    border-color: var(--accent-main);
    color: var(--accent-text);
    background: color-mix(in srgb, var(--accent-main) 10%, var(--bg-panel));
}

.ni-undo-bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 16px;
    font-size: 12px;
    color: var(--text-secondary);
    background: color-mix(in srgb, var(--accent-main) 8%, var(--bg-panel));
    border-bottom: 1px solid var(--divider);
}

.ni-undo-btn {
    border: 0;
    background: transparent;
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    padding: 2px 6px;
    min-height: 24px;
}

.ni-item-list {
    list-style: none;
    margin: 0;
    padding: 0;
    flex: 1;
    overflow-y: auto;
}

.ni-item-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 10px;
    min-height: 58px;
    padding: 8px 12px 8px 14px;
    border-bottom: 1px solid var(--divider);
    transition: background var(--motion-fast) var(--ease-layout);
}

.ni-item-row:hover {
    background: color-mix(in srgb, var(--bg-hover) 55%, transparent);
}

.ni-item-row--active {
    background: color-mix(in srgb, var(--accent-main) 9%, var(--bg-panel));
}

.ni-item-row--excluded {
    opacity: 0.56;
}

.ni-item-row--excluded .ni-item-title {
    text-decoration: line-through;
}

.ni-item-check {
    display: flex;
    align-items: center;
    justify-content: center;
}

.ni-checkbox {
    gap: 0;
    min-width: 24px;
    min-height: 24px;
    align-items: center;
    justify-content: center;
}

.ni-checkbox > :deep(span:first-of-type) {
    margin-top: 0;
}

.ni-item-select-btn {
    border: 0;
    background: transparent;
    padding: 2px 0;
    text-align: left;
    min-width: 0;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.ni-item-line1 {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ni-item-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ni-item-line2 {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.ni-item-excerpt {
    font-size: 12px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
}

.ni-item-words {
    flex: none;
    font-size: 11px;
    color: var(--text-subtle);
    font-variant-numeric: tabular-nums;
}

.ni-item-flags {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
}

.ni-item-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
}

/* 右栏按需全文预览 */
.ni-preview-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--bg-main);
}

.ni-preview-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 24px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
}

.ni-preview-head__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ni-preview-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ni-preview-meta {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ni-preview-head__badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
}

.ni-preview-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 24px 32px 36px;
}

.ni-preview-paper {
    max-width: 660px;
    margin: 0 auto;
    padding: 28px 34px;
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    font-family: var(--font-display);
    font-size: 16px;
    line-height: 1.9;
    color: var(--text-main);
}

.ni-preview-paper p {
    margin: 0 0 1.1em;
    text-indent: 2em;
}

.ni-preview-paper p:last-child {
    margin-bottom: 0;
}

.ni-garbled-mark {
    background: color-mix(in srgb, var(--status-danger) 24%, transparent);
    color: var(--status-danger);
    padding: 0 2px;
    border-radius: 3px;
    font-family: var(--font-mono);
}

.ni-preview-empty {
    margin: 48px auto;
    max-width: 420px;
    text-align: center;
    font-size: 13px;
    color: var(--text-muted);
}

/* 64px 固定底部落盘条 */
.ni-commit-bar {
    flex: none;
    min-height: 64px;
    padding: 10px 20px;
    background: var(--toolbar-surface);
    border-top: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
}

.ni-commit-bar__left {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    min-width: 0;
}

.ni-vol-select {
    width: 184px;
}

.ni-commit-status {
    font-size: 13px;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.ni-commit-status--warn {
    color: var(--status-warning);
}

.ni-commit-bar__right {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
}

/* B2 宽屏 Dialog 备选 */
.ni-b2-backdrop-page {
    flex: 1;
    padding: 28px 32px;
}

.ni-b2-bg-hint {
    max-width: 960px;
    margin: 0 auto;
    opacity: 0.45;
}

.ni-b2-bg-title {
    margin: 0 0 6px;
    font-size: 20px;
    font-weight: 600;
}

.ni-b2-bg-sub {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
}

.ni-b2-dialog-body {
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.ni-b2-footer {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.ni-b2-footer__left,
.ni-b2-footer__right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

/* 窄屏保底（768px / 390px 零横向溢出） */
@container (max-width: 820px) {
    .ni-b1-file-tag {
        display: none;
    }

    .ni-mobile-switch {
        display: block;
    }

    .ni-split {
        grid-template-columns: minmax(0, 1fr);
    }

    .ni-split[data-mobile-tab="list"] .ni-preview-pane {
        display: none;
    }

    .ni-split[data-mobile-tab="preview"] .ni-list-pane {
        display: none;
    }

    .ni-preview-scroll {
        padding: 14px;
    }

    .ni-preview-paper {
        padding: 18px;
    }

    .ni-commit-bar {
        padding: 10px 14px;
    }
}

@container (max-width: 560px) {
    .ni-topbar__inner {
        padding: 0 14px;
    }

    .ni-user-name,
    .ni-steps {
        display: none;
    }

    .ni-step1-main {
        padding: 14px 14px 40px;
    }

    .ni-upload-panel {
        padding: 18px 14px;
    }

    .ni-dropzone {
        padding: 32px 14px;
    }

    .ni-vol-select {
        width: 100%;
    }
}

/* 状态条停在所在区块末尾：出现时上面的内容不移动。 */
.r2-notice { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 12px; border-top: 1px solid var(--divider); font-size: var(--text-xs); color: var(--text-main); }
.r2-notice--warning { background: var(--status-warning-bg); }
.r2-notice--danger { background: var(--status-danger-bg); }
.r2-notice--info { background: var(--status-info-bg); }
.r2-notice__text { flex: 1; min-width: min(12em, 100%); }
.r2-notice__actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
