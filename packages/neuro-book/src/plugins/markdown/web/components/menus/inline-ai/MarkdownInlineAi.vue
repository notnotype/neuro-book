<script setup lang="ts">
/** 选区菜单、呼吸式 Agent 轻舱与底缘收起条、8s 撤回条的统一宿主层（同名 .md）。 */
import {provideAgentView} from "@notnotype/nb-agent-ui/vue";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";
import {listComments} from "@notnotype/nb-markdown/editor";
import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import {provideMarkdownHost} from "@notnotype/nb-markdown/host";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {SourceMap} from "@notnotype/nb-markdown/language";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode, Schema} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";
import {computed, inject, nextTick, onBeforeUnmount, ref, shallowRef, toRef, useId, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService, InlineChapter, InlineFailure, InlineSessionSummary} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {setAvoidZone} from "nbook/shared/floating-avoid";
import {usePluginText} from "nbook/shared/use-plugin-text";
import {providerIcon} from "nbook/ui/provider-icons";

import type zhCN from "../../../../locales/zh-CN.json";
import {nbookMarkdownHost} from "../../../host";
import {markdownReportKey} from "../../../parts/report";
import {markdownStickerPickerKey, markdownStickersKey} from "../../../parts/stickers";
import {catchUpSelection} from "../dom-selection";
import MarkdownFloat from "../float/MarkdownFloat.vue";
import {dockSpan} from "../float/place";
import {HANDOFF_COMMAND, INLINE_AI_KEY, isEditTask} from "./entries";
import type {InlineAiAction, InlineSelectableTask} from "./entries";
import {stepToCaret} from "./follow-caret";
import MarkdownAiAway from "./MarkdownAiAway.vue";
import MarkdownAiBox from "./MarkdownAiBox.vue";
import type {InlineDrawer} from "./MarkdownAiBox.vue";
import MarkdownAiCircle from "./MarkdownAiCircle.vue";
import MarkdownAiDock from "./MarkdownAiDock.vue";
import MarkdownAiLost from "./MarkdownAiLost.vue";
import MarkdownAiUndo from "./MarkdownAiUndo.vue";
import {isInlinePreset} from "./presets";
import {createInlineAiSession} from "./session";
import type {InlineSendExtra, OpenInline} from "./session";

const props = defineProps<{
    editor: Editor | null;
    /** 稿面的滚动容器。 */
    scroller: HTMLElement | null;
    menus: EditorMenus;
    /** 没装那个插件时为 null：只剩选区菜单。 */
    service: InlineAiService | null;
    /** 此刻能不能用：可写、作者没选纯手搓。变成假时这一次作废。 */
    enabled: boolean;
    binding: string | null;
    chapter: InlineChapter | null;
    /** 正在编辑的文件的地址；控件藏着时为 null。 */
    address: string | null;
    /** 选区菜单该不该在。改写框开着时它让位，关上后接着看这一条。 */
    menuOpen: boolean;
    /** 整章的稿正占着稿纸（正在写或翻看别版）：平时底条先让开。 */
    chapterActive?: boolean;
    /** 收下改稿前试写一遍 Markdown 的校验器（由控件结合当前文档 SourceMap 提供）；缺省按标准方言校验。 */
    validate?: (doc: PMNode) => boolean;
}>();
const emit = defineEmits<{
    (event: "active", active: boolean): void;
    /** 撤回条出现、收起。 */
    (event: "undoable", undoable: boolean): void;
    /** 一次改稿收尾了；`kept` 是写进了正文、或换文档时存了起来，不是不要了。 */
    (event: "done", kept: boolean): void;
    /** 不要这次改写了：选区还在，改写框变回选区菜单。 */
    (event: "resume"): void;
}>();
defineSlots<{menu?: (props: {room: number}) => unknown}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

// 为嵌套的 `AgentRoleModelPicker` 与 `PromptEditor` 注入全站图标解析端口与 Markdown 宿主。
const agentIcons: NonNullable<AgentViewRenderers["icons"]> = (icon) =>
    icon.kind === "key" && icon.set === "provider" ? providerIcon(icon.key) : null;
provideAgentView({renderers: () => ({icons: agentIcons})});
provideMarkdownHost(nbookMarkdownHost({
    report: inject(markdownReportKey, () => undefined),
    stickers: inject(markdownStickersKey, null),
    stickerKnown: inject(markdownStickerPickerKey, null)?.known ?? null,
}));

const fallbackLanguage = defaultMarkdownLanguage();
const fallbackMaps = new WeakMap<Schema, SourceMap>();
function validateMarkdown(doc: PMNode): boolean {
    if (props.validate !== undefined) return props.validate(doc);
    const codec = codecFor(doc.type.schema, fallbackLanguage);
    let empty = fallbackMaps.get(doc.type.schema);
    if (empty === undefined) {
        empty = codec.read("").map;
        fallbackMaps.set(doc.type.schema, empty);
    }
    return codec.write(doc, empty).ok;
}

const session = createInlineAiSession({
    editor: () => props.editor,
    service: props.service,
    chapter: toRef(props, "chapter"),
    address: () => here,
    labels: () => ({keepOriginal: text("ai.hunkReject"), takeChange: text("ai.hunkAccept")}),
    onBlocked: () => float.value?.nudge(),
    validate: validateMarkdown,
});
const {
    phase,
    task,
    beat,
    instruction,
    asking,
    failure,
    acceptBlocked,
    tooLong,
    tooMany,
    full,
    overflow,
    overlapDeferred,
    docked,
    spots,
    views,
    view,
    currentId,
    applied,
    dropped,
    lost,
    current,
    opened,
    resumed,
    version,
    versions,
    talk,
    activeChat,
    streamingOutputReady,
    runStartedAt,
} = session;

