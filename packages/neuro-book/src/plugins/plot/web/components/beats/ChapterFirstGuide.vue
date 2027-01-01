<script setup lang="ts">
/** 卡片下面空白处的指引（同名 .md）：第一次写一章时带写作先后与下一步；老作者打开空节拍页时隐藏先后条，只说怎么来。 */
import {computed} from "vue";

import {usePlotText} from "../../text";
import type {PlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterFirstGuide"});

/** 停在哪儿：粗纲还空着、粗纲写了字、节拍空着（粗纲空或已写）、以及另外三页。 */
export type GuideAt = "rough" | "drafted" | "beats" | "beats-drafted" | "outline" | "people" | "seeds";

const props = withDefaults(defineProps<{
    at: GuideAt;
    /** 这个窗口拆得了粗纲：拆不了时不提“拆出节拍”，说自己记。 */
    split?: boolean;
    /** 是否画出顶部“粗纲 → 节拍 → 细纲 → 正文”先后条；首次写章时开，空节拍页常规提示时关。 */
    flow?: boolean;
}>(), {split: false, flow: true});
const emit = defineEmits<{go: [to: "draft" | "beats" | "note"]}>();

const text = usePlotText();
const STEPS = ["rough", "beats", "outline", "prose"] as const;
type Step = (typeof STEPS)[number];
const STEP = {rough: "cheat.guide.rough", beats: "cheat.guide.beats", outline: "cheat.guide.outline", prose: "cheat.guide.prose"} as const satisfies Readonly<Record<Step, string>>;
type TextKey = Parameters<PlotText>[0];
interface GuideCopy {
    readonly now: Step;
    readonly done: Step | null;
    readonly lead: TextKey;
    readonly sub: TextKey;
    readonly go: "draft" | "beats" | null;
    readonly link: TextKey | null;
    readonly alt?: {readonly go: "note"; readonly link: TextKey};
}
const COPY: Readonly<Record<GuideAt, GuideCopy>> = {
    rough: {now: "rough", done: null, lead: "cheat.guide.roughLead", sub: "cheat.guide.roughSub", go: null, link: null},
    drafted: {now: "beats", done: "rough", lead: "cheat.guide.draftedLead", sub: "cheat.guide.draftedSub", go: "beats", link: "cheat.guide.goBeats"},
    beats: {now: "beats", done: null, lead: "cheat.beatsEmptyLead", sub: "cheat.beatsEmptySub", go: "draft", link: "cheat.beatsGoDraft", alt: {go: "note", link: "cheat.beatsNoteFirst"}},
    "beats-drafted": {now: "beats", done: "rough", lead: "cheat.beatsDraftedLead", sub: "cheat.beatsDraftedSub", go: "draft", link: "cheat.beatsBackDraft", alt: {go: "note", link: "cheat.beatsNoteFirst"}},
    outline: {now: "outline", done: null, lead: "cheat.guide.outlineLead", sub: "cheat.guide.outlineSub", go: "draft", link: "cheat.guide.goRough"},
    people: {now: "beats", done: null, lead: "cheat.guide.peopleLead", sub: "cheat.guide.peopleSub", go: "draft", link: "cheat.guide.goRough"},
    seeds: {now: "beats", done: null, lead: "cheat.guide.seedsLead", sub: "cheat.guide.seedsSub", go: "draft", link: "cheat.guide.goRough"},
};
const SPLIT_COPY: Readonly<Partial<Record<GuideAt, GuideCopy>>> = {
    rough: {...COPY.rough, sub: "cheat.guide.roughSubSplit"},
    drafted: {...COPY.drafted, lead: "cheat.guide.draftedLeadSplit", sub: "cheat.guide.draftedSubSplit"},
    beats: {...COPY.beats, sub: "cheat.beatsEmptySubSplit"},
    "beats-drafted": {...COPY["beats-drafted"], sub: "cheat.beatsDraftedSubSplit"},
};
const copy = computed(() => (props.split ? (SPLIT_COPY[props.at] ?? COPY[props.at]) : COPY[props.at]));
</script>

<template>
    <aside class="cfg cp-scope" :aria-label="text('cheat.guide.label')" :data-cheat-guide="props.at">
        <ol v-if="props.flow" class="cfg-flow" :aria-label="text('cheat.guide.flow')">
            <li v-for="(step, at) in STEPS" :key="step" :aria-current="copy.now === step ? 'step' : undefined"><span v-if="at > 0" class="cfg-arrow" aria-hidden="true">→</span><span class="cfg-step" :data-state="copy.now === step ? 'now' : copy.done === step ? 'done' : undefined">{{ text(STEP[step]) }}</span></li>
        </ol>
        <div class="cfg-copy">
            <Transition name="cp-swap">
                <div :key="props.at">
                    <p class="cfg-lead">{{ text(copy.lead) }}</p>
                    <p class="cfg-sub">{{ text(copy.sub) }}</p>
                    <div v-if="copy.go !== null || copy.alt !== undefined" class="cfg-acts">
                        <button v-if="copy.go !== null" type="button" class="cfg-go cp-hit nb-ui-focus-ring" data-cheat-guide-go @click="emit('go', copy.go)">{{ text(copy.link!) }}<span class="i-lucide-arrow-right" aria-hidden="true" /></button>
                        <button v-if="copy.alt !== undefined" type="button" class="cfg-alt cp-hit nb-ui-focus-ring" data-cheat-guide-note @click="emit('go', copy.alt.go)">{{ text(copy.alt.link) }}</button>
                    </div>
                </div>
            </Transition>
        </div>
    </aside>
</template>

<style scoped>
.cfg {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 24px;
    padding: 0 10px;
}

.cfg-flow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin: 0;
    padding: 0;
    color: var(--text-muted);
    font-size: 11.5px;
    list-style: none;
}

.cfg-flow > li {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.cfg-arrow {
    color: var(--border-strong);
    font-size: 11px;
}

.cfg-step {
    padding: 2px 0;
    border-radius: 99px;
    line-height: 1.3;
    transition: background-color var(--motion-base), color var(--motion-base), padding var(--motion-move) var(--ease-layout);
}

.cfg-step[data-state="now"] {
    padding: 2px 8px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 600;
}

.cfg-step[data-state="done"] {
    color: var(--status-success);
}

.cfg-copy {
    --cp-dx: 0;
    --cp-dy: 4;
    --cp-scrolled: 0;
    position: relative;
}

.cfg-lead {
    font-size: 13px;
    font-weight: 500;
    line-height: 1.55;
}

.cfg-sub {
    margin-top: 4px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.62;
}

.cfg-acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    margin-top: 8px;
}

.cfg-go,
.cfg-alt {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 0;
    border-radius: 6px;
    font-size: 12.5px;
    font-weight: 500;
}

.cfg-go {
    color: var(--accent-text);
}

.cfg-alt {
    color: var(--text-secondary);
    transition: color var(--motion-fast);
}

.cfg-alt:hover {
    color: var(--text-main);
    text-decoration: underline;
    text-underline-offset: 4px;
}

.cfg-go:hover {
    text-decoration: underline;
    text-underline-offset: 4px;
}

.cfg-go > [class^="i-"] {
    width: 12.5px;
    height: 12.5px;
    transition: transform var(--motion-fast);
}

.cfg-go:hover > [class^="i-"] {
    transform: translateX(2px);
}

@container chapter-plot (max-width: 336px) {
    .cfg {
        padding: 0 6px;
    }
}
</style>
