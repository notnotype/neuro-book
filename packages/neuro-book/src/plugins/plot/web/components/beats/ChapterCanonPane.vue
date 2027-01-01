<script setup lang="ts">
/** “本章剧情”独立「设定」页签（同名 .md）：词条博物签，复用 nb-ui 控件实现即时全书检索、无底槽色点分类筛选、三层归拢与正文双向定位。 */
import {computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch} from "vue";

import {Button, DropdownMenu, Input} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {ReadPhase} from "../../beats/chapter-plot-reads";
import type {CanonLinkCard, CanonProseCard, CanonSpecimen, ChapterCanonData, ProseTermHit} from "../../beats/use-chapter-canon";
import {usePlotText} from "../../text";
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
const linkedEntryId = ref<string | null>(null);
let pulseTimer: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => clearTimeout(pulseTimer));

// 换章时重置正文定位游标与脉冲高亮，保留搜索/展开习惯清晰自然。
watch(() => props.data?.chapter ?? null, () => {
    for (const key of Object.keys(hitCursor)) delete hitCursor[key];
    linkedEntryId.value = null;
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

/** 顶栏直接平铺最多 4 个高频种类（随窄宽渐进隐藏后 2 个进“更多”），其余一律收进“更多”。 */
const primaryKinds = computed<readonly string[]>(() => availableKinds.value.slice(0, 4));
const overflowKinds = computed<readonly string[]>(() => availableKinds.value.slice(4));
/** “更多”菜单里同时放溢出的种类与窄屏会隐藏的种类（第 3、4 个），确保 240px 下每个种类都一步可达。 */
const menuKinds = computed<readonly string[]>(() => [...primaryKinds.value.slice(2), ...overflowKinds.value]);
const moreMenuItems = computed<DropdownMenuItemData[]>(() => menuKinds.value.map((kind) => ({
    id: kind,
    type: "radio",
    group: "canon-kind",
    label: kind,
    checked: selectedKind.value === kind,
})));
const moreSelected = computed(() => selectedKind.value !== "" && overflowKinds.value.includes(selectedKind.value));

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

/** 供宿主在作者点击左侧正文设定词时调用：自动定位、展开并柔光脉冲高亮对应词条卡。 */
function focusEntry(ids: readonly string[]): boolean {
    const target = ids.find((id) => allEntries.value.some((entry) => entry.id === id));
    if (target === undefined) return false;
    query.value = "";
    selectedKind.value = "";
    expanded[target] = true;
    if ((props.data?.rest ?? []).some((entry) => entry.id === target)) restExpanded.value = true;
    linkedEntryId.value = target;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
        if (linkedEntryId.value === target) linkedEntryId.value = null;
    }, 2000);
    void nextTick(() => {
        const card = root.value?.querySelector<HTMLElement>(`[data-canon-card="${CSS.escape(target)}"]`);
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
                        v-for="(kind, idx) in primaryKinds"
                        :key="kind"
                        type="button"
                        class="ccp-filter-btn nb-ui-focus-ring"
                        :class="{'ccp-hide-mid': idx === 3, 'ccp-hide-narrow': idx === 2}"
                        :aria-pressed="selectedKind === kind"
                        :data-canon-kind="kind"
                        @click="selectedKind = kind"
                    >
                        <span class="ccp-kind-dot" :style="{background: kindColor(kind)}" aria-hidden="true" />
                        <span class="nb-ui-bold-stable" :data-label="kindShort(kind)"><span>{{ kindShort(kind) }}</span></span>
                    </button>

                    <DropdownMenu v-if="menuKinds.length > 0" :items="moreMenuItems" align="end" @select="(id: string) => (selectedKind = id)">
                        <button
                            type="button"
                            class="ccp-filter-btn ccp-filter-btn--more nb-ui-focus-ring"
                            :class="{'ccp-more-only-narrow': overflowKinds.length === 0}"
                            :aria-pressed="moreSelected"
                            data-canon-kind-more
                        >
                            <span>{{ moreSelected ? kindShort(selectedKind) : text("cheat.canon.kindMore") }}</span>
                            <span class="i-lucide-chevron-down" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                </div>
            </div>

            <!-- 检索 / 分类筛选态 -->
            <section v-if="isFiltering" class="ccp-section" data-canon-search-results>
                <div class="ccp-section__head">
                    <h3 class="ccp-section__title">
                        <span>{{ text("cheat.canon.sectionResults") }}</span>
                        <span class="ccp-section__count">{{ text("cheat.canon.countItems", {count: filteredCards.length}) }}</span>
                    </h3>
                    <Button size="xs" variant="ghost" data-canon-reset @click="resetFilter">{{ text("cheat.canon.resetFilter") }}</Button>
                </div>

                <div v-if="filteredCards.length > 0" class="ccp-list">
                    <article
                        v-for="card in filteredCards"
                        :key="card.entry.id"
                        class="ccp-card"
                        :class="{'is-expanded': !!expanded[card.entry.id], 'is-linked-pulse': linkedEntryId === card.entry.id}"
                        :data-canon-card="card.entry.id"
                    >
                        <div class="ccp-card__top" role="button" tabindex="0" :aria-expanded="!!expanded[card.entry.id]" @click="toggleEntry(card.entry.id)" @keydown.enter.prevent="toggleEntry(card.entry.id)" @keydown.space.prevent="toggleEntry(card.entry.id)">
                            <div class="ccp-card__id">
                                <span class="ccp-card__lead">
                                    <span class="ccp-card__dot" :style="{background: kindColor(card.entry.kind)}" aria-hidden="true" />
                                    <span class="ccp-card__name">{{ card.entry.name }}</span>
                                </span>
                                <span class="ccp-card__kind">{{ kindShort(card.entry.kind) }}</span>
                                <span v-if="card.entry.aliases.length > 0" class="ccp-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: card.entry.aliases.join(text("fmt.list"))}) }}</span>
                            </div>
                            <button
                                v-if="card.prose !== null"
                                type="button"
                                class="ccp-hit-btn nb-ui-focus-ring"
                                :title="text('cheat.canon.proseHitTip', {word: card.prose.matchedWords[0] ?? card.entry.name})"
                                data-canon-locate
                                @click.stop="locateProse(card.prose)"
                            >
                                <span class="i-lucide-search" aria-hidden="true" />
                                <span>{{ text("cheat.canon.proseHit", {count: card.prose.count}) }}</span>
                            </button>
                            <span v-else class="ccp-source-tag">{{ card.sourceTag }}</span>
                        </div>

                        <p v-if="card.entry.summary !== '' || (card.entry.ruleNote !== null && !expanded[card.entry.id])" class="ccp-card__summary" @click="toggleEntry(card.entry.id)">
                            {{ card.entry.summary }}<template v-if="card.entry.ruleNote !== null && !expanded[card.entry.id]"><template v-if="card.entry.summary !== ''"> · </template>{{ card.entry.ruleNote }}</template>
                        </p>

                        <div v-if="expanded[card.entry.id]" class="ccp-detail" data-canon-detail>
                            <div v-if="card.reason !== ''" class="ccp-kv">
                                <span class="ccp-kv__k">{{ text("cheat.canon.relationLabel") }}</span>
                                <span class="ccp-kv__v">{{ card.reason }}</span>
                            </div>
                            <div v-for="field in card.entry.fields" :key="`${field.label}:${field.value}`" class="ccp-kv">
                                <span class="ccp-kv__k">{{ field.label }}</span>
                                <span class="ccp-kv__v">{{ field.value }}</span>
                            </div>
                            <div v-if="card.entry.ruleNote !== null" class="ccp-rule-note">{{ card.entry.ruleNote }}</div>
                            <template v-else-if="card.entry.textLines.length > 0">
                                <p v-for="(line, lIdx) in card.entry.textLines" :key="lIdx" class="ccp-text-line">{{ line }}</p>
                            </template>
                            <div class="ccp-detail__foot">
                                <Button v-if="card.prose !== null" size="xs" variant="paper" icon-class="i-lucide-locate-fixed" data-canon-locate-btn @click="locateProse(card.prose)">{{ text("cheat.canon.locateProse") }}</Button>
                                <span v-else />
                                <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', card.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
                            </div>
                        </div>
                    </article>
                </div>

                <div v-else class="ccp-empty-card" data-canon-empty-search>
                    <p>{{ text("cheat.canon.emptySearch", {query: query.trim() || selectedKind}) }}</p>
                    <div class="ccp-empty-card__acts">
                        <Button size="xs" variant="paper" @click="emit('new-entry')">{{ text("cheat.canon.newEntry") }}</Button>
                    </div>
                </div>
            </section>

            <!-- 默认三层博物签结构 -->
            <template v-else>
                <!-- 全书无非人物设定 -->
                <div v-if="allEntries.length === 0" class="ccp-empty-card" data-canon-empty-book>
                    <p>{{ text("cheat.canon.emptyBook") }}</p>
                    <div class="ccp-empty-card__acts">
                        <Button size="xs" variant="paper" data-canon-new @click="emit('new-entry')">{{ text("cheat.canon.newEntry") }}</Button>
                    </div>
                </div>

                <template v-else>
                    <!-- 1. 本章出场 -->
                    <section class="ccp-section" data-canon-section="appear">
                        <div class="ccp-section__head">
                            <h3 class="ccp-section__title">
                                <span>{{ text("cheat.canon.sectionAppear") }}</span>
                                <span class="ccp-section__count">{{ text("cheat.canon.countItems", {count: appearTotal}) }}</span>
                            </h3>
                        </div>

                        <template v-if="appearTotal > 0">
                            <template v-if="props.data.proseHits.length > 0">
                                <div class="ccp-subhead">{{ text("cheat.canon.subProseHits") }}</div>
                                <div class="ccp-list" :class="{'ccp-list--spaced': props.data.beatLinks.length > 0}">
                                    <article
                                        v-for="card in props.data.proseHits.map(proseCard)"
                                        :key="card.entry.id"
                                        class="ccp-card"
                                        :class="{'is-expanded': !!expanded[card.entry.id], 'is-linked-pulse': linkedEntryId === card.entry.id}"
                                        :data-canon-card="card.entry.id"
                                    >
                                        <div class="ccp-card__top" role="button" tabindex="0" :aria-expanded="!!expanded[card.entry.id]" @click="toggleEntry(card.entry.id)" @keydown.enter.prevent="toggleEntry(card.entry.id)" @keydown.space.prevent="toggleEntry(card.entry.id)">
                                            <div class="ccp-card__id">
                                                <span class="ccp-card__lead">
                                                    <span class="ccp-card__dot" :style="{background: kindColor(card.entry.kind)}" aria-hidden="true" />
                                                    <span class="ccp-card__name">{{ card.entry.name }}</span>
                                                </span>
                                                <span class="ccp-card__kind">{{ kindShort(card.entry.kind) }}</span>
                                                <span v-if="card.entry.aliases.length > 0" class="ccp-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: card.entry.aliases.join(text("fmt.list"))}) }}</span>
                                            </div>
                                            <button
                                                type="button"
                                                class="ccp-hit-btn nb-ui-focus-ring"
                                                :title="text('cheat.canon.proseHitTip', {word: card.prose!.matchedWords[0] ?? card.entry.name})"
                                                data-canon-locate
                                                @click.stop="locateProse(card.prose!)"
                                            >
                                                <span class="i-lucide-search" aria-hidden="true" />
                                                <span>{{ text("cheat.canon.proseHit", {count: card.prose!.count}) }}</span>
                                            </button>
                                        </div>

                                        <p v-if="card.entry.summary !== '' || (card.entry.ruleNote !== null && !expanded[card.entry.id])" class="ccp-card__summary" @click="toggleEntry(card.entry.id)">
                                            {{ card.entry.summary }}<template v-if="card.entry.ruleNote !== null && !expanded[card.entry.id]"><template v-if="card.entry.summary !== ''"> · </template>{{ card.entry.ruleNote }}</template>
                                        </p>

                                        <div v-if="expanded[card.entry.id]" class="ccp-detail" data-canon-detail>
                                            <div v-if="card.reason !== ''" class="ccp-kv">
                                                <span class="ccp-kv__k">{{ text("cheat.canon.relationLabel") }}</span>
                                                <span class="ccp-kv__v">{{ card.reason }}</span>
                                            </div>
                                            <div v-for="field in card.entry.fields" :key="`${field.label}:${field.value}`" class="ccp-kv">
                                                <span class="ccp-kv__k">{{ field.label }}</span>
                                                <span class="ccp-kv__v">{{ field.value }}</span>
                                            </div>
                                            <div v-if="card.entry.ruleNote !== null" class="ccp-rule-note">{{ card.entry.ruleNote }}</div>
                                            <template v-else-if="card.entry.textLines.length > 0">
                                                <p v-for="(line, lIdx) in card.entry.textLines" :key="lIdx" class="ccp-text-line">{{ line }}</p>
                                            </template>
                                            <div class="ccp-detail__foot">
                                                <Button size="xs" variant="paper" icon-class="i-lucide-locate-fixed" data-canon-locate-btn @click="locateProse(card.prose!)">{{ text("cheat.canon.locateProse") }}</Button>
                                                <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', card.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
                                            </div>
                                        </div>
                                    </article>
                                </div>
                            </template>

                            <template v-if="props.data.beatLinks.length > 0">
                                <div class="ccp-subhead">{{ text("cheat.canon.subBeatLinks") }}</div>
                                <div class="ccp-list">
                                    <article
                                        v-for="card in props.data.beatLinks.map(linkCard)"
                                        :key="card.entry.id"
                                        class="ccp-card"
                                        :class="{'is-expanded': !!expanded[card.entry.id], 'is-linked-pulse': linkedEntryId === card.entry.id}"
                                        :data-canon-card="card.entry.id"
                                    >
                                        <div class="ccp-card__top" role="button" tabindex="0" :aria-expanded="!!expanded[card.entry.id]" @click="toggleEntry(card.entry.id)" @keydown.enter.prevent="toggleEntry(card.entry.id)" @keydown.space.prevent="toggleEntry(card.entry.id)">
                                            <div class="ccp-card__id">
                                                <span class="ccp-card__lead">
                                                    <span class="ccp-card__dot" :style="{background: kindColor(card.entry.kind)}" aria-hidden="true" />
                                                    <span class="ccp-card__name">{{ card.entry.name }}</span>
                                                </span>
                                                <span class="ccp-card__kind">{{ kindShort(card.entry.kind) }}</span>
                                                <span v-if="card.entry.aliases.length > 0" class="ccp-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: card.entry.aliases.join(text("fmt.list"))}) }}</span>
                                            </div>
                                            <span class="ccp-source-tag">{{ card.sourceTag }}</span>
                                        </div>

                                        <p v-if="card.entry.summary !== '' || (card.entry.ruleNote !== null && !expanded[card.entry.id])" class="ccp-card__summary" @click="toggleEntry(card.entry.id)">
                                            {{ card.entry.summary }}<template v-if="card.entry.ruleNote !== null && !expanded[card.entry.id]"><template v-if="card.entry.summary !== ''"> · </template>{{ card.entry.ruleNote }}</template>
                                        </p>

                                        <div v-if="expanded[card.entry.id]" class="ccp-detail" data-canon-detail>
                                            <div v-if="card.reason !== ''" class="ccp-kv">
                                                <span class="ccp-kv__k">{{ text("cheat.canon.relationLabel") }}</span>
                                                <span class="ccp-kv__v">{{ card.reason }}</span>
                                            </div>
                                            <div v-for="field in card.entry.fields" :key="`${field.label}:${field.value}`" class="ccp-kv">
                                                <span class="ccp-kv__k">{{ field.label }}</span>
                                                <span class="ccp-kv__v">{{ field.value }}</span>
                                            </div>
                                            <div v-if="card.entry.ruleNote !== null" class="ccp-rule-note">{{ card.entry.ruleNote }}</div>
                                            <template v-else-if="card.entry.textLines.length > 0">
                                                <p v-for="(line, lIdx) in card.entry.textLines" :key="lIdx" class="ccp-text-line">{{ line }}</p>
                                            </template>
                                            <div class="ccp-detail__foot">
                                                <span />
                                                <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', card.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
                                            </div>
                                        </div>
                                    </article>
                                </div>
                            </template>
                        </template>

                        <div v-else class="ccp-empty-card" data-canon-empty-appear>
                            <p>{{ text("cheat.canon.emptyAppear") }}</p>
                            <div class="ccp-empty-card__acts">
                                <Button size="xs" variant="paper" data-canon-new @click="emit('new-entry')">{{ text("cheat.canon.newEntry") }}</Button>
                            </div>
                        </div>
                    </section>

                    <!-- 2. 在场背景与常驻规则 -->
                    <section v-if="props.data.context.length > 0" class="ccp-section" data-canon-section="context">
                        <div class="ccp-section__head">
                            <h3 class="ccp-section__title">
                                <span>{{ text("cheat.canon.sectionContext") }}</span>
                                <span class="ccp-section__count">{{ text("cheat.canon.countItems", {count: props.data.context.length}) }}</span>
                            </h3>
                        </div>
                        <div class="ccp-list">
                            <article
                                v-for="card in props.data.context.map(linkCard)"
                                :key="card.entry.id"
                                class="ccp-card"
                                :class="{'is-expanded': !!expanded[card.entry.id], 'is-linked-pulse': linkedEntryId === card.entry.id}"
                                :data-canon-card="card.entry.id"
                            >
                                <div class="ccp-card__top" role="button" tabindex="0" :aria-expanded="!!expanded[card.entry.id]" @click="toggleEntry(card.entry.id)" @keydown.enter.prevent="toggleEntry(card.entry.id)" @keydown.space.prevent="toggleEntry(card.entry.id)">
                                    <div class="ccp-card__id">
                                        <span class="ccp-card__lead">
                                            <span class="ccp-card__dot" :style="{background: kindColor(card.entry.kind)}" aria-hidden="true" />
                                            <span class="ccp-card__name">{{ card.entry.name }}</span>
                                        </span>
                                        <span class="ccp-card__kind">{{ kindShort(card.entry.kind) }}</span>
                                        <span v-if="card.entry.aliases.length > 0" class="ccp-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: card.entry.aliases.join(text("fmt.list"))}) }}</span>
                                    </div>
                                    <span class="ccp-source-tag">{{ card.sourceTag }}</span>
                                </div>

                                <p v-if="card.entry.summary !== '' || (card.entry.ruleNote !== null && !expanded[card.entry.id])" class="ccp-card__summary" @click="toggleEntry(card.entry.id)">
                                    {{ card.entry.summary }}<template v-if="card.entry.ruleNote !== null && !expanded[card.entry.id]"><template v-if="card.entry.summary !== ''"> · </template>{{ card.entry.ruleNote }}</template>
                                </p>

                                <div v-if="expanded[card.entry.id]" class="ccp-detail" data-canon-detail>
                                    <div v-if="card.reason !== ''" class="ccp-kv">
                                        <span class="ccp-kv__k">{{ text("cheat.canon.relationLabel") }}</span>
                                        <span class="ccp-kv__v">{{ card.reason }}</span>
                                    </div>
                                    <div v-for="field in card.entry.fields" :key="`${field.label}:${field.value}`" class="ccp-kv">
                                        <span class="ccp-kv__k">{{ field.label }}</span>
                                        <span class="ccp-kv__v">{{ field.value }}</span>
                                    </div>
                                    <div v-if="card.entry.ruleNote !== null" class="ccp-rule-note">{{ card.entry.ruleNote }}</div>
                                    <template v-else-if="card.entry.textLines.length > 0">
                                        <p v-for="(line, lIdx) in card.entry.textLines" :key="lIdx" class="ccp-text-line">{{ line }}</p>
                                    </template>
                                    <div class="ccp-detail__foot">
                                        <span />
                                        <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', card.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
                                    </div>
                                </div>
                            </article>
                        </div>
                    </section>

                    <!-- 3. 全书其余设定速查（默认折成一行） -->
                    <section v-if="props.data.rest.length > 0" class="ccp-section" data-canon-section="rest">
                        <button type="button" class="ccp-rest-toggle nb-ui-focus-ring" :aria-expanded="shouldShowRest" data-canon-rest-toggle @click="restExpanded = !restExpanded">
                            <span class="ccp-rest-toggle__main">
                                <span class="ccp-rest-toggle__title">{{ text("cheat.canon.restTitle", {count: props.data.rest.length}) }}</span>
                                <span class="ccp-rest-toggle__sub">{{ restPreview !== "" ? text("cheat.canon.restSub", {preview: restPreview}) : text("cheat.canon.restSubShort") }}</span>
                            </span>
                            <span class="ccp-rest-toggle__chevron i-lucide-chevron-down" aria-hidden="true" />
                        </button>

                        <Transition name="nb-ui-expand">
                            <div v-if="shouldShowRest" class="nb-ui-expand">
                                <div>
                                    <div class="ccp-list ccp-list--rest">
                                        <article
                                            v-for="card in props.data.rest.map(restCard)"
                                            :key="card.entry.id"
                                            class="ccp-card"
                                            :class="{'is-expanded': !!expanded[card.entry.id], 'is-linked-pulse': linkedEntryId === card.entry.id}"
                                            :data-canon-card="card.entry.id"
                                        >
                                            <div class="ccp-card__top" role="button" tabindex="0" :aria-expanded="!!expanded[card.entry.id]" @click="toggleEntry(card.entry.id)" @keydown.enter.prevent="toggleEntry(card.entry.id)" @keydown.space.prevent="toggleEntry(card.entry.id)">
                                                <div class="ccp-card__id">
                                                    <span class="ccp-card__lead">
                                                        <span class="ccp-card__dot" :style="{background: kindColor(card.entry.kind)}" aria-hidden="true" />
                                                        <span class="ccp-card__name">{{ card.entry.name }}</span>
                                                    </span>
                                                    <span class="ccp-card__kind">{{ kindShort(card.entry.kind) }}</span>
                                                    <span v-if="card.entry.aliases.length > 0" class="ccp-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: card.entry.aliases.join(text("fmt.list"))}) }}</span>
                                                </div>
                                                <span class="ccp-source-tag">{{ card.sourceTag }}</span>
                                            </div>

                                            <p v-if="card.entry.summary !== '' || (card.entry.ruleNote !== null && !expanded[card.entry.id])" class="ccp-card__summary" @click="toggleEntry(card.entry.id)">
                                                {{ card.entry.summary }}<template v-if="card.entry.ruleNote !== null && !expanded[card.entry.id]"><template v-if="card.entry.summary !== ''"> · </template>{{ card.entry.ruleNote }}</template>
                                            </p>

                                            <div v-if="expanded[card.entry.id]" class="ccp-detail" data-canon-detail>
                                                <div v-for="field in card.entry.fields" :key="`${field.label}:${field.value}`" class="ccp-kv">
                                                    <span class="ccp-kv__k">{{ field.label }}</span>
                                                    <span class="ccp-kv__v">{{ field.value }}</span>
                                                </div>
                                                <div v-if="card.entry.ruleNote !== null" class="ccp-rule-note">{{ card.entry.ruleNote }}</div>
                                                <template v-else-if="card.entry.textLines.length > 0">
                                                    <p v-for="(line, lIdx) in card.entry.textLines" :key="lIdx" class="ccp-text-line">{{ line }}</p>
                                                </template>
                                                <div class="ccp-detail__foot">
                                                    <span />
                                                    <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', card.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
                                                </div>
                                            </div>
                                        </article>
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
/* 温和自然博物色与正文设定词暖赭洗底（明暗双态自适应，严禁使用蓝色） */
.ccp {
    --ccp-kind-place: #3e7a57;
    --ccp-kind-item: #b06c22;
    --ccp-kind-org: #3a647d;
    --ccp-kind-species: #7d5789;
    --ccp-kind-concept: #8a6443;
    --ccp-kind-rule: #a94438;
    --ccp-kind-manuscript: #6e6a61;
    --ccp-prose-bg: rgb(168 108 42 / 0.11);
    --ccp-prose-bg-hover: rgb(168 108 42 / 0.2);
}

:root[data-nb-appearance="dark"] .ccp {
    --ccp-kind-place: #67b085;
    --ccp-kind-item: #d89b4d;
    --ccp-kind-org: #73a6c4;
    --ccp-kind-species: #b68bc2;
    --ccp-kind-concept: #c29b74;
    --ccp-kind-rule: #df7b70;
    --ccp-kind-manuscript: #a49c91;
    --ccp-prose-bg: rgb(214 158 76 / 0.16);
    --ccp-prose-bg-hover: rgb(214 158 76 / 0.27);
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
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 12%, transparent), 0 0 0 0.5px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    color: var(--text-main);
    font-weight: 600;
}

.ccp-filter-btn--more > .i-lucide-chevron-down {
    width: 11px;
    height: 11px;
}

.ccp-more-only-narrow {
    display: none;
}

.ccp-kind-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 99px;
}

@container chapter-plot (max-width: 350px) {
    .ccp-hide-mid {
        display: none;
    }

    .ccp-more-only-narrow {
        display: inline-flex;
    }
}

@container chapter-plot (max-width: 270px) {
    .ccp-hide-narrow {
        display: none;
    }
}

/* 分区标题 */
.ccp-section {
    margin-bottom: 16px;
}

.ccp-section:last-child {
    margin-bottom: 0;
}

.ccp-section__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 0 2px 6px;
}

