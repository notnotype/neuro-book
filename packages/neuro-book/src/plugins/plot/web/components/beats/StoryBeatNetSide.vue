<script setup lang="ts">
/**
 * 因果网图的侧栏（w00039 t54 第五段）：结果、大纲、检查、这一拍四个页签。合同见同名 `.md`。只画：每一行要写的字、当前行、走过
 * 没有都由宿主算好；点了什么发事件。三份长列表用 `StoryBeatNetList`（只挂视口里的行）。
 *
 * 四个页签的内容都挂着（`v-show`），换页签不丢滚动位置；宿主只在大纲页签看得到时才给大纲的行（大纲要跟着画布滚，看不到时不算）。
 *
 * 第八段：检查里走到的那一条下面是修正动作（`fix`）；“这一拍”页签头上是改一句话、开端、加进或拿出一场，前因后果各有“接”的入口，
 * 每一条悬停时是写为什么与解除（`edit`、`why`、`unlink`）。写模型都由宿主做。
 */
import {computed, ref} from "vue";

import {Button, ChoiceGroup, IconButton, Tabs, ViewSwitch, type ChoiceGroupOption, type TabsItem, type ViewSwitchOption} from "@notnotype/nb-ui/components";

import StoryBeatNetList, {type ListHandle, type ListRowBase} from "./StoryBeatNetList.vue";
import type {AuthorDegree} from "../../../core/author/knowing";
import {layerMarkParts} from "../../beats/story-beat-model";
import KnowingMark from "../KnowingMark.vue";
import {bt} from "../../beats/beat-text";

export type SideTab = "results" | "outline" | "checks" | "beat";
export type SideList = "results" | "outline" | "checks";
export type FindMode = "mark" | "dim" | "only";
export type LayerMode = "direct" | "up" | "down";

export interface TextPart {
    readonly t: string;
    readonly hl: boolean;
}

/** 结果的一行：组头（场名、地点与时间、条数）或一条（一句话、例外、参与者）。 */
export interface ResultRow extends ListRowBase {
    readonly title: string;
    /** 组头：地点 · 时间；一条：右边的例外（未写、设想、未讲、讲 N 次）。 */
    readonly meta: string;
    readonly count?: number;
    readonly parts?: readonly TextPart[];
    /** 按人物命中时淡写的参与者。 */
    readonly sub?: string;
}

export interface ResultsData {
    readonly hasQuery: boolean;
    /** 命中几拍（页签上的数）。 */
    readonly total: number;
    readonly summary: string;
    readonly position: string | null;
    readonly mode: FindMode;
    readonly rows: readonly ResultRow[];
    readonly activeKey: string | null;
    /** 有条件没结果时的那一句。 */
    readonly emptyText: string | null;
    readonly others: readonly {readonly worldId: string; readonly name: string; readonly count: number}[];
    /** 没有条件时的快捷条件。 */
    readonly quick: readonly {readonly key: string; readonly group: string; readonly label: string; readonly count: number}[];
    /** 摘要下面一行（新建的拍不在条件里、暂时留着）。 */
    readonly note?: string;
}

export interface OutlineRow extends ListRowBase {
    readonly title: string;
    readonly meta: string;
    readonly place?: string;
    readonly scene?: boolean;
    readonly problems?: number;
    readonly visible?: boolean;
}

export interface OutlineData {
    readonly rows: readonly OutlineRow[];
    readonly activeKey: string | null;
}

/** 检查里一条的修正动作（第八段）：接前因、接后果、标开端。 */
export interface CheckAction {
    readonly id: string;
    readonly label: string;
    readonly icon?: string;
    /** 键帽上写的快捷键。 */
    readonly kbd?: string;
}

export interface CheckRow extends ListRowBase {
    readonly title: string;
    /** 组头：悬停的解释；一条：所在的场。 */
    readonly meta: string;
    readonly count?: number;
    readonly counted?: boolean;
    readonly visited?: boolean;
    /** 时间打架：两拍各自的一句话与时间。 */
    readonly lines?: readonly {readonly text: string; readonly time: string}[];
    readonly join?: string;
    /** 走到的这一条：修正动作（行高已经算进 `h`）。 */
    readonly actions?: readonly CheckAction[];
}

export interface ChecksData {
    readonly rows: readonly CheckRow[];
    readonly activeKey: string | null;
    readonly position: string | null;
    /** 要处理的几处（算进顶栏的三类）。 */
    readonly total: number;
    /** 不算问题、列出来供参考的几处（没排先后、没有起因）。 */
    readonly listed: number;
}

export interface BeatLink {
    readonly beatId: string;
    readonly text: string;
    readonly why: string;
    /** 别的世界线的前因：世界线名。 */
    readonly world?: string;
}

export interface BeatTreeNode extends BeatLink {
    readonly depth: number;
    /** “↑1”“↓2”。 */
    readonly mark: string;
}

