<script setup lang="ts">
/** 设置窗口“服务商与模型”页里的“对话太长时”（同名 .md）：三种写法选一种，要带数的在右边填，单位跟着换。 */
import type {CompactionSetting} from "@notnotype/nb-models/config";
import {SchemaField} from "@notnotype/nb-form/vue";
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

function onModeKeydown(event: KeyboardEvent, index: number, disabled: boolean, write: (next: CompactionSetting) => void): void {
    if (disabled) return;
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % MODES.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + MODES.length) % MODES.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = MODES.length - 1;
    if (next < 0) return;
    event.preventDefault();
    write(STARTING[MODES[next]!]);
    const group = (event.currentTarget as HTMLElement | null)?.closest("[data-compaction-mode]");
    group?.querySelectorAll<HTMLButtonElement>("[role='radio']")[next]?.focus();
}
</script>

<template>
    <SettingsGroup data-compaction-settings>
        <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="compaction">
            <div class="compaction">
                <div
                    class="compaction__modes"
                    role="radiogroup"
                    :aria-label="row.label"
                    :aria-describedby="row.describedby"
                    data-compaction-mode
                >
                    <button
                        v-for="(option, index) in options"
                        :key="option.value"
                        type="button"
                        role="radio"
                        class="compaction__option nb-ui-focus-ring"
                        :class="{'compaction__option--active': row.value.mode === option.value}"
                        :aria-checked="row.value.mode === option.value ? 'true' : 'false'"
                        :tabindex="row.value.mode === option.value ? 0 : -1"
                        :disabled="row.disabled"
                        :data-label="option.label"
                        @click="row.write(STARTING[option.value as Mode])"
                        @keydown="onModeKeydown($event, index, row.disabled, row.write)"
                    >{{ option.label }}</button>
                </div>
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

/* 表单里定一个值（A 套浮纸小块）：无底槽，一个个分开的小块，未选轻退暖底，选中浮起亮白卡片与细强调描边。 */
.compaction__modes {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 2px;
}

.compaction__option {
    display: inline-grid;
    height: var(--control-h-sm);
    align-content: center;
    justify-items: center;
    padding: 0 11px;
    border: 0;
    border-radius: 8px;
    background: var(--bg-sidebar);
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--divider) 78%, transparent);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

/* 按粗体预先占宽：切换选中时字重变粗不改变自身与旁边每一项的左边位置与宽度。 */
.compaction__option::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
    user-select: none;
}

.compaction__option:hover:not(:disabled):not(.compaction__option--active) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.compaction__option--active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 0 0 var(--border-w) color-mix(in srgb, var(--accent-main) 38%, transparent), 0 2px 6px color-mix(in srgb, var(--shadow-color) 11%, transparent);
}

.compaction__option:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
</style>
