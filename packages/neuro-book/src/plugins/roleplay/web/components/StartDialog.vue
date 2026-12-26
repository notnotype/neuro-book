<script setup lang="ts">
import {Field, FloatingWindow, Input, Textarea} from "@notnotype/nb-ui/components";
import {fillUser} from "@notnotype/nb-tavern-card";
import {computed, ref, useId} from "vue";

import {NAME_MAX, PLAYER_NOTE_MAX} from "../../shared/contracts";
import type {CardDetail, Player} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 新开一局（同名 .md）。 */
const props = withDefaults(defineProps<{detail: CardDetail; count?: number; busy?: boolean; error?: string}>(), {count: 0, busy: false, error: ""});
const emit = defineEmits<{(e: "close"): void; (e: "confirm", input: {opening: number | null; name: string; player: Player}): void}>();

const text = useRoleplayText();
const group = useId();
const defaultName = computed(() => text("start.defaultName", {count: props.count + 1}));
const name = ref("");
const player = ref("");
const note = ref("");
/** 预览里指玩家的占位换成现在填的名字，和开局以后一样。 */
const shown = (value: string): string => fillUser(value, player.value.trim() || text("start.defaultPlayer"));
const opening = ref<number | null>(props.detail.openings.length > 0 ? 0 : null);

function confirm(): void {
    emit("confirm", {opening: opening.value, name: name.value.trim() || defaultName.value, player: {name: player.value.trim() || text("start.defaultPlayer"), description: note.value.trim()}});
}
</script>

<template>
    <FloatingWindow
        open
        :title="text('start.title')"
        :width="600"
        :dirty="name !== '' || player !== '' || note !== ''"
        :busy="busy"
        :status="error"
        :confirm-label="text('start.confirm')"
        show-cancel
        :cancel-label="text('common.cancel')"
        data-rp-start-dialog
        @update:open="(value: boolean) => value || emit('close')"
        @confirm="confirm"
    >
        <form class="rp-start" @submit.prevent="confirm">
            <p class="rp-start__card">{{ detail.card.name }}</p>
            <div class="rp-start__names">
                <Field :label="text('start.name')"><Input v-model="name" :maxlength="NAME_MAX" :placeholder="defaultName" data-rp-game-name /></Field>
                <Field :label="text('start.player')"><Input v-model="player" :maxlength="NAME_MAX" :placeholder="text('start.defaultPlayer')" data-rp-player-name /></Field>
            </div>
            <Field :label="text('start.playerNote')"><Textarea v-model="note" autosize :min-rows="2" :max-rows="6" :maxlength="PLAYER_NOTE_MAX" :placeholder="text('start.playerNoteHint')" data-rp-player-note /></Field>
            <fieldset class="rp-start__openings">
                <legend>{{ text("start.opening") }}</legend>
                <label v-for="(item, index) in [...detail.openings, null]" :key="index" class="rp-start__opening" :class="{'is-on': opening === (item === null ? null : index)}">
                    <input v-model="opening" type="radio" class="rp-start__radio" :name="group" :value="item === null ? null : index" :data-rp-opening="item === null ? 'blank' : index">
                    <span class="rp-start__opening-title">{{ item === null ? text("start.blank") : shown(item.title) || text("start.openingLabel", {count: index + 1}) }}</span>
                    <span v-if="item !== null" class="rp-start__opening-text">{{ shown(item.text) }}</span>
                </label>
            </fieldset>
            <button type="submit" hidden />
        </form>
    </FloatingWindow>
</template>

<style scoped>
.rp-start {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.rp-start__card {
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: var(--text-lg);
    overflow-wrap: anywhere;
}

.rp-start__names {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

.rp-start__openings {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}

.rp-start__openings legend {
    margin-bottom: 6px;
    padding: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.rp-start__opening {
    display: block;
    padding: 10px 14px;
    border: var(--border-w) solid var(--divider);
    border-radius: 10px;
    background: var(--paper-surface);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.rp-start__opening:hover {
    border-color: var(--border-strong);
}

.rp-start__opening.is-on {
    border-color: var(--accent-main);
    background: var(--accent-bg);
}

.rp-start__opening:has(:focus-visible) {
    outline: 2px solid var(--accent-main);
    outline-offset: 2px;
}

.rp-start__radio {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
}

.rp-start__opening-title {
    display: block;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.rp-start__opening-text {
    display: -webkit-box;
    overflow: hidden;
    margin-top: 4px;
    -webkit-box-orient: vertical;
    font-family: var(--rp-font-prose);
    font-size: 13px;
    -webkit-line-clamp: 3;
    line-height: 1.75;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

@media (width < 520px) {
    .rp-start__names {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