/** 对话里说过的、正不正在写：同一部作品别处的也算。 */
const said = computed(() => talk?.said.value ?? []);
const running = computed(() => phase.value === "streaming" || talk?.running.value === true);
const override = computed(() => talk?.override.value ?? {model: null, effort: null});
const resolvedModel = computed(() => talk?.resolved.value ?? null);
const sessionId = computed(() => talk?.sessionId.value ?? null);
const sessionTitle = computed(() => talk?.title.value ?? "");
const sessions = shallowRef<readonly InlineSessionSummary[]>([]);

async function refreshSessions(): Promise<void> {
    if (talk === null) return;
    sessions.value = await talk.sessions();
}

/** 轻舱里的预设下拉、互斥抽屉与大编辑框展开态。 */
const presetsOpen = ref(false);
const activeDrawer = ref<InlineDrawer | null>(null);
const expanded = ref(false);
/** 收起为松烟墨底条：草稿与后台流式生成继续保留，再点或 Ctrl+J 升回来。 */
const minimized = ref(false);

/** 本章还没处理的批注：文档改动或换绑定时重算，收起条据此显示条数，点收起条或空态引导时直接载入。 */
const unresolvedComments = shallowRef<readonly CommentInfo[]>([]);
function refreshComments(): void {
    const editor = props.editor;
    unresolvedComments.value = editor === null || !props.enabled ? [] : listComments(editor.state.doc);
}
const onCommentTx = ({transaction}: {readonly transaction: Transaction}): void => {
    if (transaction.docChanged) refreshComments();
};
watch(() => [props.editor, props.binding, props.enabled] as const, ([editor], _before, onCleanup) => {
    refreshComments();
    if (editor === null) return;
    editor.on("transaction", onCommentTx);
    onCleanup(() => void editor.off("transaction", onCommentTx));
}, {immediate: true});

/** 停在底部的框此刻量出的位置与高度，用于动态底留白与撤回条避让。 */
const dockBox = shallowRef<{readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly areaHeight: number} | null>(null);
/** 稿面可见区域的几何与松烟墨收起条的水平中心。 */
const dockArea = shallowRef<{readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly center: number}>({left: 0, top: 0, width: 0, height: 0, center: 0});

let origin: number | null = null;
let keeping = false;
const away = ref(false);
const active = computed(() => phase.value !== "idle");
/** 保留收起退场过渡期间的最后非 idle 态，避免 `phase -> idle` 时 `<MarkdownAiBox>` 抢先卸载造成 1 帧空壳白闪。 */
const shownPhase = ref<"prompt" | "streaming" | "review">("prompt");
watch(phase, (now) => {
    if (now !== "idle") shownPhase.value = now;
}, {immediate: true, flush: "sync"});

watch(active, (now) => {
    presetsOpen.value = false;
    expanded.value = false;
    minimized.value = false;
    origin = null;
    if (now) {
        props.service?.picker?.ensure();
        void refreshSessions();
        // 停底载入批注或多处圈选时默认展开多处总览/意见抽屉；其余保持紧凑三行。
        if (docked.value && phase.value === "prompt" && spots.value.some((spot) => spot.state === "cited" && spot.quote !== "")) {
            activeDrawer.value = "places";
        } else {
            activeDrawer.value = null;
        }
    } else {
        activeDrawer.value = null;
    }
    emit("active", now);
    if (!now) emit("done", keeping);
}, {flush: "sync"});

watch(phase, (now, before) => {
    if (now === "idle") {
        minimized.value = false;
        activeDrawer.value = null;
    } else if (now === "prompt") {
        minimized.value = false;
    } else if (now === "review") {
        // 进入正文绿笔对照态时自动收折上部面板，把稿纸视野还给作者（顶栏仍留 `N 轮 ⌄` 随时展开回看）。
        if (activeDrawer.value === "thread" || activeDrawer.value === "places") {
            activeDrawer.value = null;
        }
    } else if (now === "streaming" && before === "prompt" && activeDrawer.value === "places") {
        activeDrawer.value = null;
    }
}, {flush: "sync"});

watch(minimized, (now) => {
    if (now) session.hover(null);
});

// 正在生成或刚落定的最新轮次一旦吐出思考流（停底非对照）或纯回复流（任意形态），立即展开统一对话流 `thread`，杜绝思考/回复被藏死。
watch(
    () => {
        const currentItem = said.value.findLast((item) => item.state === "writing") ?? said.value.at(-1) ?? null;
        const hasEdited = currentItem !== null && currentItem.places.some((place) => place.text !== null && place.text.trim() !== "");
        return [
            currentItem?.id ?? null,
            (currentItem?.thinking ?? "").trim() !== "",
            (currentItem?.reply ?? "").trim() !== "" && !hasEdited,
            currentItem?.state === "writing",
        ] as const;
    },
    ([id, hasThinking, hasPureReply, writingNow], [beforeId, hadThinking, hadPureReply]) => {
        if (id === null || minimized.value || activeDrawer.value === "queue" || phase.value === "review") return;
        const freshReply = hasPureReply && (id !== beforeId || !hadPureReply);
        const freshThinking = docked.value && writingNow && hasThinking && (id !== beforeId || !hadThinking);
        if (freshReply || freshThinking) {
            activeDrawer.value = "thread";
        }
    },
    {flush: "sync"},
);

watch(() => applied.value !== null || dropped.value !== null, (now) => emit("undoable", now), {flush: "sync"});

