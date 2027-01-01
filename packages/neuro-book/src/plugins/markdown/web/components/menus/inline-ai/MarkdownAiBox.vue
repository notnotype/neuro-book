<script setup lang="ts">
/** 稿纸上的那个框（同名 .md）：从选字的小框到停在底部都是它。说一句、引用的几处、排着的话、正在改哪里、等着收的，都在这一块里。 */
import {AgentQueuedMessages, useAgentText} from "@notnotype/nb-agent-ui/vue";
import type {InlineDraftRejectReason} from "@notnotype/nb-markdown/editor";
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";

import {INLINE_INSTRUCTION_MAX, INLINE_PLACES_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure, InlineSaid} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiCites from "./MarkdownAiCites.vue";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";
import MarkdownAiSaid from "./MarkdownAiSaid.vue";
import {INLINE_PRESETS} from "./presets";
import type {InlinePresetId} from "./presets";
import type {InlineSpot, InlineTask} from "./session";

/** 正看着的那一处的稿，按钮照它画。 */
export interface BoxDraft {
    /** 换了一处、换了一版，回车重新等一会儿才算收下。 */
    readonly place: number;
    readonly kind: "rewrite" | "insert";
    /** 这一处模型没写出来。 */
    readonly missing: boolean;
    readonly version: number;
    readonly versions: number;
    /** 几处改动里留着几处。 */
    readonly accepted: number;
    readonly total: number;
    /** 新稿有多少字。 */
    readonly length: number;
    readonly plain: boolean;
    readonly cut: boolean;
}

const props = defineProps<{
    phase: "prompt" | "streaming" | "review";
    /** 这句话要做的事；引用着字时是改写。 */
    task: InlineTask;
    /** 按节拍写时那一条的说法。 */
    beat: string | null;
    /** 停在底部；浮在选中的字旁边时不列它引用了哪一处（它就在旁边）。 */
    docked: boolean;
    spots: readonly InlineSpot[];
    /** 正看着的那一处。 */
    current: number | null;
    /** 收得了、退得了的那一份稿；没有为 null。 */
    draft: BoxDraft | null;
    /** 正在写的那句话；没有为 null。 */
    asking: string | null;
    /** 对话正在写：这一份文档的，或同一部作品别处的。 */
    running: boolean;
    /** 对话里说过的，按先后，排着的在最后。 */
    said: readonly InlineSaid[];
    /** 这个窗口的号；别的窗口排的话不能在这里取出来改。 */
    window: string;
    numbersOf: (id: string) => readonly number[];
    /** 剩下的几处里还有留着的改动：一处都没有时不能全部收下。 */
    acceptable: boolean;
    failure: InlineFailure | null;
    acceptBlocked: InlineDraftRejectReason | null;
    full: boolean;
    tooLong: boolean;
    /** 引用着的超过一句话的上限（排着的话取出来改时才会）：发不出去，说明去掉几处。 */
    tooMany: boolean;
    overflow: number;
    overlapDeferred: number;
    /** 本章没处理的批注里，这句话还没引用的有几条。 */
    comments: number;
    /** 换文档回来时接上的：不抢焦点。 */
    quiet: boolean;
}>();
const emit = defineEmits<{
    /** 说出去；`next` 是排到下一轮。 */
    (event: "send", next: boolean): void;
    (event: "cancel"): void;
    (event: "stop"): void;
    /** 不看打字了，直接出完。 */
    (event: "rush"): void;
    (event: "accept"): void;
    (event: "reject"): void;
    (event: "acceptAll"): void;
    (event: "rejectAll"): void;
    (event: "again"): void;
    (event: "step", by: 1 | -1): void;
    (event: "move", by: 1 | -1): void;
    (event: "plain", plain: boolean): void;
    (event: "pick", id: number): void;
    (event: "drop", id: number): void;
    /** 改了一处自己的意见。 */
    (event: "note", id: number, note: string): void;
    (event: "takeBack", id: string): void;
    (event: "discard", id: string): void;
    (event: "resume"): void;
    (event: "renew"): void;
    /** 引用本章没处理的批注。 */
    (event: "comments"): void;
    /** 一处都不引用，接着写。 */
    (event: "continue"): void;
    (event: "settings", failure: InlineFailure): void;
}>();
const input = defineModel<string>("input", {required: true});
/** 预设清单、前面说过的开着；浮层要跟着长高，Escape 也要先收它们，所以由外面拿着。 */
const presetsOpen = defineModel<boolean>("presetsOpen", {default: false});
const saidOpen = defineModel<boolean>("saidOpen", {default: false});

