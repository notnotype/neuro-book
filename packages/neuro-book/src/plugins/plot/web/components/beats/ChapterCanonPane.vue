<script setup lang="ts">
/** “本章剧情”独立「设定」页签（同名 .md）：词条博物签，复用 nb-ui 控件实现即时全书检索、无底槽色点分类筛选、三层归拢与正文双向定位。 */
import {computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch} from "vue";

import {Button, DropdownMenu, Input} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {ReadPhase} from "../../beats/chapter-plot-reads";
import type {CanonLinkCard, CanonProseCard, CanonSpecimen, ChapterCanonData, ProseTermHit} from "../../beats/use-chapter-canon";
import {usePlotText} from "../../text";
import ChapterCanonCard from "./ChapterCanonCard.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterCanonPane"});

const props = defineProps<{
    data: ChapterCanonData | null;
    phase: ReadPhase;
}>();

const emit = defineEmits<{
    (event: "locate-prose", payload: {readonly entryId: string; readonly hit: ProseTermHit; readonly index: number; readonly total: number}): void;
    (event: "open-entry", entryId: string): void;
    (event: "new-entry"): void;
    (event: "retry"): void;
}>();

const text = usePlotText();
const root = useTemplateRef<HTMLElement>("root");

const query = ref("");
/** 空串表示“全部”。 */
const selectedKind = ref("");
const expanded = reactive<Record<string, boolean>>({});
const restExpanded = ref(false);
const hitCursor = reactive<Record<string, number>>({});
const linkedEntryIds = ref<ReadonlySet<string>>(new Set());
let pulseTimer: ReturnType<typeof setTimeout> | undefined;

/** 容器实测宽度同步驱动前排分类芯片数，确保窄宽下收进「更多」的种类（如组织/物种）选中时按钮亮起并回显种类名。 */
const paneWidth = ref<number | null>(null);
let paneObserver: ResizeObserver | null = null;
onMounted(() => {
    const el = root.value;
    if (el === null) return;
    const sync = (): void => {
        if (el.clientWidth > 0) paneWidth.value = el.clientWidth;
    };
    sync();
    if (typeof ResizeObserver === "function") {
        paneObserver = new ResizeObserver(sync);
        paneObserver.observe(el);
    }
});
onBeforeUnmount(() => {
    clearTimeout(pulseTimer);
    paneObserver?.disconnect();
});

// 换章时重置正文定位游标与脉冲高亮，保留搜索/展开习惯清晰自然。
watch(() => props.data?.chapter ?? null, () => {
    for (const key of Object.keys(hitCursor)) delete hitCursor[key];
    linkedEntryIds.value = new Set();
    clearTimeout(pulseTimer);
});

const KIND_COLOR: Readonly<Record<string, string>> = {
    "地点": "var(--ccp-kind-place)",
    "物品": "var(--ccp-kind-item)",
    "组织": "var(--ccp-kind-org)",
    "物种": "var(--ccp-kind-species)",
    "概念": "var(--ccp-kind-concept)",
    "世界规则": "var(--ccp-kind-rule)",
    "底稿": "var(--ccp-kind-manuscript)",
};

const kindColor = (kind: string): string => KIND_COLOR[kind] ?? "var(--ccp-kind-concept)";
const kindShort = (kind: string): string => (kind === "世界规则" ? text("cheat.canon.kindRuleShort") : kind);

const allEntries = computed<readonly CanonSpecimen[]>(() => props.data?.all ?? []);
const availableKinds = computed<readonly string[]>(() => props.data?.kinds ?? []);

/** 按容器实测宽决定顶栏直接平铺的高频种类数：<=270px 显 2 个，<=350px 显 3 个，宽栏显 4 个；其余一律收进「更多」。 */
const visiblePrimaryCount = computed(() => {
    const width = paneWidth.value;
    if (width === null) return 4;
    if (width <= 270) return 2;
    if (width <= 350) return 3;
    return 4;
});
const primaryKinds = computed<readonly string[]>(() => availableKinds.value.slice(0, visiblePrimaryCount.value));
const hiddenKinds = computed<readonly string[]>(() => availableKinds.value.slice(visiblePrimaryCount.value));
const moreMenuItems = computed<DropdownMenuItemData[]>(() => hiddenKinds.value.map((kind) => ({
    id: kind,
    type: "radio",
    group: "canon-kind",
    label: kind,
    checked: selectedKind.value === kind,
})));
const moreSelected = computed(() => selectedKind.value !== "" && hiddenKinds.value.includes(selectedKind.value));

