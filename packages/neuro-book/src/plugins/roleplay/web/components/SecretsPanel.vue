<script setup lang="ts">
import {Button, IconButton, Input, Popover, Select, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {KNOWING, SECRECY, SECRET_TEXT_MAX, STATE_NAME_MAX} from "../../shared/state";
import type {Knowing, Secrecy, SecretView, StateChange, StateTarget} from "../../shared/state";
import {useRoleplayText} from "../text";
import PanelSection from "./PanelSection.vue";
import StateCell from "./StateCell.vue";
import "../roleplay.css";

/** 秘密与知情（同名 .md）。 */
const props = withDefaults(defineProps<{secrets: readonly SecretView[]; locked?: boolean}>(), {locked: false});
const emit = defineEmits<{(e: "edit", change: StateChange): void; (e: "revert", target: StateTarget): void}>();

type Person = SecretView["people"][number];
const text = useRoleplayText();
const ICONS: Readonly<Record<Knowing, string>> = {knows: "i-lucide-eye", believes_false: "i-lucide-shuffle", unaware: "i-lucide-eye-off"};
const levels = computed(() => SECRECY.map((value) => ({value, label: text(`secrets.level.${value}`)})));
const nextOf = (state: Knowing): Knowing => KNOWING[(KNOWING.indexOf(state) + 1) % KNOWING.length]!;
/** 点一下换到下一种：不知道、知道、误信。 */
const turn = (secret: SecretView, person: Person): void => emit("edit", {kind: "know", secret: secret.title, who: person.who, state: nextOf(person.state)});

/** 绝密的内容先盖着：旁边有人看着屏幕也不会一眼看穿。 */
const shown = ref<readonly string[]>([]);
const covered = (secret: SecretView): boolean => secret.level === "topSecret" && !shown.value.includes(secret.title);

/** 开着的那张表：空串是新的一条，其余是在改的标题。 */
const editing = ref<string | null>(null);
const draft = ref<{title: string; text: string; level: string}>({title: "", text: "", level: "secret"});
const ready = computed(() => draft.value.title.trim() !== "" && draft.value.text.trim() !== "" && (editing.value !== "" || !props.secrets.some((item) => item.title === draft.value.title.trim())));
function open(secret: SecretView | null, on: boolean): void {
    editing.value = on ? secret?.title ?? "" : null;
    if (on) draft.value = secret === null ? {title: "", text: "", level: "secret"} : {title: secret.title, text: secret.text, level: secret.level};
}
function save(): void {
    if (!ready.value || props.locked) return;
    const {title, text: words, level} = draft.value;
    editing.value = null;
    emit("edit", {kind: "secret", secret: title.trim(), text: words.trim(), level: level as Secrecy});
}
function drop(secret: SecretView): void {
    editing.value = null;
    emit("edit", {kind: "secretDrop", secret: secret.title});
}
</script>

<template>
    <PanelSection :title="text('secrets.title')" :count="secrets.length" data-rp-secrets>
        <p v-if="secrets.length === 0" class="rp-secrets__none">{{ text("secrets.empty") }}</p>
        <article v-for="secret in secrets" :key="secret.title" class="rp-secret-item" :data-rp-secret-item="secret.title">
            <header class="rp-secret-item__head">
                <h4 :class="{'is-changed': secret.changed}">{{ secret.title }}</h4>
                <span class="rp-secret-item__level">{{ text(`secrets.level.${secret.level}`) }}</span>
                <IconButton v-if="secret.changed" size="xs" icon-class="i-lucide-undo-2" :title="text('secrets.revert', {name: secret.title})" :disabled="locked" @click="emit('revert', {secret: secret.title})" />
                <Popover :open="editing === secret.title" align="end" :label="text('secrets.edit', {name: secret.title})" @update:open="(on: boolean) => open(secret, on)">
                    <template #trigger><IconButton size="xs" icon-class="i-lucide-pencil" :title="text('secrets.edit', {name: secret.title})" :disabled="locked" data-rp-secret-edit /></template>
                    <form class="rp-secret-form" @submit.prevent="save">
                        <Textarea v-model="draft.text" :rows="3" :maxlength="SECRET_TEXT_MAX" :aria-label="text('secrets.text')" />
                        <Select v-model="draft.level" size="sm" :options="levels" :aria-label="text('secrets.levelLabel')" />
                        <div class="rp-secret-form__foot">
                            <Button size="sm" variant="ghost" data-rp-secret-drop @click="drop(secret)">{{ text("state.remove") }}</Button>
                            <Button size="sm" variant="primary" type="submit" :disabled="!ready">{{ text("state.save") }}</Button>
                        </div>
                    </form>
                </Popover>
            </header>
            <button v-if="covered(secret)" type="button" class="rp-secret-item__cover nb-ui-focus-ring" data-rp-secret-show @click="shown = [...shown, secret.title]"><span class="i-lucide-lock" aria-hidden="true" />{{ text("secrets.show") }}</button>
            <p v-else class="rp-secret-item__text">{{ secret.text }}</p>
            <ul class="rp-secret-item__people">
                <li v-for="person in secret.people" :key="person.who">
                    <button type="button" class="rp-knower nb-ui-focus-ring" :class="[`is-${person.state}`, {'is-changed': person.was !== null}]" :disabled="locked" :aria-label="text('secrets.turn', {name: person.who, now: text(`secrets.state.${person.state}`), next: text(`secrets.state.${nextOf(person.state)}`)})" :data-rp-knower="person.who" :data-state="person.state" @click="turn(secret, person)">
                        <span :class="ICONS[person.state]" aria-hidden="true" /><span class="rp-knower__who">{{ person.who }}</span><span class="rp-knower__state">{{ text(`secrets.state.${person.state}`) }}</span>
                    </button>
                    <div v-if="person.state === 'believes_false'" class="rp-knower__belief"><StateCell :label="text('secrets.belief', {name: person.who})" :value="person.belief" :locked="locked" @save="(belief) => emit('edit', {kind: 'know', secret: secret.title, who: person.who, state: 'believes_false', belief})">{{ person.belief === "" ? text("secrets.addBelief") : text("secrets.believes", {text: person.belief}) }}</StateCell></div>
                </li>
            </ul>
        </article>
        <Popover :open="editing === ''" align="start" :label="text('secrets.add')" @update:open="(on: boolean) => open(null, on)">
            <template #trigger><Button size="sm" variant="ghost" icon-class="i-lucide-plus" class="rp-secrets__add" :disabled="locked" data-rp-secret-add>{{ text("secrets.add") }}</Button></template>
            <form class="rp-secret-form" @submit.prevent="save">
                <Input v-model="draft.title" size="sm" :maxlength="STATE_NAME_MAX" :placeholder="text('secrets.name')" :aria-label="text('secrets.name')" data-rp-secret-title />
                <Textarea v-model="draft.text" :rows="3" :maxlength="SECRET_TEXT_MAX" :placeholder="text('secrets.text')" :aria-label="text('secrets.text')" data-rp-secret-text />
                <Select v-model="draft.level" size="sm" :options="levels" :aria-label="text('secrets.levelLabel')" />
                <div class="rp-secret-form__foot"><Button size="sm" variant="primary" type="submit" :disabled="!ready" data-rp-secret-save>{{ text("state.save") }}</Button></div>
            </form>
        </Popover>
    </PanelSection>
</template>

<style scoped>
.rp-secrets__none,
.rp-secret-item__text {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.7;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-secret-item + .rp-secret-item {
    margin-top: 6px;
}

.rp-secret-item__head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
}

.rp-secret-item__head h4 {
    overflow: hidden;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-secret-item__level {
    flex: none;
    margin-right: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-secret-item__cover {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 26px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.rp-secret-item__cover > span {
    width: 12px;
    height: 12px;
}

.rp-secret-item__people {
    display: flex;
    flex-direction: column;
    margin: 4px -6px 0;
    padding: 0;
    list-style: none;
}

.rp-knower {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    min-height: 28px;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-knower:hover:not(:disabled) {
    background: var(--bg-hover);
}

.rp-knower > [class^="i-"] {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.rp-knower.is-knows > [class^="i-"] {
    color: var(--accent-text);
}

.rp-knower.is-believes_false > [class^="i-"] {
    color: var(--status-warning);
}

.rp-knower__who {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-knower.is-unaware .rp-knower__who {
    color: var(--text-secondary);
}

.rp-knower__state {
    flex: none;
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.is-changed {
    border-radius: var(--radius-control);
    background: var(--accent-bg);
}

.rp-secret-item__head .is-changed {
    padding: 0 6px;
    margin-left: -6px;
}

.rp-knower__belief {
    margin-left: 15px;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
    text-align: left;
}

.rp-secrets__add {
    align-self: flex-start;
    margin-left: -8px;
}

.rp-secret-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(280px, 80vw);
}

.rp-secret-form__foot {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}
</style>
