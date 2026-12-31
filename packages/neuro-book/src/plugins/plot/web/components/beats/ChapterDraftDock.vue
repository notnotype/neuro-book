<script setup lang="ts">
/** 草稿的底栏（同名 .md）：存了没有，没存上、读不出时能做的事。别处改过由 `ChapterDraftClash` 摆在上面选。 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {ChapterDrafts} from "../../beats/chapter-draft-store";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterDraftDock"});

const props = defineProps<{
    drafts: Pick<ChapterDrafts, "slot" | "flush" | "open">;
    chapterId: string;
    /** 没存上的原因怎么说。 */
    reason: (failure: CanonFailure) => string;
}>();

const text = usePlotText();
const slot = computed(() => props.drafts.slot(props.chapterId));
/**
 * 存得快时不写“正在存”，写上了就等停下来一会儿才换回去：一直写着时每两秒存一次，照实换字会在眼角一闪一闪。没存上、别处改过立刻写。
 */
const [SHOW_AFTER_MS, HIDE_AFTER_MS] = [500, 700];
const busy = computed(() => slot.value?.saving === "waiting" || slot.value?.saving === "saving");
const busyShown = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(busy, (now) => {
    clearTimeout(timer);
    if (now !== busyShown.value) timer = setTimeout(() => (busyShown.value = now), now ? SHOW_AFTER_MS : HIDE_AFTER_MS);
}, {immediate: true});
onBeforeUnmount(() => clearTimeout(timer));
/** 停着的时候写过的那一句：刚开始存的半秒里照旧。 */
const resting = computed<"empty" | "saved">((before) => (busy.value && before !== undefined ? before : slot.value?.draft.text.trim() === "" ? "empty" : "saved"));
const state = computed<{readonly text: string; readonly tone: "ok" | "warn" | "busy" | undefined}>(() => {
    const now = slot.value;
    if (now === null || now.phase === "reading") return {text: text("page.loading"), tone: undefined};
    if (now.phase === "unreadable") return {text: text("cheat.draftUnreadable"), tone: "warn"};
    if (now.saving === "failed") return {text: text("cheat.draftFailed", {reason: now.failure === null ? "" : props.reason(now.failure)}), tone: "warn"};
    if (now.saving === "conflict") return {text: text("cheat.draftUnsaved"), tone: "warn"};
    if (busyShown.value) return {text: text("cheat.draftSaving"), tone: "busy"};
    return resting.value === "empty" ? {text: text("cheat.draftEmpty"), tone: undefined} : {text: text("cheat.draftSaved"), tone: "ok"};
});
</script>

<template>
    <span class="cp-dock__state" :data-tone="state.tone" data-cheat-draft-state><i aria-hidden="true" /><Transition name="cp-fade"><span :key="state.text">{{ state.text }}</span></Transition></span>
    <button v-if="slot?.saving === 'failed'" type="button" class="cp-dock__act nb-ui-focus-ring" data-cheat-draft-retry @click="props.drafts.flush(props.chapterId)">{{ text("cheat.draftRetry") }}</button>
    <button v-else-if="slot?.phase === 'unreadable'" type="button" class="cp-dock__act nb-ui-focus-ring" data-cheat-draft-reread @click="props.drafts.open(props.chapterId)">{{ text("page.retry") }}</button>
</template>