.ccp-section__title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
}

.ccp-section__count {
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    font-weight: 400;
    opacity: 0.85;
}

.ccp-subhead {
    padding: 2px 2px 5px;
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.85;
}

/* 博物纸签列表与卡片：素净纸面，无左竖色条 */
.ccp-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.ccp-list--spaced {
    margin-bottom: 10px;
}

.ccp-list--rest {
    margin-top: 8px;
}

.ccp-card {
    padding: 10px 12px;
    border: 1px solid color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: 10px;
    background: var(--bg-panel);
    transition: border-color var(--motion-fast), box-shadow var(--motion-fast), background-color var(--motion-fast);
}

.ccp-card:hover {
    border-color: var(--border-strong);
}

.ccp-card.is-expanded {
    border-color: var(--border-strong);
    box-shadow: var(--elevation-paper);
}

.ccp-card.is-linked-pulse {
    border-color: color-mix(in srgb, var(--ccp-kind-item) 65%, var(--border-strong));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--ccp-kind-item) 55%, transparent), var(--elevation-paper);
}

.ccp-card__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    outline: none;
}

.ccp-card__id {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
}

.ccp-card__lead {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
    align-items: baseline;
    gap: 6px;
}

.ccp-card__dot {
    display: inline-block;
    width: 6.5px;
    height: 6.5px;
    flex: none;
    border-radius: 99px;
    transform: translateY(-1px);
}

