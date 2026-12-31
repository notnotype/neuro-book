<script setup lang="ts">
/**
 * 书籍信息窗口的“开书契约”（同名 .md）：一行一项，点一行就地改；没立过时可以现在立。一次只改一处，换到别处之前有没保存的字先问。
 */
import {Button, Input, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import type {BookPageHost} from "nbook/plugins/projects/shared/contracts";
import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";

import portrait from "../assets/lyra.webp";
import {splitTone} from "../pact";
import type {Pact, PactField, PactModel, PactRefusal, PactRule} from "../pact";
import {useBookOpeningText} from "../text";
import ToneChips from "./ToneChips.vue";

defineOptions({name: "PactPage"});

const props = defineProps<{model: PactModel; host: BookPageHost}>();

const text = useBookOpeningText();
const pact = computed(() => (props.model.state.value.kind === "ready" ? props.model.state.value.pact : null));

const TEXT_MAX = 2000;
const NAME_MAX = 100;
/** 页面上的先后；题材与基调画成小牌，单独一种编辑。 */
const FIELDS = ["premise", "tone", "hero", "foe", "stakes"] as const;

/** 正在改的一处：开始改时看到的值与输入框里的字。`rule` 的 `base` 为 null 是新添一条。 */
type Editing =
    | {readonly kind: "text"; readonly field: Exclude<PactField, "tone">; readonly base: string}
    | {readonly kind: "tone"; readonly base: readonly string[]}
    | {readonly kind: "rule"; readonly base: PactRule | null};
const editing = shallowRef<Editing | null>(null);
const words = ref("");
const genre = ref("");
const keywords = ref("");
const rule = ref({name: "", text: "", cost: ""});
const refusal = ref<PactRefusal | null>(null);

const joined = (tone: readonly string[]): string => tone.join(text("landing.join"));
const toneValue = (): string[] => {
    const rest = splitTone(keywords.value);
    const first = genre.value.trim();
    // 第一项总是题材：只填了基调时题材写“未定”，不让第一个关键词顶成题材。
    return first === "" && rest.length === 0 ? [] : [first === "" ? text("bookPact.undecided") : first, ...rest];
};
const dirty = computed(() => {
    const now = editing.value;
    if (now === null) return false;
    if (now.kind === "text") return words.value.trim() !== now.base.trim();
    if (now.kind === "tone") return joined(toneValue()) !== joined(now.base);
    const base = now.base ?? {name: "", text: "", cost: ""};
    return (["name", "text", "cost"] as const).some((key) => rule.value[key].trim() !== base[key].trim());
});
const label = computed(() => {
    const now = editing.value;
    if (now === null) return "";
    if (now.kind === "rule") return text(now.base === null ? "bookPact.newRule" : "bookPact.editRule");
    return text(`bookPact.fields.${now.kind === "tone" ? "tone" : now.field}`);
});
const empty = computed(() => editing.value?.kind === "rule" && rule.value.name.trim() === "" && rule.value.text.trim() === "");

const root = ref<HTMLElement | null>(null);
const keyOf = (now: Editing): string => (now.kind === "rule" ? now.base?.id ?? "new" : now.kind === "tone" ? "tone" : now.field);

function open(next: Editing): void {
    refusal.value = null;
    editing.value = next;
    if (next.kind === "text") words.value = next.base;
    else if (next.kind === "tone") {
        genre.value = next.base[0] ?? "";
        keywords.value = joined(next.base.slice(1));
    } else rule.value = {name: next.base?.name ?? "", text: next.base?.text ?? "", cost: next.base?.cost ?? ""};
    void nextTick(() => {
        const field = root.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>("[data-pact-editing] :is(input, textarea)");
        field?.focus({preventScroll: true});
        field?.setSelectionRange(field.value.length, field.value.length);
        field?.closest("[data-pact-editing]")?.scrollIntoView({block: "nearest"});
    });
}
/** 收起编辑；`back` 时焦点还给原来那一行。 */
function close(back: boolean): void {
    const now = editing.value;
    editing.value = null;
    refusal.value = null;
    if (back && now !== null) void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-pact-edit="${CSS.escape(keyOf(now))}"]`)?.focus({preventScroll: true}));
}
const edit = (next: Editing): void => props.host.settle(() => open(next));
const editField = (field: PactField, now: Pact): void => edit(field === "tone" ? {kind: "tone", base: now.tone} : {kind: "text", field, base: now[field]});

async function settled(result: PactRefusal | null, back: boolean): Promise<boolean> {
    refusal.value = result;
    if (result === null) {
        close(back);
        return true;
    }
    if (result === "conflict") rebase();
    return false;
}
/** 别处改过：以存着的新值为准，再点一次保存就是作者看过之后的决定。那条规矩已经被删掉时改成新添。 */
function rebase(): void {
    const [now, stored] = [editing.value, pact.value];
    if (now === null || stored === null) return;
    if (now.kind === "text") editing.value = {...now, base: stored[now.field]};
    else if (now.kind === "tone") editing.value = {...now, base: stored.tone};
    else if (now.base !== null) editing.value = {...now, base: stored.rules.find(({id}) => id === now.base?.id) ?? null};
}

async function save(back = true): Promise<boolean> {
    const now = editing.value;
    if (now === null) return true;
    if (now.kind === "text") return settled(await props.model.save(now.field, words.value.trim(), now.base), back);
    if (now.kind === "tone") return settled(await props.model.save("tone", toneValue(), now.base), back);
    return settled(now.base === null ? await props.model.addRule(rule.value) : await props.model.saveRule({...rule.value, id: now.base.id}, now.base), back);
}
async function submit(): Promise<void> {
    if (props.model.busy.value || empty.value) return;
    const changed = dirty.value;
    if (await save() && changed) props.host.saved();
}
async function remove(base: PactRule): Promise<void> {
    if (await settled(await props.model.removeRule(base), false)) props.host.saved();
}
async function start(): Promise<void> {
    if (await props.model.start(props.host.description.value) === null) props.host.saved();
}

watch([dirty, label, empty], () => {
    props.host.draft(dirty.value
        ? {label: label.value, ...(empty.value ? {} : {save: () => save(false)}), discard: () => close(false)}
        : null);
});
onBeforeUnmount(() => props.host.draft(null));

// 刚立下（在这一页，或在书籍信息页上点的“现在立契约”）：直接从一句话写起。
const begin = (): void => {
    if (pact.value !== null && props.model.takeFresh()) open({kind: "text", field: "premise", base: pact.value.premise});
};
watch(pact, begin);
onMounted(begin);
</script>

<template>
    <div ref="root" class="pact-page" data-pact-page>
        <template v-if="pact !== null">
            <BookGroup :title="text('bookPact.core')" :note="text('bookPact.coreNote')">
                <p class="pact-page__by"><img :src="portrait" alt=""><span>{{ text('bookPact.by', {title: host.title.value}) }}</span></p>
                <template v-for="field in FIELDS" :key="field">
                    <form v-if="editing !== null && editing.kind !== 'rule' && (editing.kind === 'tone' ? 'tone' : editing.field) === field" class="pact-page__row pact-page__row--editing" data-pact-editing @submit.prevent="submit">
                        <span class="pact-page__key">{{ text(`bookPact.fields.${field}`) }}</span>
                        <div class="pact-page__edit">
                            <div v-if="field === 'tone'" class="pact-page__pair">
                                <Input v-model="genre" :maxlength="NAME_MAX" :placeholder="text('bookPact.genreHint')" :aria-label="text('bookPact.genre')" data-pact-genre />
                                <Input v-model="keywords" :maxlength="TEXT_MAX" :placeholder="text('bookPact.keywordsHint')" :aria-label="text('bookPact.keywords')" data-pact-keywords />
                            </div>
                            <Textarea v-else v-model="words" autosize :rows="field === 'premise' ? 2 : 3" :min-rows="field === 'premise' ? 2 : 3" :max-rows="10" line-height="1.65" :maxlength="TEXT_MAX" :aria-label="text(`bookPact.fields.${field}`)" data-pact-text />
                            <p v-if="refusal !== null" class="pact-page__refusal" role="alert">{{ text(refusal === 'conflict' ? 'bookPact.conflict' : 'bookPact.notSaved') }}</p>
                            <div class="pact-page__actions" data-book-page-actions>
                                <Button size="sm" variant="ghost" data-pact-cancel @click="close(true)">{{ text('bookPact.cancel') }}</Button>
                                <Button size="sm" variant="primary" type="submit" :loading="model.busy.value" data-pact-save>{{ text('bookPact.save') }}</Button>
                            </div>
                        </div>
                    </form>
                    <button v-else type="button" class="pact-page__row pact-page__row--link nb-ui-focus-ring-inset" :aria-label="text('bookPact.edit', {label: text(`bookPact.fields.${field}`)})" :data-pact-edit="field" @click="editField(field, pact)">
                        <span class="pact-page__key">{{ text(`bookPact.fields.${field}`) }}</span>
                        <span class="pact-page__value" :class="{'pact-page__value--lead': field === 'premise'}">
                            <ToneChips v-if="field === 'tone'" :tone="pact.tone" />
                            <template v-else-if="pact[field] !== ''">{{ pact[field] }}</template>
                            <span v-else class="pact-page__fill">{{ text('bookPact.fill') }}</span>
                            <span class="pact-page__pencil i-lucide-pencil" aria-hidden="true"></span>
                        </span>
                    </button>
                </template>
            </BookGroup>

            <BookGroup :title="text('bookPact.rules')">
                <template #actions><button type="button" class="pact-page__link nb-ui-focus-ring" data-pact-edit="new" @click="edit({kind: 'rule', base: null})">{{ text('bookPact.addRule') }}</button></template>
                <template v-for="item in [...pact.rules, null]" :key="item?.id ?? 'new'">
                    <form v-if="editing?.kind === 'rule' && (editing.base?.id ?? null) === (item?.id ?? null)" class="pact-page__row pact-page__row--editing" data-pact-editing @submit.prevent="submit">
                        <span class="pact-page__key">{{ label }}</span>
                        <div class="pact-page__edit pact-page__edit--rule">
                            <Input v-model="rule.name" :maxlength="NAME_MAX" :placeholder="text('bookPact.ruleNameHint')" :aria-label="text('bookPact.ruleName')" data-pact-rule-name />
                            <Input v-model="rule.text" :maxlength="TEXT_MAX" :placeholder="text('bookPact.ruleText')" :aria-label="text('bookPact.ruleText')" data-pact-rule-text />
                            <Input v-model="rule.cost" :maxlength="TEXT_MAX" :placeholder="text('bookPact.ruleCostHint')" :aria-label="text('bookPact.ruleCost')" data-pact-rule-cost />
                            <p v-if="refusal !== null" class="pact-page__refusal" role="alert">{{ text(refusal === 'conflict' ? 'bookPact.conflict' : 'bookPact.notSaved') }}</p>
                            <div class="pact-page__actions" data-book-page-actions>
                                <Button v-if="editing.base !== null" size="sm" variant="danger-ghost" class="pact-page__remove" :disabled="model.busy.value" data-pact-remove @click="remove(editing.base)">{{ text('bookPact.remove') }}</Button>
                                <Button size="sm" variant="ghost" data-pact-cancel @click="close(true)">{{ text('bookPact.cancel') }}</Button>
                                <Button size="sm" variant="primary" type="submit" :disabled="empty" :loading="model.busy.value" data-pact-save>{{ text('bookPact.save') }}</Button>
                            </div>
                        </div>
                    </form>
                    <button v-else-if="item !== null" type="button" class="pact-page__row pact-page__row--link nb-ui-focus-ring-inset" :aria-label="text('bookPact.edit', {label: item.name})" :data-pact-edit="item.id" data-pact-rule @click="edit({kind: 'rule', base: item})">
                        <span class="pact-page__key">{{ item.name }}</span>
                        <span class="pact-page__value">{{ item.text }}<span v-if="item.cost !== ''" class="pact-page__cost">{{ text('landing.lines.cost', {text: item.cost}) }}</span><span class="pact-page__pencil i-lucide-pencil" aria-hidden="true"></span></span>
                    </button>
                </template>
                <BookRow v-if="pact.rules.length === 0 && editing?.kind !== 'rule'" :description="text('bookPact.noRules')" />
            </BookGroup>
        </template>

        <BookGroup v-else-if="model.state.value.kind === 'missing'">
            <div class="pact-page__blank" data-pact-missing>
                <img :src="portrait" alt="">
                <h3>{{ text('bookPact.blank.title', {title: host.title.value}) }}</h3>
                <p>{{ text('bookPact.blank.hint') }}</p>
                <Button size="sm" variant="primary" class="pact-page__start" :loading="model.busy.value" data-pact-start @click="start">{{ text('bookPact.blank.start') }}</Button>
            </div>
        </BookGroup>

        <BookGroup v-else-if="model.state.value.kind === 'failed'">
            <BookRow :description="text('bookPact.failed')" tone="danger"><Button size="sm" variant="paper" data-pact-retry @click="model.retry()">{{ text('bookPact.retry') }}</Button></BookRow>
        </BookGroup>
    </div>
</template>

<style scoped>
.pact-page__by {
    display: flex;
    align-items: center;
    gap: 9px;
    margin: 0;
    padding: 12px 16px 4px;
    color: var(--text-muted);
    font-size: 12px;
}

.pact-page__by img,
.pact-page__blank img {
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: 50%;
    background: var(--bg-subtle);
    object-fit: cover;
}

.pact-page__row {
    position: relative;
    display: grid;
    width: 100%;
    grid-template-columns: 108px minmax(0, 1fr);
    align-items: baseline;
    gap: 4px 14px;
    padding: 12px 16px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
}

/* 行间线左右各缩进一档；头像那一行下面不画。 */
.pact-page__row + .pact-page__row::before {
    position: absolute;
    inset: 0 16px auto;
    height: 1px;
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    content: "";
}

.pact-page__row--link {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.pact-page__row--link:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.pact-page__row:first-child {
    border-start-start-radius: 11px;
    border-start-end-radius: 11px;
}

.pact-page__row:last-child {
    border-end-start-radius: 11px;
    border-end-end-radius: 11px;
}

.pact-page__key {
    color: var(--text-muted);
    font-size: 12.5px;
    overflow-wrap: anywhere;
}

.pact-page__value {
    position: relative;
    padding-inline-end: 24px;
    color: var(--text-main);
    font: 400 14px/1.75 var(--font-prose);
    overflow-wrap: anywhere;
    white-space: pre-line;
}

.pact-page__value--lead {
    font-size: 15.5px;
    font-weight: 500;
}

.pact-page__fill {
    color: var(--text-muted);
}

.pact-page__cost {
    display: block;
    margin-top: 2px;
    color: var(--text-muted);
    font: 12.5px/1.55 var(--font-ui);
}

.pact-page__pencil {
    position: absolute;
    top: 5px;
    right: 0;
    color: var(--text-muted);
    font-size: 13px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.pact-page__row--link:is(:hover, :focus-visible) .pact-page__pencil {
    opacity: 0.9;
}

.pact-page__row--editing {
    --control-h-md: 32px;
    --text-sm: 13.5px;
    align-items: start;
}

.pact-page__row--editing .pact-page__key {
    padding-top: 7px;
}

.pact-page__edit--rule {
    display: grid;
    gap: 8px;
}

.pact-page__pair {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr);
    gap: 8px;
}

.pact-page__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 9px;
}

.pact-page__edit :deep(textarea) {
    display: block;
    padding: 6px 10px;
    resize: none;
}

.pact-page__remove {
    margin-inline-end: auto;
    color: var(--status-danger);
}

.pact-page__refusal {
    margin: 6px 0 0;
    color: var(--status-danger);
    font-size: 12.5px;
}

.pact-page__link {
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

.pact-page__link:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.pact-page__blank {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 32px 24px;
    text-align: center;
}

.pact-page__blank img {
    width: 50px;
    height: 50px;
    margin-bottom: 4px;
}

.pact-page__blank h3 {
    margin: 0;
    color: var(--text-main);
    font: 600 16px/1.4 var(--font-prose);
}

.pact-page__blank p {
    max-width: 380px;
    margin: 0 0 8px;
    color: var(--text-muted);
    font-size: 13px;
    line-height: 1.65;
}

/* 空页上只有这一颗按钮：和底部操作栏里的一样大。 */
.pact-page__start {
    --control-h-sm: 30px;
    --text-xs: 12.5px;
    --radius-button-sm: 8px;
    padding-inline: 11px;
}

@container book-info (max-width: 520px) {
    .pact-page__row {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
