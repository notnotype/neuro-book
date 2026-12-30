<script setup lang="ts">
/**
 * 编辑一拍的共用停靠窗口（docs/specs/plot/beat-editor.md 输出 5、6、8、13）：
 * 因果网图与章节编排共用同一组件，只画与发事件，真实世界写入与撤销栈由宿主（`beat-edit-host.ts`）驱动。
 */
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";

import {
    AnchoredPopover,
    Button,
    ChoiceGroup,
    FloatingWindow,
    IconButton,
    Input,
    Select,
    Switch,
    TagInput,
    Textarea,
    type ChoiceGroupOption,
    type SelectOption,
} from "@notnotype/nb-ui/components";

import {BEAT_TEXT_MAX} from "../../../core/beats/beats";
import {PERSPECTIVE_SWATCHES, type BeatCertainty, type BeatTime} from "../../beats/story-beat-model";
import type {TimeCandidate} from "../../beats/story-beat-time-input";
import StoryBeatNetTimeField, {type TimePreview, type TimeResult, type TimeRow} from "./StoryBeatNetTimeField.vue";
import {bt} from "../../beats/beat-text";

/** 一条前因或后果。 */
export interface EditLink {
    readonly beatId: string;
    readonly text: string;
    readonly why: string;
    readonly meta: string;
    readonly cross: boolean;
}

/** 标签芯片展示项（支持打开轻量浮层改名/改色/隐藏/删除）。 */
export interface EditTagChip {
    readonly id: string;
    readonly name: string;
    readonly color: string;
    readonly hue: string;
    readonly hidden: boolean;
}

/** 窗口里画的这一拍（宿主算好）。 */
export interface EditPanel {
    readonly beatId: string;
    readonly text: string;
    readonly description: string;
    readonly certainty: BeatCertainty;
    readonly booked: boolean;
    readonly opening: boolean;
    readonly ending: boolean;
    readonly standalone: boolean;
    readonly status: string;
    readonly order: {readonly text: string; readonly placed: boolean; readonly canFirst: boolean};
    readonly scene: {readonly title: string | null; readonly takeOut: string | null};
    readonly timeRows: readonly TimeRow[];
    readonly timeResult: TimeResult;
    readonly participants: readonly string[];
    readonly people: readonly string[];
    readonly place: string;
    readonly placeHint: string;
    readonly places: readonly string[];
    readonly tags: readonly string[];
    readonly tagChips?: readonly EditTagChip[];
    readonly tagNames: readonly string[];
    readonly canon: readonly string[];
    readonly causes: readonly EditLink[];
    readonly effects: readonly EditLink[];
}

/** “讲述”一栏的一行（plot.beat-editor 输出 6）。 */
export interface EditTelling {
    readonly id: string;
    readonly chapter: string;
    readonly title: string;
    readonly perspectiveId: string;
    readonly written: boolean;
    /** 生效的正文讲述不可“不讲了”（失联的正文讲述可用）。 */
    readonly writtenEffective?: boolean;
    readonly flashback: boolean;
    readonly current: boolean;
}

export type OrderAction = "after" | "before" | "same" | "none" | "first";
export type EditPickAt = "order" | "cause" | "effect" | "scene" | null;

const MAX_TEXT_LEN = BEAT_TEXT_MAX;
const MAX_DESC_LEN = 20_000;

const props = defineProps<{
    open: boolean;
    data: EditPanel | null;
    pickAt: EditPickAt;
    dock: string;
    width: number;
    parse: (text: string) => readonly TimeCandidate[];
    preview: (statement: BeatTime) => TimePreview;
    initialTimeText?: string;
    maxHeight: number;
    tellings?: readonly EditTelling[] | null;
    perspectives?: readonly {readonly id: string; readonly name: string}[];
    tellingGo?: boolean;
    tellingAdd?: boolean;
    readonly?: boolean;
    readonlyReason?: string | null;
    saving?: boolean;
    fieldErrors?: Readonly<Record<string, string>>;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "text", value: string, beatId: string): void;
    (event: "description", value: string, beatId: string): void;
    (event: "certainty", value: BeatCertainty): void;
    (event: "booked", value: boolean): void;
    (event: "opening"): void;
    (event: "ending"): void;
    (event: "standalone"): void;
    (event: "order", action: OrderAction): void;
    (event: "take-out"): void;
    (event: "join-scene"): void;
    (event: "participants", value: string[]): void;
    (event: "place", value: string, beatId: string): void;
    (event: "tags", names: string[]): void;
    (event: "tag-create-attach", name: string): void;
    (event: "tag-update", labelId: string, patch: {readonly name?: string; readonly color?: string; readonly hidden?: boolean}): void;
    (event: "tag-delete", labelId: string): void;
    (event: "canon", value: string[]): void;
    (event: "time-add", statement: BeatTime): void;
    (event: "time-remove", index: number): void;
    (event: "time-edge", index: number, edge: "start" | "end"): void;
    (event: "pick", kind: "cause" | "effect"): void;
    (event: "why", causeId: string, effectId: string, text: string): void;
    (event: "unlink", causeId: string, effectId: string): void;
    (event: "go", beatId: string): void;
    (event: "telling-go", tellingId: string): void;
    (event: "telling-perspective", tellingId: string, perspectiveId: string): void;
    (event: "telling-remove", tellingId: string): void;
    (event: "telling-add"): void;
}>();

