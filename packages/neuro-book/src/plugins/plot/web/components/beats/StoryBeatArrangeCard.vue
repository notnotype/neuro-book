<script setup lang="ts">
/**
 * 章节编排的单张讲述卡（w00039 t54 第十段之三）。
 *
 * 外观承袭旧版场景卡片（白底圆角卡、跨章续讲细条），内容按新模型改为一行一拍：
 * - 归场卡有卡头（场名、地点、整卡补叙、世界线、右端视角浅底胶囊），没归场单拍卡无卡头（视角放行右端）；
 * - 选中分两级（行、整卡），采用定稿方案 A（与因果网同款同心实框），
 *   绝不压暗或点亮别的卡，左侧标签圆点与行尾已写勾、次行小标均不被遮挡；键盘焦点仅在键盘模式下显露外圈淡光；
 * - 拖动落位空框只画一层虚线（整卡落位画在卡外框，单行落位画在行上），避免双层虚线；
 * - 卡底按需展开“本场另有 N 拍没讲”，展开的行带 `data-ba-pool-row` 与“讲进”，与侧栏共用拖动管线。
 */
import {computed} from "vue";

import {Button, IconButton, Tooltip} from "@notnotype/nb-ui/components";

import type {CardDecor, CrossChapterLink, RowDecor} from "../../beats/story-beat-arrange-model";
import type {Beat, Telling} from "../../beats/story-beat-model";
import type {TellCard} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const props = withDefaults(
    defineProps<{
        card: TellCard;
        decor: CardDecor;
        rowDecors: ReadonlyMap<string, RowDecor>;
        indexInChapter: number;
        selectedKind: "telling" | "card" | null;
        selectedId: string | null;
        kbdMode?: boolean;
        tabStopKind: "telling" | "card" | null;
        tabStopId: string | null;
        holeIds: ReadonlySet<string>;
        liftedIds: ReadonlySet<string>;
        recentIds: ReadonlySet<string>;
        prevLink: CrossChapterLink | null;
        nextLink: CrossChapterLink | null;
        sceneUntold: readonly Beat[];
        untoldExpanded: boolean;
        /** 横向多视角道内渲染：隐藏纵向卡间分场条，支持缺省收起与展开。 */
        inLaneMode?: boolean;
        /** 多视角道内是否收起为紧凑卡头。 */
        collapsed?: boolean;
        /** 道头已唯一标明视角时隐藏卡内重复视角胶囊。 */
        hidePov?: boolean;
        /** 按标签穿线命中或淡出态。 */
        threadMatched?: boolean;
        threadDimmed?: boolean;
        threadHue?: string | null;
        /** 视角聚焦时的淡出态。 */
        povDimmed?: boolean;
    }>(),
    {
        kbdMode: false,
        inLaneMode: false,
        collapsed: false,
        hidePov: false,
        threadMatched: false,
        threadDimmed: false,
        threadHue: null,
        povDimmed: false,
    },
);

const emit = defineEmits<{
    (event: "select-card", tellingId: string): void;
    (event: "select-row", tellingId: string): void;
    (event: "open-edit", tellingId: string, asCard: boolean): void;
    (event: "context-card", payload: {event: MouseEvent; tellingId: string}): void;
    (event: "context-row", payload: {event: MouseEvent; tellingId: string}): void;
    (event: "toggle-written", tellingId: string): void;
    (event: "toggle-break", tellingId: string): void;
    (event: "go-elsewhere", tellingId: string): void;
    (event: "jump-link", link: CrossChapterLink): void;
    (event: "toggle-untold", cardKey: string): void;
    (event: "tell-untold", payload: {beatId: string; card: TellCard}): void;
    (event: "toggle-expand", cardKey: string): void;
}>();