export interface BeatPanel {
    readonly beatId: string;
    readonly text: string;
    readonly scene: string;
    readonly time: string;
    readonly timeConflict: boolean;
    readonly look: string;
    readonly told: string;
    readonly tags: readonly {readonly name: string; readonly hue: string}[];
    /** 在场的人物与描述（第六段加：卡上只写得下前两个人）。 */
    readonly people: readonly string[];
    readonly description: string;
    readonly problems: readonly {readonly key: string; readonly label: string; readonly hint: string}[];
    /** 作者标的开端。 */
    readonly opening: boolean;
    /** 在哪一场里（拿出这一场）；没归场的有先后时可以加进一场。 */
    readonly sceneTitle: string | null;
    readonly causes: readonly BeatLink[];
    readonly effects: readonly BeatLink[];
    readonly forks: readonly {readonly worldId: string; readonly name: string; readonly beatId: string}[];
    readonly layerMode: LayerMode;
    readonly layerDepth: number;
    readonly tree: readonly BeatTreeNode[];
    /** 按住 Shift 点的另一拍：链上的每一步（没有链为 null）。 */
    readonly chain: {readonly from: string; readonly target: string; readonly steps: readonly BeatLink[] | null} | null;
    readonly canMerge: boolean;
    /** 演员视角：选了人、这一拍又与秘密有关时，他此刻对每个秘密知道多少。 */
    readonly actor?: {readonly name: string; readonly secrets: readonly {readonly point: string; readonly name: string; readonly degree: AuthorDegree; readonly label: string; readonly belief: string | null}[]} | null;
}

const props = defineProps<{
    open: boolean;
    tab: SideTab;
    drawer: boolean;
    width: number;
    /** 宽画布里离画布上沿多远（标尺的高再加一道空）。 */
    top?: number;
    readonly?: boolean;
    drawerH: number;
    results: ResultsData;
    outline: OutlineData;
    checks: ChecksData;
    beat: BeatPanel | null;
    checkTotal: number;
}>();

const emit = defineEmits<{
    (event: "update:tab", tab: SideTab): void;
    (event: "close"): void;
    (event: "update:drawerH", h: number): void;
    (event: "activate", list: SideList, key: string): void;
    (event: "toggle", list: SideList, key: string, open: boolean): void;
    (event: "step", list: SideList, dir: 1 | -1): void;
    (event: "mode", mode: FindMode): void;
    (event: "quick", key: string): void;
    (event: "world", worldId: string, beatId: string | null): void;
    (event: "go", beatId: string): void;
    (event: "problem", key: string): void;
    (event: "layer", mode: LayerMode, depth: number): void;
    (event: "merge"): void;
    (event: "chain-clear"): void;
    /** 检查里一条的修正动作。 */
    (event: "fix", key: string, action: string): void;
    /** “这一拍”页签上的编辑入口。 */
    (event: "edit", action: "edit" | "rename" | "opening" | "pick-cause" | "pick-effect" | "pick-scene" | "take-out" | "create-effect"): void;
    (event: "why", causeId: string, effectId: string): void;
    (event: "unlink", causeId: string, effectId: string): void;
}>();

const tabItems = computed<TabsItem[]>(() => [
    {value: "results", label: bt("results"), ...(props.results.hasQuery ? {count: props.results.total} : {}), attrs: {"data-side-tab": "results"}},
    {value: "outline", label: bt("outline2"), attrs: {"data-side-tab": "outline"}},
    {value: "checks", label: bt("checks"), count: props.checkTotal, attrs: {"data-side-tab": "checks"}},
    {value: "beat", label: bt("thisBeat"), attrs: {"data-side-tab": "beat"}},
]);

const modeOptions: ViewSwitchOption[] = [
    {value: "mark", get label() { return bt("highlight"); }},
    {value: "dim", get label() { return bt("dimTheRest"); }},
    {value: "only", get label() { return bt("onlyThese"); }},
];
const layerOptions: ViewSwitchOption[] = [
    {value: "direct", get label() { return bt("direct"); }},
    {value: "up", get label() { return bt("upstream"); }},
    {value: "down", get label() { return bt("downstream"); }},
];
const depthOptions: ChoiceGroupOption[] = [1, 2, 3].map((n) => ({value: n, get label() { return bt("levels", {n}); }}));

const quickGroups = computed(() => {
    const out = new Map<string, ResultsData["quick"][number][]>();
    for (const q of props.results.quick) (out.get(q.group) ?? out.set(q.group, []).get(q.group)!).push(q);
    return [...out.entries()];
});

const resultsList = ref<ListHandle | null>(null);
const outlineList = ref<ListHandle | null>(null);
const checksList = ref<ListHandle | null>(null);
function listOf(list: SideList): ListHandle | null {
    return list === "results" ? resultsList.value : list === "outline" ? outlineList.value : checksList.value;
}
defineExpose({listOf});

// ---- 抽屉的把手：拖高拖矮，拖到很矮松手就收起；点一下在两档高度之间换 ----
const rootRef = ref<HTMLElement | null>(null);
let drag: {id: number; y: number; h: number; moved: boolean} | null = null;
function bodyH() {
    return rootRef.value?.parentElement?.clientHeight ?? 800;
}
function onHandleDown(ev: PointerEvent) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    drag = {id: ev.pointerId, y: ev.clientY, h: props.drawerH, moved: false};
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
}
function onHandleMove(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.id) return;
    const dy = ev.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 4) return;
    drag.moved = true;
    emit("update:drawerH", Math.max(120, Math.min(bodyH() * 0.8, drag.h - dy)));
}
function onHandleUp(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    const H = bodyH();
    if (!d.moved) {
        emit("update:drawerH", d.h < H * 0.55 ? Math.round(H * 0.7) : Math.round(H * 0.44));
        return;
    }
    if (props.drawerH < 170) {
        emit("update:drawerH", d.h);
        emit("close");
    }
}
function onHandleKey(ev: KeyboardEvent) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    const H = bodyH();
    emit("update:drawerH", props.drawerH < H * 0.55 ? Math.round(H * 0.7) : Math.round(H * 0.44));
}