const povOptions = computed<SelectOption[]>(() => (props.perspectives ?? []).map((p) => ({value: p.id, label: p.name})));
const certaintyOptions: ChoiceGroupOption[] = [
    {value: "settled", get label() { return bt("settled"); }},
    {value: "idea", get label() { return bt("idea"); }},
];

const textDraft = ref("");
const descDraft = ref("");
const placeDraft = ref("");
const whyDraft = ref<Record<string, string>>({});
const shownId = ref<string | null>(null);

const textTooLong = computed(() => textDraft.value.trim().length > MAX_TEXT_LEN);
const descTooLong = computed(() => descDraft.value.length > MAX_DESC_LEN);

watch(
    () => props.data,
    (d, prev) => {
        if (!d) return;
        if (prev && prev.beatId !== d.beatId) flush(prev);
        if (d.beatId !== shownId.value || !focusIn("[data-bn-edit-text]")) textDraft.value = d.text;
        if (d.beatId !== shownId.value || !focusIn("[data-bn-edit-desc]")) descDraft.value = d.description;
        if (d.beatId !== shownId.value || !focusIn("[data-bn-edit-place]")) placeDraft.value = d.place;
        const whys: Record<string, string> = {};
        for (const l of [...d.causes, ...d.effects]) whys[l.beatId] = l.why;
        whyDraft.value = whys;
        shownId.value = d.beatId;
    },
    {immediate: true},
);

function focusIn(sel: string): boolean {
    return Boolean(document.activeElement?.closest(sel));
}

function flush(d: EditPanel) {
    if (props.readonly) return;
    const trimmedText = textDraft.value.trim();
    if (trimmedText && trimmedText.length <= MAX_TEXT_LEN && trimmedText !== d.text) {
        emit("text", trimmedText, d.beatId);
    }
    if (descDraft.value.length <= MAX_DESC_LEN && descDraft.value.trim() !== d.description.trim()) {
        emit("description", descDraft.value, d.beatId);
    }
    if (placeDraft.value.trim() !== d.place.trim()) {
        emit("place", placeDraft.value, d.beatId);
    }
}

function flushNow() {
    if (props.data) flush(props.data);
}

function restoreDraft(field: "text" | "description" | "place", value: string) {
    if (field === "text") textDraft.value = value;
    else if (field === "description") descDraft.value = value;
    else placeDraft.value = value;
}

function commitText() {
    const d = props.data;
    if (!d || props.readonly) return;
    const t = textDraft.value.trim();
    if (!t) {
        textDraft.value = d.text;
        return;
    }
    if (t.length > MAX_TEXT_LEN) return;
    if (t !== d.text) emit("text", t, d.beatId);
}

function commitDesc() {
    const d = props.data;
    if (!d || props.readonly || descDraft.value.length > MAX_DESC_LEN) return;
    if (descDraft.value.trim() !== d.description.trim()) emit("description", descDraft.value, d.beatId);
}

function commitPlace() {
    const d = props.data;
    if (!d || props.readonly) return;
    if (placeDraft.value.trim() !== d.place.trim()) emit("place", placeDraft.value, d.beatId);
}

function commitWhy(l: EditLink, role: "cause" | "effect") {
    const d = props.data;
    if (!d || props.readonly) return;
    const t = (whyDraft.value[l.beatId] ?? "").trim();
    if (t === l.why) return;
    if (role === "cause") emit("why", l.beatId, d.beatId, t);
    else emit("why", d.beatId, l.beatId, t);
}

function onEnter(ev: KeyboardEvent, commit: () => void) {
    if (ev.isComposing) return;
    ev.preventDefault();
    commit();
}

// ---- 标签栏（plot.beat-editor 输出 13）：增、减、新建并挂接、点击芯片弹出轻量编辑浮层 ----
const tagInputText = ref("");
const tagInputOpen = ref(false);
const editingTag = ref<{readonly id: string; readonly anchor: HTMLElement | null} | null>(null);
const editingTagName = ref("");

