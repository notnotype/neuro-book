<script setup lang="ts">
import {Button, IconButton, SegmentedControl, Textarea, Tooltip, type SegmentedControlOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {MAX_ANNOTATION_NOTE_LENGTH, type AnswerAnnotation, type PercentBox} from "../../core/annotations.js";
import {layoutMarkLabels, type PlacedLabel} from "../bridge/marks-layout.js";
import {activeQuestionsInOrder, evaluateAnswerDraft, ownFlag, ownString, type AnswerDraft} from "../host/answers.js";
import type {UploadJob} from "../host/answer-uploads.js";
import {useBackLayer} from "../host/back-layers.js";
import type {BridgeAnnotationInput, LightboxImageItem, LightboxMark} from "../bridge/protocol.js";
import {readLightboxCompareMode, writeLightboxCompareMode, type LightboxCompareMode} from "../host/prefs.js";
import {useTopbarTooltips} from "../host/topbar-tooltips.js";
import type {QuestionState} from "../host/types.js";
import LightboxBottomBar from "./LightboxBottomBar.vue";

/**
 * 评审画布的全窗图片放大预览层（t27 阶段 4、t29 第 2 批）：
 * - 滚轮与触屏双指缩放（1x..6x）、拖拽平移、放大态双击复原适应窗口、左右键翻页、Esc 与返回键逐层关闭；
 * - 同步渲染并缩放 Agent 标注（实时自动避让，被迫压字时半透明、悬停变实）与用户草稿标注，放大时可直接回复或框选；
 * - 缺省“单图”铺满窗口，`data-nbdev-compare` 两张对比图可一键切“并排”“叠图”并记住上次选择。
 * 契约见同名 .md。
 */

type CompareMode = LightboxCompareMode;

type ComposerState =
    | {kind: "mark"; item: LightboxImageItem; mark: LightboxMark; existing: AnswerAnnotation | null}
    | {kind: "new"; item: LightboxImageItem; box: PercentBox}
    | {kind: "edit"; item: LightboxImageItem; annotation: AnswerAnnotation};

const props = withDefaults(defineProps<{
    open: boolean;
    gallery: readonly LightboxImageItem[];
    draftAnnotations: readonly AnswerAnnotation[];
    canAnnotate: boolean;
    questions?: readonly QuestionState[];
    draft?: AnswerDraft | null;
    uploads?: readonly UploadJob[];
    answerDisabledReason?: string | null;
}>(), {
    questions: () => [],
    draft: null,
    uploads: () => [],
    answerDisabledReason: null,
});

const activeIndex = defineModel<number>("activeIndex", {default: 0});

const emit = defineEmits<{
    close: [];
    "add-annotation": [annotation: BridgeAnnotationInput];
    "update-annotation": [id: string, note: string];
    "remove-annotation": [id: string];
    "pick-option": [questionId: string, value: unknown];
    "update-comment": [questionId: string, text: string];
    "cancel-edit": [questionId: string];
    attach: [questionId: string, files: File[], plannedSeqs?: Array<number | null>];
    "remove-attachment": [key: string];
    "dismiss-upload": [key: string];
}>();

const rootEl = ref<HTMLElement | null>(null);
const lbTopbarEl = ref<HTMLElement | null>(null);
const lbTooltips = useTopbarTooltips(lbTopbarEl);
const stageHostEl = ref<HTMLElement | null>(null);
const composerInputWrap = ref<HTMLElement | null>(null);
const bottomBarRef = ref<InstanceType<typeof LightboxBottomBar> | null>(null);

const scale = ref(1);
const panX = ref(0);
const panY = ref(0);
const splitPct = ref(50);
const compareMode = ref<CompareMode>(readLightboxCompareMode());
const marksVisible = ref(true);
const activeMarkIdx = ref(0);
const annotateMode = ref(false);
const composer = ref<ComposerState | null>(null);
const composerNote = ref("");
const viewportSize = ref({w: 1200, h: 760});
const loadedSizes = ref<Record<string, {w: number; h: number}>>({});

// 拖拽状态（平移、叠图分割线、框选标注）
const panning = ref<{startX: number; startY: number; originX: number; originY: number} | null>(null);
const draggingSplit = ref<{rect: DOMRect} | null>(null);
const drawing = ref<{item: LightboxImageItem; rect: DOMRect; startX: number; startY: number; curX: number; curY: number} | null>(null);

const MIN_SCALE = 1;
const MAX_SCALE = 6;

const activeItem = computed<LightboxImageItem | null>(() => props.gallery[activeIndex.value] ?? null);

const comparePair = computed<{left: LightboxImageItem; right: LightboxImageItem} | null>(() => {
    const cur = activeItem.value;
    if (!cur || cur.comparePartnerIndex === null) return null;
    const partner = props.gallery[cur.comparePartnerIndex];
    if (!partner) return null;
    return cur.compareRole === "right" ? {left: partner, right: cur} : {left: cur, right: partner};
});

const effectiveMode = computed<CompareMode>(() => (comparePair.value ? compareMode.value : "single"));

const activeQuestions = computed(() => activeQuestionsInOrder(props.questions));
const activeQuestionEntry = computed<{state: QuestionState; index: number} | null>(() => {
    const qid = activeItem.value?.questionId;
    if (!qid) return null;
    const idx = activeQuestions.value.findIndex((entry) => entry.question.id === qid);
    if (idx < 0) return null;
    return {state: activeQuestions.value[idx]!, index: idx + 1};
});

const activeQuestionProblem = computed<string | null>(() => {
    const entry = activeQuestionEntry.value;
    if (!entry || !props.draft) return null;
    const evaluation = evaluateAnswerDraft(props.questions, props.draft, false);
    return ownString(evaluation.problems, entry.state.question.id) || null;
});

const activeQuestionCanCancelEdit = computed<boolean>(() => {
    const entry = activeQuestionEntry.value;
    if (!entry || !props.draft) return false;
    return entry.state.state === "answered" && ownFlag(props.draft.editing, entry.state.question.id);
});

const activeSingleMarks = computed<LightboxMark[]>(() => {
    if (effectiveMode.value !== "single" || !marksVisible.value || !activeItem.value) return [];
    return visibleMarksOf(activeItem.value);
});

const hasAnyMarks = computed(() => {
    const cur = activeItem.value;
    if (!cur) return false;
    if (comparePair.value && effectiveMode.value !== "single") {
        return visibleMarksOf(comparePair.value.left).length > 0 || visibleMarksOf(comparePair.value.right).length > 0;
    }
    return visibleMarksOf(cur).length > 0;
});

const hasBottomBar = computed(() => !annotateMode.value && !composer.value && (activeQuestionEntry.value !== null || activeSingleMarks.value.length > 0));
const bottomDockReservePx = ref(0);
const stageBottomReserve = computed(() => (hasBottomBar.value ? Math.max(62, bottomDockReservePx.value) : 0));

watch(hasBottomBar, (visible) => {
    if (!visible) bottomDockReservePx.value = 0;
});

const focusedMarkId = computed<string | null>(() => {
    const list = activeSingleMarks.value;
    if (list.length === 0) return null;
    const clamped = Math.min(list.length - 1, Math.max(0, activeMarkIdx.value));
    return list[clamped]?.markId ?? null;
});

function syncInitialMarkIndex(): void {
    const cur = activeItem.value;
    if (!cur) {
        activeMarkIdx.value = 0;
        return;
    }
    const list = visibleMarksOf(cur);
    if (cur.initialMarkId) {
        const found = list.findIndex((m) => m.markId === cur.initialMarkId);
        if (found >= 0) {
            activeMarkIdx.value = found;
            return;
        }
    }
    activeMarkIdx.value = 0;
}

function stepActiveMark(delta: -1 | 1): void {
    const total = activeSingleMarks.value.length;
    if (total <= 1) return;
    activeMarkIdx.value = (activeMarkIdx.value + delta + total) % total;
}

const compareOptions: SegmentedControlOption[] = [
    {value: "single", label: "单图", iconClass: "i-lucide-image", title: "单图铺满查看"},
    {value: "side", label: "并排", iconClass: "i-lucide-columns-2", title: "并排同步对比"},
    {value: "overlay", label: "叠图", iconClass: "i-lucide-sliders-horizontal", title: "叠图拖动分割线对比"},
];

function selectCompareMode(val: unknown): void {
    if (val !== "single" && val !== "side" && val !== "overlay") return;
    compareMode.value = val;
    writeLightboxCompareMode(val);
}

function resetTransform(): void {
    scale.value = 1;
    panX.value = 0;
    panY.value = 0;
}

watch(() => props.open, (isOpen) => {
    if (!isOpen) {
        annotateMode.value = false;
        composer.value = null;
        composerNote.value = "";
        resetGestureStates();
        clearSuppressClick();
        return;
    }
    resetTransform();
    resetGestureStates();
    clearSuppressClick();
    splitPct.value = 50;
    marksVisible.value = true;
    annotateMode.value = false;
    composer.value = null;
    compareMode.value = readLightboxCompareMode();
    syncInitialMarkIndex();
    void nextTick(() => {
        measureViewport();
        rootEl.value?.focus({preventScroll: true});
    });
});

// 放大层里还能再盖两层，返回键与 Esc 按同样的顺序一层层关；放大层自己由宿主登记。
useBackLayer(() => props.open && annotateMode.value, () => (annotateMode.value = false));
useBackLayer(() => props.open && composer.value !== null, () => closeComposer());

watch(activeIndex, () => {
    resetTransform();
    resetGestureStates();
    composer.value = null;
    syncInitialMarkIndex();
});

watch(compareMode, () => {
    resetTransform();
    resetGestureStates();
    composer.value = null;
});

watch(composer, (val) => {
    if (val) {
        void nextTick(() => composerInputWrap.value?.querySelector("textarea")?.focus());
    }
});

function measureViewport(): void {
    const el = stageHostEl.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
        viewportSize.value = {w: rect.width, h: rect.height};
    }
}