const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);
watch(() => (active.value ? props.scroller : null), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const keep = (): void => {
        origin = null;
        chasing = false;
    };
    const onPointerDown = (event: PointerEvent): void => {
        if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (PAGING_KEYS.has(event.key) && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) keep();
        else if (event.key === "Escape" && !minimized.value && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            event.stopPropagation();
            if (phase.value === "streaming" && !away.value) session.stop();
            else toCard();
        }
    };
    scroller.addEventListener("wheel", keep, {passive: true});
    scroller.addEventListener("touchmove", keep, {passive: true});
    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("mousedown", onPaperPress, {capture: true});
    scroller.addEventListener("click", onPaperClick);
    scroller.addEventListener("keydown", onHunkKeydown, {capture: true});
    scroller.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
        scroller.removeEventListener("wheel", keep);
        scroller.removeEventListener("touchmove", keep);
        scroller.removeEventListener("pointerdown", onPointerDown);
        scroller.removeEventListener("mousedown", onPaperPress, {capture: true});
        scroller.removeEventListener("click", onPaperClick);
        scroller.removeEventListener("keydown", onHunkKeydown, {capture: true});
        scroller.removeEventListener("keydown", onKeyDown);
    });
}, {flush: "sync"});

const kind = computed(() => view.value?.kind ?? (isEditTask(task.value) ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);

const draft = computed(() => {
    const spot = spots.value.find((item) => item.id === currentId.value);
    if (spot === undefined || phase.value === "prompt" || (spot.state !== "ready" && spot.state !== "missing")) return null;
    return {
        place: spot.id,
        kind: view.value?.kind ?? "rewrite",
        missing: spot.state === "missing",
        version: version.value,
        versions: versions.value,
        accepted: accepted.value,
        total: view.value?.hunks.length ?? 0,
        length: length.value,
        plain: view.value?.plain ?? false,
        cut: current.value?.cut ?? false,
    };
});

const acceptable = computed(() => views.value.some((item) => item.hunks.some((hunk) => hunk.accepted) || (item.kind === "insert" && item.text !== "")));
const listed = computed(() => docked.value && kind.value === "rewrite");

const hunkOf = (event: Event): HTMLElement | null => (phase.value !== "prompt" && event.target instanceof Element ? event.target.closest<HTMLElement>("[data-draft-hunk]") : null);
function toggle(element: HTMLElement): void {
    session.decide(Number(element.dataset.draftPlace), Number(element.dataset.draftHunk), element.dataset.accepted !== "true");
}
function onPaperPress(event: MouseEvent): void {
    if (event.button === 0 && hunkOf(event) !== null) event.preventDefault();
}
function onPaperClick(event: MouseEvent): void {
    if (phase.value === "streaming") session.rush();
    const element = hunkOf(event);
    if (element !== null) {
        if (minimized.value) minimized.value = false;
        toggle(element);
    }
}
function onHunkKeydown(event: KeyboardEvent): void {
    const element = event.key === "Enter" || event.key === " " ? hunkOf(event) : null;
    if (element === null) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(element);
    props.editor?.view.dom.querySelector<HTMLElement>(`[role="checkbox"][data-draft-place="${element.dataset.draftPlace!}"][data-draft-hunk="${element.dataset.draftHunk!}"]`)?.focus({preventScroll: true});
}

let here = props.address;
watch(() => [props.binding, props.address] as const, () => void (here = props.address), {flush: "post"});
function park(): void {
    if (here === null) return;
    keeping = true;
    session.park(here);
    keeping = false;
}
watch(() => [props.binding, props.enabled] as const, ([binding], [before, enabled]) => {
    if (binding !== before && enabled) park();
    session.close();
    session.dismissUndo();
}, {flush: "pre"});

let lostAt = props.address;
watch(() => [props.binding, props.address, props.enabled, props.editor, props.scroller] as const, ([binding, address, enabled, editor, scroller]) => {
    if (binding === null || address === null || !enabled || editor === null || scroller === null) return;
    if (address !== lostAt) session.dismissLost();
    lostAt = address;
    session.resume(address);
}, {flush: "post", immediate: true});
onBeforeUnmount(() => session.detach());

const float = useTemplateRef<InstanceType<typeof MarkdownFloat>>("float");
const box = useTemplateRef<InstanceType<typeof MarkdownAiBox>>("box");

function toCard(): void {
    if (minimized.value) {
        minimized.value = false;
        void nextTick(toCard);
        return;
    }
    if (!docked.value || phase.value !== "prompt") float.value?.reveal();
    box.value?.focus();
}

let chasing = true;
let chase: number | null = null;
watch(phase, async (now, before) => {
    if (now === "streaming") chasing = true;
    if (now !== "review" || before !== "streaming" || kind.value !== "insert" || !chasing) return;
    await nextTick();
    float.value?.follow(true);
}, {flush: "sync"});
watch(() => (phase.value === "streaming" ? view.value : null), (now) => {
    if (now !== null && (now.text !== "" || now.kind === "insert") && chasing && chase === null) follow();
}, {flush: "post"});

// 仅在对照态（或有显式圈选切处时）随圈选切换与轻舱高度变化保距（≥34px，0px 遮挡）；prompt 态打字增高绝不擅自滚正文。
watch(
    [
        () => (listed.value && !minimized.value ? currentId.value : null),
        () => (listed.value && !minimized.value && phase.value === "review" ? dockBox.value?.height ?? 0 : 0),
        () => (phase.value === "review" ? activeDrawer.value : null),
        () => (phase.value === "review" ? expanded.value : false),
    ],
    async ([id], [beforeId]) => {
        if (id === null || (phase.value === "streaming" && !chasing)) return;
        if (phase.value === "prompt") {
            const spot = spots.value.find((item) => item.id === id);
            if (id === beforeId || spot === undefined || spot.quote === "") return;
        }
        origin = null;
        await nextTick();
        float.value?.follow();
    },
    {flush: "post"},
);

function follow(): void {
    chase = null;
    if (!chasing) return;
    const from = stepToCaret(props.editor?.view.dom, props.scroller, float.value);
    if (from === null) return;
    origin ??= from;
    chase = requestAnimationFrame(follow);
}
onBeforeUnmount(() => {
    if (chase !== null) cancelAnimationFrame(chase);
});

const mode = computed(() => (active.value ? (minimized.value ? null : "card" as const) : props.menuOpen ? "menu" as const : null));
const dockOpen = computed(() => active.value && docked.value && !minimized.value);

// 动态稿纸底留白：下限 220px，随轻舱/抽屉/大框高度实时抬高（height + 128px），章末最后一段也绝不贴底被遮。
watch(
    [() => props.scroller, () => (dockOpen.value ? dockBox.value?.height ?? 0 : 0)],
    ([scroller, height], _before, onCleanup) => {
        if (scroller === null) return;
        if (height > 0) scroller.style.setProperty("--markdown-dock-tail", `${String(Math.max(220, Math.round(height + 128)))}px`);
        else scroller.style.removeProperty("--markdown-dock-tail");
        onCleanup(() => void scroller.style.removeProperty("--markdown-dock-tail"));
    },
    {immediate: true, flush: "sync"},
);

// 松烟墨收起条仅在“未打开停底轻舱”时显现（待命 / 批注待改 / 生成中收起 / 绿笔待收 4 活态）；展开后由轻舱顶栏最右独立收起钮收回。
const dockVisible = computed(() => {
    if (!props.enabled || props.editor === null || props.scroller === null) return false;
    if (active.value && !minimized.value) return false;
    if (!active.value && (applied.value !== null || dropped.value !== null || lost.value !== null || props.chapterActive === true)) return false;
    return true;
});

function measureDockArea(): void {
    const {editor, scroller} = props;
    if (editor === null || scroller === null) return;
    const width = scroller.clientWidth;
    const height = Math.max(0, scroller.clientHeight);
    if (width === 0) {
        dockArea.value = {left: scroller.offsetLeft, top: scroller.offsetTop, width: 0, height, center: 0};
        return;
    }
    const prose = editor.view.dom.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const span = dockSpan({left: prose.left - scrollerRect.left, width: prose.width}, {width, height});
    dockArea.value = {left: scroller.offsetLeft, top: scroller.offsetTop, width, height, center: Math.round(span.left + span.width / 2)};
}

const dockObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => measureDockArea()) : null;
watch([() => props.scroller, () => props.editor, dockVisible], ([scroller, editor, visible]) => {
    dockObserver?.disconnect();
    if (!visible || scroller === null || editor === null) return;
    measureDockArea();
    dockObserver?.observe(scroller);
    dockObserver?.observe(editor.view.dom);
}, {immediate: true, flush: "post"});
onBeforeUnmount(() => dockObserver?.disconnect());

