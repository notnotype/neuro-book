<script setup lang="ts">
import {computed} from "vue";

import {proseParagraphs} from "../prose";
import "../roleplay.css";

/** 舞台上的一段正文（同名 .md）。文字来自外来的卡与模型，只用文字插值，不用 `v-html`。 */
const props = withDefaults(defineProps<{
    text: string;
    /** 触发到设定的词。 */
    words?: readonly string[];
    /** 旁白用界面字体的小字。 */
    tone?: "story" | "note";
}>(), {words: () => [], tone: "story"});

const paragraphs = computed(() => proseParagraphs(props.text, props.words));
</script>

<template>
    <div class="rp-prose" :class="{'is-note': tone === 'note'}">
        <p v-for="(runs, index) in paragraphs" :key="index"><template v-for="(run, at) in runs" :key="at"><span v-if="run.hit || run.aside" :class="{'rp-prose__hit': run.hit, 'rp-prose__aside': run.aside}">{{ run.text }}</span><template v-else>{{ run.text }}</template></template></p>
    </div>
</template>

<style scoped>
.rp-prose {
    display: flex;
    flex-direction: column;
    gap: 0.75em;
    font-family: var(--rp-font-prose);
    font-size: 16px;
    line-height: 1.88;
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.rp-prose p {
    margin: 0;
}

.rp-prose.is-note {
    gap: 0.35em;
    font-family: var(--font-ui);
    font-size: 13.5px;
    line-height: 1.7;
    color: var(--text-secondary);
}

.rp-prose__hit {
    text-decoration: underline dotted 1.5px color-mix(in srgb, var(--status-warning) 72%, transparent);
    text-underline-offset: 5px;
}

.rp-prose__aside {
    font-family: var(--rp-font-emphasis);
    font-style: normal;
    color: var(--text-secondary);
}
</style>
