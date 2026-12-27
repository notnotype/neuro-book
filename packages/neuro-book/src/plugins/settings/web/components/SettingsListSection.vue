<script setup lang="ts">
/**
 * list 分区的内容（同名 .md）：按分组列出配置项，每项一个 SettingsRow，里面放 nb-form 的 `SchemaField`（`bare`，名字与
 * 说明来自行），写入经窗口模型。控件、草稿与提交时机由表单定（docs/specs/settings/settings-window.md 输出 9、14）。
 *
 * 行里显示的值按先后取：留在行里没写的值、写入中的值、层里的实际值。状态原因收在行标题后面的图标里（`SettingsRow`
 * 的 `reasons`）：没写的原因（结构字段的值还不合格、数字框里写的不是数）由这里算，字段自己的警告与状态（选项源不可用）
 * 取自 `SchemaField` 的 `field-state`。单个字段没有问题汇总，不写出来用户只看到一个标红的框。
 */
import {toPointer} from "@notnotype/nb-form";
import type {FormIssue} from "@notnotype/nb-form";
import {describeIssues, SchemaField, useFormText} from "@notnotype/nb-form/vue";
import type {DraftState, FieldState} from "@notnotype/nb-form/vue";
import {computed, reactive, watch} from "vue";

import {settingsRowState} from "nbook/ui/settings/row-state";
import type {SettingsRowReason} from "nbook/ui/settings/row-state";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {settingErrors, settingForm} from "nbook/ui/settings/setting-form";
import {useSettingsText} from "../text";
import type {SettingsListGroup, SettingsListView, SettingsWindow} from "../settings-window";
import type {WindowSetting} from "../window-source";

defineOptions({name: "SettingsListSection"});

const props = defineProps<{
    window: SettingsWindow;
    view: SettingsListView;
}>();

const text = useSettingsText();
/** 表单的文字（字段名、问题的写法）经同一个注入的端口取，宿主登记了 nb-form 的目录。 */
const formText = useFormText();

const locale = props.window.locale;

const formOf = (setting: WindowSetting) => settingForm(setting.definition.declaration, locale.value, props.window.text);

/**
 * 结构字段还不合格的值：留在行里、不写。`base` 是留下时层里的值（JSON 文本）：层里的值变了（恢复默认、别处改了）就
 * 作废，行回到实际值。切换标签、换分区时全部丢掉。
 */
const held = reactive(new Map<string, {readonly value: unknown; readonly base: string; readonly errors: ReadonlyArray<FormIssue>}>());
/** 解析不了的草稿（数字框里的 `abc`、写坏的 JSON），键是“配置键 + 字段路径”。 */
const unparseable = reactive(new Map<string, {readonly key: string; readonly issues: ReadonlyArray<FormIssue>}>());
/** 字段交出的警告与状态（`field-state`），键是配置键。 */
const fieldStates = reactive(new Map<string, FieldState>());
watch([() => props.window.layer.value, () => props.view.id], () => {
    held.clear();
    unparseable.clear();
    fieldStates.clear();
});

const json = (value: unknown): string => JSON.stringify(value) ?? "";

function heldOf(setting: WindowSetting, actual: unknown) {
    const entry = held.get(setting.definition.key);
    return entry !== undefined && entry.base === json(actual) ? entry : undefined;
}

async function write(setting: WindowSetting, value: unknown, actual: unknown): Promise<void> {
    const key = setting.definition.key;
    const form = formOf(setting);
    if (form.staged) {
        const errors = settingErrors(form, value);
        if (errors.length > 0) {
            held.set(key, {value, base: json(actual), errors});
            return;
        }
        // 改回了层里原来的值（例如删掉刚加的空项）：不用写，写了反倒把沿用的缺省值记成这一层改过。
        if (held.delete(key) && json(value) === json(actual)) return;
    }
    // 写入失败时不用通知表单：`commit: "change"` 的草稿在发出时已经丢掉，控件显示的就是传回来的实际值。
    await props.window.write(setting, value);
}

function shown(setting: WindowSetting, actual: unknown): unknown {
    const kept = heldOf(setting, actual);
    if (kept !== undefined) return kept.value;
    const pending = props.window.pending(setting.definition.key);
    return pending === undefined ? actual : pending.value;
}

function onDraft(setting: WindowSetting, state: DraftState): void {
    const id = `${setting.definition.key}\n${toPointer(state.path)}`;
    if (state.state === "unparseable" && state.issues.length > 0) unparseable.set(id, {key: setting.definition.key, issues: state.issues});
    else unparseable.delete(id);
}

/** 这一层此刻显示的值（层里的实际值，没写的取下一层）：同 `SettingsRow` 交给插槽的 `value`。 */
function actualValue(setting: WindowSetting): unknown {
    const state = settingsRowState(props.window.editing.inspect(setting.definition), setting.definition.declaration.layers, props.window.layer.value);
    return state.kind === "inherit" ? state.inherited : state.kind === "not-allowed" ? undefined : state.value;
}

/** 这一项为什么没写（不带“未保存”的说法）；都写了时为 null。只取第一条，多的看控件上的标记。 */
function notSavedReason(setting: WindowSetting, actual: unknown): string | null {
    const kept = heldOf(setting, actual);
    const value = kept?.value ?? actual;
    const issues = kept?.errors ?? [...unparseable.values()].filter((entry) => entry.key === setting.definition.key).flatMap((entry) => entry.issues);
    const [first] = describeIssues(setting.definition.declaration.schema, value, issues, formText, formOf(setting).hints);
    return first ?? null;
}

