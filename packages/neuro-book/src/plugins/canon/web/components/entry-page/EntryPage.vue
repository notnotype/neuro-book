<script setup lang="ts">
/**
 * 条目页的骨架（docs/specs/canon/author-ui.md 输出 6 到 9、27）：页头（藏书票、身份、仪带、时光胶囊）、模块轻轨；分页的内容由宿主放进
 * 默认插槽。
 * 受控：位置、“按计划”、当前分页都由宿主给，交互时发出新值。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch} from "vue";

import {Button, ContextMenu, IconButton, Input, Select, Switch} from "@notnotype/nb-ui/components";
import type {ContextMenuItem} from "@notnotype/nb-ui/components";

import type {LineOption} from "../../../shared/reads";
import type {PositionChapter} from "../../positions";
import type {TelemetryCell, TelemetryChange} from "../../telemetry";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import Bookplate from "./Bookplate.vue";
import EntryRail from "./EntryRail.vue";
import type {EntryTab} from "./entry-tabs";
import TelemetryBand from "./TelemetryBand.vue";
import TimeCapsule from "./TimeCapsule.vue";
import ViewPointPicker from "./ViewPointPicker.vue";
import WorldStatus from "./WorldStatus.vue";

export type EntryPageStatus = "loading" | "failed" | "missing" | "deleted" | "normal";

const props = withDefaults(defineProps<{
    status: EntryPageStatus;
    name?: string;
    summary?: string;
    /** 马甲条目的本体（输出 6 的“是谁：某某”）。 */
    sameAs?: {readonly id: string; readonly name: string} | null;
    /** “在看”菜单里的章（`positions.ts` 的 `positionChapters`）；没有章时剧情进度只有“最初”。 */
    chapters?: readonly PositionChapter[];
    /** 位置选择的值（`positions.ts` 的 `positionValue`）。 */
    position?: string;
    planned?: boolean;
    /** 作品里有还没发生的情节：时间点里才出“算上还没发生的情节”，没有章时也要出时间点（输出 7）。默认 false。 */
    canPlan?: boolean;
    /** 页头的写入在途：别名的加与去暂不可用（不吞掉点击）。默认 false。 */
    busy?: boolean;
    /** 在所选位置上还没出场（输出 8）。 */
    notAppeared?: boolean;
    /** 选过的那一章被删掉了，位置已经回到缺省（输出 7）。 */
    positionGone?: boolean;
    disconnected?: boolean;
    /** 世界只读的原因（输出 28）；可以写时为空。 */
    readOnly?: string;
    /** 分页：模块与文字一段、看法一段（输出 9）。 */
    tabs?: readonly EntryTab[];
    /** 能加的模块（适用的在前，去掉过的写“恢复”）：右键菜单的下一级；空时不出“＋”。默认空。 */
    addable?: readonly {readonly value: string; readonly label: string}[];
    tab?: string;
    /** 页头“更多”里的“删除条目”可用（输出 19）；写不了时不可用。 */
    deletable?: boolean;
    /** 可选的线（输出 34）；只有主线时“在看”不提线。 */
    lineOptions?: readonly LineOption[];
    /** 窗口在看的线；空串是按章节自动。 */
    line?: string;
    /** 这一页按自己的位置实际读的线。 */
    resolvedLine?: string;
    /** 页头的写入入口（名字、简介、别名、移动、加或去模块、恢复）都出；默认 false。 */
    editable?: boolean;
    /** 写入入口现在不可用的原因（按计划开着、世界只读、别人独占）：入口禁用、悬停提示是它。默认空（可用）。 */
    editReason?: string;
    /** 读取位置上的别名。 */
    aliases?: readonly string[];
    /** 位置、线与“按计划”现在不能换的原因（有没提交的主文字，输出 46）：“在看”不可用、悬停提示是它。默认空（能换）。 */
    positionLocked?: string;
    /** 种类（人物、地点这类词）：页头右栏写它，空时写“未定”（输出 6）。默认空。 */
    kind?: string;
    /** 出场，写好的文字（“一开始就在”“第 N 章开头”）：页头右栏写它（输出 6）。默认空。 */
    appears?: string;
    /** 出场点落空（所指的那一拍不在了或没有先后，输出 6）：出场用警告色。默认 false。 */
    appearsLost?: boolean;
    /** 藏书票上的图（人物的立绘、别的种类自己的图，输出 6）；没有时为 null，藏书票画单字。 */
    portrait?: {readonly path: string; readonly alt: string} | null;
    /** 点藏书票做什么：看图所在的分页、加一张，或什么也不做。默认 `none`。 */
    plateAction?: "open" | "add" | "none";
    /** 仪带的几格（`telemetry.ts`）；空时不出仪带。默认空。 */
    cells?: readonly TelemetryCell[];
    /** 双章对比时仪带各格与基准的差别；默认没有。 */
    cellChanges?: Readonly<Record<string, TelemetryChange>>;
    /** 抽屉里开着的字段（完整路径）：仪带上描出那一格。默认没有。 */
    openPath?: string | null;
    /** 这个条目一共变过几处（时光胶囊上写）；还不知道、没有章时为 null。 */
    changeCount?: number | null;
    /** 能双章对比：有章时。默认 false。 */
    canCompare?: boolean;
    /** 现在不能进对比的原因（有没提交的主文字）；默认空。 */
    compareReason?: string;
    /** 模块分页的几种看法（输出 54），第一个是缺省；空时轻轨右端不出看法。默认空。 */
    looks?: readonly {readonly value: string; readonly label: string; readonly iconClass?: string}[];
    /** 选中的那一页现在的看法（`looks` 里的值）。默认空串（缺省的那个）。 */
    look?: string;
    /** 内容铺满版心（“全部模块”的两栏）；不铺满时收在一栏的阅读宽度里。版心本身一样宽，换分页时页头不动。默认 false。 */
    wide?: boolean;
    /** 正在双章对比：不出轻轨，内容是对比的那一份。默认 false。 */
    comparing?: boolean;
}>(), {comparing: false, wide: false, kind: "", appears: "", appearsLost: false, portrait: null, plateAction: "none", cells: () => [], cellChanges: () => ({}), openPath: null, changeCount: null, canCompare: false, compareReason: "", looks: () => [], look: "", positionLocked: "", deletable: false, name: "", summary: "", sameAs: null, chapters: () => [], position: "", planned: false, notAppeared: false, positionGone: false, disconnected: false, readOnly: "", tabs: () => [], tab: "", lineOptions: () => [], line: "", resolvedLine: "main", canPlan: false, busy: false, addable: () => [], editable: false, editReason: "", aliases: () => []});

