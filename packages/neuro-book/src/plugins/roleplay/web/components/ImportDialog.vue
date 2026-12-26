<script setup lang="ts">
import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {CARD_CAPABILITY_LEVELS} from "@notnotype/nb-tavern-card";

import type {ImportPreview} from "../../shared/contracts";
import {sealOf} from "../prose";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 导入角色卡（同名 .md）。 */
const props = defineProps<{
    state: {readonly step: "choose"; readonly error: string} | {readonly step: "reading"; readonly name: string} | {readonly step: "review"; readonly preview: ImportPreview; readonly busy: boolean; readonly error: string};
}>();
const emit = defineEmits<{(e: "close"): void; (e: "file", file: File): void; (e: "confirm"): void}>();

const text = useRoleplayText();
const picker = ref<HTMLInputElement | null>(null);
const over = ref(false);
const preview = computed(() => (props.state.step === "review" ? props.state.preview : null));
const parts = computed(() => {
    const card = preview.value;
    if (card === null) return [];
    const chars = (key: keyof ImportPreview["chars"], label: string, note = ""): {label: string; value: string; note: string}[] => (card.chars[key] === 0 ? [] : [{label, value: text("import.chars", {count: card.chars[key]}), note}]);
    return [
        ...chars("description", text("import.description")),
        ...chars("personality", text("import.personality")),
        ...chars("scenario", text("import.scenario")),
        ...(card.openings.length === 0 ? [] : [{label: text("import.openings"), value: text("import.segments", {count: card.openings.length}), note: ""}]),
        ...(card.entries === 0 ? [] : [{label: text("import.entries"), value: text("import.items", {count: card.entries}), note: card.entryNames.slice(0, 8).join("、")}]),
        ...(card.variables.length === 0 ? [] : [{label: text("import.variables"), value: text("import.count2", {count: card.variables.length}), note: card.variables.slice(0, 8).map((item) => item.label).join("、")}]),
        ...(card.regexRules.length === 0 ? [] : [{label: text("import.regexRules"), value: text("import.items", {count: card.regexRules.length}), note: card.regexRules.slice(0, 8).join("、")}]),
        ...chars("examples", text("import.examples")),
        ...chars("instructions", text("import.instructions"), text("import.instructionsNote")),
    ];
});
/** 卡带来的网页要什么，按要不要用户点头分三层。 */
const wants = computed(() => {
    const frontend = preview.value?.frontend ?? null;
    if (frontend === null) return [];
    return ([0, 1, 2] as const).map((level) => ({level, names: frontend.capabilities.filter((item) => CARD_CAPABILITY_LEVELS[item] === level).map((item) => text(`card.can.${item}`))})).filter((group) => group.names.length > 0);
});
const stripped = computed(() => {
    const frontend = preview.value?.frontend ?? null;
    if (frontend === null) return [];
    return [
        ...(frontend.strippedLinks > 0 ? [text("import.frontendLinks", {count: frontend.strippedLinks})] : []),
        ...(frontend.strippedScripts > 0 ? [text("import.frontendScripts", {count: frontend.strippedScripts})] : []),
        ...(frontend.remoteInScripts > 0 ? [text("import.frontendRemote", {count: frontend.remoteInScripts})] : []),
    ];
});
const verdict = computed(() => (preview.value === null ? "text" : preview.value.frontend === null ? preview.value.report.verdict : "frontend"));
const removed = computed(() => preview.value?.report.removed.filter((group) => group.count > 0) ?? []);
const notes = computed(() => {
    const report = preview.value?.report;
    if (report === undefined) return [];
    const empty = report.emptyOpenings + report.emptyEntries;
    return [
        ...(report.disabledEntries > 0 ? [text("import.disabled", {count: report.disabledEntries})] : []),
        ...(report.regexEntries.length > 0 ? [text("import.regex", {count: report.regexEntries.length})] : []),
        ...(report.regexSkipped.length > 0 ? [text("import.regexSkipped", {count: report.regexSkipped.length, names: report.regexSkipped.slice(0, 8).join("、")})] : []),
        ...(empty > 0 ? [text("import.emptyParts", {count: empty})] : []),
        ...(report.unknownFields.length > 0 ? [text("import.unknown", {names: report.unknownFields.slice(0, 8).join("、")})] : []),
    ];
});
const byline = computed(() => (preview.value === null ? "" : [
    ...(preview.value.creator === "" ? [] : [text("import.by", {name: preview.value.creator})]),
    ...(preview.value.version === "" ? [] : [text("import.version", {version: preview.value.version})]),
    ...preview.value.tags.slice(0, 4),
].join(" · ")));