const sideStyle = computed(() => (props.drawer ? {height: `${props.drawerH}px`} : {width: `${props.width}px`, top: `${props.top ?? 12}px`}));
</script>

<template>
    <aside
        ref="rootRef"
        class="bnside"
        :class="{'is-open': open, 'is-drawer': drawer, 'is-column': !drawer}"
        :style="sideStyle"
        :inert="!open"
        :aria-hidden="open ? undefined : 'true'"
        :aria-label="bt('sidePanel')"
        data-bn-side
        data-bn-region="side"
        :data-side-open="open ? 'true' : undefined"
        :data-side-tab="tab"
    >
        <div
            v-if="drawer"
            class="bnside-handle"
            role="button"
            tabindex="0"
            :aria-label="bt('resizeSidePanel')"
            data-bn-side-handle
            @pointerdown="onHandleDown"
            @pointermove="onHandleMove"
            @pointerup="onHandleUp"
            @pointercancel="onHandleUp"
            @keydown="onHandleKey"
        >
            <span class="bnside-grip" aria-hidden="true" />
        </div>
        <div class="bnside-head">
            <Tabs :model-value="tab" :items="tabItems" size="sm" :aria-label="bt('sidePanelTabs')" :baseline="false" class="bnside-tabs" @update:model-value="(v: string) => emit('update:tab', v as SideTab)" />
            <IconButton size="xs" focus-ring="inset" :icon-class="drawer ? 'i-lucide-chevron-down' : 'i-lucide-x'" :aria-label="bt('collapseSidePanel')" :title="bt('collapseSidePanel')" data-bn-side-close @click="emit('close')" />
        </div>

        <!-- 结果 -->
        <section v-show="tab === 'results'" class="bnside-panel" data-side-panel="results">
            <template v-if="results.hasQuery">
                <div class="bnside-bar">
                    <div class="bnside-summary" data-bn-results-summary>{{ results.summary }}</div>
                    <Transition name="bnside-fade">
                        <div v-if="results.note" class="bnside-summary is-note" data-bn-results-note>{{ results.note }}</div>
                    </Transition>
                    <div v-if="results.total > 0" class="bnside-bar-row">
                        <ViewSwitch :model-value="results.mode" :options="modeOptions" size="xs" focus-ring="inset" :aria-label="bt('howToShowThemOnThe')" data-bn-find-mode @update:model-value="(v) => emit('mode', v as FindMode)" />
                        <span class="bnside-pos">
                            <span class="bnside-pos-text" data-bn-results-pos>{{ results.position ?? "" }}</span>
                            <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-chevron-up" :aria-label="bt('previous')" :title="bt('previousShiftEnter')" :disabled="!results.rows.length" data-bn-results-prev @click="emit('step', 'results', -1)" />
                            <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-chevron-down" :aria-label="bt('next')" :title="bt('nextEnter')" :disabled="!results.rows.length" data-bn-results-next @click="emit('step', 'results', 1)" />
                        </span>
                    </div>
                </div>
                <StoryBeatNetList
                    v-if="results.rows.length > 0"
                    ref="resultsList"
                    class="bnside-list"
                    :rows="results.rows"
                    :active-key="results.activeKey"
                    :label="bt('searchResults')"
                    data-bn-results
                    @activate="(k: string) => emit('activate', 'results', k)"
                    @toggle="(k: string, o: boolean) => emit('toggle', 'results', k, o)"
                >
                    <template #row="{row}">
                        <div v-if="row.kind === 'group'" class="bnside-group" :data-result-group="row.key">
                            <span class="i-lucide-chevron-right bnside-chev" :class="{'is-open': row.expanded}" aria-hidden="true" />
                            <span class="bnside-group-title">{{ row.title }}</span>
                            <span v-if="row.meta" class="bnside-group-meta">{{ row.meta }}</span>
                            <span class="bnside-group-count">{{ row.count }}</span>
                        </div>
                        <div v-else class="bnside-item" :class="{'has-sub': row.sub}" :data-result-item="row.key">
                            <span class="bnside-item-line">
                                <span class="bnside-item-text"><span v-for="(p, i) in row.parts" :key="i" :class="{'bnside-hl': p.hl}">{{ p.t }}</span></span>
                                <span v-if="row.meta" class="bnside-item-meta">{{ row.meta }}</span>
                            </span>
                            <span v-if="row.sub" class="bnside-item-sub">{{ row.sub }}</span>
                        </div>
                    </template>
                </StoryBeatNetList>
                <div v-else class="bnside-empty" data-bn-results-empty>
                    <p class="bnside-empty-text">{{ results.emptyText }}</p>
                    <div v-if="results.others.length > 0" class="bnside-empty-actions">
                        <Button v-for="o in results.others" :key="o.worldId" size="sm" variant="secondary" icon-class="i-lucide-git-branch" :data-bn-other-world="o.worldId" @click="emit('world', o.worldId, null)">{{ bt("beats2", {name: o.name, count: o.count}) }}</Button>
                    </div>
                </div>
            </template>
            <div v-else class="bnside-quick" data-bn-results-quick>
                <section v-for="[group, items] in quickGroups" :key="group" class="bnside-quick-group">
                    <h4 class="bnside-h">{{ group }}</h4>
                    <div class="bnside-quick-items">
                        <Button v-for="q in items" :key="q.key" size="sm" variant="ghost" class="bnside-quick-btn" :data-bn-quick="q.key" @click="emit('quick', q.key)">
                            <span>{{ q.label }}</span>
                            <span class="bnside-quick-count">{{ q.count }}</span>
                        </Button>
                    </div>
                </section>
            </div>
        </section>

        <!-- 大纲 -->
        <section v-show="tab === 'outline'" class="bnside-panel" data-side-panel="outline">
            <StoryBeatNetList
                ref="outlineList"
                class="bnside-list"
                :rows="outline.rows"
                :active-key="outline.activeKey"
                :label="bt('outline2')"
                data-bn-outline
                @activate="(k: string) => emit('activate', 'outline', k)"
                @toggle="(k: string, o: boolean) => emit('toggle', 'outline', k, o)"
            >
                <template #row="{row}">
                    <div v-if="row.kind === 'group'" class="bnside-ogroup" :data-outline-group="row.key">
                        <span class="bnside-ogroup-title">{{ row.title }}</span>
                        <span class="bnside-group-meta">{{ row.meta }}</span>
                    </div>
                    <div v-else class="bnside-oitem" :class="{'is-visible': row.visible, 'is-scene': row.scene}" :data-outline-item="row.key" :data-outline-visible="row.visible ? 'true' : undefined">
                        <span class="bnside-dot" aria-hidden="true" />
                        <span class="bnside-item-line">
                            <span class="bnside-item-text">{{ row.title }}</span>
                            <span v-if="row.problems" class="bnside-warn" :title="bt('problems', {count: row.problems})"><span class="i-lucide-triangle-alert bnside-warn-ico" aria-hidden="true" />{{ row.problems }}</span>
                        </span>
                        <span class="bnside-item-sub">{{ row.meta }}</span>
                    </div>
                </template>
            </StoryBeatNetList>
        </section>

        <!-- 检查 -->
        <section v-show="tab === 'checks'" class="bnside-panel" data-side-panel="checks">
            <div class="bnside-bar is-single">
                <span class="bnside-summary" data-bn-checks-summary>{{ [checks.total > 0 ? bt("toFix", {total: checks.total}) : bt("nothingToFix"), checks.listed > 0 ? bt("forReference", {listed: checks.listed}) : ""].filter(Boolean).join(" · ") }}</span>
                <span class="bnside-pos">
                    <span class="bnside-pos-text" data-bn-checks-pos>{{ checks.position ?? "" }}</span>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-chevron-up" :aria-label="bt('previous2')" :title="bt('previousShiftF8')" data-bn-checks-prev @click="emit('step', 'checks', -1)" />
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-chevron-down" :aria-label="bt('next2')" :title="bt('nextF8')" data-bn-checks-next @click="emit('step', 'checks', 1)" />
                    <span class="bnside-kbd" :title="bt('pressF8AnywhereForTheNext')"><kbd class="bnside-kbd-key">F8</kbd></span>
                </span>
            </div>
            <StoryBeatNetList
                ref="checksList"
                class="bnside-list"
                :rows="checks.rows"
                :active-key="checks.activeKey"
                :label="bt('checks')"
                data-bn-checks
                @activate="(k: string) => emit('activate', 'checks', k)"
                @toggle="(k: string, o: boolean) => emit('toggle', 'checks', k, o)"
            >
                <template #row="{row}">
                    <div v-if="row.kind === 'group'" class="bnside-group is-check" :class="{'is-quiet': !row.counted}" :title="row.meta" :data-check-section="row.key">
                        <span class="i-lucide-chevron-right bnside-chev" :class="{'is-open': row.expanded}" aria-hidden="true" />
                        <span class="bnside-group-title">{{ row.title }}</span>
                        <span class="bnside-group-count" :data-check-count="row.key">{{ row.count }}</span>
                    </div>
                    <div v-else class="bnside-item is-check" :class="{'is-visited': row.visited, 'has-sub': true}" :data-check-item="row.key" :data-check-visited="row.visited ? 'true' : undefined">
                        <template v-if="row.lines">
                            <span v-for="(l, i) in row.lines" :key="i" class="bnside-item-line">
                                <span class="bnside-item-text">{{ l.text }}</span>
                                <span class="bnside-item-meta is-warn">{{ l.time }}</span>
                            </span>
                            <span class="bnside-item-sub">{{ row.meta }}</span>
                        </template>
                        <template v-else>
                            <span class="bnside-item-line"><span class="bnside-item-text">{{ row.title }}</span></span>
                            <span class="bnside-item-sub">{{ row.meta }}</span>
                        </template>
                        <span v-if="row.actions?.length" class="bnside-fix" data-check-fix>
                            <Button
                                v-for="a in row.actions"
                                :key="a.id"
                                size="xs"
                                variant="secondary"
                                focus-ring="inset"
                                :icon-class="a.icon"
                                :title="a.kbd ? `${a.label} (${a.kbd})` : a.label"
                                :data-check-fix-action="a.id"
                                @click.stop="emit('fix', row.key, a.id)"
                            >
                                {{ a.label }}<kbd v-if="a.kbd" class="bnside-kbd-key bnside-fix-kbd">{{ a.kbd }}</kbd>
                            </Button>
                        </span>
                    </div>
                </template>
            </StoryBeatNetList>
        </section>

        <!-- 这一拍 -->
        <section v-show="tab === 'beat'" class="bnside-panel" data-side-panel="beat">
            <div v-if="beat" class="bnside-beat nb-ui-scrollbar-thin" data-bn-beat-panel :data-beat="beat.beatId">
                <section v-if="beat.chain" class="bnside-sec is-chain" data-bn-chain>
                    <div class="bnside-sec-head">
                        <h4 class="bnside-h">{{ bt("causalChainFromTo", {from: beat.chain.from, target: beat.chain.target}) }}</h4>
                        <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="bt('closeCausalChain')" data-bn-chain-clear @click="emit('chain-clear')" />
                    </div>
                    <ol v-if="beat.chain.steps" class="bnside-links is-chain" :data-chain-steps="beat.chain.steps.length - 1">
                        <li v-for="(s, i) in beat.chain.steps" :key="s.beatId">
                            <span v-if="i > 0" class="bnside-why">{{ s.why }}</span>
                            <Button size="sm" variant="ghost" block class="bnside-link" :class="{'is-current': s.beatId === beat.beatId}" :data-chain-beat="s.beatId" @click="emit('go', s.beatId)">
                                <span class="bnside-link-text">{{ s.text }}</span>
                            </Button>
                        </li>
                    </ol>
                    <p v-else class="bnside-note" data-bn-chain-none>{{ bt("noCausalChainBetweenTheseTwo") }}</p>
                </section>

                <header class="bnside-beat-head">
                    <h3 class="bnside-beat-title">{{ beat.text }}</h3>
                    <p v-if="beat.scene" class="bnside-beat-scene">{{ beat.scene }}</p>
                    <p class="bnside-beat-meta">
                        <span v-if="beat.time" :class="{'is-warn': beat.timeConflict}">{{ beat.time }}</span>
                        <span>{{ beat.look }}</span>
                        <span>{{ beat.told }}</span>
                        <span v-for="t in beat.tags" :key="t.name" class="bnside-tag" :style="{'--tag-hue': t.hue}"><span class="bnside-tag-dot" aria-hidden="true" />{{ t.name }}</span>
                    </p>
                    <p v-if="beat.people.length > 0" class="bnside-beat-meta" data-bn-beat-people>
                        <span v-for="p in beat.people" :key="p" class="bnside-person"><span class="i-lucide-user bnside-person-ico" aria-hidden="true" />{{ p }}</span>
                    </p>
                    <p v-if="beat.description" class="bnside-beat-desc">{{ beat.description }}</p>
                    <div v-if="beat.problems.length > 0" class="bnside-problems">
                        <Button v-for="p in beat.problems" :key="p.key" size="xs" variant="ghost" class="bnside-problem" icon-class="i-lucide-triangle-alert" :title="p.hint" :data-beat-problem="p.key" @click="emit('problem', p.key)">{{ p.label }}</Button>
                    </div>
                    <Button v-if="beat.canMerge" size="xs" variant="secondary" icon-class="i-lucide-combine" class="bnside-merge" data-bn-beat-merge @click="emit('merge')">{{ bt("mergeIntoAScene") }}</Button>
                    <div class="bnside-beat-actions" data-bn-beat-actions>
                        <Button size="xs" variant="secondary" focus-ring="inset" icon-class="i-lucide-square-pen" :title="bt('editThisBeatOrderTimeParticipants')" data-bn-beat-edit @click="emit('edit', 'edit')">{{ bt("edit3") }}</Button>
                        <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-pencil" :title="bt('editSentenceF2')" data-bn-beat-rename @click="emit('edit', 'rename')">{{ bt("editSentence") }}</Button>
                        <Button size="xs" :variant="beat.opening ? 'secondary' : 'ghost'" focus-ring="inset" icon-class="i-lucide-flag" :aria-pressed="beat.opening" :title="beat.opening ? bt('unmarkOpening') : bt('markAsOpening')" data-bn-beat-opening @click="emit('edit', 'opening')">{{ bt("opening") }}</Button>
                        <Button v-if="beat.sceneTitle" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-ungroup" :title="bt('takeItOutOf', {title: beat.sceneTitle})" data-bn-beat-take-out @click="emit('edit', 'take-out')">{{ bt("takeOutOfScene") }}</Button>
                        <Button v-else size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-group" :title="bt('addToAScenePickA')" data-bn-beat-join @click="emit('edit', 'pick-scene')">{{ bt("addToAScene2") }}</Button>
                    </div>
                </header>

                <section v-if="beat.actor" class="bnside-sec" data-bn-beat-actor>
                    <div class="bnside-sec-head"><h4 class="bnside-h">{{ bt("whatKnowsAtThisPoint", {name: beat.actor.name}) }}</h4></div>
                    <ul class="bnside-actor">
                        <li v-for="s in beat.actor.secrets" :key="s.point">
                            <span class="bnside-actor-line"><span class="bnside-actor-name">{{ s.name }}</span><KnowingMark :degree="s.degree" :label="s.label" /></span>
                            <span v-if="s.belief" class="bnside-actor-belief">{{ s.belief }}</span>
                        </li>
                    </ul>
                </section>

                <section class="bnside-sec">
                    <div class="bnside-sec-head is-links">
                        <h4 class="bnside-h">{{ bt("cause") }} <span class="bnside-num">{{ beat.causes.length }}</span></h4>
                        <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :title="bt('connectCauseL')" data-bn-beat-pick-cause @click="emit('edit', 'pick-cause')">{{ bt("connectCause") }}</Button>
                    </div>
                    <ul v-if="beat.causes.length > 0" class="bnside-links">
                        <li v-for="c in beat.causes" :key="c.beatId" class="bnside-linkrow">
                            <div class="bnside-link-line">
                                <Button size="sm" variant="ghost" block class="bnside-link" :data-beat-cause="c.beatId" @click="emit('go', c.beatId)">
                                    <span class="bnside-link-text">{{ c.text }}</span>
                                    <span v-if="c.world" class="bnside-link-world">{{ c.world }}</span>
                                </Button>
                                <span class="bnside-link-tools">
                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-quote" :aria-label="c.why ? bt('editReason') : bt('writeTheReason')" :title="c.why ? bt('editReason') : bt('writeTheReason')" :data-beat-link-why="c.beatId" @click="emit('why', c.beatId, beat.beatId)" />
                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-unlink" :aria-label="bt('disconnectThisCause')" :title="bt('disconnectThisCause')" :data-beat-link-unlink="c.beatId" @click="emit('unlink', c.beatId, beat.beatId)" />
                                </span>
                            </div>
                            <span v-if="c.why" class="bnside-why">{{ c.why }}</span>
                        </li>
                    </ul>
                </section>
                <section class="bnside-sec">
                    <div class="bnside-sec-head is-links">
                        <h4 class="bnside-h">{{ bt("effect") }} <span class="bnside-num">{{ beat.effects.length }}</span></h4>
                        <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :title="bt('connectEffectShiftL')" data-bn-beat-pick-effect @click="emit('edit', 'pick-effect')">{{ bt("connectEffect2") }}</Button>
                    </div>
                    <ul v-if="beat.effects.length > 0" class="bnside-links">
                        <li v-for="c in beat.effects" :key="c.beatId" class="bnside-linkrow">
                            <div class="bnside-link-line">
                                <Button size="sm" variant="ghost" block class="bnside-link" :data-beat-effect="c.beatId" @click="emit('go', c.beatId)">
                                    <span class="bnside-link-text">{{ c.text }}</span>
                                </Button>
                                <span class="bnside-link-tools">
                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-quote" :aria-label="c.why ? bt('editReason') : bt('writeTheReason')" :title="c.why ? bt('editReason') : bt('writeTheReason')" :data-beat-link-why="c.beatId" @click="emit('why', beat.beatId, c.beatId)" />
                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-unlink" :aria-label="bt('disconnectThisCause')" :title="bt('disconnectThisCause')" :data-beat-link-unlink="c.beatId" @click="emit('unlink', beat.beatId, c.beatId)" />
                                </span>
                            </div>
                            <span v-if="c.why" class="bnside-why">{{ c.why }}</span>
                        </li>
                    </ul>
                    <ul v-if="beat.forks.length > 0" class="bnside-links">
                        <li v-for="f in beat.forks" :key="f.worldId">
                            <Button size="sm" variant="ghost" block class="bnside-link is-fork" icon-class="i-lucide-git-branch" :data-beat-fork="f.worldId" @click="emit('world', f.worldId, f.beatId)">
                                <span class="bnside-link-text">{{ bt("forksBackTo", {name: f.name}) }}</span>
                            </Button>
                        </li>
                    </ul>
                </section>

                <section class="bnside-sec" data-bn-beat-tree>
                    <div class="bnside-sec-head is-layer">
                        <ViewSwitch :model-value="beat.layerMode" :options="layerOptions" size="xs" focus-ring="inset" class="shrink-0" item-class="shrink-0" :aria-label="bt('upAndDownstream')" @update:model-value="(v) => emit('layer', v as LayerMode, beat!.layerDepth)" />
                        <Transition name="bnside-fade">
                            <ChoiceGroup v-if="beat.layerMode !== 'direct'" :model-value="beat.layerDepth" :options="depthOptions" size="sm" class="shrink-0 flex-nowrap gap-1" item-class="h-[24px] shrink-0 px-2" focus-ring="inset" :aria-label="bt('levels2')" @update:model-value="(v) => emit('layer', beat!.layerMode, Number(v))" />
                        </Transition>
                    </div>
                    <ul v-if="beat.layerMode !== 'direct'" class="bnside-tree" :data-tree-count="beat.tree.length">
                        <li v-for="n in beat.tree" :key="n.beatId" :style="{'--tree-depth': n.depth - 1}" :data-tree-beat="n.beatId" :data-tree-depth="n.depth">
                            <Button size="sm" variant="ghost" block class="bnside-link" @click="emit('go', n.beatId)">
                                <span class="bnside-tree-mark" :data-tree-mark="n.mark"><span class="bnside-tree-mark-ico" :class="layerMarkParts(n.mark).icon" role="img" :aria-label="layerMarkParts(n.mark).label" />{{ layerMarkParts(n.mark).depth }}</span>
                                <span class="bnside-link-text">{{ n.text }}</span>
                            </Button>
                            <span v-if="n.why" class="bnside-why">{{ n.why }}</span>
                        </li>
                    </ul>
                </section>
            </div>
            <p v-else class="bnside-note is-pad" data-bn-beat-none>{{ bt("noBeatSelected") }}</p>
            <footer v-if="beat" class="bnside-foot">
                <Button size="sm" variant="secondary" icon-class="i-lucide-corner-down-right" class="bnside-foot-btn" :disabled="props.readonly" :title="bt('addAnEffectBeatTab')" data-bn-beat-create-effect @click="emit('edit', 'create-effect')">{{ bt("addAnEffectBeat") }}</Button>
            </footer>
        </section>
    </aside>