const isFiltering = computed(() => query.value.trim() !== "" || selectedKind.value !== "");

const proseHitById = computed(() => new Map((props.data?.proseHits ?? []).map((item) => [item.entry.id, item])));
const beatLinkById = computed(() => new Map((props.data?.beatLinks ?? []).map((item) => [item.entry.id, item])));
const contextById = computed(() => new Map((props.data?.context ?? []).map((item) => [item.entry.id, item])));

function matchesFilter(entry: CanonSpecimen): boolean {
    if (selectedKind.value !== "" && entry.kind !== selectedKind.value) return false;
    const q = query.value.trim().toLowerCase();
    if (q === "") return true;
    const hay = [
        entry.name,
        entry.kind,
        entry.summary,
        entry.ruleNote ?? "",
        ...entry.aliases,
        ...entry.fields.flatMap((field) => [field.label, field.value]),
        ...entry.textLines,
    ].join(" ").toLowerCase();
    return hay.includes(q);
}

interface RenderCard {
    readonly entry: CanonSpecimen;
    readonly prose: CanonProseCard | null;
    readonly sourceTag: string;
    readonly reason: string;
}

const filteredCards = computed<readonly RenderCard[]>(() => {
    if (!isFiltering.value) return [];
    const matched = allEntries.value.filter(matchesFilter);
    // 本章命中的优先排前面，其余保持书内种类顺序。
    const rank = (id: string): number => (proseHitById.value.has(id) ? 0 : beatLinkById.value.has(id) ? 1 : contextById.value.has(id) ? 2 : 3);
    return [...matched].sort((a, b) => rank(a.id) - rank(b.id)).map((entry): RenderCard => {
        const prose = proseHitById.value.get(entry.id) ?? null;
        const beat = beatLinkById.value.get(entry.id) ?? null;
        const ctx = contextById.value.get(entry.id) ?? null;
        return {
            entry,
            prose,
            sourceTag: beat?.sourceTag ?? ctx?.sourceTag ?? text("cheat.canon.sourceBook"),
            reason: prose?.reason ?? beat?.reason ?? ctx?.reason ?? "",
        };
    });
});

const appearTotal = computed(() => (props.data?.proseHits.length ?? 0) + (props.data?.beatLinks.length ?? 0));
const shouldShowRest = computed(() => restExpanded.value || appearTotal.value === 0);
const restPreview = computed(() => (props.data?.rest ?? []).slice(0, 4).map((entry) => entry.name).join(text("fmt.list")));
const searchPlaceholder = computed(() => (allEntries.value.length > 0
    ? text("cheat.canon.searchPlaceholder", {count: allEntries.value.length})
    : text("cheat.canon.searchPlaceholderEmpty")));

function toggleEntry(id: string): void {
    expanded[id] = !expanded[id];
}

function locateProse(prose: CanonProseCard): void {
    if (prose.hits.length === 0) return;
    const idx = (hitCursor[prose.entry.id] ?? 0) % prose.hits.length;
    hitCursor[prose.entry.id] = idx + 1;
    emit("locate-prose", {entryId: prose.entry.id, hit: prose.hits[idx]!, index: idx, total: prose.hits.length});
}

function resetFilter(): void {
    query.value = "";
    selectedKind.value = "";
}