const emit = defineEmits<{
    (event: "update:position", value: string): void;
    (event: "update:planned", value: boolean): void;
    (event: "update:tab", value: string): void;
    (event: "update:line", value: string): void;
    (event: "open-entry", id: string): void;
    (event: "retry"): void;
    /** 选了“更多”里的“删除条目”。 */
    (event: "delete"): void;
    /** 点了名字、简介：宿主在这个元素上打开就地改的浮层（输出 38）。 */
    (event: "edit-name", anchor: HTMLElement): void;
    (event: "edit-summary", anchor: HTMLElement): void;
    /** 加一个别名（输入框里回车）或去掉一个（标签上的 ×）。 */
    (event: "aliases", change: {readonly add?: readonly string[]; readonly remove?: readonly string[]}): void;
    /** 打开条目属性（输出 41）：“更多”里的“条目属性…”与页头的种类（`kind`）、出场（`appears`），轻轨上的“管理模块”（`modules`）。 */
    (event: "properties", focus: "kind" | "appears" | "modules"): void;
    /** 选了右键菜单里的一个模块：宿主直接加上（输出 38）。 */
    (event: "add-component", type: string): void;
    /** 右键菜单打开了：宿主记下这时条目的版本，加的时候带它（输出 43）。 */
    (event: "add-open"): void;
    (event: "remove-component"): void;
    /** 已删除页上的“恢复”。 */
    (event: "restore"): void;
    /** 在轻轨右端换了一种看法。 */
    (event: "update:look", value: string): void;
    /** 点了藏书票：宿主切到图所在的分页，或加一张（输出 6）。 */
    (event: "open-look"): void;
    /** 点了仪带的一格：`path` 是它的字段（完整路径）。 */
    (event: "pick", path: string): void;
    /** 按了“双章对比”。 */
    (event: "update:comparing", value: boolean): void;
}>();

defineSlots<{
    /** 当前分页的内容。 */
    default?(): unknown;
    /** 页头之下、分页内容之上：确认条（各分页共用这一处）。 */
    bar?(): unknown;
    /** 条目已删除时，“已删除”与恢复按钮下面：这个条目还留着的没提交的主文字。 */
    deleted?(): unknown;
    /** 时光胶囊展开的那一块里：时光书签带（`TimelineBand`）。 */
    band?(): unknown;
}>();

