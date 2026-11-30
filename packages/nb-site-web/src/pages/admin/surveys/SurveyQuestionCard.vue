<script setup lang="ts">
/**
 * 出题页的一道题（同名 .md；第 3 轮定稿的题目卡片）。改动一律整题换新交出去；编号取出题页给的编号器（`model.ts`）。
 */

import type {ChoiceOption, Issue, Question, QuestionKind} from "@notnotype/nb-site-feedback-contract/constants";
import {OPTIONS} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, Checkbox, DropdownMenu, IconButton, Input, NumberInput, Select} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, nextTick, useId, useTemplateRef} from "vue";
import type {ComponentPublicInstance} from "vue";

import {useAdminText} from "../text";
import {changeKind, integerOf, removeAt, replaceAt} from "./model";
import type {IdCounter} from "./model";

const props = withDefaults(defineProps<{
    question: Question;
    index: number;
    count: number;
    ids: IdCounter;
    issues: readonly Issue[];
    error?: {readonly path: string; readonly text: string};
}>(), {error: undefined});

const emit = defineEmits<{
    (event: "update:question", question: Question): void;
    (event: "move", delta: -1 | 1): void;
    (event: "remove"): void;
}>();

const t = useAdminText();
const lowId = useId();
const highId = useId();

const KINDS: readonly QuestionKind[] = ["single", "multi", "rating", "text"];
const kindOptions = computed(() => KINDS.map((kind) => ({value: kind, label: t(`admin.surveys.editor.kinds.${kind}`)})));

const menuItems = computed<DropdownMenuItemData[]>(() => [{id: "remove", label: t("admin.surveys.editor.questions.remove"), iconClass: "i-lucide-trash-2", tone: "danger"}]);

/** 这道题的问题落在哪些控件上（路径去掉 `questions.<下标>.` 之后的部分）。 */
const invalid = computed(() => {
    const prefix = `questions.${props.index}.`;
    return new Set(props.issues.filter((issue) => issue.path.startsWith(prefix)).map((issue) => issue.path.slice(prefix.length)));
});

const options = computed<readonly ChoiceOption[]>(() => (props.question.kind === "single" || props.question.kind === "multi" ? props.question.options : []));

/** 改题干或必答：各题型都有这两项。 */
function update(change: {readonly prompt?: string; readonly required?: boolean}): void {
    emit("update:question", {...props.question, ...change});
}

/** 改只有某种题型才有的一项；题型已经换了（交出去还没回来）时不改。 */
function setMaxChoices(text: string): void {
    if (props.question.kind === "multi") emit("update:question", {...props.question, maxChoices: integerOf(text)});
}

function setEnd(end: "lowLabel" | "highLabel", label: string): void {
    if (props.question.kind === "rating") emit("update:question", {...props.question, [end]: label});
}

function setMaxLength(text: string): void {
    if (props.question.kind === "text") emit("update:question", {...props.question, maxLength: integerOf(text)});
}

function setKind(value: string): void {
    const kind = KINDS.find((candidate) => candidate === value);
    if (kind !== undefined) emit("update:question", changeKind(props.question, kind, props.ids));
}

function setOptions(next: readonly ChoiceOption[]): void {
    if (props.question.kind === "single" || props.question.kind === "multi") emit("update:question", {...props.question, options: next});
}

function setOptionLabel(at: number, label: string): void {
    const option = options.value[at];
    if (option !== undefined) setOptions(replaceAt(options.value, at, {...option, label}));
}

function addOption(): void {
    setOptions([...options.value, {id: props.ids.next("o"), label: ""}]);
}

/** 数字框里的字：不是整数时存 `NaN`（草稿规则判为类型不对、不保存），框里显示空。 */
const numberText = (value: number): string => (Number.isFinite(value) ? String(value) : "");

function onMenu(id: string): void {
    if (id === "remove") emit("remove");
}

