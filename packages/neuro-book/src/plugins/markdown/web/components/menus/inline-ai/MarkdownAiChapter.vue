<script setup lang="ts">
/** 照细纲写出的整章新稿：画在正文后面，底部停着同一个框（同名 .md）。 */
import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {AlertDialog, Button, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import type {Editor} from "@tiptap/core";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, toRef, useTemplateRef, watch} from "vue";

import type {EditorMenus} from "nbook/plugins/editor/shared/contracts";
import type {InlineAiService} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownFloat from "../float/MarkdownFloat.vue";
import {createChapterPaper} from "./chapter-paper";
import MarkdownAiBar from "./MarkdownAiBar.vue";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";
import MarkdownAiUndo from "./MarkdownAiUndo.vue";
import {stepToCaret} from "./follow-caret";
import {holdTyping} from "./hold-typing";
import {UNDO_BAR_MS} from "./session";

const props = defineProps<{
    editor: Editor | null;
    scroller: HTMLElement | null;
    menus: EditorMenus;
    service: InlineAiService;
    /** 正在编辑的章；控件藏着、只读、作者选了纯手搓时为 null。 */
    address: string | null;
    binding: string | null;
    /** 行内改稿开着、它的撤回条还在：这里的框收成最底下的一条，仍说着写到哪了、停得下来；画着的稿照旧。 */
    aside: boolean;
}>();
const emit = defineEmits<{
    /** 底部被这里占着。 */
    (event: "active", active: boolean): void;
    /** 收成一条时占多高；没有那一条为 0。 */
    (event: "inset", height: number): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");
const port = useText();
const draft = props.service.chapterDraft(toRef(props, "address"), {paper: true});
const state = computed(() => draft.value?.state.value ?? null);
const plain = ref(false);
const refinement = ref("");
watch(() => state.value?.id, () => {
    refinement.value = "";
});

/* ---------- 刚收下 ---------- */

/** 正文里最后一步还是收下的这一稿，撤得回；条子收起以后也还是。 */
const landed = ref(false);
/** 底部那一条露着：刚收下，或刚说出对上了几条。 */
const telling = ref(false);
let tellingTimer: ReturnType<typeof setTimeout> | null = null;
function stopTelling(): void {
    if (tellingTimer !== null) clearTimeout(tellingTimer);
    tellingTimer = null;
    telling.value = false;
}
function holdUndo(hold: boolean): void {
    if (!telling.value) return;
    if (tellingTimer !== null) clearTimeout(tellingTimer);
    tellingTimer = hold ? null : setTimeout(stopTelling, UNDO_BAR_MS);
}
function tell(): void {
    telling.value = true;
    holdUndo(false);
}
function forgetApplied(): void {
    landed.value = false;
    stopTelling();
}
// 作者接着改了正文：再撤回就先撤掉他刚写的，这一条不留。
const onTransaction = ({transaction}: {readonly transaction: Transaction}): void => {
    if (landed.value && transaction.docChanged && transaction.getMeta("addToHistory") !== false) forgetApplied();
};
/** 对完了、右边没开着，由这里说：对的时候可能已经收起，再露一次。 */
const matched = computed(() => {
    const now = draft.value?.matched.value ?? null;
    return now?.aloud === true ? now : null;
});
watch(() => matched.value?.run, (run, before) => {
    if (run !== undefined) tell();
    else if (before !== undefined && !landed.value) stopTelling();
});
const applied = computed(() => telling.value && (landed.value || matched.value !== null));
watch(() => props.editor, (editor, _before, onCleanup) => {
    if (editor === null) return;
    editor.on("transaction", onTransaction);
    onCleanup(() => void editor.off("transaction", onTransaction));
}, {immediate: true});
watch(() => props.binding, forgetApplied);
onBeforeUnmount(forgetApplied);
function undo(): void {
    forgetApplied();
    props.editor?.commands.undo();
    props.editor?.view.focus();
}

/* ---------- 稿纸 ---------- */

const paper = createChapterPaper({
    editor: () => props.editor,
    paper: () => (props.binding === null || props.address === null ? null : `${props.binding} ${props.address}`),
    state,
    plain,
    landed: (mine) => {
        if (!mine) return;
        landed.value = true;
        tell();
    },
});
const {target, typing} = paper;
/** 字还没放完时仍算在写：收下的按钮不先冒出来。 */
const streaming = computed(() => state.value !== null && (state.value.phase !== "ready" || typing.value));
/** 与目录、本章目标字数同一种数法。 */
const length = computed(() => countWords(state.value?.text ?? "", BUILTIN_DIALECT_TABLE));
const missing = computed(() => state.value?.text === "");

/* ---------- 底部的框 ---------- */

const float = useTemplateRef<InstanceType<typeof MarkdownFloat>>("float");
const shown = computed(() => state.value !== null && !props.aside);
watch([shown, applied], ([on, done]) => emit("active", on || done), {immediate: true});
/** 行内改稿没定时最底下的那一条，与它离底边的空。 */
const STRIP_HEIGHT = 44;
const strip = computed(() => {
    if (state.value === null || !props.aside) return null;
    if (state.value.phase !== "ready") return state.value.phase;
    return missing.value ? "missing" : "ready";
});
watch(strip, (now) => emit("inset", now === null ? 0 : STRIP_HEIGHT), {immediate: true});
const face = computed(() => [streaming.value, missing.value, state.value?.version, state.value?.versions, state.value?.failure?.text.key, state.value?.cut].join());
/** 稿滚出去了：框还停在这里，给一个回去看的。 */
const away = ref(false);

/**
 * 在这张稿纸上开写的，跟着写到的地方往下走，一帧走剩下的一小截；作者自己滚过就不跟。回来接上的不动他看的地方。
 */
const chasing = ref(false);
let chase: number | null = null;
watch(() => state.value?.id, (now, before) => {
    if (now === "starting") chasing.value = true;
    else if (before !== "starting") chasing.value = false;
    // 又有一稿了：上一稿的撤回条不等它让开以后再冒出来。
    if (now !== undefined) forgetApplied();
}, {flush: "sync", immediate: true});
function follow(): void {
    chase = null;
    if (!chasing.value || props.aside || stepToCaret(props.editor?.view.dom, props.scroller, float.value) === null) return;
    chase = requestAnimationFrame(follow);
}
watch(target, () => {
    // 与刚画上去的字在同一帧里先走一步，新的一行不先在框后面露一下。
    if (streaming.value && chasing.value && chase === null) follow();
}, {flush: "post"});
const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);
watch(() => (state.value === null ? null : props.scroller), (scroller, _before, onCleanup) => {
    if (scroller === null) return;
    const keep = (): void => void (chasing.value = false);
    const onKeydown = (event: KeyboardEvent): void => {
        if (PAGING_KEYS.has(event.key)) keep();
    };
    // 点在滚动容器自己身上只有滚动条那一条算。
    const onPointerdown = (event: PointerEvent): void => {
        if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
    };
    scroller.addEventListener("wheel", keep, {passive: true});
    scroller.addEventListener("touchmove", keep, {passive: true});
    scroller.addEventListener("keydown", onKeydown);
    scroller.addEventListener("pointerdown", onPointerdown);
    onCleanup(() => {
        scroller.removeEventListener("wheel", keep);
        scroller.removeEventListener("touchmove", keep);
        scroller.removeEventListener("keydown", onKeydown);
        scroller.removeEventListener("pointerdown", onPointerdown);
    });
});
onBeforeUnmount(() => {
    if (chase !== null) cancelAnimationFrame(chase);
});
// 写完了：框多出一行小字，别把刚写的末尾压住。
watch(streaming, async (now, before) => {
    if (now || !before || !chasing.value) return;
    await nextTick();
    float.value?.follow(true);
});