const blockedReason = computed(() => (props.editReason === "" ? undefined : props.editReason));
/** 时光胶囊有得选才出：有章（不止“最初”一个位置）、作品里有计划，或不止一条线（设计语言“此刻没用的，就不出现”）。 */
const showTime = computed(() => (props.chapters.length > 0 || props.canPlan || props.lineOptions.length > 1));
const menuItems = computed(() => [
    ...(props.editable
        ? [
              {id: "properties", label: text("properties.menu"), iconClass: "i-lucide-sliders-horizontal", disabled: blockedReason.value !== undefined},
              {id: "sep-delete", label: "", separator: true},
          ]
        : []),
    {id: "delete", label: text("entry.delete"), iconClass: "i-lucide-trash-2", tone: "danger" as const, disabled: !props.deletable},
]);
const onMenu = (id: string): void => {
    if (id === "delete") emit("delete");
    else if (id === "properties") emit("properties", "kind");
};

/* ---------- 时光胶囊展开的那一块（输出 7） ---------- */

/** 展开与否只跟这一次打开的页面，不进标签状态：位置写在胶囊上，收着也看得到。 */
const timeOpen = ref(false);
const TIME_ID = `canon-entry-time-${useId()}`;
/** 按章节自动：窗口的线是空串，下拉里要一个非空的值。 */
const AUTO_LINE = "auto";
const lineChoices = computed(() => [{value: AUTO_LINE, label: text("viewPoint.follow")}, ...props.lineOptions.map((option) => ({value: option.id, label: option.name ?? text("line.main")}))]);
const chosenLine = computed(() => (props.line === "" ? AUTO_LINE : props.line));
const chooseLine = (value: string): void => emit("update:line", value === AUTO_LINE ? "" : value);

/* ---------- 模块轻轨与右键菜单（输出 9、38、54） ---------- */

/** 这一页有没有几种看法；没有的（文字、涉及情节）轻轨右端不出。 */
const shownLooks = computed(() => (props.tabs.find((item) => item.value === props.tab)?.looks === true ? props.looks : []));
const canAdd = computed(() => props.editable && props.addable.length > 0);

// 右键一页：先选中它，菜单里是“添加模块”（下一级列出能加的）与这一页是模块时的“去掉这个模块”。
const context = shallowRef<{readonly value: string; readonly x: number; readonly y: number} | null>(null);
const openContext = (value: string, at: {readonly x: number; readonly y: number}): void => {
    if (!props.editable) return;
    emit("update:tab", value);
    context.value = {value, ...at};
    // 右键菜单里也有“添加模块”：同“＋”，打开时让宿主记下条目的版本。
    if (canAdd.value) emit("add-open");
};
const contextItems = computed<ContextMenuItem[]>(() => {
    const target = props.tabs.find((item) => item.value === context.value?.value);
    const disabled = blockedReason.value !== undefined;
    return [
        ...(canAdd.value ? [{label: text("entry.addComponentShort"), iconClass: "i-lucide-plus", disabled, ...(disabled ? {title: blockedReason.value} : {}), children: props.addable.map((item) => ({label: item.label, action: () => emit("add-component", item.value)}))}] : []),
        ...(target?.removable === true ? [{separator: true}, {label: text("entry.removeComponent", {name: target.label}), iconClass: "i-lucide-minus", disabled, ...(disabled ? {title: blockedReason.value} : {}), action: () => emit("remove-component")}] : []),
    ];
});

// 加别名：点“添加别名”出一个输入框，回车或失焦时非空就加上（已有的不再加），Escape 放弃。收起先于发出：回车以后输入框卸载
// 引起的失焦不再加一次。
const adding = ref(false);
const aliasDraft = ref("");
const aliasBox = ref<HTMLElement | null>(null);
const startAlias = async (): Promise<void> => {
    adding.value = true;
    aliasDraft.value = "";
    await nextTick();
    aliasBox.value?.querySelector("input")?.focus();
};
const commitAlias = (): void => {
    if (!adding.value) return;
    const alias = aliasDraft.value.trim();
    adding.value = false;
    if (alias !== "" && !props.aliases.includes(alias)) emit("aliases", {add: [alias]});
};
const cancelAlias = (): void => {
    adding.value = false;
};

/**
 * 量两个尺寸：轻轨吸顶时的高度、滚动区看得到的高度，写成根上的 CSS 变量，给贴着正文定位的浮层用（`passageReference`）；没有轻轨时
 * 高度是 0。滚动区是最近的会纵向滚动的上级（编辑区的页面容器），本组件只量它、不改它。
 */