let resizeObserver: ResizeObserver | null = null;
onMounted(() => {
    window.addEventListener("keydown", onWindowKeydown, true);
    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("resize", measureViewport);
    if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(measureViewport);
        if (stageHostEl.value) resizeObserver.observe(stageHostEl.value);
    }
});
onBeforeUnmount(() => {
    window.removeEventListener("keydown", onWindowKeydown, true);
    window.removeEventListener("pointermove", onWindowPointerMove);
    window.removeEventListener("pointerup", onWindowPointerUp);
    window.removeEventListener("pointercancel", onWindowPointerCancel);
    window.removeEventListener("blur", onWindowBlur);
    window.removeEventListener("resize", measureViewport);
    clearSuppressClick();
    resizeObserver?.disconnect();
});

watch(stageHostEl, (el, prev) => {
    if (prev) resizeObserver?.unobserve(prev);
    if (el) {
        resizeObserver?.observe(el);
        measureViewport();
    }
});

function onImageLoad(item: LightboxImageItem, event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    loadedSizes.value = {...loadedSizes.value, [item.src]: {w: img.naturalWidth, h: img.naturalHeight}};
}

function naturalDims(item: LightboxImageItem): {w: number; h: number} {
    const loaded = loadedSizes.value[item.src];
    if (loaded) return loaded;
    return {w: item.naturalWidth || 1200, h: item.naturalHeight || 750};
}

/** 计算给定图片在当前窗格里 `scale=1` 时的适配尺寸（像素），随底部作答条长高实时让出高度。 */
function fitSize(item: LightboxImageItem, paneCount: 1 | 2): {w: number; h: number} {
    const nat = naturalDims(item);
    const padX = paneCount === 2 ? 28 : 16;
    const padY = (paneCount === 2 ? 40 : 16) + stageBottomReserve.value;
    const availW = Math.max(160, (viewportSize.value.w - padX) / paneCount);
    const availH = Math.max(120, viewportSize.value.h - padY);
    const ratio = Math.min(availW / nat.w, availH / nat.h);
    return {
        w: Math.max(80, Math.round(nat.w * ratio)),
        h: Math.max(60, Math.round(nat.h * ratio)),
    };
}

function displaySize(item: LightboxImageItem, paneCount: 1 | 2): {w: number; h: number} {
    const base = fitSize(item, paneCount);
    return {w: Math.round(base.w * scale.value), h: Math.round(base.h * scale.value)};
}

function estimateTextWidth(text: string): number {
    let px = 0;
    for (const ch of text) px += ch.codePointAt(0)! > 0x7f ? 12.2 : 7.0;
    return Math.ceil(px);
}

function visibleMarksOf(item: LightboxImageItem): LightboxMark[] {
    const hidden = new Set(Array.isArray(item.hiddenCategories) ? item.hiddenCategories : []);
    const marks = Array.isArray(item.agentMarks) ? item.agentMarks : [];
    return marks.filter((m) =>
        m !== null
        && typeof m === "object"
        && m.box !== null
        && typeof m.box === "object"
        && Number.isFinite(m.box.x)
        && Number.isFinite(m.box.y)
        && Number.isFinite(m.box.w)
        && Number.isFinite(m.box.h)
        && !hidden.has(m.categoryId),
    );
}

function placedMarksOf(item: LightboxImageItem, paneCount: 1 | 2): {marks: LightboxMark[]; placed: Map<string, PlacedLabel>; w: number; h: number} {
    const {w, h} = displaySize(item, paneCount);
    if (!marksVisible.value) return {marks: [], placed: new Map(), w, h};
    const marks = visibleMarksOf(item);
    const layoutItems = marks.map((m) => {
        const compactWidth = estimateTextWidth(m.key) + 16;
        const fullWidth = compactWidth + 4 + estimateTextWidth(m.label);
        return {
            id: m.markId,
            box: {x: (m.box.x / 100) * w, y: (m.box.y / 100) * h, w: (m.box.w / 100) * w, h: (m.box.h / 100) * h},
            fullWidth,
            compactWidth,
            height: 22,
        };
    });
    const list = layoutMarkLabels(w, h, layoutItems, {hasList: false});
    const placed = new Map<string, PlacedLabel>();
    for (const entry of list) placed.set(entry.id, entry);
    return {marks, placed, w, h};
}

