<script setup lang="ts">
/** 节拍纸卡里的一条（同名 .md）：圆点、一句话、一行小片，点开是前因后果与能做的事。 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {DropdownMenu, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {BEAT_TEXT_MAX} from "../../../core/beats/beats";
import {packBeatChips} from "../../beats/beat-chip-pack";
import {splitNames} from "../../beats/chapter-items";
import type {ChapterItem, ItemLink, ItemMark, KnownName} from "../../beats/chapter-items";
import {UNKNOWN_TINT} from "../../beats/chapter-people";
import type {PlotPerson} from "../../beats/chapter-people";
import {isComposing} from "../../beats/composing";
import {chipValue} from "../../beats/item-patch";
import type {PatchLook} from "../../beats/item-patch";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterItemRow"});

const props = withDefaults(defineProps<{
    item: ChapterItem;
    names: readonly KnownName[];
    /** 印章与颜色；没有的人只写名字。 */
    people: ReadonlyMap<string, PlotPerson>;
    patches: readonly PatchLook[];
    /** 这一条是从草稿的哪几个字来的。 */
    quote?: string | null;
    chapterLabel: (chapter: string) => string;
    expanded: boolean;
    /** 正在原处改这句：框里起头的字（没存上时是作者刚写的那句）；没在改为 null。 */
    editing: string | null;
    /** 有值时不能改，写原因。 */
    blocked?: string | null;
    /** 已经是第一条、最后一条：不能再上移、下移。 */
    first?: boolean;
    last?: boolean;
    /** 正被拿着拖（含放下后落回去的那一下）。 */
    held?: boolean;
    /** 刚改过或新来的那一条：温和亮一下渐隐。 */
    lit?: boolean;
    /** 从人物卡过来只看他的条目：是他的亮着，不是的变淡。 */
    spot?: "lit" | "dim" | null;
    menu: readonly DropdownMenuItemData[];
    /** 能归进的几场；空的不画那一枚。 */
    scenes?: readonly DropdownMenuItemData[];
}>(), {scenes: () => [], quote: null, blocked: null, first: false, last: false, held: false, lit: false, spot: null});

const emit = defineEmits<{
    toggle: [];
    menu: [action: string];
    save: [text: string];
    typing: [text: string];
    cancel: [];
    "open-person": [person: string];
    "open-mark": [mark: ItemMark];
}>();
/** 这一条最下面的一块。 */
defineSlots<{default?: () => unknown}>();

const text = usePlotText();
const STATE = {written: "cheat.statusWritten", planned: "cheat.statusPlanned", lost: "cheat.statusLost"} as const;
const STEPS = [
    {act: "up", label: "cheat.moveUp", keys: "Alt+↑", icon: "i-lucide-arrow-up"},
    {act: "down", label: "cheat.moveDown", keys: "Alt+↓", icon: "i-lucide-arrow-down"},
] as const;
const SEED = {plant: "cheat.seed.plant", echo: "cheat.seed.echo", mislead: "cheat.seed.mislead", partial: "cheat.seed.partial", payoff: "cheat.seed.payoff"} as const;

const pieces = computed(() => splitNames(props.item.text, props.names));
const secret = computed(() => props.item.state !== "written" && props.item.marks.some((mark) => mark.kind === "secret"));

/** 别的章里的前因、后果：小片上只写章号，同一章只写一次；悬停写是哪件事。 */
function elsewhere(links: readonly ItemLink[], untold: "cheat.causeUntold" | "cheat.effectUntold"): {readonly label: string; readonly title: string} | null {
    const away = links.filter((link) => !link.here);
    if (away.length === 0) return null;
    return {label: [...new Set(away.map((link) => (link.chapter === null ? text(untold) : props.chapterLabel(link.chapter))))].join(text("fmt.list")), title: away.map((link) => link.text).join("\n")};
}
const before = computed(() => elsewhere(props.item.causes, "cheat.causeUntold"));
const after = computed(() => elsewhere(props.item.effects, "cheat.effectUntold"));
const facts = computed(() => [
    ...(props.item.scene === null ? [] : [{key: "scene", label: text("cheat.scene"), at: null, text: props.item.scene}]),
    ...(props.item.pov === null ? [] : [{key: "pov", label: text("cheat.pov"), at: null, text: props.item.pov}]),
    ...props.item.causes.map((link) => ({key: `c:${link.beatId}`, label: text("cheat.from"), at: link.chapter === null ? text("cheat.causeUntold") : props.chapterLabel(link.chapter), text: link.text})),
    ...props.item.effects.map((link) => ({key: `e:${link.beatId}`, label: text("cheat.leadsTo"), at: link.chapter === null ? text("cheat.effectUntold") : props.chapterLabel(link.chapter), text: link.text})),
    ...props.patches.map((patch, at) => ({key: `p:${String(at)}`, label: text("cheat.change"), at: null, text: patchLine(patch)})),
]);
function patchLine(patch: PatchLook): string {
    const head = `${patch.who}${text("fmt.dot")}${patch.field}`;
    if (patch.after === null) return head;
    return text("fmt.labeled", {label: head, value: patch.before === null ? patch.after : text("cheat.fromTo", {before: patch.before, after: patch.after})});
}