const firstId = computed(() => props.card.rows[0]?.telling.id ?? "");
const hasHead = computed(() => props.card.sceneId !== null);
const isCardSelected = computed(() => props.selectedKind === "card" && props.selectedId === firstId.value);
const hasSelectedRow = computed(() => props.selectedKind === "telling" && props.selectedId !== null && props.card.rows.some((r) => r.telling.id === props.selectedId));
const isEffectiveSelected = computed(() => isCardSelected.value || (props.collapsed && hasSelectedRow.value));
const isCardHole = computed(() => props.card.rows.length > 0 && props.card.rows.every((r) => props.holeIds.has(r.telling.id)));
const isCardLifted = computed(() => props.card.rows.length > 0 && props.card.rows.every((r) => props.liftedIds.has(r.telling.id)));
const isCardRecent = computed(() => props.card.rows.length > 0 && props.card.rows.every((r) => props.recentIds.has(r.telling.id)));
const showGap = computed(() => !props.inLaneMode && props.indexInChapter > 0);
const showUntoldFoot = computed(() => !props.collapsed && hasHead.value && props.sceneUntold.length > 0);
const writtenCount = computed(() => props.card.rows.filter((r) => r.telling.written).length);
const allWritten = computed(() => props.card.rows.length > 0 && writtenCount.value === props.card.rows.length);
const foldedTitle = computed(() => props.decor.title || props.card.rows[0]?.beat.text || "");
const partTip = computed(() => {
    const part = props.decor.part;
    return part === null ? "" : bt(part.sameScene ? "scenePartTip" : "sceneNamesakeTip", {at: part.at, of: part.of});
});
const hasAnyFlashback = computed(() => props.decor.allFlashback || props.card.rows.some((r) => props.rowDecors.get(r.telling.id)?.flashback));

function rowDecorOf(tellingId: string): RowDecor | undefined {
    return props.rowDecors.get(tellingId);
}
function writtenLabel(telling: Telling): string {
    return telling.written ? bt("proseWritten") : (telling.lostReason ?? bt("proseUnwritten"));
}
function isRowSelected(tellingId: string): boolean {
    return props.selectedKind === "telling" && props.selectedId === tellingId;
}
function isRowHole(tellingId: string): boolean {
    // 整张卡都是落位空框时，虚线只画在卡外框，行上不再叠第二层虚线
    return !isCardHole.value && props.holeIds.has(tellingId);
}
function isRowLifted(tellingId: string): boolean {
    return !isCardLifted.value && props.liftedIds.has(tellingId);
}
function isRowRecent(tellingId: string): boolean {
    return !isCardRecent.value && props.recentIds.has(tellingId);
}
function rowTabIndex(tellingId: string): number {
    return props.tabStopKind === "telling" && props.tabStopId === tellingId ? 0 : -1;
}
const cardHeadTabIndex = computed(() => (props.tabStopKind === "card" && props.tabStopId === firstId.value ? 0 : -1));
</script>

