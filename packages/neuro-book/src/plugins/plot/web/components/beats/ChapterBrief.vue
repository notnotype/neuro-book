<script setup lang="ts">
/** 发给写手的内容，也就是写前简报（同名 .md）：日常收成一行极简触发条（0px 干扰细纲阅读），点开在右栏抽屉或原地展开全文、警告与细纲/字数调整。 */
import {computed, onBeforeUnmount, ref, useId, watch} from "vue";

import {Button, Field, IconButton, NumberInput, Textarea} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {BriefNote, BriefView} from "../../beats/chapter-loop";
import {failureText} from "../../page-shell";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterBrief"});

const props = withDefaults(defineProps<{
    view: BriefView | null;
    /** 写到了不能给写手的设定、原话没给的那几拍，写的是它们的原话。 */
    withheldBeats?: readonly string[];
    outline: string;
    targetWords: number;
    /** 拼好以后剧情、细纲或字数又变过。 */
    outdated: boolean;
    busy: boolean;
    failure: CanonFailure | null;
    open: boolean;
    /** `bar` 只画一行入口条；`drawer` 画抽屉主体；`card` 独立使用（收起为一行条，展开为原地整卡）。 */
    mode?: "card" | "bar" | "drawer";
    /** 由宿主传入的共享面板 ID：让 `mode="bar"` 的 `aria-controls` 精准指向 `mode="drawer"` 的真实 DOM ID。 */
    panelId?: string;
}>(), {withheldBeats: () => [], mode: "card", panelId: undefined});
const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "update:outline", outline: string): void;
    (event: "update:targetWords", words: number): void;
    (event: "generate"): void;
}>();

const text = usePlotText();
const fallbackId = useId();
const id = computed(() => props.panelId ?? fallbackId);

const wordCount = computed(() => (props.view?.text ?? "").replace(/\s+/gu, "").length);
const count = computed(() => text("cheat.words", {count: wordCount.value}));
const withheldTotal = computed(() => (props.view?.withheld.length ?? 0) + props.withheldBeats.length);
const briefState = computed(() => (props.busy ? "busy" : props.failure !== null ? "failed" : props.view === null ? "none" : props.outdated ? "outdated" : "ready"));

/** 全文按行画：标题行去掉井号、画成小标题，别的逐字照原样。复制的是原文。 */
const lines = computed(() => (props.view?.text ?? "").split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    const title = /^(#{1,6}) (.+)$/u.exec(line);
    return [{key: index, level: title === null ? null : title[1]!.length, text: title === null ? line : title[2]!}];
}));

const adjusting = ref(false);
const words = ref(String(props.targetWords));
watch(() => props.targetWords, (next) => (words.value = String(next)));
const MIN_WORDS = 1;
const MAX_WORDS = 100_000;
function setWords(value: string): void {
    words.value = value;
    const parsed = Number(value);
    if (value.trim() !== "" && Number.isInteger(parsed) && parsed >= MIN_WORDS && parsed <= MAX_WORDS) emit("update:targetWords", parsed);
}

const NOTE_KEY = {
    "nbook.plot.brief.noPresentation": "loop.brief.noPresentation",
    "nbook.plot.brief.payoffWithheld": "loop.brief.payoffWithheld",
    "nbook.plot.instruction.flashbackMismatch": "loop.brief.flashbackMismatch",
} as const satisfies Readonly<Record<BriefNote["code"], string>>;
const noteText = (note: BriefNote): string => text(NOTE_KEY[note.code], {names: note.names.join(text("fmt.list"))});

const hints = computed(() => (props.view === null ? [] : [
    ...props.view.notes.map((note) => ({key: note.code as string, text: noteText(note)})),
    ...(props.withheldBeats.length === 0 ? [] : [{key: "beats", text: text("loop.brief.beatsKept", {beats: props.withheldBeats.map((w) => `“${w}”`).join("")})}]),
    ...(props.view.withheld.length === 0 ? [] : [{key: "notes", text: text("loop.brief.notesKept", {count: props.view.withheld.length})}]),
    ...(props.view.omitted.length === 0 ? [] : [{key: "omitted", text: text("loop.brief.omitted", {names: props.view.omitted.join(text("fmt.list"))})}]),
]));

const copied = ref<"idle" | "copied" | "failed">("idle");
let timer: ReturnType<typeof setTimeout> | undefined;
watch(() => props.view, () => (copied.value = "idle"));
onBeforeUnmount(() => clearTimeout(timer));
async function copy(): Promise<void> {
    if (props.view === null) return;
    copied.value = await navigator.clipboard.writeText(props.view.text).then(() => "copied" as const, () => "failed" as const);
    clearTimeout(timer);
    timer = setTimeout(() => (copied.value = "idle"), 1800);
}
const COPY = {idle: {key: "loop.brief.copy", icon: "i-lucide-copy"}, copied: {key: "loop.brief.copied", icon: "i-lucide-check"}, failed: {key: "loop.brief.copyFailed", icon: "i-lucide-triangle-alert"}} as const;