/** 指着一枚小片时，句子里同一个名字亮起来。 */
const lit = ref<string | null>(null);

// ── 原处改这句 ──

const draft = ref("");
const box = useTemplateRef<HTMLTextAreaElement>("box");
const sentence = useTemplateRef<HTMLElement>("sentence");
/** 双击某个字进来改时停在那个字；从按钮、菜单进来是 null，停在句尾。 */
let caret: number | null = null;
/** 按键存下或放弃的，焦点回到这一条；点别处失焦存下的，焦点已经在别处，不抢。 */
let back = false;
watch(() => props.editing, (editing, before) => {
    if (editing === null) {
        if (before != null && back) void nextTick(() => sentence.value?.focus({preventScroll: true}));
        back = false;
        return;
    }
    draft.value = editing;
    const at = Math.min(caret ?? editing.length, editing.length);
    caret = null;
    void nextTick(() => {
        box.value?.focus({preventScroll: true});
        box.value?.setSelectionRange(at, at);
    });
}, {immediate: true});
/** 点在这句话的第几个字；浏览器说不出来时为 null。 */
function offsetAt(event: MouseEvent): number | null {
    const at = document.caretPositionFromPoint?.(event.clientX, event.clientY) ?? null;
    if (at === null || sentence.value?.contains(at.offsetNode) !== true) return null;
    const range = document.createRange();
    range.setStart(sentence.value, 0);
    range.setEnd(at.offsetNode, at.offset);
    return range.toString().length;
}
function editAt(event: MouseEvent): void {
    if (props.blocked !== null || props.editing !== null) return;
    caret = offsetAt(event);
    emit("menu", "edit");
}
/** 换行没有地方放：一条就是一句话。 */
function save(): void {
    if (props.editing === null) return;
    const words = draft.value.replace(/\s*\n\s*/gu, " ").trim();
    if (words === "" || words === props.item.text) emit("cancel");
    else emit("save", words);
}
/** 输入法选字时的回车是选字，不是存。 */
function onEditKey(event: KeyboardEvent): void {
    if (isComposing(event)) return;
    if (event.key === "Enter") {
        event.preventDefault();
        back = true;
        save();
    } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        back = true;
        emit("cancel");
    }
}

/** 画出来以后才读到的小片淡入。跟着条目一起画的不淡：卡从面板里拿起来时整张重画一遍，再淡一次就像闪了一下。 */
let drawn = false;

// ── 标签行严格单行排布：按容器可用宽计算前排可见枚数，放不下的收进末端 `+N` 小芯片 ──

type StripChip =
    | {readonly key: string; readonly kind: "person"; readonly person: ChapterItem["cast"][number]; readonly tooltip: string}
    | {readonly key: string; readonly kind: "patch"; readonly patch: PatchLook; readonly tooltip: string}
    | {readonly key: string; readonly kind: "mark"; readonly mark: ItemMark; readonly label: string; readonly tooltip: string}
    | {readonly key: string; readonly kind: "cause"; readonly away: {readonly label: string; readonly title: string}; readonly tooltip: string}
    | {readonly key: string; readonly kind: "effect"; readonly away: {readonly label: string; readonly title: string}; readonly tooltip: string};

const stripChips = computed<readonly StripChip[]>(() => {
    const list: StripChip[] = [];
    for (const person of props.item.cast) {
        list.push({key: `person:${person.id}`, kind: "person", person, tooltip: person.name});
    }
    for (const [at, patch] of props.patches.entries()) {
        list.push({key: `patch:${String(at)}`, kind: "patch", patch, tooltip: patchLine(patch)});
    }
    for (const mark of props.item.marks) {
        const label = mark.kind === "seed" ? text("cheat.seedChip", {role: text(SEED[mark.role]), name: mark.name}) : mark.name;
        list.push({key: `mark:${mark.kind}:${mark.id}`, kind: "mark", mark, label, tooltip: label});
    }
    if (before.value !== null) {
        list.push({key: "cause", kind: "cause", away: before.value, tooltip: `← ${before.value.label}`});
    }
    if (after.value !== null) {
        list.push({key: "effect", kind: "effect", away: after.value, tooltip: `→ ${after.value.label}`});
    }
    return list;
});
const hasStrip = computed(() => stripChips.value.length > 0);
const stripRef = useTemplateRef<HTMLElement>("strip");
const measureRef = useTemplateRef<HTMLElement>("measure");
const visibleCount = ref(stripChips.value.length);