function userBoxesFor(item: LightboxImageItem): AnswerAnnotation[] {
    return props.draftAnnotations.filter(
        (ann) => ann.target.selector === item.selector && ann.target.page === item.page && ann.target.box !== null && ann.target.markId === null,
    );
}

function replyForMark(markId: string): AnswerAnnotation | null {
    return props.draftAnnotations.find((ann) => ann.target.markId === markId) ?? null;
}

function zoomBy(factor: number, clientX?: number, clientY?: number, paneEl?: HTMLElement | null): void {
    const prev = scale.value;
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(prev * factor * 100) / 100));
    if (next === prev) return;
    if (next === 1) {
        resetTransform();
        return;
    }
    if (clientX !== undefined && clientY !== undefined && paneEl) {
        const rect = paneEl.getBoundingClientRect();
        const cx = clientX - (rect.left + rect.width / 2);
        const cy = clientY - (rect.top + rect.height / 2);
        const ratio = next / prev;
        panX.value = Math.round(cx - (cx - panX.value) * ratio);
        panY.value = Math.round(cy - (cy - panY.value) * ratio);
    }
    scale.value = next;
}

function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.18 : 1 / 1.18;
    const pane = (event.currentTarget as HTMLElement | null) ?? stageHostEl.value;
    zoomBy(factor, event.clientX, event.clientY, pane);
}

function onDoubleClick(): void {
    if (annotateMode.value || composer.value) return;
    if (scale.value > 1.05) {
        resetTransform();
    }
}

/**
 * 100% 适配下点一下图或图外空白直接关；放大态仅点图外空白才关，拖动仍是平移。
 * 手势安全边界（B1）：
 * - 双指捏合实时缩放，多指手势期间及结束后的合成 click 一律不误关；
 * - 单指拖出 >5px 后哪怕再拖回原点松手也视为拖拽，不误关；长按与选字不误关；
 * - 正在底栏输入（或展开了“按我说的来”浮层）时，点图先收起输入，再点一次才关图；
 * - pointercancel / window blur 立即清空全部活跃手势态，防止画面粘住。
 */
const INTERACTIVE_LB_SELECTOR = 'button, input, textarea, [role="slider"], [data-lightbox-bottom-bar], [data-lightbox-composer]';
const BLANK_CLICK_SLOP = 5;
const LONG_PRESS_MS = 450;

const activePointers = new Map<number, {x: number; y: number}>();
let pinchState: {
    startDist: number;
    startScale: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
    paneRect: DOMRect;
} | null = null;
let gestureMultiTouch = false;
let suppressNextClick = false;
let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;
let tapPress: {
    pointerId: number;
    x: number;
    y: number;
    isBlank: boolean;
    moved: boolean;
    downAt: number;
    hadSelection: boolean;
    hadFocusedEditor: boolean;
} | null = null;

function clearSuppressClick(): void {
    suppressNextClick = false;
    if (suppressClickTimer !== null) {
        clearTimeout(suppressClickTimer);
        suppressClickTimer = null;
    }
}

function markSuppressClick(): void {
    suppressNextClick = true;
    if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
    suppressClickTimer = setTimeout(() => {
        suppressNextClick = false;
        suppressClickTimer = null;
    }, 350);
}

function resetGestureStates(): void {
    activePointers.clear();
    pinchState = null;
    panning.value = null;
    draggingSplit.value = null;
    drawing.value = null;
    tapPress = null;
    gestureMultiTouch = false;
}

function hasNonEmptySelection(): boolean {
    const sel = window.getSelection?.();
    return Boolean(sel && !sel.isCollapsed && sel.toString().trim() !== "");
}

function pointerIdOf(event: PointerEvent): number {
    return typeof event.pointerId === "number" && Number.isFinite(event.pointerId) ? event.pointerId : 0;
}

const paneCursorClass = computed(() => {
    if (annotateMode.value) return "cursor-crosshair";
    if (panning.value) return "cursor-grabbing";
    return scale.value > 1.05 ? "cursor-grab" : "cursor-zoom-out";
});

function isInsideLightboxControl(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(INTERACTIVE_LB_SELECTOR) !== null;
}

function onPanePointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.pointerType !== "touch" && event.button !== 0) return;
    if (annotateMode.value || composer.value) return;
    if (isInsideLightboxControl(event.target)) return;

    const pid = pointerIdOf(event);
    if (activePointers.size === 0) gestureMultiTouch = false;
    activePointers.set(pid, {x: event.clientX, y: event.clientY});

    if (activePointers.size >= 2) {
        gestureMultiTouch = true;
        tapPress = null;
        panning.value = null;
        markSuppressClick();
        if (activePointers.size === 2) {
            const pts = [...activePointers.values()];
            const p1 = pts[0]!;
            const p2 = pts[1]!;
            const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            const paneEl = (event.currentTarget as HTMLElement | null) ?? stageHostEl.value;
            const paneRect = paneEl?.getBoundingClientRect() ?? new DOMRect(0, 0, viewportSize.value.w, viewportSize.value.h);
            pinchState = {
                startDist: Math.max(10, dist),
                startScale: scale.value,
                startPanX: panX.value,
                startPanY: panY.value,
                startMidX: (p1.x + p2.x) / 2,
                startMidY: (p1.y + p2.y) / 2,
                paneRect,
            };
        }
        event.preventDefault();
        return;
    }

    // 触屏单指交由 CSS touch-action: none 防止滚动，不提前阻断轻点合成 click；鼠标保留 preventDefault 防止原图拖出虚影。
    if (event.pointerType !== "touch") event.preventDefault();

    const isBlank = event.target === event.currentTarget;
    const hadSelection = hasNonEmptySelection();
    const hadFocusedEditor = bottomBarRef.value?.isEditorActive() === true;
    tapPress = {
        pointerId: pid,
        x: event.clientX,
        y: event.clientY,
        isBlank,
        moved: false,
        downAt: Date.now(),
        hadSelection,
        hadFocusedEditor,
    };
    if (scale.value > 1.05) {
        panning.value = {startX: event.clientX, startY: event.clientY, originX: panX.value, originY: panY.value};
    }
}

/** 用 `click` 而不是 `pointerup` 关层：层在 `pointerup` 就没了的话，随后的 `click` 会落到下面的页面上。 */
function onPaneClick(event: MouseEvent): void {
    const press = tapPress;
    tapPress = null;
    if (press) activePointers.delete(press.pointerId);
    if (suppressNextClick || gestureMultiTouch || activePointers.size > 0) return;
    if (!press || annotateMode.value || composer.value) return;
    if (isInsideLightboxControl(event.target)) return;
    if (press.moved) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > BLANK_CLICK_SLOP) return;
    if (Date.now() - press.downAt >= LONG_PRESS_MS) return;
    if (press.hadSelection || hasNonEmptySelection()) {
        window.getSelection?.()?.removeAllRanges();
        return;
    }
    if (press.hadFocusedEditor || bottomBarRef.value?.dismissEditor()) {
        bottomBarRef.value?.dismissEditor();
        return;
    }
    if (press.isBlank || scale.value <= 1.05) emit("close");
}

function onAnnotateLayerPointerDown(event: PointerEvent, item: LightboxImageItem): void {
    if (event.button !== 0 || !annotateMode.value || !props.canAnnotate) return;
    event.preventDefault();
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    drawing.value = {item, rect, startX: event.clientX, startY: event.clientY, curX: event.clientX, curY: event.clientY};
}

function onSplitPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    const container = handle.parentElement;
    if (!container) return;
    draggingSplit.value = {rect: container.getBoundingClientRect()};
    updateSplit(event.clientX, draggingSplit.value.rect);
}

function updateSplit(clientX: number, rect: DOMRect): void {
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    splitPct.value = Math.round(Math.min(98, Math.max(2, pct)) * 10) / 10;
}

function onWindowPointerMove(event: PointerEvent): void {
    if (draggingSplit.value) {
        updateSplit(event.clientX, draggingSplit.value.rect);
        return;
    }
    if (drawing.value) {
        drawing.value = {...drawing.value, curX: event.clientX, curY: event.clientY};
        return;
    }
    const pid = pointerIdOf(event);
    if (activePointers.has(pid)) {
        activePointers.set(pid, {x: event.clientX, y: event.clientY});
    }
    if (tapPress && tapPress.pointerId === pid && !tapPress.moved) {
        if (Math.hypot(event.clientX - tapPress.x, event.clientY - tapPress.y) > BLANK_CLICK_SLOP) {
            tapPress.moved = true;
        }
    }
    if (pinchState && activePointers.size >= 2) {
        const pts = [...activePointers.values()];
        const p1 = pts[0]!;
        const p2 = pts[1]!;
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(pinchState.startScale * (dist / pinchState.startDist) * 100) / 100));
        scale.value = nextScale;
        if (nextScale <= MIN_SCALE) {
            panX.value = 0;
            panY.value = 0;
        } else {
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            const cx = pinchState.startMidX - (pinchState.paneRect.left + pinchState.paneRect.width / 2);
            const cy = pinchState.startMidY - (pinchState.paneRect.top + pinchState.paneRect.height / 2);
            const ratio = nextScale / pinchState.startScale;
            panX.value = Math.round(cx - (cx - pinchState.startPanX) * ratio + (midX - pinchState.startMidX));
            panY.value = Math.round(cy - (cy - pinchState.startPanY) * ratio + (midY - pinchState.startMidY));
        }
        return;
    }
    if (panning.value) {
        panX.value = Math.round(panning.value.originX + (event.clientX - panning.value.startX));
        panY.value = Math.round(panning.value.originY + (event.clientY - panning.value.startY));
    }
}

function onWindowPointerUp(event: PointerEvent): void {
    const pid = pointerIdOf(event);
    activePointers.delete(pid);
    if (draggingSplit.value) {
        draggingSplit.value = null;
        return;
    }
    if (drawing.value) {
        const d = drawing.value;
        drawing.value = null;
        const left = Math.max(d.rect.left, Math.min(d.startX, event.clientX));
        const top = Math.max(d.rect.top, Math.min(d.startY, event.clientY));
        const right = Math.min(d.rect.right, Math.max(d.startX, event.clientX));
        const bottom = Math.min(d.rect.bottom, Math.max(d.startY, event.clientY));
        const pw = right - left;
        const ph = bottom - top;
        if (pw >= 8 && ph >= 8) {
            const x = Math.round(((left - d.rect.left) / d.rect.width) * 10000) / 100;
            const y = Math.round(((top - d.rect.top) / d.rect.height) * 10000) / 100;
            const w = Math.round((pw / d.rect.width) * 10000) / 100;
            const h = Math.round((ph / d.rect.height) * 10000) / 100;
            composer.value = {
                kind: "new",
                item: d.item,
                box: {
                    x: Math.min(99.9, Math.max(0, x)),
                    y: Math.min(99.9, Math.max(0, y)),
                    w: Math.min(100 - Math.max(0, x), Math.max(0.5, w)),
                    h: Math.min(100 - Math.max(0, y), Math.max(0.5, h)),
                },
            };
            composerNote.value = "";
        }
        return;
    }
    if (pinchState && activePointers.size < 2) {
        pinchState = null;
        markSuppressClick();
        if (activePointers.size === 1 && scale.value > 1.05) {
            const remaining = [...activePointers.values()][0]!;
            panning.value = {startX: remaining.x, startY: remaining.y, originX: panX.value, originY: panY.value};
        } else {
            panning.value = null;
        }
        return;
    }
    if (gestureMultiTouch) {
        markSuppressClick();
        if (activePointers.size === 0) gestureMultiTouch = false;
        panning.value = null;
        return;
    }
    if (panning.value) panning.value = null;
}

function onWindowPointerCancel(event: PointerEvent): void {
    activePointers.delete(pointerIdOf(event));
    resetGestureStates();
    markSuppressClick();
}

function onWindowBlur(): void {
    resetGestureStates();
}

const drawingBoxStyle = computed(() => {
    const d = drawing.value;
    if (!d) return null;
    const left = Math.max(0, Math.min(d.startX, d.curX) - d.rect.left);
    const top = Math.max(0, Math.min(d.startY, d.curY) - d.rect.top);
    const right = Math.min(d.rect.width, Math.max(d.startX, d.curX) - d.rect.left);
    const bottom = Math.min(d.rect.height, Math.max(d.startY, d.curY) - d.rect.top);
    return {
        item: d.item,
        style: {left: `${left}px`, top: `${top}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px`},
    };
});

function openMarkReply(item: LightboxImageItem, mark: LightboxMark): void {
    const existing = replyForMark(mark.markId);
    composer.value = {kind: "mark", item, mark, existing};
    composerNote.value = existing?.note ?? "";
}

function openEditAnnotation(item: LightboxImageItem, ann: AnswerAnnotation): void {
    if (!props.canAnnotate) return;
    composer.value = {kind: "edit", item, annotation: ann};
    composerNote.value = ann.note;
}

function closeComposer(): void {
    composer.value = null;
    composerNote.value = "";
    rootEl.value?.focus({preventScroll: true});
}

function submitComposer(overrideText?: string): void {
    const cur = composer.value;
    if (!cur || !props.canAnnotate) return;
    const text = (overrideText ?? composerNote.value).trim();
    if (text === "") return;
    if (cur.kind === "mark") {
        emit("add-annotation", {
            target: {
                page: cur.item.page,
                selector: cur.item.selector,
                tag: "img",
                excerpt: cur.mark.label,
                box: cur.mark.box,
                mark: cur.mark.key,
                markId: cur.mark.markId,
            },
            note: text,
        });
    } else if (cur.kind === "new") {
        emit("add-annotation", {
            target: {
                page: cur.item.page,
                selector: cur.item.selector,
                tag: "img",
                excerpt: cur.item.caption || cur.item.alt || "图片区域",
                box: cur.box,
            },
            note: text,
        });
    } else {
        emit("update-annotation", cur.annotation.id, text);
    }
    closeComposer();
}

function deleteFromComposer(): void {
    const cur = composer.value;
    if (!cur || !props.canAnnotate) return;
    if (cur.kind === "mark" && cur.existing) {
        emit("remove-annotation", cur.existing.id);
    } else if (cur.kind === "edit") {
        emit("remove-annotation", cur.annotation.id);
    }
    closeComposer();
}

function onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeComposer();
        return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        submitComposer();
    }
}

