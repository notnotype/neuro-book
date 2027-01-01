<script setup lang="ts">
/** 开写之前交代一句（同名 .md）：写正文按钮旁边的“交代”，点开是一块能打字的地方、几句常用说法与“写完顺手润一遍”。 */
import {computed, nextTick, useTemplateRef, watch} from "vue";

import {Checkbox, Popover} from "@notnotype/nb-ui/components";

import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterPrewrite"});

const props = withDefaults(defineProps<{
    /** 浮层贴着哪一条底栏展开，宽度也跟它。 */
    dock?: HTMLElement | null;
    /** 这部作品此刻只读的原因：能写交代，不能开写。 */
    blocked?: string | null;
}>(), {dock: null, blocked: null});
const emit = defineEmits<{start: []}>();
const open = defineModel<boolean>("open", {default: false});
/** 交代的那句，由面板按章留着；开写以后由面板清掉。 */
const said = defineModel<string>({default: ""});
const polish = defineModel<boolean>("polish", {default: false});

const text = usePlotText();
const PHRASES = ["hard", "fast", "short", "action", "cold"] as const;
const PHRASE = {hard: "cheat.prewrite.phraseHard", fast: "cheat.prewrite.phraseFast", short: "cheat.prewrite.phraseShort", action: "cheat.prewrite.phraseAction", cold: "cheat.prewrite.phraseCold"} as const;

const anchor = useTemplateRef<HTMLButtonElement>("anchor");
const box = useTemplateRef<HTMLTextAreaElement>("box");
// 浮层打开以后才挂上，晚几拍说不准：等输入框出现再落光标，停在字后面。
watch(box, (element) => {
    if (element === null) return;
    element.focus({preventScroll: true});
    element.setSelectionRange(element.value.length, element.value.length);
}, {flush: "post"});

/** 左右各让 10 像素，和上面的纸卡对齐。 */
const width = computed(() => (open.value && props.dock !== null ? `${String(props.dock.offsetWidth - 20)}px` : undefined));
const reference = computed(() => {
    const {dock} = props;
    return dock === null ? null : {getBoundingClientRect: () => dock.getBoundingClientRect(), contextElement: dock};
});

/** 常用说法只填进去，接在已有的后面，不直接开写；填过的不重复填。 */
function fill(phrase: string): void {
    const now = said.value.trim();
    if (!now.includes(phrase)) said.value = now === "" ? phrase : `${now.replace(/[，,。.]+$/u, "")}${text("cheat.prewrite.join")}${phrase}`;
    void nextTick(() => box.value?.focus({preventScroll: true}));
}
function start(): void {
    if (props.blocked !== null) return;
    open.value = false;
    emit("start");
}
/** 回车开写，Shift 加回车换行；输入法选字的那一下回车不算。 */
function onKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    start();
}
</script>

