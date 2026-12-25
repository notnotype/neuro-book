<script setup lang="ts">
/**
 * 新建/编辑视角窗口：
 * - 浮在页面上、不挡下面的画布，也不要画布让位；与编辑一拍窗口互斥（宿主管）；
 * - 字段：视角名、关联类型、关联对象、起始章、退役章、轨道色；
 * - 编辑态提供“删除视角”与“并进另一个视角…”：被讲述用着时展示准确拒绝原因，并展开并入目标选择，合并并删除一步提交、一次撤销。
 */
import {computed, ref, watch} from "vue";

import {
    Button,
    Field,
    FloatingWindow,
    Input,
    SegmentedControl,
    Select,
    type SegmentedControlOption,
    type SelectOption,
} from "@notnotype/nb-ui/components";
import ColorSwatches, {type ColorSwatchesColor} from "nbook/ui/color/ColorSwatches.vue";

import {
    PERSPECTIVE_SWATCHES,
    type BeatChapter,
    type BeatIndex,
    type BeatPerspective,
    type PerspectiveLinkKind,
} from "../../beats/story-beat-model";
import {pickDefaultPerspectiveHue, type PerspectiveInput, type PerspectivePatch} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const NONE_CHAPTER = "__none__";

const LINK_KIND_OPTIONS: SegmentedControlOption[] = [
    {value: "character", get label() { return bt("people"); }},
    {value: "location", get label() { return bt("place"); }},
    {value: "topic", get label() { return bt("theme"); }},
];

const NAMED_SWATCHES: ColorSwatchesColor[] = PERSPECTIVE_SWATCHES.map((s) => ({color: s.hue, label: s.label}));

const props = withDefaults(
    defineProps<{
        open: boolean;
        width?: number;
        maxHeight?: number;
        idx: BeatIndex;
        /** `null` 为新建视角，非空为编辑指定视角。 */
        povId: string | null;
        chapters: readonly BeatChapter[];
        /** 删除被拒时宿主传入的拒绝原因（如“第 N 章等 K 段用着这个视角”）。 */
        deleteRefusal?: string | null;
        /** 新建或保存被拒时宿主传入的原因（如重名、退役章早于开始章），输入留着。 */
        saveError?: string | null;
        /** 世界条目里的人物名列表（关联人物时可选）。 */
        peopleOptions?: readonly string[];
        /** 世界条目里的地点名列表（关联地点时可选）。 */
        placeOptions?: readonly string[];
        /** 宿主可强制展开“并进另一个视角”面板（供 Lab 场景与删除被拒后自动展开）。 */
        mergeOpen?: boolean;
    }>(),
    {
        width: 400,
        maxHeight: 620,
        deleteRefusal: null,
        saveError: null,
        peopleOptions: () => [],
        placeOptions: () => [],
        mergeOpen: false,
    },
);

const emit = defineEmits<{
    (event: "close"): void;
    (event: "create", input: PerspectiveInput): void;
    (event: "save", povId: string, patch: PerspectivePatch): void;
    (event: "delete", povId: string): void;
    (event: "merge", sourcePovId: string, targetPovId: string): void;
    (event: "update:mergeOpen", open: boolean): void;
}>();

const pov = computed<BeatPerspective | null>(() => (props.povId ? (props.idx.perspectiveById.get(props.povId) ?? null) : null));
const isEdit = computed(() => Boolean(props.povId && pov.value));

const name = ref("");
const nameTouched = ref(false);
const linkKind = ref<PerspectiveLinkKind>("character");
const linkTarget = ref("");
const startChapterId = ref(NONE_CHAPTER);
const retiredChapterId = ref(NONE_CHAPTER);
const hue = ref<string>(PERSPECTIVE_SWATCHES[0]!.hue);
const mergeTargetId = ref("");

const initSnapshot = ref({
    name: "",
    linkKind: "character" as PerspectiveLinkKind,
    linkTarget: "",
    startChapterId: NONE_CHAPTER,
    retiredChapterId: NONE_CHAPTER,
    hue: PERSPECTIVE_SWATCHES[0]!.hue as string,
});

function loadForm() {
    const cur = pov.value;
    if (cur) {
        name.value = cur.name;
        linkKind.value = cur.linkKind ?? "character";
        linkTarget.value = cur.linkTarget ?? "";
        startChapterId.value = cur.startChapterId || NONE_CHAPTER;
        retiredChapterId.value = cur.retiredChapterId || NONE_CHAPTER;
        hue.value = cur.hue || PERSPECTIVE_SWATCHES[0]!.hue;
    } else {
        name.value = "";
        linkKind.value = "character";
        linkTarget.value = "";
        startChapterId.value = NONE_CHAPTER;
        retiredChapterId.value = NONE_CHAPTER;
        hue.value = pickDefaultPerspectiveHue(props.idx.state);
    }
    initSnapshot.value = {
        name: name.value,
        linkKind: linkKind.value,
        linkTarget: linkTarget.value,
        startChapterId: startChapterId.value,
        retiredChapterId: retiredChapterId.value,
        hue: hue.value,
    };
    const firstTarget = mergeOptions.value[0]?.value ?? "";
    mergeTargetId.value = firstTarget;
    nameTouched.value = false;
}