function take(files: FileList | null | undefined): void {
    const file = files?.[0];
    if (file !== undefined) emit("file", file);
}
function onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    take(input.files);
    // 清掉已选的，再选同一个文件时还会触发。
    input.value = "";
}
function onDrop(event: DragEvent): void {
    over.value = false;
    take(event.dataTransfer?.files);
}
</script>

<template>
    <!-- 挡页面：确认，陌生文件先看检查结果再决定导不导入 -->
    <ModalDialog
        open
        :title="text('import.title')"
        :width="preview === null ? 520 : 820"
        :dirty="false"
        :close-on-request="false"
        :show-footer="preview !== null"
        :busy="state.step === 'review' && state.busy"
        :status="state.step === 'review' ? state.error : ''"
        :confirm-label="text('import.confirm')"
        show-cancel
        :cancel-label="text('common.cancel')"
        data-rp-import-dialog
        @request-close="emit('close')"
        @confirm="emit('confirm')"
    >
        <input ref="picker" type="file" accept=".png,.json,image/png,application/json" class="sr-only" tabindex="-1" aria-hidden="true" data-rp-file @change="onPick">
        <div v-if="preview === null" class="rp-drop" :class="{'is-over': over}" data-rp-drop @dragenter.prevent="over = true" @dragover.prevent="over = true" @dragleave.self="over = false" @drop.prevent="onDrop">
            <span class="rp-drop__icon i-lucide-import" aria-hidden="true" />
            <template v-if="state.step === 'reading'"><p role="status">{{ text("import.reading", {name: state.name}) }}</p></template>
            <template v-else>
                <p>{{ text("import.drop") }}</p>
                <p class="rp-drop__formats">{{ text("import.formats") }}</p>
                <p v-if="state.step === 'choose' && state.error !== ''" class="rp-drop__error" role="alert">{{ state.error }}</p>
                <Button size="md" variant="primary" data-rp-choose @click="picker?.click()">{{ text("import.choose") }}</Button>
            </template>
        </div>
        <div v-else class="rp-check">
            <section class="rp-check__side" :aria-label="text('import.brings')">
                <header class="rp-check__card">
                    <span class="rp-check__seal" aria-hidden="true">{{ sealOf(preview.name) }}</span>
                    <div class="rp-check__who">
                        <h3 data-rp-preview-name>{{ preview.name }}</h3>
                        <p>{{ byline }}</p>
                    </div>
                </header>
                <h4 class="rp-check__title">{{ text("import.brings") }}</h4>
                <dl class="rp-check__list">
                    <div v-for="part in parts" :key="part.label" class="rp-check__part">
                        <dt>{{ part.label }}</dt>
                        <dd>{{ part.value }}</dd>
                        <dd v-if="part.note !== ''" class="rp-check__note">{{ part.note }}</dd>
                    </div>
                </dl>
                <div v-if="preview.frontend !== null" data-rp-frontend>
                    <h4 class="rp-check__title">{{ text("import.frontend", {title: preview.frontend.title}) }}</h4>
                    <dl class="rp-check__list">
                        <div v-for="group in wants" :key="group.level" class="rp-check__want" :data-rp-want-level="group.level">
                            <dt>{{ text(`card.level.${group.level}`) }}</dt>
                            <dd>{{ group.names.join("、") }}</dd>
                        </div>
                    </dl>
                    <p v-if="preview.frontend.stCompatDetected" class="rp-check__note">{{ text("import.frontendTavern") }}</p>
                </div>
            </section>
            <section class="rp-check__side" :aria-label="text('import.removes')" data-rp-removed>
                <p class="rp-check__verdict" :class="`is-${verdict}`"><span :class="verdict === 'text' ? 'i-lucide-circle-check' : verdict === 'frontend' ? 'i-lucide-shield-check' : 'i-lucide-triangle-alert'" aria-hidden="true" />{{ text(`import.verdict.${verdict}`) }}</p>
                <ul v-if="stripped.length > 0" class="rp-check__stripped" data-rp-stripped><li v-for="line in stripped" :key="line">{{ line }}</li></ul>
                <p v-if="preview.variables.length > 0" class="rp-check__translated" data-rp-translated>{{ text("import.translated", {count: preview.variables.length}) }}</p>
                <h4 class="rp-check__title">{{ text("import.removes") }}</h4>
                <p v-if="removed.length === 0" class="rp-check__note">{{ text("import.nothingRemoved") }}</p>
                <dl v-else class="rp-check__list">
                    <div v-for="group in removed" :key="group.group" class="rp-check__part" :data-rp-removed-group="group.group">
                        <dt>{{ text(`import.group.${group.group}`) }}</dt>
                        <dd>{{ text("import.count", {count: group.count}) }}</dd>
                    </div>
                </dl>
                <div v-if="preview.report.sample !== null" class="rp-sample">
                    <div class="rp-sample__removed"><span class="rp-sample__label">{{ text("import.sampleRemoved") }}</span><del>{{ preview.report.sample.removed }}</del></div>
                    <div v-if="preview.report.sample.kept !== ''" class="rp-sample__kept"><span class="rp-sample__label">{{ text("import.sampleKept") }}</span><p>{{ preview.report.sample.kept }}</p></div>
                </div>
                <ul v-if="notes.length > 0" class="rp-check__notes"><li v-for="note in notes" :key="note">{{ note }}</li></ul>
            </section>
        </div>
        <template #footer-leading>
            <Button size="md" variant="ghost" :disabled="state.step === 'review' && state.busy" @click="picker?.click()">{{ text("import.another") }}</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.rp-drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 240px;
    padding: 24px;
    border: var(--border-w) solid var(--border-color);
    border-radius: 12px;
    background: var(--paper-surface);
    text-align: center;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.rp-drop.is-over {
    border-color: var(--accent-main);
    background: var(--accent-bg);
}