/** 供宿主在作者点击左侧正文设定词时调用：同名多条目（如概念+世界规则）全部展开并脉冲高亮，平滑滚至首条。 */
function focusEntry(ids: readonly string[]): boolean {
    const validIds = new Set(allEntries.value.map((entry) => entry.id));
    const matched = [...new Set(ids.filter((id) => validIds.has(id)))];
    if (matched.length === 0) return false;
    query.value = "";
    selectedKind.value = "";
    const restIds = new Set((props.data?.rest ?? []).map((entry) => entry.id));
    for (const id of matched) {
        expanded[id] = true;
        if (restIds.has(id)) restExpanded.value = true;
    }
    const nextLinked = new Set(matched);
    linkedEntryIds.value = nextLinked;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
        if (linkedEntryIds.value === nextLinked) linkedEntryIds.value = new Set();
    }, 2000);
    const first = matched[0]!;
    void nextTick(() => {
        const card = root.value?.querySelector<HTMLElement>(`[data-canon-card="${CSS.escape(first)}"]`);
        card?.scrollIntoView({block: "nearest", behavior: "smooth"});
    });
    return true;
}

defineExpose({focusEntry});

const proseCard = (item: CanonProseCard): RenderCard => ({entry: item.entry, prose: item, sourceTag: "", reason: item.reason});
const linkCard = (item: CanonLinkCard): RenderCard => ({entry: item.entry, prose: null, sourceTag: item.sourceTag, reason: item.reason});
const restCard = (entry: CanonSpecimen): RenderCard => ({entry, prose: null, sourceTag: text("cheat.canon.sourceBook"), reason: ""});
</script>