const text = usePluginText<typeof zhCN>("nbook.markdown");
/** 补充说明、稍后发送这些叫法取聊天输入框的那一份，两边永远一样。 */
const {t} = useAgentText();

const cited = computed(() => props.spots.filter((spot) => spot.state === "cited" && spot.quote !== ""));
const hasCited = computed(() => props.spots.some((spot) => spot.state === "cited"));
const ready = computed(() => props.spots.filter((spot) => spot.state === "ready" || spot.state === "missing"));
const writing = computed(() => props.spots.filter((spot) => spot.state === "writing" || spot.state === "waiting"));
const now = computed(() => writing.value.find((spot) => spot.state === "writing") ?? null);
const rewriting = computed(() => (props.phase === "prompt" ? props.task === "rewrite" : props.draft?.kind !== "insert"));
/** 一处一处定的时候，这句话说的是哪一处：写在输入框前面。 */
const about = computed(() => (props.docked && !hasCited.value && props.phase === "review" && ready.value.length > 1 ? ready.value.filter((spot) => spot.id === props.current && spot.quote !== "") : []));
/** 输入框前面那枚小片最多写几个字。 */
const ABOUT_CHARS = 6;
/** 输入框前面只要认得出是哪一处：原文短一点，意见写在上面一行。 */
const aboutShort = computed(() => about.value.map(({note: _note, ...spot}) => {
    const words = [...spot.quote.replace(/…$/u, "")];
    return {...spot, quote: words.length > ABOUT_CHARS ? `${words.slice(0, ABOUT_CHARS).join("")}…` : spot.quote};
}));
const canContinue = computed(() => props.phase === "prompt" && props.docked && (cited.value.length > 1 || fromComments.value) && props.spots.length === cited.value.length);
const typed = computed(() => input.value.trim() !== "");
/** 有话可说：打了字，或引用了几处（要求可以不写）。 */
const sayable = computed(() => !props.tooLong && !props.tooMany && (hasCited.value || (typed.value && (props.phase !== "prompt" || props.spots.length > 0))));
const showStop = computed(() => props.running && !typed.value && !hasCited.value);
const fromComments = computed(() => cited.value.some((spot) => spot.note !== undefined));

const placeholder = computed(() => {
    if (props.running) return t("composer.placeholderRunning");
    if (props.phase === "review" && !hasCited.value) return text("ai.talk.refine");
    if (props.task === "beat") return text("ai.placeholderBeat");
    if (!hasCited.value || props.task === "continue") return text("ai.placeholderInsert");
    return text(fromComments.value ? "ai.placeholderComments" : cited.value.length > 1 ? "ai.placeholderMany" : "ai.placeholder");
});
const label = computed(() => text(props.phase === "prompt" ? (rewriting.value ? "ai.region" : "ai.regionInsert") : rewriting.value ? "ai.review" : "ai.reviewInsert"));
const sendTitle = computed(() => (props.running ? `${t("composer.sendRunning")} (↵)` : t("composer.send")));

// ── 排着的、说过的 ──

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const raised = (numbers: readonly number[]): string => numbers.map((number) => [...String(number)].map((digit) => SUPERSCRIPT[Number(digit)]).join("")).join(" ");
const askedOf = (item: InlineSaid): string => item.text.trim() || text(item.task === "rewrite" ? "ai.talk.plain" : "ai.byPlanInsert");
/** 每句话前面写着它管的是哪几处：号与正文里的相同；在别的文档、别的窗口里说的没有号，写原文开头。 */
const aimOf = (item: InlineSaid): string => raised(props.numbersOf(item.id)) || item.places.filter(({quote}) => quote !== "").map(({quote}) => `“${quote}”`).join("");
const queue = computed(() => props.said.filter((item) => item.state === "queued" || item.state === "held").map((item) => ({
    id: item.id,
    text: [aimOf(item), askedOf(item)].filter((part) => part !== "").join(" "),
    delivery: item.delivery,
    editable: item.window === props.window,
    ...(item.state === "held" ? {held: {reason: text("ai.talk.held")}} : {}),
})));
const past = computed(() => props.said.filter((item) => item.state === "done" || item.state === "failed" || item.state === "stopped"));
watch(() => past.value.length === 0, (none) => {
    if (none) saidOpen.value = false;
});

