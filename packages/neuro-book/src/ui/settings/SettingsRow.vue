<script setup lang="ts">
/**
 * 设置的一行（同名 .md）：按配置服务的 `inspect` 与当前标签算出控件、沿用标签、已修改、覆盖提示与停用；恢复默认与移除
 * 本作品的设置经传入的配置服务写这一层。规则见 docs/specs/settings/settings-window.md 输出 9–13、18。
 */
import {Tooltip} from "@notnotype/nb-ui/components";
import type {TextParams} from "@notnotype/nb-ui/text";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId} from "vue";

import type {SettingDefinition, SettingLayer, SettingsFailure, SettingsService} from "nbook/shared/settings";

import {usePageChrome} from "./page-chrome";
import {isReadOnlySetting, projectOverride, settingsRowState, writtenIn} from "./row-state";
import type {SettingsRowReason} from "./row-state";
import {settingAppliesText, settingValueText} from "./setting-text";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {settingsUiText} from "./text";
import type {SettingsUiKey} from "./text";

defineOptions({name: "SettingsRow"});

const props = withDefaults(defineProps<{
    settings: SettingsService;
    setting: SettingDefinition<unknown>;
    layer: SettingLayer;
    projectTitle?: string | null;
    wide?: boolean;
    /**
     * 标题的分量：`row` 是卡片里的一行；`heading` 是卡片外面的组标题（字号同 `SettingsGroup` 的标题，控件或 `aside` 在右端）；
     * `cell` 是版面自己排的一格，没有行高与内边距。后两种的说明只给读屏念。
     */
    variant?: "row" | "heading" | "cell";
    /**
     * 标题后面状态图标的原因（出错、选项拿不到、“已不存在”之类），由调用方给：行不认识控件里的状态。只画一个图标，色调取
     * 最重的（error > warning > muted），提示逐条列出；读屏文字合进插槽的 `describedby`。
     */
    reasons?: ReadonlyArray<SettingsRowReason>;
}>(), {projectTitle: null, wide: false, variant: "row", reasons: () => []});

type RowAction = "reset" | "remove";

const emit = defineEmits<{
    (event: "write-failed", failure: {action: RowAction; code: SettingsFailure; detail: string}): void;
}>();

const slots = defineSlots<{
    /**
     * `value` 是这一层此刻显示的值：写了取这一层，本作品标签下没写取用户层的（沿用）。控件改值由调用方写当前标签那一层，
     * 所以沿用的行一改就写进本作品层。`id` 给控件，行的 `<label for>` 指向它；组合控件（单选组、复选组）拿不到
     * `<label for>` 的名字，用 `labelId` 作 `aria-labelledby`。`describedby` 是行里沿用标签、生效时机、说明与状态原因的
     * id，都没有时为 undefined。
     */
    default(props: {value: unknown; disabled: boolean; id: string; label: string; labelId: string; describedby: string | undefined}): unknown;
    /**
     * 行下的信息（例如“现在用的代理”）：整行下面另起一行，排在本作品覆盖的提示之后。内容与色调由调用方画；不给时没有这一行。
     * `value` 同默认插槽。
     */
    below?(props: {value: unknown}): unknown;
    /**
     * 说明那一行的内容，替换声明里的说明（例如按状态把说明换成原因，同一行、不加行）。`text` 是声明里的说明（没有为 null）。给了它时
     * 说明那一行总在，`describedby` 照样指向它。
     */
    description?(props: {text: string | null}): unknown;
    /** 宽排法里标题那一行的右端：和这一项一起看的另一个控件（例如主题标题右边的明暗）。 */
    aside?(): unknown;
}>();

/** 状态原因的图标，画法同 nb-form 的字段外壳（`FieldShell`）：出错、警告、其余。类名写成字面量，图标才会被生成。 */
const REASON_ICON = {error: "i-lucide-circle-alert", warning: "i-lucide-triangle-alert", muted: "i-lucide-info"} as const;
/** 严重程度，大的重。 */
const SEVERITY = {error: 2, warning: 1, muted: 0} as const;

/** 翻译端口由宿主注入：行自己的文字在 `nbook.settings` 的目录里，声明里的文字（标题、说明、选项名）也经它翻译。 */
const declared = useText();
const text = (key: SettingsUiKey, params?: TextParams): string => declared.t(settingsUiText(key, params));

