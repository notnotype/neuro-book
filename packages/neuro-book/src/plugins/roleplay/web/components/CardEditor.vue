<script setup lang="ts">
import {Button, Field, FloatingWindow, IconButton, Input, Switch, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import {CARD_ENTRIES_MAX, CARD_FIELD_MAX, CARD_TAGS_MAX, NAME_MAX, OPENINGS_MAX} from "../../shared/contracts";
import type {CardDraft} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 新建与编辑角色卡（同名 .md）。 */
const props = withDefaults(defineProps<{
    /** 正在改的卡；新建时是空白的一份。 */
    draft: CardDraft;
    /** 从零新建。 */
    fresh?: boolean;
    busy?: boolean;
    error?: string;
}>(), {fresh: false, busy: false, error: ""});
const emit = defineEmits<{(e: "close"): void; (e: "save", draft: CardDraft): void}>();

const text = useRoleplayText();
type Entry = NonNullable<CardDraft["entries"]>[number];
/** 列表里的每一项带一个只在这里用的号：删掉中间一项时，后面几项的输入框不会错位。 */
let last = 0;
const row = <T extends object>(value: T): T & {readonly row: number} => ({...value, row: (last += 1)});
const form = ref({name: props.draft.name, creator: props.draft.creator, tags: props.draft.tags.join("、"), description: props.draft.description, personality: props.draft.personality, scenario: props.draft.scenario, examples: props.draft.examples});
const openings = ref((props.draft.openings.length === 0 ? [""] : props.draft.openings).map((value) => row({text: value})));
const entries = ref(props.draft.entries === null ? null : props.draft.entries.map((entry) => row({...entry, keys: entry.keys.join("、")})));
/** 展开着的一条设定。 */
const opened = ref<number | null>(null);
const root = ref<HTMLElement | null>(null);

const split = (value: string): string[] => [...new Set(value.split(/[、,，]/u).map((part) => part.trim()).filter((part) => part !== ""))];
const collected = computed((): CardDraft => ({
    ...form.value,
    name: form.value.name.trim(),
    creator: form.value.creator.trim(),
    tags: split(form.value.tags).slice(0, CARD_TAGS_MAX).map((tag) => tag.slice(0, 24)),
    openings: openings.value.map((item) => item.text).filter((value) => value.trim() !== ""),
    entries: entries.value?.map(({row: _row, keys, ...entry}): Entry => ({...entry, name: entry.name.trim(), keys: split(keys).map((key) => key.slice(0, NAME_MAX))})) ?? null,
}));
const before = JSON.stringify(collected.value);
const dirty = computed(() => JSON.stringify(collected.value) !== before);
/** 没有名字或没有内容的一条设定存不了：说出是哪一条。 */
const unfinished = computed(() => entries.value?.find((entry) => entry.name.trim() === "" || entry.text.trim() === "") ?? null);
const problem = computed(() => (props.error !== "" ? props.error : form.value.name.trim() === "" && dirty.value ? text("editor.needName") : unfinished.value !== null ? text("editor.needEntry") : ""));
const ready = computed(() => form.value.name.trim() !== "" && unfinished.value === null && (props.fresh || dirty.value));

const focus = (selector: string): void => void nextTick(() => root.value?.querySelector<HTMLElement>(selector)?.focus());
function addOpening(): void {
    openings.value.push(row({text: ""}));
    focus(`[data-rp-card-opening="${openings.value.length - 1}"] textarea`);
}
function removeOpening(index: number): void {
    openings.value.splice(index, 1);
    focus("[data-rp-add-opening]");
}
function addEntry(): void {
    const entry = row({id: null, name: "", keys: "", constant: false, enabled: true, text: ""});
    entries.value?.push(entry);
    opened.value = entry.row;
    focus(`[data-rp-card-entry="${entry.row}"] input`);
}
function removeEntry(at: number): void {
    entries.value = entries.value?.filter((entry) => entry.row !== at) ?? null;
    focus("[data-rp-add-entry]");
}
function save(): void {
    if (ready.value && !props.busy) emit("save", collected.value);
}
</script>

<template>
    <FloatingWindow
        open
        size="lg"
        :title="fresh ? text('editor.newTitle') : text('editor.title')"
        :dirty="dirty"
        :busy="busy"
        :status="problem"
        :confirm-label="fresh ? text('editor.create') : text('common.save')"
        :confirm-disabled="!ready"
        show-cancel
        :cancel-label="text('common.cancel')"
        data-rp-card-editor
        @update:open="(value: boolean) => value || emit('close')"
        @confirm="save"
    >
        <form ref="root" class="rp-editor" @submit.prevent="save">
            <div class="rp-editor__names">
                <Field :label="text('editor.name')"><Input v-model="form.name" :maxlength="NAME_MAX" data-rp-card-name /></Field>
                <Field :label="text('editor.creator')"><Input v-model="form.creator" :maxlength="NAME_MAX" /></Field>
                <Field :label="text('editor.tags')"><Input v-model="form.tags" :maxlength="300" :placeholder="text('editor.tagsHint')" /></Field>
            </div>
            <Field :label="text('import.description')"><Textarea v-model="form.description" autosize :min-rows="4" :max-rows="16" :maxlength="CARD_FIELD_MAX" :placeholder="text('editor.descriptionHint')" data-rp-card-description /></Field>
            <Field :label="text('import.personality')"><Textarea v-model="form.personality" autosize :min-rows="2" :max-rows="10" :maxlength="CARD_FIELD_MAX" /></Field>
            <Field :label="text('import.scenario')"><Textarea v-model="form.scenario" autosize :min-rows="2" :max-rows="10" :maxlength="CARD_FIELD_MAX" /></Field>

            <section class="rp-editor__part" :aria-label="text('import.openings')">
                <div v-for="(opening, index) in openings" :key="opening.row" class="rp-editor__opening" :data-rp-card-opening="index">
                    <Field :label="index === 0 ? text('editor.opening') : text('editor.alternate', {count: index})">
                        <Textarea v-model="opening.text" autosize :min-rows="3" :max-rows="14" :maxlength="CARD_FIELD_MAX" :placeholder="index === 0 ? text('editor.openingHint') : ''" />
                    </Field>
                    <IconButton v-if="openings.length > 1" size="xs" icon-class="i-lucide-trash-2" :title="index === 0 ? text('editor.removeOpening') : text('editor.removeAlternate', {count: index})" class="rp-editor__remove" @click="removeOpening(index)" />
                </div>
                <Button size="sm" variant="ghost" icon-class="i-lucide-plus" class="rp-editor__add" :disabled="openings.length >= OPENINGS_MAX" data-rp-add-opening @click="addOpening">{{ text("editor.addAlternate") }}</Button>
            </section>

            <Field :label="text('import.examples')"><Textarea v-model="form.examples" autosize :min-rows="2" :max-rows="10" :maxlength="CARD_FIELD_MAX" /></Field>

            <section class="rp-editor__part" :aria-label="text('import.entries')">
                <h3 class="rp-editor__title">{{ text("import.entries") }}</h3>
                <p v-if="entries === null" class="rp-editor__note">{{ text("editor.manyEntries") }}</p>
                <template v-else>
                    <ul v-if="entries.length > 0" class="rp-editor__entries">
                        <li v-for="entry in entries" :key="entry.row" :data-rp-card-entry="entry.row">
                            <div class="rp-editor__row">
                                <button type="button" class="rp-editor__toggle nb-ui-focus-ring" :aria-expanded="opened === entry.row" @click="opened = opened === entry.row ? null : entry.row">
                                    <span class="rp-editor__chevron i-lucide-chevron-right" :class="{'is-open': opened === entry.row}" aria-hidden="true" />
                                    <span class="rp-editor__entry-name" :class="{'is-off': !entry.enabled}">{{ entry.name.trim() || text("editor.untitled") }}</span>
                                    <span class="rp-editor__keys">{{ entry.constant ? text("island.constant") : entry.keys }}</span>
                                </button>
                                <IconButton size="xs" icon-class="i-lucide-trash-2" :title="text('editor.removeEntry', {name: entry.name.trim() || text('editor.untitled')})" @click="removeEntry(entry.row)" />
                            </div>
                            <div v-if="opened === entry.row" class="rp-editor__entry">
                                <div class="rp-editor__names is-two">
                                    <Field :label="text('editor.entryName')"><Input v-model="entry.name" size="sm" :maxlength="NAME_MAX" /></Field>
                                    <Field :label="text('editor.keys')"><Input v-model="entry.keys" size="sm" :maxlength="2000" :placeholder="text('editor.keysHint')" /></Field>
                                </div>
                                <Field :label="text('editor.entryText')"><Textarea v-model="entry.text" autosize :min-rows="3" :max-rows="12" :maxlength="CARD_FIELD_MAX" /></Field>
                                <div class="rp-editor__switches">
                                    <Switch v-model="entry.constant" size="sm" :label="text('island.constant')" />
                                    <Switch v-model="entry.enabled" size="sm" :label="text('editor.enabled')" />
                                </div>
                            </div>
                        </li>
                    </ul>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-plus" class="rp-editor__add" :disabled="entries.length >= CARD_ENTRIES_MAX" data-rp-add-entry @click="addEntry">{{ text("editor.addEntry") }}</Button>
                </template>
            </section>
            <button type="submit" hidden />
        </form>
    </FloatingWindow>
</template>

<style scoped>
.rp-editor {
    display: flex;
    flex-direction: column;
    gap: 18px;
    container: rp-editor / inline-size;
}

.rp-editor__names {
    display: grid;
    grid-template-columns: 1.4fr 1fr 1.2fr;
    gap: 14px;
}

.rp-editor__names.is-two {
    grid-template-columns: 1fr 1.4fr;
}

.rp-editor__part {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.rp-editor__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.rp-editor__note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.rp-editor__opening {
    position: relative;
}

.rp-editor__remove {
    position: absolute;
    top: -3px;
    right: 0;
}

.rp-editor__add {
    align-self: flex-start;
}

.rp-editor__entries {
    margin: 0;
    padding: 0;
    border-block: var(--border-w) solid var(--divider);
    list-style: none;
}

.rp-editor__entries > li + li {
    border-top: var(--border-w) solid var(--divider);
}

.rp-editor__row {
    display: flex;
    align-items: center;
    gap: 6px;
}

.rp-editor__toggle {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 36px;
    border-radius: var(--radius-inline);
    font-size: var(--text-sm);
    text-align: left;
}

.rp-editor__chevron {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.rp-editor__chevron.is-open {
    transform: rotate(90deg);
}

.rp-editor__entry-name {
    overflow: hidden;
    flex: 0 1 auto;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-editor__entry-name.is-off {
    color: var(--text-muted);
    text-decoration: line-through;
}

.rp-editor__keys {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-editor__entry {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 0 16px 22px;
}

.rp-editor__switches {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
}

@container rp-editor (max-width: 520px) {
    .rp-editor__names,
    .rp-editor__names.is-two {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
