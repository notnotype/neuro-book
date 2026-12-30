<script setup lang="ts">
import {computed, ref} from "vue";

import {Badge, Button, ChoiceGroup, IconButton, Input, Select, ViewSwitch} from "@notnotype/nb-ui/components";
import {BEATS, PLOTLINES, UNSCHEDULED_BEATS, type BeatSample} from "./samples";

export type OutlineModeR2 = "docflow" | "master-detail" | "matrix";

const props = withDefaults(defineProps<{
    mode?: OutlineModeR2;
    initialLine?: string;
    poolOpen?: boolean;
    selectedBeatId?: string;
    matrixInspectorId?: string;
}>(), {
    mode: "docflow",
    initialLine: "all",
    poolOpen: true,
    selectedBeatId: "c4-1",
    matrixInspectorId: "c4-1",
});

interface EditableBeat {
    id: string;
    at: "backstory" | "chapter" | "unscheduled";
    chapter?: number;
    chapterTitle?: string;
    status: "written" | "planned";
    summary: string;
    note: string;
    actors: string[];
    lines: string[];
    settingChange?: string;
    tags: string[];
}

function cloneBeat(b: BeatSample): EditableBeat {
    return {
        id: b.id,
        at: b.at,
        chapter: b.chapter,
        chapterTitle: b.chapterTitle,
        status: b.status,
        summary: b.summary,
        note: b.note ?? "",
        actors: [...b.actors],
        lines: [...b.lines],
        settingChange: b.settingChange,
        tags: [...(b.tags ?? [])],
    };
}

const ALL_ACTORS = ["星瑕", "星瑾", "彗", "父母", "刻薄的亲戚"] as const;
const WRITTEN_UNTIL = 3;

const currentMode = ref<OutlineModeR2>(props.mode);
const lineFilter = ref(props.initialLine);
const showPool = ref(props.poolOpen);
const backstoryOpen = ref(false);
const selectedId = ref(props.selectedBeatId);
const matrixInspector = ref(props.matrixInspectorId);
const draftByChapter = ref<Record<string, string>>({});

const beats = ref<EditableBeat[]>(BEATS.map(cloneBeat));
const pool = ref<EditableBeat[]>(UNSCHEDULED_BEATS.map(cloneBeat));

const lineOptions = computed(() => [
    {value: "all", label: "全部剧情线"},
    ...PLOTLINES.map((l) => ({value: l.name, label: `${l.name}（${l.tier === "main" ? "主线" : "支线"}）`})),
]);

const lineTier = (name: string) => PLOTLINES.find((l) => l.name === name)?.tier ?? "side";

const filteredBeats = computed(() => {
    if (lineFilter.value === "all") return beats.value;
    return beats.value.filter((b) => b.lines.includes(lineFilter.value));
});

const backstoryBeats = computed(() => filteredBeats.value.filter((b) => b.at === "backstory"));

interface ChapterGroup {
    chapter: number;
    title: string;
    written: boolean;
    gapBefore?: number;
    items: EditableBeat[];
}

const chapterGroups = computed<ChapterGroup[]>(() => {
    const map = new Map<number, ChapterGroup>();
    for (const b of filteredBeats.value) {
        if (b.at !== "chapter" || b.chapter == null) continue;
        let g = map.get(b.chapter);
        if (!g) {
            g = {chapter: b.chapter, title: b.chapterTitle ?? "", written: b.chapter <= WRITTEN_UNTIL, items: []};
            map.set(b.chapter, g);
        }
        g.items.push(b);
    }
    const sorted = [...map.values()].sort((a, b) => a.chapter - b.chapter);
    for (let i = 1; i < sorted.length; i += 1) {
        const diff = sorted[i]!.chapter - sorted[i - 1]!.chapter - 1;
        if (diff >= 3) sorted[i]!.gapBefore = diff;
    }
    return sorted;
});

const writtenChapters = computed(() => chapterGroups.value.filter((g) => g.written));
const plannedChapters = computed(() => chapterGroups.value.filter((g) => !g.written));

const selectedBeat = computed<EditableBeat | undefined>(() => {
    return beats.value.find((b) => b.id === selectedId.value) ?? pool.value.find((b) => b.id === selectedId.value) ?? beats.value[0];
});

const inspectedMatrixBeat = computed<EditableBeat | undefined>(() => {
    if (!matrixInspector.value) return undefined;
    return beats.value.find((b) => b.id === matrixInspector.value);
});