// ── 正看着的稿 ──

const same = computed(() => props.draft !== null && props.draft.kind === "rewrite" && !props.draft.missing && props.draft.total === 0);
const takable = computed(() => props.draft !== null && !props.draft.missing && (props.draft.kind === "insert" || props.draft.accepted > 0));
const acceptLabel = computed(() => (props.draft !== null && props.draft.kind === "rewrite" && props.draft.accepted > 0 && props.draft.accepted < props.draft.total ? text("ai.acceptSome", {count: props.draft.accepted}) : text("ai.accept")));
const batchNotice = computed(() => {
    if (props.overflow > 0 && props.overlapDeferred > 0) return text("ai.places.overflowAndOverlap", {limit: INLINE_PLACES_MAX, rest: props.overflow, overlap: props.overlapDeferred});
    if (props.overflow > 0) return text("ai.places.overflow", {limit: INLINE_PLACES_MAX, rest: props.overflow});
    return props.overlapDeferred > 0 ? text("ai.places.overlapDeferred", {count: props.overlapDeferred}) : "";
});
const alert = computed(() => {
    if (props.full) return text("ai.places.full", {count: INLINE_PLACES_MAX});
    if (props.tooLong) return text("ai.tooLong", {count: INLINE_SELECTION_MAX});
    if (props.tooMany) return text("ai.places.tooMany", {count: INLINE_PLACES_MAX});
    if (props.acceptBlocked !== null) return text(props.acceptBlocked === "comment-unplaceable" ? "ai.acceptBlocked.commentUnplaceable" : "ai.acceptBlocked.unrepresentable");
    return null;
});

// ── 焦点与按键 ──

/** 稿刚出来这么久以内的回车不算收下：那多半是催它快点写完的那一下，作者还没读到。 */
const SETTLE_MS = 400;
let readyAt = 0;
watch(() => [props.draft?.place, props.running] as const, () => void (readyAt = performance.now()), {flush: "sync"});

const root = useTemplateRef<HTMLElement>("root");
const list = useTemplateRef<HTMLElement>("list");
const area = (): HTMLTextAreaElement | null => root.value?.querySelector("[data-inline-ai-line] textarea") ?? null;
function focus(): void {
    const element = area();
    if (element === null) return;
    // 不让浏览器自己滚：框还在变形，位置由浮层自己管。
    element.focus({preventScroll: true});
    element.setSelectionRange(element.value.length, element.value.length);
}
onMounted(() => {
    if (!props.quiet) focus();
});
/** 清单里此刻指着的一条：键盘上下换、回车用。 */
const active = ref(0);
watch(presetsOpen, async (open) => {
    if (!open) return;
    saidOpen.value = false;
    active.value = 0;
    await nextTick();
    if (list.value !== null) playContentEnter(list.value);
});
watch(saidOpen, (open) => {
    if (open) presetsOpen.value = false;
});
// 打了字就是要用自己写的这句：清单收起，回车发的是它。
watch(input, () => void (presetsOpen.value = false));
/**
 * 把一条预设的话写进输入框，不发。框里空着、或还是某条预设的原话时整框换掉，否则接在作者的字后面另起一行。
 *
 * 用 `insertText` 写而不是改模型值：它进浏览器自己的撤销栈，Ctrl+Z 能退回。接完超过字数上限的不写。
 */
function fill(id: InlinePresetId): void {
    presetsOpen.value = false;
    const element = area();
    if (element === null) return;
    const before = element.value;
    const untouched = before.trim() === "" || INLINE_PRESETS.some((preset) => before === text(`ai.preset.${preset.id}.text`));
    const added = `${untouched || before.endsWith("\n") ? "" : "\n"}${text(`ai.preset.${id}.text`)}`;
    focus();
    if ((untouched ? 0 : before.length) + added.length > INLINE_INSTRUCTION_MAX) return;
    if (untouched) element.select();
    // 没有 `execCommand` 的环境（测试用的 DOM）直接改模型值。
    if (!document.execCommand?.("insertText", false, added)) input.value = untouched ? added : before + added;
    void nextTick(focus);
}
defineExpose({focus, fill});