const showStrip = computed(() => props.mode === "bar" || (props.mode === "card" && !props.open));
const showPanel = computed(() => props.mode === "drawer" || (props.mode === "card" && props.open));
</script>

<template>
    <!-- 极简一行触发条：平时 0px 干扰细纲阅读 -->
    <section v-if="showStrip" class="cb-strip" data-chapter-brief :data-brief-state="briefState">
        <button type="button" class="cb-strip__open nb-ui-focus-ring" :aria-expanded="props.open" :aria-controls="id" data-brief-toggle @click="emit('update:open', !props.open)">
            <span class="cb-strip__icon i-lucide-message-square-text" aria-hidden="true" />
            <span class="cb-strip__text">
                <span class="cb-strip__title">{{ text("loop.brief.title") }}</span>
                <span v-if="props.view !== null" class="cb-strip__meta">{{ count }}</span>
                <span v-else-if="props.busy" class="cb-strip__meta">{{ text("loop.brief.busy") }}</span>
                <span v-if="props.failure !== null" class="cb-strip__warn">· {{ text("loop.brief.failed") }}</span>
                <span v-else-if="props.outdated" class="cb-strip__warn">· {{ text("loop.brief.outdated") }}</span>
                <span v-else-if="withheldTotal > 0" class="cb-strip__warn">· {{ text("loop.brief.withheldBadge", {count: withheldTotal}) }}</span>
            </span>
        </button>
        <div class="cb-strip__acts">
            <IconButton
                v-if="props.view !== null"
                size="xs"
                :icon-class="COPY[copied].icon"
                :title="text(COPY[copied].key)"
                :aria-label="text(COPY[copied].key)"
                :data-copied="copied"
                data-brief-copy
                @click="copy"
            />
            <IconButton
                size="xs"
                icon-class="i-lucide-chevron-right"
                :title="text('loop.brief.openDrawer')"
                :aria-label="text('loop.brief.openDrawer')"
                @click="emit('update:open', !props.open)"
            />
        </div>
    </section>

    <!-- 完整写前简报抽屉 / 展开面板 -->
    <section v-else-if="showPanel" :id="id" class="cb-panel" :class="{'cb-panel--drawer': props.mode === 'drawer'}" data-open data-chapter-brief :data-brief-state="briefState">
        <header class="cb-panel__head">
            <div class="cb-panel__titles">
                <h3 class="cb-panel__title">{{ text("loop.brief.title") }}</h3>
                <p class="cb-panel__sub">
                    {{ props.view !== null ? text("loop.brief.drawerSub", {words: count, target: props.targetWords}) : text(props.failure !== null ? "loop.brief.failed" : "loop.brief.busy") }}
                </p>
            </div>
            <div class="cb-panel__head-acts">
                <Button v-if="props.view !== null" size="xs" variant="paper" :icon-class="COPY[copied].icon" :data-copied="copied" data-brief-copy @click="copy">{{ text(COPY[copied].key) }}</Button>
                <IconButton size="xs" icon-class="i-lucide-x" :title="text('loop.brief.closeDrawer')" :aria-label="text('loop.brief.closeDrawer')" data-brief-toggle data-brief-close @click="emit('update:open', false)" />
            </div>
        </header>

        <div class="cb-panel__body">
            <div v-if="props.failure !== null || props.outdated" class="cb-bar" :data-tone="props.failure !== null ? 'danger' : 'warning'">
                <p v-if="props.failure !== null" class="cb-failure" role="alert" data-brief-failure>{{ failureText(props.failure, text) }}</p>
                <p v-else role="status" data-brief-outdated>{{ text("loop.brief.outdated") }}</p>
                <Button size="xs" variant="accent" :loading="props.busy" data-brief-generate @click="emit('generate')">{{ text(props.failure !== null ? "cheat.draftRetry" : "loop.brief.regenerate") }}</Button>
            </div>

            <div v-if="props.view === null && props.failure === null" class="cp-lines cb-wait" aria-busy="true" />

            <template v-if="props.view !== null">
                <section v-if="hints.length > 0" class="cb-hints" data-brief-hints>
                    <h4>{{ text("loop.brief.hints") }}</h4>
                    <ul><li v-for="hint in hints" :key="hint.key" :data-brief-note="hint.key">{{ hint.text }}</li></ul>
                </section>

                <div class="cb-paper" data-brief-text>
                    <p v-for="line in lines" :key="line.key" :class="line.level === null ? 'cb-line' : 'cb-part'" :data-level="line.level ?? undefined">{{ line.text }}</p>
                </div>
            </template>

            <div v-if="props.view !== null || props.failure !== null" class="cb-adjust">
                <button type="button" class="cb-adjust__toggle nb-ui-focus-ring" :aria-expanded="adjusting" data-brief-adjust @click="adjusting = !adjusting">
                    <span>{{ text(adjusting ? "loop.brief.adjustDone" : "loop.brief.adjust") }}</span>
                    <span class="cb-adjust__chevron i-lucide-chevron-down" aria-hidden="true" />
                </button>
                <Transition name="nb-ui-expand">
                    <div v-if="adjusting" class="nb-ui-expand">
                        <div>
                            <div class="cb-inputs" data-brief-inputs>
                                <Field size="sm" :label="text('loop.brief.targetWords')">
                                    <NumberInput class="cb-words" :model-value="words" size="sm" :min="String(MIN_WORDS)" :max="String(MAX_WORDS)" step="100" data-brief-words @update:model-value="setWords" />
                                </Field>
                                <Field size="sm" :label="text('loop.brief.outline')">
                                    <Textarea :model-value="props.outline" size="sm" autosize :min-rows="3" :max-rows="10" :maxlength="20000" data-brief-outline @update:model-value="emit('update:outline', $event)" />
                                </Field>
                            </div>
                        </div>
                    </div>
                </Transition>
            </div>
        </div>

        <footer v-if="props.mode === 'drawer'" class="cb-panel__foot">
            <span class="cb-panel__sync">{{ text("loop.brief.syncNote") }}</span>
            <Button v-if="props.failure === null && !props.outdated" size="xs" variant="paper" :loading="props.busy" data-brief-generate @click="emit('generate')">{{ text("loop.brief.regenerate") }}</Button>
        </footer>
    </section>