const controlId = useId();
const labelId = `${controlId}-label`;
const descriptionId = `${controlId}-description`;
const inheritedId = `${controlId}-inherited`;
const sharedId = `${controlId}-shared`;
const appliesId = `${controlId}-applies`;
const reasonsId = `${controlId}-reasons`;
/**
 * 本实例接受的声明（登记时补全过，标题总有值）；没被接受时退回写下的样子，标题显示键。插件页面传进来的是自己的定义，
 * 省略的标题只在接受的声明里有。
 */
const declaration = computed(() => props.settings.declaration(props.setting) ?? props.setting.declaration);
const inspection = computed(() => props.settings.inspect(props.setting));
const state = computed(() => settingsRowState(inspection.value, declaration.value.layers, props.layer));
const override = computed(() => projectOverride(inspection.value, declaration.value.layers, props.layer));
const title = computed(() => (declaration.value.title === undefined ? props.setting.key : declared.t(declaration.value.title)));
const description = computed(() => (declaration.value.description === undefined ? null : declared.t(declaration.value.description)));
const applies = computed(() => settingAppliesText(declaration.value.applies, declared));
/** schema 写了 `readOnly`：不画控件，只写当前值（输出 9）。 */
const readOnly = computed(() => isReadOnlySetting(declaration.value));
const reasonTone = computed(() => props.reasons.reduce<SettingsRowReason["tone"] | null>((worst, reason) => (worst === null || SEVERITY[reason.tone] > SEVERITY[worst] ? reason.tone : worst), null));
/** 行自己要念的原因：控件已经念过的（`announced`）不再写一份。 */
const reasonsText = computed(() => props.reasons.filter((reason) => reason.announced !== true).map((reason) => reason.text).join("；"));
/** 看着一本书、它没有另设：控件显示所有作品用的值，读屏念一句说明（输出 12）。只能给单本书设的项没写时是默认值，不念。 */
const inheritsUser = computed(() => state.value.kind === "inherit" && declaration.value.layers.includes("user"));
const describedby = computed(() => [inheritsUser.value ? inheritedId : null, state.value.kind === "shared" ? sharedId : null, applies.value === null ? null : appliesId, description.value === null && slots.description === undefined ? null : descriptionId, reasonsText.value === "" ? null : reasonsId].filter((id) => id !== null).join(" ") || undefined);
const modified = computed(() => state.value.kind === "edit" && state.value.modified);
/** 标题后的圆点与“还原”：只读的项没有这两样，值改不了，也没有默认可回。 */
const marked = computed(() => modified.value && !readOnly.value);
const blocked = computed(() => state.value.kind === "shared" || (state.value.kind !== "not-allowed" && state.value.blocked));
/** 此刻这一层显示的值：写了取这一层，没写取下一层，共用的取所有作品的；控件与只读行都用它。 */
const shown = computed(() => (state.value.kind === "inherit" ? state.value.inherited : state.value.kind === "not-allowed" ? undefined : state.value.value));
const chrome = usePageChrome();
const valueText = (value: unknown): string => settingValueText(declaration.value, value, declared, chrome?.optionLabel ?? null);
/** 还原之后会是什么值：所有作品的范围里回到默认，单本书里回到所有作品用的。 */
const below = computed(() => {
    const everywhere = props.layer === "project" && declaration.value.layers.includes("user") ? writtenIn(inspection.value.user) : null;
    return valueText(everywhere === null ? inspection.value.default : everywhere.value);
});
/** 数字还原成多少一眼就能写完，直接写在按钮上；别的写在提示里。 */
const resetText = computed(() => (props.layer === "user" && typeof inspection.value.default === "number" ? text("row.resetTo", {value: below.value}) : text("row.reset")));
const resetTip = computed(() => text(props.layer === "user" ? "row.wasDefault" : "row.wasEverywhere", {value: below.value}));
/** 一页里有好几个“还原”，读屏要念得出是哪一项的。 */
const resetName = computed(() => text("row.resetNamed", {title: title.value, value: below.value}));
const overrideText = computed(() => (override.value === null ? "" : text(props.projectTitle === null ? "row.overriddenUntitled" : "row.overridden", {value: valueText(override.value.value), title: props.projectTitle ?? ""})));
/** 去这本书的这一项；不在设置窗口里时没有这条路，只写字。 */
const showProject = computed(() => chrome?.showProject ?? null);