function stepGallery(delta: -1 | 1): void {
    if (props.gallery.length <= 1) return;
    const next = (activeIndex.value + delta + props.gallery.length) % props.gallery.length;
    activeIndex.value = next;
}

function onSplitKeydown(event: KeyboardEvent): void {
    if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        splitPct.value = Math.max(2, Math.round((splitPct.value - 4) * 10) / 10);
    } else if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        splitPct.value = Math.min(98, Math.round((splitPct.value + 4) * 10) / 10);
    }
}

function onWindowKeydown(event: KeyboardEvent): void {
    if (!props.open) return;
    const target = event.target as HTMLElement | null;
    const inText = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
    if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (composer.value) {
            closeComposer();
            return;
        }
        if (annotateMode.value) {
            annotateMode.value = false;
            return;
        }
        if (bottomBarRef.value?.dismissEditor()) {
            rootEl.value?.focus({preventScroll: true});
            return;
        }
        emit("close");
        return;
    }
    if (inText) return;
    if (target?.getAttribute("role") === "slider") return;

    if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepGallery(-1);
    } else if (event.key === "ArrowRight") {
        event.preventDefault();
        stepGallery(1);
    } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomBy(1.25);
    } else if (event.key === "-") {
        event.preventDefault();
        zoomBy(1 / 1.25);
    } else if (event.key === "0") {
        event.preventDefault();
        resetTransform();
    }
}

const transformStyle = computed(() => ({
    transform: `translate3d(${panX.value}px, ${panY.value}px, 0)`,
}));
const zoomPercent = computed(() => `${Math.round(scale.value * 100)}%`);
</script>