</template>

<style scoped>
/* 宽画布：贴右边一栏；窄画布：从下往上拉的抽屉。都浮在画布上面，画布可用区由宿主扣掉 */
.bnside {
    position: absolute;
    z-index: 7;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-height: 0;
    background: var(--bg-panel);
    color: var(--text-main);
    transition:
        transform var(--motion-layout) var(--ease-layout),
        box-shadow var(--motion-layout) var(--ease-layout);
}

/* 宽画布里是一张浮着的抽屉：四边离画布 12px，不推画布；收起时连同投影整个滑出右边 */
.bnside.is-column {
    right: 12px;
    bottom: 12px;
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    transform: translateX(calc(100% + 24px));
}

.bnside.is-drawer {
    left: 0;
    right: 0;
    bottom: 0;
    border-top: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    transform: translateY(100%);
}

.bnside.is-open {
    transform: none;
    box-shadow: var(--shadow-float);
}

.bnside.is-drawer.is-open {
    box-shadow: 0 -8px 22px -14px color-mix(in srgb, var(--shadow-color) 34%, transparent);
}

.bnside-handle {
    display: grid;
    flex: none;
    place-items: center;
    height: 14px;
    cursor: ns-resize;
    touch-action: none;
    outline: none;
}

.bnside-handle:focus-visible .bnside-grip {
    box-shadow: 0 0 0 2px var(--focus-outline);
}