const currentTagChips = computed<readonly EditTagChip[]>(() => {
    const d = props.data;
    if (!d) return [];
    if (d.tagChips) return d.tagChips;
    return d.tags.map((name) => ({id: name, name, color: "indigo", hue: "var(--accent-main)", hidden: false}));
});

const editingTagObj = computed(() => {
    const t = editingTag.value;
    if (!t) return null;
    return currentTagChips.value.find((chip) => chip.id === t.id) ?? null;
});

watch(editingTagObj, (obj) => {
    if (!obj) editingTag.value = null;
    else editingTagName.value = obj.name;
});

const tagSuggestions = computed(() => {
    const d = props.data;
    if (!d) return {existing: [] as string[], createName: null as string | null};
    const q = tagInputText.value.trim();
    const attached = new Set(d.tags);
    const existing = d.tagNames.filter((name) => !attached.has(name) && (q === "" || name.toLowerCase().includes(q.toLowerCase())));
    const exactKnown = q !== "" && d.tagNames.some((name) => name === q);
    return {existing: existing.slice(0, 8), createName: q !== "" && !exactKnown ? q : null};
});

function attachExistingTag(name: string) {
    const d = props.data;
    if (!d || props.readonly) return;
    if (!d.tags.includes(name)) emit("tags", [...d.tags, name]);
    tagInputText.value = "";
    tagInputOpen.value = false;
}

function createAndAttachTag(name: string) {
    if (props.readonly || !name.trim()) return;
    emit("tag-create-attach", name.trim());
    tagInputText.value = "";
    tagInputOpen.value = false;
}

function removeTagName(name: string) {
    const d = props.data;
    if (!d || props.readonly) return;
    emit("tags", d.tags.filter((item) => item !== name));
}

function onTagInputEnter(ev: KeyboardEvent) {
    if (ev.isComposing) return;
    ev.preventDefault();
    const {existing, createName} = tagSuggestions.value;
    if (createName) createAndAttachTag(createName);
    else if (existing.length > 0) attachExistingTag(existing[0]!);
}

function openTagPopover(chip: EditTagChip, ev: MouseEvent) {
    if (props.readonly) return;
    editingTag.value = {id: chip.id, anchor: ev.currentTarget as HTMLElement | null};
    editingTagName.value = chip.name;
}

function commitTagRename() {
    const obj = editingTagObj.value;
    if (!obj || props.readonly) return;
    const trimmed = editingTagName.value.trim();
    if (trimmed && trimmed !== obj.name) {
        emit("tag-update", obj.id, {name: trimmed});
    }
}

let tagMenuTimer: number | null = null;
function clearTagMenuTimer() {
    if (tagMenuTimer !== null) {
        window.clearTimeout(tagMenuTimer);
        tagMenuTimer = null;
    }
}

function closeTagMenuSoon() {
    clearTagMenuTimer();
    tagMenuTimer = window.setTimeout(() => {
        tagMenuTimer = null;
        tagInputOpen.value = false;
    }, 160);
}

function closePopovers() {
    clearTagMenuTimer();
    if (editingTag.value !== null) {
        commitTagRename();
        editingTag.value = null;
    }
    tagInputOpen.value = false;
}

function deactivate() {
    flushNow();
    closePopovers();
}

watch(
    () => props.open,
    (open) => {
        if (!open) closePopovers();
    },
);
onBeforeUnmount(clearTagMenuTimer);

const timeRef = ref<InstanceType<typeof StoryBeatNetTimeField> | null>(null);
const bodyRef = ref<HTMLElement | null>(null);
async function focusField(field: "time" | "text") {
    await nextTick();
    if (field === "time") {
        bodyRef.value?.querySelector<HTMLElement>("[data-edit-field='time']")?.scrollIntoView({block: "nearest"});
        timeRef.value?.focus();
    } else {
        document.querySelector<HTMLElement>("[data-bn-edit-text] input, input[data-bn-edit-text]")?.focus();
    }
}

const linkSections = computed(() =>
    props.data
        ? ([
              {role: "cause" as const, title: bt("cause"), list: props.data.causes, add: bt("connectCause2"), kbd: "L"},
              {role: "effect" as const, title: bt("effect"), list: props.data.effects, add: bt("connectEffect"), kbd: "Shift+L"},
          ] as const)
        : [],
);

const headerStateText = computed(() => {
    if (props.readonly) return props.readonlyReason || bt("readOnly");
    if (props.saving) return bt("saving");
    return bt("saved");
});

defineExpose({focusField, flush: flushNow, restoreDraft, deactivate});
</script>