<template>
    <div ref="root" class="ccp cp-scope" data-cheat-canon>
        <div v-if="props.data === null && props.phase === 'failed'" class="ccp-state cp-card" role="status" data-canon-failed>
            <p>{{ text("cheat.canon.readFailed") }}</p>
            <Button size="xs" variant="paper" data-canon-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
        </div>
        <div v-else-if="props.data === null" class="cp-card" role="status" aria-busy="true">
            <div class="cp-lines"><span class="sr-only">{{ text("page.loading") }}</span></div>
        </div>

        <template v-else>
            <!-- 顶栏工具区：即时搜索框 + 无底槽彩色圆点分类筛选 -->
            <div class="ccp-toolbar">
                <Input
                    v-model="query"
                    size="sm"
                    icon-class="i-lucide-search"
                    clearable
                    :placeholder="searchPlaceholder"
                    :aria-label="text('cheat.canon.searchLabel')"
                    data-canon-search
                />

                <div v-if="availableKinds.length > 0" class="ccp-filters" role="group" :aria-label="text('cheat.canon.kindFilterLabel')">
                    <button
                        type="button"
                        class="ccp-filter-btn nb-ui-focus-ring"
                        :aria-pressed="selectedKind === ''"
                        data-canon-kind="all"
                        @click="selectedKind = ''"
                    >
                        <span class="nb-ui-bold-stable" :data-label="text('cheat.canon.kindAll')"><span>{{ text("cheat.canon.kindAll") }}</span></span>
                    </button>

                    <button
                        v-for="kind in primaryKinds"
                        :key="kind"
                        type="button"
                        class="ccp-filter-btn nb-ui-focus-ring"
                        :aria-pressed="selectedKind === kind"
                        :data-canon-kind="kind"
                        @click="selectedKind = kind"
                    >
                        <span class="ccp-kind-dot" :style="{background: kindColor(kind)}" aria-hidden="true" />
                        <span class="nb-ui-bold-stable" :data-label="kindShort(kind)"><span>{{ kindShort(kind) }}</span></span>
                    </button>

                    <DropdownMenu v-if="hiddenKinds.length > 0" :items="moreMenuItems" align="end" @select="(id: string) => (selectedKind = id)">
                        <button
                            type="button"
                            class="ccp-filter-btn ccp-filter-btn--more nb-ui-focus-ring"
                            :aria-pressed="moreSelected"
                            data-canon-kind-more
                        >
                            <span v-if="moreSelected" class="ccp-kind-dot" :style="{background: kindColor(selectedKind)}" aria-hidden="true" />
                            <span>{{ moreSelected ? kindShort(selectedKind) : text("cheat.canon.kindMore") }}</span>
                            <span class="i-lucide-chevron-down" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                </div>
            </div>

            <!-- 检索 / 分类筛选态：跨全书统一列表 -->
            <section v-if="isFiltering" class="ccp-section" data-canon-search-results>
                <header class="ccp-sec-head">
                    <div class="ccp-sec-head__left">
                        <span class="ccp-sec-head__title">{{ text("cheat.canon.sectionResults") }}</span>
                        <span class="ccp-sec-head__count">{{ text("cheat.canon.countItems", {count: filteredCards.length}) }}</span>
                    </div>
                    <Button size="xs" variant="ghost" data-canon-reset @click="resetFilter">{{ text("cheat.canon.resetFilter") }}</Button>
                </header>

                <div v-if="filteredCards.length > 0" class="ccp-list">
                    <ChapterCanonCard
                        v-for="card in filteredCards"
                        :key="card.entry.id"
                        :entry="card.entry"
                        :prose="card.prose"
                        :source-tag="card.sourceTag"
                        :reason="card.reason"
                        :kind-color="kindColor(card.entry.kind)"
                        :kind-short="kindShort(card.entry.kind)"
                        :expanded="!!expanded[card.entry.id]"
                        :linked="linkedEntryIds.has(card.entry.id)"
                        @toggle="toggleEntry(card.entry.id)"
                        @locate="locateProse"
                        @open-entry="(id) => emit('open-entry', id)"
                    />
                </div>
                <div v-else class="ccp-empty-card" data-canon-empty-search>
                    <p>{{ text("cheat.canon.emptySearch", {query: query.trim() || selectedKind}) }}</p>
                </div>
            </section>

            <!-- 默认三层归拢视图：本章出场 -> 在场背景与常驻规则 -> 全书其余设定 -->
            <template v-else>
                <div v-if="allEntries.length === 0" class="ccp-empty-card" data-canon-empty-book>
                    <p>{{ text("cheat.canon.emptyBook") }}</p>
                    <div class="ccp-empty-card__acts">
                        <Button size="xs" variant="paper" data-canon-new @click="emit('new-entry')">{{ text("cheat.canon.newEntry") }}</Button>
                    </div>
                </div>

                <template v-else>
                    <!-- 第一层：本章出场（正文命中 + 节拍/粗纲关联） -->
                    <section class="ccp-section" data-canon-section="appear">
                        <header class="ccp-sec-head">
                            <div class="ccp-sec-head__left">
                                <span class="ccp-sec-head__title">{{ text("cheat.canon.sectionAppear") }}</span>
                                <span class="ccp-sec-head__count">{{ text("cheat.canon.countItems", {count: appearTotal}) }}</span>
                            </div>
                        </header>

                        <template v-if="appearTotal > 0">
                            <div v-if="props.data.proseHits.length > 0" class="ccp-sub">
                                <div class="ccp-sub__label">{{ text("cheat.canon.subProseHits") }}</div>
                                <div class="ccp-list">
                                    <ChapterCanonCard
                                        v-for="card in props.data.proseHits.map(proseCard)"
                                        :key="card.entry.id"
                                        :entry="card.entry"
                                        :prose="card.prose"
                                        :source-tag="card.sourceTag"
                                        :reason="card.reason"
                                        :kind-color="kindColor(card.entry.kind)"
                                        :kind-short="kindShort(card.entry.kind)"
                                        :expanded="!!expanded[card.entry.id]"
                                        :linked="linkedEntryIds.has(card.entry.id)"
                                        @toggle="toggleEntry(card.entry.id)"
                                        @locate="locateProse"
                                        @open-entry="(id) => emit('open-entry', id)"
                                    />
                                </div>
                            </div>

                            <div v-if="props.data.beatLinks.length > 0" class="ccp-sub">
                                <div class="ccp-sub__label">{{ text("cheat.canon.subBeatLinks") }}</div>
                                <div class="ccp-list">
                                    <ChapterCanonCard
                                        v-for="card in props.data.beatLinks.map(linkCard)"
                                        :key="card.entry.id"
                                        :entry="card.entry"
                                        :prose="card.prose"
                                        :source-tag="card.sourceTag"
                                        :reason="card.reason"
                                        :kind-color="kindColor(card.entry.kind)"
                                        :kind-short="kindShort(card.entry.kind)"
                                        :expanded="!!expanded[card.entry.id]"
                                        :linked="linkedEntryIds.has(card.entry.id)"
                                        @toggle="toggleEntry(card.entry.id)"
                                        @locate="locateProse"
                                        @open-entry="(id) => emit('open-entry', id)"
                                    />
                                </div>
                            </div>
                        </template>

                        <div v-else class="ccp-empty-card" data-canon-empty-appear>
                            <p>{{ text("cheat.canon.emptyAppear") }}</p>
                            <div class="ccp-empty-card__acts">
                                <Button size="xs" variant="paper" data-canon-new @click="emit('new-entry')">{{ text("cheat.canon.newEntry") }}</Button>
                            </div>
                        </div>
                    </section>

                    <!-- 第二层：在场背景与常驻规则 -->
                    <section v-if="props.data.context.length > 0" class="ccp-section" data-canon-section="context">
                        <header class="ccp-sec-head">
                            <div class="ccp-sec-head__left">
                                <span class="ccp-sec-head__title">{{ text("cheat.canon.sectionContext") }}</span>
                                <span class="ccp-sec-head__count">{{ text("cheat.canon.countItems", {count: props.data.context.length}) }}</span>
                            </div>
                        </header>
                        <div class="ccp-list">
                            <ChapterCanonCard
                                v-for="card in props.data.context.map(linkCard)"
                                :key="card.entry.id"
                                :entry="card.entry"
                                :prose="card.prose"
                                :source-tag="card.sourceTag"
                                :reason="card.reason"
                                :kind-color="kindColor(card.entry.kind)"
                                :kind-short="kindShort(card.entry.kind)"
                                :expanded="!!expanded[card.entry.id]"
                                :linked="linkedEntryIds.has(card.entry.id)"
                                @toggle="toggleEntry(card.entry.id)"
                                @locate="locateProse"
                                @open-entry="(id) => emit('open-entry', id)"
                            />
                        </div>
                    </section>

                    <!-- 第三层：全书其余设定（默认收折成一行，空章自动展开速查） -->
                    <section v-if="props.data.rest.length > 0" class="ccp-section" data-canon-section="rest">
                        <button type="button" class="ccp-rest-toggle nb-ui-focus-ring" :aria-expanded="shouldShowRest" data-canon-rest-toggle @click="restExpanded = !restExpanded">
                            <span class="ccp-rest-toggle__main">
                                <span class="ccp-rest-toggle__title">{{ text("cheat.canon.restTitle", {count: props.data.rest.length}) }}</span>
                                <span v-if="!shouldShowRest" class="ccp-rest-toggle__sub">{{ restPreview !== "" ? text("cheat.canon.restSub", {preview: restPreview}) : text("cheat.canon.restSubShort") }}</span>
                            </span>
                            <span class="ccp-rest-toggle__chevron i-lucide-chevron-down" aria-hidden="true" />
                        </button>
                        <Transition name="nb-ui-expand">
                            <div v-if="shouldShowRest" class="nb-ui-expand">
                                <div>
                                    <div class="ccp-list ccp-list--rest">
                                        <ChapterCanonCard
                                            v-for="card in props.data.rest.map(restCard)"
                                            :key="card.entry.id"
                                            :entry="card.entry"
                                            :prose="card.prose"
                                            :source-tag="card.sourceTag"
                                            :reason="card.reason"
                                            :kind-color="kindColor(card.entry.kind)"
                                            :kind-short="kindShort(card.entry.kind)"
                                            :expanded="!!expanded[card.entry.id]"
                                            :linked="linkedEntryIds.has(card.entry.id)"
                                            @toggle="toggleEntry(card.entry.id)"
                                            @locate="locateProse"
                                            @open-entry="(id) => emit('open-entry', id)"
                                        />
                                    </div>
                                </div>
                            </div>
                        </Transition>
                    </section>
                </template>
            </template>
        </template>
    </div>