const root = ref<HTMLElement | null>(null);
const strip = ref<HTMLElement | null>(null);
const sticky = shallowRef({top: 0, viewport: 0});
let scroller: HTMLElement | null = null;
let sizes: ResizeObserver | null = null;
const measure = (): void => {
    const top = strip.value?.offsetHeight ?? 0;
    const viewport = scroller?.clientHeight ?? 0;
    if (top !== sticky.value.top || viewport !== sticky.value.viewport) sticky.value = {top, viewport};
};
const scrollParent = (from: HTMLElement): HTMLElement | null => {
    for (let element = from.parentElement; element !== null; element = element.parentElement) {
        const overflow = getComputedStyle(element).overflowY;
        if (overflow === "auto" || overflow === "scroll") return element;
    }
    return null;
};
onMounted(() => {
    if (root.value === null || typeof ResizeObserver === "undefined") return;
    scroller = scrollParent(root.value);
    sizes = new ResizeObserver(measure);
    if (scroller !== null) sizes.observe(scroller);
    measure();
    if (strip.value !== null) sizes.observe(strip.value);
});
// 轻轨只在读到条目以后、不在对比时才有：出现、换掉时改量新的那个。
watch(strip, (now, before) => {
    if (before !== null) sizes?.unobserve(before);
    if (now !== null) sizes?.observe(now);
    measure();
}, {flush: "post"});
onBeforeUnmount(() => sizes?.disconnect());
const stickyStyle = computed(() => ({"--entry-page-sticky-top": `${String(sticky.value.top)}px`, ...(sticky.value.viewport > 0 ? {"--entry-page-viewport": `${String(sticky.value.viewport)}px`} : {})}));
/** 内容面板现在是哪一份：换了就过渡一次。 */
const panelKey = computed(() => (props.comparing ? "compare" : props.tab));
/** 画得出页头：与模板里 `v-else` 那一支同一判断。 */
const headed = computed(() => !["loading", "failed", "missing", "deleted"].includes(props.status));

const text = useCanonText();
// 同一窗口里可能挂着几个条目页（拆分以后），id 要各不相同。
const PANEL_ID = `canon-entry-panel-${useId()}`;
const tabId = (value: string): string => `${PANEL_ID}-tab-${value}`;

/**
 * 换分页的过渡（输出 9）：旧内容淡出，新内容从切换方向那一边横着挪进来 12 像素并淡入，不补间高度。往后切（列表里靠后的一页）从右边进来，
 * 往前切从左边。时长取令牌；减弱动效时不挪，只淡入淡出（下面的媒体块）。方向在换内容之前定（`flush: "pre"`）。
 */
const tabShift = shallowRef({x: 0, y: 0});
watch([() => props.tab, () => props.comparing], ([now, comparing], [before, compared]) => {
    // 进、出对比不是在分页之间移动：从下面升上来，不带左右方向。
    if (comparing !== compared) {
        tabShift.value = {x: 0, y: comparing ? 12 : -12};
        return;
    }
    const order = props.tabs.map((item) => item.value);
    const distance = 12 * Math.sign(order.indexOf(now) - order.indexOf(before));
    tabShift.value = {x: distance, y: 0};
}, {flush: "pre"});
const panelStyle = computed(() => ({"--entry-page-tab-x": `${String(tabShift.value.x)}px`, "--entry-page-tab-y": `${String(tabShift.value.y)}px`}));
/**
 * 新内容进来之前（旧的已经淡出、还没画新的）：滚过了分页条的，让新的一页从吸顶的轻轨下沿开始，不从半中间开始（输出 9）。
 * 这里一读位置，浏览器就按空着的分页排一次版：页面变矮，滚动位置先被夹回，现在的版式（分页内容之后没有别的东西）多半已经回到
 * 轻轨下沿；夹不回来的（分页后面还有内容、页面仍比视口高）由下面再滚。没滚过的不动。这时画面上没有内容，跳一下看不出来。
 */
const alignPanel = (): void => {
    const panel = document.getElementById(PANEL_ID);
    if (scroller === null || panel === null) return;
    const gap = panel.getBoundingClientRect().top - (scroller.getBoundingClientRect().top + sticky.value.top);
    if (gap < 0) scroller.scrollTop += gap;
};
</script>