const clampedVisibleCount = computed(() => Math.min(visibleCount.value, stripChips.value.length));
const visibleChips = computed(() => stripChips.value.slice(0, clampedVisibleCount.value));
const hiddenChips = computed(() => stripChips.value.slice(clampedVisibleCount.value));
const soloChip = computed(() => visibleChips.value.length === 1);
const overflowSummary = computed(() => hiddenChips.value.map((chip) => chip.tooltip).join("\n"));
const overflowAriaLabel = computed(() => text("cheat.moreChips", {
    count: hiddenChips.value.length,
    items: hiddenChips.value.map((chip) => chip.tooltip).join(text("fmt.list")),
}));

function chipWidthOf(element: HTMLElement | null): number {
    if (element === null) return 0;
    const rectW = element.getBoundingClientRect().width;
    return rectW > 0 ? rectW : element.offsetWidth;
}

function measureStrip(): void {
    const chips = stripChips.value;
    if (chips.length === 0) {
        visibleCount.value = 0;
        return;
    }
    const strip = stripRef.value;
    const layer = measureRef.value;
    if (strip === null || layer === null) {
        visibleCount.value = chips.length;
        return;
    }
    const style = getComputedStyle(strip);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const available = strip.clientWidth - padLeft - padRight;
    if (available <= 0) {
        visibleCount.value = chips.length;
        return;
    }
    const nodes = Array.from(layer.querySelectorAll<HTMLElement>("[data-measure-chip]"));
    if (nodes.length !== chips.length) {
        visibleCount.value = chips.length;
        return;
    }
    const widths = nodes.map((node) => chipWidthOf(node));
    if (widths.every((width) => width <= 0)) {
        visibleCount.value = chips.length;
        return;
    }
    const gap = Number.parseFloat(style.columnGap) || 5;
    const singleOverflowW = chipWidthOf(layer.querySelector<HTMLElement>("[data-measure-overflow='1']")) || 26;
    const doubleOverflowW = chipWidthOf(layer.querySelector<HTMLElement>("[data-measure-overflow='2']")) || 32;
    visibleCount.value = packBeatChips({
        widths,
        available,
        gap,
        overflowWidth: (hidden) => (hidden >= 10 ? doubleOverflowW : singleOverflowW),
    });
}

let stripObserver: ResizeObserver | null = null;
let alive = true;
onMounted(() => {
    drawn = true;
    if (typeof ResizeObserver === "function") {
        stripObserver = new ResizeObserver(() => measureStrip());
    }
    watch([stripRef, measureRef], ([strip, layer], _previous, onCleanup) => {
        if (strip === null || layer === null) return;
        stripObserver?.observe(strip);
        onCleanup(() => stripObserver?.disconnect());
        measureStrip();
    }, {immediate: true});
    // 字体加载完毕后再量一次，防止字体替换后芯片变宽而溢出。
    if (typeof document !== "undefined" && document.fonts?.ready) {
        void document.fonts.ready.then(() => {
            if (alive) measureStrip();
        });
    }
});
onBeforeUnmount(() => {
    alive = false;
    stripObserver?.disconnect();
    stripObserver = null;
});

watch(stripChips, () => measureStrip(), {flush: "post"});

const hueOf = (id: string): Record<string, string> => {
    const person = props.people.get(id);
    return {"--cp-person": person?.hue ?? `var(--cp-tint-${String(person?.tint ?? UNKNOWN_TINT)})`};
};
/** 双击是进去改：第二下不再开合一次，免得先展开又收起。 */
function toggle(event: MouseEvent): void {
    if (event.detail < 2) emit("toggle");
}
function onRow(event: MouseEvent): void {
    if ((event.target as Element).closest("button, textarea, [data-cheat-patch], [data-cheat-cause], [data-cheat-effect]") === null) toggle(event);
}
</script>