const matrixRows = computed(() => {
    const rows: Array<{
        key: string;
        label: string;
        sub?: string;
        written: boolean;
        gapLabel?: string;
        chapter?: number;
        isBackstory?: boolean;
    }> = [
        {key: "backstory", label: "前史", sub: `${backstoryBeats.value.length} 拍`, written: true, isBackstory: true},
    ];
    let prev = 0;
    for (const g of chapterGroups.value) {
        if (prev > 0 && g.chapter - prev > 3) {
            rows.push({
                key: `gap-${prev}-${g.chapter}`,
                label: `第 ${prev + 1}–${g.chapter - 1} 章`,
                written: false,
                gapLabel: `空白 ${g.chapter - prev - 1} 章 · 点此展开`,
            });
        }
        rows.push({key: `ch-${g.chapter}`, label: `第 ${g.chapter} 章`, sub: g.title, written: g.written, chapter: g.chapter});
        prev = g.chapter;
    }
    return rows;
});

function cellBeats(rowKey: string, lineName: string): {primary: EditableBeat[]; refs: EditableBeat[]} {
    const list = rowKey === "backstory"
        ? beats.value.filter((b) => b.at === "backstory")
        : beats.value.filter((b) => b.at === "chapter" && `ch-${b.chapter}` === rowKey);
    const primary: EditableBeat[] = [];
    const refs: EditableBeat[] = [];
    for (const b of list) {
        if (!b.lines.includes(lineName)) continue;
        if (b.lines[0] === lineName) primary.push(b);
        else refs.push(b);
    }
    return {primary, refs};
}

function addBeatToChapter(chapter: number, title: string) {
    const key = String(chapter);
    const text = (draftByChapter.value[key] ?? "").trim();
    if (!text) return;
    const item: EditableBeat = {
        id: `new-${Date.now()}`,
        at: "chapter",
        chapter,
        chapterTitle: title,
        status: chapter <= WRITTEN_UNTIL ? "written" : "planned",
        summary: text,
        note: "",
        actors: ["星瑕"],
        lines: lineFilter.value === "all" ? ["做个好哥哥"] : [lineFilter.value],
        tags: [],
    };
    beats.value.push(item);
    draftByChapter.value[key] = "";
    selectedId.value = item.id;
}

function schedulePoolItem(id: string, targetChapter = 4) {
    const idx = pool.value.findIndex((b) => b.id === id);
    if (idx < 0) return;
    const [item] = pool.value.splice(idx, 1);
    if (!item) return;
    item.at = "chapter";
    item.chapter = targetChapter;
    item.chapterTitle = "家长会与旧账";
    item.status = "planned";
    beats.value.push(item);
    selectedId.value = item.id;
}

function addBeatAtIntersection(rowKey: string, lineName: string) {
    const isBackstory = rowKey === "backstory";
    const ch = isBackstory ? undefined : Number(rowKey.replace("ch-", ""));
    const item: EditableBeat = {
        id: `cell-${Date.now()}`,
        at: isBackstory ? "backstory" : "chapter",
        chapter: ch,
        chapterTitle: ch ? chapterGroups.value.find((g) => g.chapter === ch)?.title ?? "" : undefined,
        status: isBackstory || (ch ?? 99) <= WRITTEN_UNTIL ? "written" : "planned",
        summary: `新节拍（${lineName}）`,
        note: "",
        actors: ["星瑕"],
        lines: [lineName],
        tags: [],
    };
    beats.value.push(item);
    matrixInspector.value = item.id;
}

function toggleArrayItem(arr: string[], value: string) {
    const idx = arr.indexOf(value);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(value);
}

function stepBeat(delta: -1 | 1) {
    const all = [...beats.value, ...pool.value];
    const idx = all.findIndex((b) => b.id === selectedId.value);
    if (idx < 0) return;
    const next = all[idx + delta];
    if (next) selectedId.value = next.id;
}
</script>