<template>
    <FloatingWindow
        :open="props.open && Boolean(props.data)"
        :kind="props.data?.scene.title ? bt('beat', {title: props.data.scene.title}) : bt('beat2')"
        :title="bt('editThisBeat2')"
        closable
        :show-footer="false"
        :dirty="false"
        :width="props.width"
        :max-height="`${props.maxHeight}px`"
        :teleport-target="props.dock"
        flush
        initial-focus="[data-bn-edit-text]"
        class="bne-window"
        :style="{pointerEvents: 'auto'}"
        data-bn-edit
        :data-edit-beat="props.data?.beatId"
        @update:open="(v: boolean) => !v && emit('close')"
    >
        <template #header-extra>
            <span v-if="props.data" class="bne-extra">
                <span class="bne-save-state" :class="{'is-readonly': props.readonly}" data-bn-edit-state>{{ headerStateText }}</span>
                <ChoiceGroup
                    :model-value="props.data.certainty"
                    :options="certaintyOptions"
                    :disabled="props.readonly"
                    size="sm"
                    item-class="h-[24px] px-2"
                    focus-ring="inset"
                    :aria-label="bt('certainty')"
                    data-bn-edit-certainty
                    @update:model-value="(v) => emit('certainty', v as BeatCertainty)"
                />
            </span>
        </template>
        <template #heading>
            <Input
                v-if="props.data"
                v-model="textDraft"
                variant="inline"
                :disabled="props.readonly"
                :aria-label="bt('sentence')"
                data-bn-edit-text
                @keydown.enter="onEnter($event, commitText)"
                @blur="commitText"
            />
        </template>
        <template #subheading>
            <Textarea
                v-if="props.data"
                v-model="descDraft"
                variant="inline"
                autosize
                :rows="1"
                :min-rows="1"
                :max-rows="6"
                :disabled="props.readonly"
                :placeholder="bt('descriptionOptional')"
                :aria-label="bt('description')"
                data-bn-edit-desc
                @blur="commitDesc"
            />
        </template>

        <div v-if="props.data" ref="bodyRef" class="bne-body" :data-edit-of="props.data.beatId">
            <p v-if="textTooLong" class="bne-err" role="alert">{{ bt("theSentenceCantBeLongerThan", {MAX_TEXT_LEN, n: textDraft.trim().length}) }}</p>
            <p v-if="props.fieldErrors?.text" class="bne-err" role="alert">{{ props.fieldErrors.text }}</p>
            <p v-if="descTooLong" class="bne-err" role="alert">{{ bt("theDescriptionCantBeLongerThan2", {MAX_DESC_LEN, n: descDraft.length}) }}</p>
            <p v-if="props.fieldErrors?.description" class="bne-err" role="alert">{{ props.fieldErrors.description }}</p>

            <div class="bne-flags" data-bn-edit-flags>
                <span class="bne-status">{{ props.data.status }}</span>
                <div class="bne-flag-btns">
                    <Button size="xs" :variant="props.data.booked ? 'secondary' : 'ghost'" focus-ring="inset" :disabled="props.readonly" :aria-pressed="props.data.booked" :title="bt('markAsHappenedEntersActualMode')" data-bn-edit-booked @click="emit('booked', !props.data!.booked)">{{ bt("happened") }}</Button>
                    <Button size="xs" :variant="props.data.opening ? 'secondary' : 'ghost'" focus-ring="inset" icon-class="i-lucide-flag" :disabled="props.readonly" :aria-pressed="props.data.opening" :title="props.data.opening ? bt('unmarkOpening') : bt('markAsOpening')" data-bn-edit-opening @click="emit('opening')">{{ bt("opening") }}</Button>
                    <Button size="xs" :variant="props.data.ending ? 'secondary' : 'ghost'" focus-ring="inset" :disabled="props.readonly" :aria-pressed="props.data.ending" :title="props.data.ending ? bt('unmarkEnding') : bt('markAsEnding')" data-bn-edit-ending @click="emit('ending')">{{ bt("ending") }}</Button>
                    <Button size="xs" :variant="props.data.standalone ? 'secondary' : 'ghost'" focus-ring="inset" :disabled="props.readonly" :aria-pressed="props.data.standalone" :title="bt('everydayBeatsArentReportedAs')" data-bn-edit-standalone @click="emit('standalone')">{{ bt("everyday") }}</Button>
                </div>
            </div>
            <p v-if="props.fieldErrors?.certainty" class="bne-err" role="alert">{{ props.fieldErrors.certainty }}</p>

            <section v-if="props.tellings" class="bne-field is-links" data-edit-field="tellings">
                <h4 class="bne-label">{{ bt("tellings5") }}<span class="bne-num">{{ props.tellings.length }}</span></h4>
                <div class="bne-value">
                    <p v-if="props.tellings.length === 0" class="bne-line is-none">{{ bt("notToldYet") }}</p>
                    <ul v-else class="bne-links">
                        <li v-for="t in props.tellings" :key="t.id" class="bne-link bne-tell" :class="{'is-current': t.current}" :data-edit-telling="t.id">
                            <div class="bne-link-line">
                                <Button v-if="props.tellingGo" size="sm" variant="ghost" class="bne-link-go" :title="bt('showInChapterArrange', {chapter: t.chapter})" :data-edit-telling-go="t.id" @click="emit('telling-go', t.id)">
                                    <span class="bne-tell-ch">{{ t.chapter }}</span>
                                    <span class="bne-link-text">{{ t.title }}</span>
                                    <span v-if="t.flashback" class="bne-link-meta">{{ bt("toldLate") }}</span>
                                </Button>
                                <p v-else class="bne-tell-static">
                                    <span class="bne-tell-ch">{{ t.chapter }}</span>
                                    <span class="bne-link-text">{{ t.title }}</span>
                                    <span v-if="t.flashback" class="bne-link-meta">{{ bt("toldLate") }}</span>
                                </p>
                                <IconButton
                                    size="xs"
                                    focus-ring="inset"
                                    icon-class="i-lucide-x"
                                    class="bne-link-unlink"
                                    :disabled="props.readonly || t.writtenEffective === true"
                                    :aria-label="bt('untell')"
                                    :title="t.writtenEffective ? bt('writtenInTheProse') : bt('untellItIn', {chapter: t.chapter})"
                                    :data-edit-telling-remove="t.id"
                                    @click="emit('telling-remove', t.id)"
                                />
                            </div>
                            <div class="bne-tell-opts">
                                <span v-if="povOptions.length > 0" class="bne-tell-pov">
                                    <Select
                                        :model-value="t.perspectiveId"
                                        :options="povOptions"
                                        :disabled="props.readonly"
                                        size="sm"
                                        :placeholder="bt('pov2')"
                                        :aria-label="bt('povIn', {chapter: t.chapter})"
                                        :data-edit-telling-pov="t.id"
                                        @update:model-value="(v: string) => emit('telling-perspective', t.id, v)"
                                    />
                                </span>
                                <span class="bne-tell-state">{{ t.writtenEffective ? bt("writtenInTheProse") : t.written ? bt("linkToProseLost") : bt("outline") }}</span>
                            </div>
                        </li>
                    </ul>
                    <Button v-if="props.tellingAdd && !props.readonly" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :title="props.tellings.length === 0 ? bt('whichChapterToTellItIn3') : bt('whichChapterToTellItIn4')" data-edit-telling-add @click="emit('telling-add')">{{ props.tellings.length === 0 ? bt("tellIn3") : bt("tellAgainIn") }}</Button>
                    <p v-if="props.fieldErrors?.tellings" class="bne-err" role="alert">{{ props.fieldErrors.tellings }}</p>
                </div>
            </section>

            <section class="bne-field" data-edit-field="order">
                <h4 class="bne-label">{{ bt("order") }}</h4>
                <div class="bne-value">
                    <p class="bne-line" :class="{'is-none': !props.data.order.placed}" data-bn-edit-order>{{ props.data.order.text }}</p>
                    <div v-if="!props.readonly" class="bne-actions">
                        <template v-if="props.data.order.canFirst">
                            <Button size="xs" variant="secondary" icon-class="i-lucide-arrow-right-to-line" data-edit-order="first" @click="emit('order', 'first')">{{ bt("placeInOrder") }}</Button>
                        </template>
                        <template v-else>
                            <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-arrow-right" :title="bt('placeAfterABeatPickIt')" data-edit-order="after" @click="emit('order', 'after')">{{ bt("after4") }}</Button>
                            <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-arrow-left" :title="bt('placeBeforeABeatPickIt')" data-edit-order="before" @click="emit('order', 'before')">{{ bt("before2") }}</Button>
                            <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-equal" :title="bt('simultaneousWithABeatPickIt')" data-edit-order="same" @click="emit('order', 'same')">{{ bt("togetherWith") }}</Button>
                            <Button v-if="props.data.order.placed" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-circle-dashed" :title="bt('removeTheOrderBackToA')" data-edit-order="none" @click="emit('order', 'none')">{{ bt("noOrder2") }}</Button>
                        </template>
                    </div>
                    <div v-if="props.pickAt === 'order'" class="bne-pick"><slot name="pick" /></div>
                    <p v-if="props.fieldErrors?.order" class="bne-err" role="alert">{{ props.fieldErrors.order }}</p>
                </div>
            </section>

            <section class="bne-field" data-edit-field="time">
                <h4 class="bne-label">{{ bt("time") }}</h4>
                <div class="bne-value">
                    <StoryBeatNetTimeField
                        ref="timeRef"
                        :key="props.data.beatId"
                        :rows="props.data.timeRows"
                        :result="props.data.timeResult"
                        :parse="props.parse"
                        :preview="props.preview"
                        :initial-text="props.initialTimeText"
                        :readonly="props.readonly"
                        @add="(s: BeatTime) => emit('time-add', s)"
                        @remove="(i: number) => emit('time-remove', i)"
                        @edge="(i: number, e: 'start' | 'end') => emit('time-edge', i, e)"
                    />
                    <p v-if="props.fieldErrors?.time" class="bne-err" role="alert">{{ props.fieldErrors.time }}</p>
                </div>
            </section>

            <section class="bne-field" data-edit-field="scene">
                <h4 class="bne-label">{{ bt("scene") }}</h4>
                <div class="bne-value is-inline">
                    <p class="bne-line" :class="{'is-none': !props.data.scene.title}">{{ props.data.scene.title ?? bt("notInAScene") }}</p>
                    <Button v-if="!props.readonly && props.data.scene.takeOut" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-ungroup" :title="props.data.scene.takeOut" data-edit-take-out @click="emit('take-out')">{{ bt("takeOut") }}</Button>
                    <Button v-else-if="!props.readonly && props.data.order.placed" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-group" :title="bt('addToAScenePickA')" data-edit-join @click="emit('join-scene')">{{ bt("addToAScene2") }}</Button>
                </div>
                <div v-if="props.pickAt === 'scene'" class="bne-pick is-span"><slot name="pick" /></div>
                <p v-if="props.fieldErrors?.scene" class="bne-err is-span" role="alert">{{ props.fieldErrors.scene }}</p>
            </section>

            <section class="bne-field" data-edit-field="participants">
                <h4 class="bne-label">{{ bt("participants") }}</h4>
                <div class="bne-value">
                    <TagInput
                        :model-value="[...props.data.participants]"
                        size="sm"
                        :disabled="props.readonly"
                        :suggestions="props.data.people"
                        :placeholder="bt('whoIsPresent')"
                        :list-label="bt('people')"
                        data-bn-edit-people
                        @update:model-value="(v: string[]) => emit('participants', v)"
                    />
                </div>
            </section>

            <section class="bne-field" data-edit-field="place">
                <h4 class="bne-label">{{ bt("place") }}</h4>
                <div class="bne-value">
                    <Input
                        v-model="placeDraft"
                        size="sm"
                        :disabled="props.readonly"
                        :placeholder="props.data.placeHint ? bt('followsTheScene', {placeHint: props.data.placeHint}) : bt('where')"
                        :aria-label="bt('place')"
                        data-bn-edit-place
                        @keydown.enter="onEnter($event, commitPlace)"
                        @blur="commitPlace"
                    />
                    <p v-if="props.fieldErrors?.place" class="bne-err" role="alert">{{ props.fieldErrors.place }}</p>
                </div>
            </section>

            <section class="bne-field" data-edit-field="tags">
                <h4 class="bne-label">{{ bt("tag") }}</h4>
                <div class="bne-value">
                    <div class="bne-tags" data-bn-edit-tags>
                        <span v-for="chip in currentTagChips" :key="chip.id" class="bne-tag-chip" :class="{'is-hidden': chip.hidden}" :data-edit-tag="chip.name">
                            <button type="button" class="bne-tag-btn" :title="props.readonly ? chip.name : bt('editTag2', {name: chip.name})" @click="openTagPopover(chip, $event)">
                                <span class="bne-tag-dot" :style="{background: chip.hue}" aria-hidden="true" />
                                <span class="bne-tag-name">{{ chip.name }}</span>
                            </button>
                            <button v-if="!props.readonly" type="button" class="bne-tag-rm" :aria-label="bt('removeTag', {name: chip.name})" @click="removeTagName(chip.name)">
                                <span class="i-lucide-x" aria-hidden="true" />
                            </button>
                        </span>
                        <div v-if="!props.readonly" class="bne-tag-input-wrap">
                            <Input
                                v-model="tagInputText"
                                size="sm"
                                variant="bare"
                                class="bne-tag-input"
                                :placeholder="bt('addTag')"
                                :aria-label="bt('addOrCreateATag')"
                                data-bn-edit-tag-input
                                @focus="tagInputOpen = true"
                                @blur="closeTagMenuSoon"
                                @keydown.enter="onTagInputEnter"
                                @keydown.esc.stop="tagInputText = ''; tagInputOpen = false"
                            />
                            <div v-if="tagInputOpen && (tagSuggestions.createName || tagSuggestions.existing.length > 0)" class="bne-tag-menu" role="listbox">
                                <button
                                    v-if="tagSuggestions.createName"
                                    type="button"
                                    class="bne-tag-opt is-create"
                                    data-edit-tag-create
                                    @mousedown.prevent="createAndAttachTag(tagSuggestions.createName)"
                                >
                                    {{ bt("newTag", {name: tagSuggestions.createName}) }}
                                </button>
                                <button
                                    v-for="name in tagSuggestions.existing"
                                    :key="name"
                                    type="button"
                                    class="bne-tag-opt"
                                    @mousedown.prevent="attachExistingTag(name)"
                                >
                                    {{ name }}
                                </button>
                            </div>
                        </div>
                    </div>
                    <p v-if="props.fieldErrors?.tags" class="bne-err" role="alert">{{ props.fieldErrors.tags }}</p>
                </div>
            </section>

            <section class="bne-field" data-edit-field="canon">
                <h4 class="bne-label">{{ bt("worldChanges") }}</h4>
                <div class="bne-value">
                    <p v-if="props.data.canon.length === 0" class="bne-line is-none">{{ bt("noWorldChanges") }}</p>
                    <ul v-else class="bne-canon-list">
                        <li v-for="(item, i) in props.data.canon" :key="`${i}-${item}`" class="bne-canon-item">{{ item }}</li>
                    </ul>
                </div>
            </section>

            <section v-for="sec in linkSections" :key="sec.role" class="bne-field is-links" :data-edit-field="sec.role">
                <h4 class="bne-label">{{ sec.title }}<span class="bne-num">{{ sec.list.length }}</span></h4>
                <div class="bne-value">
                    <ul v-if="sec.list.length > 0" class="bne-links">
                        <li v-for="l in sec.list" :key="l.beatId" class="bne-link" :data-edit-link="l.beatId">
                            <div class="bne-link-line">
                                <Button size="sm" variant="ghost" class="bne-link-go" :title="bt('select', {text: l.text})" @click="emit('go', l.beatId)">
                                    <span class="bne-link-text">{{ l.text }}</span>
                                    <span class="bne-link-meta">{{ l.meta }}</span>
                                </Button>
                                <IconButton
                                    v-if="!props.readonly"
                                    size="xs"
                                    focus-ring="inset"
                                    icon-class="i-lucide-unlink"
                                    class="bne-link-unlink"
                                    :aria-label="sec.role === 'cause' ? bt('disconnectThisCause') : bt('disconnectThisEffect')"
                                    :title="sec.role === 'cause' ? bt('disconnectThisCause') : bt('disconnectThisEffect')"
                                    :data-edit-unlink="l.beatId"
                                    @click="sec.role === 'cause' ? emit('unlink', l.beatId, props.data!.beatId) : emit('unlink', props.data!.beatId, l.beatId)"
                                />
                            </div>
                            <Input
                                v-model="whyDraft[l.beatId]"
                                variant="bare"
                                size="sm"
                                :disabled="props.readonly"
                                class="bne-why"
                                :placeholder="bt('whyOptional')"
                                :aria-label="bt('why', {text: l.text})"
                                :data-edit-why="l.beatId"
                                @keydown.enter="onEnter($event, () => commitWhy(l, sec.role))"
                                @blur="commitWhy(l, sec.role)"
                            />
                        </li>
                    </ul>
                    <div v-if="props.pickAt === sec.role" class="bne-pick"><slot name="pick" /></div>
                    <Button v-else-if="!props.readonly" size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :title="bt('pickABeatByItsSentence', {value: sec.add.replace('…', ''), kbd: sec.kbd})" :data-edit-pick="sec.role" @click="emit('pick', sec.role)">{{ sec.add }}</Button>
                    <p v-if="props.fieldErrors?.[sec.role]" class="bne-err" role="alert">{{ props.fieldErrors[sec.role] }}</p>
                </div>
            </section>
        </div>

        <AnchoredPopover
            :open="props.open && Boolean(editingTag && editingTagObj)"
            :anchor="editingTag?.anchor ?? null"
            side="bottom"
            align="start"
        >
            <div v-if="editingTagObj" class="bne-tag-pop" data-bn-tag-popover @keydown.esc.stop="editingTag = null">
                <div class="bne-tag-pop-head">
                    <Input
                        v-model="editingTagName"
                        size="sm"
                        :aria-label="bt('tagName')"
                        @keydown.enter="onEnter($event, commitTagRename)"
                        @blur="commitTagRename"
                    />
                    <IconButton size="xs" icon-class="i-lucide-x" :aria-label="bt('closeTagEditor')" @click="editingTag = null" />
                </div>
                <div class="bne-swatches" role="radiogroup" :aria-label="bt('tagColor')">
                    <button
                        v-for="sw in PERSPECTIVE_SWATCHES"
                        :key="sw.id"
                        type="button"
                        class="bne-swatch"
                        :class="{'is-selected': editingTagObj.color === sw.id}"
                        :style="{background: sw.hue}"
                        :title="sw.label"
                        :aria-label="sw.label"
                        @click="emit('tag-update', editingTagObj.id, {color: sw.id})"
                    />
                </div>
                <div class="bne-tag-pop-foot">
                    <label class="bne-tag-hide">
                        <Switch
                            :model-value="editingTagObj.hidden"
                            size="sm"
                            :aria-label="bt('hideTag')"
                            @update:model-value="(v: boolean) => emit('tag-update', editingTagObj!.id, {hidden: v})"
                        />
                        <span>{{ bt("hide") }}</span>
                    </label>
                    <Button size="xs" variant="ghost" class="bne-tag-del" @click="emit('tag-delete', editingTagObj.id); editingTag = null">{{ bt("deleteTag") }}</Button>
                </div>
            </div>
        </AnchoredPopover>
    </FloatingWindow>
