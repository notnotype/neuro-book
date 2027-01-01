<script setup lang="ts">
/** 选区菜单与改写框那一块浮层，连同刚收下后的撤回条、滚开后的提醒（同名 .md）。 */
import {listComments} from "@notnotype/nb-markdown/editor";
import type {CommentInfo} from "@notnotype/nb-markdown/editor";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {SourceMap} from "@notnotype/nb-markdown/language";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode, Schema} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, toRef, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService, InlineChapter, InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {catchUpSelection} from "../dom-selection";
import MarkdownFloat from "../float/MarkdownFloat.vue";
import {dockSpan} from "../float/place";
import {HANDOFF_COMMAND, INLINE_AI_KEY} from "./entries";
import type {InlineAiAction} from "./entries";
import {stepToCaret} from "./follow-caret";
import MarkdownAiAway from "./MarkdownAiAway.vue";
import MarkdownAiBox from "./MarkdownAiBox.vue";
import MarkdownAiCircle from "./MarkdownAiCircle.vue";
import MarkdownAiHandle from "./MarkdownAiHandle.vue";
import MarkdownAiLost from "./MarkdownAiLost.vue";
import MarkdownAiUndo from "./MarkdownAiUndo.vue";
import {isInlinePreset} from "./presets";
import {createInlineAiSession} from "./session";
import type {OpenInline} from "./session";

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
    /** 稿面最底下让出这么高：整章的稿在那里占着一条。 */
    inset: number;
    /** 整章的稿正占着底部（底框或刚收下的撤回条）：平时的小拉手先让开。 */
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
const {phase, task, beat, instruction, asking, failure, acceptBlocked, tooLong, tooMany, full, overflow, overlapDeferred, docked, spots, views, view, currentId, applied, dropped, lost, current, opened, resumed, version, versions, talk} = session;
/** 对话里说过的、正不正在写：同一部作品别处的也算。 */
const said = computed(() => talk?.said.value ?? []);
const running = computed(() => phase.value === "streaming" || talk?.running.value === true);
/** 框里的预设清单、前面说过的话开着没有。 */
const presetsOpen = ref(false);
const saidOpen = ref(false);
/** 正在写或对照时点底边拉手先把停在底部的框收下去，草稿照样留着，再点拉手升回来。 */
const minimized = ref(false);
/** 本章还没处理的批注：文档改动或换绑定时重算，拉手据此显示条数，点拉手时直接载入。 */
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
/** 停在底部的框此刻量出的位置，供底边拉手紧贴框顶正中；收起或浮在字旁时为 null。 */
const dockBox = shallowRef<{readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly areaHeight: number} | null>(null);
/** 底部框里的输入框此刻是否聚焦：同步给小拉手，让它与底框高亮外圈保持同一描边色。 */
const dockInputFocused = ref(false);
function onCardFocusIn(event: FocusEvent): void {
    dockInputFocused.value = event.target instanceof HTMLTextAreaElement;
}
function onCardFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    dockInputFocused.value = next instanceof HTMLTextAreaElement && event.currentTarget instanceof Element && event.currentTarget.contains(next);
}
/** 稿面可见区域的几何与底边拉手的水平中心。 */
const handleBox = shallowRef<{readonly left: number; readonly top: number; readonly width: number; readonly height: number; readonly center: number}>({left: 0, top: 0, width: 0, height: 0, center: 0});

/**
 * 上下都放不下、稿面被滚开了时，滚之前停在哪：不要了就滚回去；作者自己滚过（滚轮、触摸、拖滚动条、翻页键）就留在他看的地方。
 * 只认这些输入，不比较滚动值：正文变了时浏览器自己也会挪 `scrollTop`。
 */
