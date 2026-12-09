<script setup lang="ts">
/**
 * 人物分页（同名 .md，docs/specs/canon/author-ui.md 输出 49、51、52），也是组织、地点、物品、物种的资料卡（输出 59，`shape`）：把
 * `context` 折成 `CharacterCard` 的属性，把它的事件翻成就地改、看来历、加一项这些写入。人物的立绘读自同一条目上的形象模块
 * （`context.other`）；别的模块的图是本模块的一个字段，原地改。
 */
import {computed, inject, onBeforeUnmount, shallowRef, watch} from "vue";

import type {FieldDraft} from "@notnotype/nb-canon";
import {AlertDialog, Button, Input, Popover} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import {LOOK_COMPONENT} from "../../../shared/components";
import type {ComponentViewContext} from "../../component-views";
import {LOOK_PICK_KEY} from "../../look-handoff";
import {fieldRows} from "../../rows";
import {useCanonText} from "../../text";
import CharacterCard from "./CharacterCard.vue";
import {portraitImage} from "./character-card";
import type {CardFact, CardOwnImage, CardPassage, CardPortrait} from "./character-card";
import {FACT_SHAPES, type FactsShape} from "./facts-shapes";

const props = defineProps<{context: ComponentViewContext; shape?: FactsShape}>();

const text = useCanonText();
const port = useText();
const context = props.context;

/**
 * 固定字段怎么排（`facts-shapes.ts`）：短资料一行一项，下面是“现在”那一项。画在别处的（默认版式里的成段文字、别的视图标签画的列表）
 * 仍算卡片自己的项，不进自己加的各项与下面的通用字段表。本模块的图那个字段同样不进短资料。
 */
const shape: FactsShape = props.shape ?? FACT_SHAPES.person;
const SHORT = shape.short;
const CONDITION = shape.condition;
const imageField = shape.image.from === "field" ? shape.image.field : null;
const FIXED = new Set([...SHORT, CONDITION, ...shape.elsewhere, ...(imageField === null ? [] : [imageField])]);

const rows = computed(() => new Map(fieldRows(context.namespace, context.fields, context.declarations, context.place, text, context.refNames).map((row) => [row.path.slice(context.namespace.length + 1), row])));
const declarationOf = (id: string) => context.declarations.find((item) => item.id === id);
const shownText = (id: string): string | null => {
    const row = rows.value.get(id);
    return row === undefined || row.unknown ? null : row.display;
};
const markOf = (id: string): {mark?: string} => {
    const mark = rows.value.get(id)?.mark;
    return mark === null || mark === undefined ? {} : {mark};
};

const facts = computed<CardFact[]>(() => {
    // 自己加的各项排在固定的后面，按声明的顺序；列表画不成一行，在下面的通用字段表里（`others`）。
    const own = context.declarations.filter((item) => !FIXED.has(item.id) && item.kind !== "list").map((item) => item.id);
    return [...SHORT.filter((id) => declarationOf(id) !== undefined), ...own].map((id) => ({
        id,
        label: declarationOf(id)?.label ?? id,
        text: shownText(id),
        ...(declarationOf(id)?.kind === "ref" ? {link: true} : {}),
        ...markOf(id),
        ...(FIXED.has(id) ? {} : {own: true}),
    }));
});
/** 自己加的、卡片画不了的项（列表；作者界面只加文字，Agent 可以加别的种类）：嵌一节通用字段表，不让它从这一页消失。 */
const others = computed(() => context.declarations.filter((item) => !FIXED.has(item.id) && item.kind === "list").map((item) => item.id));
const passageOf = (id: string, hint: string): CardPassage => ({id, label: declarationOf(id)?.label ?? id, text: shownText(id), hint, ...markOf(id)});
// 空着时的提示读字段声明的 `hint`（组织的现状、物品的状态各有各的）；人物的“现在的状态”没写，用原来那句。
const condition = computed(() => {
    const declaration = declarationOf(CONDITION);
    return declaration === undefined ? null : passageOf(CONDITION, declaration.hint ?? port.t(text("character.hint.condition")));
});

/** 本模块的图（输出 59）。 */
const ownImage = computed<CardOwnImage | null>(() => {
    if (imageField === null) return null;
    const declaration = declarationOf(imageField);
    if (declaration === undefined) return null;
    const image = portraitImage(context.fields[imageField]?.value);
    return image === null ? {status: "empty", field: imageField, label: declaration.label} : {status: "image", field: imageField, label: declaration.label, ...image, ...markOf(imageField)};
});

