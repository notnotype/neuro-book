<script setup lang="ts">
import {computed, ref, watch} from "vue";

import type {PresetId} from "../../shared/rules";
import {proseParagraphs} from "../prose";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 舞台上的一段正文（同名 .md）。文字来自外来的卡与模型，只用文字插值，不用 `v-html`。 */
const props = withDefaults(defineProps<{
    text: string;
    /** 触发到设定的词。 */
    words?: readonly string[];
    /** 旁白用界面字体的小字。 */
    tone?: "story" | "note";
    /** 关掉的显示预设。 */
    off?: readonly PresetId[];
}>(), {words: () => [], tone: "story", off: () => []});

const text = useRoleplayText();
const paragraphs = computed(() => proseParagraphs(props.text, props.words, props.off));
/** 点开了的剧透，按“第几段第几截”记；换了文字全部重新遮上。 */
const revealed = ref<ReadonlySet<string>>(new Set());
watch(() => props.text, () => (revealed.value = new Set()));
function toggle(key: string): void {
    const next = new Set(revealed.value);
    if (!next.delete(key)) next.add(key);
    revealed.value = next;
}
</script>

<template>
    <div class="rp-prose" :class="{'is-note': tone === 'note'}">
        <p v-for="(paragraph, index) in paragraphs" :key="index" :class="{'rp-prose__notice': paragraph.notice}"><template v-for="(run, at) in paragraph.runs" :key="at"><button v-if="run.kind === 'secret'" type="button" class="rp-prose__secret nb-ui-focus-ring" :class="{'is-open': revealed.has(`${index}:${at}`)}" :aria-expanded="revealed.has(`${index}:${at}`)" :aria-label="revealed.has(`${index}:${at}`) ? undefined : text('stage.secret')" data-rp-secret @click="toggle(`${index}:${at}`)">{{ run.text }}</button><span v-else-if="run.hit || run.kind !== 'plain'" :class="[`rp-prose__${run.kind}`, {'rp-prose__hit': run.hit}]">{{ run.text }}</span><template v-else>{{ run.text }}</template></template></p>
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
    /* 叙述比对白浅一点点：不加粗也分得出谁在说话。 */
    color: color-mix(in srgb, var(--text-main) 86%, var(--text-secondary));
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
    padding: 0 1px;
    border-radius: var(--radius-inline);
    text-decoration: underline dotted 1.5px color-mix(in srgb, var(--status-warning) 78%, transparent);
    text-decoration-skip-ink: none;
    text-underline-offset: 4px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-prose__hit:hover {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--text-main);
}

.rp-prose__say {
    color: var(--text-main);
}

.rp-prose__aside {
    font-family: var(--rp-font-emphasis);
    font-style: normal;
    color: var(--text-secondary);
}

.rp-prose__ooc {
    font-family: var(--font-ui);
    font-size: 0.82em;
    color: var(--text-muted);
}

.rp-prose p.rp-prose__notice {
    align-self: flex-start;
    max-width: 100%;
    padding: 3px 10px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    font-family: var(--font-ui);
    font-size: 13px;
    line-height: 1.7;
    color: var(--text-secondary);
}

.rp-prose__secret {
    display: inline;
    padding: 1px 4px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-main) 78%, var(--paper-surface));
    font: inherit;
    text-align: inherit;
    color: transparent;
    cursor: pointer;
    user-select: none;
    box-decoration-break: clone;
    transition: background-color var(--motion-base) var(--ease-layout), color var(--motion-base) var(--ease-layout);
}

.rp-prose__secret:hover:not(.is-open) {
    background: color-mix(in srgb, var(--text-main) 66%, var(--paper-surface));
}

.rp-prose__secret.is-open {
    background: var(--bg-subtle);
    color: inherit;
    user-select: text;
}
</style>
