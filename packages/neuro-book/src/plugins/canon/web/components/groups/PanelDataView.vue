<script setup lang="ts">
/**
 * canon 给数值（`nbook.canon.panel`）交的数据分页界面（docs/specs/canon/author-ui.md 输出 14）：经 `context` 读字段，选中的值卡记在
 * `context.state.selected`、流水看本体还是上限记在 `context.state.ledgerOn`（记着是哪张卡切的），流水就是来历，经 `context.origins` 按页读。打开分页时
 * 选中第一张。成对的数值合成一张卡（`panel-cards.ts`）；“添加数值”经 `context.fieldAdd` 一次加上本体与它的上限。
 */
import {computed, shallowRef} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {ComponentViewContext} from "../../component-views";
import {useOriginPagesMap} from "../../origin-pages";
import {capChoices, ownDrafts, panelCards, panelPresets, presetDrafts, type OwnCap} from "../../panel-cards";
import {fieldRows, originRows, valueText} from "../../rows";
import {useCanonText} from "../../text";
import PanelAdd from "./PanelAdd.vue";
import PanelView from "./PanelView.vue";
import RecordForm from "../editing/RecordForm.vue";

const props = defineProps<{context: ComponentViewContext}>();

const text = useCanonText();
const context = props.context;
const prefix = `${context.namespace}.`;

const rows = computed(() => fieldRows(context.namespace, context.fields, context.declarations, context.place, text, context.refNames));
const cards = computed(() => panelCards(context.namespace, rows.value, context.declarations, context.fields, (value, declaration) => valueText(value, declaration, text)));
/** 合进某张卡的上限字段：宿主把选中写成它（累出来的数要展开来历）时，选中那张卡、流水看上限。 */
const holderOf = (path: unknown) => (typeof path === "string" && !cards.value.some((card) => card.path === path) ? cards.value.find((card) => card.cap?.path === path) : undefined);
const selected = computed(() => {
    const chosen = context.state.selected;
    if (typeof chosen === "string" && cards.value.some((card) => card.path === chosen)) return chosen;
    return holderOf(chosen)?.path ?? cards.value[0]?.path;
});
/**
 * 流水看本体还是上限：切换记在它切的那张卡上（`{for, on}`），换了选中的卡（点别的卡、加了新的、选中的那张没了退回第一张）就回到本体。
 */
const ledgerOn = computed<"value" | "max">(() => {
    if (holderOf(context.state.selected) !== undefined) return "max";
    const chosen = context.state.ledgerOn as {readonly for?: unknown; readonly on?: unknown} | undefined;
    // 先判有没有切过：一个数值都没有时 `selected` 也是 undefined，只比 `for` 会把“没切过”当成对上了。
    return chosen !== undefined && chosen.for === selected.value && chosen.on === "max" ? "max" : "value";
});
/** 点一张卡：流水回到本体（再点回切过上限的那张也是）。 */
const selectCard = (path: string): void => {
    context.state.selected = path;
    context.state.ledgerOn = undefined;
};
const switchLedger = (on: "value" | "max"): void => {
    // 选中写的是上限字段时先落到它所在的卡上，切换才对得上那张卡。
    context.state.selected = selected.value;
    context.state.ledgerOn = {for: selected.value, on};
};
const ledgerPath = computed(() => {
    const card = cards.value.find((item) => item.path === selected.value);
    return ledgerOn.value === "max" && typeof card?.cap?.path === "string" ? card.cap.path : selected.value;
});
// 版本、位置、模式任一变了都重读（流水按位置算）。
const stamp = (): string => `${String(context.version)}|${JSON.stringify(context.position)}|${context.mode}`;
const pages = useOriginPagesMap(() => (ledgerPath.value === undefined ? [] : [ledgerPath.value]), (path) => (cursor) => context.origins(path.slice(prefix.length), cursor), stamp);
const ledger = computed(() => (ledgerPath.value === undefined ? undefined : pages.value.get(ledgerPath.value)?.state.value));
const declaration = computed(() => context.declarations.find((item) => `${prefix}${item.id}` === ledgerPath.value));

const port = useText();
const editReason = computed(() => (context.blocked === null ? "" : port.t(context.blocked)));