</template>

<style scoped>
/* 极简一行触发条 */
.cb-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 8px 8px 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--bg-panel) 65%, var(--bg-sidebar));
    transition: background-color var(--motion-fast), border-color var(--motion-fast);
}

.cb-strip:hover {
    border-color: var(--border-strong);
    background: var(--bg-panel);
}

.cb-strip__open {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 7px;
    border-radius: 5px;
    text-align: start;
}

.cb-strip__icon {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
}

.cb-strip__text {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px;
}

.cb-strip__title {
    color: var(--text-secondary);
    font-size: 12.5px;
    font-weight: 500;
}

.cb-strip__meta {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    opacity: 0.85;
}

.cb-strip__warn {
    color: var(--status-warning);
    font-size: 11.5px;
}

.cb-strip__acts {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
}

/* 展开面板 / 抽屉 */
.cb-panel {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.cb-panel--drawer {
    height: 100%;
    border-radius: var(--radius-dialog);
}

.cb-panel__head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--divider);
}

.cb-panel__titles {
    min-width: 0;
}

.cb-panel__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--cp-serif);
    font-size: 14.5px;
    font-weight: 600;
}

.cb-panel__sub {
    margin: 2px 0 0;
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}

.cb-panel__head-acts {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
}

.cb-panel__body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    padding: 12px 14px 16px;
    overflow: hidden auto;
}

.cb-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.5;
}

.cb-bar[data-tone="danger"] {
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
}

.cb-bar > p {
    min-width: 0;
    margin: 0;
}

.cb-failure {
    color: var(--status-danger);
}

.cb-wait {
    margin: 4px 0;
}

.cb-hints {
    padding: 9px 11px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.5;
}

.cb-hints > h4 {
    margin: 0 0 4px;
    font-size: 12px;
    font-weight: 600;
}

.cb-hints > ul {
    margin: 0;
    padding-inline-start: 16px;
}

.cb-paper {
    padding: 12px 14px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-secondary);
    font-size: 12.5px;
    line-height: 1.65;
    user-select: text;
    word-break: break-word;
}

.cb-part,
.cb-line {
    margin: 0;
    overflow-wrap: anywhere;
}

.cb-part {
    margin: 10px 0 4px;
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.45;
}

.cb-part[data-level="1"] {
    font-family: var(--cp-serif);
    font-size: 13.5px;
}

.cb-part:first-child,
.cb-part + .cb-part {
    margin-top: 0;
}

.cb-line {
    margin-bottom: 4px;
    white-space: pre-wrap;
}

.cb-adjust {
    padding-top: 10px;
    border-top: 1px solid var(--divider);
}

.cb-adjust__toggle {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    padding: 4px 0;
    border-radius: 5px;
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: 500;
}

.cb-adjust__chevron {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-fast);
}

.cb-adjust__toggle[aria-expanded="true"] > .cb-adjust__chevron {
    transform: rotate(180deg);
}

.cb-inputs {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 10px;
}

.cb-words {
    width: 9em;
}

.cb-panel__foot {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--divider);
    background: var(--bg-sidebar);
}

.cb-panel__sync {
    color: var(--text-muted);
    font-size: 11.5px;
}

@container chapter-plot (max-width: 280px) {
    .cb-panel__head {
        flex-wrap: wrap;
        gap: 6px;
        padding: 10px 10px;
    }

    .cb-panel__title {
        font-size: 13.5px;
    }

    .cb-panel__body {
        padding: 10px 10px 12px;
    }

    .cb-panel__foot {
        padding: 8px 10px;
    }
}
</style>