const chapterOptions = computed<SelectOption[]>(() => [
    {value: NONE_CHAPTER, label: bt("any")},
    ...props.chapters.map((c) => ({value: c.id, label: c.title ? `${c.label} · ${c.title}` : c.label})),
]);

const retireChapterOptions = computed<SelectOption[]>(() => [
    {value: NONE_CHAPTER, label: bt("notRetired")},
    ...props.chapters.map((c) => ({value: c.id, label: c.title ? `${c.label} · ${c.title}` : c.label})),
]);

const mergeOptions = computed<SelectOption[]>(() =>
    props.idx.state.perspectives
        .slice()
        .sort((a, b) => a.order - b.order)
        .filter((p) => p.id !== props.povId)
        .map((p) => ({value: p.id, label: p.name})),
);

watch(
    () => [props.open, props.povId] as const,
    ([open]) => {
        if (open) loadForm();
    },
    {immediate: true},
);

watch(mergeOptions, (opts) => {
    if (!opts.some((o) => o.value === mergeTargetId.value)) {
        mergeTargetId.value = opts[0]?.value ?? "";
    }
});

const isNameEmpty = computed(() => name.value.trim().length === 0);
const isDirty = computed(() => {
    const s = initSnapshot.value;
    return (
        name.value !== s.name ||
        linkKind.value !== s.linkKind ||
        linkTarget.value !== s.linkTarget ||
        startChapterId.value !== s.startChapterId ||
        retiredChapterId.value !== s.retiredChapterId ||
        hue.value !== s.hue
    );
});

function onSubmit() {
    nameTouched.value = true;
    const trimmed = name.value.trim();
    if (!trimmed) return;
    const payload = {
        name: trimmed,
        hue: hue.value,
        linkKind: linkKind.value,
        linkTarget: linkTarget.value.trim(),
        startChapterId: startChapterId.value === NONE_CHAPTER ? null : startChapterId.value || null,
        retiredChapterId: retiredChapterId.value === NONE_CHAPTER ? null : retiredChapterId.value || null,
    };
    if (props.povId && pov.value) {
        emit("save", props.povId, payload);
    } else {
        emit("create", payload);
    }
}

function onOpenChange(v: boolean) {
    if (!v) emit("close");
}

function toggleMerge() {
    const next = !props.mergeOpen;
    if (next && !mergeTargetId.value) mergeTargetId.value = mergeOptions.value[0]?.value ?? "";
    emit("update:mergeOpen", next);
}

function confirmMerge() {
    if (!props.povId || !mergeTargetId.value) return;
    emit("merge", props.povId, mergeTargetId.value);
}

const entrySelectOptions = computed<SelectOption[]>(() => {
    const list = linkKind.value === "character" ? props.peopleOptions : linkKind.value === "location" ? props.placeOptions : [];
    const seen = new Set<string>();
    const opts: SelectOption[] = [{value: NONE_CHAPTER, label: bt("notLinked")}];
    for (const item of list) {
        if (!item || seen.has(item)) continue;
        seen.add(item);
        opts.push({value: item, label: item});
    }
    if (linkTarget.value && !seen.has(linkTarget.value) && linkKind.value !== "topic") {
        opts.push({value: linkTarget.value, label: linkTarget.value});
    }
    return opts;
});
const useEntrySelect = computed(() => linkKind.value !== "topic" && entrySelectOptions.value.length > 1);
const linkTargetSelectValue = computed({
    get: () => linkTarget.value || NONE_CHAPTER,
    set: (v: string) => {
        linkTarget.value = v === NONE_CHAPTER ? "" : v;
    },
});

const showMergeBox = computed(() => isEdit.value && mergeOptions.value.length > 0 && props.mergeOpen);
</script>