<template>
    <div
        v-if="open && activeItem"
        ref="rootEl"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="`放大看图：${activeItem.caption || activeItem.alt || '图片'}`"
        class="nbdev-lb fixed inset-0 z-50 flex flex-col outline-none select-none"
        data-nbdev-lightbox="true"
    >
        <!-- 单行 44px 顶栏：标题与计数、单图/并排/叠图切换、缩放、标注、翻页、关闭。 -->
        <header
            ref="lbTopbarEl"
            class="nbdev-lb-bar nbdev-divider flex h-11 shrink-0 items-center justify-between gap-2 border-b px-2.5"
            @click="lbTooltips.onHeaderClick"
            @pointerover="lbTooltips.onHeaderPointerOver"
            @pointerleave="lbTooltips.onHeaderPointerLeave"
            @focusin="lbTooltips.onHeaderFocusIn"
        >
            <div class="flex min-w-0 flex-1 items-center gap-2">
                <span class="min-w-0 truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                    {{ activeItem.caption || activeItem.alt || "图片" }}
                </span>
                <span v-if="gallery.length > 1" class="nbdev-note nbdev-num shrink-0">
                    {{ activeIndex + 1 }} / {{ gallery.length }}
                </span>
            </div>

            <SegmentedControl
                v-if="comparePair"
                :model-value="compareMode"
                size="xs"
                :options="compareOptions"
                aria-label="对比模式"
                data-lightbox-compare-mode="true"
                @update:model-value="selectCompareMode"
            />

            <div class="flex shrink-0 items-center gap-1">
                <Tooltip v-if="hasAnyMarks" :text="marksVisible ? '隐藏图上标注' : '显示图上标注'" :disabled="lbTooltips.suppressed.value">
                    <IconButton
                        size="sm"
                        :icon-class="marksVisible ? 'i-lucide-eye' : 'i-lucide-eye-off'"
                        :aria-label="marksVisible ? '隐藏图上标注' : '显示图上标注'"
                        :aria-pressed="marksVisible"
                        data-lightbox-action="toggle-marks"
                        @click="marksVisible = !marksVisible"
                    />
                </Tooltip>

                <div class="hidden items-center gap-0.5 sm:flex">
                    <Tooltip text="缩小（-）" :disabled="lbTooltips.suppressed.value">
                        <IconButton size="sm" icon-class="i-lucide-zoom-out" aria-label="缩小" :disabled="scale <= MIN_SCALE" @click="zoomBy(1 / 1.25)" />
                    </Tooltip>
                    <Button size="sm" variant="ghost" class="nbdev-num min-w-12 px-1.5" title="重置为适应窗口（0）" @click="resetTransform">
                        {{ zoomPercent }}
                    </Button>
                    <Tooltip text="放大（+）" :disabled="lbTooltips.suppressed.value">
                        <IconButton size="sm" icon-class="i-lucide-zoom-in" aria-label="放大" :disabled="scale >= MAX_SCALE" @click="zoomBy(1.25)" />
                    </Tooltip>
                </div>

                <Tooltip v-if="canAnnotate" :text="annotateMode ? '退出放大标注（Esc）' : '在放大图上拖拽框选标注'" :disabled="lbTooltips.suppressed.value">
                    <Button
                        size="sm"
                        :variant="annotateMode ? 'primary' : 'ghost'"
                        icon-class="i-lucide-highlighter"
                        :aria-pressed="annotateMode"
                        data-lightbox-action="annotate"
                        @click="annotateMode = !annotateMode"
                    >
                        <span class="hidden sm:inline">标注</span>
                    </Button>
                </Tooltip>

                <template v-if="gallery.length > 1">
                    <Tooltip text="上一张（←）" :disabled="lbTooltips.suppressed.value">
                        <IconButton size="sm" icon-class="i-lucide-chevron-left" aria-label="上一张" data-lightbox-action="prev" @click="stepGallery(-1)" />
                    </Tooltip>
                    <Tooltip text="下一张（→）" :disabled="lbTooltips.suppressed.value">
                        <IconButton size="sm" icon-class="i-lucide-chevron-right" aria-label="下一张" data-lightbox-action="next" @click="stepGallery(1)" />
                    </Tooltip>
                </template>

                <Tooltip text="关闭（Esc）" :disabled="lbTooltips.suppressed.value">
                    <IconButton size="sm" icon-class="i-lucide-x" aria-label="关闭放大预览" data-lightbox-action="close" @click="emit('close')" />
                </Tooltip>
            </div>
        </header>

        <!-- 画布主区 -->
        <div ref="stageHostEl" class="nbdev-lb-stage relative min-h-0 flex-1 overflow-hidden touch-none">
            <!-- 1. 并排对比模式（同步缩放与平移） -->
            <div
                v-if="effectiveMode === 'side' && comparePair"
                class="grid h-full w-full grid-cols-2 gap-3 p-3"
                :class="paneCursorClass"
                :style="stageBottomReserve > 0 ? {paddingBottom: `${stageBottomReserve}px`} : undefined"
                data-lightbox-view="side"
                @pointerdown="onPanePointerDown"
                @click="onPaneClick"
            >
                <div
                    v-for="pane in [comparePair.left, comparePair.right]"
                    :key="pane.src + pane.selector"
                    class="nbdev-lb-pane nbdev-divider relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-[var(--radius-control)] border touch-none"
                    :class="paneCursorClass"
                    @wheel="onWheel"
                    @dblclick="onDoubleClick"
                    @pointerdown.stop="onPanePointerDown"
                    @click.stop="onPaneClick"
                >
                    <span class="nbdev-lb-caption pointer-events-none absolute top-2 left-2 z-20 rounded-[var(--radius-tag)] px-2 py-0.5 text-[length:var(--text-xs)] font-medium">
                        {{ pane.caption || pane.alt || "图片" }}
                    </span>

                    <div
                        class="relative shrink-0"
                        :style="{width: `${displaySize(pane, 2).w}px`, height: `${displaySize(pane, 2).h}px`, ...transformStyle}"
                    >
                        <img
                            :src="pane.src"
                            :alt="pane.alt"
                            draggable="false"
                            class="block h-full w-full select-none"
                            @load="onImageLoad(pane, $event)"
                        >
                        <!-- Agent 标注与用户标注随图缩放 -->
                        <div class="pointer-events-none absolute inset-0">
                            <template v-for="layout in [placedMarksOf(pane, 2)]" :key="'m'">
                                <svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" :viewBox="`0 0 ${layout.w} ${layout.h}`" aria-hidden="true">
                                    <line
                                        v-for="m in layout.marks"
                                        :key="`${m.markId}-l`"
                                        v-show="layout.placed.get(m.markId)?.leader"
                                        :x1="layout.placed.get(m.markId)?.leader?.x1"
                                        :y1="layout.placed.get(m.markId)?.leader?.y1"
                                        :x2="layout.placed.get(m.markId)?.leader?.x2"
                                        :y2="layout.placed.get(m.markId)?.leader?.y2"
                                        :stroke="m.color"
                                        stroke-width="1.5"
                                        stroke-dasharray="3 2"
                                    />
                                </svg>
                                <div
                                    v-for="m in layout.marks"
                                    :key="m.markId"
                                    class="pointer-events-none absolute rounded-[5px] border-2 border-dashed"
                                    :style="{left: `${m.box.x}%`, top: `${m.box.y}%`, width: `${m.box.w}%`, height: `${m.box.h}%`, borderColor: m.color}"
                                />
                                <button
                                    v-for="m in layout.marks"
                                    :key="`${m.markId}-pill`"
                                    type="button"
                                    class="nbdev-lb-mark pointer-events-auto absolute inline-flex h-[22px] items-center gap-1 rounded-[5px] px-1.5 text-[12px] font-semibold text-white shadow-sm"
                                    :class="[replyForMark(m.markId) ? 'ring-2 ring-white' : undefined, layout.placed.get(m.markId)?.overlapsContent ? 'is-translucent' : undefined]"
                                    :style="{
                                        background: m.color,
                                        left: `${layout.placed.get(m.markId)?.x ?? 0}px`,
                                        top: `${layout.placed.get(m.markId)?.y ?? 0}px`,
                                    }"
                                    :title="`${m.key} ${m.label}`"
                                    @pointerdown.stop
                                    @click.stop="openMarkReply(pane, m)"
                                >
                                    <span class="nbdev-num">{{ m.key }}</span>
                                    <span v-if="!layout.placed.get(m.markId)?.compact">{{ m.label }}</span>
                                    <span v-if="replyForMark(m.markId)" aria-hidden="true">✓</span>
                                </button>
                            </template>

                            <!-- 用户草稿框选标注 -->
                            <template v-for="(ann, idx) in userBoxesFor(pane)" :key="ann.id">
                                <div
                                    class="nbdev-lb-user-box pointer-events-none absolute rounded-[4px] border-2"
                                    :style="{left: `${ann.target.box!.x}%`, top: `${ann.target.box!.y}%`, width: `${ann.target.box!.w}%`, height: `${ann.target.box!.h}%`}"
                                />
                                <button
                                    type="button"
                                    class="nbdev-lb-user-pill nbdev-num pointer-events-auto absolute inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white shadow-sm"
                                    :style="{left: `${ann.target.box!.x}%`, top: `max(2px, calc(${ann.target.box!.y}% - 24px))`}"
                                    :title="ann.note"
                                    @pointerdown.stop
                                    @click.stop="openEditAnnotation(pane, ann)"
                                >
                                    {{ idx + 1 }}
                                </button>
                            </template>
                        </div>

                        <!-- 放大态拖拽框选捕获层 -->
                        <div
                            v-if="annotateMode && canAnnotate"
                            class="absolute inset-0 z-10 cursor-crosshair"
                            data-lightbox-draw-layer="true"
                            @pointerdown="onAnnotateLayerPointerDown($event, pane)"
                        >
                            <div
                                v-if="drawingBoxStyle && drawingBoxStyle.item === pane"
                                class="nbdev-lb-draw-rect pointer-events-none absolute rounded-[4px] border-2 border-dashed"
                                :style="drawingBoxStyle.style"
                            />
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2. 叠图拖动分割线模式 -->
            <div
                v-else-if="effectiveMode === 'overlay' && comparePair"
                class="relative flex h-full w-full items-center justify-center overflow-hidden p-2"
                :class="paneCursorClass"
                :style="stageBottomReserve > 0 ? {paddingBottom: `${stageBottomReserve}px`} : undefined"
                data-lightbox-view="overlay"
                @wheel="onWheel"
                @dblclick="onDoubleClick"
                @pointerdown="onPanePointerDown"
                @click="onPaneClick"
            >
                <div
                    class="relative shrink-0 overflow-hidden rounded-[var(--radius-control)] shadow-md"
                    :style="{width: `${displaySize(comparePair.left, 1).w}px`, height: `${displaySize(comparePair.left, 1).h}px`, ...transformStyle}"
                >
                    <!-- 底层：右侧对比图（如真机） -->
                    <img
                        :src="comparePair.right.src"
                        :alt="comparePair.right.alt"
                        draggable="false"
                        class="block h-full w-full object-contain select-none"
                        @load="onImageLoad(comparePair.right, $event)"
                    >
                    <span class="nbdev-lb-caption pointer-events-none absolute top-2 right-2 z-10 rounded-[var(--radius-tag)] px-2 py-0.5 text-[length:var(--text-xs)] font-medium">
                        {{ comparePair.right.caption || comparePair.right.alt || "对比图" }}
                    </span>

                    <!-- 顶层：左侧主图（如定稿）+ 其标注，按 splitPct 裁切 -->
                    <div
                        class="pointer-events-none absolute inset-0"
                        :style="{clipPath: `inset(0 ${100 - splitPct}% 0 0)`}"
                    >
                        <img
                            :src="comparePair.left.src"
                            :alt="comparePair.left.alt"
                            draggable="false"
                            class="block h-full w-full object-contain select-none"
                            @load="onImageLoad(comparePair.left, $event)"
                        >
                        <span class="nbdev-lb-caption pointer-events-none absolute top-2 left-2 z-10 rounded-[var(--radius-tag)] px-2 py-0.5 text-[length:var(--text-xs)] font-medium">
                            {{ comparePair.left.caption || comparePair.left.alt || "原图" }}
                        </span>
                        <template v-for="layout in [placedMarksOf(comparePair.left, 1)]" :key="'ol'">
                            <div
                                v-for="m in layout.marks"
                                :key="m.markId"
                                class="pointer-events-none absolute rounded-[5px] border-2 border-dashed"
                                :style="{left: `${m.box.x}%`, top: `${m.box.y}%`, width: `${m.box.w}%`, height: `${m.box.h}%`, borderColor: m.color}"
                            />
                            <button
                                v-for="m in layout.marks"
                                :key="`${m.markId}-pill`"
                                type="button"
                                class="nbdev-lb-mark pointer-events-auto absolute inline-flex h-[22px] items-center gap-1 rounded-[5px] px-1.5 text-[12px] font-semibold text-white shadow-sm"
                                :class="layout.placed.get(m.markId)?.overlapsContent ? 'is-translucent' : undefined"
                                :style="{
                                    background: m.color,
                                    left: `${layout.placed.get(m.markId)?.x ?? 0}px`,
                                    top: `${layout.placed.get(m.markId)?.y ?? 0}px`,
                                }"
                                :title="`${m.key} ${m.label}`"
                                @pointerdown.stop
                                @click.stop="openMarkReply(comparePair.left, m)"
                            >
                                <span class="nbdev-num">{{ m.key }}</span>
                                <span v-if="!layout.placed.get(m.markId)?.compact">{{ m.label }}</span>
                                <span v-if="replyForMark(m.markId)" aria-hidden="true">✓</span>
                            </button>
                        </template>
                        <template v-for="(ann, idx) in userBoxesFor(comparePair.left)" :key="ann.id">
                            <div
                                class="nbdev-lb-user-box pointer-events-none absolute rounded-[4px] border-2"
                                :style="{left: `${ann.target.box!.x}%`, top: `${ann.target.box!.y}%`, width: `${ann.target.box!.w}%`, height: `${ann.target.box!.h}%`}"
                            />
                            <button
                                type="button"
                                class="nbdev-lb-user-pill nbdev-num pointer-events-auto absolute inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white shadow-sm"
                                :style="{left: `${ann.target.box!.x}%`, top: `max(2px, calc(${ann.target.box!.y}% - 24px))`}"
                                :title="ann.note"
                                @pointerdown.stop
                                @click.stop="openEditAnnotation(comparePair.left, ann)"
                            >
                                {{ idx + 1 }}
                            </button>
                        </template>
                    </div>

                    <!-- 可拖拽、键盘可调的竖向分割线 -->
                    <div
                        v-if="!annotateMode"
                        role="slider"
                        tabindex="0"
                        aria-label="对比分割线"
                        aria-valuemin="2"
                        aria-valuemax="98"
                        :aria-valuenow="Math.round(splitPct)"
                        class="nbdev-lb-divider absolute top-0 bottom-0 z-20 w-6 -translate-x-1/2 cursor-ew-resize"
                        :style="{left: `${splitPct}%`}"
                        data-lightbox-slider="true"
                        @pointerdown="onSplitPointerDown"
                        @keydown="onSplitKeydown"
                    >
                        <div class="nbdev-lb-divider-line mx-auto h-full w-0.5" />
                        <div class="nbdev-lb-divider-knob absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md">
                            <span class="i-lucide-chevrons-left-right size-3.5" aria-hidden="true" />
                        </div>
                    </div>

                    <!-- 叠图态下同样允许标注（落到左图上） -->
                    <div
                        v-if="annotateMode && canAnnotate"
                        class="absolute inset-0 z-30 cursor-crosshair"
                        data-lightbox-draw-layer="true"
                        @pointerdown="onAnnotateLayerPointerDown($event, comparePair.left)"
                    >
                        <div
                            v-if="drawingBoxStyle && drawingBoxStyle.item === comparePair.left"
                            class="nbdev-lb-draw-rect pointer-events-none absolute rounded-[4px] border-2 border-dashed"
                            :style="drawingBoxStyle.style"
                        />
                    </div>
                </div>
            </div>

            <!-- 3. 单图模式 -->
            <div
                v-else
                class="relative flex h-full w-full items-center justify-center overflow-hidden p-2"
                :class="paneCursorClass"
                :style="stageBottomReserve > 0 ? {paddingBottom: `${stageBottomReserve}px`} : undefined"
                data-lightbox-view="single"
                @wheel="onWheel"
                @dblclick="onDoubleClick"
                @pointerdown="onPanePointerDown"
                @click="onPaneClick"
            >
                <div
                    class="relative shrink-0"
                    :style="{width: `${displaySize(activeItem, 1).w}px`, height: `${displaySize(activeItem, 1).h}px`, ...transformStyle}"
                >
                    <img
                        :src="activeItem.src"
                        :alt="activeItem.alt"
                        draggable="false"
                        class="block h-full w-full rounded-[var(--radius-control)] shadow-md select-none"
                        @load="onImageLoad(activeItem, $event)"
                    >

                    <div class="pointer-events-none absolute inset-0">
                        <template v-for="layout in [placedMarksOf(activeItem, 1)]" :key="'sg'">
                            <svg class="pointer-events-none absolute inset-0 h-full w-full overflow-visible" :viewBox="`0 0 ${layout.w} ${layout.h}`" aria-hidden="true">
                                <line
                                    v-for="m in layout.marks"
                                    :key="`${m.markId}-l`"
                                    v-show="layout.placed.get(m.markId)?.leader"
                                    :x1="layout.placed.get(m.markId)?.leader?.x1"
                                    :y1="layout.placed.get(m.markId)?.leader?.y1"
                                    :x2="layout.placed.get(m.markId)?.leader?.x2"
                                    :y2="layout.placed.get(m.markId)?.leader?.y2"
                                    :stroke="m.color"
                                    stroke-width="1.5"
                                    stroke-dasharray="3 2"
                                />
                            </svg>
                            <div
                                v-for="m in layout.marks"
                                :key="m.markId"
                                class="nbdev-lb-mark-box pointer-events-none absolute rounded-[5px] border-2"
                                :class="m.markId === focusedMarkId ? 'is-focused border-solid' : 'border-dashed'"
                                :style="{left: `${m.box.x}%`, top: `${m.box.y}%`, width: `${m.box.w}%`, height: `${m.box.h}%`, borderColor: m.color}"
                            />
                            <button
                                v-for="m in layout.marks"
                                :key="`${m.markId}-pill`"
                                type="button"
                                class="nbdev-lb-mark pointer-events-auto absolute inline-flex h-[22px] items-center gap-1 rounded-[5px] px-1.5 text-[12px] font-semibold text-white shadow-sm"
                                :class="[
                                    replyForMark(m.markId) ? 'ring-2 ring-white' : undefined,
                                    m.markId === focusedMarkId ? 'is-focused' : undefined,
                                    layout.placed.get(m.markId)?.overlapsContent ? 'is-translucent' : undefined,
                                ]"
                                :style="{
                                    background: m.color,
                                    left: `${layout.placed.get(m.markId)?.x ?? 0}px`,
                                    top: `${layout.placed.get(m.markId)?.y ?? 0}px`,
                                }"
                                :title="`${m.key} ${m.label}`"
                                @pointerdown.stop
                                @click.stop="openMarkReply(activeItem, m)"
                            >
                                <span class="nbdev-num">{{ m.key }}</span>
                                <span v-if="!layout.placed.get(m.markId)?.compact">{{ m.label }}</span>
                                <span v-if="replyForMark(m.markId)" aria-hidden="true">✓</span>
                            </button>
                        </template>

                        <template v-for="(ann, idx) in userBoxesFor(activeItem)" :key="ann.id">
                            <div
                                class="nbdev-lb-user-box pointer-events-none absolute rounded-[4px] border-2"
                                :style="{left: `${ann.target.box!.x}%`, top: `${ann.target.box!.y}%`, width: `${ann.target.box!.w}%`, height: `${ann.target.box!.h}%`}"
                            />
                            <button
                                type="button"
                                class="nbdev-lb-user-pill nbdev-num pointer-events-auto absolute inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold text-white shadow-sm"
                                :style="{left: `${ann.target.box!.x}%`, top: `max(2px, calc(${ann.target.box!.y}% - 24px))`}"
                                :title="ann.note"
                                @pointerdown.stop
                                @click.stop="openEditAnnotation(activeItem, ann)"
                            >
                                {{ idx + 1 }}
                            </button>
                        </template>
                    </div>

                    <div
                        v-if="annotateMode && canAnnotate"
                        class="absolute inset-0 z-10 cursor-crosshair"
                        data-lightbox-draw-layer="true"
                        @pointerdown="onAnnotateLayerPointerDown($event, activeItem)"
                    >
                        <div
                            v-if="drawingBoxStyle && drawingBoxStyle.item === activeItem"
                            class="nbdev-lb-draw-rect pointer-events-none absolute rounded-[4px] border-2 border-dashed"
                            :style="drawingBoxStyle.style"
                        />
                    </div>
                </div>
            </div>

            <!-- 底部快捷作答条与标注步进条（非标注/回复输入态显示） -->
            <LightboxBottomBar
                v-if="hasBottomBar"
                ref="bottomBarRef"
                :question="activeQuestionEntry?.state ?? null"
                :question-index="activeQuestionEntry?.index ?? 1"
                :draft="draft"
                :uploads="uploads"
                :disabled-reason="answerDisabledReason"
                :problem="activeQuestionProblem"
                :can-cancel-edit="activeQuestionCanCancelEdit"
                :marks="activeSingleMarks"
                :active-mark-index="activeMarkIdx"
                @pick-option="(qId, val) => emit('pick-option', qId, val)"
                @update-comment="(qId, text) => emit('update-comment', qId, text)"
                @cancel-edit="(qId) => emit('cancel-edit', qId)"
                @attach="(qId, files, seqs) => emit('attach', qId, files, seqs)"
                @remove-attachment="(key) => emit('remove-attachment', key)"
                @dismiss-upload="(key) => emit('dismiss-upload', key)"
                @step-mark="stepActiveMark"
                @open-mark="(mark) => activeItem && openMarkReply(activeItem, mark)"
                @height-change="(h) => (bottomDockReservePx = h)"
            />

            <!-- 底部操作提示条（仅开启标注模式时出现） -->
            <div
                v-if="annotateMode && !composer"
                class="nbdev-lb-hint pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border px-3 py-1 text-[length:var(--text-xs)] shadow-md"
            >
                在图上拖拽框选区域 · Esc 退出标注
            </div>

            <!-- 放大态内联回复 / 新建标注浮层 -->
            <form
                v-if="composer"
                ref="composerInputWrap"
                class="nbdev-lb-composer nbdev-divider absolute bottom-4 left-1/2 z-40 flex w-[min(380px,calc(100vw-24px))] -translate-x-1/2 flex-col gap-2 rounded-[var(--radius-panel)] border p-3"
                data-lightbox-composer="true"
                @submit.prevent="submitComposer()"
            >
                <div class="flex items-center gap-2">
                    <span
                        v-if="composer.kind === 'mark'"
                        class="nbdev-num shrink-0 rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-semibold text-white"
                        :style="{background: composer.mark.color}"
                    >
                        {{ composer.mark.key }}
                    </span>
                    <span class="min-w-0 flex-1 truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                        {{ composer.kind === "mark" ? composer.mark.label : composer.kind === "new" ? `标注：${composer.item.caption || composer.item.alt || "图片"}` : "修改标注" }}
                    </span>
                </div>
                <p v-if="composer.kind === 'mark' && (composer.mark.suggestion || composer.mark.reason)" class="nbdev-note">
                    {{ composer.mark.suggestion ? `建议：${composer.mark.suggestion}` : composer.mark.reason }}
                </p>
                <Textarea
                    v-if="canAnnotate"
                    v-model="composerNote"
                    :rows="2"
                    :maxlength="MAX_ANNOTATION_NOTE_LENGTH"
                    placeholder="写一句标注或回复…（Enter 保存）"
                    aria-label="标注或回复内容"
                    @keydown="onComposerKeydown"
                />
                <p v-else class="nbdev-note">当前只读，不能新增或修改标注</p>
                <div class="flex flex-wrap items-center gap-1.5">
                    <Button v-if="composer.kind === 'mark' && canAnnotate" size="sm" variant="secondary" type="button" @click="submitComposer('不改')">不改</Button>
                    <Button
                        v-if="canAnnotate && ((composer.kind === 'mark' && composer.existing) || composer.kind === 'edit')"
                        size="sm"
                        variant="ghost"
                        type="button"
                        @click="deleteFromComposer"
                    >
                        删除
                    </Button>
                    <span class="flex-1" />
                    <Button size="sm" variant="ghost" type="button" @click="closeComposer">取消</Button>
                    <Button v-if="canAnnotate" size="sm" variant="primary" type="submit" :disabled="composerNote.trim() === ''">保存</Button>
                </div>
            </form>
        </div>
    </div>
