<script setup lang="ts">
/** 选区菜单与改写框那一块浮层，连同刚收下后的撤回条、滚开后的提醒（同名 .md）。 */
import type {Editor} from "@tiptap/core";
import {computed, nextTick, onBeforeUnmount, ref, toRef, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService, InlineChapter, InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownFloat from "../float/MarkdownFloat.vue";
import {HANDOFF_COMMAND, INLINE_AI_KEY} from "./entries";
import type {InlineAiAction} from "./entries";
import MarkdownAiAway from "./MarkdownAiAway.vue";
import MarkdownAiBar from "./MarkdownAiBar.vue";
import MarkdownAiLost from "./MarkdownAiLost.vue";
import MarkdownAiPrompt from "./MarkdownAiPrompt.vue";
import MarkdownAiReview from "./MarkdownAiReview.vue";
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

const session = createInlineAiSession({
    editor: () => props.editor,
    service: props.service,
    chapter: toRef(props, "chapter"),
    labels: () => ({keepOriginal: text("ai.hunkReject"), takeChange: text("ai.hunkAccept")}),
    onBlocked: () => float.value?.nudge(),
});
const {phase, task, beat, instruction, refinement, asking, failure, tooLong, view, applied, lost, current, opened, resumed, version, versions} = session;
/** 改写框里的预设清单开着没有。 */
const presetsOpen = ref(false);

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
    origin = null;
    emit("active", now);
    if (!now) emit("done", keeping);
}, {flush: "sync"});
watch(() => applied.value !== null, (now) => emit("undoable", now), {flush: "sync"});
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
        else if (event.key === "Escape" && !event.isComposing) {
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
const kind = computed(() => (task.value === "rewrite" ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);

/** 改稿画在正文里的一处改动；不在对照时没有取舍可改。 */
const hunkOf = (event: Event): HTMLElement | null => (phase.value === "review" && event.target instanceof Element ? event.target.closest<HTMLElement>("[data-draft-hunk]") : null);
function toggle(element: HTMLElement): void {
    session.decide(Number(element.dataset.draftHunk), element.dataset.accepted !== "true");
}
/** 按在一处改动上是在改取舍，不挪光标、不夺改写框的焦点。 */
function onPaperPress(event: MouseEvent): void {
    if (event.button === 0 && hunkOf(event) !== null) event.preventDefault();
}
function onPaperClick(event: MouseEvent): void {
    // 稿正在打字：点一下就不等了。
    if (phase.value === "streaming") session.rush();
    const element = hunkOf(event);
    if (element !== null) toggle(element);
}
function onHunkKeydown(event: KeyboardEvent): void {
    const element = event.key === "Enter" || event.key === " " ? hunkOf(event) : null;
    if (element === null) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(element);
    // 改了取舍这一处会重画一遍，焦点还给它。
    props.editor?.view.dom.querySelector<HTMLElement>(`[role="checkbox"][data-draft-hunk="${element.dataset.draftHunk!}"]`)?.focus({preventScroll: true});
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
onBeforeUnmount(() => session.close());

const float = useTemplateRef<InstanceType<typeof MarkdownFloat>>("float");
const promptCard = useTemplateRef<InstanceType<typeof MarkdownAiPrompt>>("promptCard");
const bar = useTemplateRef<InstanceType<typeof MarkdownAiBar>>("bar");
/** 回到改写框：滚开了就滚回来，焦点放进去。 */
function toCard(): void {
    float.value?.reveal();
    (promptCard.value ?? bar.value)?.focus();
}

/**
 * 稿子写到框下面、底缘下面去了：稿面跟着往下走，一帧走剩下的一小截，看着是滑过去的。作者自己滚过就不跟（`keep`），这一版写完也不再动。
 */
let chasing = true;
let chase: number | null = null;
watch(phase, (now) => {
    if (now === "streaming") chasing = true;
}, {flush: "sync"});
watch(() => (phase.value === "streaming" && kind.value === "rewrite" ? view.value : null), (now) => {
    if (now !== null && now.text !== "" && chasing) chase ??= requestAnimationFrame(follow);
}, {flush: "post"});
function follow(): void {
    chase = null;
    const {scroller, editor} = props;
    const caret = editor?.view.dom.querySelector(".nb-inline-draft-caret");
    if (scroller === null || caret == null || !chasing) return;
    const rest = float.value?.hiddenBelow(caret.getBoundingClientRect().bottom) ?? 0;
    if (rest < 1) return;
    origin ??= scroller.scrollTop;
    scroller.scrollTop += Math.max(1, rest * 0.18);
    chase = requestAnimationFrame(follow);
}
onBeforeUnmount(() => {
    if (chase !== null) cancelAnimationFrame(chase);
});

const mode = computed(() => (active.value ? "card" as const : props.menuOpen ? "menu" as const : null));
const target = computed(() => (view.value === null ? null : {from: view.value.from, to: view.value.to}));
/** 改写框此刻是哪一副样子：变了就从现在的大小变形过去。边写边长、打字折行不在里面，当即到位。 */
const face = computed(() => [phase.value, presetsOpen.value, failure.value, version.value, versions.value].join());

/**
 * 同步聚焦：退回选区菜单的那一刻菜单要认得出焦点已在正文，两块才是同一块在变形。编辑器自带的 `focus` 命令晚一帧，中间会先收起再出现。
 */
function focusBody(): void {
    props.editor?.view.focus();
}
function onReveal(from: number): void {
    origin = from;
}
/** 不要这份草稿了：正文与滚动位置都回到打开之前。 */
function discard(): void {
    const back = origin;
    session.close();
    if (back !== null && props.scroller !== null) props.scroller.scrollTop = back;
}
function cancel(): void {
    const rewriting = task.value === "rewrite";
    focusBody();
    if (rewriting) emit("resume");
    discard();
}
function accept(): void {
    const inserted = task.value !== "rewrite";
    keeping = true;
    const wrote = session.accept();
    keeping = false;
    if (!wrote) return;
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
    props.menus.execute(OPEN_SETTINGS_COMMAND, {section: reason === "unconfigured" ? ROLES_SECTION : PROVIDERS_SECTION});
}
/** 框随那一段滚出视野、藏着时，焦点还在里面：看不见的时候不收下、不丢掉，这一下只滚回去。 */
function onHiddenKeydown(event: KeyboardEvent): void {
    if (!away.value || event.isComposing || !(event.key === "Enter" || event.key === "Escape" || (event.key === " " && event.target instanceof HTMLButtonElement))) return;
    event.preventDefault();
    event.stopPropagation();
    toCard();
}
/** 改写框里的按键：Esc 退一步（正在写时停下，否则不要了），再按一次 Ctrl+J 回到输入框，不让浏览器拿它去开下载记录。 */
function onCardKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        if (presetsOpen.value) {
            presetsOpen.value = false;
            promptCard.value?.focus();
        } else if (phase.value === "streaming") session.stop();
        else cancel();
    } else if (props.menus.keyMatches(INLINE_AI_KEY, event)) toCard();
    else return;
    event.preventDefault();
    event.stopPropagation();
}

defineExpose({
    /**
     * 开一份草稿。已经有一份时不另开，回到它的框里：作者接着打的字不能落进正文。只有还在写要求、又选了别的字时换过去，写了一半的话带着走。
     * 开不了返回 false。
     */
    open: (request: OpenInline): boolean => {
        if (!props.enabled) return false;
        if (phase.value === "idle") return session.open(request);
        const selection = props.editor?.state.selection;
        const elsewhere = selection !== undefined && !selection.empty && (selection.from !== view.value?.from || selection.to !== view.value?.to);
        if (phase.value !== "prompt" || request.task !== "rewrite" || !elsewhere) {
            toCard();
            return true;
        }
        const switched = session.open({...request, instruction: request.instruction ?? instruction.value});
        if (switched) void nextTick(toCard);
        return switched;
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
        else if (session.open({task: "rewrite"}) && isInlinePreset(action)) void nextTick(() => promptCard.value?.fill(action));
    },
});
</script>

<template>
    <MarkdownFloat ref="float" :editor="props.editor" :scroller="props.scroller" :mode="mode" :target="target" :face="face" :opened="opened" @reveal="onReveal" @away="(now) => { away = now; }">
        <template #menu="{room}"><slot name="menu" :room="room" /></template>
        <template #card>
            <div class="markdown-inline-ai__card" @keydown.capture="onHiddenKeydown" @keydown="onCardKeydown">
                <MarkdownAiPrompt
                    v-if="phase === 'prompt'"
                    ref="promptCard"
                    v-model:instruction="instruction"
                    v-model:presets-open="presetsOpen"
                    :task="task"
                    :beat="beat?.text ?? null"
                    :failure="failure"
                    :too-long="tooLong"
                    :quiet="resumed"
                    @submit="session.generate()"
                    @cancel="cancel"
                    @settings="openSettings"
                />
                <template v-else>
                    <MarkdownAiReview v-if="kind === 'insert'" :streaming="phase === 'streaming'" :lines="view?.lines ?? []" :prose="view?.prose ?? false" :version="version" />
                    <MarkdownAiBar
                        ref="bar"
                        v-model:refinement="refinement"
                        :kind="kind"
                        :streaming="phase === 'streaming'"
                        :request="asking || (beat?.text ?? '')"
                        :version="version"
                        :versions="versions"
                        :accepted="accepted"
                        :total="view?.hunks.length ?? 0"
                        :length="length"
                        :plain="view?.plain ?? false"
                        :cut="current?.cut ?? false"
                        :failure="failure"
                        :quiet="resumed"
                        @stop="session.stop()"
                        @rush="session.rush()"
                        @accept="accept"
                        @reject="cancel"
                        @again="session.generate()"
                        @refine="session.generate(refinement)"
                        @step="session.step"
                        @plain="session.setPlain"
                        @settings="openSettings"
                    />
                </template>
            </div>
        </template>
    </MarkdownFloat>
    <Transition name="markdown-inline-ai-float">
        <div v-if="applied !== null" class="markdown-inline-ai__undo">
            <MarkdownAiUndo :kind="applied === 'rewrite' ? 'rewrite' : 'insert'" :shortcut="props.menus.keyLabel('Mod+Z')" @undo="undo" @close="session.dismissUndo()" @hold="session.holdUndo" />
        </div>
        <div v-else-if="lost !== null" class="markdown-inline-ai__undo">
            <MarkdownAiLost :lost="lost" @close="session.dismissLost()" />
        </div>
        <div v-else-if="away && phase !== 'idle'" class="markdown-inline-ai__undo">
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

.markdown-inline-ai__undo {
    position: absolute;
    right: 0;
    bottom: 16px;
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