/** 在输入框或“预设”上按键；别的按钮的回车归它自己。 */
function onKeydown(event: KeyboardEvent): void {
    const {target} = event;
    if (event.isComposing || event.keyCode === 229 || !(target instanceof HTMLElement) || !target.matches("[data-inline-ai-line] textarea, [data-inline-ai-presets]")) return;
    if (presetsOpen.value) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            fill(INLINE_PRESETS[active.value]!.id);
        }
        return;
    }
    if (rewriting.value && event.key === "ArrowDown" && !event.altKey && !typed.value) {
        event.preventDefault();
        presetsOpen.value = true;
        return;
    }
    if (event.key !== "Enter" || event.shiftKey || !target.matches("textarea")) return;
    event.preventDefault();
    // 按住不放的那串回车不算：用回车选预设时手慢一点，不能接着把它发出去。
    if (event.repeat) return;
    if (sayable.value) emit("send", event.ctrlKey || event.metaKey);
    else if (props.tooLong || props.tooMany) return;
    else if (props.phase === "streaming" && props.draft === null) emit("rush");
    else if (takable.value && performance.now() - readyAt > SETTLE_MS) emit("accept");
    else if (props.phase === "prompt" && !typed.value && queue.value.some((item) => item.held !== undefined)) emit("resume");
}
/** 换一条，清单矮到要滚时跟着露出来。自己算滚动量：`scrollIntoView` 会连浮层与稿面一起滚。 */
function move(by: number): void {
    active.value = (active.value + by + INLINE_PRESETS.length) % INLINE_PRESETS.length;
    const box = list.value;
    const row = box?.querySelectorAll<HTMLElement>("[data-inline-ai-preset]")[active.value];
    if (box === null || row === undefined) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
}
</script>