<template>
    <div class="sbac-wrap" :data-ba-card-wrap="card.key">
        <!-- 卡与卡之间：有分场画细短线，悬停或聚焦出加/去分场开关 -->
        <div v-if="showGap" class="sbac-gap" :class="{'is-break': card.breakBefore}" :data-ba-gap="firstId">
            <span v-if="card.breakBefore" class="sbac-gap-line" aria-hidden="true" />
            <Button
                size="xs"
                variant="ghost"
                focus-ring="inset"
                class="sbac-gap-btn"
                tabindex="-1"
                :icon-class="card.breakBefore ? 'i-lucide-minus' : 'i-lucide-plus'"
                :title="card.breakBefore ? bt('removeTheSceneBreakHereS') : bt('addASceneBreakHereS')"
                data-ba-nodrag
                :data-ba-gap-toggle="firstId"
                @click.stop="emit('toggle-break', firstId)"
                >{{ card.breakBefore ? bt("removeSceneBreak") : bt("sceneBreak") }}</Button
            >
        </div>

        <article
            class="sbac"
            :class="{
                'is-selected': isEffectiveSelected,
                'is-kbd': kbdMode && isEffectiveSelected,
                'is-kbd-mode': kbdMode,
                'is-hole': isCardHole,
                'is-lifted': isCardLifted,
                'is-recent': isCardRecent,
                'is-loose': !hasHead,
                'is-collapsed': collapsed,
                'is-in-lane': inLaneMode,
                'is-thread-match': threadMatched,
                'is-thread-dim': threadDimmed,
                'is-pov-dim': povDimmed,
                'has-top-strip': !collapsed && Boolean(prevLink),
                'has-bottom-strip': !collapsed && Boolean(nextLink),
            }"
            :style="{'--thread-hue': threadHue ?? undefined, '--card-tag-hue': decor.tagHue ?? undefined}"
            :data-ba-card="card.key"
            :data-ba-card-scene="card.sceneId ?? undefined"
            :data-ba-card-chapter="card.chapterId"
            :data-ba-card-collapsed="collapsed ? 'true' : undefined"
        >
            <!-- 多视角收起态：紧凑等宽卡头，点选整卡、按住拖整卡、点右端箭头展开 -->
            <template v-if="collapsed">
                <div
                    class="sbac-folded"
                    role="button"
                    :tabindex="cardHeadTabIndex === 0 || (hasSelectedRow && tabStopKind === 'telling') ? 0 : -1"
                    :aria-label="bt('beatsCollapsed', {foldedTitle, n: card.rows.length})"
                    :aria-pressed="isEffectiveSelected"
                    :title="bt('dragTheWholeCardToAnother', {foldedTitle})"
                    :data-ba-card-head="card.key"
                    :data-ba-card-first="firstId"
                    data-ba-lane-folded
                    @click="emit('select-card', firstId)"
                    @dblclick="emit('open-edit', firstId, true)"
                    @contextmenu="emit('context-card', {event: $event, tellingId: firstId})"
                >
                    <div class="sbac-fold-top">
                        <span v-if="decor.tagHue" class="sbac-fold-dot" aria-hidden="true" />
                        <span class="sbac-fold-title">{{ foldedTitle }}</span>
                        <span v-if="decor.part" class="sbac-part" :title="partTip" data-ba-card-part>{{ decor.part.at }}/{{ decor.part.of }}</span>
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            class="sbac-fold-btn"
                            icon-class="i-lucide-chevron-down"
                            :aria-label="bt('expandCard')"
                            :title="bt('expandCard')"
                            tabindex="-1"
                            data-ba-nodrag
                            :data-ba-card-expand-toggle="card.key"
                            @click.stop="emit('toggle-expand', card.key)"
                        />
                    </div>
                    <div class="sbac-fold-meta">
                        <span class="sbac-fold-cnt">{{ bt("beats", {count: card.rows.length}) }}</span>
                        <span v-if="decor.place" class="sbac-fold-place">{{ decor.place }}</span>
                        <span v-if="hasAnyFlashback" class="sbac-tag is-flashback" data-ba-flashback="card">{{ bt("toldLate") }}</span>
                        <span v-if="prevLink" class="sbac-fold-cont" :title="bt('from2', {label: prevLink.label})">{{ bt("from2", {label: prevLink.shortLabel}) }}</span>
                        <span v-else-if="nextLink" class="sbac-fold-cont" :title="bt('to4', {label: nextLink.label})">{{ bt("to4", {label: nextLink.shortLabel}) }}</span>
                        <span v-if="!hidePov && decor.pov" class="sbac-fold-pov" :style="{'--pov-hue': decor.povHue ?? 'var(--text-muted)'}">
                            <span class="sbac-pov-dot" aria-hidden="true" />
                            <span>{{ decor.pov }}</span>
                        </span>
                        <span class="sbac-fold-right">
                            <span
                                v-if="allWritten"
                                class="i-lucide-circle-check sbac-fold-done"
                                :title="bt('everythingOnThisCardIsWritten')"
                                aria-hidden="true"
                            />
                            <span v-else-if="writtenCount > 0" class="sbac-fold-prog">{{ writtenCount }}/{{ card.rows.length }}</span>
                        </span>
                    </div>
                </div>
            </template>

            <template v-else>
            <!-- 上章末卡同一场续讲而来：顶边细条 -->
            <div v-if="prevLink" class="sbac-edge-strip is-top" data-ba-nodrag :data-ba-continue-prev="prevLink.chapterId">
                <Tooltip :text="bt('theSameSceneContinuesFromClick', {sceneTitle: prevLink.sceneTitle, label: prevLink.label})" side="top">
                    <Button
                        size="xs"
                        variant="ghost"
                        focus-ring="inset"
                        class="sbac-edge-btn"
                        tabindex="-1"
                        icon-class="i-lucide-corner-up-left"
                        @click.stop="emit('jump-link', prevLink)"
                        >{{ bt("from2", {label: prevLink.label}) }}</Button
                    >
                </Tooltip>
            </div>

            <!-- 归场卡头：场名、地点、整卡补叙、世界线，右端视角胶囊（多视角展开时带收起按钮） -->
            <div
                v-if="hasHead"
                class="sbac-head"
                role="button"
                :tabindex="cardHeadTabIndex"
                :aria-label="bt('sceneBeats', {title: decor.title, n: card.rows.length})"
                :aria-pressed="isCardSelected"
                :title="bt('dragTheHeaderToMoveThe', {title: decor.title})"
                :data-ba-card-head="card.key"
                :data-ba-card-first="firstId"
                @click="emit('select-card', firstId)"
                @dblclick="emit('open-edit', firstId, true)"
                @contextmenu="emit('context-card', {event: $event, tellingId: firstId})"
            >
                <div class="sbac-head-left">
                    <span class="sbac-title">{{ decor.title }}</span>
                    <Tooltip v-if="decor.part" :text="partTip" side="top">
                        <span class="sbac-part" data-ba-card-part>{{ decor.part.at }}/{{ decor.part.of }}</span>
                    </Tooltip>
                    <span v-if="decor.place" class="sbac-place">{{ decor.place }}</span>
                    <Tooltip v-if="decor.allFlashback" :text="decor.flashbackText" side="top">
                        <span class="sbac-tag is-flashback" data-ba-flashback="card">{{ bt("toldLate") }}</span>
                    </Tooltip>
                    <Tooltip v-if="decor.world" :text="bt('worldLine', {world: decor.world})" side="top">
                        <span class="sbac-tag is-world" data-ba-world="card"><span class="i-lucide-git-branch sbac-tag-ico" aria-hidden="true" />{{ decor.world }}</span>
                    </Tooltip>
                </div>
                <div class="sbac-head-right">
                    <span v-if="!hidePov && decor.pov" class="sbac-pov" :style="{'--pov-hue': decor.povHue ?? 'var(--text-muted)'}" :title="bt('pov', {pov: decor.pov})" data-ba-pov>
                        <span class="sbac-pov-dot" aria-hidden="true" />
                        <span class="sbac-pov-name">{{ decor.pov }}</span>
                    </span>
                    <IconButton
                        v-if="inLaneMode"
                        size="xs"
                        focus-ring="inset"
                        class="sbac-fold-btn"
                        icon-class="i-lucide-chevron-up"
                        :aria-label="bt('collapseCard')"
                        :title="bt('collapseCard')"
                        tabindex="-1"
                        data-ba-nodrag
                        :data-ba-card-expand-toggle="card.key"
                        @click.stop="emit('toggle-expand', card.key)"
                    />
                </div>
            </div>

            <!-- 行：一行一拍 -->
            <div class="sbac-rows">
                <div
                    v-for="(r, ri) in card.rows"
                    :key="r.telling.id"
                    class="sbac-row"
                    :class="{
                        'is-selected': isRowSelected(r.telling.id),
                        'is-kbd': kbdMode && isRowSelected(r.telling.id),
                        'is-hole': isRowHole(r.telling.id),
                        'is-lifted': isRowLifted(r.telling.id),
                        'is-recent': isRowRecent(r.telling.id),
                        'is-idea': rowDecorOf(r.telling.id)?.idea,
                        'is-written': r.telling.written,
                        'is-first': ri === 0,
                        'is-last': ri === card.rows.length - 1,
                    }"
                    :style="{'--row-tag-hue': rowDecorOf(r.telling.id)?.tagHue ?? undefined}"
                    role="button"
                    :tabindex="rowTabIndex(r.telling.id)"
                    :aria-label="r.beat.text"
                    :aria-pressed="isRowSelected(r.telling.id)"
                    :title="r.beat.text"
                    :data-ba-row="r.telling.id"
                    :data-ba-beat="r.beat.id"
                    :data-ba-row-chapter="r.telling.chapterId"
                    :data-ba-written="r.telling.written ? 'true' : 'false'"
                    @click.stop="emit('select-row', r.telling.id)"
                    @dblclick.stop="emit('open-edit', r.telling.id, false)"
                    @contextmenu.stop="emit('context-row', {event: $event, tellingId: r.telling.id})"
                >
                    <div class="sbac-row-body">
                        <div class="sbac-row-main">
                            <span v-if="rowDecorOf(r.telling.id)?.tagHue" class="sbac-row-dot" aria-hidden="true" />
                            <span class="sbac-row-text">{{ r.beat.text }}</span>
                            <span class="sbac-row-right">
                                <span
                                    v-if="!hasHead && !hidePov && decor.pov"
                                    class="sbac-pov is-inline"
                                    :style="{'--pov-hue': decor.povHue ?? 'var(--text-muted)'}"
                                    :title="bt('pov', {pov: decor.pov})"
                                    data-ba-pov
                                >
                                    <span class="sbac-pov-dot" aria-hidden="true" />
                                    <span class="sbac-pov-name">{{ decor.pov }}</span>
                                </span>
                                <IconButton
                                    v-if="!hasHead && inLaneMode && ri === 0"
                                    size="xs"
                                    focus-ring="inset"
                                    class="sbac-fold-btn"
                                    icon-class="i-lucide-chevron-up"
                                    :aria-label="bt('collapseCard')"
                                    :title="bt('collapseCard')"
                                    tabindex="-1"
                                    data-ba-nodrag
                                    :data-ba-card-expand-toggle="card.key"
                                    @click.stop="emit('toggle-expand', card.key)"
                                />
                                <span
                                    class="sbac-written"
                                    :class="{'is-done': r.telling.written, 'is-lost': Boolean(r.telling.lostReason)}"
                                    role="img"
                                    :aria-label="writtenLabel(r.telling)"
                                    :title="writtenLabel(r.telling)"
                                    :data-ba-written-mark="r.telling.id"
                                    :data-ba-lost="r.telling.lostReason ? 'true' : undefined"
                                >
                                    <span
                                        v-if="r.telling.written || r.telling.lostReason"
                                        class="sbac-written-ico"
                                        :class="r.telling.written ? 'i-lucide-check' : 'i-lucide-circle-alert'"
                                        aria-hidden="true"
                                    />
                                    <template v-else>{{ bt("proseUnwrittenShort") }}</template>
                                </span>
                            </span>
                        </div>
                        <div v-if="rowDecorOf(r.telling.id)?.hasMeta" class="sbac-row-meta">
                            <span v-if="rowDecorOf(r.telling.id)?.retold" class="sbac-tag is-retold" data-ba-retold>{{ bt("retoldHere", rowDecorOf(r.telling.id)!.retold!) }}</span>
                            <Tooltip v-if="rowDecorOf(r.telling.id)?.flashback" :text="rowDecorOf(r.telling.id)!.flashbackText" side="top">
                                <span class="sbac-tag is-flashback" data-ba-flashback="row">{{ bt("toldLate") }}</span>
                            </Tooltip>
                            <Tooltip v-if="rowDecorOf(r.telling.id)?.world" :text="bt('worldLine', {world: rowDecorOf(r.telling.id)!.world})" side="top">
                                <span class="sbac-tag is-world" data-ba-world="row"><span class="i-lucide-git-branch sbac-tag-ico" aria-hidden="true" />{{ rowDecorOf(r.telling.id)!.world }}</span>
                            </Tooltip>
                            <span v-if="rowDecorOf(r.telling.id)?.idea" class="sbac-meta-word">{{ bt("idea") }}</span>
                            <span v-if="rowDecorOf(r.telling.id)?.time" class="sbac-meta-time" data-ba-time>{{ rowDecorOf(r.telling.id)!.time }}</span>
                            <Tooltip v-if="rowDecorOf(r.telling.id)?.elsewhere" :text="rowDecorOf(r.telling.id)!.elsewhereTitle" side="top">
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    class="sbac-elsewhere"
                                    icon-class="i-lucide-corner-down-right"
                                    tabindex="-1"
                                    data-ba-nodrag
                                    :data-ba-elsewhere="r.telling.id"
                                    @click.stop="emit('go-elsewhere', r.telling.id)"
                                    >{{ rowDecorOf(r.telling.id)!.elsewhere }}</Button
                                >
                            </Tooltip>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 卡底：本场另有 N 拍没讲 · 展开（只展开这一张卡） -->
            <div v-if="showUntoldFoot" class="sbac-untold" :class="{'is-open': untoldExpanded}" data-ba-nodrag :data-ba-untold-box="card.key">
                <Button
                    size="xs"
                    variant="ghost"
                    focus-ring="inset"
                    class="sbac-untold-toggle"
                    tabindex="-1"
                    :icon-class="untoldExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                    :aria-expanded="untoldExpanded"
                    :data-ba-untold-toggle="card.key"
                    @click.stop="emit('toggle-untold', card.key)"
                    >{{ bt("untoldInThisScene", {n: sceneUntold.length, untoldExpanded: untoldExpanded ? bt("collapse") : bt("expand")}) }}</Button
                >
                <Transition name="sbac-untold-slide">
                    <div v-if="untoldExpanded" class="sbac-untold-list" data-ba-untold-list>
                        <div
                            v-for="b in sceneUntold"
                            :key="b.id"
                            class="sbac-untold-row"
                            :data-ba-pool-row="b.id"
                            :data-ba-card-untold-row="b.id"
                            :data-ba-card-untold-pov="card.perspectiveId"
                        >
                            <span class="i-lucide-grip-vertical sbac-untold-grip" aria-hidden="true" />
                            <span class="sbac-untold-text" :class="{'is-idea': b.certainty === 'idea'}">{{ b.text }}</span>
                            <Button
                                size="xs"
                                variant="ghost"
                                focus-ring="inset"
                                class="sbac-untold-tell"
                                icon-class="i-lucide-plus"
                                tabindex="-1"
                                :title="bt('tellAfterThisCard')"
                                data-ba-nodrag
                                :data-ba-untold-tell="b.id"
                                @click.stop="emit('tell-untold', {beatId: b.id, card})"
                                >{{ bt("tellHere") }}</Button
                            >
                        </div>
                    </div>
                </Transition>
            </div>

            <!-- 续讲到下一章：底边细条 -->
            <div v-if="nextLink" class="sbac-edge-strip is-bottom" data-ba-nodrag :data-ba-continue-next="nextLink.chapterId">
                <Tooltip :text="bt('theSameSceneContinuesInClick', {sceneTitle: nextLink.sceneTitle, label: nextLink.label})" side="bottom">
                    <Button
                        size="xs"
                        variant="ghost"
                        focus-ring="inset"
                        class="sbac-edge-btn is-bottom"
                        tabindex="-1"
                        icon-class="i-lucide-corner-down-right"
                        @click.stop="emit('jump-link', nextLink)"
                        >{{ bt("to4", {label: nextLink.label}) }}</Button
                    >
                </Tooltip>
            </div>
            </template>
        </article>
    </div>