</template>

<style scoped>
.nbdev-lb {
    background: var(--bg-subtle);
}
.nbdev-lb-bar {
    background: var(--toolbar-surface, var(--bg-main));
}
.nbdev-lb-stage {
    background: var(--bg-subtle);
}
.nbdev-lb-pane {
    background: var(--bg-main);
}
.nbdev-lb-caption {
    background: var(--bg-panel);
    color: var(--text-main);
    box-shadow: var(--shadow-float);
}
.nbdev-lb-user-box {
    border-color: var(--accent-main);
    background: var(--accent-bg);
}
.nbdev-lb-user-pill {
    background: var(--accent-main);
}
.nbdev-lb-draw-rect {
    border-color: var(--accent-main);
    background: var(--accent-bg);
}
.nbdev-lb-divider-line {
    background: var(--accent-main);
}
.nbdev-lb-divider-knob {
    background: var(--bg-panel);
    color: var(--text-main);
    border: 1px solid var(--divider);
}
.nbdev-lb-hint,
.nbdev-lb-composer {
    background: var(--bg-panel);
    color: var(--text-main);
    box-shadow: var(--shadow-float);
}
.nbdev-lb-mark {
    border: 0;
    cursor: pointer;
    white-space: nowrap;
    transition: opacity var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-lb-mark.is-translucent {
    opacity: 0.58;
}
.nbdev-lb-mark.is-translucent:hover,
.nbdev-lb-mark.is-translucent:focus-visible {
    opacity: 1;
}
.nbdev-lb-mark-box.is-focused {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--bg-panel) 85%, transparent);
    z-index: 6;
}
.nbdev-lb-mark.is-focused {
    z-index: 12;
    box-shadow: 0 0 0 2px var(--bg-panel), var(--shadow-float);
}
</style>
