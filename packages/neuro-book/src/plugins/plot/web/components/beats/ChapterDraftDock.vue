<script setup lang="ts">
/**
 * 粗纲的底栏（同名 .md）：左边一句此刻怎样，右边是接着做的那一步——拆出节拍、停下、重试。存不上、读不出先说，再说拆到哪了。
 * 别处改过由 `ChapterDraftClash` 摆在上面选；拆完那一句由 `ChapterSplitNote` 画。
 */
import {computed, nextTick, useTemplateRef, watch} from "vue";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import {useCalmSaving} from "../../beats/calm-saving";
import type {ChapterDrafts} from "../../beats/chapter-draft-store";
import {isNoModel} from "../../beats/chapter-split";
import type {ChapterSplitUi} from "../../beats/use-chapter-split";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterDraftDock"});

const props = withDefaults(defineProps<{
    drafts: Pick<ChapterDrafts, "slot" | "flush" | "open">;
    chapterId: string;
    /** 这一章已经有节拍：没写的只是粗纲，不是整章空白。 */
    hasBeats?: boolean;
    /** 没存上的原因怎么说。 */
    reason: (failure: CanonFailure) => string;
    split: ChapterSplitUi;
    /** 此刻不能写的原因：不能开拆。 */
    blocked?: string | null;
    /** 对上以后有地方去看细纲。 */
    outline?: boolean;
    /** 左边那句由外面说（刚撤回了什么），这里只留接着做的那一步。 */
    replied?: boolean;
    /** 拆到第几条已经画在上面的纸卡里（`ChapterSplitProgress`），这里不再数。 */
    counted?: boolean;
    /** 只说左边那句：右边那一步由外面给。 */
    stepless?: boolean;
}>(), {blocked: null, outline: false, replied: false, counted: false, stepless: false});
const emit = defineEmits<{outline: []}>();

const text = usePlotText();
const slot = computed(() => props.drafts.slot(props.chapterId));
const busy = computed(() => slot.value?.saving === "waiting" || slot.value?.saving === "saving");
const busyShown = useCalmSaving(busy);
const empty = computed(() => slot.value?.draft.text.trim() === "");
/** 停着的时候写过的那一句：刚开始存的半秒里照旧。 */
const resting = computed<"empty" | "saved">((before) => (busy.value && before !== undefined ? before : empty.value ? "empty" : "saved"));

interface Said {
    /** 换一件事才淡一下；同一件事里数字变了直接改。 */
    readonly id: string;
    readonly text: string;
    readonly tone: "ok" | "warn" | "danger" | "busy" | undefined;
}
interface Step {
    readonly id: string;
    readonly label: string;
    readonly run: () => void;
    readonly primary?: boolean;
    readonly stop?: boolean;
}

/** 粗纲自己的毛病：先说它，拆的事往后放。 */
const trouble = computed<Said | null>(() => {
    const now = slot.value;
    if (now === null || now.phase === "reading") return {id: "reading", text: text("page.loading"), tone: undefined};
    if (now.phase === "unreadable") return {id: "unreadable", text: text("cheat.draftUnreadable"), tone: "warn"};
    if (now.saving === "failed") return {id: "unsaved", text: text("cheat.draftFailed", {reason: now.failure === null ? "" : props.reason(now.failure)}), tone: "warn"};
    if (now.saving === "conflict") return {id: "conflict", text: text("cheat.draftUnsaved"), tone: "warn"};
    return null;
});
const said = computed<Said>(() => {
    if (trouble.value !== null) return trouble.value;
    const now = props.split.state.value;
    if (now.kind === "running") return {id: "running", text: props.counted || now.lines.length === 0 ? text("cheat.split.running") : text("cheat.split.counted", {count: now.lines.length}), tone: "busy"};
    if (now.kind === "writing") return {id: "writing", text: text("cheat.split.writing"), tone: "busy"};
    if (now.kind === "half") return {id: "half", text: text("cheat.split.half", {count: now.count}), tone: "warn"};
    if (now.kind === "unwritten") return {id: "unwritten", text: text("cheat.split.unwritten", {reason: now.reason}), tone: "warn"};
    // 出了什么事、怎么办写在纸卡里那块说明上（`ChapterSplitStrip`）。
    if (now.kind === "failed") return isNoModel(now.code) ? {id: "no-model", text: text("cheat.split.noModelDock"), tone: undefined} : {id: "failed", text: text("cheat.split.failedDock"), tone: "danger"};
    if (now.kind === "stopped") return {id: "stopped", text: text("cheat.split.stopped"), tone: undefined};
    if (busyShown.value) return {id: "saving", text: text("cheat.draftSaving"), tone: "busy"};
    if (resting.value === "empty" && props.split.plan.value.gone.length === 0) return {id: "empty", text: text(props.hasBeats ? "cheat.roughEmpty" : "cheat.draftEmpty"), tone: undefined};
    const {pending, passed, gone, before, emptied} = props.split.plan.value;
    if (!props.split.available) return {id: "saved", text: text("cheat.draftSaved"), tone: "ok"};
    if (before && props.split.behind.value) return {id: "changed", text: text("cheat.split.changed"), tone: "warn"};
    if (pending === 0 && emptied) return {id: "emptied", text: text("cheat.split.emptied"), tone: undefined};
    if (pending === 0 && passed > 0) return {id: "passed", text: text("cheat.split.passed", {count: passed}), tone: "ok"};
    return pending === 0 && before ? {id: "synced", text: text("cheat.split.synced"), tone: "ok"} : {id: "saved", text: text("cheat.draftSaved"), tone: "ok"};
});