</template>

<style scoped>
.sbac-wrap {
    display: flex;
    flex-direction: column;
}

/* ---- 卡间分场：定高不抖，悬停或聚焦出开关 ---- */
.sbac-gap {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 10px;
    margin: 2px 0;
}
.sbac-gap.is-break {
    height: 16px;
    margin: 3px 0;
}
.sbac-gap-line {
    width: 44%;
    height: 1px;
    border-radius: var(--radius-pill);
    background: var(--border-color);
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbac-gap-btn {
    position: absolute;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbac-gap:hover .sbac-gap-btn,
.sbac-gap:focus-within .sbac-gap-btn {
    opacity: 1;
    pointer-events: auto;
}
.sbac-gap:hover .sbac-gap-line,
.sbac-gap:focus-within .sbac-gap-line {
    opacity: 0.2;
}

/* ---- 圆角纸片：画布是同一色的纸，卡比它差一丝暖色，主要靠细描边与浮影立起来 ---- */
.sbac {
    position: relative;
    display: flex;
    flex-direction: column;
    background: color-mix(in srgb, var(--bg-subtle) 14%, var(--panel-surface));
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent),
        0 6px 14px -8px color-mix(in srgb, var(--shadow-color) 16%, transparent);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
:root[data-nb-appearance="dark"] .sbac {
    border-color: color-mix(in srgb, var(--text-main) 13%, var(--border-color));
    background: color-mix(in srgb, var(--text-main) 5%, var(--panel-surface));
    box-shadow:
        0 1px 3px color-mix(in srgb, var(--shadow-color) 36%, transparent),
        0 8px 18px -10px color-mix(in srgb, var(--shadow-color) 50%, transparent);
}
.sbac:hover:not(.is-selected):not(.is-hole) {
    border-color: var(--border-strong);
}
/* 整卡选中覆层常驻以支持平滑过渡；使用 inset box-shadow 与同圆角，消除双框叠边与圆角粗细不匀 */
.sbac::after {
    content: "";
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    z-index: 4;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

/* 整卡选中（方案 A，因果网同款）：2px 同心内嵌强调实框 + 卡头微着色 */
.sbac.is-selected:not(.is-hole) {
    border-color: var(--accent-main);
    box-shadow: 0 2px 8px -2px color-mix(in srgb, var(--accent-main) 18%, transparent);
}
.sbac.is-selected:not(.is-hole)::after {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}
.sbac.is-selected:not(.is-hole) .sbac-head {
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
    border-bottom-color: color-mix(in srgb, var(--accent-main) 20%, var(--divider));
}
.sbac.is-selected.is-kbd:not(.is-hole)::after,
.sbac.is-kbd-mode:not(.is-hole):has(.sbac-head:focus-visible)::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.sbac.is-hole {
    border: 1.5px dashed var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 6%, var(--bg-panel));
    box-shadow: none;
}
.sbac.is-hole::after {
    box-shadow: none;
}
.sbac.is-lifted {
    opacity: 0.45;
}
.sbac.is-recent {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 5%, var(--bg-panel));
}
.sbac.is-thread-match:not(.is-selected):not(.is-hole) {
    border-color: color-mix(in srgb, var(--thread-hue, var(--accent-main)) 62%, var(--border-strong));
    box-shadow: 0 1px 4px color-mix(in srgb, var(--thread-hue, var(--accent-main)) 14%, transparent);
}
.sbac.is-thread-dim:not(.is-selected):not(.is-hole),
.sbac.is-pov-dim:not(.is-selected):not(.is-hole) {
    opacity: 0.44;
}

/* ---- 多视角收起态卡片（等宽紧凑） ---- */
.sbac-folded {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 5px;
    min-height: 58px;
    padding: 7px 10px 7px 10px;
    border-radius: calc(var(--radius-panel) - 1px);
    cursor: grab;
    outline: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.sbac-folded:hover {
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
}
.sbac.is-selected:not(.is-hole) .sbac-folded {
    background: color-mix(in srgb, var(--accent-main) 6%, var(--bg-panel));
}
.sbac-fold-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--card-tag-hue);
    pointer-events: none;
}
.sbac-fold-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-width: 0;
}
.sbac-fold-title {
    flex: 1 1 auto;
    min-width: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.3;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.sbac-fold-btn {
    flex-shrink: 0;
    color: var(--text-muted);
}
.sbac-fold-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    line-height: 1.25;
}
.sbac-fold-cnt {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}
.sbac-fold-place {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.sbac-fold-cont {
    flex-shrink: 0;
    color: var(--accent-main);
    font-variant-numeric: tabular-nums;
}
.sbac-fold-pov {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    max-width: 72px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}
.sbac-fold-right {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
}
.sbac-fold-done {
    width: 13px;
    height: 13px;
    color: var(--status-success);
}
.sbac-fold-prog {
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}
.sbac-head-right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

/* ---- 跨章续讲细条（承袭旧版 .sac-edge-strip） ---- */
.sbac-edge-strip {
    display: flex;
    align-items: center;
    background: color-mix(in srgb, var(--accent-main) 8%, var(--bg-panel));
}
.sbac-edge-strip.is-top {
    border-bottom: 1px solid color-mix(in srgb, var(--accent-main) 20%, transparent);
    border-radius: calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px) 0 0;
}
.sbac-edge-strip.is-bottom {
    border-top: 1px solid color-mix(in srgb, var(--accent-main) 20%, transparent);
    border-radius: 0 0 calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px);
    justify-content: flex-end;
}
.sbac-edge-btn {
    width: 100%;
    justify-content: flex-start;
    color: var(--accent-main);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}