const dockClipStyle = computed(() => {
    const area = dockArea.value;
    return area.width > 0
        ? {left: `${String(area.left)}px`, top: `${String(area.top)}px`, width: `${String(area.width)}px`, height: `${String(area.height)}px`}
        : {left: "0", right: "0", top: "0", bottom: "0"};
});

const dockTrackStyle = computed(() => {
    const center = dockArea.value.center;
    return {
        left: center > 0 ? `${String(center)}px` : "50%",
    };
});

const dockBusy = computed(() => minimized.value && (phase.value === "streaming" || activeChat.value?.state === "writing"));
const dockPending = computed(() => (minimized.value ? spots.value.filter((spot) => spot.state === "ready" || spot.state === "missing").length : 0));

const dockActiveIndex = computed(() => {
    const index = spots.value.findIndex((spot) => spot.state === "writing");
    return index >= 0 ? index + 1 : Math.max(1, spots.value.length);
});

/** 平台修饰键前缀（macOS 显示 ⌘，Linux/Windows 显示 Ctrl+），与底条 Ctrl+J / ⌘J 同源。 */
const modKey = computed(() => (props.menus.keyLabel(INLINE_AI_KEY).includes("⌘") ? "⌘" : "Ctrl+"));

const undoBottomStyle = computed(() => {
    const offset = dockOpen.value && dockBox.value !== null ? Math.round(dockBox.value.height + 24) : 16;
    return {bottom: `${String(offset)}px`};
});

/** 点击松烟墨收起条展开轻舱。 */
function openFromDock(): void {
    const editor = props.editor;
    if (!props.enabled || editor === null) return;
    if (phase.value === "idle") {
        catchUpSelection(editor);
        const {from, to, empty} = editor.state.selection;
        const hasText = !empty && editor.state.doc.textBetween(from, to).trim() !== "";
        const onComment = hasText && unresolvedComments.value.some((info) => {
            const first = info.segments[0];
            const last = info.segments.at(-1);
            return first !== undefined && last !== undefined && first.from === from && last.to === to;
        });
        if (hasText && !onComment) {
            if (session.open({task: "rewrite", docked: true})) activeDrawer.value = "places";
        } else if (unresolvedComments.value.length > 0 && session.openComments(unresolvedComments.value)) {
            activeDrawer.value = "places";
            return;
        } else if (hasText) {
            if (session.open({task: "rewrite", docked: true})) activeDrawer.value = "places";
        } else {
            session.open({task: "continue", docked: true});
        }
        return;
    }
    if (minimized.value) {
        minimized.value = false;
        void nextTick(toCard);
    }
}