<template>
    <li
        class="cir cp-scope"
        data-note-home
        :data-cheat-beat="props.item.beatId"
        :data-cheat-status="props.item.state"
        :data-has-strip="hasStrip ? '' : undefined"
        :data-expanded="props.expanded ? '' : undefined"
        :data-hub="props.item.hub ? '' : undefined"
        :data-held="props.held ? '' : undefined"
        :data-lit="props.lit ? '' : undefined"
        :data-cheat-spot="props.spot ?? undefined"
    >
        <div class="cir-main" @click="onRow">
            <div class="cir-head">
                <span class="cir-rail" :title="props.blocked ?? text('cheat.dragHint')" data-cheat-grip data-sortable-grab>
                    <span class="cir-node" role="img" :data-written="props.item.state === 'written' ? '' : undefined" :data-lost="props.item.state === 'lost' ? '' : undefined" :data-secret="secret ? '' : undefined" :aria-label="text(STATE[props.item.state])" :title="text(STATE[props.item.state])" data-cheat-node />
                </span>
                <div class="cir-body">
                    <textarea
                        v-if="props.editing !== null"
                        ref="box"
                        v-model="draft"
                        class="cir-edit"
                        rows="1"
                        :maxlength="BEAT_TEXT_MAX"
                        :aria-label="text('cheat.editLine')"
                        data-cheat-edit-text
                        @input="emit('typing', draft)"
                        @keydown="onEditKey"
                        @blur="save"
                    />
                    <!-- 整行都能点开；这枚按钮给键盘与读屏用，名字就是这一句。 -->
                    <button v-else ref="sentence" type="button" class="cir-text nb-ui-focus-ring" :aria-expanded="props.expanded" data-cheat-toggle data-sortable-grab @click="toggle" @dblclick="editAt"><template v-for="(piece, at) in pieces" :key="at"><span v-if="piece.name !== null" class="cir-name" :data-kind="piece.name.kind" :data-lit="lit === piece.name.entry ? '' : undefined">{{ piece.text }}</span><template v-else>{{ piece.text }}</template></template></button>
                </div>
                <DropdownMenu :items="[...props.menu]" align="end" @select="(id: string) => emit('menu', id)">
                    <button type="button" class="cir-more cp-hit nb-ui-focus-ring" :aria-label="text('cheat.lineMenu')" :title="text('cheat.lineMenu')" data-cheat-line-menu><span class="i-lucide-ellipsis" aria-hidden="true" /></button>
                </DropdownMenu>
            </div>

            <!-- 标签行严格单行：容器按实测宽保留前排完整标签，其余收进末端 `+N` 小芯片。 -->
            <div
                v-if="hasStrip"
                ref="strip"
                class="cir-strip"
                :data-solo="soloChip ? '' : undefined"
                :data-visible-chips="visibleChips.length"
                :data-hidden-chips="hiddenChips.length"
                data-cheat-strip
            >
                <template v-for="chip in visibleChips" :key="chip.key">
                    <button
                        v-if="chip.kind === 'person'"
                        type="button"
                        class="cir-person cp-hit nb-ui-focus-ring"
                        :style="hueOf(chip.person.id)"
                        :data-cheat-person="chip.person.id"
                        @pointerenter="lit = chip.person.id"
                        @pointerleave="lit = null"
                        @click="emit('open-person', chip.person.id)"
                    ><i class="cir-person__seal cp-seal" aria-hidden="true">{{ props.people.get(chip.person.id)?.seal ?? chip.person.name.slice(-1) }}</i><span class="cir-person__name">{{ chip.person.name }}</span></button>
                    <span
                        v-else-if="chip.kind === 'patch'"
                        class="cir-delta"
                        :data-late="drawn ? '' : undefined"
                        :data-warn="chip.patch.warn ? '' : undefined"
                        :title="chip.tooltip"
                        data-cheat-patch
                    >
                        <template v-if="chip.patch.chip !== null"><span class="cir-delta__text">{{ chip.patch.chip }}</span></template>
                        <template v-else-if="chip.patch.bars !== null">
                            <i class="cir-spark" aria-hidden="true"><b :style="{height: `${chip.patch.bars[0]}px`}" /><b :data-trend="chip.patch.trend" :style="{height: `${chip.patch.bars[1]}px`}" /></i><span class="cir-delta__text">{{ chip.patch.field }} <span>{{ chip.patch.before }} {{ chip.patch.trend === "down" ? "↘" : "↗" }} {{ chip.patch.after }}</span></span>
                        </template>
                        <template v-else><span class="cir-delta__text">{{ chipValue(chip.patch.before) }} → {{ chipValue(chip.patch.after) }}</span></template>
                    </span>
                    <button
                        v-else-if="chip.kind === 'mark'"
                        type="button"
                        class="cir-mark cp-hit nb-ui-focus-ring"
                        :data-kind="chip.mark.kind"
                        :data-done="chip.mark.kind === 'seed' && chip.mark.role === 'payoff' && props.item.state === 'written' ? '' : undefined"
                        :title="chip.mark.name"
                        :data-cheat-mark="chip.mark.id"
                        @pointerenter="lit = chip.mark.id"
                        @pointerleave="lit = null"
                        @click="emit('open-mark', chip.mark)"
                    >
                        <span :class="chip.mark.kind === 'seed' ? 'i-lucide-flag' : 'i-lucide-eye-off'" aria-hidden="true" /><span class="cir-mark__name">{{ chip.label }}</span>
                    </button>
                    <span v-else-if="chip.kind === 'cause'" class="cir-away" :title="chip.away.title" data-cheat-cause><span class="cir-away__text">← {{ chip.away.label }}</span></span>
                    <span v-else class="cir-away" :title="chip.away.title" data-cheat-effect><span class="cir-away__text">→ {{ chip.away.label }}</span></span>
                </template>

                <Tooltip v-if="hiddenChips.length > 0" :text="overflowSummary" :delay="150" side="top" align="end">
                    <button
                        type="button"
                        class="cir-overflow cp-hit nb-ui-focus-ring"
                        :aria-label="overflowAriaLabel"
                        data-cheat-strip-overflow
                        @click.stop
                    >+{{ hiddenChips.length }}</button>
                    <template #content>
                        <ul class="cir-overflow__tip" data-cheat-strip-overflow-tip>
                            <li v-for="chip in hiddenChips" :key="chip.key">{{ chip.tooltip }}</li>
                        </ul>
                    </template>
                </Tooltip>

                <!-- 离屏测量层：按自然宽度实测全部芯片与 `+N` 芯片，不进无障碍树、不挂交互或测试选择器。 -->
                <div ref="measure" class="cir-strip__measure" aria-hidden="true" inert>
                    <template v-for="chip in stripChips" :key="`m:${chip.key}`">
                        <span v-if="chip.kind === 'person'" class="cir-person" data-measure-chip><i class="cir-person__seal cp-seal">{{ props.people.get(chip.person.id)?.seal ?? chip.person.name.slice(-1) }}</i><span>{{ chip.person.name }}</span></span>
                        <span v-else-if="chip.kind === 'patch'" class="cir-delta" data-measure-chip>
                            <template v-if="chip.patch.chip !== null"><span class="cir-delta__text">{{ chip.patch.chip }}</span></template>
                            <template v-else-if="chip.patch.bars !== null">
                                <i class="cir-spark"><b :style="{height: `${chip.patch.bars[0]}px`}" /><b :style="{height: `${chip.patch.bars[1]}px`}" /></i><span class="cir-delta__text">{{ chip.patch.field }} <span>{{ chip.patch.before }} {{ chip.patch.trend === "down" ? "↘" : "↗" }} {{ chip.patch.after }}</span></span>
                            </template>
                            <template v-else><span class="cir-delta__text">{{ chipValue(chip.patch.before) }} → {{ chipValue(chip.patch.after) }}</span></template>
                        </span>
                        <span v-else-if="chip.kind === 'mark'" class="cir-mark" :data-kind="chip.mark.kind" data-measure-chip><span :class="chip.mark.kind === 'seed' ? 'i-lucide-flag' : 'i-lucide-eye-off'" /><span class="cir-mark__name">{{ chip.label }}</span></span>
                        <span v-else-if="chip.kind === 'cause'" class="cir-away" data-measure-chip>← {{ chip.away.label }}</span>
                        <span v-else class="cir-away" data-measure-chip>→ {{ chip.away.label }}</span>
                    </template>
                    <span class="cir-overflow" data-measure-overflow="1">+9</span>
                    <span class="cir-overflow" data-measure-overflow="2">+99</span>
                </div>
            </div>
        </div>

        <Transition name="nb-ui-expand">
            <div v-if="props.expanded && props.editing === null" class="nb-ui-expand">
                <div>
                    <div class="cir-detail" data-cheat-detail data-sortable-ignore>
                        <button v-if="props.quote !== null" type="button" class="cir-quote nb-ui-focus-ring" data-cheat-quote @click="emit('menu', 'quote')"><b>{{ text("cheat.quote") }}</b><span class="cir-quote__text">“{{ props.quote }}”</span><span class="cir-quote__go">{{ text("cheat.toDraft") }}</span></button>
                        <dl v-if="facts.length > 0" class="cir-facts">
                            <template v-for="fact in facts" :key="fact.key"><dt>{{ fact.label }}</dt><dd><span v-if="fact.at !== null" class="cir-facts__at">{{ fact.at }}</span>{{ fact.text }}</dd></template>
                        </dl>
                        <div class="cir-acts">
                            <button type="button" class="cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-act="edit" @click="emit('menu', 'edit')"><span class="i-lucide-pencil" aria-hidden="true" />{{ text("cheat.editLineShort") }}</button>
                            <button type="button" class="cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-act="note" data-note-open="beat" @click="emit('menu', 'note')"><span class="i-lucide-pen-line" aria-hidden="true" />{{ text("cheat.note.write") }}</button>
                            <DropdownMenu v-if="props.scenes.length > 0" :items="[...props.scenes]" @select="(id: string) => emit('menu', id)">
                                <button type="button" class="cir-scene cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? props.item.scene ?? undefined" data-cheat-act="scene"><span class="i-lucide-layers" aria-hidden="true" /><span class="cir-scene__name">{{ props.item.scene === null ? text("cheat.joinScene") : text("cheat.sceneNamed", {title: props.item.scene}) }}</span></button>
                            </DropdownMenu>
                            <button type="button" class="cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-cheat-act="key" @click="emit('menu', 'key')"><span :class="props.item.keyed ? 'i-lucide-star-off' : 'i-lucide-star'" aria-hidden="true" />{{ text(props.item.keyed ? "cheat.unsetKey" : "cheat.markKey") }}</button>
                            <button v-if="props.item.state === 'written'" type="button" class="cp-hit nb-ui-focus-ring" data-cheat-act="prose" @click="emit('menu', 'prose')"><span class="i-lucide-arrow-right" aria-hidden="true" />{{ text("cheat.toProse") }}</button>
                            <span class="cir-step">
                                <button v-for="way in STEPS" :key="way.act" type="button" class="cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null || (way.act === 'up' ? props.first : props.last)" :aria-label="text(way.label)" :title="props.blocked ?? `${text(way.label)}  ${way.keys}`" :data-cheat-act="way.act" @click="emit('menu', way.act)"><span :class="way.icon" aria-hidden="true" /></button>
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </Transition>
        <slot />
    </li>