<template>
    <article ref="root" class="entry-page canon-sheet-tone min-h-full" :style="stickyStyle" data-entry-page>
        <!-- 有页头时状态槽在页头里（跟着吸顶）；没有页头的几种状态单独占顶上一行。 -->
        <WorldStatus v-if="!headed" class="px-8" :disconnected="props.disconnected" :read-only="props.readOnly" @retry="emit('retry')" />
        <p v-if="props.status === 'loading'" class="px-8 py-6 text-[length:var(--text-sm)] text-[var(--text-muted)]" role="status" aria-busy="true">{{ text("entries.loading") }}</p>
        <p v-else-if="props.status === 'failed'" class="px-8 py-6 text-[length:var(--text-sm)] text-[var(--status-danger)]" role="alert">{{ text("world.failed") }}</p>
        <p v-else-if="props.status === 'missing'" class="px-8 py-6 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text("entry.missing") }}</p>
        <div v-else-if="props.status === 'deleted'" class="mx-auto max-w-[760px] px-8 py-6">
            <h1 class="text-[length:var(--text-xl)] font-semibold text-[var(--text-secondary)]">{{ props.name }}</h1>
            <p class="mt-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text("entry.deleted") }}</p>
            <Button variant="primary" v-if="props.editable" class="mt-3" size="sm" :disabled="blockedReason !== undefined" :title="blockedReason" data-entry-restore @click="emit('restore')">{{ text("entry.restore") }}</Button>
            <slot name="deleted" />
        </div>
        <template v-else>
            <!-- 页头跟着内容滚走，只有轻轨吸顶：页头高，吸顶会占掉小半个视口。WorldStatus 自身常驻 28px 固定高度，不再叠 pt-4 造成 44px 空带。 -->
            <header class="entry-page__column mx-auto">
                <WorldStatus :disconnected="props.disconnected" :read-only="props.readOnly" @retry="emit('retry')" />
                <div class="entry-head">
                    <div class="entry-head__grid" :class="props.cells.length === 0 ? 'entry-head__grid--bare' : ''">
                        <Bookplate class="entry-head__plate" :name="props.name" :kind="props.kind" :portrait="props.portrait" :action="props.plateAction" :reason="blockedReason ?? ''" @pick="emit('open-look')" />
                        <div class="entry-head__who">
                            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <!-- 名字、简介本身就是按钮：点了在原处出浮层改（输出 38）。浅底用负外边距，悬停与聚焦不挪字；铅笔一直占位、只换透明度。
                                     最大宽度要补上负外边距吃掉的 12 像素：h1 按按钮的外边距盒定宽，只写 max-w-full 时按钮比自己的内容窄 12 像素，名字一字一行。 -->
                                <h1 class="entry-head__name">
                                    <button
                                        v-if="props.editable"
                                        type="button"
                                        class="entry-editable -mx-1.5 inline-flex max-w-[calc(100%_+_0.75rem)] items-center gap-1.5 px-1.5 text-left"
                                        :disabled="blockedReason !== undefined"
                                        :title="blockedReason"
                                        :aria-label="`${text('entry.editName')}：${props.name}`"
                                        data-edit="entry.name"
                                        @click="(event: MouseEvent) => emit('edit-name', event.currentTarget as HTMLElement)"
                                    >
                                        <span class="min-w-0 break-words">{{ props.name }}</span><span class="entry-editable__pencil i-lucide-pencil size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                    </button>
                                    <template v-else>{{ props.name }}</template>
                                </h1>
                                <!-- 种类写成一枚朱印，出场跟在后面；种类的标题只给读屏。 -->
                                <dl class="entry-head__facts" data-entry-facts>
                                    <dt class="sr-only">{{ text("entry.kindLabel") }}</dt>
                                    <dd>
                                        <button v-if="props.editable" type="button" class="entry-head__stamp nb-ui-focus-ring" :data-none="props.kind === '' ? '' : undefined" :disabled="blockedReason !== undefined" :title="blockedReason ?? text('properties.menu')" data-entry-fact="kind" @click="emit('properties', 'kind')">{{ props.kind === "" ? text("entry.kindNone") : props.kind }}</button>
                                        <span v-else class="entry-head__stamp" :data-none="props.kind === '' ? '' : undefined">{{ props.kind === "" ? text("entry.kindNone") : props.kind }}</span>
                                    </dd>
                                    <dt>{{ text("entry.appearsLabel") }}</dt>
                                    <dd>
                                        <button v-if="props.editable" type="button" class="entry-editable entry-head__fact" :class="props.appearsLost ? 'text-[var(--status-danger)]' : ''" :disabled="blockedReason !== undefined" :title="blockedReason ?? text('properties.menu')" data-entry-fact="appears" @click="emit('properties', 'appears')">{{ props.appears }}</button>
                                        <span v-else :class="props.appearsLost ? 'text-[var(--status-danger)]' : ''">{{ props.appears }}</span>
                                    </dd>
                                </dl>
                                <span v-if="props.sameAs !== null" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                    {{ text("entry.sameAs") }}<button type="button" class="text-[var(--accent-text)] underline decoration-[var(--border-accent)] underline-offset-2 hover:decoration-[var(--accent-text)]" @click="emit('open-entry', props.sameAs.id)">{{ props.sameAs.name }}</button>
                                </span>
                            </div>
                            <ul v-if="props.aliases.length > 0 || props.editable" class="m-0 flex min-w-0 list-none flex-wrap items-center gap-1.5 p-0" :aria-label="text('entry.aliases')" data-entry-aliases>
                                <li v-for="alias in props.aliases" :key="alias" class="flex h-6 items-center gap-0.5 rounded-[var(--radius-tag)] bg-[var(--bg-subtle)] text-[length:var(--text-xs)] text-[var(--text-secondary)]" :class="props.editable ? 'pl-2 pr-0.5' : 'px-2'">
                                    {{ alias }}
                                    <IconButton v-if="props.editable" size="xs" icon-class="i-lucide-x" :disabled="blockedReason !== undefined || props.busy" :aria-label="text('entry.removeAlias', {alias})" :title="blockedReason ?? text('entry.removeAlias', {alias})" @click="emit('aliases', {remove: [alias]})" />
                                </li>
                                <li v-if="props.editable" ref="aliasBox">
                                    <Input v-if="adding" v-model="aliasDraft" size="sm" class="w-32" :aria-label="text('entry.newAlias')" :placeholder="text('entry.newAlias')" @keydown.enter.prevent="commitAlias()" @keydown.escape.prevent="cancelAlias()" @blur="commitAlias()" />
                                    <Button v-else :class="props.aliases.length === 0 ? '-ml-2' : ''" size="sm" variant="ghost" :disabled="blockedReason !== undefined || props.busy" :title="blockedReason" @click="startAlias()"><span class="i-lucide-plus size-3.5" aria-hidden="true" />{{ text("entry.addAlias") }}</Button>
                                </li>
                            </ul>
                        </div>
                        <!-- 时间：胶囊写这一页是哪一刻的，管的是下面所有的值（输出 7）。没得选时不出（只有“最初”、没有计划、只有主线）。 -->
                        <div v-if="showTime || props.canCompare" class="entry-head__time">
                            <TimeCapsule
                                v-if="showTime"
                                v-model:open="timeOpen"
                                :chapters="props.chapters"
                                :position="props.position"
                                :controls="TIME_ID"
                                :changes="props.changeCount"
                                :planned="props.planned"
                                :locked="props.positionLocked"
                                :not-appeared="props.notAppeared"
                                :position-gone="props.positionGone"
                                :line-options="props.lineOptions"
                                :line="props.line"
                                :resolved-line="props.resolvedLine"
                                @update:position="(value: string) => emit('update:position', value)"
                            />
                            <button v-if="props.canCompare" type="button" class="entry-head__compare nb-ui-focus-ring" :aria-pressed="props.comparing" :disabled="props.compareReason !== ''" :title="props.compareReason || undefined" data-compare-toggle @click="emit('update:comparing', !props.comparing)">
                                <span class="i-lucide-arrow-left-right size-3.5" aria-hidden="true" />{{ text("compare.title") }}
                            </button>
                        </div>
                        <div class="entry-head__summary">
                            <button
                                v-if="props.editable"
                                type="button"
                                class="entry-editable -mx-1.5 flex max-w-[calc(100%_+_0.75rem)] items-center gap-1.5 px-1.5 text-left"
                                :title="blockedReason"
                                :class="props.summary === '' ? 'text-[var(--text-muted)]' : ''"
                                :disabled="blockedReason !== undefined"
                                :aria-label="props.summary === '' ? text('entry.addSummary') : `${text('entry.editSummary')}：${props.summary}`"
                                data-edit="entry.summary"
                                @click="(event: MouseEvent) => emit('edit-summary', event.currentTarget as HTMLElement)"
                            >
                                <span class="min-w-0">{{ props.summary === "" ? text("entry.addSummary") : props.summary }}</span><span class="entry-editable__pencil i-lucide-pencil size-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                            </button>
                            <p v-else-if="props.summary !== ''" class="m-0">{{ props.summary }}</p>
                        </div>
                        <TelemetryBand v-if="props.cells.length > 0" class="entry-head__telemetry" :cells="props.cells" :changes="props.cellChanges" :open="props.openPath" @pick="(path: string) => emit('pick', path)" />
                    </div>
                </div>
                <!-- 展开的时光书签带：一直挂着，只收起高度（收着时不可聚焦），展开时已经滚到当前这一章。 -->
                <div v-if="showTime" :id="TIME_ID" class="entry-time" :data-open="timeOpen ? '' : undefined" :inert="!timeOpen" data-entry-time>
                    <div class="entry-time__clip">
                        <div class="entry-time__sheet">
                            <div class="entry-time__tools">
                                <ViewPointPicker position-only :chapters="props.chapters" :position="props.position" :locked="props.positionLocked" @update:position="(value: string) => emit('update:position', value)" />
                                <Select v-if="props.lineOptions.length > 1" size="sm" width="12rem" :aria-label="text('viewPoint.lines')" :options="lineChoices" :model-value="chosenLine" :disabled="props.positionLocked !== ''" data-line-choice @update:model-value="chooseLine" />
                                <Switch v-if="props.canPlan" class="ml-auto" size="sm" label-position="start" label-tone="secondary" :label="text('entry.planned')" :model-value="props.planned" :disabled="props.positionLocked !== ''" data-view-point-plan @update:model-value="(value: boolean) => emit('update:planned', value)" />
                            </div>
                            <slot name="band" />
                        </div>
                    </div>
                </div>
            </header>
            <div v-if="!props.comparing && props.tabs.length > 0" ref="strip" class="entry-page__strip">
                <div class="entry-page__column mx-auto">
                    <EntryRail
                        :tabs="props.tabs"
                        :model-value="props.tab"
                        :tab-id="tabId"
                        :panel-id="PANEL_ID"
                        :can-manage="props.editable"
                        :reason="blockedReason ?? ''"
                        :menu="menuItems"
                        :looks="shownLooks"
                        :look="props.look"
                        @update:model-value="(value: string) => emit('update:tab', value)"
                        @update:look="(value: string) => emit('update:look', value)"
                        @manage="emit('properties', 'modules')"
                        @menu="onMenu"
                        @context="openContext"
                    />
                </div>
            </div>
            <div class="entry-page__column mx-auto py-5">
                <div class="min-w-0" :class="props.wide || props.comparing ? '' : 'entry-page__reading'">
                    <slot name="bar" />
                    <div :id="PANEL_ID" :role="props.comparing ? undefined : 'tabpanel'" :aria-labelledby="props.comparing ? undefined : tabId(props.tab)" :style="panelStyle">
                        <Transition name="entry-page-tab" mode="out-in" @before-enter="alignPanel">
                            <div :key="panelKey" data-tab-content>
                                <slot />
                            </div>
                        </Transition>
                    </div>
                </div>
            </div>
        </template>
        <ContextMenu :open="context !== null" :x="context?.x ?? 0" :y="context?.y ?? 0" :items="contextItems" @update:open="(open: boolean) => open || (context = null)" />
    </article>