/** 立绘那一格（输出 49）：按形象模块的五种情况；宿主不给 `other` 时、不是人物时这一格空着。 */
const portrait = computed<CardPortrait>(() => {
    if (shape.image.from !== "look") return {status: "unavailable"};
    const other = context.other?.(LOOK_COMPONENT) ?? {status: "unavailable" as const};
    if (other.status === "present") {
        const image = portraitImage(other.peer.fields["立绘"]?.value);
        return image === null ? {status: "no-image"} : {status: "image", ...image};
    }
    return other.status === "later" ? {status: "later", from: other.from} : {status: other.status};
});
const editReason = computed(() => (context.blocked === null ? "" : port.t(context.blocked)));

/* ---------- 就地改与细节 ---------- */

const edit = (id: string): void => context.edit(id, {inline: true});
/** 看来历的浮层贴着点的那个“第 N 章改过”；现在的状态的细节展开在它下面，不用浮层。 */
const detailAnchor = shallowRef<HTMLElement | null>(null);
const originsOpen = computed(() => context.detail !== undefined && context.detail !== null && context.detail !== CONDITION && detailAnchor.value !== null);
const showOrigins = (id: string, anchor: HTMLElement): void => {
    detailAnchor.value = anchor;
    context.showDetail?.(id);
};
const toggleCondition = (): void => context.showDetail?.(context.detail === CONDITION ? null : CONDITION);
// 细节里点了“改起点”：编辑浮层锚在现在的状态这一行下面，细节收起来，不与浮层叠在一起。
watch(() => context.editing, (editing) => {
    if (editing === CONDITION && context.detail === CONDITION) context.showDetail?.(null);
});

/**
 * 立绘那一格（输出 49）：有图时切到形象分页；没有图时一次到位——没有形象就先加上（恢复），再切到形象分页并打开立绘的选图
 * （经 `LOOK_PICK_KEY` 交给形象分页）。加上在途时不可用，被拒的原因写在立绘下面、留在人物分页。
 */
const lookPick = inject(LOOK_PICK_KEY, null);
const portraitBusy = shallowRef(false);
const portraitError = shallowRef("");
let alive = true;
onBeforeUnmount(() => {
    alive = false;
});
const onPortrait = async (): Promise<void> => {
    const status = portrait.value.status;
    if (status === "image") context.showTab?.(LOOK_COMPONENT);
    else if (status === "no-image") {
        if (lookPick !== null) lookPick.value = true;
        context.showTab?.(LOOK_COMPONENT);
    } else if ((status === "absent" || status === "removed") && !portraitBusy.value) {
        const pending = context.addComponent?.(LOOK_COMPONENT);
        if (pending === undefined) return;
        portraitBusy.value = true;
        portraitError.value = "";
        const result = await pending;
        // 写入在途时作者已经切走（这一页卸载了）：组照样加上，不再把人拉到形象分页。
        if (!alive) return;
        portraitBusy.value = false;
        if (!result.ok) {
            portraitError.value = port.t(result.reason);
            return;
        }
        if (lookPick !== null) lookPick.value = true;
        context.showTab?.(LOOK_COMPONENT);
    }
};

/* ---------- 添加一项资料、改名、去掉（输出 52） ---------- */

const addOpen = shallowRef(false);
const adding = shallowRef(false);
const addError = shallowRef("");
const card = shallowRef<{clearOwn(): void} | null>(null);
watch(addOpen, () => {
    addError.value = "";
});
const presets = computed(() => (context.presets ?? []).filter((preset) => !context.declarations.some((item) => item.id === preset.id || item.label === preset.label) && !(context.removedFields ?? []).some((item) => item.id === preset.id)).map((preset) => ({id: preset.id, label: preset.label})));
const run = async (write: () => Promise<{readonly ok: boolean; readonly reason?: unknown}> | undefined): Promise<boolean> => {
    const pending = write();
    if (pending === undefined) return false;
    adding.value = true;
    const result = await pending;
    adding.value = false;
    if (!result.ok) addError.value = port.t(result.reason as never);
    return result.ok;
};
const addField = async (field: FieldDraft): Promise<void> => {
    if (await run(() => context.fieldAdd?.(field))) {
        card.value?.clearOwn();
        addOpen.value = false;
    }
};
const addPreset = (id: string): void => {
    // 列出来的预设已经滤掉了 id 在这个条目上占着的（`presets`），给的 id 照用。
    const preset = context.presets?.find((item) => item.id === id);
    if (preset !== undefined) void addField(preset);
};
const restore = async (id: string): Promise<void> => {
    if (await run(() => context.fieldRestore?.(id))) addOpen.value = false;
};