/* ---------- 动作 ---------- */

/** 画着的稿此刻一行都没露着：不收也不退，这一下只滚回去。没有字、换掉整章的稿没画在正文里，不拦。 */
const unseen = (): boolean => target.value !== null && !missing.value && float.value?.reveal() === true;
const asking = computed(() => draft.value?.asking.value ?? null);
/** 收下；`answer` 是作者看过要删的那些字以后点了头。 */
async function accept(answer = false): Promise<void> {
    if (!answer && unseen()) return;
    paper.accepting(true);
    // 接在后面的稿与作者同时打的字并得到一起；换掉整章的并不了，到新的正文读进来为止先不收键入。
    const release = state.value?.replaces === true && props.editor !== null ? holdTyping(props.editor) : null;
    const id = state.value?.id;
    const used = answer ? await draft.value?.answer(true) : id === undefined ? null : await draft.value?.use(id);
    if (typeof used === "string") {
        props.editor?.view.focus();
        return;
    }
    release?.();
    paper.accepting(false);
}
async function reject(): Promise<void> {
    if (unseen()) return;
    props.editor?.view.focus();
    await draft.value?.reject();
    if (state.value === null) paper.erase();
}
function again(instruction = ""): void {
    chasing.value = true;
    void draft.value?.again(instruction);
}
function openSettings(): void {
    props.menus.execute(OPEN_SETTINGS_COMMAND, {section: state.value?.failure?.settings === "roles" ? ROLES_SECTION : PROVIDERS_SECTION});
}
/** 正在写时 Escape 停下，写出来的留着；写完以后回到正文，不丢掉整章的稿。 */
function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (state.value?.phase !== "ready") void draft.value?.stop();
    else if (typing.value) paper.rush();
    else props.editor?.view.focus();
}