</template>

<style scoped>
/* 温和博物种类色点与正文设定词暖赭洗底：全部由 nb-ui L1 语义变量经 oklch / srgb 派生，零字面色，亮暗双态均保彩度不撞色。 */
.ccp {
    --ccp-kind-place: color-mix(in oklch, var(--status-success) 82%, var(--text-secondary));
    --ccp-kind-item: var(--status-warning);
    --ccp-kind-org: color-mix(in oklch, var(--status-info) 78%, var(--accent-main));
    --ccp-kind-species: color-mix(in oklch, var(--accent-main) 50%, var(--status-danger));
    --ccp-kind-concept: color-mix(in oklch, var(--status-warning) 36%, var(--text-muted));
    --ccp-kind-rule: color-mix(in oklch, var(--status-danger) 88%, var(--text-main));
    --ccp-kind-manuscript: var(--text-muted);
    --ccp-prose-bg: color-mix(in srgb, var(--status-warning) 12%, transparent);
    --ccp-prose-bg-hover: color-mix(in srgb, var(--status-warning) 21%, transparent);
}

.ccp-state {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 14px;
    color: var(--text-muted);
    font-size: 12.5px;
}

.ccp-state > p {
    margin: 0;
}

.ccp-toolbar {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 12px;
}

/* 无灰底槽的分类芯片条：单行不挪位，选中项独立浮起白纸块 */
.ccp-filters {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 3px;
}