<template>
    <button ref="anchor" type="button" class="cp-dock__quiet cpw-open nb-ui-focus-ring" aria-haspopup="dialog" :aria-expanded="open" :aria-label="text('cheat.prewrite.title')" :title="text('cheat.prewrite.title')" data-cheat-prewrite @click="open = !open">
        <span class="i-lucide-pen-line" aria-hidden="true" /><span class="cpw-open__word">{{ text("cheat.prewrite.open") }}</span>
        <Transition name="cp-pop"><i v-if="said.trim() !== '' || polish" class="cpw-open__dot" aria-hidden="true" data-cheat-prewrite-set /></Transition>
    </button>
    <Popover v-model:open="open" :anchor="anchor" :reference="reference" side="top" :side-offset="6" :label="text('cheat.prewrite.title')" content-class="cpw-pop cp-scope" :style="{width}">
        <div class="cpw" data-prewrite>
            <header class="cpw-head">
                <b>{{ text("cheat.prewrite.title") }}</b>
                <button v-if="said !== ''" type="button" class="cpw-link cp-hit nb-ui-focus-ring" data-prewrite-clear @click="said = ''">{{ text("cheat.prewrite.clear") }}</button>
                <button type="button" class="cpw-close cp-hit nb-ui-focus-ring" :aria-label="text('cheat.prewrite.close')" :title="text('cheat.prewrite.close')" data-prewrite-close @click="open = false"><span class="i-lucide-x" aria-hidden="true" /></button>
            </header>
            <textarea ref="box" v-model="said" class="cpw-box" rows="3" :placeholder="text('cheat.prewrite.placeholder')" :aria-label="text('cheat.prewrite.title')" data-prewrite-text @keydown="onKey" />
            <div class="cpw-phrases">
                <button v-for="phrase in PHRASES" :key="phrase" type="button" class="cpw-phrase nb-ui-focus-ring" :data-prewrite-phrase="phrase" @click="fill(text(PHRASE[phrase]))">{{ text(PHRASE[phrase]) }}</button>
            </div>
            <div class="cpw-polish">
                <Checkbox v-model="polish" size="sm" label-tone="secondary" :label="text('cheat.prewrite.polish')" data-prewrite-polish />
                <span class="cpw-hint">{{ text(polish ? "cheat.prewrite.polishOn" : "cheat.prewrite.polishOff") }}</span>
            </div>
            <footer class="cpw-foot">
                <span class="cpw-hint">{{ text("cheat.prewrite.enter") }}</span>
                <button type="button" class="cp-dock__go cp-dock__go--main nb-ui-focus-ring" :disabled="props.blocked !== null" :title="props.blocked ?? undefined" data-prewrite-start @click="start"><span class="i-lucide-feather" aria-hidden="true" />{{ text("cheat.prewrite.start") }}</button>
            </footer>
        </div>
    </Popover>
</template>

<style scoped>
.cpw-open__dot {
    position: absolute;
    top: 5px;
    right: 4px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent-main);
}

.cpw-head {
    display: flex;
    height: 22px;
    align-items: center;
    gap: 4px;
    margin-bottom: 8px;
}

.cpw-head b {
    flex: 1;
    font-size: 13px;
    font-weight: 600;
}

.cpw-link {
    height: 22px;
    padding: 0 6px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11.5px;
}

.cpw-close {
    display: grid;
    width: 22px;
    height: 22px;
    margin-inline-end: -4px;
    border-radius: 6px;
    color: var(--text-muted);
    place-items: center;
}

.cpw-close > span {
    width: 13px;
    height: 13px;
}

.cpw-link:hover,
.cpw-close:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.cpw-box {
    display: block;
    width: 100%;
    min-height: 74px;
    max-height: 136px;
    padding: 9px 10px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: color-mix(in srgb, var(--bg-subtle) 50%, var(--bg-panel));
    color: var(--text-main);
    font-size: 13px;
    field-sizing: content;
    line-height: 1.55;
    outline: none;
    resize: none;
    transition: background-color var(--motion-fast), border-color var(--motion-fast), box-shadow var(--motion-fast);
}

.cpw-box::placeholder {
    color: var(--text-muted);
    opacity: 0.82;
}

.cpw-box:focus {
    border-color: var(--accent-main);
    background: var(--bg-panel);
    box-shadow: 0 0 0 2px var(--accent-bg);
}

.cpw-phrases {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
}

.cpw-phrase {
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 11.5px;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.cpw-phrase:hover {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.cpw-polish,
.cpw-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.cpw-polish {
    margin-top: 10px;
}

.cpw-foot {
    margin-top: 11px;
    padding-top: 10px;
    border-top: 1px solid var(--cp-line);
}

.cpw-hint {
    color: var(--text-muted);
    font-size: 11px;
}

/* 放不下时只留笔，名字在悬停与读屏里。 */
@container chapter-plot (max-width: 360px) {
    .cpw-open {
        width: 30px;
        padding: 0;
        justify-content: center;
    }

    .cpw-open__word {
        display: none;
    }
}

[data-said="used"] .cpw-open {
    width: 30px;
    padding: 0;
    justify-content: center;
}

[data-said="used"] .cpw-open__word {
    display: none;
}
</style>

<!-- 浮层画在页面最外层，不在这个组件里面：外框的样子要写成全局的。 -->
<style>
.cpw-pop.nb-ui-popover-surface {
    --nb-popover-radius: 12px;
    max-width: 420px;
    padding: 13px 14px 12px;
    border-radius: 12px;
    background: var(--bg-panel);
}
</style>
