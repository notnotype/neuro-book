<script setup lang="ts">
/** 设置窗口“服务商与模型”页里的“对话太长时”（同名 .md）：三种写法选一种，要带数的在右边填，单位跟着换。 */
import type {CompactionSetting} from "@notnotype/nb-models/config";
import {SchemaField} from "@notnotype/nb-form/vue";
import {SegmentedControl} from "@notnotype/nb-ui/components";
import {Type} from "typebox";
import {computed} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {modelsSettings} from "../../shared/settings";
import {useModelsText} from "../text";

defineOptions({name: "CompactionPage"});

defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const text = useModelsText();
const {compaction} = modelsSettings.settings;

type Mode = CompactionSetting["mode"];
const MODES = ["reserve", "percent", "tokens"] as const satisfies readonly Mode[];
const options = computed(() => MODES.map((value) => ({value, label: text(`compaction.${value}`)})));

/** 换写法时先给一个能用的数：后两种的数是必填的，空着写不进去。 */
const STARTING: Readonly<Record<Mode, CompactionSetting>> = {
    reserve: {mode: "reserve"},
    percent: {mode: "percent", value: 80},
    tokens: {mode: "tokens", value: 96_000},
};

/** 数的范围同 `CompactionSettingSchema` 的各个分支；“留出余量”的数可以清空，清空就是按模型自己的窗口算。 */
const AMOUNT = {
    reserve: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    percent: Type.Integer({minimum: 1, maximum: 100}),
    tokens: Type.Integer({minimum: 1}),
} as const;

const withAmount = (mode: Mode, value: unknown): CompactionSetting => (typeof value === "number" ? {mode, value} : STARTING[mode]);
</script>

<template>
    <SettingsGroup data-compaction-settings>
        <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="compaction">
            <div class="compaction">
                <SegmentedControl
                    :model-value="row.value.mode"
                    :options="options"
                    size="sm"
                    :disabled="row.disabled"
                    :aria-label="row.label"
                    :describedby="row.describedby"
                    data-compaction-mode
                    @update:model-value="(mode) => row.write(STARTING[mode as Mode])"
                />
                <!-- “留出余量”平时不用填数；设置文件里写了窗口大小的才显示它。 -->
                <SchemaField
                    v-if="row.value.value !== undefined"
                    :key="row.value.mode"
                    :schema="AMOUNT[row.value.mode]"
                    :hints="{unit: text(`compaction.unit.${row.value.mode}`)}"
                    :model-value="row.value.value"
                    :disabled="row.disabled"
                    :labelledby="row.labelId"
                    :describedby="row.describedby"
                    bare
                    commit="change"
                    data-compaction-value
                    @update:model-value="(value: unknown) => row.write(withAmount(row.value.mode, value))"
                />
            </div>
        </SettingsFieldRow>
    </SettingsGroup>
</template>

<style scoped>
.compaction {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-4);
}
</style>