/* 记一笔（输出 17）：填了一半的输入在分页状态里，切走再回来还在；原因与保存中随组件。 */
interface RecordDraft {
    delta: string;
    text: string;
}
const draft = computed<RecordDraft>(() => {
    const given = context.state.record as RecordDraft | undefined;
    return given ?? {delta: "", text: ""};
});
const setDraft = (patch: Partial<RecordDraft>): void => {
    context.state.record = {...draft.value, ...patch};
};
// 按计划、写不了的原因在 `blocked` 里；初值上不能记（记一笔落在所选位置，输出 17）。
const recordReason = computed(() => (editReason.value !== "" ? editReason.value : context.position.kind === "initial" ? text("blocked.initial") : ""));
const recordError = shallowRef("");
const saving = shallowRef(false);
const submit = async (): Promise<void> => {
    const path = ledgerPath.value;
    if (path === undefined || saving.value) return;
    saving.value = true;
    const delta = Number(draft.value.delta.trim().replace(/,/gu, ""));
    const result = await context.record(path.slice(prefix.length), {text: draft.value.text.trim(), ...(declaration.value?.precision === "semantic" ? {} : {delta})});
    saving.value = false;
    if (result.ok) {
        context.state.record = {delta: "", text: ""};
        recordError.value = "";
    } else recordError.value = port.t(result.reason);
};

/* 添加数值（输出 14）：只在类型允许实例字段、宿主给了写入入口时有。 */
const canAdd = computed(() => context.fieldAdd !== undefined);
const removed = computed(() => context.removedFields ?? []);
const presets = computed(() => panelPresets(context.presets ?? [], context.declarations, removed.value));
const addOpen = shallowRef(false);
const adding = shallowRef(false);
const addError = shallowRef("");
const added = async (write: Promise<{readonly ok: true} | {readonly ok: false; readonly reason: Parameters<typeof port.t>[0]}> | undefined, select: string | undefined): Promise<void> => {
    if (write === undefined) return;
    adding.value = true;
    addError.value = "";
    const result = await write;
    adding.value = false;
    if (!result.ok) {
        addError.value = port.t(result.reason);
        return;
    }
    addOpen.value = false;
    // 选中刚加的那张（读到新版本以后才在卡里；在之前 `selected` 照旧退回第一张）。
    if (select !== undefined) context.state.selected = `${prefix}${select}`;
};
const addPreset = (id: string): void => {
    const item = presets.value.find((preset) => preset.id === id);
    if (item === undefined) return;
    void added(context.fieldAdd?.(presetDrafts(context.presets ?? [], id, item.withCap)), id);
};
const addOwn = (input: {label: string; unit: string; cap: OwnCap}): void => {
    const drafts = ownDrafts({...input, capLabel: text("panel.capOf", {label: input.label})}, context.declarations, removed.value);
    void added(context.fieldAdd?.(drafts), undefined);
};
const restore = (id: string): void => void added(context.fieldRestore?.(id), id);
const setOpen = (open: boolean): void => {
    addOpen.value = open;
    if (!open) addError.value = "";
};
</script>

<template>
    <PanelView
        :cards="cards"
        :selected="selected"
        :ledger-on="ledgerOn"
        :ledger="ledger === undefined ? [] : originRows(ledger, declaration, context.place, text, context.refNames)"
        :ledger-remaining="ledger?.remaining ?? 0"
        :ledger-loading="ledger?.loading ?? true"
        :ledger-failed="ledger?.failed ?? false"
        :ledger-reason="ledger?.reason ?? ''"
        @select="selectCard"
        @update:ledger-on="switchLedger"
        @more="ledgerPath !== undefined && pages.get(ledgerPath)?.more()"
        @retry="ledgerPath !== undefined && pages.get(ledgerPath)?.retry()"
        editing
        :edit-reason="editReason"
        @change="(id: string) => context.open({kind: 'change', id})"
        @edit="(path: string) => context.edit(path.slice(prefix.length))"
    >
        <template v-if="canAdd" #add>
            <PanelAdd
                :presets="presets"
                :removed="removed"
                :caps="capChoices(context.declarations)"
                :open="addOpen"
                :adding="adding"
                :error="addError"
                :edit-reason="editReason"
                @update:open="setOpen"
                @add-preset="addPreset"
                @restore="restore"
                @add-own="addOwn"
            />
        </template>
        <template #record>
            <RecordForm
                :semantic="declaration?.precision === 'semantic'"
                :delta="draft.delta"
                :text="draft.text"
                :blocked-reason="recordReason"
                :error="recordError"
                :saving="saving"
                @update:delta="(value: string) => setDraft({delta: value})"
                @update:text="(value: string) => setDraft({text: value})"
                @submit="submit()"
            />
        </template>
    </PanelView>
</template>