</template>

<style scoped>
.entry-page {
    background-color: var(--canon-desk-bg);
}
/* 页头、轻轨与内容同一个版心：净宽 1160，内边距放在列里面，三处左缘对齐。一栏的内容收在阅读活页卡里。 */
.entry-page__column {
    max-width: calc(1160px + 64px);
    padding-inline: 32px;
}
.entry-page__reading {
    max-width: 820px;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    padding: 20px 24px;
}
.entry-page__strip {
    position: sticky;
    z-index: 1;
    top: 0;
    margin-top: 12px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 85%, transparent);
    background: var(--canon-desk-bg);
}
/*
 * 页头的四块（输出 6）：上层左边藏书票与右边身份、时间、简介顶底齐平；下层仪带（有数据时）通栏铺满并与藏书票左缘、动作右缘对齐。
 * 整块是浮在暖宣衬底上的精装封面卡，按页头自己的宽度（容器查询）换排法，跟着编辑区宽度走，不加过渡。
 */
.entry-head {
    container-type: inline-size;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    padding: 18px 22px;
}
.entry-head__grid {
    display: grid;
    align-items: start;
    grid-template-areas:
        "plate who time"
        "plate summary summary"
        "telemetry telemetry telemetry";
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: 6px 20px;
}
.entry-head__grid--bare {
    grid-template-areas:
        "plate who time"
        "plate summary summary";
    grid-template-rows: auto minmax(0, 1fr);
}
.entry-head__plate {
    grid-area: plate;
    width: 100px;
}
.entry-head__who {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 6px;
    grid-area: who;
}
.entry-head__name {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 0.02em;
    line-height: 1.2;
}
.entry-head__facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.entry-head__facts dd {
    min-width: 0;
    margin: 0;
    color: var(--text-secondary);
}
.entry-head__stamp {
    display: inline-flex;
    height: 24px;
    align-items: center;
    margin-right: 4px;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: 6px;
    background: var(--status-danger-bg);
    padding-inline: 8px;
    color: var(--status-danger);
    font-size: 12px;
    font-weight: var(--weight-strong);
    transition: border-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
button.entry-head__stamp:hover:not(:disabled) {
    border-color: var(--status-danger);
}
.entry-head__stamp[data-none] {
    border-color: var(--divider);
    background: transparent;
    color: var(--text-muted);
}
/* 可点区域至少 24 高（开发规范第 5 节第 10 条）。 */
.entry-head__fact {
    display: inline-flex;
    min-height: 24px;
    align-items: center;
    margin-inline: -4px;
    padding-inline: 4px;
    text-align: left;
}
.entry-head__time {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
    margin-top: 1px;
    grid-area: time;
}
.entry-head__compare {
    display: inline-flex;
    height: 32px;
    flex-shrink: 0;
    align-items: center;
    gap: 5px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    padding-inline: 12px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.entry-head__compare:hover:not(:disabled) {
    border-color: var(--border-accent);
    color: var(--text-main);
}
.entry-head__compare[aria-pressed="true"] {
    border-color: var(--border-accent);
    background: var(--accent-bg);
    color: var(--accent-text);
}
.entry-head__compare:disabled {
    cursor: not-allowed;
    opacity: 0.55;
}
/* 简介是引文的语气：楷体，不用斜体。 */
.entry-head__summary {
    min-width: 0;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: 16px;
    grid-area: summary;
    line-height: 1.55;
}
.entry-head__telemetry {
    min-width: 0;
    margin-top: 10px;
    grid-area: telemetry;
}
/* 编辑区不宽：时间放不进身份那一行，另起一行；仪带始终通栏。 */
@container (max-width: 760px) {
    .entry-head__grid {
        grid-template-areas:
            "plate who"
            "plate time"
            "plate summary"
            "telemetry telemetry";
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-rows: auto auto minmax(0, 1fr) auto;
    }
    .entry-head__grid--bare {
        grid-template-areas:
            "plate who"
            "plate time"
            "plate summary";
        grid-template-rows: auto auto minmax(0, 1fr);
    }
    .entry-head__time {
        margin-top: 0;
    }
}
/* 手机宽：藏书票缩小、只陪着身份，时间、简介、仪带各占满一行；收紧左右内边距使 390px 窄屏时光胶囊章名与数值单位不折断。 */
@container (max-width: 560px) {
    .entry-head {
        padding: 12px 10px;
    }
    .entry-head__grid,
    .entry-head__grid--bare {
        grid-template-areas:
            "plate who"
            "time time"
            "summary summary"
            "telemetry telemetry";
        grid-template-rows: none;
        gap: 10px 12px;
    }
    .entry-head__plate {
        width: 76px;
    }
    .entry-head__time {
        gap: 6px;
    }
    .entry-head__compare {
        height: 30px;
        padding-inline: 8px;
        font-size: var(--text-xs);
    }
}
/* 展开的时光书签带：收起时高度为 0，展开把下面的内容平滑推开。 */
.entry-time {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition: grid-template-rows var(--motion-layout) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}
.entry-time[data-open] {
    grid-template-rows: 1fr;
    opacity: 1;
}
.entry-time__clip {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}
.entry-time__sheet {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 12px;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    padding: 12px 16px;
}
.entry-time__tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
}
/* 换分页（输出 9）：退场只淡出，进场从切换方向那一边挪进来并淡入；减弱动效时只淡入淡出、不挪（Vue 的 Transition 仍隔两帧才换上，同 nb-ui-switch）。 */
.entry-page-tab-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}
.entry-page-tab-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.entry-page-tab-leave-to {
    opacity: 0;
}
.entry-page-tab-enter-from {
    opacity: 0;
    transform: translate(var(--entry-page-tab-x, 0px), var(--entry-page-tab-y, 0px));
}
@media (prefers-reduced-motion: reduce) {
    .entry-page-tab-enter-from {
        transform: none;
    }
    .entry-time {
        transition-property: opacity;
    }
}
@media (max-width: 480px) {
    .entry-page__column {
        padding-inline: 10px;
    }
    .entry-page__reading {
        padding: 14px 12px;
    }
}
.entry-editable {
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.entry-editable:hover:not(:disabled),
.entry-editable:focus-visible {
    background: var(--bg-hover);
}
.entry-editable__pencil {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.entry-editable:hover:not(:disabled) .entry-editable__pencil,
.entry-editable:focus-visible .entry-editable__pencil {
    opacity: 1;
}
</style>
