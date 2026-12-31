<script setup lang="ts">
/** 书籍信息页上的开书契约（同名 .md）：立过时摘出一句话与三行，没立过时给一个现在就立的按钮。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {BookPagePreviewHost} from "nbook/plugins/projects/shared/contracts";
import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";

import portrait from "../assets/lyra.webp";
import type {PactModel} from "../pact";
import {useBookOpeningText} from "../text";
import ToneChips from "./ToneChips.vue";

defineOptions({name: "PactPreview"});

const props = defineProps<{model: PactModel; host: BookPagePreviewHost}>();

const text = useBookOpeningText();
const state = computed(() => props.model.state.value);
const pact = computed(() => (state.value.kind === "ready" ? state.value.pact : null));

async function start(): Promise<void> {
    if (await props.model.start(props.host.description.value) === null) props.host.open();
}
</script>

<template>
    <BookGroup :title="text('bookPact.title')" data-pact-preview>
        <template v-if="pact !== null" #actions><button type="button" class="pact-preview__link nb-ui-focus-ring" data-pact-open @click="host.open()">{{ text('bookPact.openAndEdit') }}</button></template>
        <div v-if="pact !== null" class="pact-preview" data-pact-made>
            <p class="pact-preview__premise">{{ pact.premise || text('bookPact.noPremise') }}</p>
            <dl class="pact-preview__lines">
                <dt>{{ text('bookPact.brief.tone') }}</dt>
                <dd><ToneChips :tone="pact.tone" /></dd>
                <dt>{{ text('bookPact.brief.hero') }}</dt>
                <dd :title="pact.hero || undefined">{{ pact.hero || text('bookPact.unfilled') }}</dd>
                <dt>{{ text('bookPact.brief.foe') }}</dt>
                <dd :title="pact.foe || undefined">{{ pact.foe || text('bookPact.unfilled') }}</dd>
            </dl>
        </div>
        <div v-else-if="state.kind === 'missing'" class="pact-preview pact-preview--none" data-pact-missing>
            <img :src="portrait" alt="">
            <span class="pact-preview__none-text">
                <span class="pact-preview__none-title">{{ text('bookPact.none.title') }}</span>
                <span class="pact-preview__none-hint">{{ text('bookPact.none.hint') }}</span>
            </span>
            <Button size="sm" variant="paper" :loading="model.busy.value" data-pact-start @click="start">{{ text('bookPact.none.start') }}</Button>
        </div>
        <div v-else-if="state.kind === 'failed'" class="pact-preview pact-preview--none" role="alert">
            <span class="pact-preview__none-text pact-preview__none-hint">{{ text('bookPact.failed') }}</span>
            <Button size="sm" variant="paper" data-pact-retry @click="model.retry()">{{ text('bookPact.retry') }}</Button>
        </div>
        <!-- 正在读：先占住一张卡的高度，读到时下面的几行不跳。 -->
        <div v-else class="pact-preview pact-preview--loading" aria-busy="true"></div>
    </BookGroup>
</template>

<style scoped>
.pact-preview {
    padding: 13px 16px;
}

.pact-preview--loading {
    min-height: 131px;
}

.pact-preview--none {
    display: flex;
    align-items: center;
    gap: 14px;
    padding-block: 14px;
}

.pact-preview--none img {
    width: 38px;
    height: 38px;
    flex: none;
    border-radius: 50%;
    background: var(--bg-subtle);
    object-fit: cover;
}

.pact-preview__none-text {
    min-width: 0;
    flex: 1;
}

.pact-preview__none-title {
    display: block;
    color: var(--text-main);
    font-size: 13.5px;
    font-weight: 450;
    line-height: 1.4;
}

.pact-preview__none-hint {
    display: block;
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
}

.pact-preview__premise {
    margin: 0 0 10px;
    color: var(--text-main);
    font: 500 15px/1.68 var(--font-prose);
    overflow-wrap: anywhere;
}

.pact-preview__lines {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: baseline;
    gap: 6px 14px;
    margin: 12.5px 0;
    font-size: 12.5px;
}

.pact-preview__lines dt {
    color: var(--text-muted);
}

.pact-preview__lines dd {
    margin: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pact-preview__link {
    padding: 2px 4px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: 12.5px;
    white-space: nowrap;
    cursor: pointer;
}

.pact-preview__link:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
}
</style>