</template>

<style scoped>
.cir {
    position: relative;
    padding: 7px 10px 7px 14px;
    transition: background-color var(--motion-fast), box-shadow var(--motion-base) var(--ease-layout);
}

.cir + .cir::before {
    position: absolute;
    top: 0;
    right: 12px;
    left: 32px;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.cir:hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.cir[data-expanded] {
    background: color-mix(in srgb, var(--accent-main) 4.5%, transparent);
}

.cir[data-lit] {
    animation: cir-lit 1.5s var(--ease-layout);
}

@keyframes cir-lit {
    from {
        background-color: color-mix(in srgb, var(--accent-main) 18%, transparent);
    }
}

@media (prefers-reduced-motion: reduce) {
    .cir[data-lit] {
        animation: none;
        background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    }
}

.cir[data-cheat-spot="lit"] {
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.cir[data-cheat-spot="dim"] > :not(.nb-ui-expand),
.cir[data-cheat-spot="dim"] > .nb-ui-expand > * {
    opacity: 0.38;
}

/* 展开的那两块自己有过渡，这里不能盖掉它。 */
.cir > :not(.nb-ui-expand),
.cir > .nb-ui-expand > * {
    transition: opacity var(--motion-base);
}

/* 拿在手里的就是这一条：底不透，抬起一层影子，盖在让位的几条上。位置由 `useSortable` 写 `translate`，换位的 `transform` 不许动它。 */
.cir[data-held] {
    z-index: 4;
    border-radius: 10px;
    background: var(--bg-panel);
    /* 和 nb-layout 的 SortableList 拿起的一行同一层影子。 */
    box-shadow: var(--nb-layout-sortable-held-shadow, 0 0 0 1px var(--divider), 0 4px 12px color-mix(in srgb, var(--shadow-color) 14%, transparent));
    transform: none !important;
}

/* 暗色里影子几乎看不见，靠底亮一档分出高低，影子用 nb-ui 浮纸在暗色里的那一档。 */
:root[data-nb-appearance="dark"] .cir[data-held] {
    --nb-layout-sortable-held-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 16%, transparent), 0 4px 12px color-mix(in srgb, var(--shadow-color) 44%, transparent);

    background: color-mix(in srgb, var(--bg-panel) 94%, var(--text-main));
}

.cir[data-held]::before,
.cir[data-held] + .cir::before {
    opacity: 0;
}

/* 主体区固定最小高度 46px（单行标题 22px + 单行标签 24px），叠加 .cir 上下内边距共 60px；0 标签条目在区中垂直居中，长标题自然撑开不截断。 */
.cir-main {
    display: flex;
    min-height: 46px;
    flex-direction: column;
    justify-content: center;
    cursor: pointer;
}

.cir-head {
    display: flex;
    min-height: 22px;
    align-items: flex-start;
    gap: 8px;
}

.cir-rail {
    position: relative;
    z-index: 3;
    display: flex;
    width: 10px;
    height: 21px;
    flex: none;
    align-items: center;
    justify-content: center;
    cursor: grab;
    touch-action: none;
}

/* 圆点只有几像素：从纸边到字前面这一整条都拿得住。 */
.cir-rail::before {
    position: absolute;
    content: "";
    inset: -7px -8px -7px -14px;
}

.cir-node {
    position: relative;
    width: 7.5px;
    height: 7.5px;
    border-radius: 50%;
    background: var(--bg-panel);
    /* 圈画在里面：边框的宽会被取整到整像素，1.7 像素画不出来。 */
    box-shadow: inset 0 0 0 1.7px var(--accent-main), 0 0 0 0 transparent;
    transition: width var(--motion-move) var(--ease-layout), height var(--motion-move) var(--ease-layout), background-color var(--motion-fast), box-shadow var(--motion-fast);
}

.cir[data-hub] .cir-node {
    width: 8.5px;
    height: 8.5px;
    background: var(--accent-main);
    box-shadow: inset 0 0 0 1.7px var(--accent-main), 0 0 0 3px color-mix(in srgb, var(--accent-main) 16%, transparent);
}

.cir-node[data-written] {
    background: var(--status-success);
    box-shadow: inset 0 0 0 1.7px var(--status-success), 0 0 0 0 transparent;
}

.cir[data-hub] .cir-node[data-written] {
    background: var(--status-success);
    box-shadow: inset 0 0 0 1.7px var(--status-success), 0 0 0 3px color-mix(in srgb, var(--status-success) 18%, transparent);
}

.cir .cir-node[data-lost] {
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1.9px var(--status-danger), 0 0 0 0 transparent;
}

.cir .cir-node[data-secret] {
    background: var(--bg-panel);
    box-shadow: inset 0 0 0 1.9px var(--status-warning), 0 0 0 2.5px color-mix(in srgb, var(--status-warning) 14%, transparent);
}

.cir-body {
    min-width: 0;
    flex: 1;
}

.cir-text {
    display: block;
    width: calc(100% + 6px);
    margin: -3px;
    padding: 3px;
    border-radius: 6px;
    color: var(--text-main);
    font-size: 13.5px;
    line-height: 21px;
    overflow-wrap: anywhere;
    text-align: start;
}

.cir[data-hub] .cir-text {
    font-weight: 600;
}

.cir-name {
    border-bottom: 1.4px dotted color-mix(in srgb, var(--text-main) 34%, transparent);
    border-radius: 2px;
    transition: background-color var(--motion-fast);
}

.cir-name[data-lit] {
    background: color-mix(in srgb, var(--accent-main) 22%, transparent);
    outline: 2px solid color-mix(in srgb, var(--accent-main) 14%, transparent);
}

.cir-name[data-lit][data-kind="secret"] {
    background: color-mix(in srgb, var(--status-warning) 22%, transparent);
    outline-color: color-mix(in srgb, var(--status-warning) 14%, transparent);
}

/* 框比字高出来的那一截往下让，不盖住下面那行小片。 */
.cir-edit {
    display: block;
    width: calc(100% + 16px);
    margin: -4px -8px 3px;
    padding: 4px 8px;
    border: 0;
    border-radius: 7px;
    background: var(--bg-input);
    outline: 1.5px solid var(--accent-main);
    color: var(--text-main);
    field-sizing: content;
    font: 13.5px/21px var(--font-ui);
    overflow: hidden;
    resize: none;
}

.cir-more {
    display: grid;
    width: 22px;
    height: 22px;
    flex: none;
    place-items: center;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 13px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cir-more:hover,
.cir-more[data-state="open"] {
    background: var(--cp-wash);
    color: var(--text-main);
}

.cir-strip {
    position: relative;
    display: flex;
    height: 24px;
    box-sizing: border-box;
    flex-wrap: nowrap;
    align-items: center;
    gap: 5px;
    padding: 4px 2px 0 18px;
}

.cir-strip__measure {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    display: flex;
    max-width: 100%;
    height: 0;
    flex-wrap: nowrap;
    align-items: center;
    gap: 5px;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
    visibility: hidden;
    white-space: nowrap;
}

.cir-strip__measure > .cir-mark {
    max-width: none;
}

.cir-person {
    display: inline-flex;
    height: 20px;
    box-sizing: border-box;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 6px 0 2px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--cp-person) 11%, transparent);
    color: var(--text-main);
    font-size: 11.5px;
    line-height: 1;
    white-space: nowrap;
    transition: background-color var(--motion-fast);
}

