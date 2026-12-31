<script setup lang="ts">
/** 第一次写一章时的指引（同名 .md）：摆在卡片下面的空白处，说现在做什么、做完得到什么。记过一章节拍以后不再出现。 */
import {computed} from "vue";

import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterFirstGuide"});

/** 停在哪儿：粗纲还空着、粗纲写了字、正要记第一条节拍，和另外三页。 */
export type GuideAt = "rough" | "drafted" | "beats" | "outline" | "people" | "seeds";

const props = defineProps<{at: GuideAt; /** 这个窗口拆得了粗纲：拆不了时不提“拆出节拍”，说自己记。 */ split?: boolean}>();
const emit = defineEmits<{go: [to: "draft" | "beats"]}>();

const text = usePlotText();
const STEPS = ["rough", "beats", "outline", "prose"] as const;
type Step = (typeof STEPS)[number];
const STEP = {rough: "cheat.guide.rough", beats: "cheat.guide.beats", outline: "cheat.guide.outline", prose: "cheat.guide.prose"} as const satisfies Readonly<Record<Step, string>>;
const COPY = {
    rough: {now: "rough", done: null, lead: "cheat.guide.roughLead", sub: "cheat.guide.roughSub", go: null, link: null},
    drafted: {now: "beats", done: "rough", lead: "cheat.guide.draftedLead", sub: "cheat.guide.draftedSub", go: "beats", link: "cheat.guide.goBeats"},
    beats: {now: "beats", done: null, lead: "cheat.guide.beatsLead", sub: "cheat.guide.beatsSub", go: null, link: null},
    outline: {now: "outline", done: null, lead: "cheat.guide.outlineLead", sub: "cheat.guide.outlineSub", go: "draft", link: "cheat.guide.goFirst"},
    people: {now: "beats", done: null, lead: "cheat.guide.peopleLead", sub: "cheat.guide.peopleSub", go: "draft", link: "cheat.guide.goRough"},
    seeds: {now: "beats", done: null, lead: "cheat.guide.seedsLead", sub: "cheat.guide.seedsSub", go: "draft", link: "cheat.guide.goRough"},
} as const satisfies Readonly<Record<GuideAt, {readonly now: Step; readonly done: Step | null; readonly lead: string; readonly sub: string; readonly go: "draft" | "beats" | null; readonly link: string | null}>>;
const SPLIT_COPY = {
    rough: {...COPY.rough, sub: "cheat.guide.roughSubSplit"},
    drafted: {...COPY.drafted, lead: "cheat.guide.draftedLeadSplit", sub: "cheat.guide.draftedSubSplit"},
} as const;
const copy = computed(() => (props.split && (props.at === "rough" || props.at === "drafted") ? SPLIT_COPY[props.at] : COPY[props.at]));
</script>

<template>
    <aside class="cfg cp-scope" :aria-label="text('cheat.guide.label')" :data-cheat-guide="props.at">
        <ol class="cfg-flow" :aria-label="text('cheat.guide.flow')">
            <li v-for="(step, at) in STEPS" :key="step" :aria-current="copy.now === step ? 'step' : undefined"><span v-if="at > 0" class="cfg-arrow" aria-hidden="true">→</span><span class="cfg-step" :data-state="copy.now === step ? 'now' : copy.done === step ? 'done' : undefined">{{ text(STEP[step]) }}</span></li>
        </ol>
        <div class="cfg-copy">
            <Transition name="cp-swap">
                <div :key="props.at">
                    <p class="cfg-lead">{{ text(copy.lead) }}</p>
                    <p class="cfg-sub">{{ text(copy.sub) }}</p>
                    <button v-if="copy.go !== null" type="button" class="cfg-go cp-hit nb-ui-focus-ring" data-cheat-guide-go @click="emit('go', copy.go)">{{ text(copy.link) }}<span class="i-lucide-arrow-right" aria-hidden="true" /></button>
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

.cfg-go {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-top: 8px;
    padding: 4px 0;
    border-radius: 6px;
    color: var(--accent-text);
    font-size: 12.5px;
    font-weight: 500;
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