.sbac-edge-btn.is-bottom {
    justify-content: flex-end;
}

/* ---- 卡头 ---- */
.sbac-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 10px 6px;
    border-bottom: 1px solid var(--divider);
    background: color-mix(in srgb, var(--text-main) 2%, transparent);
    cursor: grab;
    outline: none;
    border-radius: calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px) 0 0;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.sbac.has-top-strip .sbac-head {
    border-radius: 0;
}
.sbac-head:hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}
.sbac-head-left {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 6px;
    min-width: 0;
    flex: 1 1 auto;
}
.sbac-title {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.3;
    color: var(--text-main);
}
.sbac-place {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    line-height: 1.25;
}

/* ---- 视角浅底胶囊 ---- */
.sbac-pov {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    max-width: 96px;
    padding: 1px 6px;
    border-radius: var(--radius-pill);
    border: 1px solid color-mix(in srgb, var(--pov-hue) 24%, transparent);
    background: color-mix(in srgb, var(--pov-hue) 11%, var(--bg-panel));
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 1.45;
}
.sbac-pov-dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--pov-hue);
}
.sbac-pov-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 标签（补叙琥珀、世界线） ---- */
.sbac-tag {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    height: 17px;
    border-radius: var(--radius-inline);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
}
.sbac-tag.is-flashback {
    color: var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 28%, transparent);
}
.sbac-tag.is-world {
    color: var(--text-secondary);
    background: var(--bg-subtle);
    border: 1px solid var(--border-color);
}
.sbac-tag.is-retold {
    color: var(--text-secondary);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}