/** 从停底轻舱收起为松烟墨底条：有生成中或待收草稿时保留并最小化；空提示态直接收回待命底条。 */
function collapseToDock(refocusBody = true): void {
    if (!docked.value) {
        cancel();
        return;
    }
    activeDrawer.value = null;
    expanded.value = false;
    presetsOpen.value = false;
    if (phase.value === "prompt" && waiting.value === 0 && activeChat.value?.state !== "writing") {
        quit(refocusBody);
    } else {
        minimized.value = true;
        if (refocusBody) focusBody();
    }
}

function stopFromDock(): void {
    session.stop();
}

function switchToContinue(): void {
    const editor = props.editor;
    if (!props.enabled || editor === null) return;
    activeDrawer.value = null;
    session.open({task: "continue", docked: true, instruction: instruction.value});
    void nextTick(toCard);
}

function switchToComments(): void {
    if (!props.enabled || unresolvedComments.value.length === 0) return;
    const saved = instruction.value;
    if (session.openComments(unresolvedComments.value)) {
        if (saved !== "") instruction.value = saved;
        activeDrawer.value = "places";
        void nextTick(toCard);
    }
}

const target = computed(() => (view.value === null ? null : {id: view.value.id, from: view.value.from, to: view.value.to}));
const waiting = computed(() => said.value.filter((item) => item.state === "queued" || item.state === "held").length);
// 抽屉开合与 ⤢ 大框自带权威 CSS 过渡，经 MarkdownFloat ResizeObserver 逐帧贴底跟高，不并入 face 避免二次缓动拖影或裁切。
const face = computed(() => [phase.value, presetsOpen.value, failure.value, version.value, versions.value, spots.value.length, waiting.value, lost.value !== null, props.service?.picker?.needsModel.value === true].join());

/** 向跨插件避让区注册表发布轻舱、单处选区浮条或收起底条的视口矩形，供星璃悬浮球自动让位（不产生跨插件依赖）。 */
const avoidId = `inline-ai:${useId()}`;
const dockTrackEl = useTemplateRef<HTMLElement>("dockTrackEl");
const floatingCardActive = computed(() => active.value && !minimized.value && !docked.value && !away.value);

function publishAvoidZone(): void {
    const scroller = props.scroller;
    if (scroller === null || !scroller.isConnected) {
        setAvoidZone(avoidId, null);
        return;
    }
    const scrollerRect = scroller.getBoundingClientRect();
    if (scrollerRect.width <= 0 || scrollerRect.height <= 0) {
        setAvoidZone(avoidId, null);
        return;
    }
    if (dockOpen.value) {
        // 底条升起轻舱瞬间若子组件尚未回报 dockBox，先保留上一帧避让区，避免 1 tick 清零引起悬浮球抖动。
        if (dockBox.value === null) return;
        if (dockBox.value.width > 0 && dockBox.value.height > 0) {
            setAvoidZone(avoidId, {
                left: scrollerRect.left + dockBox.value.left,
                top: scrollerRect.top + dockBox.value.top,
                width: dockBox.value.width,
                height: dockBox.value.height,
            });
            return;
        }
    }
    if (floatingCardActive.value) {
        const el = float.value?.element() ?? null;
        if (el !== null) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                setAvoidZone(avoidId, {left: rect.left, top: rect.top, width: rect.width, height: rect.height});
                return;
            }
        }
    }
    if (dockVisible.value) {
        const track = dockTrackEl.value;
        const width = track?.offsetWidth ?? 0;
        const height = track?.offsetHeight ?? 0;
        if (width > 0 && height > 0) {
            const center = dockArea.value.center > 0 ? dockArea.value.center : scrollerRect.width / 2;
            setAvoidZone(avoidId, {
                left: scrollerRect.left + center - width / 2,
                top: scrollerRect.top + scrollerRect.height - 14 - height,
                width,
                height,
            });
            return;
        }
        if (track !== null) {
            const rect = track.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                setAvoidZone(avoidId, {left: rect.left, top: rect.top, width: rect.width, height: rect.height});
                return;
            }
        }
    }
    setAvoidZone(avoidId, null);
}

let avoidScrollFrame = 0;
function scheduleAvoidZonePublish(): void {
    if (typeof requestAnimationFrame !== "function") {
        publishAvoidZone();
        return;
    }
    if (avoidScrollFrame !== 0) return;
    avoidScrollFrame = requestAnimationFrame(() => {
        avoidScrollFrame = 0;
        publishAvoidZone();
    });
}
function cancelAvoidScrollFrame(): void {
    if (avoidScrollFrame !== 0) {
        cancelAnimationFrame(avoidScrollFrame);
        avoidScrollFrame = 0;
    }
}

const avoidObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => publishAvoidZone()) : null;
watch(
    [() => props.scroller, dockTrackEl, dockOpen, dockBox, dockVisible, dockArea, active, minimized, docked, away, face, opened],
    ([scroller, track]) => {
        avoidObserver?.disconnect();
        if (scroller !== null) avoidObserver?.observe(scroller);
        if (track !== null) avoidObserver?.observe(track);
        const floatEl = floatingCardActive.value ? (float.value?.element() ?? null) : null;
        if (floatEl !== null) avoidObserver?.observe(floatEl);
        publishAvoidZone();
    },
    {immediate: true, flush: "post"},
);
watch(
    [() => props.scroller, floatingCardActive],
    ([scroller, floating], _before, onCleanup) => {
        if (!floating || scroller === null) return;
        scroller.addEventListener("scroll", scheduleAvoidZonePublish, {passive: true});
        onCleanup(() => {
            scroller.removeEventListener("scroll", scheduleAvoidZonePublish);
            cancelAvoidScrollFrame();
        });
    },
    {immediate: true, flush: "post"},
);
if (typeof window !== "undefined") window.addEventListener("resize", publishAvoidZone);
onBeforeUnmount(() => {
    avoidObserver?.disconnect();
    cancelAvoidScrollFrame();
    if (typeof window !== "undefined") window.removeEventListener("resize", publishAvoidZone);
    setAvoidZone(avoidId, null);
});