.cir-person:hover {
    background: color-mix(in srgb, var(--cp-person) 19%, transparent);
}

.cir-person__seal {
    width: 16px;
    height: 16px;
    font-size: 10px;
    font-style: normal;
}

.cir-delta {
    display: inline-flex;
    height: 20px;
    box-sizing: border-box;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    cursor: default;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    transition: opacity var(--motion-base) var(--ease-layout);
    white-space: nowrap;
}

@starting-style {
    .cir-delta[data-late] {
        opacity: 0;
    }
}

.cir-delta[data-warn] {
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    color: var(--status-warning);
}

.cir-spark {
    display: inline-flex;
    width: 12px;
    height: 10px;
    flex: none;
    align-items: flex-end;
    gap: 1.5px;
}

.cir-spark b {
    display: block;
    width: 4px;
    border-radius: 1px;
    background: var(--border-strong);
}

.cir-spark b[data-trend="down"] {
    background: var(--status-warning);
}

.cir-spark b[data-trend="up"] {
    background: var(--status-success);
}

.cir-mark {
    display: inline-flex;
    max-width: 100%;
    height: 20px;
    box-sizing: border-box;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 6px;
    font-size: 11px;
    line-height: 1;
    white-space: nowrap;
}

.cir-mark > [class^="i-"] {
    width: 11px;
    height: 11px;
    flex: none;
}