/**
 * 焦点在行里的控件上时，原因的提示也显示（键盘用户悬停不到图标）。只认放控件的两处（`__field`、`__wide`）：右边那一格的
 * 按钮拿到焦点不算。焦点在同一处里移动不算离开；移到控件弹出的浮层里（下拉的选项）算离开。
 */
const controlFocused = ref(false);
function onFocusIn(): void {
    controlFocused.value = true;
}
function onFocusOut(event: FocusEvent): void {
    const host = event.currentTarget;
    if (host instanceof Node && event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    controlFocused.value = false;
}

/** 进行中的动作：同一行一次只发一个，按钮停用到它结算。 */
const busy = ref<RowAction | null>(null);

async function run(action: RowAction): Promise<void> {
    const current = state.value;
    if (busy.value !== null || current.kind !== "edit" || current.blocked) return;
    busy.value = action;
    try {
        // 两种动作都是删掉这一层的键：恢复默认删当前层，移除本作品的设置删本作品层。
        const layer: SettingLayer = action === "reset" ? props.layer : "project";
        const result = await props.settings.update(props.setting, undefined, {layer});
        if (!result.ok) emit("write-failed", {action, code: result.code, detail: result.detail});
    } finally {
        busy.value = null;
    }
}
</script>

<template>
    <div
        class="settings-row"
        :class="[`settings-row--${variant}`, {'settings-row--wide': wide}]"
        :data-settings-row="setting.key"
        v-bind="nbTarget('settings.row', setting.key)"
        :data-settings-row-state="state.kind"
        :data-settings-row-modified="modified ? '' : undefined"
        :data-settings-row-blocked="blocked ? '' : undefined"
    >
        <div class="settings-row__main">
            <div class="settings-row__text">
                <div class="settings-row__title" :role="variant === 'heading' ? 'heading' : undefined" :aria-level="variant === 'heading' ? 3 : undefined">
                    <label :id="labelId" :for="controlId">{{ title }}</label>
                    <span v-if="marked" class="settings-row__dot" role="img" :aria-label="text('row.modified')" data-settings-row-dot></span>
                    <Tooltip v-if="reasonTone !== null" side="right" :force-open="controlFocused">
                        <span class="settings-row__reason" :class="`settings-row__reason--${reasonTone}`" :data-tone="reasonTone" aria-hidden="true" data-settings-row-reason>
                            <span :class="REASON_ICON[reasonTone]"></span>
                        </span>
                        <template #content>
                            <span v-for="(reason, index) in reasons" :key="index" class="settings-row__reason-line" :data-tone="reason.tone" data-settings-row-reason-line>{{ reason.text }}</span>
                        </template>
                    </Tooltip>
                    <!-- 沿用的说明与生效时机不在 `<label>` 里：它们不是控件的名字，经 `describedby` 当说明念。沿用是常态，画面上不写。 -->
                    <span v-if="inheritsUser" :id="inheritedId" class="settings-row__sr-only" data-settings-row-inherited>{{ text('row.inherited') }}</span>
                    <span v-if="applies !== null" :id="appliesId" class="settings-row__applies">{{ applies }}</span>
                    <Tooltip v-if="marked" :text="resetTip">
                        <button
                            type="button"
                            class="settings-row__undo nb-ui-focus-ring"
                            :aria-label="resetName"
                            :disabled="blocked || busy !== null"
                            :data-settings-row-reset="layer === 'user' ? '' : undefined"
                            :data-settings-row-remove="layer === 'user' ? undefined : ''"
                            @click="run(layer === 'user' ? 'reset' : 'remove')"
                        >
                            <span class="i-lucide-undo-2 settings-row__undo-icon" aria-hidden="true"></span>{{ resetText }}
                        </button>
                    </Tooltip>
                    <template v-if="override !== null">
                        <button v-if="showProject !== null" type="button" class="settings-row__undo settings-row__override nb-ui-focus-ring" data-settings-row-overridden @click="showProject(setting.key)">{{ overrideText }}</button>
                        <span v-else class="settings-row__override" data-settings-row-overridden>{{ overrideText }}</span>
                    </template>
                </div>
                <p v-if="description !== null || slots.description !== undefined" :id="descriptionId" :class="variant === 'row' ? 'settings-row__description' : 'settings-row__sr-only'">
                    <slot name="description" :text="description">{{ description }}</slot>
                </p>
            </div>
            <!-- 控件靠右，各行的右缘对齐。宽排法里控件另起一行（见下面的 `__wide`），这一块只在有别的东西要写时才有。 -->
            <div v-if="!wide || readOnly || state.kind === 'shared' || state.kind === 'not-allowed' || $slots.aside !== undefined" class="settings-row__control" @focusin="onFocusIn" @focusout="onFocusOut">
                <span v-if="state.kind === 'shared'" :id="sharedId" class="settings-row__shared" data-settings-row-shared>{{ text('row.shared') }}</span>
                <span v-if="state.kind === 'not-allowed'" class="settings-row__not-allowed">{{ text('row.projectOnly') }}</span>
                <template v-else-if="readOnly">
                    <span class="settings-row__value" data-settings-row-value>{{ valueText(shown) }}</span>
                    <Tooltip :text="text('row.readOnly')">
                        <span class="settings-row__lock" role="img" :aria-label="text('row.readOnly')" data-settings-row-lock><span class="i-lucide-lock"></span></span>
                    </Tooltip>
                </template>
                <div v-else-if="!wide" class="settings-row__field">
                    <slot :value="shown" :disabled="blocked" :id="controlId" :label="title" :labelId="labelId" :describedby="describedby" />
                </div>
                <slot v-if="wide" name="aside" />
            </div>
        </div>
        <div v-if="wide && !readOnly && state.kind !== 'not-allowed'" class="settings-row__wide" data-settings-row-wide @focusin="onFocusIn" @focusout="onFocusOut">
            <slot :value="shown" :disabled="blocked" :id="controlId" :label="title" :labelId="labelId" :describedby="describedby" />
        </div>
        <!-- 读屏用：状态原因的文字，看得见的是标题后的图标与提示。 -->
        <span v-if="reasonsText !== ''" :id="reasonsId" class="settings-row__sr-only" data-settings-row-reasons>{{ reasonsText }}</span>
        <div v-if="$slots.below !== undefined" class="settings-row__below" data-settings-row-below><slot name="below" :value="shown" /></div>
    </div>
</template>

<style scoped>
/*
 * 整数行高：标题 20px、说明 18px、两者之间 --space-1（2px），文字块高 40px，34px 高的控件在它里面居中时上下各 3px，不落在
 * 半像素上。改其中一个数时保持文字块是偶数高。
 */
.settings-row {
    --settings-line-ui: var(--leading-ui);
    /* 标题与说明占的最小宽度，放不下时控件换到标题下面；单行输入的宽度（SettingsListSection）也按它与下面一个算。 */
    --settings-row-text-min: 200px;
    --settings-row-gap-x: var(--space-7);
    --settings-row-title-h: 20px;
    --settings-row-description-h: 18px;

    position: relative;
    display: flex;
    min-height: 52px;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-3);
    padding-block: var(--space-4);
}