<template>
    <FloatingWindow
        :open="open"
        size="md"
        :title="isEdit ? bt('editPov') : bt('newPov')"
        :kind="bt('pov2')"
        flush
        :width="width"
        :max-height="`${maxHeight}px`"
        closable
        show-cancel
        :dirty="isDirty"
        :confirm-disabled="isNameEmpty"
        :initial-focus="isEdit ? '[data-dialog-surface]' : '[data-pov-name-input]'"
        :confirm-label="isEdit ? bt('save') : bt('create')"
        data-ba-pov-win
        @update:open="onOpenChange"
        @confirm="onSubmit"
    >
        <template #heading>
            <Input
                v-model="name"
                variant="inline"
                required
                :invalid="nameTouched && isNameEmpty"
                :placeholder="bt('povName')"
                :aria-label="bt('povName')"
                data-pov-name-input
                @blur="nameTouched = true"
                @update:model-value="nameTouched = true"
            />
        </template>

        <div class="sbap-shell">
            <section class="sbap-band" data-pov-attr-band>
                <Field :label="bt('linkType')" size="sm" layout="inline" label-width="4.5em" group>
                    <SegmentedControl
                        :model-value="linkKind"
                        :options="LINK_KIND_OPTIONS"
                        size="sm"
                        variant="raised"
                        @update:model-value="(v) => { linkKind = v as PerspectiveLinkKind; }"
                    />
                </Field>
                <Field :label="bt('linkedTo')" size="sm" layout="inline" label-width="4.5em">
                    <Select
                        v-if="useEntrySelect"
                        v-model="linkTargetSelectValue"
                        size="sm"
                        :options="entrySelectOptions"
                        data-pov-target-select
                    />
                    <Input
                        v-else
                        v-model="linkTarget"
                        size="sm"
                        :placeholder="linkKind === 'topic' ? bt('writeATheme') : bt('name')"
                        data-pov-target-input
                    />
                </Field>
                <Field :label="bt('startChapter')" size="sm" layout="inline" label-width="4.5em">
                    <Select v-model="startChapterId" size="sm" :options="chapterOptions" data-pov-start-select />
                </Field>
                <Field :label="bt('retirementChapter')" size="sm" layout="inline" label-width="4.5em">
                    <Select v-model="retiredChapterId" size="sm" :options="retireChapterOptions" data-pov-retire-select />
                </Field>
                <Field :label="bt('trackColor')" size="sm" layout="inline" label-width="4.5em" group>
                    <ColorSwatches
                        :model-value="hue"
                        :colors="NAMED_SWATCHES"
                        :label="bt('chooseATrackColor')"
                        @update:model-value="(v) => { if (v) hue = v; }"
                    />
                </Field>
                <div v-if="saveError" class="sbap-refusal" role="alert" data-pov-save-error>
                    <span class="i-lucide-alert-circle sbap-refusal-ico" aria-hidden="true" />
                    <span>{{ saveError }}</span>
                </div>
            </section>

            <section v-if="isEdit && povId" class="sbap-danger-band" data-pov-danger-band>
                <div class="sbap-danger-actions">
                    <Button
                        size="xs"
                        variant="danger"
                        focus-ring="inset"
                        icon-class="i-lucide-trash-2"
                        data-pov-delete-btn
                        @click="emit('delete', povId)"
                        >{{ bt("deletePov") }}</Button
                    >
                    <Button
                        v-if="mergeOptions.length > 0"
                        size="xs"
                        variant="ghost"
                        focus-ring="inset"
                        icon-class="i-lucide-git-merge"
                        data-pov-merge-toggle
                        @click="toggleMerge"
                        >{{ bt("mergeIntoAnotherPov") }}</Button
                    >
                </div>

                <div v-if="deleteRefusal" class="sbap-refusal" role="alert" data-pov-delete-refusal>
                    <span class="i-lucide-alert-circle sbap-refusal-ico" aria-hidden="true" />
                    <span>{{ deleteRefusal }}</span>
                </div>

                <div v-if="showMergeBox" class="sbap-merge-box" data-pov-merge-panel>
                    <Field :label="bt('mergeIntoPov')" size="sm" layout="inline" label-width="4.5em">
                        <Select v-model="mergeTargetId" size="sm" :options="mergeOptions" data-pov-merge-select />
                    </Field>
                    <div class="sbap-merge-ops">
                        <Button
                            size="xs"
                            variant="danger"
                            focus-ring="inset"
                            :disabled="!mergeTargetId"
                            data-pov-merge-confirm
                            @click="confirmMerge"
                            >{{ bt("mergeAndDelete") }}</Button
                        >
                        <Button
                            size="xs"
                            variant="ghost"
                            focus-ring="inset"
                            @click="emit('update:mergeOpen', false)"
                            >{{ bt("cancel") }}</Button
                        >
                    </div>
                </div>
            </section>
        </div>

        <template #status>
            <span v-if="isDirty" class="sbap-dirty-status">
                <span class="sbap-dirty-dot" aria-hidden="true" />
                <span>{{ bt("unsavedChanges") }}</span>
            </span>
        </template>
    </FloatingWindow>
</template>

<style scoped>
.sbap-shell {
    display: flex;
    flex-direction: column;
}
.sbap-band {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
}
.sbap-danger-band {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px 14px;
    border-top: 1px solid var(--divider);
    background: color-mix(in srgb, var(--bg-subtle) 45%, var(--bg-panel));
}
.sbap-danger-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
.sbap-refusal {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: var(--radius-control);
    border: 1px solid var(--status-danger-border);
    background: var(--status-danger-bg);
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 1.4;
}
.sbap-refusal-ico {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}
.sbap-merge-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border-color);
    background: var(--bg-panel);
}
.sbap-merge-ops {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}
.sbap-dirty-status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.sbap-dirty-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning);
}
</style>
