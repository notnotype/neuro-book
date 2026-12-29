<script setup lang="ts">
/** 时间轴标签（同名 .md，docs/specs/plot/timeline-worldlines-ui.md）：工具条、画布或一天的钟点、右栏、底下的世界线轨，加历法与分叉两处编辑。 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {SplitterGestureState} from "@notnotype/nb-layout";
import {Splitter} from "@notnotype/nb-layout/vue";
import type {SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CalendarDraftSlot, CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../../author";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useHubActive} from "../../hub-pane";
import type {TimelinePageState} from "../../pages";
import {usePlotText} from "../../text";
import {useTimelineDesk} from "../../timeline/desk";
import type {TimelineAsk, TimelineJumps} from "../../timeline/jumps";
import ReadFailure from "../ReadFailure.vue";
import ForkWindow from "./ForkWindow.vue";
import TimelineCanvas from "./TimelineCanvas.vue";
import TimelineDay from "./TimelineDay.vue";
import TimelineLedger from "./TimelineLedger.vue";
import TimelineSide from "./TimelineSide.vue";
import TimelineToolbar from "./TimelineToolbar.vue";
import WorldlineRail from "./WorldlineRail.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    state: TimelinePageState;
    jumps: TimelineJumps;
    /** 最近开着的正文的地址。 */
    activeDocument?: Readonly<Ref<string>>;
    /** 命令要它定位到一拍或展开世界线；做完就清掉。 */
    ask?: ShallowRef<TimelineAsk | null>;
    /** 在因果景里：顶上左边让给页签多少像素。单独成页时不给。 */
    lead?: number;
    /** 没存的历法草稿，窗口里只有一份：标签切走、关掉以后再打开都接着它改。 */
    calendar?: CalendarDraftSlot;
}>();

const text = usePlotText();
const port = useText();
const active = useHubActive("timeline");
const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    return props.reads.connection.value === "online" ? null : text("time.offline");
});
const desk = useTimelineDesk({reads: props.reads, client: props.client, store: props.beatsStore, state: props.state, text, activeDocument: props.activeDocument, readonlyReason, calendar: props.calendar, active});

watch(() => props.reads.connection.value, (connection) => {
    if (connection !== "no-project" && props.beatsStore.snapshot.value === null) void props.beatsStore.ensureLoaded();
}, {immediate: true});