.ccp-filter-btn {
    display: inline-flex;
    height: 25px;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    border-radius: var(--radius-button-sm);
    color: var(--text-muted);
    font-size: 11.5px;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast), box-shadow var(--motion-fast);
}

.ccp-filter-btn:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.ccp-filter-btn[aria-pressed="true"] {
    background: var(--surface-elevated, var(--bg-panel));
    color: var(--text-main);
    font-weight: 600;
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent), 0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.ccp-filter-btn--more {
    gap: 3px;
    padding: 0 6px;
}

.ccp-filter-btn--more > .i-lucide-chevron-down {
    width: 11.5px;
    height: 11.5px;
    opacity: 0.72;
}

.ccp-kind-dot {
    display: inline-block;
    width: 5.5px;
    height: 5.5px;
    flex: none;
    border-radius: 99px;
}

.ccp-section + .ccp-section {
    margin-top: 16px;
}

.ccp-sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    padding: 0 2px;
}

.ccp-sec-head__left {
    display: flex;
    align-items: baseline;
    gap: 6px;
}

.ccp-sec-head__title {
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.01em;
}

.ccp-sec-head__count {
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    opacity: 0.8;
}

.ccp-sub + .ccp-sub {
    margin-top: 10px;
}

.ccp-sub__label {
    margin-bottom: 6px;
    padding: 0 2px;
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.85;
}

.ccp-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.ccp-list--rest {
    margin-top: 7px;
}

/* 全书其余设定折叠条 */
.ccp-rest-toggle {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 11px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background: color-mix(in srgb, var(--bg-panel) 60%, var(--bg-sidebar));
    text-align: start;
    transition: background-color var(--motion-fast), border-color var(--motion-fast);
}

.ccp-rest-toggle:hover {
    border-color: var(--border-strong);
    background: var(--bg-panel);
}

.ccp-rest-toggle__main {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 1px;
}

.ccp-rest-toggle__title {
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 500;
}

.ccp-rest-toggle__sub {
    color: var(--text-muted);
    font-size: 11.5px;
    opacity: 0.85;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccp-rest-toggle__chevron {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
    transition: transform var(--motion-fast);
}

.ccp-rest-toggle[aria-expanded="true"] > .ccp-rest-toggle__chevron {
    transform: rotate(180deg);
}

.ccp-empty-card {
    padding: 14px 12px;
    border: 1px solid var(--border-color);
    border-radius: 10px;
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 12.5px;
    line-height: 1.6;
}

.ccp-empty-card > p {
    margin: 0;
}

.ccp-empty-card__acts {
    margin-top: 9px;
}

@media (prefers-reduced-motion: reduce) {
    .ccp-rest-toggle__chevron {
        transition: none;
    }
}
</style>
