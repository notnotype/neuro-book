<script setup lang="ts">
/** 正文里的 AI 一层（同名 .md）：把一次改稿的几张界面放进草稿下面的位置，连同刚采纳后的撤回条。 */
import type {Editor} from "@tiptap/core";
import {computed, nextTick, onBeforeUnmount, toRef, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService, InlineChapter, InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import {HANDOFF_COMMAND} from "./entries";
import type {InlineAiAction} from "./entries";
import MarkdownAiPrompt from "./MarkdownAiPrompt.vue";
import MarkdownAiReview from "./MarkdownAiReview.vue";
import MarkdownAiUndo from "./MarkdownAiUndo.vue";
import {createInlineAiSession} from "./session";
import type {OpenInline} from "./session";

const props = defineProps<{
    editor: Editor | null;
    /** 稿面的滚动容器。 */
    scroller: HTMLElement | null;
    menus: EditorMenus;
    service: InlineAiService;
    /** 此刻能不能用：可写、作者没选纯手搓。变成假时这一次作废。 */
    enabled: boolean;
    binding: string | null;
    chapter: InlineChapter | null;
    /** 正在编辑的文件的地址；控件藏着时为 null。 */
    address: string | null;
}>();
const emit = defineEmits<{
    (event: "active", active: boolean): void;
    /** 撤回条出现、收起。 */
    (event: "undoable", undoable: boolean): void;
    /** 一次改稿收尾了；`wrote` 是写进了正文。 */
    (event: "done", wrote: boolean): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

/** 作为挂件排在草稿下面；里面的界面由下面的 Teleport 放进来。 */
const host = document.createElement("div");
host.className = "nb-inline-draft-host";
host.dataset.inlineDraftHost = "";
// 滚进视野时底下多留一段：稿面右下角浮着收起的搭子（约 50px，离底 14px），窄屏上会压住最后一行的按钮。
host.style.scrollMarginBlockEnd = "76px";

const session = createInlineAiSession({
    editor: () => props.editor,
    service: props.service,
    chapter: toRef(props, "chapter"),
    host,
    labels: () => ({accept: text("ai.hunkAccept"), reject: text("ai.hunkReject")}),
});
const {phase, task, beat, instruction, contexts, caution, failure, tooLong, view, applied, current, version, versions} = session;

/** 正在把稿写进正文：草稿随写入收掉，收尾时靠它分辨是写了还是不要了。 */
let accepting = false;
const active = computed(() => phase.value !== "idle");
watch(active, (now) => {
    emit("active", now);
    if (!now) emit("done", accepting);
}, {flush: "sync"});
watch(() => applied.value !== null, (now) => emit("undoable", now), {flush: "sync"});
/**
 * 打开草稿前稿面停在哪。靠近屏幕底部时为了露出界面会往下滚，不要了就滚回去；作者自己滚过（滚轮、触摸、拖滚动条、翻页键）就留在他看的地方。
 * 只认这些输入，不比较滚动值：正文长高、缩短时浏览器自己也会挪 `scrollTop`。
 */
let origin: number | null = null;
watch(active, (now) => {
    origin = now ? (props.scroller?.scrollTop ?? null) : null;
}, {flush: "sync"});
const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);
watch(() => (active.value ? props.scroller : null), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const keep = (): void => void (origin = null);
    // 点在内容上不算；点在滚动容器自己身上只有滚动条那一条算。
    const onPointerDown = (event: PointerEvent): void => {
        if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (PAGING_KEYS.has(event.key) && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) keep();
    };
    scroller.addEventListener("wheel", keep, {passive: true});
    scroller.addEventListener("touchmove", keep, {passive: true});
    scroller.addEventListener("pointerdown", onPointerDown);
    scroller.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
        scroller.removeEventListener("wheel", keep);
        scroller.removeEventListener("touchmove", keep);
        scroller.removeEventListener("pointerdown", onPointerDown);
        scroller.removeEventListener("keydown", onKeyDown);
    });
}, {flush: "sync"});
/** 不要这份草稿了：正文与滚动位置都回到打开之前。 */
function discard(): void {
    const back = origin;
    session.close();
    if (back !== null && props.scroller !== null) props.scroller.scrollTop = back;
}
const kind = computed(() => (task.value === "rewrite" ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);
const handoff = computed(() => props.menus.has(HANDOFF_COMMAND));

// 换文档、变只读、改成纯手搓：这一次作废。控件在存下编辑状态之前已经收掉草稿，这里再收一次不改什么。
watch(() => [props.binding, props.enabled] as const, () => {
    session.close();
    session.dismissUndo();
}, {flush: "sync"});
onBeforeUnmount(() => session.close());

const promptCard = useTemplateRef<InstanceType<typeof MarkdownAiPrompt>>("promptCard");
/** 界面换了一张或长高了：整张露出来，已经看得见时不动。 */
watch(phase, async (now) => {
    if (now === "idle") return;
    await nextTick();
    if (now === "prompt") promptCard.value?.focus();
    host.scrollIntoView({block: "nearest"});
});

// 边写边变长时跟着往下滚，正在写的那几行与“停下”一直看得见；作者自己滚过（回头看前文）就不再跟，直到下一次生成。
watch(() => (phase.value === "streaming" ? props.editor : null), (editor, _before, onCleanup) => {
    if (editor === null || typeof ResizeObserver !== "function") return;
    const dom = editor.view.dom;
    const observer = new ResizeObserver(() => host.scrollIntoView({block: "nearest"}));
    const leave = (): void => observer.disconnect();
    observer.observe(dom);
    const events = ["wheel", "touchmove"] as const;
    for (const event of events) dom.addEventListener(event, leave, {passive: true});
    onCleanup(() => {
        observer.disconnect();
        for (const event of events) dom.removeEventListener(event, leave);
    });
});

function focusBody(): void {
    props.editor?.commands.focus(null, {scrollIntoView: false});
}
function close(): void {
    discard();
    focusBody();
}
function accept(): void {
    accepting = true;
    const wrote = session.accept();
    accepting = false;
    if (wrote) focusBody();
}
function undo(): void {
    session.undo();
    focusBody();
}
/** 只把这一章作为引用放进写作搭子的输入框，说什么、发不发由作者决定。 */
/** 写好的要求跟着引用一起交过去；选区菜单直接转交时没有要求。 */
function toCompanion(): void {
    const typed = phase.value === "idle" ? "" : instruction.value.trim();
    discard();
    if (props.address !== null) props.menus.execute(HANDOFF_COMMAND, {addresses: [props.address], ...(typed === "" ? {} : {text: typed})});
}
function openSettings(reason: InlineFailure): void {
    props.menus.execute(OPEN_SETTINGS_COMMAND, {section: reason === "unconfigured" ? ROLES_SECTION : PROVIDERS_SECTION});
}

defineExpose({
    /** 开一份草稿；已经开着时把焦点放回输入框，不丢写了一半的要求。开不了返回 false。 */
    open: (request: OpenInline): boolean => {
        if (!props.enabled) return false;
        if (phase.value === "prompt" && request.start !== true) {
            promptCard.value?.focus();
            return true;
        }
        return phase.value === "idle" && session.open(request);
    },
    /** 选区菜单里点了一项。 */
    act: (action: InlineAiAction): void => {
        if (action === "handoff") toCompanion();
        else if (props.enabled) session.open({task: "rewrite", instruction: action === "expand" ? text("ai.expandPreset") : action === "tone" ? text("ai.tonePreset") : ""});
    },
});
</script>

<template>
    <Teleport :to="host">
        <MarkdownAiPrompt
            v-if="phase === 'prompt'"
            ref="promptCard"
            v-model:instruction="instruction"
            :task="task"
            :beat="beat?.text ?? null"
            :contexts="contexts"
            :caution="caution"
            :failure="failure"
            :too-long="tooLong"
            :handoff="handoff"
            @submit="session.generate()"
            @cancel="close"
            @toggle="session.toggle"
            @handoff="toCompanion"
            @settings="openSettings"
        />
        <MarkdownAiReview
            v-else-if="phase !== 'idle'"
            :kind="kind"
            :streaming="phase === 'streaming'"
            :version="version"
            :versions="versions"
            :accepted="accepted"
            :total="view?.hunks.length ?? 0"
            :length="length"
            :cut="current?.cut ?? false"
            :failure="failure"
            :handoff="handoff"
            @stop="session.stop()"
            @accept="accept"
            @reject="close"
            @again="session.generate()"
            @refine="session.generate"
            @step="session.step"
            @handoff="toCompanion"
            @settings="openSettings"
        />
    </Teleport>
    <Transition name="markdown-inline-ai-float">
        <div v-if="applied !== null" class="markdown-inline-ai__undo">
            <MarkdownAiUndo :kind="applied === 'rewrite' ? 'rewrite' : 'insert'" :shortcut="props.menus.keyLabel('Mod+Z')" @undo="undo" @close="session.dismissUndo()" @hold="session.holdUndo" />
        </div>
    </Transition>
</template>

<style scoped>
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