.ccp-card__name {
    min-width: 0;
    color: var(--text-main);
    font-family: var(--cp-serif);
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: break-word;
}

.ccp-card__kind,
.ccp-card__alias {
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.85;
}

.ccp-hit-btn {
    display: inline-flex;
    height: 21px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 5px;
    background: var(--ccp-prose-bg);
    color: var(--text-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.ccp-hit-btn:hover {
    background: var(--ccp-prose-bg-hover);
    color: var(--text-main);
}

.ccp-hit-btn > .i-lucide-search {
    width: 11px;
    height: 11px;
}

.ccp-source-tag {
    flex: none;
    padding-top: 2px;
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.82;
    white-space: nowrap;
}

.ccp-card__summary {
    margin: 4px 0 0;
    color: var(--text-secondary);
    font-size: 12.5px;
    line-height: 1.55;
    cursor: pointer;
    overflow-wrap: anywhere;
}

/* 展开的结构化字段详情 */
.ccp-detail {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 9px;
    padding-top: 9px;
    border-top: 1px solid var(--cp-line);
}

.ccp-kv {
    display: grid;
    grid-template-columns: 54px minmax(0, 1fr);
    gap: 6px;
    font-size: 12px;
    line-height: 1.5;
}

.ccp-kv__k {
    color: var(--text-muted);
    opacity: 0.88;
}

.ccp-kv__v {
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.ccp-text-line {
    margin: 0;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.55;
}

.ccp-rule-note {
    padding: 6px 8px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.55;
}

.ccp-detail__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 4px;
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

@container chapter-plot (max-width: 280px) {
    .ccp-card {
        padding: 9px 10px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ccp-rest-toggle__chevron {
        transition: none;
    }
}
</style>