let origin: number | null = null;
/** 正在把稿写进正文，或把它存起来换到别的文档：草稿随之收掉，收尾时靠它分辨是不是不要了。 */
let keeping = false;
/** 贴着的那一段滚出了视野。 */
const away = ref(false);
const active = computed(() => phase.value !== "idle");
watch(active, (now) => {
    presetsOpen.value = false;
    saidOpen.value = false;
    minimized.value = false;
    origin = null;
    emit("active", now);
    if (!now) emit("done", keeping);
}, {flush: "sync"});
watch(phase, (now) => {
    if (now === "idle" || now === "prompt") minimized.value = false;
}, {flush: "sync"});
watch(() => applied.value !== null || dropped.value !== null, (now) => emit("undoable", now), {flush: "sync"});
const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);
watch(() => (active.value ? props.scroller : null), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const keep = (): void => {
        origin = null;
        chasing = false;
    };
    // 点在内容上不算；点在滚动容器自己身上只有滚动条那一条算。
    const onPointerDown = (event: PointerEvent): void => {
        if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (PAGING_KEYS.has(event.key) && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) keep();
        // 焦点被点回正文时，Escape 先回到改写框：这一下多半不是要丢掉稿子。
        else if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) {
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
/** 框此刻说的是改字还是写新的：有稿看稿，没有看这句话要做的事。 */
const kind = computed(() => view.value?.kind ?? (task.value === "rewrite" ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);

/** 正看着的那一处的稿，收得了、退得了时才有。 */
const draft = computed(() => {
    const spot = spots.value.find((item) => item.id === currentId.value);
    if (spot === undefined || phase.value === "prompt" || (spot.state !== "ready" && spot.state !== "missing")) return null;
    return {
        place: spot.id, kind: view.value?.kind ?? "rewrite", missing: spot.state === "missing", version: version.value, versions: versions.value,
        accepted: accepted.value, total: view.value?.hunks.length ?? 0, length: length.value, plain: view.value?.plain ?? false, cut: current.value?.cut ?? false,
    };
});
/** 剩下的几处里还有留着的改动。 */
const acceptable = computed(() => views.value.some((item) => item.hunks.some((hunk) => hunk.accepted) || (item.kind === "insert" && item.text !== "")));
/** 停在底部、手头的几处都是正文里的字：框跟着正看着的那一处露出来。 */
const listed = computed(() => docked.value && kind.value === "rewrite");

/** 改稿画在正文里的一处改动；不在对照时没有取舍可改。 */
const hunkOf = (event: Event): HTMLElement | null => (phase.value !== "prompt" && event.target instanceof Element ? event.target.closest<HTMLElement>("[data-draft-hunk]") : null);
function toggle(element: HTMLElement): void {
    session.decide(Number(element.dataset.draftPlace), Number(element.dataset.draftHunk), element.dataset.accepted !== "true");
}
/** 按在一处改动上是在改取舍，不挪光标、不夺改写框的焦点。 */
function onPaperPress(event: MouseEvent): void {
    if (event.button === 0 && hunkOf(event) !== null) event.preventDefault();
}
function onPaperClick(event: MouseEvent): void {
    // 稿正在打字：点一下就不等了。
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
    // 改了取舍这一处会重画一遍，焦点还给它。
    props.editor?.view.dom.querySelector<HTMLElement>(`[role="checkbox"][data-draft-place="${element.dataset.draftPlace!}"][data-draft-hunk="${element.dataset.draftHunk!}"]`)?.focus({preventScroll: true});
}

/** 编辑器里此刻这份文档的地址。换文档时几个属性不是同时变的，等都换完了才更新。 */
let here = props.address;
watch(() => [props.binding, props.address] as const, () => void (here = props.address), {flush: "post"});
/** 换到别的文档之前存下没定的一份，回来再接上。要在编辑器还是这份文档时调。 */
function park(): void {
    if (here === null) return;
    keeping = true;
    session.park(here);
    keeping = false;
}
// 换文档：控件换编辑状态之前已经调过 `park`；只是藏起来时没有，在这里补。变只读、改成纯手搓：这一次作废。
// 切去别的视图时控件藏起来，绑定与“能不能用”在同一轮更新里先后没了：等属性都换完再看（`pre`），按离开之前能不能用来定存不存。
watch(() => [props.binding, props.enabled] as const, ([binding], [before, enabled]) => {
    if (binding !== before && enabled) park();
    session.close();
    session.dismissUndo();
}, {flush: "pre"});
/** 作废的那一份是哪份文档的：换到别的文档就收掉那一条，切去别的视图再回来还在。 */
let lostAt = props.address;
// 等这一轮的属性都换完再接：编辑器、滚动容器与绑定不是同时到的。
watch(() => [props.binding, props.address, props.enabled, props.editor, props.scroller] as const, ([binding, address, enabled, editor, scroller]) => {
    if (binding === null || address === null || !enabled || editor === null || scroller === null) return;
    if (address !== lostAt) session.dismissLost();
    lostAt = address;
    session.resume(address);
}, {flush: "post", immediate: true});
onBeforeUnmount(() => session.detach());

const float = useTemplateRef<InstanceType<typeof MarkdownFloat>>("float");
const box = useTemplateRef<InstanceType<typeof MarkdownAiBox>>("box");
/** 回到改写框：滚开了就滚回来，焦点放进去。 */
function toCard(): void {
    if (minimized.value) {
        minimized.value = false;
        void nextTick(toCard);
        return;
    }
    // 停在底部、还在写要求时框一直看得见，用不着滚。
    if (!docked.value || phase.value !== "prompt") float.value?.reveal();
    box.value?.focus();
}

/** 稿子快写到框、底缘那里了：稿面跟着往下走（`stepToCaret`）。作者自己滚过就不跟（`keep`），这一版写完也不再动。 */
let chasing = true;
let chase: number | null = null;
watch(phase, async (now, before) => {
    if (now === "streaming") chasing = true;
    // 接着写的稿写完了：框多出一行小字，别把刚写的末尾压住。
    if (now !== "review" || before !== "streaming" || kind.value !== "insert" || !chasing) return;
    await nextTick();
    float.value?.follow(true);
}, {flush: "sync"});
watch(() => (phase.value === "streaming" ? view.value : null), (now) => {
    // 接着写的一开始就露出光标：等字的那一会儿也看得见会写在哪儿。
    // 与刚画上去的字在同一帧里先走一步：等到下一帧，新的一行会先在框后面露一下。
    if (now !== null && (now.text !== "" || now.kind === "insert") && chasing && chase === null) follow();
}, {flush: "post"});
// 又圈了一处、打开批注清单或窗口缩窄（如 480px）导致底框长高：把圈住的当前处滚到框上方露出来，别被框盖住。
// 几处一起写：写到下一处就跟过去看，作者自己滚开了就不跟。写完从头一处看起，之后每换一处都露出来。
watch(
    [() => (listed.value && !minimized.value ? currentId.value : null), () => (listed.value && !minimized.value ? dockBox.value?.height ?? 0 : 0)],
    async ([id]) => {
        if (id === null || (phase.value === "streaming" && !chasing)) return;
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
watch(dockOpen, (now) => {
    if (!now) dockInputFocused.value = false;
}, {flush: "sync"});
// 停在底部的框打开或长高时，给稿纸底下临时垫出足够高度，让章末最后一段也能滚到框上方，不被 480px 窄窗下的底框全盖住。
watch(
    [() => props.scroller, () => (dockOpen.value ? dockBox.value?.height ?? 0 : 0)],
    ([scroller, height], _before, onCleanup) => {
        if (scroller === null) return;
        if (height > 0) scroller.style.setProperty("--markdown-dock-tail", `${String(Math.round(height + 36))}px`);
        else scroller.style.removeProperty("--markdown-dock-tail");
        onCleanup(() => void scroller.style.removeProperty("--markdown-dock-tail"));
    },
    {immediate: true, flush: "sync"},
);
const handleVisible = computed(() => {
    if (!props.enabled || props.editor === null || props.scroller === null) return false;
    if (active.value && !docked.value) return false;
    if (!active.value && (applied.value !== null || dropped.value !== null || lost.value !== null || props.chapterActive === true)) return false;
    return true;
});
function measureHandle(): void {
    const {editor, scroller} = props;
    if (editor === null || scroller === null) return;
    const width = scroller.clientWidth;
    const height = Math.max(0, scroller.clientHeight - props.inset);
    if (width === 0) {
        handleBox.value = {left: scroller.offsetLeft, top: scroller.offsetTop, width: 0, height, center: 0};
        return;
    }
    const prose = editor.view.dom.getBoundingClientRect();
    const origin = scroller.getBoundingClientRect();
    const span = dockSpan({left: prose.left - origin.left, width: prose.width}, {width, height});
    handleBox.value = {left: scroller.offsetLeft, top: scroller.offsetTop, width, height, center: Math.round(span.left + span.width / 2)};
}
const handleObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => measureHandle()) : null;
watch([() => props.scroller, () => props.editor, () => props.inset, handleVisible], ([scroller, editor, , visible]) => {
    handleObserver?.disconnect();
    if (!visible || scroller === null || editor === null) return;
    measureHandle();
    handleObserver?.observe(scroller);
    handleObserver?.observe(editor.view.dom);
}, {immediate: true, flush: "post"});
onBeforeUnmount(() => handleObserver?.disconnect());
const handleClipStyle = computed(() => {
    const area = handleBox.value;
    return area.width > 0
        ? {left: `${String(area.left)}px`, top: `${String(area.top)}px`, width: `${String(area.width)}px`, height: `${String(area.height)}px`}
        : {left: "0", right: "0", top: "0", bottom: `${String(props.inset)}px`};
});
const handleTrackStyle = computed(() => {
    const dock = dockOpen.value ? dockBox.value : null;
    const center = dock !== null ? Math.round(dock.left + dock.width / 2) : handleBox.value.center;
    const lift = dock !== null ? Math.max(0, dock.areaHeight - dock.top) : 0;
    return {
        left: center > 0 ? `${String(center)}px` : "50%",
        transform: `translateX(-50%) translateY(${String(-lift)}px)`,
    };
});
/** 点底边半圆小拉手：平时升起底部行内编辑器（选着字就是第一处；没选字但有未处理批注则载入批注；否则可接着写或再去选字）；打开后点它收起。 */
function toggleHandle(): void {
    const editor = props.editor;
    if (!props.enabled || editor === null) return;
    if (phase.value === "idle") {
        catchUpSelection(editor);
        const {from, to, empty} = editor.state.selection;
        const hasText = !empty && editor.state.doc.textBetween(from, to).trim() !== "";
        // 刚标完批注按回车存下时，选区仍停在这条批注上；此时点显示着条数的拉手应载入所有未处理批注，不丢意见。
        const onComment = hasText && unresolvedComments.value.some((info) => {
            const first = info.segments[0];
            const last = info.segments.at(-1);
            return first !== undefined && last !== undefined && first.from === from && last.to === to;
        });
        if (hasText && !onComment) session.open({task: "rewrite", docked: true});
        else if (unresolvedComments.value.length > 0 && session.openComments(unresolvedComments.value)) return;
        else if (hasText) session.open({task: "rewrite", docked: true});
        else session.open({task: "continue", docked: true});
        return;
    }
    if (!docked.value) return;
    if (minimized.value) {
        minimized.value = false;
        void nextTick(toCard);
        return;
    }
    if (phase.value === "prompt") cancel();
    else {
        minimized.value = true;
        focusBody();
    }
}
/** 有未处理批注打开了批注清单时，允许一键切回“接着写”，不卡在批注清单里；保留已敲下的提示词。 */
function switchToContinue(): void {
    const editor = props.editor;
    if (!props.enabled || editor === null) return;
    session.open({task: "continue", docked: true, instruction: instruction.value});
    void nextTick(toCard);
}
/** 底部“接着写”且本章有未处理批注时，允许一键切回批注清单。 */
function switchToComments(): void {
    if (!props.enabled || unresolvedComments.value.length === 0) return;
    const saved = instruction.value;
    if (session.openComments(unresolvedComments.value)) {
        if (saved !== "") instruction.value = saved;
        void nextTick(toCard);
    }
}
const target = computed(() => (view.value === null ? null : {id: view.value.id, from: view.value.from, to: view.value.to}));
/** 排着、留着的话有几句。 */
const waiting = computed(() => said.value.filter((item) => item.state === "queued" || item.state === "held").length);
/** 框此刻是哪一副样子：变了就从现在的大小变形过去。边写边长、打字折行不在里面，当即到位。 */
const face = computed(() => [phase.value, presetsOpen.value, saidOpen.value, failure.value, version.value, versions.value, spots.value.length, waiting.value, lost.value !== null].join());

/**
 * 同步聚焦：退回选区菜单的那一刻菜单要认得出焦点已在正文，两块才是同一块在变形。编辑器自带的 `focus` 命令晚一帧，中间会先收起再出现。
 */
function focusBody(): void {
    props.editor?.view.focus();
}
function onReveal(from: number): void {
    // 几处之间跳着看的，退回以后没有“原来的地方”可回。
    if (!listed.value) origin = from;
}
/** 不要这份草稿了：正文与滚动位置都回到打开之前。 */
function discard(): void {
    const back = origin;
    session.close();
    if (back !== null && props.scroller !== null) props.scroller.scrollTop = back;
}
/** 圈了几处时没有哪一处是“刚才选着的”：选区收成光标，选区菜单不跟着冒出来。 */
function collapse(): void {
    const {editor} = props;
    if (editor !== null && !editor.state.selection.empty) editor.commands.setTextSelection(editor.state.selection.to);
}
/**
 * 从框里退出来。手头还有等着收的、排着的话时只去掉刚引用的几处，再按一次把框收下去：那些话还要用。只有一处时变回选区菜单。
 */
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
/** 整轮都不要了。只有一处时变回选区菜单。 */
function quit(): void {
    const back = task.value === "rewrite" && !docked.value;
    if (listed.value) collapse();
    focusBody();
    if (back) emit("resume");
    discard();
}
/** 剩下的几处全退回：点一下就都没了，撤回条留着时还能找回来。 */
function rejectAll(): void {
    collapse();
    focusBody();
    session.dropAll();
}
function restore(): void {
    session.restore();
    void nextTick(toCard);
}
/** 把刚选的字也圈上，接着写要求。 */
function circle(): void {
    session.circle();
    void nextTick(toCard);
}
/** 要收、要退的字此刻一行都没露着：不收也不退，这一下只滚回去。 */
function unseen(): boolean {
    if (phase.value === "prompt" || float.value?.reveal() !== true) return false;
    box.value?.focus();
    return true;
}
/** 退回正看着的这一处；还有别的几处没定就换到下一处。 */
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
    // 还有没定的几处：框还在，焦点留在框里。
    if (!wrote || active.value) return;
    focusBody();
    // 新稿的末尾可能在视野外：露出来，已经看得见时不动。
    if (inserted && props.editor !== null) props.editor.view.dispatch(props.editor.state.tr.scrollIntoView());
}
function undo(): void {
    session.undo();
    focusBody();
}
/** 只把这一章作为引用放进写作搭子的输入框，说什么、发不发由作者决定。 */
function toCompanion(): void {
    if (props.address !== null) props.menus.execute(HANDOFF_COMMAND, {addresses: [props.address]});
}
function openSettings(reason: InlineFailure): void {
    // 没选模型：停在“主力”那一行。
    props.menus.execute(OPEN_SETTINGS_COMMAND, reason === "unconfigured" ? {section: ROLES_SECTION, focus: "main", layer: "user"} : {section: reason === "unusable" ? ROLES_SECTION : PROVIDERS_SECTION, layer: "user"});
}
/** 框随那一段滚出视野、藏着时，焦点还在里面：看不见的时候不收下、不丢掉，这一下只滚回去。框还露着时由 `unseen` 管。 */
function onHiddenKeydown(event: KeyboardEvent): void {
    if (docked.value || !away.value || event.isComposing || !(event.key === "Enter" || event.key === "Escape" || (event.key === " " && event.target instanceof HTMLButtonElement))) return;
    event.preventDefault();
    event.stopPropagation();
    toCard();
}
/** 改写框里的按键：Esc 退一步（正在写时停下，否则不要了），再按一次 Ctrl+J 回到输入框，不让浏览器拿它去开下载记录。 */
function onCardKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        if (presetsOpen.value || saidOpen.value) {
            presetsOpen.value = false;
            saidOpen.value = false;
            box.value?.focus();
        } else if (spots.value.some((spot) => spot.state === "cited")) cancel();
        else if (phase.value === "streaming") session.stop();
        else if (phase.value === "review") reject();
        else cancel();
    } else if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp") && phase.value !== "prompt" && spots.value.length > 1) session.move(event.key === "ArrowDown" ? 1 : -1);
    else if (props.menus.keyMatches(INLINE_AI_KEY, event)) toCard();
    else return;
    event.preventDefault();
    event.stopPropagation();
}

defineExpose({
    /**
     * 开一轮。已经有一轮时不另开，回到它的框里：作者接着打的字不能落进正文。又选了别的字时，那几个字也引用进来，盖着刚引用的就换掉它；写新稿的要求
     * 还没发时换成改这几个字，写了一半的话带着走。开不了返回 false。
     */
    open: (request: OpenInline): boolean => {
        if (!props.enabled) return false;
        if (phase.value === "idle") return session.open(request);
        const selection = props.editor?.state.selection;
        // 正好是圈着的那几个字时只是回到框里；圈着的字里再选一小段是要圈小一点。
        const elsewhere = selection !== undefined && !selection.empty && !views.value.some((item) => item.kind === "rewrite" && item.from === selection.from && selection.to === item.to);
        if (request.task === "rewrite" && elsewhere) {
            // 正在写、等着收、有话排着时也一样：新选的字是下一句话要说的。
            if (kind.value === "rewrite" || phase.value !== "prompt" || waiting.value > 0) session.circle();
            else if (!session.open({...request, instruction: request.instruction ?? instruction.value})) return false;
        }
        void nextTick(toCard);
        return true;
    },
    /** 见 `park`。 */
    park: () => {
        if (props.enabled) park();
    },
    /** 选区菜单里点了一项。 */
    act: (action: InlineAiAction): void => {
        if (action === "handoff") toCompanion();
        else if (!props.enabled) return;
        // 预设只填字：打开改写框后由它自己写进去，Ctrl+Z 才退得回。
        else if (session.open({task: "rewrite"}) && isInlinePreset(action)) void nextTick(() => box.value?.fill(action));
    },
});
</script>

<template>
    <MarkdownFloat ref="float" :editor="props.editor" :scroller="props.scroller" :mode="mode" :target="target" :docked="docked" :reviewing="phase === 'review'" :face="face" :opened="opened" :inset="props.inset" @reveal="onReveal" @away="(now) => { away = now; }" @dock="(box) => { dockBox = box; }">
        <template #menu="{room}"><slot name="menu" :room="room" /></template>
        <template #card>
            <div class="markdown-inline-ai__card" @keydown.capture="onHiddenKeydown" @keydown="onCardKeydown" @focusin="onCardFocusIn" @focusout="onCardFocusOut">
                <MarkdownAiLost v-if="lost !== null" inside :lost="lost" @close="session.dismissLost()" />
                <MarkdownAiBox
                    v-if="phase !== 'idle' && talk !== null"
                    ref="box"
                    v-model:input="instruction"
                    v-model:presets-open="presetsOpen"
                    v-model:said-open="saidOpen"
                    :phase="phase"
                    :task="task"
                    :beat="beat?.text ?? null"
                    :docked="docked"
                    :spots="spots"
                    :current="currentId"
                    :draft="draft"
                    :asking="asking"
                    :running="running"
                    :said="said"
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
                    :comments="docked && spots.length <= 1 && task === 'continue' ? unresolvedComments.length : 0"
                    :quiet="resumed"
                    @send="session.send"
                    @cancel="cancel"
                    @stop="session.stop()"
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
                    @note="session.setNote"
                    @take-back="(id) => void session.takeBack(id).then(toCard)"
                    @discard="(id) => void session.discard(id)"
                    @resume="() => void talk?.resume()"
                    @renew="() => void talk?.renew()"
                    @comments="switchToComments"
                    @continue="switchToContinue"
                    @settings="openSettings"
                />
            </div>
        </template>
    </MarkdownFloat>
    <div v-if="handleVisible" class="markdown-inline-ai__handle-clip" :style="handleClipStyle">
        <div class="markdown-inline-ai__handle-track" :style="handleTrackStyle">
            <MarkdownAiHandle
                :open="dockOpen"
                :focused="dockInputFocused"
                :comments="unresolvedComments.length"
                :pending="minimized ? spots.length : 0"
                :busy="minimized && phase === 'streaming'"
                :shortcut="props.menus.keyLabel(INLINE_AI_KEY)"
                @toggle="toggleHandle"
            />
        </div>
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
        <div v-if="applied !== null || dropped !== null" class="markdown-inline-ai__undo" :style="{bottom: `${String(16 + props.inset)}px`}">
            <MarkdownAiUndo :kind="applied?.kind ?? 'rewrite'" :places="applied?.places ?? 0" :dropped="dropped?.places ?? 0" :untouched-comments="applied?.untouchedComments ?? 0" :shortcut="props.menus.keyLabel('Mod+Z')" @undo="undo" @restore="restore" @close="session.dismissUndo()" @hold="session.holdUndo" />
        </div>
        <div v-else-if="lost !== null && phase === 'idle'" class="markdown-inline-ai__undo" :style="{bottom: `${String(16 + props.inset)}px`}">
            <MarkdownAiLost :lost="lost" @close="session.dismissLost()" />
        </div>
        <div v-else-if="away && !docked && phase !== 'idle'" class="markdown-inline-ai__undo" :style="{bottom: `${String(16 + props.inset)}px`}">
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

.markdown-inline-ai__handle-clip {
    position: absolute;
    z-index: 4;
    overflow: clip;
    pointer-events: none;
}

.markdown-inline-ai__handle-track {
    position: absolute;
    bottom: 0;
    pointer-events: auto;
    transition: transform var(--motion-move) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .markdown-inline-ai__handle-track {
        transition: none;
    }
}

.markdown-inline-ai__undo {
    position: absolute;
    right: 0;
    left: 0;
    z-index: 2;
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
</style>