<template>
    <div class="r2-shell">
        <header class="r2-header">
            <div class="r2-header__left">
                <h2 class="r2-title">故事编排</h2>
                <ViewSwitch
                    v-model="currentMode"
                    size="sm"
                    aria-label="编排视图"
                    :options="[
                        {value: 'docflow', label: 'A 文档流', iconClass: 'i-lucide-file-text'},
                        {value: 'master-detail', label: 'B 双栏编辑', iconClass: 'i-lucide-columns-2'},
                        {value: 'matrix', label: 'C 矩阵画板', iconClass: 'i-lucide-grid-3x3'},
                    ]"
                />
                <div v-if="currentMode !== 'matrix'" class="r2-line-select">
                    <Select v-model="lineFilter" size="sm" :options="lineOptions" aria-label="按剧情线筛选" />
                </div>
                <span v-else class="r2-meta-count">显示 4 / 4 条线</span>
            </div>
            <div class="r2-header__right">
                <Button
                    v-if="currentMode === 'docflow'"
                    size="sm"
                    :variant="showPool ? 'secondary' : 'ghost'"
                    @click="showPool = !showPool"
                >
                    <span class="i-lucide-inbox r2-ico" aria-hidden="true" />
                    未排章
                    <span class="r2-num">{{ pool.length }}</span>
                </Button>
                <Button size="sm" variant="primary" @click="addBeatAtIntersection('ch-4', PLOTLINES[0]!.name)">
                    <span class="i-lucide-plus r2-ico" aria-hidden="true" />
                    记一拍
                </Button>
            </div>
        </header>

        <!-- 方案 A：分章文档块流 + 右侧停靠灵感池 -->
        <div v-if="currentMode === 'docflow'" class="r2-docflow" :class="{'r2-docflow--with-pool': showPool}">
            <div class="r2-docflow__main">
                <!-- 前史可折叠区 -->
                <section class="r2-chapter r2-chapter--backstory">
                    <div class="r2-chapter__head">
                        <button type="button" class="r2-collapse" @click="backstoryOpen = !backstoryOpen">
                            <span :class="backstoryOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="r2-ico" aria-hidden="true" />
                            <span class="r2-chapter__num">前史</span>
                            <span class="r2-chapter__sub">开篇前 {{ backstoryBeats.length }} 拍</span>
                        </button>
                        <Button size="sm" variant="ghost">+ 补前史</Button>
                    </div>
                    <div v-if="backstoryOpen" class="r2-blocks">
                        <article v-for="b in backstoryBeats" :key="b.id" class="r2-block">
                            <span class="r2-grip" aria-hidden="true"><span class="i-lucide-grip-vertical r2-ico" /></span>
                            <div class="r2-block__body">
                                <input v-model="b.summary" class="r2-block__title" aria-label="节拍摘要" />
                                <textarea v-model="b.note" rows="2" class="r2-block__note" placeholder="补充事件经过、情绪转折…" />
                                <div class="r2-block__meta">
                                    <span v-for="l in b.lines" :key="l" class="r2-chip">
                                        <span class="r2-dot" :data-tier="lineTier(l)" />
                                        {{ l }}
                                    </span>
                                    <span v-for="a in b.actors" :key="a" class="r2-actor">{{ a }}</span>
                                    <span v-if="b.settingChange" class="r2-change">{{ b.settingChange }}</span>
                                </div>
                            </div>
                        </article>
                    </div>
                </section>

                <!-- 已写章节 -->
                <section v-for="g in writtenChapters" :key="g.chapter" class="r2-chapter">
                    <div class="r2-chapter__head">
                        <div class="r2-chapter__title">
                            <span class="r2-chapter__num">第 {{ g.chapter }} 章</span>
                            <span class="r2-chapter__name">{{ g.title }}</span>
                            <Badge variant="soft" tone="neutral" size="sm">已写</Badge>
                        </div>
                        <span class="r2-num r2-chapter__count">{{ g.items.length }} 拍</span>
                    </div>
                    <div class="r2-blocks">
                        <article v-for="b in g.items" :key="b.id" class="r2-block">
                            <span class="r2-grip" aria-hidden="true"><span class="i-lucide-grip-vertical r2-ico" /></span>
                            <div class="r2-block__body">
                                <input v-model="b.summary" class="r2-block__title" aria-label="节拍摘要" />
                                <textarea v-model="b.note" rows="2" class="r2-block__note" placeholder="补充细节、动机或情绪转折…" />
                                <div class="r2-block__meta">
                                    <span v-for="l in b.lines" :key="l" class="r2-chip">
                                        <span class="r2-dot" :data-tier="lineTier(l)" />
                                        {{ l }}
                                    </span>
                                    <span v-for="a in b.actors" :key="a" class="r2-actor">{{ a }}</span>
                                    <span v-if="b.settingChange" class="r2-change">{{ b.settingChange }}</span>
                                    <span v-for="t in b.tags" :key="t" class="r2-tag">{{ t }}</span>
                                    <button type="button" class="r2-inline-add">+ 关联</button>
                                </div>
                            </div>
                        </article>
                        <div class="r2-ghost-row">
                            <span class="i-lucide-plus r2-ico" aria-hidden="true" />
                            <input
                                v-model="draftByChapter[String(g.chapter)]"
                                class="r2-ghost-input"
                                placeholder="写下一拍，按 Enter 续写…"
                                @keydown.enter.prevent="addBeatToChapter(g.chapter, g.title)"
                            />
                        </div>
                    </div>
                </section>

                <!-- 已写 / 计划分界 -->
                <div class="r2-divider-cut">已写至第 {{ WRITTEN_UNTIL }} 章 · 以下为计划</div>

                <!-- 计划章节 -->
                <template v-for="g in plannedChapters" :key="g.chapter">
                    <div v-if="g.gapBefore" class="r2-gap-strip">
                        <span>中间间隔 <strong class="r2-num">{{ g.gapBefore }}</strong> 章无该线推进</span>
                        <button type="button" class="r2-gap-btn" @click="addBeatAtIntersection(`ch-${g.chapter - 1}`, lineFilter === 'all' ? '官方的腐败' : lineFilter)">+ 在此区间补一拍</button>
                    </div>
                    <section class="r2-chapter r2-chapter--planned">
                        <div class="r2-chapter__head">
                            <div class="r2-chapter__title">
                                <span class="r2-chapter__num">第 {{ g.chapter }} 章</span>
                                <span class="r2-chapter__name">{{ g.title }}</span>
                                <Badge variant="outline" tone="accent" size="sm">计划</Badge>
                            </div>
                            <span class="r2-num r2-chapter__count">{{ g.items.length }} 拍</span>
                        </div>
                        <div class="r2-blocks">
                            <article v-for="b in g.items" :key="b.id" class="r2-block r2-block--planned">
                                <span class="r2-grip" aria-hidden="true"><span class="i-lucide-grip-vertical r2-ico" /></span>
                                <div class="r2-block__body">
                                    <input v-model="b.summary" class="r2-block__title" aria-label="节拍摘要" />
                                    <textarea v-model="b.note" rows="2" class="r2-block__note" placeholder="写下计划思路…" />
                                    <div class="r2-block__meta">
                                        <span v-for="l in b.lines" :key="l" class="r2-chip">
                                            <span class="r2-dot" :data-tier="lineTier(l)" />
                                            {{ l }}
                                        </span>
                                        <span v-for="a in b.actors" :key="a" class="r2-actor">{{ a }}</span>
                                        <span v-if="b.settingChange" class="r2-change">{{ b.settingChange }}</span>
                                        <span v-for="t in b.tags" :key="t" class="r2-tag">{{ t }}</span>
                                        <button type="button" class="r2-inline-add">+ 关联</button>
                                    </div>
                                </div>
                            </article>
                            <div class="r2-ghost-row">
                                <span class="i-lucide-plus r2-ico" aria-hidden="true" />
                                <input
                                    v-model="draftByChapter[String(g.chapter)]"
                                    class="r2-ghost-input"
                                    placeholder="写下一拍，按 Enter 续写…"
                                    @keydown.enter.prevent="addBeatToChapter(g.chapter, g.title)"
                                />
                            </div>
                        </div>
                    </section>
                </template>
            </div>

            <!-- 右侧停靠：未排章灵感池 -->
            <aside v-if="showPool" class="r2-pool">
                <div class="r2-pool__head">
                    <span class="r2-pool__title">
                        <span class="i-lucide-sparkles r2-ico" aria-hidden="true" />
                        未排章灵感
                        <span class="r2-num">{{ pool.length }}</span>
                    </span>
                    <IconButton aria-label="收起未排章" size="sm" @click="showPool = false">
                        <span class="i-lucide-x r2-ico" aria-hidden="true" />
                    </IconButton>
                </div>
                <div class="r2-pool__list">
                    <div v-for="item in pool" :key="item.id" class="r2-pool__item">
                        <div class="r2-pool__top">
                            <span class="i-lucide-grip-vertical r2-ico r2-pool__grip" aria-hidden="true" />
                            <div class="r2-pool__summary">{{ item.summary }}</div>
                        </div>
                        <div v-if="item.note" class="r2-pool__note">{{ item.note }}</div>
                        <div class="r2-pool__foot">
                            <span class="r2-chip">
                                <span class="r2-dot" :data-tier="lineTier(item.lines[0] ?? '')" />
                                {{ item.lines[0] }}
                            </span>
                            <Button size="sm" variant="ghost" @click="schedulePoolItem(item.id, 4)">排入第 4 章</Button>
                        </div>
                    </div>
                </div>
            </aside>
        </div>

        <!-- 方案 B：左章线骨架 + 右常驻编辑器 -->
        <div v-else-if="currentMode === 'master-detail'" class="r2-split">
            <aside class="r2-split__list">
                <div class="r2-tree-group">
                    <div class="r2-tree-group__label">前史 <span class="r2-num">{{ backstoryBeats.length }}</span></div>
                    <button
                        v-for="b in backstoryBeats"
                        :key="b.id"
                        type="button"
                        class="r2-tree-item"
                        :class="{'r2-tree-item--active': selectedId === b.id}"
                        @click="selectedId = b.id"
                    >
                        <span class="r2-status-dot" data-status="written" />
                        <span class="r2-tree-item__text">{{ b.summary }}</span>
                    </button>
                </div>

                <div v-for="g in chapterGroups" :key="g.chapter" class="r2-tree-group">
                    <div v-if="g.gapBefore" class="r2-tree-gap">间隔 {{ g.gapBefore }} 章</div>
                    <div class="r2-tree-group__label">
                        <span>第 {{ g.chapter }} 章 · {{ g.title }}</span>
                        <span class="r2-tree-badge">{{ g.written ? "已写" : "计划" }}</span>
                    </div>
                    <button
                        v-for="b in g.items"
                        :key="b.id"
                        type="button"
                        class="r2-tree-item"
                        :class="{'r2-tree-item--active': selectedId === b.id}"
                        @click="selectedId = b.id"
                    >
                        <span class="r2-status-dot" :data-status="b.status" />
                        <span class="r2-tree-item__text">{{ b.summary }}</span>
                    </button>
                </div>

                <div class="r2-tree-group">
                    <div class="r2-tree-group__label">未排章 <span class="r2-num">{{ pool.length }}</span></div>
                    <button
                        v-for="b in pool"
                        :key="b.id"
                        type="button"
                        class="r2-tree-item"
                        :class="{'r2-tree-item--active': selectedId === b.id}"
                        @click="selectedId = b.id"
                    >
                        <span class="r2-status-dot" data-status="planned" />
                        <span class="r2-tree-item__text">{{ b.summary }}</span>
                    </button>
                </div>
            </aside>

            <section v-if="selectedBeat" class="r2-split__editor">
                <div class="r2-editor__top">
                    <span class="r2-editor__loc">
                        {{ selectedBeat.at === "backstory" ? "前史" : selectedBeat.at === "unscheduled" ? "未排章" : `第 ${selectedBeat.chapter} 章 · ${selectedBeat.chapterTitle ?? ""}` }}
                    </span>
                    <ChoiceGroup
                        v-model="selectedBeat.status"
                        size="sm"
                        aria-label="节拍状态"
                        :options="[{value: 'written', label: '已写'}, {value: 'planned', label: '计划'}]"
                    />
                </div>

                <input v-model="selectedBeat.summary" class="r2-editor__title" aria-label="节拍标题" />
                <textarea v-model="selectedBeat.note" rows="4" class="r2-editor__note" placeholder="写下事件经过、冲突推进、情绪落点…" />

                <div class="r2-editor__grid">
                    <div class="r2-field">
                        <span class="r2-field__label">所属剧情线</span>
                        <div class="r2-chip-row">
                            <button
                                v-for="l in PLOTLINES"
                                :key="l.id"
                                type="button"
                                class="r2-pick-chip"
                                :class="{'r2-pick-chip--on': selectedBeat.lines.includes(l.name)}"
                                @click="toggleArrayItem(selectedBeat.lines, l.name)"
                            >
                                <span class="r2-dot" :data-tier="l.tier" />
                                {{ l.name }}
                            </button>
                        </div>
                    </div>

                    <div class="r2-field">
                        <span class="r2-field__label">出场人物</span>
                        <div class="r2-chip-row">
                            <button
                                v-for="actor in ALL_ACTORS"
                                :key="actor"
                                type="button"
                                class="r2-pick-chip"
                                :class="{'r2-pick-chip--on': selectedBeat.actors.includes(actor)}"
                                @click="toggleArrayItem(selectedBeat.actors, actor)"
                            >
                                {{ actor }}
                            </button>
                        </div>
                    </div>

                    <div class="r2-field">
                        <span class="r2-field__label">关联设定变更</span>
                        <Input
                            size="sm"
                            :model-value="selectedBeat.settingChange ?? ''"
                            placeholder="例如：敏感物件状态、关系态度、知情变化…"
                            @update:model-value="(v: string | number) => (selectedBeat && (selectedBeat.settingChange = String(v)))"
                        />
                    </div>

                    <div class="r2-field">
                        <span class="r2-field__label">伏笔与秘密节点</span>
                        <div class="r2-chip-row">
                            <Badge v-for="t in selectedBeat.tags" :key="t" variant="soft" tone="neutral" size="sm">{{ t }}</Badge>
                            <Button size="sm" variant="ghost">+ 关联伏笔 / 秘密</Button>
                        </div>
                    </div>
                </div>

                <footer class="r2-editor__foot">
                    <div class="r2-editor__nav">
                        <Button size="sm" variant="ghost" @click="stepBeat(-1)">上一拍</Button>
                        <Button size="sm" variant="ghost" @click="stepBeat(1)">下一拍</Button>
                    </div>
                    <Button size="sm" variant="secondary" @click="addBeatAtIntersection('ch-4', selectedBeat.lines[0] ?? '做个好哥哥')">+ 新建下一拍</Button>
                </footer>
            </section>
        </div>

        <!-- 方案 C：章节 × 剧情线矩阵画板 + 右侧细编抽屉 -->
        <div v-else class="r2-matrix-wrap" :class="{'r2-matrix-wrap--inspect': Boolean(inspectedMatrixBeat)}">
            <div class="r2-matrix-scroll">
                <div class="r2-matrix">
                    <div class="r2-matrix__head">
                        <div class="r2-matrix__corner">章节</div>
                        <div v-for="l in PLOTLINES" :key="l.id" class="r2-matrix__col-head">
                            <span class="r2-dot" :data-tier="l.tier" />
                            <span>{{ l.name }}</span>
                            <span class="r2-matrix__tier">{{ l.tier === "main" ? "主" : "支" }}</span>
                        </div>
                    </div>

                    <template v-for="row in matrixRows" :key="row.key">
                        <div v-if="row.gapLabel" class="r2-matrix__gap">
                            <span>{{ row.label }}</span>
                            <span class="r2-matrix__gap-hint">{{ row.gapLabel }}</span>
                        </div>
                        <div v-else class="r2-matrix__row" :class="{'r2-matrix__row--planned': !row.written}">
                            <div class="r2-matrix__row-head">
                                <span class="r2-matrix__ch">{{ row.label }}</span>
                                <span v-if="row.sub" class="r2-matrix__sub">{{ row.sub }}</span>
                            </div>
                            <div v-for="l in PLOTLINES" :key="l.id" class="r2-matrix__cell">
                                <button
                                    v-for="b in cellBeats(row.key, l.name).primary"
                                    :key="b.id"
                                    type="button"
                                    class="r2-card"
                                    :class="{'r2-card--active': matrixInspector === b.id, 'r2-card--planned': b.status === 'planned'}"
                                    @click="matrixInspector = b.id"
                                >
                                    <div class="r2-card__text">{{ b.summary }}</div>
                                    <div class="r2-card__foot">
                                        <span>{{ b.actors.join("、") }}</span>
                                        <span v-if="b.tags.length" class="r2-card__tag">{{ b.tags[0] }}</span>
                                    </div>
                                </button>
                                <button
                                    v-for="r in cellBeats(row.key, l.name).refs"
                                    :key="`ref-${r.id}`"
                                    type="button"
                                    class="r2-ref-chip"
                                    @click="matrixInspector = r.id"
                                >
                                    <span class="i-lucide-layers r2-ico-xs" aria-hidden="true" />
                                    交汇：见「{{ r.lines[0] }}」
                                </button>
                                <button
                                    v-if="cellBeats(row.key, l.name).primary.length === 0 && cellBeats(row.key, l.name).refs.length === 0"
                                    type="button"
                                    class="r2-cell-add"
                                    @click="addBeatAtIntersection(row.key, l.name)"
                                >
                                    <span class="i-lucide-plus r2-ico" aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                    </template>
                </div>
            </div>

            <aside v-if="inspectedMatrixBeat" class="r2-drawer">
                <div class="r2-drawer__head">
                    <span class="r2-drawer__loc">
                        {{ inspectedMatrixBeat.at === "backstory" ? "前史" : `第 ${inspectedMatrixBeat.chapter} 章` }} · {{ inspectedMatrixBeat.lines[0] }}
                    </span>
                    <IconButton aria-label="关闭细编栏" size="sm" @click="matrixInspector = ''">
                        <span class="i-lucide-x r2-ico" aria-hidden="true" />
                    </IconButton>
                </div>
                <input v-model="inspectedMatrixBeat.summary" class="r2-drawer__title" aria-label="节拍摘要" />
                <textarea v-model="inspectedMatrixBeat.note" rows="4" class="r2-drawer__note" placeholder="补充事件经过与推进细节…" />
                <div class="r2-field">
                    <span class="r2-field__label">所属剧情线</span>
                    <div class="r2-chip-row">
                        <button
                            v-for="l in PLOTLINES"
                            :key="l.id"
                            type="button"
                            class="r2-pick-chip"
                            :class="{'r2-pick-chip--on': inspectedMatrixBeat.lines.includes(l.name)}"
                            @click="toggleArrayItem(inspectedMatrixBeat.lines, l.name)"
                        >
                            <span class="r2-dot" :data-tier="l.tier" />
                            {{ l.name }}
                        </button>
                    </div>
                </div>
                <div class="r2-field">
                    <span class="r2-field__label">出场人物</span>
                    <div class="r2-chip-row">
                        <span v-for="a in inspectedMatrixBeat.actors" :key="a" class="r2-actor">{{ a }}</span>
                    </div>
                </div>
                <div v-if="inspectedMatrixBeat.settingChange" class="r2-field">
                    <span class="r2-field__label">关联设定变更</span>
                    <div class="r2-change">{{ inspectedMatrixBeat.settingChange }}</div>
                </div>
                <div v-if="inspectedMatrixBeat.tags.length" class="r2-field">
                    <span class="r2-field__label">伏笔 / 秘密</span>
                    <div class="r2-chip-row">
                        <Badge v-for="t in inspectedMatrixBeat.tags" :key="t" variant="soft" tone="neutral" size="sm">{{ t }}</Badge>
                    </div>
                </div>
            </aside>
        </div>
    </div>