/** 右边那一步。双击的第二下（`detail` 大于 1）不算：第一下已经把按钮换成了“停下”。 */
const next = computed<Step | null>(() => {
    if (props.stepless || !props.split.available || trouble.value !== null) return null;
    const {split} = props;
    const now = split.state.value;
    if (now.kind === "running") return {id: "stop", label: text("cheat.split.stop"), stop: true, run: () => split.stop()};
    if (now.kind === "writing") return null;
    if (now.kind === "half") return {id: "half", label: text("cheat.split.useHalf", {count: now.count}), primary: true, run: () => split.useHalf()};
    if (now.kind === "unwritten") return {id: "write", label: text("cheat.split.writeAgain"), primary: true, run: () => split.retryWrite()};
    // 收起说明以后还留着入口。接没接上只有再试一次才知道：没接上时说明又出来。
    if (now.kind === "failed" && isNoModel(now.code)) return {id: "connect", label: text(now.folded ? "cheat.split.noModelOpen" : "cheat.split.retry"), primary: now.folded, run: () => split.start()};
    const {pending, before} = split.plan.value;
    if (now.kind === "failed") return {id: "split", label: text("cheat.split.retry"), primary: true, run: () => split.start(pending === 0)};
    if (split.behind.value) return {id: "split", label: text(before ? "cheat.split.update" : "cheat.split.start"), primary: true, run: () => split.start()};
    if (empty.value) return null;
    if (!before) return {id: "again", label: text("cheat.split.again"), run: () => split.start(true)};
    return props.outline ? {id: "outline", label: text("cheat.goOutline"), run: () => emit("outline")} : null;
});
/** 按了以后换成下一枚（“拆出节拍”变“停下”），焦点跟着换过去，键盘不用从头再走。 */
const go = useTemplateRef<HTMLButtonElement>("go");
watch(() => next.value?.id, () => {
    if (go.value !== null && document.activeElement === go.value) void nextTick(() => go.value?.focus({preventScroll: true}));
});
const inert = computed(() => props.blocked !== null && next.value !== null && ["split", "again", "half", "write", "connect"].includes(next.value.id));
</script>

<template>
    <span v-if="!props.replied" class="cp-dock__state" :data-tone="said.tone" :title="said.text" data-cheat-draft-state><i aria-hidden="true" /><Transition name="cp-fade"><span :key="said.id" class="cdd-said">{{ said.text }}</span></Transition></span>
    <button v-if="slot?.saving === 'failed'" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-cheat-draft-retry @click="props.drafts.flush(props.chapterId)">{{ text("cheat.draftRetry") }}</button>
    <button v-else-if="slot?.phase === 'unreadable'" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-cheat-draft-reread @click="props.drafts.open(props.chapterId)">{{ text("page.retry") }}</button>
    <button v-else-if="trouble === null && (props.split.state.value.kind === 'half' || said.id === 'passed' && next?.id !== 'again')" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="props.blocked !== null" data-cheat-split-again @click="props.split.start(true)">{{ text("cheat.split.again") }}</button>
    <button v-else-if="trouble === null && said.id === 'no-model' && next?.primary !== true" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-cheat-split-fold @click="props.split.fold()">{{ text("cheat.split.noModelFold") }}</button>
    <button v-else-if="trouble === null && said.id === 'failed'" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-cheat-split-fold @click="props.split.fold()">{{ text("cheat.split.dismiss") }}</button>
    <Transition name="cp-fade">
        <button v-if="next !== null" ref="go" :key="next.id" type="button" class="cp-dock__go nb-ui-focus-ring" :class="{'cdd-go': next.primary, 'cdd-stop': next.stop}" :disabled="inert" :title="inert ? props.blocked ?? undefined : undefined" :data-cheat-split="next.id" @click="(event) => event.detail <= 1 && next?.run()"><i v-if="next.stop" class="cdd-square" aria-hidden="true" />{{ next.label }}</button>
    </Transition>
</template>

<style scoped>
.cp-dock__state {
    flex: 0 1 auto;
    overflow: hidden;
}

.cdd-said {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 和卡片里那块说明（`ChapterSplitStrip`）同一种红。 */
.cp-dock__state[data-tone="danger"] {
    color: var(--status-danger);
}

.cp-dock__state[data-tone="danger"] i {
    background: var(--status-danger);
}

.cdd-go {
    background: var(--accent-main);
    box-shadow: none;
    color: var(--text-inverse);
}

.cdd-go:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
}

.cp-dock__go:disabled {
    background: var(--cp-wash);
    box-shadow: none;
    color: var(--text-muted);
    cursor: default;
}

.cdd-stop {
    color: var(--text-main);
}

.cdd-square {
    width: 8px;
    height: 8px;
    margin-inline-end: 7px;
    border-radius: 2px;
    background: currentcolor;
}
</style>
