<script setup lang="ts">
/** 正文里的 AI 一层（同名 .md）：把一次改稿的几张界面放进草稿下面的位置，连同刚采纳后的撤回条。 */
import type {Editor} from "@tiptap/core";
import {computed, effectScope, nextTick, onBeforeUnmount, onScopeDispose, shallowRef, useTemplateRef, watch} from "vue";
import type {EffectScope} from "vue";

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
    menus: EditorMenus;
    service: InlineAiService;
    readonly: boolean;
    binding: string | null;
    /** 正在编辑的文件的地址；控件藏着时为 null。 */
    address: string | null;
}>();
const emit = defineEmits<{(event: "active", active: boolean): void}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");

/** 作为挂件排在草稿下面；里面的界面由下面的 Teleport 放进来。 */
const host = document.createElement("div");
host.className = "nb-inline-draft-host";
host.dataset.inlineDraftHost = "";

const enabled = computed(() => props.binding !== null && !props.readonly && props.service.assist.value !== "manual");
/** 作者选了纯手搓、文件只读时不必读这一章的剧情。 */
const address = computed(() => (enabled.value ? props.address : null));
const chapter = shallowRef<InlineChapter | null>(null);
let chapterScope: EffectScope | null = null;
watch(() => props.service.chapterSource.value, (source) => {
    chapterScope?.stop();
    chapterScope = null;
    chapter.value = null;
    if (source === null) return;
    chapterScope = effectScope(true);
    chapter.value = chapterScope.run(() => source.open(address)) ?? null;
}, {immediate: true});
onScopeDispose(() => chapterScope?.stop());

const session = createInlineAiSession({
    editor: () => props.editor,
    service: props.service,
    chapter,
    host,
    labels: () => ({accept: text("ai.hunkAccept"), reject: text("ai.hunkReject")}),
});
const {phase, task, beat, instruction, contexts, caution, failure, tooLong, view, applied, current, version, versions} = session;

const active = computed(() => phase.value !== "idle");
watch(active, (now) => emit("active", now), {flush: "sync"});
const kind = computed(() => (task.value === "rewrite" ? "rewrite" as const : "insert" as const));
const accepted = computed(() => view.value?.hunks.filter((hunk) => hunk.accepted).length ?? 0);
const length = computed(() => [...(current.value?.text ?? "").replace(/\s+/gu, "")].length);
const handoff = computed(() => props.menus.has(HANDOFF_COMMAND));

// 换文档、变只读、改成纯手搓：这一次作废。控件在存下编辑状态之前已经收掉草稿，这里再收一次不改什么。
watch(() => [props.binding, enabled.value] as const, () => {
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

function focusBody(): void {
    props.editor?.commands.focus(null, {scrollIntoView: false});
}
function close(): void {
    session.close();
    focusBody();
}
function accept(): void {
    if (session.accept()) focusBody();
}
function undo(): void {
    session.undo();
    focusBody();
}
/** 只把这一章作为引用放进写作搭子的输入框，说什么、发不发由作者决定。 */
function toCompanion(): void {
    session.close();
    if (props.address !== null) props.menus.execute(HANDOFF_COMMAND, {addresses: [props.address]});
}
function openSettings(reason: InlineFailure): void {
    props.menus.execute(OPEN_SETTINGS_COMMAND, {section: reason === "unconfigured" ? ROLES_SECTION : PROVIDERS_SECTION});
}

defineExpose({
    /** 开一份草稿；已经开着时把焦点放回输入框，不丢写了一半的要求。开不了返回 false。 */
    open: (request: OpenInline): boolean => {
        if (!enabled.value) return false;
        if (phase.value === "prompt" && request.start !== true) {
            promptCard.value?.focus();
            return true;
        }
        return phase.value === "idle" && session.open(request);
    },
    /** 选区菜单里点了一项。 */
    act: (action: InlineAiAction): void => {
        if (action === "handoff") toCompanion();
        else if (enabled.value) session.open({task: "rewrite", instruction: action === "expand" ? text("ai.expandPreset") : action === "tone" ? text("ai.tonePreset") : ""});
    },
    chapter,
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