</template>

<style scoped>
.r2-shell {
    background: var(--bg-panel);
    color: var(--text-main);
    min-height: 620px;
    display: flex;
    flex-direction: column;
}
.r2-ico {
    display: inline-block;
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}
.r2-ico-xs {
    display: inline-block;
    width: 11px;
    height: 11px;
    flex-shrink: 0;
}
.r2-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    border-bottom: var(--border-w) solid var(--divider);
}
.r2-header__left,
.r2-header__right {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}
.r2-title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
}
.r2-line-select {
    width: 196px;
}
.r2-meta-count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.r2-num {
    font-variant-numeric: tabular-nums;
}
.r2-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--text-muted);
    flex-shrink: 0;
}
.r2-dot[data-tier="main"] {
    background: var(--accent-main);
}

/* 方案 A：分章文档块流 */
.r2-docflow {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 1;
}
.r2-docflow--with-pool {
    grid-template-columns: minmax(0, 1fr) 292px;
}
.r2-docflow__main {
    max-width: 780px;
    width: 100%;
    margin: 0 auto;
    padding: var(--space-5) var(--space-6) var(--space-7);
}
.r2-chapter {
    margin-bottom: var(--space-6);
}
.r2-chapter--backstory {
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}
.r2-chapter__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-3);
}
.r2-collapse {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    cursor: pointer;
}
.r2-chapter__title {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
}
.r2-chapter__num {
    font-size: var(--text-base);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.r2-chapter__name {
    font-size: var(--text-base);
    color: var(--text-secondary);
}
.r2-chapter__sub,
.r2-chapter__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-blocks {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.r2-block {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    border-bottom: var(--border-w) solid var(--divider);
}
.r2-block:hover,
.r2-block:focus-within {
    background: var(--bg-surface);
}
.r2-block--planned {
    border-bottom-style: dashed;
}
.r2-grip {
    color: var(--text-muted);
    opacity: 0.45;
    padding-top: 3px;
    cursor: grab;
}
.r2-block:hover .r2-grip {
    opacity: 1;
}
.r2-block__body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}
.r2-block__title {
    width: 100%;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    font: 600 var(--text-sm)/1.45 inherit;
    outline: none;
}
.r2-block__note {
    width: 100%;
    border: 0;
    padding: 0;
    resize: none;
    background: transparent;
    color: var(--text-secondary);
    font: 400 var(--text-xs)/1.6 inherit;
    outline: none;
}
.r2-block__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-top: 2px;
}
.r2-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
.r2-actor {
    font-size: var(--text-xs);
    color: var(--text-muted);
    padding: 1px 6px;
    border-radius: var(--radius-control);
    background: var(--bg-surface);
}
.r2-change {
    font-size: var(--text-xs);
    color: var(--accent-main);
    background: var(--accent-soft);
    padding: 1px 6px;
    border-radius: var(--radius-control);
}
.r2-tag {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    border: var(--border-w) solid var(--divider);
    padding: 0 6px;
    border-radius: var(--radius-control);
}
.r2-inline-add {
    border: 0;
    padding: 1px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
    opacity: 0.7;
}
.r2-inline-add:hover {
    opacity: 1;
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.r2-ghost-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-2) 26px;
    color: var(--text-muted);
}
.r2-ghost-input {
    flex: 1;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
    outline: none;
}
.r2-divider-cut {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-5) 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-divider-cut::before,
.r2-divider-cut::after {
    content: "";
    flex: 1;
    height: var(--border-w);
    background: var(--divider);
}
.r2-gap-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-3);
    margin: 0 0 var(--space-5);
    border: var(--border-w) dashed var(--divider);
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-gap-btn {
    border: 0;
    background: transparent;
    color: var(--accent-main);
    font-size: var(--text-xs);
    cursor: pointer;
}