defineExpose({
    /** 见 `createChapterPaper` 的同名几项：控件重新读入正文时调。 */
    landing: (now: EditorState, source: string) => paper.landing(now, source),
    landed: () => paper.landed(),
});
</script>

<template>
    <MarkdownFloat ref="float" :editor="props.editor" :scroller="props.scroller" :mode="shown ? 'card' : null" :target="target" docked :reviewing="!streaming" :face="face" :opened="0" :calm="!chasing" @away="(now) => { away = now; }">
        <template #card>
            <div v-if="state !== null" class="markdown-ai-chapter" data-chapter-draft :data-phase="state.phase" :data-run="state.id" @keydown="onKeydown">
                <MarkdownAiBar
                    v-model:refinement="refinement"
                    kind="chapter"
                    :streaming="streaming"
                    :place="null"
                    :missing="missing"
                    :request="state.phase === 'reviewing' ? text('ai.chapter.reviewing') : state.request"
                    :version="state.version"
                    :versions="state.versions"
                    :accepted="0"
                    :total="0"
                    :length="length"
                    :plain="plain"
                    :cut="state.cut"
                    :failure="null"
                    :quiet="true"
                    :busy="state.busy"
                    @stop="draft?.stop()"
                    @rush="paper.rush()"
                    @accept="accept()"
                    @reject="reject"
                    @again="again()"
                    @refine="again(refinement.trim())"
                    @step="(by) => draft?.step(by)"
                    @plain="(now) => { plain = now; }"
                >
                    <template v-if="state.id !== 'starting'" #tools>
                        <IconButton size="sm" icon-class="i-lucide-workflow" :title="text('ai.chapter.details')" :aria-label="text('ai.chapter.details')" data-chapter-draft-details @click.stop="draft?.details()" />
                    </template>
                    <template #note>
                        <span v-if="state.unchecked" class="markdown-ai-chapter__warn">{{ text("ai.chapter.unchecked") }}</span>
                        <span v-if="state.replaces" class="markdown-ai-chapter__warn">{{ text("ai.chapter.replaces") }}</span>
                        <Button v-if="state.replaces" size="xs" variant="accent" class="markdown-ai-chapter__link" data-chapter-draft-read @click="draft?.details()">{{ text("ai.chapter.read") }}</Button>
                        <Button v-else-if="away" size="xs" variant="accent" class="markdown-ai-chapter__link" data-chapter-draft-goto @click="float?.reveal()">{{ text("ai.chapter.goTo") }}</Button>
                    </template>
                    <template #failure>
                        <MarkdownAiFailure v-if="state.failure !== null" :failure="null" :message="port.t(state.failure.text)" :fixable="state.failure.settings !== null" :copy="state.failure.copy ? state.text : null" @settings="openSettings" />
                    </template>
                </MarkdownAiBar>
            </div>
        </template>
    </MarkdownFloat>
    <Transition name="markdown-ai-chapter-undo">
        <div v-if="strip !== null" class="markdown-ai-chapter__strip" data-chapter-draft-strip :data-phase="state?.phase">
            <div class="markdown-ai-chapter__pill nb-surface-glass-elevated" role="status">
                <span class="markdown-ai-chapter__spark" :data-busy="strip === 'writing' || strip === 'reviewing' ? '' : undefined" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
                <span>{{ text(`ai.chapter.strip.${strip}`) }}</span>
                <Button v-if="strip === 'writing' || strip === 'reviewing'" size="xs" variant="secondary" :disabled="state?.busy" data-chapter-draft-strip-stop @mousedown.prevent @click="draft?.stop()">{{ text("ai.stop") }}</Button>
            </div>
        </div>
    </Transition>
    <Transition name="markdown-ai-chapter-undo">
        <div v-if="applied && !shown && !props.aside" class="markdown-ai-chapter__undo">
            <MarkdownAiUndo kind="chapter" :places="landed ? 1 : 0" :dropped="0" :matched="matched === null ? null : {text: port.t(matched.text), undo: matched.undo !== null, undoing: matched.undoing}" :shortcut="props.menus.keyLabel('Mod+Z')" @undo="undo" @undo-match="matched?.undo?.()" @close="stopTelling" @hold="holdUndo" />
        </div>
    </Transition>
    <AlertDialog
        :open="asking !== null"
        tone="neutral"
        :title="text(asking?.kind === 'missing' ? 'ai.chapter.missingTitle' : 'ai.chapter.confirmTitle')"
        :confirm-label="text(asking?.kind === 'missing' ? 'ai.chapter.append' : 'ai.chapter.confirm')"
        @cancel="draft?.answer(false)"
        @confirm="accept(true)"
    >
        <template #description>
            {{ text(asking?.kind === "missing" ? "ai.chapter.missingText" : "ai.chapter.confirmText") }}
            <span v-if="asking?.kind === 'edited' && asking.authored.length > 0" class="markdown-ai-chapter__authored" data-chapter-draft-authored>
                <span>{{ text("ai.chapter.authored") }}</span>
                <span v-for="(words, index) in asking.authored" :key="index">{{ words }}</span>
            </span>
        </template>
    </AlertDialog>