const moveUp = useTemplateRef<ComponentPublicInstance>("moveUp");
const moveDown = useTemplateRef<ComponentPublicInstance>("moveDown");

/**
 * 上移、下移之后焦点放回刚点的那个按钮：卡片在列表里换了位置，被搬动的节点里的焦点会丢。挪到头、这个按钮停用了的话，
 * 放到另一个方向的按钮上，键盘接着能挪回去。
 */
async function move(delta: -1 | 1): Promise<void> {
    emit("move", delta);
    await nextTick();
    const order = delta === -1 ? [moveUp.value, moveDown.value] : [moveDown.value, moveUp.value];
    const target = order.map((instance) => instance?.$el as HTMLButtonElement | undefined).find((button) => button !== undefined && !button.disabled);
    target?.focus();
}
</script>

<template>
    <section class="question-card" :class="{'is-invalid': error !== undefined}" :data-survey-question-card="question.id">
        <div class="question-card__row">
            <span class="question-card__index">{{ index + 1 }}</span>
            <div class="question-card__prompt">
                <Input
                    :model-value="question.prompt"
                    :aria-label="t('admin.surveys.editor.questions.prompt', {index: index + 1})"
                    :invalid="invalid.has('prompt')"
                    @update:model-value="(prompt: string) => update({prompt})"
                />
            </div>
            <div class="question-card__kind">
                <Select
                    :model-value="question.kind"
                    :options="kindOptions"
                    :aria-label="t('admin.surveys.editor.questions.kind', {index: index + 1})"
                    @update:model-value="setKind"
                />
            </div>
            <IconButton
                ref="moveUp"
                icon-class="i-lucide-arrow-up"
                size="sm"
                :aria-label="t('admin.surveys.editor.questions.moveUp')"
                :title="t('admin.surveys.editor.questions.moveUp')"
                :disabled="index === 0"
                @click="move(-1)"
            />
            <IconButton
                ref="moveDown"
                icon-class="i-lucide-arrow-down"
                size="sm"
                :aria-label="t('admin.surveys.editor.questions.moveDown')"
                :title="t('admin.surveys.editor.questions.moveDown')"
                :disabled="index === count - 1"
                @click="move(1)"
            />
            <DropdownMenu :items="menuItems" align="end" @select="onMenu">
                <IconButton icon-class="i-lucide-ellipsis" size="sm" :aria-label="t('admin.surveys.editor.questions.more', {index: index + 1})" :title="t('admin.surveys.editor.questions.more', {index: index + 1})" />
            </DropdownMenu>
        </div>

        <div class="question-card__body">
            <template v-if="question.kind === 'single' || question.kind === 'multi'">
                <div v-for="(option, at) in options" :key="option.id" class="question-card__option">
                    <span class="question-card__mark" :class="question.kind === 'single' ? 'is-radio' : 'is-check'" aria-hidden="true" />
                    <Input
                        size="sm"
                        :model-value="option.label"
                        :placeholder="t('admin.surveys.editor.questions.option')"
                        :aria-label="t('admin.surveys.editor.questions.optionLabel', {index: at + 1})"
                        :invalid="invalid.has(`options.${at}.label`)"
                        @update:model-value="(label: string) => setOptionLabel(at, label)"
                    />
                    <IconButton
                        icon-class="i-lucide-x"
                        size="xs"
                        :aria-label="t('admin.surveys.editor.questions.removeOption')"
                        :title="t('admin.surveys.editor.questions.removeOption')"
                        @click="setOptions(removeAt(options, at))"
                    />
                </div>
                <div class="question-card__option-foot">
                    <Button variant="ghost" size="sm" icon-class="i-lucide-plus" :disabled="options.length >= OPTIONS.max" @click="addOption">{{ t("admin.surveys.editor.questions.addOption") }}</Button>
                    <span v-if="question.kind === 'multi'" class="question-card__range">
                        {{ t("admin.surveys.editor.questions.maxChoicesBefore") }}
                        <NumberInput
                            class="question-card__short"
                            size="sm"
                            min="1"
                            :max="String(OPTIONS.max)"
                            :model-value="numberText(question.maxChoices)"
                            :invalid="invalid.has('maxChoices')"
                            :title="t('admin.surveys.editor.questions.maxChoicesLabel')"
                            @update:model-value="setMaxChoices"
                        />
                        <i>{{ t("admin.surveys.editor.questions.maxChoicesAfter") }}</i>
                    </span>
                </div>
            </template>
            <div v-else-if="question.kind === 'rating'" class="question-card__ends">
                <div class="question-card__field">
                    <label :for="lowId">{{ t("admin.surveys.editor.questions.low") }}</label>
                    <Input :id="lowId" size="sm" :model-value="question.lowLabel" :invalid="invalid.has('lowLabel')" @update:model-value="(label: string) => setEnd('lowLabel', label)" />
                </div>
                <div class="question-card__field">
                    <label :for="highId">{{ t("admin.surveys.editor.questions.high") }}</label>
                    <Input :id="highId" size="sm" :model-value="question.highLabel" :invalid="invalid.has('highLabel')" @update:model-value="(label: string) => setEnd('highLabel', label)" />
                </div>
            </div>
            <span v-else class="question-card__range">
                {{ t("admin.surveys.editor.questions.maxLengthBefore") }}
                <NumberInput
                    class="question-card__short"
                    size="sm"
                    min="1"
                    :model-value="numberText(question.maxLength)"
                    :invalid="invalid.has('maxLength')"
                    :title="t('admin.surveys.editor.questions.maxLengthLabel')"
                    @update:model-value="setMaxLength"
                />
                <i>{{ t("admin.surveys.editor.questions.maxLengthAfter") }}</i>
            </span>
        </div>

        <div class="question-card__foot">
            <Checkbox :model-value="question.required" :label="t('admin.surveys.editor.questions.required')" @update:model-value="(required: boolean | 'indeterminate') => update({required: required === true})" />
            <Transition name="question-card-fade">
                <span v-if="error !== undefined" :key="error.path" class="question-card__error" :data-survey-error="error.path">{{ error.text }}</span>
            </Transition>
        </div>
    </section>