.bnside-grip {
    width: 36px;
    height: 4px;
    border-radius: var(--radius-pill);
    background: var(--border-strong);
}

.bnside-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 6px 0 8px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bnside-tabs {
    flex: 1 1 auto;
    min-width: 0;
}

.bnside-panel {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
}

.bnside-list {
    flex: 1 1 auto;
}

.bnside-bar {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px 8px 12px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bnside-bar.is-single {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px 4px 12px;
}

.bnside-bar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.bnside-summary {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.bnside-summary.is-note {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

/* 检查里走到的那一条：下面一排修正动作（第八段） */
/* 时间打架那一条有三个修正（宿主给那一行多留了两行按钮的高），放不下时折到第二行 */
.bnside-fix {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 5px;
    min-width: 0;
}

.bnside-fix-kbd {
    margin-left: 4px;
}

.bnside-pos {
    display: inline-flex;
    align-items: center;
    gap: 1px;
}

.bnside-person {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.bnside-person-ico {
    width: 10px;
    height: 10px;
    color: var(--text-muted);
}

.bnside-beat-desc {
    margin: 2px 0 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
}

.bnside-kbd {
    display: inline-flex;
    margin-left: 2px;
}

.bnside-pos-text {
    min-width: 44px;
    padding-right: 4px;
    text-align: right;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

/* ---- 列表的行（结果、大纲、检查共用一套密度） ---- */
.bnside-group,
.bnside-ogroup {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    padding: 0 12px 0 8px;
    font-size: var(--text-xs);
    min-width: 0;
}

.bnside-ogroup {
    align-items: flex-end;
    padding: 0 12px 4px 12px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bnside-chev {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.bnside-chev.is-open {
    transform: rotate(90deg);
}

.bnside-group-title,
.bnside-ogroup-title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.bnside-ogroup-title {
    color: var(--text-main);
}

.bnside-group-meta {
    flex: 0 10 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnside-group-count {
    margin-left: auto;
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnside-group.is-check .bnside-group-count {
    color: var(--status-warning);
    font-weight: var(--weight-strong);
}

.bnside-group.is-check.is-quiet .bnside-group-title,
.bnside-group.is-check.is-quiet .bnside-group-count {
    color: var(--text-muted);
    font-weight: var(--weight-medium);
}

.bnside-item,
.bnside-oitem {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    height: 100%;
    min-width: 0;
    padding: 0 12px 0 26px;
}

.bnside-oitem {
    padding-left: 22px;
}

.bnside-item-line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.bnside-item-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 18px;
    color: var(--text-main);
}

.bnside-oitem.is-scene .bnside-item-text {
    font-weight: var(--weight-medium);
}

.bnside-item-meta {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnside-item-meta.is-warn {
    color: var(--status-warning);
}

.bnside-item-sub {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: 14px;
    color: var(--text-muted);
}

/* 当前行的底色比面板深，弱化色在上面不够 4.5:1：次要文字随行的字色（条目树同样处理） */
[aria-selected="true"] .bnside-item-text,
[aria-selected="true"] .bnside-item-sub,
[aria-selected="true"] .bnside-item-meta:not(.is-warn),
[aria-selected="true"] .bnside-group-title,
[aria-selected="true"] .bnside-group-meta,
[aria-selected="true"] .bnside-group:not(.is-check) .bnside-group-count,
[aria-selected="true"] .bnside-chev {
    color: inherit;
}

/* 警示色在灰底上也不够（亮色 4.09:1），往正文色混一些，仍认得出是警示 */
[aria-selected="true"] .bnside-item-meta.is-warn,
[aria-selected="true"] .bnside-warn,
[aria-selected="true"] .bnside-group.is-check:not(.is-quiet) .bnside-group-count {
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.bnside-item.is-visited {
    opacity: 0.5;
}

.bnside-hl {
    border-radius: 2px;
    background: color-mix(in srgb, var(--accent-main) 22%, transparent);
    color: var(--text-main);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 22%, transparent);
}

/* 大纲：当前视野里的几项左边一个淡强调色的点 */
.bnside-dot {
    position: absolute;
    left: 10px;
    top: 50%;
    width: 5px;
    height: 5px;
    margin-top: -2.5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 60%, transparent);
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bnside-oitem.is-visible .bnside-dot {
    opacity: 1;
}

.bnside-warn {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    font-size: var(--text-2xs);
    color: var(--status-warning);
    font-variant-numeric: tabular-nums;
}

.bnside-warn-ico {
    width: 11px;
    height: 11px;
}

/* ---- 没有条件、没有结果 ---- */
.bnside-quick {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px 10px;
    overflow-y: auto;
}

.bnside-quick-items {
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.bnside-quick-btn {
    justify-content: space-between;
}

.bnside-quick-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnside-h {
    margin: 0 0 4px;
    padding: 0 8px;
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    color: var(--text-muted);
}

.bnside-num {
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
}

.bnside-empty {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px 16px;
}

.bnside-empty-text {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--text-secondary);
}

.bnside-empty-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.bnside-note {
    margin: 0;
    padding: 4px 8px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.bnside-note.is-pad {
    padding: 18px 16px;
}

/* ---- 这一拍 ---- */
.bnside-beat {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    padding: 12px 8px 16px;
    overflow-y: auto;
}

.bnside-beat-head {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 0 8px;
}

.bnside-beat-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-md, var(--text-sm));
    font-weight: var(--weight-strong);
    line-height: 1.35;
}

.bnside-beat-scene {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.bnside-beat-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 10px;
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnside-beat-meta .is-warn {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.bnside-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.bnside-tag-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--tag-hue);
}

.bnside-problems {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    margin-left: -6px;
}

.bnside-problem {
    color: var(--status-warning);
}

.bnside-merge {
    margin-top: 4px;
}

/* 这一拍的编辑入口：一排小的幽灵按钮，和问题按钮同一档（第八段） */
.bnside-beat-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    margin: 4px 0 0 -6px;
}

.bnside-sec-head.is-links {
    padding: 0 2px 0 0;
}

.bnside-sec-head.is-links .bnside-h {
    margin: 0;
}

.bnside-link-line {
    display: flex;
    align-items: center;
    min-width: 0;
}

.bnside-link-line .bnside-link {
    flex: 1 1 auto;
    min-width: 0;
}

/* 一条前因（后果）悬停或键盘停在上面时才亮出写为什么、解除；一直占着位置，悬停不改变布局 */
.bnside-link-tools {
    display: inline-flex;
    flex: none;
    gap: 1px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bnside-linkrow:hover .bnside-link-tools,
.bnside-linkrow:focus-within .bnside-link-tools {
    opacity: 1;
}

.bnside-foot {
    flex: none;
    /* 右下角收着写作搭子的胶囊时让开它 */
    padding: 10px max(12px, calc(var(--workbench-corner-reserve, 0px) - 8px)) 10px 12px;
    border-top: var(--border-w) solid var(--divider);
}

.bnside-foot-btn {
    width: 100%;
}

.bnside-actor {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0 8px;
    list-style: none;
    font-size: var(--text-xs);
}

.bnside-actor-line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
}

.bnside-actor-name {
    min-width: 0;
    color: var(--text-main);
}

.bnside-actor-belief {
    display: block;
    margin-top: 2px;
    font-family: var(--font-emphasis);
    color: var(--text-secondary);
}

.bnside-sec {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.bnside-sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 0 4px 8px;
}

.bnside-sec-head.is-layer {
    flex-wrap: wrap;
}

.bnside-sec.is-chain {
    padding: 8px 0 10px;
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 30%, var(--border-color));
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--accent-bg) 30%, var(--bg-panel));
}

.bnside-sec.is-chain .bnside-sec-head {
    padding-right: 4px;
}

.bnside-links,
.bnside-tree {
    display: flex;
    flex-direction: column;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
}

.bnside-links li,
.bnside-tree li {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.bnside-tree li {
    padding-left: calc(var(--tree-depth) * 16px);
}

/* 树里“为什么”对齐到那一拍的字（层数记号占的那一格之后） */
.bnside-tree .bnside-why {
    padding-left: 44px;
}

.bnside-link {
    justify-content: flex-start;
    gap: 8px;
    padding: 0 8px;
}

.bnside-link-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
}

.bnside-link-world {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bnside-link.is-current {
    font-weight: var(--weight-strong);
    color: var(--accent-text);
}

.bnside-link.is-fork {
    color: var(--accent-text);
}

.bnside-why {
    padding: 0 8px 4px 16px;
    font-size: var(--text-2xs);
    line-height: 1.5;
    color: var(--text-muted);
}

.bnside-links.is-chain .bnside-why {
    padding: 0 8px 0 20px;
    color: var(--accent-text);
}

.bnside-links.is-chain .bnside-why::before {
    content: "↓ ";
}

/* 层数记号：和画布上那一行的记号同一个样子 */
.bnside-tree-mark {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 1px;
    min-width: 22px;
    padding: 0 4px;
    box-sizing: border-box;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    line-height: 14px;
    text-align: center;
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
    color: var(--accent-text);
}

.bnside-tree-mark-ico {
    width: 9px;
    height: 9px;
}

.bnside-fade-enter-active,
.bnside-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bnside-fade-enter-from,
.bnside-fade-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .bnside,
    .bnside-chev,
    .bnside-dot {
        transition: none;
    }
}

.bnside-kbd-key {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-inline);
    background: var(--bg-subtle);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 18px;
    color: var(--text-secondary);
}
</style>
