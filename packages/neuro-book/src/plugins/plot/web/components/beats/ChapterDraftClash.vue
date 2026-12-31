<script setup lang="ts">
/** 草稿在别处改过、改的是同一项（同名 .md）：两边不一样的列在一起，由作者选留哪一份。 */
import {computed} from "vue";

import type {ChapterDraft, ChapterRole} from "../../../shared/chapter-draft";
import {draftDiff} from "../../beats/draft-diff";
import {CHAPTER_ROLE_KEYS, listOf} from "../../labels";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterDraftClash"});

const props = defineProps<{mine: ChapterDraft; theirs: ChapterDraft}>();
const emit = defineEmits<{keep: [choice: "mine" | "theirs"]}>();

const text = usePlotText();
const words = computed(() => draftDiff(props.mine.text, props.theirs.text));
const rolesOf = (roles: readonly ChapterRole[]): string => (roles.length === 0 ? text("cheat.clashNone") : listOf(roles.map((role) => text(CHAPTER_ROLE_KEYS[role])), text));
const targetOf = (target: number | null): string => (target === null ? text("cheat.clashNone") : text("cheat.words", {count: target}));
/** 作用与目标字数不一样时各一行。 */
const fields = computed(() => [
    {id: "roles", label: text("cheat.roles"), mine: rolesOf(props.mine.roles), theirs: rolesOf(props.theirs.roles)},
    {id: "target", label: text("cheat.targetWords"), mine: targetOf(props.mine.target), theirs: targetOf(props.theirs.target)},
].filter((field) => field.mine !== field.theirs));
const sides = computed(() => (["mine", "theirs"] as const).map((side) => ({
    side,
    label: text(side === "mine" ? "cheat.clashHere" : "cheat.clashThere"),
    act: text(side === "mine" ? "cheat.keepMine" : "cheat.keepTheirs"),
})));
</script>

<template>
    <div class="cdc cp-scope" role="group" :aria-label="text('cheat.draftConflict')" data-cheat-draft-clash>
        <p class="cdc-head" role="status">{{ text("cheat.draftConflict") }}</p>
        <div v-for="item in sides" :key="item.side" class="cdc-side" :data-cheat-clash-side="item.side">
            <p class="cdc-side__head"><span>{{ item.label }}</span><button type="button" class="nb-ui-focus-ring" :data-cheat-keep="item.side" @click="emit('keep', item.side)">{{ item.act }}</button></p>
            <!-- 前后几个一样的字变淡，只用来认出是哪里。 -->
            <p v-if="words !== null" class="cdc-side__text" tabindex="0"><span>{{ words.more.head ? "…" : "" }}{{ words.head }}</span><mark v-if="words[item.side] !== ''">{{ words[item.side] }}</mark><i v-else>{{ text(item.side === "mine" ? "cheat.clashMissingHere" : "cheat.clashMissingThere") }}</i><span>{{ words.tail }}{{ words.more.tail ? "…" : "" }}</span></p>
            <p v-for="field in fields" :key="field.id" class="cdc-side__field"><span>{{ field.label }}</span>{{ field[item.side] }}</p>
        </div>
    </div>
</template>

<style scoped>
.cdc {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 6px;
    padding: 8px 12px 10px;
    border-top: 1px solid color-mix(in srgb, var(--text-main) 7%, transparent);
    font-size: 12px;
    line-height: 1.5;
}

.cdc-head {
    color: var(--status-warning);
    font-weight: 600;
}

.cdc-side {
    padding: 5px 5px 7px 10px;
    border-radius: 9px;
    background: var(--bg-panel);
    box-shadow: var(--cp-card);
}

.cdc-side__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--text-muted);
    font-size: 11.5px;
}

.cdc-side__head button {
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-main);
    font-weight: 500;
    transition: background-color var(--motion-fast);
}

.cdc-side__head button:hover {
    background: var(--cp-wash-2);
}

.cdc-side__text {
    max-height: 7.5em;
    padding-inline-end: 6px;
    border-radius: 4px;
    color: var(--text-muted);
    overflow: hidden auto;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.cdc-side__text mark {
    background: transparent;
    color: var(--text-main);
}

.cdc-side__text i {
    font-style: normal;
}

.cdc-side__field span {
    margin-inline-end: 6px;
    color: var(--text-muted);
}
</style>