<template>
    <div
        ref="root"
        class="markdown-ai-box nb-inline-cite-scope"
        role="group"
        :aria-label="label"
        :data-phase="props.phase"
        :data-inline-ai-prompt="props.phase === 'prompt' ? '' : undefined"
        :data-inline-ai-review="props.phase === 'prompt' ? undefined : props.phase === 'streaming' ? 'streaming' : 'ready'"
        data-inline-ai-box
        @keydown="onKeydown"
    >
        <MarkdownAiSaid v-if="saidOpen && past.length > 0" :said="past" :renewable="!props.running && queue.length === 0 && props.phase === 'prompt'" @renew="emit('renew')" />
        <div v-if="props.phase === 'streaming' || ready.length > 1" class="markdown-ai-box__now" role="status" data-inline-ai-now>
            <template v-if="props.phase === 'streaming'">
                <span class="markdown-ai-box__pulse" aria-hidden="true" />
                <span class="markdown-ai-box__doing">{{ text(now !== null && now.quote !== "" ? "ai.talk.rewriting" : "ai.writing") }}</span>
                <button v-if="now !== null && now.quote !== '' && props.docked" type="button" class="markdown-ai-box__where" tabindex="-1" @click="emit('pick', now.id)"><sup>{{ now.number }}</sup>{{ now.quote }}</button>
                <span class="markdown-ai-box__asking" :title="props.asking ?? ''">{{ props.asking }}</span>
                <button v-if="ready.length > 0" type="button" class="markdown-ai-box__left nb-ui-focus-ring" data-inline-ai-left @click="emit('move', 1)">{{ text("ai.talk.ready", {count: ready.length}) }}</button>
            </template>
            <template v-else>
                <span class="markdown-ai-box__doing" data-inline-ai-left>{{ text("ai.talk.ready", {count: ready.length}) }}</span>
                <span class="markdown-ai-box__turn">
                    <IconButton size="xs" icon-class="i-lucide-chevron-up" :title="`${text('ai.places.previous')} (Alt+↑)`" :aria-label="text('ai.places.previous')" data-inline-ai-before @click="emit('move', -1)" />
                    <IconButton size="xs" icon-class="i-lucide-chevron-down" :title="`${text('ai.places.next')} (Alt+↓)`" :aria-label="text('ai.places.next')" data-inline-ai-next @click="emit('move', 1)" />
                </span>
                <span class="markdown-ai-box__asking" :title="about[0]?.note ?? ''">{{ about[0]?.note }}</span>
                <span class="markdown-ai-box__all">
                    <Button size="xs" variant="ghost" data-inline-ai-reject-all @click="emit('rejectAll')">{{ text("ai.places.rejectAll") }}</Button>
                    <Button size="xs" variant="ghost" :disabled="!props.acceptable" data-inline-ai-accept-all @click="emit('acceptAll')">{{ text("ai.places.acceptAll") }}</Button>
                </span>
            </template>
        </div>
        <div v-if="queue.length > 0" class="markdown-ai-box__queue" data-inline-ai-queue>
            <AgentQueuedMessages compact :queued="queue" @edit="(id) => emit('takeBack', id)" @remove="(id) => emit('discard', id)" @continue="emit('resume')" />
        </div>
        <p v-if="batchNotice !== ''" class="markdown-ai-box__batch" role="status" :data-inline-ai-overflow="props.overflow > 0 ? '' : undefined" :data-inline-ai-overlap="props.overlapDeferred > 0 ? '' : undefined">{{ batchNotice }}</p>
        <p v-if="props.beat !== null" class="markdown-ai-box__beat">{{ props.beat }}</p>
        <div v-if="props.docked && cited.length > 0" class="markdown-ai-box__cites" data-inline-ai-places>
            <MarkdownAiCites :spots="cited" @pick="(id) => emit('pick', id)" @drop="(id) => emit('drop', id)" @note="(id, note) => emit('note', id, note)" @done="focus" />
        </div>
        <div class="markdown-ai-box__write" data-inline-ai-line>
            <span v-if="about.length === 0" class="markdown-ai-box__lead" :data-busy="props.phase === 'streaming' ? '' : undefined" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
            <MarkdownAiCites v-else class="markdown-ai-box__about" :spots="aboutShort" :removable="false" data-inline-ai-bar-spot @pick="(id) => emit('pick', id)" />
            <Textarea v-model="input" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="22px" class="markdown-ai-box__input" :placeholder="placeholder" :aria-label="placeholder" :maxlength="INLINE_INSTRUCTION_MAX" :invalid="props.tooLong" data-inline-ai-input />
            <div class="markdown-ai-box__tail">
                <span v-if="props.draft?.kind === 'insert' && !props.draft.missing && !props.draft.cut && !sayable" class="markdown-ai-box__count" data-inline-ai-stat>{{ text("ai.statInsert", {count: props.draft.length}) }}</span>
                <Button v-if="props.phase === 'prompt' && cited.length === 0 && props.comments > 0" size="xs" variant="ghost" icon-class="i-lucide-message-square-quote" :title="text('ai.places.switchComments', {count: props.comments})" data-inline-ai-switch-comments @click="emit('comments')">{{ text("ai.talk.comments", {count: props.comments}) }}</Button>
                <IconButton v-if="past.length > 0 && props.docked" size="sm" icon-class="i-lucide-history" :variant="saidOpen ? 'secondary' : 'default'" :aria-pressed="saidOpen" :title="text('ai.talk.label')" :aria-label="text('ai.talk.label')" data-inline-ai-history @click="saidOpen = !saidOpen" />
                <template v-if="props.draft !== null && !props.draft.missing">
                    <span v-if="props.draft.versions > 1" class="markdown-ai-box__pager" role="group" :aria-label="text('ai.version', {at: props.draft.version, total: props.draft.versions})">
                        <IconButton size="xs" icon-class="i-lucide-chevron-left" :title="text('ai.previous')" :aria-label="text('ai.previous')" :disabled="props.draft.version <= 1" @click="emit('step', -1)" />
                        <span data-inline-ai-version>{{ props.draft.version }}/{{ props.draft.versions }}</span>
                        <IconButton size="xs" icon-class="i-lucide-chevron-right" :title="text('ai.next')" :aria-label="text('ai.next')" :disabled="props.draft.version >= props.draft.versions" @click="emit('step', 1)" />
                    </span>
                    <IconButton v-if="props.draft.kind === 'insert' || props.draft.total > 0" size="sm" icon-class="i-lucide-eye" :variant="props.draft.plain ? 'secondary' : 'default'" :aria-pressed="props.draft.plain" :title="text('ai.showPlain')" :aria-label="text('ai.showPlain')" data-inline-ai-plain @click="emit('plain', !props.draft.plain)" />
                    <IconButton size="sm" icon-class="i-lucide-refresh-cw" :title="text('ai.again')" :aria-label="text('ai.again')" data-inline-ai-again @click="emit('again')" />
                </template>
                <button v-if="canContinue" type="button" class="markdown-ai-box__presets nb-ui-focus-ring" data-inline-ai-switch-continue @click="emit('continue')">{{ text("ai.places.switchContinue") }}</button>
                <button v-if="rewriting && props.phase === 'prompt' && props.draft === null" type="button" class="markdown-ai-box__presets nb-ui-focus-ring" :aria-expanded="presetsOpen" data-inline-ai-presets @click="presetsOpen = !presetsOpen">
                    <span class="i-lucide-bookmark" aria-hidden="true" />
                    <span>{{ text("ai.presets") }}</span>
                </button>
                <template v-if="props.draft !== null">
                    <Button size="sm" variant="secondary" :kbd="props.running ? undefined : 'Esc'" class="markdown-ai-box__button" data-inline-ai-reject @click="emit('reject')">{{ text("ai.reject") }}</Button>
                    <Button v-if="props.draft.missing" size="sm" :variant="sayable ? 'secondary' : 'primary'" class="markdown-ai-box__button" data-inline-ai-write @click="emit('again')">{{ text("ai.writeMissing") }}</Button>
                    <Button v-else size="sm" :variant="sayable ? 'secondary' : 'primary'" :kbd="sayable ? undefined : '↵'" class="markdown-ai-box__button" :disabled="!takable" data-inline-ai-accept @click="emit('accept')">{{ acceptLabel }}</Button>
                </template>
                <IconButton v-if="showStop" size="sm" icon-class="i-lucide-square" class="markdown-ai-box__primary is-stop" :title="`${t('composer.stop')} (Esc)`" :aria-label="t('composer.stop')" data-inline-ai-stop @click="emit('stop')" />
                <IconButton v-else-if="props.draft === null || sayable" size="sm" icon-class="i-lucide-arrow-up" class="markdown-ai-box__primary" :disabled="!sayable" :title="sendTitle" :aria-label="sendTitle" v-bind="props.phase === 'review' ? {'data-inline-ai-send': ''} : {'data-inline-ai-submit': ''}" @click="(event: MouseEvent) => emit('send', event.ctrlKey || event.metaKey)" />
                <IconButton v-if="!props.docked && props.phase === 'prompt'" size="sm" icon-class="i-lucide-x" :title="`${text('ai.cancel')} (Esc)`" :aria-label="text('ai.cancel')" data-inline-ai-cancel @click="emit('cancel')" />
            </div>
        </div>
        <div v-if="rewriting && presetsOpen" ref="list" class="markdown-ai-box__list" role="group" :aria-label="text('ai.presets')">
            <button
                v-for="(preset, at) in INLINE_PRESETS"
                :key="preset.id"
                type="button"
                class="markdown-ai-box__preset nb-ui-focus-ring"
                :data-active="at === active ? '' : undefined"
                :data-inline-ai-preset="preset.id"
                @pointermove="active = at"
                @focus="active = at"
                @click="fill(preset.id)"
            >
                <span class="markdown-ai-box__icon" :class="preset.icon" aria-hidden="true" />
                <span class="markdown-ai-box__name">{{ text(`ai.preset.${preset.id}.name`) }}</span>
                <span class="markdown-ai-box__desc">{{ text(`ai.preset.${preset.id}.text`) }}</span>
            </button>
        </div>
        <p v-if="props.draft !== null && (same || props.draft.missing || props.draft.cut)" class="markdown-ai-box__stat" role="status" data-inline-ai-stat>
            <span v-if="props.draft.missing" class="markdown-ai-box__cut">{{ text("ai.missing") }}</span>
            <span v-else-if="same">{{ text("ai.same") }}</span>
            <span v-if="props.draft.cut" class="markdown-ai-box__cut" data-inline-ai-cut>{{ text("ai.cut") }}</span>
        </p>
        <p v-if="alert !== null" class="markdown-ai-box__note" role="alert" :data-inline-ai-accept-blocked="props.acceptBlocked !== null ? '' : undefined"><span class="i-lucide-circle-alert" aria-hidden="true" /><span>{{ alert }}</span></p>
        <MarkdownAiFailure v-if="props.failure !== null" class="markdown-ai-box__failure" :failure="props.failure" @settings="emit('settings', props.failure)" />
    </div>
