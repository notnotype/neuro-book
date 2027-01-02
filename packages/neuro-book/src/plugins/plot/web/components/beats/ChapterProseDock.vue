<script setup lang="ts">
/** “稿子”页的底栏（同名 .md）：照看着的那一版说一句再改、再写一版、三个点，与这一页唯一的主按钮；正在写时只有写到多少字和停下。 */
import {computed} from "vue";

import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {ChapterProseUi} from "../../beats/use-chapter-prose";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterProseDock"});

const props = withDefaults(defineProps<{
    prose: ChapterProseUi;
    /** 这部作品此刻只读的原因：不能写进正文，也不再起新的。 */
    blocked?: string | null;
}>(), {blocked: null});
const emit = defineEmits<{back: []}>();
/** 写到一半的那句话，由面板按章留着：换页、换章回来还在。 */
const said = defineModel<string>({default: ""});

const text = usePlotText();
const {live, viewed, primary, busy, undecided, rows} = props.prose;
const empty = computed(() => live.value === null && rows.value.length === 0);
const menu = computed<DropdownMenuItemData[]>(() => [
    {id: "details", label: text("cheat.prose.details"), iconClass: "i-lucide-history"},
    ...(undecided.value ? [{id: "sep", label: "", separator: true}, {id: "reject", label: text("cheat.prose.reject"), description: text("cheat.prose.rejectNote"), iconClass: "i-lucide-undo-2", tone: "danger" as const}] : []),
]);
function onMenu(id: string): void {
    if (id === "details") props.prose.details();
    else if (id === "reject") props.prose.reject();
}
function send(): void {
    const words = said.value.trim();
    if (words === "" || busy.value || props.blocked !== null) return;
    said.value = "";
    props.prose.again(words);
}
</script>

<template>
    <div class="cpd cp-scope">
        <Transition name="nb-ui-expand">
            <div v-if="viewed !== null && live === null" class="nb-ui-expand"><div>
                <form class="cpd-refine" data-prose-refine @submit.prevent="send">
                    <input v-model="said" type="text" class="cpd-input" autocomplete="off" :placeholder="text('cheat.prose.refinePlaceholder', {no: viewed.version})" :aria-label="text('cheat.prose.refineLabel', {no: viewed.version})" data-prose-refine-text>
                    <button type="submit" class="cpd-send nb-ui-focus-ring" :data-ready="said.trim() === '' ? undefined : ''" :disabled="busy || props.blocked !== null" :aria-label="text('cheat.prose.refineSend')" :title="props.blocked ?? text('cheat.prose.refineSend')" data-prose-refine-send><span class="i-lucide-corner-down-left" aria-hidden="true" /></button>
                </form>
            </div></div>
        </Transition>
        <footer class="cp-dock" data-prose-dock :data-state="live !== null ? live.phase : empty ? 'empty' : 'ready'">
            <template v-if="live !== null">
                <span class="cp-dock__state" data-tone="busy" data-prose-progress><i aria-hidden="true" /><span>{{ live.phase === "reviewing" ? text("cheat.prose.polishing") : text("cheat.prose.written", {count: live.words}) }}</span></span>
                <button type="button" class="cp-dock__go cpd-stop nb-ui-focus-ring" :disabled="busy" data-prose-stop @click="props.prose.stop()">{{ text(live.phase === "reviewing" ? "cheat.prose.keepFirst" : "cheat.prose.stop") }}</button>
            </template>
            <template v-else-if="empty">
                <span class="cp-dock__state" data-tone="warn"><i aria-hidden="true" /><span>{{ text("cheat.prose.noneYet") }}</span></span>
                <button type="button" class="cp-dock__go nb-ui-focus-ring" data-prose-dock-back @click="emit('back')">{{ text("cheat.prose.back") }}</button>
            </template>
            <template v-else>
                <button type="button" class="cp-dock__quiet cpd-again nb-ui-focus-ring" :disabled="busy || props.blocked !== null" :title="props.blocked ?? text('cheat.prose.again')" :aria-label="text('cheat.prose.again')" data-prose-again @click="props.prose.again('')"><span class="cpd-again__icon i-lucide-rotate-cw" aria-hidden="true" /><span class="cpd-again__word">{{ text("cheat.prose.again") }}</span></button>
                <DropdownMenu :items="menu" align="start" side="top" @select="onMenu">
                    <button type="button" class="cp-dock__ways nb-ui-focus-ring" :title="text('cheat.prose.more')" :aria-label="text('cheat.prose.more')" data-prose-more><span class="i-lucide-ellipsis" aria-hidden="true" /></button>
                </DropdownMenu>
                <button v-if="primary !== null" type="button" class="cp-dock__go cp-dock__go--main cpd-use nb-ui-focus-ring" :disabled="busy || props.blocked !== null" :title="props.blocked ?? undefined" data-prose-use @click="(event) => event.detail <= 1 && primary?.run()">{{ primary.label }}</button>
            </template>
        </footer>
    </div>
</template>

<style scoped>
.cpd-refine {
    position: relative;
    display: flex;
    align-items: center;
    padding: 8px 10px 2px;
}

.cpd-input {
    width: 100%;
    height: 32px;
    padding: 0 32px 0 11px;
    border: 1px solid var(--border-color);
    border-radius: 9px;
    background: var(--bg-panel);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    color: var(--text-main);
    font-size: 12.5px;
    outline: none;
    text-overflow: ellipsis;
    transition: border-color var(--motion-fast), box-shadow var(--motion-fast);
}

.cpd-input::placeholder {
    color: var(--text-muted);
    opacity: 0.85;
}

.cpd-input:focus {
    border-color: var(--accent-main);
    box-shadow: 0 0 0 2px var(--accent-bg);
}

.cpd-send {
    position: absolute;
    top: 12px;
    right: 14px;
    display: grid;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--text-muted);
    opacity: 0.55;
    place-items: center;
    transition: opacity var(--motion-fast), background-color var(--motion-fast), color var(--motion-fast);
}

.cpd-send > span {
    width: 13px;
    height: 13px;
}

.cpd-send[data-ready],
.cpd-input:focus + .cpd-send {
    opacity: 1;
}

.cpd-send:hover:not(:disabled) {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.cpd-again {
    margin-inline-start: -2px;
}

.cpd-again > .cpd-again__icon {
    display: none;
}

/* 主按钮要写明怎么落，字可能很长：窄时把地方让给它。 */
@container chapter-plot (max-width: 320px) {
    .cpd-again {
        width: 30px;
        padding: 0;
        justify-content: center;
    }

    .cpd-again > .cpd-again__icon {
        display: block;
    }

    .cpd-again__word {
        display: none;
    }

    .cpd-use {
        padding: 0 11px;
    }
}

.cpd-again + .cp-dock__ways {
    margin-inline-start: -6px;
}

.cpd-use {
    margin-inline-start: auto;
    padding: 0 14px;
}

.cpd-stop {
    color: var(--status-danger);
}

.cpd-stop:disabled {
    opacity: 0.6;
}
</style>
