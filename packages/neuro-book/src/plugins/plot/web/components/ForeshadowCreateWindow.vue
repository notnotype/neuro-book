<script setup lang="ts">
/**
 * “+ 新建伏笔”的浮动窗口（docs/specs/plot/author-ui.md 输出 11）：名字、种类、重要程度，直接埋在某一章或先放待排。不挡页面
 * （`FloatingWindow`），有没保存的改动时关窗先问。保存由页面做（先建条目，排了章再加一个埋下节点），这里只收集与校验。
 */
import {computed, shallowRef, watch} from "vue";

import {Button, ChoiceGroup, Field, FloatingWindow, Input, NumberInput, Select} from "@notnotype/nb-ui/components";

import type {ForeshadowCreateInput} from "../foreshadow-desk";
import {FORESHADOW_IMPORTANCE, FORESHADOW_KINDS} from "../foreshadow-writes";
import {useHubWindow} from "../hub-pane";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    open: boolean;
    /** 章数；0 时只能先放待排。 */
    total: number;
    /** 打开时建议的章。 */
    suggested: number;
    /** 打开时先选“先放待排”（从待排浮笺里新建构想时）。 */
    later?: boolean;
    /** 保存：resolve 失败原因或 null（成功后窗口关上）。 */
    submit: (input: ForeshadowCreateInput) => Promise<string | null>;
}>(), {
    later: false,
});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
}>();

const text = usePlotText();
const name = shallowRef("");
const kind = shallowRef("setupPayoff");
const importance = shallowRef("side");
const placement = shallowRef<"chapter" | "later">("chapter");
const chapter = shallowRef("");
const saving = shallowRef(false);
const error = shallowRef("");
const tried = shallowRef(false);

watch(
    () => props.open,
    (open) => {
        if (!open) return;
        name.value = "";
        kind.value = "setupPayoff";
        importance.value = "side";
        placement.value = props.later || props.total === 0 ? "later" : "chapter";
        chapter.value = props.total === 0 ? "" : String(props.suggested);
        error.value = "";
        tried.value = false;
    },
    {immediate: true},
);

const kindOptions = computed(() => FORESHADOW_KINDS.map((value) => ({value, label: text(`ledger.kind.${value}`)})));
const importanceOptions = computed(() => FORESHADOW_IMPORTANCE.map((value) => ({value, label: text(`ledger.importance.${value}`)})));
const placementOptions = computed(() => [
    {
        value: "chapter",
        label: text("timeline.create.placeChapter"),
        disabled: props.total === 0,
        ...(props.total === 0 ? {title: text("timeline.noChapters")} : {}),
    },
    {value: "later", label: text("timeline.create.placeLater")},
]);
const chapterValue = computed(() => {
    const value = Number(chapter.value);
    return Number.isInteger(value) && value >= 1 && value <= props.total ? value : null;
});
const nameMissing = computed(() => tried.value && name.value.trim() === "");
const dirty = computed(() => name.value !== "" || kind.value !== "setupPayoff" || importance.value !== "side");
const shown = useHubWindow({tab: "ledger", open: () => props.open, dirty: () => dirty.value || saving.value, close: () => emit("update:open", false)});

const save = async (): Promise<void> => {
    tried.value = true;
    if (saving.value || name.value.trim() === "" || (placement.value === "chapter" && chapterValue.value === null)) return;
    saving.value = true;
    error.value = "";
    try {
        const failure = await props.submit({name: name.value.trim(), kind: kind.value, importance: importance.value, chapter: placement.value === "chapter" ? chapterValue.value : null});
        if (failure === null) emit("update:open", false);
        else error.value = failure;
    } finally {
        saving.value = false;
    }
};
</script>

<template>
    <FloatingWindow :open="shown" size="sm" :title="text('timeline.create.title')" :busy="saving" :dirty="dirty" @update:open="(value: boolean) => emit('update:open', value)">
        <form class="flex flex-col gap-4" data-ledger-create-dialog @submit.prevent="save">
            <Field :label="text('ledger.nameLabel')" :error="nameMissing ? text('ledger.nameRequired') : ''" required>
                <Input :model-value="name" :placeholder="text('ledger.namePlaceholder')" :disabled="saving" :invalid="nameMissing" autofocus data-ledger-create-name @update:model-value="(value: string) => (name = value)" />
            </Field>
            <div class="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1">
                <Field :label="text('timeline.drawer.kind')">
                    <Select :options="kindOptions" :model-value="kind" :disabled="saving" @update:model-value="(value: string) => (kind = value)" />
                </Field>
                <Field :label="text('timeline.drawer.importance')" group>
                    <ChoiceGroup full-width item-class="px-2" :options="importanceOptions" :model-value="importance" :disabled="saving" @update:model-value="(value) => (importance = String(value))" />
                </Field>
            </div>
            <div class="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-3 max-[440px]:grid-cols-1">
                <Field :label="text('timeline.create.place')" :description="props.total === 0 ? text('timeline.noChapters') : ''" group>
                    <ChoiceGroup full-width item-class="px-2" :options="placementOptions" :model-value="placement" :disabled="saving" data-ledger-create-place @update:model-value="(value) => (placement = value as 'chapter' | 'later')" />
                </Field>
                <Field v-if="placement === 'chapter'" :label="text('timeline.create.chapter')">
                    <div class="flex items-center gap-2">
                        <div class="w-32 shrink-0"><NumberInput min="1" :max="String(Math.max(1, total))" :model-value="chapter" :disabled="saving" :invalid="chapterValue === null" data-ledger-create-chapter @update:model-value="(value: string) => (chapter = value)" @submit="save" /></div>
                        <span class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ text("timeline.drawer.chapterUnit") }}</span>
                    </div>
                </Field>
            </div>
            <p role="alert" class="min-h-[18px] text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ error }}</p>
        </form>
        <template #footer="{cancel, fillsRow}">
            <Button variant="ghost" :class="{'flex-1': fillsRow}" :disabled="saving" @click="cancel()">{{ text("timeline.drawer.cancel") }}</Button>
            <Button variant="primary" :class="{'flex-1': fillsRow}" :loading="saving" data-ledger-create-submit @click="save">{{ text("timeline.create.submit") }}</Button>
        </template>
    </FloatingWindow>
</template>
