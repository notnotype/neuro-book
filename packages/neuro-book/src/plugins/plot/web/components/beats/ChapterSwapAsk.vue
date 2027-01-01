<script setup lang="ts">
/** 换之前问作者一句（同名 .md）：会删掉他自己改过的字、会换掉整章，或认不出原来那一段在哪。全应用只有这里画这一问。 */
import {computed, shallowRef, watch} from "vue";

import {AlertDialog} from "@notnotype/nb-ui/components";

import {quoteWords} from "../../beats/use-chapter-prose";
import type {ChapterProseUi} from "../../beats/use-chapter-prose";
import {usePlotText} from "../../text";

defineOptions({name: "ChapterSwapAsk"});

const props = defineProps<{prose: ChapterProseUi}>();
const text = usePlotText();

/** 改过的地方最多摆这么几处，其余的写个数。 */
const SHOWN = 3;
/** 退场时框里的字还要在，所以留着最后问的那一件。 */
const about = shallowRef(props.prose.asking.value);
const open = shallowRef(about.value !== null);
watch(props.prose.asking, (now) => {
    if (now !== null) about.value = now;
    open.value = now !== null;
});

const copy = computed(() => {
    const now = about.value;
    if (now === null) return {title: "", lead: "", confirm: ""};
    const no = now.version;
    if (now.kind === "missing") return {title: text("cheat.swap.missingTitle"), lead: text("cheat.swap.missingLead", {no}), confirm: text("cheat.swap.append")};
    if (now.whole) return {title: text("cheat.swap.wholeTitle", {no}), lead: text("cheat.swap.wholeLead", {count: [...now.removed.replace(/\s+/gu, "")].length}), confirm: text("cheat.swap.whole")};
    return {title: text("cheat.swap.editedTitle", {no}), lead: text("cheat.swap.editedLead"), confirm: text("cheat.swap.edited", {no})};
});
const authored = computed(() => (about.value?.kind === "edited" ? about.value.authored : []));
</script>

<template>
    <AlertDialog v-model:open="open" :title="copy.title" :confirm-label="copy.confirm" :cancel-label="text('cheat.swap.cancel')" tone="neutral" :data-swap-ask="about?.kind" @confirm="props.prose.answer(true)" @cancel="props.prose.answer(false)">
        <template #description>
            <span class="csa-lead">{{ copy.lead }}</span>
            <span v-if="authored.length > 0" class="csa-list" data-swap-authored>
                <span v-for="(words, at) in authored.slice(0, SHOWN)" :key="at" class="csa-words" :title="words">{{ quoteWords(words, text) }}</span>
                <span v-if="authored.length > SHOWN" class="csa-more">{{ text("cheat.swap.more", {count: authored.length - SHOWN}) }}</span>
            </span>
        </template>
    </AlertDialog>
</template>

<style scoped>
.csa-lead {
    display: block;
    line-height: 1.65;
}

.csa-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 10px;
    padding: 9px 12px;
    border-radius: 8px;
    background: var(--bg-subtle);
}

/* 作者自己的字：楷体，最多两行，全文在悬停里。 */
.csa-words {
    display: -webkit-box;
    color: var(--text-main);
    font-family: var(--font-emphasis);
    font-size: 13px;
    line-height: 1.55;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.csa-more {
    color: var(--text-muted);
    font-size: 12px;
}
</style>