</template>

<style scoped>
.markdown-ai-box {
    /* 输入框里的字从这里起：上下几行与它对齐。 */
    --ai-indent: 37px;
    /* “正在改”“补充说明”“稍后发送”占一样宽，后面的字从同一条竖线起。 */
    --ai-label: 4.1em;

    display: flex;
    min-height: 0;
    flex-direction: column;
    overflow-y: auto;
    scrollbar-width: none;
}

.markdown-ai-box > * {
    flex-shrink: 0;
}

/* 排着的每一行与“正在改”那一行、输入框里的字对成一列。 */
.markdown-ai-box__queue {
    --acv-queued-icon: 15px;
    --acv-queued-label: var(--ai-label);

    padding: 2px 9px 0 14px;
}

.markdown-ai-box > .markdown-ai-box__queue:first-child {
    padding-top: 7px;
}

.markdown-ai-box__now {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
    height: 31px;
    padding: 5px 8px 0 14px;
    color: var(--text-muted);
    font-size: 12px;
}

.markdown-ai-box__doing {
    flex-shrink: 0;
    min-width: var(--ai-label);
    color: var(--text-secondary);
}

/* 正在写：一点墨在呼吸，不用转圈。 */
.markdown-ai-box__pulse {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    margin-inline: 4.5px;
    border-radius: 50%;
    background: var(--accent-main);
    animation: markdown-ai-pulse calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

@keyframes markdown-ai-pulse {
    to {
        opacity: 0.25;
    }
}

.markdown-ai-box__where {
    flex-shrink: 0;
    max-width: 10em;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12.5px;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__where sup {
    margin-inline-end: 2px;
    color: var(--nb-inline-cite);
    font-family: var(--font-ui);
    font-size: 10px;
    font-weight: 650;
    line-height: 1;
    vertical-align: 4px;
}

.markdown-ai-box__asking {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__left {
    flex-shrink: 0;
    padding-inline: 7px;
    border-radius: 6px;
    color: var(--accent-text);
    line-height: 22px;
}

.markdown-ai-box__left:hover {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
}

.markdown-ai-box__turn,
.markdown-ai-box__all {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
}

.markdown-ai-box__all {
    gap: 2px;
    margin-inline-start: auto;
}

.markdown-ai-box__batch,
.markdown-ai-box__beat {
    margin: 0;
    padding: 7px 14px 0;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 18px;
}

.markdown-ai-box__beat {
    overflow: hidden;
    padding-inline-start: var(--ai-indent);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__cites {
    padding: 9px 8px 1px 11px;
}

.markdown-ai-box__write {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 44px;
    padding: 7px 8px 7px 14px;
}

.markdown-ai-box__about {
    flex-shrink: 0;
    margin: 3px 0 3px -5px;
}

.markdown-ai-box__lead {
    display: grid;
    flex-shrink: 0;
    width: 15px;
    height: 30px;
    color: var(--accent-main);
    font-size: 15px;
    place-items: center;
}

.markdown-ai-box__input {
    flex: 1;
    min-width: 0;
    margin-block: 4px;
    font-size: 14px;
}

/* 占位只占一行：旁边的按钮多起来时裁掉，不把框撑高。 */
.markdown-ai-box__input::placeholder {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__tail {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 30px;
    color: var(--text-muted);
}

.markdown-ai-box__tail .markdown-ai-box__button {
    gap: 7px;
    height: 28px;
    padding-inline: 10px 8px;
    margin-inline-start: 3px;
    font-size: 12.5px;
    line-height: 18.75px;
}

.markdown-ai-box__pager {
    display: inline-flex;
    align-items: center;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/* 发送与停下照聊天输入框的那一枚：没话可说时退成浅底，有话才亮；停下用危险色。 */
.markdown-ai-box__tail .markdown-ai-box__primary {
    width: 28px;
    height: 28px;
    margin-inline-start: 3px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: var(--accent-main);
    color: var(--text-inverse);
}

.markdown-ai-box__tail .markdown-ai-box__primary:disabled {
    border-color: var(--divider);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    opacity: 1;
}

.markdown-ai-box__tail .markdown-ai-box__primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 86%, var(--text-main));
}

.markdown-ai-box__tail .markdown-ai-box__primary.is-stop {
    background: var(--status-danger);
}

.markdown-ai-box__tail .markdown-ai-box__primary.is-stop:hover {
    background: color-mix(in srgb, var(--status-danger) 86%, var(--text-main));
}

.markdown-ai-box__presets {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding-inline: 8px;
    border-radius: var(--radius-button-sm);
    color: var(--text-muted);
    font-size: 12px;
    line-height: 18px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.markdown-ai-box__presets > :first-child {
    width: 13px;
    height: 13px;
}

.markdown-ai-box__presets:hover,
.markdown-ai-box__presets[aria-expanded="true"] {
    background: color-mix(in srgb, var(--text-main) 8.5%, transparent);
    color: var(--text-main);
}

/*
 * 清单压不下时只有它在里面滚，上面一行一直在。
 *
 * 三列由清单定、每一行用 subgrid 跟着：图标列对齐输入框左边的图标，名字列对齐框里的字（`--ai-indent`），
 * 名字列宽取最长的那个名字，说明从同一条竖线起。
 */
.markdown-ai-box > .markdown-ai-box__list {
    position: relative;
    display: grid;
    min-height: 0;
    flex: 0 1 auto;
    align-content: start;
    /* 首列含行的 6px 左内距：subgrid 行的内距占在两端的列里。 */
    grid-template-columns: 21px max-content minmax(0, 1fr);
    column-gap: 8px;
    row-gap: 1px;
    overflow-y: auto;
    padding: 7px 8px 6px;
    background: color-mix(in srgb, var(--bg-subtle) 54%, transparent);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent);
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-box__preset {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    height: 30px;
    padding-inline: 6px 8px;
    border-radius: 7px;
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-box__preset[data-active] {
    background: color-mix(in srgb, var(--text-main) 8.5%, transparent);
}

.markdown-ai-box__icon {
    width: 15px;
    height: 15px;
    color: var(--text-secondary);
}

.markdown-ai-box__name {
    color: var(--text-main);
    font-size: 13px;
    font-weight: 600;
    line-height: 19.5px;
    white-space: nowrap;
}

.markdown-ai-box__desc {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-box__count {
    padding-inline-end: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.markdown-ai-box__stat {
    display: flex;
    gap: 10px;
    margin: 0;
    padding: 0 14px 9px var(--ai-indent);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

/* 与输入那一行隔开一点，自己成一块；它的字与输入框里的字对齐。 */
.markdown-ai-box > .markdown-ai-box__failure {
    margin: 1px 8px 8px;
    padding: 5px 5px 5px 9px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--status-danger) 5%, transparent);
}

.markdown-ai-box__cut {
    color: color-mix(in srgb, var(--status-warning) 70%, var(--text-main));
}

.markdown-ai-box__note {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: 7px;
    margin: 1px 8px 8px;
    background: color-mix(in srgb, var(--status-danger) 5%, transparent);
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-box__note > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

/* 一行放不下输入框时，几个按钮落到下一行，主按钮仍在最右。 */
@container (max-width: 520px) {
    .markdown-ai-box:is([data-phase="review"], [data-phase="prompt"]) .markdown-ai-box__write {
        flex-wrap: wrap;
        row-gap: 2px;
    }

    .markdown-ai-box:is([data-phase="review"], [data-phase="prompt"]) .markdown-ai-box__input {
        flex-basis: 55%;
    }

    .markdown-ai-box:is([data-phase="review"], [data-phase="prompt"]) .markdown-ai-box__tail {
        flex-basis: 100%;
        justify-content: flex-end;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-box__pulse {
        animation: none;
    }
}
</style>