const renaming = shallowRef<{id: string; label: string; anchor: HTMLElement} | null>(null);
const newName = shallowRef("");
const removing = shallowRef<{id: string; label: string} | null>(null);
/** 去掉的确认框开着没有：目标等收起的动画结束（`closed`）才清，标题在动画里不先变空。 */
const removeOpen = shallowRef(false);
const root = shallowRef<HTMLElement | null>(null);
/** 改名浮层的进行中与被拒的原因；去掉的进行中与原因由确认框的 `run` 管。 */
const renameError = shallowRef("");
const busy = shallowRef(false);
/** 改名的确认按钮与输入框回车用同一个判据。 */
const canRename = computed(() => !busy.value && renaming.value !== null && newName.value.trim() !== "" && newName.value.trim() !== renaming.value.label);
const submitRename = async (): Promise<void> => {
    const target = renaming.value;
    if (!canRename.value || target === null) return;
    const pending = context.fieldRename?.(target.id, newName.value.trim());
    if (pending === undefined) return;
    busy.value = true;
    const result = await pending;
    busy.value = false;
    if (result.ok) renaming.value = null;
    else renameError.value = port.t(result.reason as never);
};
/** 改名浮层贴在这一项行尾的“更多”上（菜单选完关了，按钮还在）。 */
const openRename = (id: string): void => {
    const anchor = root.value?.querySelector<HTMLElement>(`[data-more="${id.replace(/["\\]/g, "\\$&")}"]`) ?? null;
    if (anchor === null) return;
    renaming.value = {id, label: declarationOf(id)?.label ?? id, anchor};
    newName.value = renaming.value.label;
    renameError.value = "";
};
const openRemove = (id: string): void => {
    removing.value = {id, label: declarationOf(id)?.label ?? id};
    removeOpen.value = true;
};
/** 确认框的 `run`：成功 resolve `null` 关掉，被拒就把原因写在框里。 */
const runRemove = async (): Promise<string | null> => {
    const target = removing.value;
    const pending = target === null ? undefined : context.fieldRemove?.(target.id);
    if (pending === undefined) return null;
    const result = await pending;
    return result.ok ? null : port.t(result.reason as never);
};
</script>

<template>
    <div ref="root" class="min-w-0" :data-character-view="shape.image.from === 'look' ? '' : undefined" :data-facts-view="context.namespace">
        <CharacterCard
            ref="card"
            :facts="facts"
            :condition="condition"
            :portrait="portrait"
            :image="ownImage"
            :image-shape="shape.image.from === 'field' ? shape.image.shape : 'square'"
            :variant="shape.image.from === 'look' ? 'person' : 'facts'"
            :edit-reason="editReason"
            :namespace="context.namespace"
            :condition-open="context.detail === CONDITION"
            :can-add="context.fieldAdd !== undefined"
            :presets="presets"
            :removed="context.removedFields ?? []"
            :add-error="addError"
            :adding="adding"
            :add-open="addOpen"
            :portrait-busy="portraitBusy"
            :portrait-error="portraitError"
            @update:add-open="(value: boolean) => (addOpen = value)"
            @edit="edit"
            @origins="showOrigins"
            @toggle-condition="toggleCondition"
            @portrait="onPortrait"
            @add-preset="addPreset"
            @restore="restore"
            @add-own="(label: string) => addField({label, kind: 'text'})"
            @rename="openRename"
            @remove="openRemove"
        >
            <template #editor="{id, anchor}">
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" :path="id" :anchor="anchor" />
            </template>
            <template #passage-editor="{id, anchor}">
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" :path="id" layout="block" :anchor="anchor" />
            </template>
            <template #condition-detail="{id}">
                <component :is="context.FieldDetail" v-if="context.FieldDetail !== undefined" :path="id" />
            </template>
        </CharacterCard>
        <component :is="context.FieldTable" v-if="others.length > 0" class="mt-6" :fields="others" />
        <Popover :open="originsOpen" :anchor="detailAnchor" side="bottom" align="start" content-class="w-[34rem] max-w-[calc(100vw-32px)] select-text" @update:open="(open: boolean) => { if (!open) context.showDetail?.(null); }">
            <component :is="context.FieldDetail" v-if="originsOpen && context.FieldDetail !== undefined" :path="context.detail!" />
        </Popover>
        <Popover :open="renaming !== null" :anchor="renaming?.anchor ?? null" side="bottom" align="end" content-class="w-[16rem]" :label="text('card.renameTitle', {label: renaming?.label ?? ''})" @update:open="(open: boolean) => { if (!open && !busy) renaming = null; }">
            <form class="flex flex-col gap-2" @submit.prevent="submitRename">
                <Input v-model="newName" size="sm" :aria-label="text('card.newName')" autofocus />
                <p v-if="renameError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ renameError }}</p>
                <Button type="submit" variant="primary" size="sm" :disabled="!canRename">{{ text("card.rename") }}</Button>
            </form>
        </Popover>
        <AlertDialog
            :open="removeOpen"
            :title="text('card.removeTitle', {label: removing?.label ?? ''})"
            :description="text('card.removeDescription')"
            :confirm-label="text('card.remove')"
            :cancel-label="text('edit.cancel')"
            :run="runRemove"
            @update:open="(open: boolean) => (removeOpen = open)"
            @closed="removing = null"
        />
    </div>
</template>