</template>

<style scoped>
.bne-extra {
    display: inline-flex;
    align-items: center;
    gap: 8px;
}

.bne-save-state {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.bne-save-state.is-readonly {
    color: var(--status-warning);
}

.bne-body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 var(--nb-dialog-pad-inline, 16px) 14px;
}

.bne-flags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 4px;
}

.bne-status {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.bne-flag-btns {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
}

.bne-err {
    margin: 2px 0 4px;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.bne-err.is-span {
    grid-column: 2;
}

.bne-field {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 8px;
    align-items: start;
    padding: 7px 0;
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
}

.bne-label {
    display: flex;
    align-items: baseline;
    gap: 4px;
    margin: 0;
    padding-top: 4px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.bne-num {
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.bne-value {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.bne-value.is-inline {
    flex-direction: row;
    align-items: center;
    gap: 8px;
}

.bne-line {
    margin: 0;
    padding-top: 3px;
    font-size: var(--text-sm);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.bne-line.is-none {
    color: var(--text-muted);
}

.bne-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    margin-left: -6px;
}

.bne-pick {
    min-width: 0;
}

.bne-pick.is-span {
    grid-column: 2;
}

.bne-links {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.bne-link {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bne-link:hover,
.bne-link:focus-within {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.bne-link-line {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
}

.bne-link-go {
    flex: 1 1 auto;
    justify-content: flex-start;
    min-width: 0;
}

.bne-link-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bne-link-meta {
    flex: none;
    margin-left: auto;
    padding-left: 8px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bne-link-unlink {
    flex: none;
    opacity: 0.5;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bne-link:hover .bne-link-unlink,
.bne-link-unlink:focus-visible {
    opacity: 1;
}

.bne-tell.is-current {
    background: color-mix(in srgb, var(--accent-main) 7%, transparent);
}

.bne-tell-ch {
    flex: none;
    margin-right: 6px;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.bne-tell-static {
    display: flex;
    flex: 1 1 auto;
    align-items: baseline;
    min-width: 0;
    margin: 0;
    padding: 4px 8px;
    font-size: var(--text-sm);
}

.bne-tell-opts {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 0 4px 8px;
}

.bne-tell-pov {
    flex: none;
    width: 140px;
}

.bne-tell-state {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.bne-why {
    padding-left: 10px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.bne-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-height: 28px;
}

.bne-tag-chip {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 4px 1px 6px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    font-size: var(--text-xs);
    color: var(--text-main);
}

.bne-tag-chip.is-hidden {
    opacity: 0.55;
}

.bne-tag-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: 0;
    padding: 1px 2px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

.bne-tag-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex: none;
}

.bne-tag-rm {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
}

.bne-tag-rm:hover {
    color: var(--text-main);
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.bne-tag-input-wrap {
    position: relative;
    flex: 1 1 90px;
    min-width: 80px;
}

.bne-tag-input {
    width: 100%;
    font-size: var(--text-xs);
}

.bne-tag-menu {
    position: absolute;
    left: 0;
    top: calc(100% + 4px);
    z-index: 20;
    display: flex;
    flex-direction: column;
    min-width: 180px;
    padding: 4px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow: var(--shadow-float);
}

.bne-tag-opt {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 5px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    text-align: left;
    font-size: var(--text-xs);
    color: var(--text-main);
    cursor: pointer;
}

.bne-tag-opt:hover {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}

.bne-tag-opt.is-create {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.bne-tag-pop {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 220px;
    padding: 10px;
}

.bne-tag-pop-head {
    display: flex;
    align-items: center;
    gap: 4px;
}

.bne-swatches {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 6px;
}

.bne-swatch {
    width: 20px;
    height: 20px;
    border: 2px solid transparent;
    border-radius: 999px;
    cursor: pointer;
}

.bne-swatch.is-selected {
    border-color: var(--text-main);
    transform: scale(1.1);
}

.bne-tag-pop-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.bne-tag-hide {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.bne-tag-del {
    color: var(--status-danger);
}

.bne-canon-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.bne-canon-item {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
</style>
