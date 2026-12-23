<script setup lang="ts">
import {Button, Checkbox, Field, Input, ModalDialog, Select, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {Candidate, PickView} from "../../shared/contracts";
import {draftText, inDraft} from "../draft";
import type {HarvestPlan, LoreDraft} from "../draft";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 收拢入书（同名 .md）。 */
const props = withDefaults(defineProps<{
    picks: readonly PickView[];
    /** 默认章名里用的名字。 */
    name: string;
    candidates?: readonly Candidate[] | null;
    /** 可选的种类。 */
    kinds?: readonly string[];
    /** 写进哪部作品；空是没有打开作品。 */
    target?: string;
    extracting?: boolean;
    busy?: boolean;
    error?: string;
    chapterDone?: boolean;
    loreDone?: boolean;
}>(), {candidates: null, kinds: () => [], target: "", extracting: false, busy: false, error: "", chapterDone: false, loreDone: false});

const emit = defineEmits<{(e: "close"): void; (e: "extract", nodes: string[]): void; (e: "copy", text: string): void; (e: "confirm", plan: HarvestPlan): void}>();

const text = useRoleplayText();
const chosen = ref(new Set(props.picks.map((pick) => pick.node)));
const title = ref(text("harvest.defaultTitle", {name: props.name}));
const withChapter = ref(props.picks.some(inDraft));
/** 自己改过的正文；没改过时跟着来源走。 */
const edited = ref<string | null>(null);
const body = computed(() => edited.value ?? draftText(props.picks, chosen.value));
const lore = ref<LoreDraft[]>([]);
/** 候选关掉就没了，再要得重新请求模型，所以也算没保存的。 */
const dirty = computed(() => edited.value !== null || title.value !== text("harvest.defaultTitle", {name: props.name}) || lore.value.length > 0);
const editing = ref<number | null>(null);
watch(() => props.candidates, (found) => {
    lore.value = (found ?? []).map((item, index) => ({id: index, name: item.name, kind: item.kind, text: item.text, checked: true}));
    editing.value = null;
}, {immediate: true});

const kindOptions = computed(() => props.kinds.map((kind) => ({label: kind, value: kind})));
const ready = (item: LoreDraft): boolean => item.name.trim() !== "" && item.text.trim() !== "";
const checked = computed(() => lore.value.filter((item) => item.checked));
const plan = computed<HarvestPlan>(() => ({
    chapter: withChapter.value && !props.chapterDone && body.value.trim() !== "" && title.value.trim() !== "" ? {title: title.value.trim(), text: body.value} : null,
    entries: props.loreDone ? [] : checked.value.filter(ready),
}));
const willWrite = computed(() => {
    const parts = [...(plan.value.chapter === null ? [] : [text("harvest.partChapter")]), ...(plan.value.entries.length === 0 ? [] : [text("harvest.partLore", {count: plan.value.entries.length})])];
    return parts.length === 0 ? text("harvest.nothing") : text("harvest.willWrite", {parts: parts.join(text("harvest.joiner"))});
});
const blocked = computed(() => props.target === "" || props.extracting || (plan.value.chapter === null && plan.value.entries.length === 0) || checked.value.some((item) => !ready(item)) && !props.loreDone);

function choose(node: string, on: boolean): void {
    const next = new Set(chosen.value);
    if (on) next.add(node);
    else next.delete(node);
    chosen.value = next;
}
function change(id: number, patch: Partial<LoreDraft>): void {
    lore.value = lore.value.map((item) => (item.id === id ? {...item, ...patch} : item));
}
</script>

<template>
    <!-- 挡页面：确认，写进作品前先看、先改，点头才写；框里是写什么的预览，要与页面隔开 -->
    <ModalDialog
        open
        :title="text('harvest.title')"
        :width="picks.length === 0 ? 420 : 920"
        :show-footer="picks.length > 0"
        :dirty="dirty"
        :busy="busy"
        :status="error"
        :confirm-label="target === '' ? text('harvest.copy') : text('harvest.confirm', {title: target})"
        show-cancel
        :cancel-label="text('common.cancel')"
        :confirm-disabled="target === '' ? body.trim() === '' : blocked"
        data-rp-harvest-dialog
        @update:open="(value: boolean) => value || emit('close')"
        @confirm="target === '' ? emit('copy', body) : emit('confirm', plan)"
    >
        <template #description>{{ target === "" ? text("harvest.noProject") : text("harvest.target", {title: target}) }}</template>
        <div v-if="picks.length === 0" class="rp-harvest__empty">
            <span class="i-lucide-bookmark" aria-hidden="true" />
            <h3>{{ text("harvest.emptyTitle") }}</h3>
            <p>{{ text("harvest.emptyHint") }}</p>
        </div>
        <div v-else class="rp-harvest">
            <section class="rp-harvest__sources" :aria-label="text('harvest.sources')">
                <header class="rp-harvest__head"><h3>{{ text("harvest.sources") }}</h3><span>{{ text("harvest.sourcesCount", {count: chosen.size}) }}</span></header>
                <ul>
                    <li v-for="pick in picks" :key="pick.node" class="rp-source" :data-rp-source="pick.node">
                        <Checkbox size="sm" :model-value="chosen.has(pick.node)" :label="pick.kind === 'director' ? text('harvest.director') : pick.speaker" @update:model-value="(on: boolean) => choose(pick.node, on)" />
                        <p class="rp-source__text">{{ pick.text }}</p>
                        <p v-if="!inDraft(pick)" class="rp-source__note">{{ text("harvest.isDirector") }}</p>
                    </li>
                </ul>
            </section>
            <div class="rp-harvest__result">
                <section v-if="!chapterDone" :aria-label="text('harvest.chapter')">
                    <header class="rp-harvest__head">
                        <Checkbox v-model="withChapter" size="sm" :label="text('harvest.chapter')" data-rp-with-chapter />
                        <span>{{ text("harvest.draftChars", {count: body.length}) }}</span>
                    </header>
                    <div v-if="withChapter" class="rp-harvest__chapter">
                        <Field :label="text('harvest.draftTitle')" hide-label><Input v-model="title" :maxlength="80" :placeholder="text('harvest.draftTitle')" data-rp-chapter-title /></Field>
                        <Textarea :model-value="body" autosize :min-rows="8" :max-rows="16" :aria-label="text('harvest.draft')" class="rp-harvest__draft" data-rp-draft @update:model-value="(value: string) => (edited = value)" />
                    </div>
                </section>
                <section v-if="!loreDone" :aria-label="text('harvest.lore')">
                    <header class="rp-harvest__head">
                        <h3>{{ text("harvest.lore") }}</h3>
                        <span v-if="lore.length > 0">{{ text("harvest.candidates", {checked: checked.length, count: lore.length}) }}</span>
                    </header>
                    <ul v-if="lore.length > 0" class="rp-harvest__candidates">
                        <li v-for="item in lore" :key="item.id" class="rp-candidate" :class="{'is-off': !item.checked}" :data-rp-candidate="item.name">
                            <div class="rp-candidate__head">
                                <Checkbox size="sm" :model-value="item.checked" :aria-label="item.name" @update:model-value="(on: boolean) => change(item.id, {checked: on})" />
                                <span class="rp-candidate__name">{{ item.name }}</span>
                                <span class="rp-candidate__kind">{{ item.kind }}</span>
                                <Button size="xs" variant="ghost" class="rp-candidate__edit" :aria-expanded="editing === item.id" @click="editing = editing === item.id ? null : item.id">{{ editing === item.id ? text("harvest.done") : text("harvest.edit") }}</Button>
                            </div>
                            <div v-if="editing === item.id" class="rp-candidate__form">
                                <div class="rp-candidate__row">
                                    <Input :model-value="item.name" size="sm" :maxlength="80" :aria-label="text('harvest.entryName')" @update:model-value="(value: string) => change(item.id, {name: value})" />
                                    <Select :model-value="item.kind" size="sm" :width="96" :options="kindOptions" :aria-label="text('harvest.kind')" @update:model-value="(value: string) => change(item.id, {kind: value})" />
                                </div>
                                <Textarea :model-value="item.text" size="sm" autosize :min-rows="3" :max-rows="10" :aria-label="text('harvest.entryText')" @update:model-value="(value: string) => change(item.id, {text: value})" />
                            </div>
                            <p v-else class="rp-candidate__text">{{ item.text }}</p>
                        </li>
                    </ul>
                    <p v-else-if="candidates !== null && !extracting" class="rp-source__note">{{ text("harvest.noCandidates") }}</p>
                    <div class="rp-harvest__find">
                        <Button size="sm" variant="secondary" :loading="extracting" :disabled="chosen.size === 0 || busy" data-rp-extract @click="emit('extract', [...chosen])">{{ extracting ? text("harvest.extracting") : candidates === null ? text("harvest.extract") : text("harvest.extractAgain") }}</Button>
                    </div>
                </section>
            </div>
        </div>
        <template #footer-leading="{fillsRow}">
            <span class="rp-harvest__will" :class="{'rp-harvest__will--row': fillsRow}" role="status" data-rp-will-write>{{ target === "" ? "" : willWrite }}</span>
        </template>
    </ModalDialog>
</template>

<style scoped>
.rp-harvest {
    display: grid;
    grid-template-columns: minmax(0, 0.62fr) minmax(0, 1fr);
    gap: 28px;
    padding-top: 14px;
}

.rp-harvest ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-harvest__result {
    display: flex;
    flex-direction: column;
    gap: 24px;
    min-width: 0;
}

.rp-harvest__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 28px;
    margin-bottom: 6px;
}