/**
 * 行标题后面图标的原因，按出错、警告、状态排：没写的原因取自这里，其余取自字段的 `field-state`。字段的警告与状态
 * `bare` 的 `SchemaField` 已经挂在控件的 `aria-describedby` 上，标成 `announced`，行不再念一遍。“未保存：…”由行念，
 * 字段自己已经念了同一个原因（例如数字框解析不了）时也标 `announced`，免得读屏把同一句念两遍。
 */
function reasonsOf(setting: WindowSetting): ReadonlyArray<SettingsRowReason> {
    const reasons: SettingsRowReason[] = [];
    const state = fieldStates.get(setting.definition.key);
    const unsaved = notSavedReason(setting, actualValue(setting));
    if (unsaved !== null) reasons.push({tone: "error", text: text("list.notSaved", {reason: unsaved}), announced: state?.error === unsaved});
    for (const warning of state?.warnings ?? []) reasons.push({tone: "warning", text: warning, announced: true});
    if (state?.status != null) reasons.push({tone: "muted", text: state.status, announced: true});
    return reasons;
}

/**
 * 一组里的设置都只有共用那一份时，“所有作品共用”在组标题右边写一次，行里不再各写一遍；整页都共用时页顶已经说了，这里也不写。
 */
function sharedGroup(group: SettingsListGroup): boolean {
    return props.window.layer.value === "project" && group.settings.every((setting) => !setting.definition.declaration.layers.includes("project"));
}
const wholePlaceShared = computed(() => props.window.current.value?.notice === "shared");
</script>

<template>
    <div class="settings-list-section" :data-settings-list="view.id" :data-settings-layer="window.layer.value">
        <SettingsGroup
            v-for="group in view.groups"
            :key="group.id ?? ''"
            :title="group.title ?? view.title"
            :data-settings-group="group.id ?? ''"
            :data-quiet="sharedGroup(group) ? '' : undefined"
        >
            <template v-if="sharedGroup(group) && !wholePlaceShared" #actions><span class="settings-list-section__shared">{{ text('window.sharedPart') }}</span></template>
            <SettingsRow
                v-for="setting in group.settings"
                :key="setting.definition.key"
                v-slot="row"
                :settings="window.editing"
                :setting="setting.definition"
                :layer="window.layer.value"
                :project-title="window.projectTitle.value"
                :wide="formOf(setting).wide"
                :reasons="reasonsOf(setting)"
                @write-failed="(failure) => window.rowFailed(setting, failure)"
            >
                <div class="settings-list-section__control" :data-settings-width="formOf(setting).wide ? undefined : formOf(setting).width">
                    <SchemaField
                        :id="row.id"
                        :schema="formOf(setting).schema"
                        :hints="formOf(setting).hints"
                        :options="window.options()"
                        :model-value="formOf(setting).shown(shown(setting, row.value))"
                        :unpinned="!Object.is(shown(setting, row.value), formOf(setting).shown(shown(setting, row.value)))"
                        :disabled="row.disabled"
                        :labelledby="row.labelId"
                        :describedby="row.describedby"
                        bare
                        commit="change"
                        @update:model-value="(value: unknown) => write(setting, value, row.value)"
                        @draft-state="(state: DraftState) => onDraft(setting, state)"
                        @field-state="(state: FieldState) => fieldStates.set(setting.definition.key, state)"
                    />
                </div>
            </SettingsRow>
        </SettingsGroup>
        <p v-if="view.groups.length === 0 && view.excluded.length === 0" class="settings-list-section__note" data-settings-empty>{{ text('model.emptySection') }}</p>
        <p v-if="view.excluded.length > 0" class="settings-list-section__note" data-settings-excluded>{{ text('list.excluded', {titles: view.excluded.join(text('list.separator'))}) }}</p>
    </div>
</template>

<style scoped>
.settings-list-section {
    --settings-line-ui: var(--leading-ui);

    min-width: 0;
}

/*
 * 行里的小字用整数像素的行高：`--leading-ui` 是倍数，乘上有的主题的字号（例如 macOS 的 11px × 1.35）是小数，一行行累下去，
 * 后面的控件都落在半像素上、描边发虚。`1em` 在用到这个变量的元素上才求值，所以各处按自己的字号取整。`round()` 不支持时
 * 退回倍数。
 */
@supports (line-height: round(nearest, 1.5px, 1px)) {
    .settings-list-section {
        --settings-line-ui: round(nearest, calc(1em * var(--leading-ui)), 1px);
    }
}

.settings-list-section__shared {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 整组共用时组标题已经写了一次；行里的留着给读屏当说明念（`aria-describedby` 指向不显示的元素也算数）。 */
.settings-list-section [data-quiet] :deep([data-settings-row-shared]) {
    display: none;
}

/* 标签列加控件列时的宽度（输出 9），都不超过行宽；宽排法占满内容列。 */
.settings-list-section__control {
    min-width: 0;
    max-width: 100%;
}

/* 数字框 120px，带单位时单位另算。 */
.settings-list-section__control[data-settings-width="narrow"] {
    min-width: min(120px, 100%);
}

.settings-list-section__control[data-settings-width="medium"] {
    width: 220px;
}

/*
 * 单行输入 200 到 320px：卡片里的宽减去标题列（200px）与两列间距之后还剩多少就给多少，剩不到 200px 才整行换到标题下面。
 * 定宽 320 时内容列稍窄就整行换行，同一分区里与数字框、下拉两种对齐混在一起。这两个量是行（SettingsRow）在根上定的变量，
 * 控件在行里，直接继承。
 */
.settings-list-section__control[data-settings-width="wide"] {
    width: clamp(200px, calc(100cqi - var(--settings-row-text-min) - var(--settings-row-gap-x)), 320px);
}

.settings-list-section__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--settings-line-ui);
    color: var(--text-muted);
}
</style>
