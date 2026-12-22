<script setup lang="ts" generic="T">
/**
 * 页面里的一项设置（同名 .md）：`SettingsRow` 加控件与写入。不给默认插槽时按声明选控件（同设置窗口的通用列表）；给了就由页面画
 * 控件、调 `write`。写入落在当前范围那一层，结算之前显示这次的值，没写成时回到实际值、由窗口发通知。
 */
import {SchemaField} from "@notnotype/nb-form/vue";
import type {FieldState, FormOptionSources} from "@notnotype/nb-form/vue";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {SettingDefinition, SettingsService} from "nbook/shared/settings";

import type {SettingsRowReason} from "./row-state";
import {settingForm} from "./setting-form";
import {settingWriter} from "./setting-write";
import type {SettingWriteContext} from "./setting-write";
import SettingsRow from "./SettingsRow.vue";

defineOptions({name: "SettingsFieldRow"});

const props = withDefaults(defineProps<{
    /** 设置窗口给页面的上下文里用到的几样（`SettingsPageContext` 满足它）。 */
    context: SettingWriteContext & {
        readonly projectTitle: Readonly<Ref<string | null>>;
        readonly options: FormOptionSources;
    };
    settings: SettingsService;
    setting: SettingDefinition<T>;
    variant?: "row" | "heading" | "cell";
    /** 宽排法；缺省按声明选出的控件定，页面自己画控件时缺省不宽。 */
    wide?: boolean;
    /** 这一项此刻不起作用的原因（例如它跟着的总开关关着）：控件停用，原因收在标题后的图标里，存着的值不动。 */
    inactive?: string | null;
}>(), {variant: "row", wide: undefined, inactive: null});

const slots = defineSlots<{
    /** 页面自己画的控件：各参数同 `SettingsRow` 的默认插槽，`write` 写当前范围那一层，交回写成了没有（没写成时已经通知过）。 */
    default?(props: {value: T; disabled: boolean; id: string; label: string; labelId: string; describedby: string | undefined; write: (value: T) => Promise<boolean>}): unknown;
    below?(props: {value: unknown}): unknown;
    aside?(): unknown;
}>();

const port = useText();
const definition = computed(() => props.setting as SettingDefinition<unknown>);
/** 登记时补全过的声明；这个实例没有接受这一项时没有，行照样画、没有控件。 */
const accepted = computed(() => props.settings.declaration(definition.value));
const form = computed(() => (accepted.value === null ? null : settingForm(accepted.value, port.locale.value, port)));
const isWide = computed(() => props.wide ?? (slots.default === undefined && form.value?.wide === true));

/** 在途的值；连着改几次时只有最后一次的结算能清掉它。 */
const pending = shallowRef(null) as ShallowRef<{readonly value: T} | null>;
watch(() => props.context.layer.value, () => {
    pending.value = null;
});

const writer = computed(() => settingWriter(props.context, props.settings, port));

async function write(value: T): Promise<boolean> {
    const mine = {value};
    pending.value = mine;
    const saved = await writer.value.write(props.setting, value);
    if (pending.value === mine) pending.value = null;
    return saved;
}

const shown = (value: unknown): T => (pending.value === null ? value as T : pending.value.value);

/** 字段的警告与状态收进标题后的图标；字段自己已经念过。 */
const field = shallowRef<FieldState | null>(null);
const reasons = computed((): SettingsRowReason[] => [
    ...(props.inactive === null ? [] : [{tone: "muted" as const, text: props.inactive}]),
    ...(field.value?.warnings ?? []).map((text) => ({tone: "warning" as const, text, announced: true})),
    ...(field.value?.status == null ? [] : [{tone: "muted" as const, text: field.value.status, announced: true}]),
]);
</script>

<template>
    <SettingsRow
        :settings="settings"
        :setting="definition"
        :layer="context.layer.value"
        :project-title="context.projectTitle.value"
        :variant="variant"
        :wide="isWide"
        :reasons="reasons"
        @write-failed="(failure) => writer.failed(definition, failure)"
    >
        <template #default="row">
            <slot
                v-if="$slots.default !== undefined"
                :value="shown(row.value)"
                :disabled="row.disabled || inactive !== null"
                :id="row.id"
                :label="row.label"
                :label-id="row.labelId"
                :describedby="row.describedby"
                :write="write"
            />
            <div v-else-if="form !== null" class="settings-field-row__control" :data-settings-width="isWide ? undefined : form.width">
                <SchemaField
                    :id="row.id"
                    :schema="setting.declaration.schema"
                    :hints="form.hints"
                    :options="context.options"
                    :model-value="shown(row.value)"
                    :disabled="row.disabled || inactive !== null"
                    :labelledby="row.labelId"
                    :describedby="row.describedby"
                    bare
                    commit="change"
                    @update:model-value="(value: unknown) => write(value as T)"
                    @field-state="(state: FieldState) => (field = state)"
                />
            </div>
        </template>
        <template v-if="$slots.below !== undefined" #below="{value}"><slot name="below" :value="value" /></template>
        <template v-if="$slots.aside !== undefined" #aside><slot name="aside" /></template>
    </SettingsRow>
</template>

<style scoped>
/* 宽度档位同设置窗口的通用列表（`SettingsListSection`），两边的控件列对得齐。 */
.settings-field-row__control {
    min-width: 0;
    max-width: 100%;
}

.settings-field-row__control[data-settings-width="narrow"] {
    min-width: min(120px, 100%);
}

.settings-field-row__control[data-settings-width="medium"] {
    width: 220px;
}

.settings-field-row__control[data-settings-width="wide"] {
    width: clamp(200px, calc(100cqi - var(--settings-row-text-min) - var(--settings-row-gap-x)), 320px);
}
</style>