/*
 * 行里的小字用整数像素的行高：`--leading-ui` 是倍数，乘上有的主题的字号（例如 macOS 的 11px × 1.35）是小数，一行行累下去，
 * 后面的控件都落在半像素上、描边发虚。`1em` 在用到这个变量的元素上才求值，所以各处按自己的字号取整。`round()` 不支持时
 * 退回倍数。
 */
@supports (line-height: round(nearest, 1.5px, 1px)) {
    .settings-row {
        --settings-line-ui: round(nearest, calc(1em * var(--leading-ui)), 1px);
    }
}

.settings-row--wide {
    gap: var(--space-4);
}

.settings-row__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--settings-row-gap-x);
    min-height: var(--control-h-md);
}

.settings-row__text {
    /* 设置名与说明是内容（可复制去搜，同 VS Code）；桌面壳里根上默认不可选（nb-ui 规范的“文字能否选中”）。 */
    user-select: text;
    display: flex;
    min-width: 0;
    flex: 1 1 var(--settings-row-text-min);
    flex-direction: column;
    gap: var(--space-1);
}

.settings-row__title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-3);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--settings-row-title-h);
    color: var(--text-main);
}

/* 圆点与状态图标各占 14px 见方（悬停的范围也是这么大），在标题行里居中，不改变行高。 */
.settings-row__dot,
.settings-row__reason {
    display: inline-flex;
    width: 14px;
    height: 14px;
    flex: none;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    line-height: 0;
}

.settings-row__dot::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
}

.settings-row__reason--error {
    color: var(--status-danger);
}

.settings-row__reason--warning {
    color: var(--status-warning);
}