.rp-drop p {
    max-width: 100%;
    margin: 0;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
}

.rp-drop__icon {
    width: 26px;
    height: 26px;
    margin-bottom: 4px;
    color: var(--text-muted);
}

.rp-drop .rp-drop__formats {
    margin-bottom: 8px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-drop .rp-drop__error {
    margin-bottom: 8px;
    color: var(--status-danger);
}

.rp-check {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    gap: 28px;
}

.rp-check__card {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
}

.rp-check__seal {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 42px;
    height: 52px;
    border: var(--border-w) solid var(--border-color);
    border-radius: 7px;
    background: var(--paper-surface);
    font-family: var(--rp-font-prose);
    font-size: 20px;
    color: var(--accent-text);
}

.rp-check__who {
    min-width: 0;
}

.rp-check__who h3 {
    overflow: hidden;
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 18px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-check__who p {
    margin: 2px 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.rp-check__title {
    margin: 18px 0 2px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.rp-check__list {
    margin: 0;
}

.rp-check__part {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 12px;
    padding: 8px 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}

.rp-check__part:last-child {
    border-bottom: 0;
}

.rp-check__part dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-check__note,
.rp-check__part .rp-check__note {
    grid-column: 1 / -1;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.rp-check__verdict {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 52px;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.rp-check__verdict > span {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--status-warning);
}

.rp-check__translated {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.7;
    color: var(--text-secondary);
}

.rp-check__want {
    padding: 8px 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}

.rp-check__want:last-child {
    border-bottom: 0;
}

.rp-check__want dt {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.rp-check__want dd {
    margin: 2px 0 0;
    line-height: 1.7;
}

.rp-check__stripped {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    font-size: var(--text-xs);
    line-height: 1.7;
    color: var(--text-secondary);
    list-style: none;
}

.rp-check__verdict.is-frontend > span,
.rp-check__verdict.is-text > span {
    color: var(--status-success);
}

.rp-sample {
    overflow: hidden;
    margin-top: 12px;
    border: var(--border-w) solid var(--divider);
    border-radius: 10px;
    background: var(--paper-surface);
}

.rp-sample > div {
    padding: 10px 14px 12px;
}

.rp-sample__label {
    display: block;
    margin-bottom: 4px;
    font-size: var(--text-2xs);
    color: var(--text-secondary);
}

.rp-sample__removed {
    background: var(--diff-del-bg);
}

.rp-sample__removed del {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    font-family: var(--font-mono);
    font-size: 12px;
    -webkit-line-clamp: 4;
    line-height: 1.6;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-sample__kept p {
    display: -webkit-box;
    overflow: hidden;
    margin: 0;
    -webkit-box-orient: vertical;
    font-family: var(--rp-font-prose);
    font-size: 14px;
    -webkit-line-clamp: 4;
    line-height: 1.8;
    overflow-wrap: anywhere;
}

.rp-check__notes {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 12px 0 0;
    padding: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
    list-style: none;
    overflow-wrap: anywhere;
}

@media (width < 640px) {
    .rp-check {
        grid-template-columns: minmax(0, 1fr);
        gap: 20px;
    }
}
</style>
