<script setup lang="ts">
/** 改写框正在写、写完以后的那一行：停下，或收下、退回、接着改（同名 .md）。 */
import type {InlineDraftRejectReason} from "@notnotype/nb-markdown/editor";
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, useTemplateRef, watch} from "vue";

import {INLINE_INSTRUCTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";

const props = withDefaults(defineProps<{
    /** `chapter` 是整章的稿：它不随作者停在哪一处，丢掉它要点按钮，Escape 不算。 */
    kind: "rewrite" | "insert" | "chapter";
    streaming: boolean;
    /** 说的是哪一处：换了一处，回车重新等一会儿才算收下。 */
    place: number | null;
    /** 多处对照时，当前这一处对外展示的编号（1 起）：画在这一排左端，标明这一排管的是这一处。 */
    spotNumber?: number | null;
    /** 几处一起写时，这一处模型没写出来（或停在它前面）。 */
    missing: boolean;
    /** 正在写时写在这一行里的要求。 */
    request: string;
    /** 此刻是第几版，从 1 起。 */
    version: number;
    versions: number;
    /** 几处改动里留着几处；写新稿时不看。 */
    accepted: number;
    total: number;
    /** 新稿有多少字（写新稿时显示）。 */
    length: number;
    /** 只看新稿，不画划掉的字。 */
    plain: boolean;
    cut: boolean;
    failure: InlineFailure | null;
    /** 收下被底线校验拦截的原因（未处理批注无处挂靠，或试写 Markdown 失败）。 */
    acceptBlocked?: InlineDraftRejectReason | null;
    /** 换文档回来时接上的：不抢焦点。 */
    quiet: boolean;
    /** 收下、退回正在办：先不能再点。 */
    busy?: boolean;
}>(), {busy: false, acceptBlocked: null});
defineSlots<{
    /** 几个动作前面再放一个按钮（整章的稿：看这一次的运行图）。 */
    tools?: () => unknown;
    /** 字数后面接着说的话。 */
    note?: () => unknown;
    /** 没写成的原因；不给时按 `failure` 写。 */
    failure?: () => unknown;
}>();
const emit = defineEmits<{
    (event: "stop"): void;
    /** 正在写时点了这一行、或按了回车、空格：不看打字了，直接出完。 */
    (event: "rush"): void;
    (event: "accept"): void;
    (event: "reject"): void;
    (event: "again"): void;
    (event: "refine"): void;
    (event: "step", by: 1 | -1): void;
    (event: "plain", plain: boolean): void;
    (event: "settings", failure: InlineFailure): void;
}>();
/** 写了一半的“接着改”；没写成时原话还在，所以由外面拿着。 */
const refinement = defineModel<string>("refinement", {required: true});

const text = usePluginText<typeof zhCN>("nbook.markdown");
const same = computed(() => props.kind === "rewrite" && !props.missing && props.total === 0);
const acceptable = computed(() => !props.missing && !props.busy && (props.kind !== "rewrite" || props.accepted > 0));
const chapter = computed(() => props.kind === "chapter");
/** 没有要求时写在这一行里的：照什么写的。 */
const plan = computed(() => text(chapter.value ? "ai.chapter.byOutline" : props.kind === "insert" ? "ai.byPlanInsert" : "ai.byPlan"));
const writing = computed(() => refinement.value.trim() !== "");
const partial = computed(() => props.kind === "rewrite" && props.accepted > 0 && props.accepted < props.total);
const acceptLabel = computed(() => (partial.value ? text("ai.acceptSome", {count: props.accepted}) : text("ai.accept")));

/** 对照刚出来这么久以内的回车不算收下：那多半是催它快点写完的那一下，作者还没读到。 */
const SETTLE_MS = 400;
let readyAt = 0;

const root = useTemplateRef<HTMLElement>("root");
function focus(): void {
    const target = props.streaming ? root.value : root.value?.querySelector<HTMLElement>("textarea");
    // 不让浏览器自己滚：位置由浮层管。
    target?.focus({preventScroll: true});
}
defineExpose({focus});
watch(() => props.place, () => void (readyAt = performance.now()));
/** 焦点在这一行里、或随着换掉的那一张没了时接过来；作者已经点到别处时不抢。 */
watch(() => props.streaming, async (streaming) => {
    if (!streaming) readyAt = performance.now();
    const mine = root.value?.contains(document.activeElement) === true;
    await nextTick();
    if (mine) focus();
}, {flush: "pre"});
onMounted(() => {
    const {activeElement} = document;
    if (!props.quiet && (activeElement === null || activeElement === document.body)) focus();
});

function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229 || !(event.target instanceof HTMLElement)) return;
    if (props.streaming) {
        if (event.target === root.value && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            // 按住不放的是发出要求的那一下。
            if (!event.repeat) emit("rush");
        }
        return;
    }
    if (event.key !== "Enter" || event.shiftKey || !event.target.matches("textarea")) return;
    event.preventDefault();
    if (event.repeat) return;
    if (writing.value) emit("refine");
    else if (acceptable.value && performance.now() - readyAt > SETTLE_MS) emit("accept");
}
</script>