function focusBody(): void {
    props.editor?.view.focus();
}
function onReveal(from: number): void {
    if (!listed.value) origin = from;
}
function discard(): void {
    const back = origin;
    session.close();
    if (back !== null && props.scroller !== null) props.scroller.scrollTop = back;
}
function collapse(): void {
    const {editor} = props;
    if (editor !== null && !editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
}
function cancel(): void {
    const fresh = spots.value.filter((spot) => spot.state === "cited");
    if (fresh.length < spots.value.length) {
        for (const spot of fresh) session.drop(spot.id);
        if (fresh.length === 0) minimized.value = true;
        else void nextTick(toCard);
        if (fresh.length === 0) focusBody();
        return;
    }
    quit();
}
function quit(refocusBody = true): void {
    const back = isEditTask(task.value) && !docked.value;
    if (listed.value) collapse();
    if (refocusBody) focusBody();
    if (back) emit("resume");
    discard();
}
function rejectAll(): void {
    collapse();
    focusBody();
    session.dropAll();
}
function restore(): void {
    session.restore();
    void nextTick(toCard);
}
function circle(): void {
    if (session.circle() && docked.value && phase.value === "prompt") {
        activeDrawer.value = "places";
    }
    void nextTick(toCard);
}
function unseen(): boolean {
    if (phase.value === "prompt" || float.value?.reveal() !== true) return false;
    box.value?.focus();
    return true;
}
function reject(): void {
    if (unseen()) return;
    if ((spots.value.length > 1 || waiting.value > 0) && currentId.value !== null) session.drop(currentId.value);
    else quit();
}
function pick(id: number): void {
    session.pick(id);
    void nextTick(() => float.value?.follow());
}
function drop(id: number): void {
    if (spots.value.length > 1) session.drop(id);
    else cancel();
}
function accept(all = false): void {
    if (!all && unseen()) return;
    const inserted = kind.value === "insert";
    keeping = true;
    const wrote = session.accept(all);
    keeping = false;
    if (!wrote || active.value) return;
    focusBody();
    if (inserted && props.editor !== null) props.editor.view.dispatch(props.editor.state.tr.scrollIntoView());
}
function undo(): void {
    session.undo();
    focusBody();
}

function handleSend(next: boolean, extra?: InlineSendExtra): void {
    const isChat = task.value === "chat";
    const hasSelectedPassages = spots.value.some((spot) => spot.state === "cited" && spot.quote !== "");
    if (session.send(next, extra)) {
        // 对话或停底无圈选提问/续写发出第 0 秒即平滑展开统一对话流，立即呈现用户泡与呼吸思考行；
        // 有圈选改稿先收起阻塞面板，若产生思考或纯回复由上方 watcher 自动展开。
        if (docked.value && (isChat || !hasSelectedPassages)) {
            activeDrawer.value = "thread";
        } else if (activeDrawer.value === "places") {
            activeDrawer.value = null;
        }
    }
}

function handleStop(): void {
    session.stop();
    if (waiting.value > 0 && docked.value) activeDrawer.value = "queue";
}

function handleSelectTask(nextTask: InlineSelectableTask): void {
    session.setTask(nextTask);
    if (nextTask === "chat" && said.value.some((item) => item.state !== "queued" && item.state !== "held")) {
        activeDrawer.value = "thread";
    }
}

function handleDockDown(): void {
    session.setDocked(true);
    if (phase.value === "prompt" && spots.value.some((spot) => spot.quote !== "")) {
        activeDrawer.value = "places";
    }
    void nextTick(toCard);
}

function handleSaveComment(): void {
    if (!session.saveAsComment()) return;
    refreshComments();
    if (unresolvedComments.value.length > 0 && session.openComments(unresolvedComments.value)) {
        activeDrawer.value = "places";
        void nextTick(toCard);
    }
}

async function handleRenew(): Promise<void> {
    if (talk === null) return;
    if (await talk.renew()) {
        session.clearChat();
        activeDrawer.value = null;
        await refreshSessions();
    }
}

async function handleSwitchSession(id: string): Promise<void> {
    if (talk === null) return;
    if (await talk.switch(id)) {
        session.clearChat();
        activeDrawer.value = null;
        await refreshSessions();
    }
}

/** 转交写作搭子：把当前选区摘录与输入框已写要求拼入 `text` 参数一并带过去（无选区且无输入时仅传文件地址）。 */
function toCompanion(includeContext = true): void {
    if (props.address === null) return;
    if (!includeContext) {
        props.menus.execute(HANDOFF_COMMAND, {addresses: [props.address]});
        return;
    }
    const quotes = spots.value
        .filter((spot) => spot.quote !== "")
        .map((spot) => `“${spot.quote}”`);
    const prompt = instruction.value.trim();
    const parts: string[] = [];
    if (quotes.length > 0) parts.push(text("ai.handoffContext", {quotes: quotes.join("、")}));
    if (prompt !== "") parts.push(prompt);
    const carried = parts.join("\n");
    props.menus.execute(HANDOFF_COMMAND, carried === "" ? {addresses: [props.address]} : {addresses: [props.address], text: carried});
    // 从停底轻舱转交写作搭子时轻柔收回底条且不抢焦点，避免展开的搭子浮窗与轻舱叠压。
    if (dockOpen.value) collapseToDock(false);
}

function openSettings(reason: InlineFailure): void {
    props.menus.execute(
        OPEN_SETTINGS_COMMAND,
        reason === "unconfigured"
            ? {section: ROLES_SECTION, focus: "main", layer: "user"}
            : {section: reason === "unusable" ? ROLES_SECTION : PROVIDERS_SECTION, layer: "user"},
    );
}

function onHiddenKeydown(event: KeyboardEvent): void {
    if (docked.value || !away.value || event.isComposing || event.keyCode === 229 || !(event.key === "Enter" || event.key === "Escape" || (event.key === " " && event.target instanceof HTMLButtonElement))) return;
    event.preventDefault();
    event.stopPropagation();
    toCard();
}

/** 逐层优雅收口（菜单已由原语先拦截）：互斥抽屉 → 大编辑框 → 松烟墨底条（或单处浮条退回/停下）。 */
function handleEscape(): void {
    if (presetsOpen.value) {
        presetsOpen.value = false;
        box.value?.focus();
        return;
    }
    if (activeDrawer.value !== null) {
        activeDrawer.value = null;
        box.value?.focus();
        return;
    }
    if (expanded.value) {
        expanded.value = false;
        box.value?.focus();
        return;
    }
    if (!docked.value) {
        if (spots.value.some((spot) => spot.state === "cited")) cancel();
        else if (phase.value === "streaming") handleStop();
        else if (phase.value === "review") reject();
        else cancel();
        return;
    }
    if (phase.value === "streaming" || activeChat.value?.state === "writing") {
        handleStop();
        return;
    }
    if (phase.value === "review" && unseen()) return;
    collapseToDock();
}

function onCardKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
        if (!event.defaultPrevented) handleEscape();
        // 无论由 PromptEditor 先消费还是此处收口，都阻断 Esc 冒泡到外层工作台，避免误退禅模式。
        event.preventDefault();
        event.stopPropagation();
        return;
    } else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp") && phase.value !== "prompt" && spots.value.length > 1) {
        session.move(event.key === "ArrowDown" ? 1 : -1);
    } else if (props.menus.keyMatches(INLINE_AI_KEY, event)) {
        if (docked.value && !minimized.value) collapseToDock();
        else toCard();
    } else {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
}