</template>

<style scoped>
.question-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    transition: border-color var(--motion-fast) var(--ease-layout);
}

/* 当前在改的那一题描一圈中性的深边；出错的描危险色（第 3 轮定稿）。 */
.question-card:focus-within {
    border-color: color-mix(in srgb, var(--text-main) 22%, transparent);
}

.question-card.is-invalid {
    border-color: var(--status-danger);
}

.question-card__row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.question-card__index {
    width: 1.5em;
    flex: none;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.question-card__prompt {
    flex: 1;
    min-width: 0;
}

.question-card__kind {
    flex: none;
    width: 112px;
}

.question-card__body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: calc(1.5em + var(--space-2));
}

.question-card__option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.question-card__option > :nth-child(2) {
    flex: 1;
}

.question-card__mark {
    flex: none;
    width: 14px;
    height: 14px;
    border: 1.5px solid color-mix(in srgb, var(--text-main) 28%, transparent);
}

.question-card__mark.is-radio {
    border-radius: 50%;
}

.question-card__mark.is-check {
    border-radius: 4px;
}

.question-card__option-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.question-card__range {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.question-card__range i {
    font-style: normal;
    color: var(--text-muted);
}

.question-card__short {
    width: 88px;
}

.question-card__ends {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

.question-card__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.question-card__field > label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

/* 底栏高度固定：原因出现、消失都不推动下面的题。 */
.question-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 24px;
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
}

.question-card__error {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--status-danger);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.question-card-fade-enter-active,
.question-card-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.question-card-fade-enter-from,
.question-card-fade-leave-to {
    opacity: 0;
}
</style>