/* 停靠灵感池 */
.r2-pool {
    border-left: var(--border-w) solid var(--divider);
    background: var(--bg-surface);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}
.r2-pool__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.r2-pool__title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    font-weight: 600;
}
.r2-pool__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}
.r2-pool__item {
    padding: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    border: var(--border-w) solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.r2-pool__top {
    display: flex;
    align-items: flex-start;
    gap: 4px;
}
.r2-pool__grip {
    color: var(--text-muted);
    flex-shrink: 0;
    margin-top: 3px;
}
.r2-pool__summary {
    font-size: var(--text-xs);
    font-weight: 500;
    line-height: 1.45;
}
.r2-pool__note {
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.5;
    padding-left: 17px;
}
.r2-pool__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-left: 17px;
}

/* 方案 B：主从双栏 */
.r2-split {
    display: grid;
    grid-template-columns: 310px minmax(0, 1fr);
    flex: 1;
}
.r2-split__list {
    border-right: var(--border-w) solid var(--divider);
    background: var(--bg-surface);
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}
.r2-tree-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.r2-tree-group__label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px var(--space-2);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-muted);
}
.r2-tree-badge {
    font-weight: 400;
}
.r2-tree-gap {
    padding: 4px var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-muted);
    border-left: 2px dashed var(--divider);
    margin: 4px 0 4px var(--space-2);
}
.r2-tree-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    border: 0;
    padding: 6px var(--space-2);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
}
.r2-tree-item:hover {
    background: var(--overlay-item-active);
}
.r2-tree-item--active {
    background: var(--accent-soft);
    color: var(--accent-main);
    font-weight: 500;
}
.r2-tree-item__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.r2-status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    background: var(--text-main);
}
.r2-status-dot[data-status="planned"] {
    background: transparent;
    border: 1.5px dashed var(--text-secondary);
}
.r2-split__editor {
    padding: var(--space-6) var(--space-7);
    max-width: 720px;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}