.rp-harvest__head h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.rp-harvest__head > span {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.rp-harvest__chapter {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.rp-harvest__draft :deep(textarea),
textarea.rp-harvest__draft {
    font-family: var(--rp-font-prose);
    font-size: 15px;
    line-height: 1.85;
}

.rp-source {
    padding: 8px 0 12px;
    border-bottom: var(--border-w) solid var(--divider);
}

.rp-source:last-child {
    border-bottom: 0;
}

.rp-source__text {
    display: -webkit-box;
    overflow: hidden;
    margin: 4px 0 0 23px;
    -webkit-box-orient: vertical;
    font-family: var(--rp-font-prose);
    font-size: 13px;
    -webkit-line-clamp: 4;
    line-height: 1.75;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-source__note {
    margin: 4px 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-source .rp-source__note {
    margin-left: 23px;
}

.rp-harvest__find {
    margin-top: 10px;
}

.rp-candidate {
    padding: 8px 0 12px;
    border-bottom: var(--border-w) solid var(--divider);
}

.rp-candidate__head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
}

.rp-candidate__name {
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-off .rp-candidate__name {
    color: var(--text-muted);
}

.rp-candidate__kind {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    font-size: var(--text-2xs);
    color: var(--accent-text);
}

.rp-candidate__edit {
    margin-left: auto;
}

.rp-candidate__text {
    margin: 2px 0 0 23px;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-candidate__form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 6px 0 0 23px;
}

.rp-candidate__row {
    display: flex;
    gap: 8px;
}

.rp-harvest__will {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.rp-harvest__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 20px 0 28px;
    text-align: center;
}

.rp-harvest__empty > span {
    width: 24px;
    height: 24px;
    margin-bottom: 6px;
    color: var(--text-muted);
}

.rp-harvest__empty h3 {
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 17px;
    font-weight: 600;
}

.rp-harvest__empty p {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

/* 页脚按钮平分整行时（窄屏），这句话自己占一行，不和按钮挤。 */
.rp-harvest__will--row {
    flex: 1 0 100%;
    padding-bottom: 8px;
}

@media (width < 720px) {
    .rp-harvest {
        grid-template-columns: minmax(0, 1fr);
        gap: 20px;
    }
}
</style>