</template>

<style scoped>
.markdown-ai-chapter {
    display: flex;
    min-height: 0;
    flex-direction: column;
}

.markdown-ai-chapter__authored {
    display: flex;
    max-height: 240px;
    flex-direction: column;
    gap: var(--space-4);
    margin-top: var(--space-8);
    overflow-y: auto;
    color: var(--text-main);
}

.markdown-ai-chapter__warn {
    color: color-mix(in srgb, var(--status-warning) 70%, var(--text-main));
}

.markdown-ai-chapter__link {
    height: 18px;
    padding-inline: 6px;
}

.markdown-ai-chapter__undo {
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

.markdown-ai-chapter__strip {
    position: absolute;
    right: 0;
    bottom: 10px;
    left: 0;
    z-index: 2;
    display: flex;
    justify-content: center;
    padding-inline: 12px;
    pointer-events: none;
}

.markdown-ai-chapter__pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 14px 0 12px;
    border-radius: var(--radius-pill);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
    pointer-events: auto;
}

.markdown-ai-chapter__pill:has(button) {
    padding-inline-end: 6px;
}

.markdown-ai-chapter__spark {
    display: inline-flex;
    color: var(--accent-text);
}

.markdown-ai-chapter__spark[data-busy] {
    animation: markdown-ai-chapter-breathe 1.8s ease-in-out infinite;
}

@keyframes markdown-ai-chapter-breathe {
    50% {
        opacity: 0.4;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-chapter__spark[data-busy] {
        animation: none;
    }
}

.markdown-ai-chapter__undo > * {
    pointer-events: auto;
}

.markdown-ai-chapter-undo-enter-active,
.markdown-ai-chapter-undo-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.markdown-ai-chapter-undo-enter-from,
.markdown-ai-chapter-undo-leave-to {
    opacity: 0;
    transform: translateY(6px);
}
</style>