<template>
    <div
        ref="root"
        class="markdown-ai-bar nb-inline-draft-pen"
        role="group"
        tabindex="-1"
        :aria-label="text(chapter ? 'ai.chapter.label' : props.kind === 'insert' ? 'ai.reviewInsert' : 'ai.review')"
        :data-inline-ai-review="props.streaming ? 'streaming' : 'ready'"
        @keydown="onKeydown"
    >
        <div v-if="props.streaming" class="markdown-ai-bar__row" @click="emit('rush')">
            <span class="markdown-ai-bar__lead" data-busy aria-hidden="true"><span class="i-lucide-sparkles" /></span>
            <span class="markdown-ai-bar__request">{{ props.request.trim() === "" ? plan : props.request }}</span>
            <span class="sr-only" role="status">{{ text("ai.writing") }}</span>
            <div class="markdown-ai-bar__tail">
                <slot name="tools" />
                <Button size="sm" variant="secondary" kbd="Esc" class="markdown-ai-bar__button" :disabled="props.busy" data-inline-ai-stop @click.stop="emit('stop')">{{ text("ai.stop") }}</Button>
            </div>
        </div>
        <template v-else>
            <div class="markdown-ai-bar__row" data-ready>
                <span v-if="props.spotNumber != null" class="markdown-ai-bar__spot-wrap" aria-hidden="true">
                    <span class="markdown-ai-bar__spot" data-inline-ai-bar-spot>{{ props.spotNumber }}</span>
                </span>
                <span v-else class="markdown-ai-bar__lead" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
                <Textarea v-model="refinement" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="22px" class="markdown-ai-bar__input" :placeholder="text(chapter && props.missing ? 'ai.chapter.placeholderMissing' : 'ai.refine')" :aria-label="text('ai.refineLabel')" :maxlength="INLINE_INSTRUCTION_MAX" data-inline-ai-refine />
                <div class="markdown-ai-bar__tail">
                    <slot name="tools" />
                    <div v-if="props.versions > 1" class="markdown-ai-bar__pager" role="group" :aria-label="text('ai.version', {at: props.version, total: props.versions})">
                        <IconButton size="xs" icon-class="i-lucide-chevron-left" :title="text('ai.previous')" :aria-label="text('ai.previous')" :disabled="props.version <= 1" @click="emit('step', -1)" />
                        <span data-inline-ai-version>{{ props.version }}/{{ props.versions }}</span>
                        <IconButton size="xs" icon-class="i-lucide-chevron-right" :title="text('ai.next')" :aria-label="text('ai.next')" :disabled="props.version >= props.versions" @click="emit('step', 1)" />
                    </div>
                    <IconButton v-if="!props.missing && (props.kind !== 'rewrite' || props.total > 0)" size="sm" icon-class="i-lucide-eye" :variant="props.plain ? 'secondary' : 'default'" :aria-pressed="props.plain" :title="text('ai.showPlain')" :aria-label="text('ai.showPlain')" data-inline-ai-plain @click="emit('plain', !props.plain)" />
                    <IconButton v-if="!props.missing" size="sm" icon-class="i-lucide-refresh-cw" :title="text('ai.again')" :aria-label="text('ai.again')" data-inline-ai-again @click="emit('again')" />
                    <Button size="sm" variant="secondary" :kbd="chapter ? undefined : 'Esc'" class="markdown-ai-bar__button markdown-ai-bar__reject" :disabled="props.busy" data-inline-ai-reject @click="emit('reject')">{{ text(chapter && props.missing ? "ai.chapter.drop" : "ai.reject") }}</Button>
                    <Button v-if="writing" size="sm" variant="primary" kbd="↵" class="markdown-ai-bar__button markdown-ai-bar__main" data-inline-ai-send @click="emit('refine')">{{ text("ai.refineSend") }}</Button>
                    <Button v-else-if="props.missing" size="sm" variant="primary" class="markdown-ai-bar__button markdown-ai-bar__main" :disabled="props.busy" data-inline-ai-write @click="emit('again')">{{ text(chapter ? "ai.chapter.retry" : "ai.writeMissing") }}</Button>
                    <Button v-else size="sm" variant="primary" kbd="↵" class="markdown-ai-bar__button markdown-ai-bar__main" :disabled="!acceptable" :loading="props.busy" data-inline-ai-accept @click="emit('accept')">{{ acceptLabel }}</Button>
                </div>
            </div>
            <p v-if="chapter ? !props.missing : same || props.missing || props.cut || props.kind === 'insert'" class="markdown-ai-bar__note" role="status" data-inline-ai-stat>
                <span v-if="props.missing" class="markdown-ai-bar__cut">{{ text("ai.missing") }}</span>
                <span v-else-if="same">{{ text("ai.same") }}</span>
                <span v-else-if="props.kind !== 'rewrite'">{{ text("ai.statInsert", {count: props.length}) }}</span>
                <span v-if="props.cut" class="markdown-ai-bar__cut" data-inline-ai-cut>{{ text(chapter ? "ai.chapter.cut" : "ai.cut") }}</span>
                <slot name="note" />
            </p>
            <p v-if="props.acceptBlocked !== null" class="markdown-ai-bar__blocked" role="alert" data-inline-ai-accept-blocked>
                <span class="i-lucide-circle-alert" aria-hidden="true" />
                <span>{{ text(props.acceptBlocked === "comment-unplaceable" ? "ai.acceptBlocked.commentUnplaceable" : "ai.acceptBlocked.unrepresentable") }}</span>
            </p>
            <slot name="failure"><MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" /></slot>
        </template>
    </div>