defineExpose({
    open: (request: OpenInline): boolean => {
        if (!props.enabled) return false;
        if (phase.value === "idle") return session.open(request);
        if (minimized.value) {
            minimized.value = false;
            void nextTick(toCard);
            return true;
        }
        const selection = props.editor?.state.selection;
        const elsewhere = selection !== undefined && !selection.empty && !views.value.some((item) => item.kind === "rewrite" && item.from === selection.from && selection.to === item.to);
        if (isEditTask(request.task) && elsewhere) {
            if (kind.value === "rewrite" || phase.value !== "prompt" || waiting.value > 0) {
                if (session.circle() && docked.value && phase.value === "prompt") activeDrawer.value = "places";
            } else if (!session.open({...request, instruction: request.instruction ?? instruction.value})) {
                return false;
            }
        }
        void nextTick(toCard);
        return true;
    },
    park: () => {
        if (props.enabled) park();
    },
    act: (action: InlineAiAction): void => {
        if (action === "handoff") toCompanion(false);
        else if (!props.enabled) return;
        else if (session.open({task: "rewrite"}) && isInlinePreset(action)) void nextTick(() => box.value?.fill(action));
    },
});
</script>

<template>
    <MarkdownFloat
        ref="float"
        :editor="props.editor"
        :scroller="props.scroller"
        :mode="mode"
        :target="target"
        :docked="docked"
        :reviewing="phase === 'review'"
        :face="face"
        :opened="opened"
        @reveal="onReveal"
        @away="(now) => { away = now; }"
        @dock="(measured) => { dockBox = measured; }"
    >
        <template #menu="{room}"><slot name="menu" :room="room" /></template>
        <template #card>
            <div class="markdown-inline-ai__card" @keydown.capture="onHiddenKeydown" @keydown="onCardKeydown">
                <MarkdownAiLost v-if="lost !== null" inside :lost="lost" @close="session.dismissLost()" />
                <MarkdownAiBox
                    v-if="talk !== null"
                    ref="box"
                    v-model:input="instruction"
                    v-model:presets-open="presetsOpen"
                    v-model:active-drawer="activeDrawer"
                    v-model:expanded="expanded"
                    :phase="shownPhase"
                    :task="task"
                    :beat="beat?.text ?? null"
                    :docked="docked"
                    :spots="spots"
                    :current="currentId"
                    :draft="draft"
                    :asking="asking"
                    :running="running"
                    :said="said"
                    :active-chat="activeChat"
                    :streaming-output-ready="streamingOutputReady"
                    :run-started-at="runStartedAt"
                    :window="talk.window"
                    :numbers-of="session.numbersOf"
                    :acceptable="acceptable"
                    :failure="failure"
                    :accept-blocked="acceptBlocked"
                    :full="full"
                    :too-long="tooLong"
                    :too-many="tooMany"
                    :overflow="overflow"
                    :overlap-deferred="overlapDeferred"
                    :comments="unresolvedComments.length"
                    :quiet="resumed"
                    :picker="props.service?.picker ?? null"
                    :override="override"
                    :resolved-model="resolvedModel"
                    :session-id="sessionId"
                    :session-title="sessionTitle"
                    :sessions="sessions"
                    :can-handoff="props.menus.has(HANDOFF_COMMAND)"
                    :mod-key="modKey"
                    :address="props.address"
                    @send="handleSend"
                    @cancel="cancel"
                    @collapse="collapseToDock"
                    @stop="handleStop"
                    @rush="session.rush()"
                    @accept="accept()"
                    @reject="reject"
                    @accept-all="accept(true)"
                    @reject-all="rejectAll"
                    @again="session.again()"
                    @step="session.step"
                    @move="session.move"
                    @plain="session.setPlain"
                    @pick="pick"
                    @drop="drop"
                    @hover="session.hover"
                    @note="session.setNote"
                    @take-back="(id) => void session.takeBack(id).then(toCard)"
                    @discard="(id) => void session.discard(id)"
                    @resume="() => void talk?.resume()"
                    @renew="() => void handleRenew()"
                    @switch-session="(id) => void handleSwitchSession(id)"
                    @refresh-sessions="() => void refreshSessions()"
                    @select-task="handleSelectTask"
                    @configure-model="(patch) => void talk?.configure(patch)"
                    @comments="switchToComments"
                    @continue="switchToContinue"
                    @handoff="toCompanion(true)"
                    @dock="handleDockDown"
                    @save-comment="handleSaveComment"
                    @retry-models="() => void props.service?.picker?.refresh()"
                    @settings="openSettings"
                    @escape="handleEscape"
                />
            </div>
        </template>
    </MarkdownFloat>

    <div class="markdown-inline-ai__dock-clip" :style="dockClipStyle">
        <Transition name="markdown-inline-ai-dock">
            <div v-if="dockVisible" ref="dockTrackEl" class="markdown-inline-ai__dock-track" :style="dockTrackStyle">
                <MarkdownAiDock
                    :comments="unresolvedComments.length"
                    :pending="dockPending"
                    :busy="dockBusy"
                    :active-index="dockActiveIndex"
                    :total-places="spots.length"
                    :queued="waiting"
                    :shortcut="props.menus.keyLabel(INLINE_AI_KEY)"
                    @open="openFromDock"
                    @stop="stopFromDock"
                />
            </div>
        </Transition>
    </div>

    <MarkdownAiCircle
        v-if="phase !== 'idle' && task !== 'beat' && props.editor !== null && props.scroller !== null"
        :editor="props.editor"
        :scroller="props.scroller"
        :circled="views"
        :card="() => float?.element() ?? null"
        :shortcut="props.menus.keyLabel(INLINE_AI_KEY)"
        @circle="circle"
    />

    <Transition name="markdown-inline-ai-float">
        <div v-if="applied !== null || dropped !== null" class="markdown-inline-ai__undo" :style="undoBottomStyle">
            <MarkdownAiUndo
                :kind="applied?.kind ?? 'rewrite'"
                :places="applied?.places ?? 0"
                :dropped="dropped?.places ?? 0"
                :untouched-comments="applied?.untouchedComments ?? 0"
                :shortcut="props.menus.keyLabel('Mod+Z')"
                @undo="undo"
                @restore="restore"
                @close="session.dismissUndo()"
                @hold="session.holdUndo"
            />
        </div>
        <div v-else-if="lost !== null && phase === 'idle'" class="markdown-inline-ai__undo" style="bottom: 16px">
            <MarkdownAiLost :lost="lost" @close="session.dismissLost()" />
        </div>
        <div v-else-if="away && !docked && phase !== 'idle'" class="markdown-inline-ai__undo" style="bottom: 16px">
            <MarkdownAiAway :phase="phase" @back="toCard" />
        </div>
    </Transition>