.cir-mark__name {
    max-width: 11em;
    overflow: hidden;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cir-mark[data-kind="seed"] {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    color: var(--accent-text);
}

.cir-mark[data-kind="seed"][data-done] {
    background: color-mix(in srgb, var(--status-success) 11%, transparent);
    color: var(--status-success);
}

.cir-mark[data-kind="secret"] {
    background: color-mix(in srgb, var(--status-warning) 11%, transparent);
    color: var(--status-warning);
}

.cir-away {
    display: inline-flex;
    height: 20px;
    box-sizing: border-box;
    flex: none;
    align-items: center;
    padding: 0 5px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    cursor: default;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* 极窄栏里仅留 1 枚超长芯片时，允许内部文字省略号收缩，避免撑破单行或挤掉 `+N`。 */
.cir-strip[data-solo] > :is(.cir-person, .cir-delta, .cir-mark, .cir-away) {
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    overflow: hidden;
}

.cir-strip[data-solo] > :is(.cir-person, .cir-delta, .cir-mark, .cir-away) > :is(.cir-person__name, .cir-delta__text, .cir-mark__name, .cir-away__text) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cir-overflow {
    display: inline-flex;
    height: 20px;
    box-sizing: border-box;
    flex: none;
    align-items: center;
    justify-content: center;
    padding: 0 5.5px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cir-overflow:is(:hover, :focus-visible) {
    background: color-mix(in srgb, var(--text-main) 11%, transparent);
    color: var(--text-main);
}

.cir-overflow__tip {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 11.5px;
    line-height: 1.45;
}

.cir-detail {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 7px 2px 2px 18px;
    padding-top: 6px;
    border-top: 1px dashed color-mix(in srgb, var(--text-main) 9%, transparent);
}

.cir:not([data-has-strip]) .cir-detail {
    margin-top: 2px;
}

.cir-quote {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--bg-subtle) 75%, transparent);
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.5;
    text-align: start;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cir-quote:hover {
    background: var(--accent-bg);
    color: var(--text-main);
}

.cir-quote b {
    flex: none;
    color: var(--text-muted);
    font-weight: 500;
}

.cir-quote__text {
    min-width: 0;
    flex: 1;
}

.cir-quote__go {
    flex: none;
    color: var(--accent-text);
    font-size: 11px;
}

.cir-facts {
    display: grid;
    margin: 0;
    font-size: 12px;
    gap: 3px 6px;
    grid-template-columns: minmax(36px, max-content) minmax(0, 1fr);
    line-height: 1.5;
}

.cir-facts dt {
    color: var(--text-muted);
    font-size: 11.5px;
}

.cir-facts dd {
    min-width: 0;
    margin: 0;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.cir-facts__at {
    display: inline-block;
    margin-inline-end: 4px;
    padding: 0 4px;
    border-radius: 4px;
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: 10.5px;
}

.cir-acts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding-top: 2px;
}

/* 换次序的两枚靠右，和前面几件事分开。 */
.cir-step {
    display: inline-flex;
    gap: 4px;
    margin-inline-start: auto;
}

.cir-acts .cir-step button {
    width: 26px;
    justify-content: center;
    padding: 0;
}

.cir-acts button {
    display: inline-flex;
    height: 24px;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 11.5px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cir-scene {
    max-width: 150px;
}

.cir-scene__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cir-acts button:hover:not(:disabled) {
    background: var(--cp-wash-2);
    color: var(--text-main);
}

.cir-acts button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.cir-acts [class^="i-"] {
    width: 12px;
    height: 12px;
}

@container chapter-plot (max-width: 336px) {
    .cir {
        padding: 7px 8px 7px 12px;
    }

    .cir + .cir::before {
        left: 29px;
    }

    .cir-head {
        gap: 7px;
    }

    .cir-strip {
        padding-left: 17px;
    }

    .cir-detail {
        margin-left: 17px;
    }
}
</style>