</template>

<style scoped>
/* 与写要求的那一行（`MarkdownAiPrompt.vue`）同一套尺寸：换过来时图标、字、右边的主按钮都在原处。 */
.markdown-ai-bar {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    outline: none;
}

.markdown-ai-bar__row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 44px;
    padding: 7px 8px 7px 14px;
}

.markdown-ai-bar__lead {
    display: grid;
    flex-shrink: 0;
    width: 15px;
    height: 30px;
    color: var(--accent-main);
    font-size: 15px;
    place-items: center;
}

.markdown-ai-bar__spot-wrap {
    display: grid;
    flex-shrink: 0;
    width: 16px;
    height: 30px;
    place-items: center;
}

.markdown-ai-bar__spot {
    display: grid;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--nb-inline-draft-pen);
    color: var(--bg-panel);
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 1;
    place-items: center;
}

.markdown-ai-bar__lead[data-busy] {
    animation: markdown-ai-busy calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

@keyframes markdown-ai-busy {
    to {
        opacity: 0.3;
    }
}

.markdown-ai-bar__request {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 14px;
    line-height: 30px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-bar__input {
    flex: 1;
    min-width: 0;
    margin-block: 4px;
    font-size: 14px;
}

.markdown-ai-bar__tail {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 30px;
    color: var(--text-muted);
}

.markdown-ai-bar__tail .markdown-ai-bar__button {
    height: 30px;
    padding-inline: 11px 8px;
    gap: 7px;
    font-size: 12.5px;
    line-height: 18.75px;
}

.markdown-ai-bar__tail .markdown-ai-bar__reject {
    margin-inline-start: 5px;
}

/* 盖住原来“生成”与关闭的位置：手不用挪。 */
.markdown-ai-bar__tail .markdown-ai-bar__main {
    min-width: 84px;
    margin-inline-start: 3px;
    font-weight: 600;
}

.markdown-ai-bar__pager {
    display: inline-flex;
    align-items: center;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-bar__note {
    display: flex;
    gap: 10px;
    margin: 0;
    padding: 0 14px 9px 37px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-bar__blocked {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 0 14px 9px 37px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-bar__blocked > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.markdown-ai-bar__note .markdown-ai-bar__cut {
    color: color-mix(in srgb, var(--status-warning) 70%, var(--text-main));
}

/* 一行放不下输入框时，几个按钮落到下一行，收下仍在最右。 */
@container (max-width: 520px) {
    .markdown-ai-bar__row[data-ready] {
        flex-wrap: wrap;
        row-gap: 2px;
    }

    .markdown-ai-bar__row[data-ready] .markdown-ai-bar__input {
        flex-basis: 60%;
    }

    .markdown-ai-bar__row[data-ready] .markdown-ai-bar__tail {
        flex-basis: 100%;
        justify-content: flex-end;
    }
}
</style>