.settings-row__reason--muted {
    color: var(--text-muted);
}

/* 提示里一条原因一行。 */
.settings-row__reason-line {
    display: block;
}

/* 生效时机是个小标签：只有几个字，用 --text-2xs（规范允许承载短角标）。 */
.settings-row__applies {
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    line-height: var(--settings-row-description-h);
    color: var(--text-secondary);
}

.settings-row__description {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--settings-row-description-h);
    color: var(--text-muted);
}

.settings-row__control {
    display: flex;
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-5);
    margin-left: auto;
}

.settings-row__field {
    display: flex;
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-4);
}

.settings-row__lock {
    display: inline-flex;
    flex: none;
    align-items: center;
    color: var(--text-muted);
}

/*
 * 标题后面的“还原”：行高同标题行，上下各借 2px 让按得到的高度是 24px，不把行撑高。左边那截内边距也借出来，字离圆点与离标题一样近。
 */
.settings-row__undo {
    display: inline-flex;
    height: 24px;
    align-items: center;
    gap: var(--space-2);
    margin: calc(-1 * var(--space-1)) calc(-1 * var(--space-1)) calc(-1 * var(--space-1)) calc(-1 * var(--space-2));
    padding: 0 var(--space-3);
    border: 0;
    border-radius: calc(var(--radius-control) - var(--space-1) - var(--border-w));
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.settings-row__undo:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

.settings-row__undo:active:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.settings-row__undo:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.settings-row__undo-icon {
    width: 13px;
    height: 13px;
    flex: none;
}

.settings-row__shared {
    flex: none;
    font-size: var(--text-xs);
    line-height: var(--settings-row-description-h);
    color: var(--text-muted);
    white-space: nowrap;
}

.settings-row__lock > span,
.settings-row__reason > span {
    width: 14px;
    height: 14px;
}

/* 宽排法：标题那一行右端只剩“所有作品共用”这类短字，高度同标题行。 */
.settings-row--wide .settings-row__main {
    flex-wrap: nowrap;
    align-items: flex-start;
    min-height: 0;
}

.settings-row--wide .settings-row__control {
    height: var(--settings-row-title-h);
}

.settings-row__wide {
    min-width: 0;
}

/* 组标题：高度、字号与离卡片的距离同 `SettingsGroup` 的标题。 */
.settings-row--heading {
    min-height: 0;
    gap: 10px;
    padding-block: 0;
}

.settings-row--heading:not(.settings-row--wide) {
    margin-bottom: 10px;
}

/* 只管自己这一层：`aside` 里常常又是一行设置（紧凑的一格）。 */
.settings-row--heading > .settings-row__main {
    flex-wrap: wrap;
    align-items: center;
    min-height: 36px;
}

.settings-row--heading > .settings-row__main > .settings-row__control {
    height: auto;
}

.settings-row--heading > .settings-row__main > .settings-row__text > .settings-row__title {
    --settings-row-title-h: 22px;

    user-select: none;
    font-size: 15px;
    font-weight: var(--weight-strong);
}

.settings-row--cell {
    --settings-row-text-min: 0px;
    --settings-row-gap-x: var(--space-5);

    min-height: 40px;
    padding-block: 0;
}

.settings-row--cell .settings-row__main {
    flex-wrap: nowrap;
}

/* 标题不换行也不被压窄：放不下时缩的是控件。 */
.settings-row--cell > .settings-row__main > .settings-row__text {
    flex: none;
}

.settings-row--cell .settings-row__title {
    flex-wrap: nowrap;
    white-space: nowrap;
}

.settings-row__not-allowed {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: var(--settings-line-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

/* 只读：只写值，正文色，可以选中复制。 */
.settings-row__value {
    min-width: 0;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: var(--settings-line-ui);
    color: var(--text-main);
    text-align: right;
    overflow-wrap: anywhere;
    user-select: text;
}

.settings-row__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.settings-row__override {
    display: inline-block;
    max-width: 24em;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    text-overflow: ellipsis;
    color: var(--text-muted);
    white-space: nowrap;
}

.settings-row__below {
    /* 抵掉行的 gap：行下信息自己留上边距，它收起（高度为 0）时整行不多出一截空。 */
    margin-top: calc(-1 * var(--space-3));
    min-width: 0;
    font-size: var(--text-xs);
    line-height: var(--settings-line-ui);
    overflow-wrap: anywhere;
}
</style>