.r2-editor__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.r2-editor__loc {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-editor__title {
    width: 100%;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    font: 600 var(--text-lg)/1.35 inherit;
    outline: none;
}
.r2-editor__note {
    width: 100%;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    padding: var(--space-3);
    background: var(--bg-surface);
    color: var(--text-main);
    font: 400 var(--text-sm)/1.65 inherit;
    resize: vertical;
    outline: none;
}
.r2-editor__grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding-top: var(--space-2);
    border-top: var(--border-w) solid var(--divider);
}
.r2-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.r2-field__label {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-chip-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}
.r2-pick-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid var(--divider);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
}
.r2-pick-chip--on {
    border-color: var(--accent-main);
    background: var(--accent-soft);
    color: var(--accent-main);
}
.r2-editor__foot {
    margin-top: auto;
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.r2-editor__nav {
    display: flex;
    gap: var(--space-2);
}

/* 方案 C：章节 × 剧情线矩阵画板 */
.r2-matrix-wrap {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 1;
}
.r2-matrix-wrap--inspect {
    grid-template-columns: minmax(0, 1fr) 308px;
}
.r2-matrix-scroll {
    overflow-x: auto;
    padding: var(--space-4) var(--space-5);
}
.r2-matrix {
    min-width: 760px;
}
.r2-matrix__head,
.r2-matrix__row {
    display: grid;
    grid-template-columns: 112px repeat(4, minmax(156px, 1fr));
    gap: var(--space-2);
    align-items: stretch;
}
.r2-matrix__head {
    padding-bottom: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-matrix__col-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--text-main);
}
.r2-matrix__tier {
    font-weight: 400;
    color: var(--text-muted);
}
.r2-matrix__row {
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.r2-matrix__row--planned {
    border-bottom-style: dashed;
}
.r2-matrix__row-head {
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    padding-top: 4px;
    gap: 2px;
}
.r2-matrix__ch {
    font-size: var(--text-xs);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}
.r2-matrix__sub {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-matrix__gap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-2) var(--space-3);
    margin: var(--space-2) 0;
    border-radius: var(--radius-control);
    border: var(--border-w) dashed var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-matrix__gap-hint {
    color: var(--accent-main);
}
.r2-matrix__cell {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 56px;
}
.r2-card {
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-surface);
    padding: 7px 9px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.r2-card--planned {
    border-style: dashed;
    background: transparent;
}
.r2-card--active {
    border-color: var(--accent-main);
    background: var(--accent-soft);
}
.r2-card__text {
    font-size: var(--text-xs);
    line-height: 1.45;
    color: var(--text-main);
}
.r2-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    font-size: 11px;
    color: var(--text-muted);
}
.r2-card__tag {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.r2-ref-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: var(--border-w) dashed var(--divider);
    border-radius: var(--radius-control);
    background: transparent;
    padding: 4px 7px;
    font-size: 11px;
    color: var(--text-muted);
    cursor: pointer;
}
.r2-cell-add {
    flex: 1;
    min-height: 44px;
    border: var(--border-w) dashed transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
}
.r2-matrix__cell:hover .r2-cell-add {
    border-color: var(--divider);
    color: var(--text-muted);
}
.r2-drawer {
    border-left: var(--border-w) solid var(--divider);
    background: var(--bg-surface);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}
.r2-drawer__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.r2-drawer__loc {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.r2-drawer__title {
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
    font: 600 var(--text-sm)/1.45 inherit;
    outline: none;
}
.r2-drawer__note {
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    padding: var(--space-2);
    background: var(--bg-panel);
    color: var(--text-main);
    font: 400 var(--text-xs)/1.6 inherit;
    resize: vertical;
    outline: none;
}
</style>