</template>

<style scoped>
.markdown-inline-ai__card {
    display: flex;
    min-height: 0;
    flex-direction: column;
}

.markdown-inline-ai__dock-clip {
    position: absolute;
    z-index: 4;
    overflow: clip;
    pointer-events: none;
    container-type: inline-size;
}

.markdown-inline-ai__dock-track {
    position: absolute;
    bottom: 14px;
    max-width: calc(100% - 28px);
    transform: translateX(-50%);
    transform-origin: center bottom;
    pointer-events: auto;
}

.markdown-inline-ai-dock-enter-active {
    transition:
        opacity var(--motion-base) var(--ease-layout) calc(var(--motion-move) * 0.34),
        transform var(--motion-move) var(--ease-layout) calc(var(--motion-move) * 0.34);
    will-change: transform, opacity;
}

.markdown-inline-ai-dock-leave-active {
    pointer-events: none;
    transition:
        opacity var(--motion-fast) var(--ease-dialog-leave),
        transform var(--motion-fast) var(--ease-dialog-leave);
    will-change: transform, opacity;
}

.markdown-inline-ai-dock-enter-from {
    opacity: 0;
    transform: translateX(-50%) translateY(6px) scale(0.97);
}

.markdown-inline-ai-dock-leave-to {
    opacity: 0;
    transform: translateX(-50%) translateY(-4px) scale(0.96);
}

.markdown-inline-ai__undo {
    position: absolute;
    right: 0;
    left: 0;
    z-index: 5;
    display: flex;
    justify-content: center;
    padding-inline: 12px;
    pointer-events: none;
}

.markdown-inline-ai__undo > * {
    pointer-events: auto;
}

.markdown-inline-ai-float-enter-active,
.markdown-inline-ai-float-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.markdown-inline-ai-float-enter-from,
.markdown-inline-ai-float-leave-to {
    opacity: 0;
    transform: translateY(6px);
}

@media (prefers-reduced-motion: reduce) {
    .markdown-inline-ai-dock-enter-from,
    .markdown-inline-ai-dock-leave-to,
    .markdown-inline-ai-float-enter-from,
    .markdown-inline-ai-float-leave-to {
        transform: translateX(-50%);
    }

    .markdown-inline-ai-float-enter-from,
    .markdown-inline-ai-float-leave-to {
        transform: none;
    }
}
</style>