/* ---------- 宽度 ---------- */
const root = useTemplateRef<HTMLElement>("root");
const width = ref(1000);
const height = ref(720);
let observer: ResizeObserver | null = null;
onMounted(() => {
    const element = root.value!;
    const measureRoot = (): void => {
        if (element.clientWidth > 0) width.value = element.clientWidth;
        if (element.clientHeight > 0) height.value = element.clientHeight;
    };
    measureRoot();
    observer = new ResizeObserver(measureRoot);
    observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());
const narrow = computed(() => width.value < 760);
/** 页签占掉一截以后工具条够不够宽，单独算：右栏放哪只看整页。 */
const tight = computed(() => width.value - (props.lead ?? 12) < 748);
/** 作者没动过时，宽的开着、窄的收着；窄的时候右栏在下面。 */
const sideOpen = computed({get: () => props.state.sideOpen ?? !narrow.value, set: (open) => (props.state.sideOpen = open)});
const panels = computed<SplitterPanelConfig[]>(() => {
    const minMain = narrow.value ? 180 : 320;
    const minSide = narrow.value ? 180 : 260;
    const maxSide = narrow.value ? 520 : 460;
    const savedSide = narrow.value ? (props.state.sideHeight ?? 300) : (props.state.sideWidth ?? 320);
    const sideDefault = Math.min(maxSide, Math.max(minSide, savedSide));
    const extent = narrow.value ? height.value : width.value;
    return [
        {id: "main", label: text("time.canvas"), sizing: "weight", minSizePx: minMain, defaultSizePx: Math.max(minMain, extent - sideDefault)},
        {id: "side", label: text("time.side.label"), sizing: "fixed", minSizePx: minSide, maxSizePx: maxSide, defaultSizePx: sideDefault, collapse: {collapsed: !sideOpen.value, collapsedSize: 0}},
    ];
});
const onSplitEnd = (event: SplitterGestureState): void => {
    if ("side" in event.collapsed) sideOpen.value = !event.collapsed.side;
    const nextSide = event.sizesPx[1];
    if (event.collapsed.side !== true && sideOpen.value && nextSide !== undefined && nextSide > 0) {
        if (narrow.value) props.state.sideHeight = Math.round(nextSide);
        else props.state.sideWidth = Math.round(nextSide);
    }
};

/* ---------- 命令带来的 ---------- */
watch([() => props.ask?.value, () => desk.frame.value === null], ([asked, waiting]) => {
    if (asked == null || waiting) return;
    props.ask!.value = null;
    if (asked.rail === true) props.state.railOpen = true;
    if (asked.fork !== undefined) desk.fork.value = asked.fork;
    if (asked.beat === undefined) return;
    if (desk.frame.value!.model.byId.has(asked.beat)) desk.select(asked.beat, {reveal: true});
    else props.beatsStore.showNotice(text("time.beatMissing"), {tone: "warn"});
}, {immediate: true});

/* ---------- 历法 ---------- */
const Editor = props.reads.CalendarEditor;
const calendarOpen = computed(() => desk.calendarOpen.value && Editor !== undefined);
// 要离开、草稿还没存：把编辑器翻出来，问由它自己问
watch(() => props.calendar?.asking === true, (asked) => {
    if (asked) desk.calendarOpen.value = true;
});
const onSaved = (undo: () => Promise<string | null>): void => {
    desk.calendarOpen.value = false;
    props.beatsStore.showNotice(text("time.calendar.saved"), {action: {label: text("time.calendar.undo"), run: () => void undo().then((failed) => props.beatsStore.showNotice(failed ?? text("time.calendar.undone"), {tone: failed === null ? "info" : "warn"}))}});
};

const many = computed(() => desk.lines.value.length > 0);
const notice = computed(() => props.beatsStore.notice.value);
</script>

<template>
    <div ref="root" class="tlp" :class="{'is-narrow': narrow}" data-plot-page="timeline">
        <p v-if="reads.connection.value === 'no-project'" class="tlp-center">{{ text("page.unbound") }}</p>
        <div v-else-if="desk.frame.value === null && desk.failure.value !== null" class="tlp-center"><ReadFailure :failure="desk.failure.value" @retry="desk.retry()" /></div>
        <p v-else-if="desk.frame.value === null" class="tlp-center" role="status" aria-busy="true">{{ text("page.loading") }}</p>
        <component :is="Editor" v-else-if="calendarOpen" :blocked="readonlyReason" :lead="lead" :keep="calendar ?? null" :back="text('editorPages.timeline.title')" @close="desk.calendarOpen.value = false" @saved="onSaved" />
        <template v-else>
            <TimelineToolbar :desk="desk" :narrow="tight" :side-below="narrow" :lead="lead" :side-open="sideOpen" @update:side-open="(open: boolean) => (sideOpen = open)" />
            <p v-if="readonlyReason !== null" class="tlp-strip" role="status" data-tl-readonly><span class="i-lucide-lock" aria-hidden="true" />{{ readonlyReason }}</p>
            <Transition name="nb-ui-expand">
                <div v-if="desk.openChapter.value !== null" class="nb-ui-expand">
                    <div class="tlp-strip" role="status" data-tl-chapter-line>
                        <span class="i-lucide-book-open" aria-hidden="true" />
                        <span class="tlp-strip-text">{{ text("time.openChapter.on", {index: desk.openChapter.value.index, line: desk.lineName(desk.openChapter.value.line)}) }}</span>
                        <Button size="xs" variant="ghost" data-tl-chapter-switch @click="desk.setLine(desk.openChapter.value!.line)">{{ text("time.openChapter.switch") }}</Button>
                        <Button size="xs" variant="ghost" :disabled="readonlyReason !== null" data-tl-chapter-set @click="desk.setChapterLine(desk.openChapter.value!.id, desk.line.value)">{{ text("time.openChapter.set") }}</Button>
                    </div>
                </div>
            </Transition>
            <Splitter class="tlp-split" :direction="narrow ? 'vertical' : 'horizontal'" :panels="panels" :sash-sizes="[1]" @gesture-end="onSplitEnd">
                <template #panel-main>
                    <div class="tlp-main" :aria-busy="desk.rereading.value">
                        <TimelineLedger v-if="desk.problem.value !== null" :desk="desk" />
                        <TimelineDay v-else-if="desk.scale.value === 'hour'" :desk="desk" :narrow="narrow" />
                        <TimelineCanvas v-else :desk="desk" :narrow="narrow" />
                    </div>
                </template>
                <template #panel-side><TimelineSide :desk="desk" :jumps="jumps" /></template>
            </Splitter>
            <WorldlineRail v-if="many" :desk="desk" :narrow="narrow" />
            <div v-if="desk.failure.value !== null" class="tlp-failure"><ReadFailure :failure="desk.failure.value" @retry="desk.retry()" /></div>
        </template>
        <Transition name="tlp-notice">
            <div v-if="notice !== null && !calendarOpen" class="tlp-notice" role="status" :data-tone="notice.tone" data-tl-notice>
                <span>{{ notice.text }}</span>
                <Button v-if="notice.action !== undefined" size="xs" variant="ghost" @click="notice.action.run()">{{ notice.action.label }}</Button>
            </div>
        </Transition>
        <ForkWindow v-if="desk.frame.value !== null" :desk="desk" />
    </div>
</template>

<style scoped>
.tlp {
    --tl-ink: color-mix(in srgb, var(--accent-main) 62%, var(--text-main));
    --tl-paper: var(--bg-panel);
    --tl-line: var(--border-color);
    --tl-hatch: repeating-linear-gradient(135deg, color-mix(in srgb, var(--accent-main) 34%, transparent) 0 1px, transparent 1px 5px);
    --tl-hatch-ink: repeating-linear-gradient(135deg, color-mix(in srgb, var(--accent-main) 58%, transparent) 0 1.5px, transparent 1.5px 5px);
    --tl-back: var(--accent-text);

    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--tl-paper);
    color: var(--text-main);
    container: timeline / inline-size;
}

.tlp-center {
    display: grid;
    flex: 1 1 0;
    place-content: center;
    margin: 0;
    padding: 32px;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.tlp-strip {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
    min-height: 32px;
    margin: 0;
    padding: 2px 12px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.tlp-strip > [class^="i-lucide"] {
    flex: none;
    width: 14px;
    height: 14px;
}

.tlp-strip-text {
    min-width: 0;
    overflow-wrap: anywhere;
}

.tlp-split {
    flex: 1 1 0;
    min-height: 0;
}

.tlp-main {
    height: 100%;
    min-width: 0;
    min-height: 0;
}

.tlp-failure {
    flex: none;
    padding: 4px 8px;
}

.tlp-notice {
    position: absolute;
    inset-block-end: 16px;
    inset-inline: 16px;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    max-width: calc(100% - 32px);
    min-height: 32px;
    margin-inline: auto;
    padding: 4px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: var(--shadow-panel);
    font-size: var(--text-sm);
}

.tlp-notice[data-tone="warn"] {
    color: var(--status-warning);
}

.tlp-notice-enter-active,
.tlp-notice-leave-active {
    transition: opacity var(--motion-fast);
}

.tlp-notice-enter-from,
.tlp-notice-leave-to {
    opacity: 0;
}
</style>