.sbac-part {
    flex-shrink: 0;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
}
.sbac-tag-ico {
    width: 11px;
    height: 11px;
    opacity: 0.78;
}

/* ---- 行列表 ---- */
.sbac-rows {
    display: flex;
    flex-direction: column;
}
.sbac-row {
    position: relative;
    display: flex;
    align-items: stretch;
    padding: 6px 10px 6px 15px;
    cursor: grab;
    outline: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.sbac-row + .sbac-row {
    border-top: 1px solid color-mix(in srgb, var(--divider) 70%, transparent);
}
.sbac-row.is-selected,
.sbac-row.is-selected + .sbac-row {
    border-top-color: transparent;
}
.sbac.is-loose .sbac-row.is-first {
    border-top-left-radius: calc(var(--radius-panel) - 1px);
    border-top-right-radius: calc(var(--radius-panel) - 1px);
}
.sbac:not(.has-bottom-strip) .sbac-row.is-last {
    border-bottom-left-radius: calc(var(--radius-panel) - 1px);
    border-bottom-right-radius: calc(var(--radius-panel) - 1px);
}
.sbac-row:hover:not(.is-selected):not(.is-hole) {
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
}

/* 行选中覆层：常驻以平滑过渡，圆角与卡边同心 */
.sbac-row::after {
    content: "";
    position: absolute;
    inset: 2px 4px;
    border-radius: calc(var(--radius-panel) - 3px);
    background: transparent;
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    z-index: 2;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

/* 行选中（方案 A，因果网行同款）：内缩 1.5px 强调实框 + 6% 轻底，外圈不抢整卡 */
.sbac .sbac-row.is-selected:not(.is-hole)::after {
    background: color-mix(in srgb, var(--accent-main) 6%, transparent);
    box-shadow: inset 0 0 0 1.5px var(--accent-main);
}
.sbac .sbac-row.is-selected.is-kbd:not(.is-hole)::after,
.sbac.is-kbd-mode .sbac-row:focus-visible:not(.is-hole)::after {
    background: color-mix(in srgb, var(--accent-main) 6%, transparent);
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.sbac-row.is-hole {
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
    outline: 1.5px dashed var(--accent-main);
    outline-offset: -2px;
    border-radius: var(--radius-inline);
}
.sbac-row.is-hole::after {
    background: transparent;
    box-shadow: none;
}
.sbac-row.is-lifted {
    opacity: 0.42;
}
.sbac-row.is-recent {
    background: color-mix(in srgb, var(--accent-main) 9%, var(--bg-panel));
}

/* 标题行左侧轻标签色点：替代左缘 3px 粗竖条 */
.sbac-row-dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-top: 8px;
    border-radius: var(--radius-pill);
    background: var(--row-tag-hue);
    pointer-events: none;
}

.sbac-row-body {
    position: relative;
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1 1 auto;
}
.sbac-row-main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 4px;
}
.sbac-row-text {
    flex: 1 1 auto;
    min-width: 0;
    padding-top: 2px;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 1.42;
    color: var(--text-main);
    word-break: break-word;
    transition: color var(--motion-fast) var(--ease-layout);
}
.sbac-row.is-idea .sbac-row-text {
    color: var(--text-secondary);
}
.sbac-row-right {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
}

/* 写没写（只显示，不能点了切换；plot.chapter-arrange 输出 5）：没写的写“未写”两个淡字，写了的一枚小勾，失联是警告色图标、悬停写原因 */
.sbac-written {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    flex-shrink: 0;
    color: color-mix(in srgb, var(--text-muted) 82%, transparent);
    font-size: var(--text-2xs);
    line-height: 18px;
    white-space: nowrap;
}
.sbac-written-ico {
    width: 13px;
    height: 13px;
}
.sbac-written.is-lost {
    color: var(--status-warning);
}
.sbac-written.is-done {
    color: var(--status-success);
}

/* 次行小字：有内容才渲染 */
.sbac-row-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    line-height: 1.3;
}
.sbac-meta-word {
    color: var(--text-muted);
}
.sbac-meta-time {
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}
.sbac-elsewhere {
    padding: 0 5px;
    color: var(--accent-main);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

/* ---- 卡底未讲拍展开区 ---- */
.sbac-untold {
    border-top: 1px dashed var(--divider);
    background: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg-panel));
    border-radius: 0 0 calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px);
}
.sbac.has-bottom-strip .sbac-untold {
    border-radius: 0;
}
.sbac-untold-toggle {
    width: 100%;
    justify-content: flex-start;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sbac-untold-list {
    display: flex;
    flex-direction: column;
    border-top: 1px solid color-mix(in srgb, var(--divider) 70%, transparent);
    padding: 3px 6px 5px;
    gap: 2px;
}
.sbac-untold-row {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 4px;
    border-radius: var(--radius-inline);
    cursor: grab;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.sbac-untold-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}
.sbac-untold-grip {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    opacity: 0.65;
}
.sbac-untold-text {
    flex: 1 1 auto;
    min-width: 0;
    font-family: var(--font-display);
    font-size: var(--text-xs);
    line-height: 1.38;
    color: var(--text-secondary);
}
.sbac-untold-text.is-idea {
    color: var(--text-muted);
}
.sbac-untold-tell {
    flex-shrink: 0;
    color: var(--accent-main);
}

.sbac-untold-slide-enter-active,
.sbac-untold-slide-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}
.sbac-untold-slide-enter-from,
.sbac-untold-slide-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .sbac,
    .sbac::after,
    .sbac-head,
    .sbac-row,
    .sbac-row::after,
    .sbac-row-text,
    .sbac-gap-line,
    .sbac-gap-btn,
    .sbac-written,
    .sbac-untold-row,
    .sbac-untold-slide-enter-active,
    .sbac-untold-slide-leave-active {
        transition: none;
    }
}
</style>
