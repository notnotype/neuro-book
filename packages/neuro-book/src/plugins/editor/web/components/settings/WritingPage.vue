<script setup lang="ts">
/** 设置窗口“写作与编辑”页（同名 .md）：编辑器的样子、自动保存、代码编辑器与插图，每组上面一张按当前设置画的图。 */
import {Select} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {lineCharsOf} from "nbook/shared/line-chars";
import LineCharsInput from "nbook/ui/LineCharsInput.vue";
import {settingsRowState, shownIn} from "nbook/ui/settings/row-state";
import {settingWriter} from "nbook/ui/settings/setting-write";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {imageDirectory} from "../../../shared/image-location";
import {autoSaveDelaySetting, autoSaveSetting, breadcrumbsSetting, codeSettings, enablePreviewSetting, imageFolderSetting, imageLocationSetting, markdownLineWidthSetting, showPropertiesSetting, markdownToolbarPlacementSetting, markdownToolbarSetting, wrapTabsSetting} from "../../../shared/settings";
import {useEditorText} from "../../text";
import AutoSaveBeat from "./AutoSaveBeat.vue";
import type {AutoSaveMode} from "./AutoSaveBeat.vue";
import EditorMock from "./EditorMock.vue";
import type {MockPart} from "./EditorMock.vue";

defineOptions({name: "WritingPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const text = useEditorText();

function valueOf<T>(setting: SettingDefinition<T>): T {
    return shownIn(props.settings, setting, props.context.layer.value);
}

/** 图与代码样张用的值；和下面各行读的是同一份。 */
const preview = computed(() => valueOf(enablePreviewSetting));
const wrap = computed(() => valueOf(wrapTabsSetting));
const crumbs = computed(() => valueOf(breadcrumbsSetting));
const toolbar = computed(() => valueOf(markdownToolbarSetting));
const placement = computed(() => valueOf(markdownToolbarPlacementSetting));
const autoSave = computed(() => valueOf(autoSaveSetting));
const autoSaveDelay = computed(() => valueOf(autoSaveDelaySetting));
/** 这一层写不了时图也拨不动，和行里的控件一致。 */
const locked = computed(() => {
    const state = settingsRowState(props.settings.inspect(wrapTabsSetting as SettingDefinition<unknown>), ["user", "project"], props.context.layer.value);
    return state.kind === "edit" || state.kind === "inherit" ? state.blocked : true;
});

/** 从图上改的写入：和行里的控件写同一层，失败走同一条通知。 */
const {write} = settingWriter(props.context, props.settings, useText());
const toggle = (part: "tabs" | "crumbs"): void => void (part === "tabs" ? write(wrapTabsSetting, !wrap.value) : write(breadcrumbsSetting, !crumbs.value));

const glow = ref<MockPart | null>(null);
/** 指着哪一行，图里对应的那块描一圈。 */
const pointing = (part: MockPart) => ({onPointerenter: () => (glow.value = part), onPointerleave: () => (glow.value = null)});

const saveOptions = computed<SelectOption[]>(() => (["afterDelay", "onFocusChange", "onWindowChange", "off"] as const).map((value) => ({value, label: text(`settings.autoSave.choices.${value}.title`)})));

const {"code.fontSize": codeFontSize, "code.tabSize": codeTabSize, "code.lineNumbers": codeLineNumbers, "code.wordWrap": codeWordWrap} = codeSettings;
/** 样张当作光标停在第 3 行：相对行号数的是离它几行。 */
const CURSOR = 3;
const CODE = computed(() => {
    const [bell, name, silent] = [text("settingsPages.nbook.editor.code.fn"), text("settingsPages.nbook.editor.code.arg"), text("settingsPages.nbook.editor.code.silent")];
    return [["export function ", `${bell}(${name}) {`], ["\tconst ", `ring = ${name} % 12;`], ["\tif ", "(ring === 7) {"], ["\t\treturn ", `"${silent}";`], ["", "\t}"], ["\treturn ", "ring;"], ["", "}"]] as const;
});
const lineLabel = (line: number): string => {
    const mode = valueOf(codeLineNumbers);
    if (mode === "off") return "";
    return String(mode === "relative" && line !== CURSOR ? Math.abs(line - CURSOR) : line);
};
const codeStyle = computed(() => ({"--sample-font-size": `${String(valueOf(codeFontSize))}px`, tabSize: valueOf(codeTabSize), whiteSpace: valueOf(codeWordWrap) ? "pre-wrap" as const : "pre" as const}));

/** 新插图会落到哪：目录由产品自己那份规则合成，不合规的名字在这里就看得到退回了缺省。 */
const imagePath = computed(() => {
    const volume = text("settingsPages.nbook.editor.mock.volume");
    const directory = imageDirectory(valueOf(imageLocationSetting), valueOf(imageFolderSetting), `project://${volume}/${text("settingsPages.nbook.editor.mock.tabs.t1")}.md`) ?? "";
    return [text("settingsPages.nbook.editor.mock.book"), ...directory.split("/").filter((part) => part !== ""), text("settingsPages.nbook.editor.mock.image")];
});
</script>

<template>
    <div class="writing-page" data-writing-page>
        <SettingsGroup :title="text('settingsPages.nbook.editor.groups.tabs')" bare>
            <EditorMock
                :preview="preview"
                :wrap="wrap"
                :crumbs="crumbs"
                :toolbar="toolbar"
                :placement="placement"
                :disabled="locked"
                :glow="glow"
                @toggle="toggle"
                @place="(value) => write(markdownToolbarPlacementSetting, value)"
            />
        </SettingsGroup>
        <SettingsGroup class="writing-page__rows">
            <SettingsFieldRow :context="context" :settings="settings" :setting="enablePreviewSetting" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="wrapTabsSetting" v-bind="pointing('tabs')" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="breadcrumbsSetting" v-bind="pointing('crumbs')" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="markdownToolbarSetting" v-bind="pointing('toolbar')" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="markdownToolbarPlacementSetting" v-bind="pointing('toolbar')" />
            <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="markdownLineWidthSetting" data-line-chars-row>
                <LineCharsInput :id="row.id" :value="lineCharsOf(row.value)" :unset-text="text('settingsPages.nbook.editor.lineCharsUnset')" :full-text="text('settingsPages.nbook.editor.lineCharsFull')" :disabled="row.disabled" :labelledby="row.labelId" :describedby="row.describedby" @update="row.write" />
            </SettingsFieldRow>
            <SettingsFieldRow :context="context" :settings="settings" :setting="showPropertiesSetting" />
        </SettingsGroup>

        <section>
            <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="autoSaveSetting" variant="heading">
                <div class="writing-page__save-mode">
                    <Select
                        :id="row.id"
                        :model-value="row.value"
                        :options="saveOptions"
                        size="sm"
                        :aria-label="row.label"
                        :aria-describedby="row.describedby"
                        :disabled="row.disabled"
                        data-auto-save-mode
                        @update:model-value="(value) => row.write(value as AutoSaveMode)"
                    />
                </div>
            </SettingsFieldRow>
            <SettingsGroup>
                <AutoSaveBeat class="writing-page__beat" :mode="autoSave" :delay="autoSaveDelay" :disabled="locked" @update:delay="(value) => write(autoSaveDelaySetting, value)" />
                <SettingsFieldRow :context="context" :settings="settings" :setting="autoSaveDelaySetting" />
            </SettingsGroup>
        </section>

        <SettingsGroup :title="text('settingsPages.nbook.editor.groups.code')" bare>
            <div class="writing-page__code">
                <pre class="writing-page__sample" :style="codeStyle" aria-hidden="true" data-code-sample><span v-for="([word, rest], index) in CODE" :key="index" class="writing-page__line"><i v-if="lineLabel(index + 1) !== ''">{{ lineLabel(index + 1) }}</i><code><b>{{ word }}</b>{{ rest }}</code></span></pre>
                <div class="writing-page__code-rows">
                    <SettingsFieldRow :context="context" :settings="settings" :setting="codeFontSize" />
                    <SettingsFieldRow :context="context" :settings="settings" :setting="codeTabSize" />
                    <SettingsFieldRow :context="context" :settings="settings" :setting="codeLineNumbers" />
                    <SettingsFieldRow :context="context" :settings="settings" :setting="codeWordWrap" />
                </div>
            </div>
        </SettingsGroup>

        <SettingsGroup :title="text('settingsPages.nbook.editor.groups.images')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="imageLocationSetting" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="imageFolderSetting" />
            <p class="writing-page__path" data-image-path>
                <template v-for="(part, index) in imagePath" :key="index">
                    <i v-if="index > 0" class="i-lucide-chevron-right" aria-hidden="true"></i>
                    <span :data-file="index === imagePath.length - 1 ? '' : undefined"><i :class="index === imagePath.length - 1 ? 'i-lucide-image' : 'i-lucide-folder'" aria-hidden="true"></i>{{ part }}</span>
                </template>
            </p>
        </SettingsGroup>
    </div>
</template>

<style scoped>
.writing-page > * + * {
    margin-top: 28px;
}

/* 图和它的几行是一组：离得近。 */
.writing-page > .writing-page__rows {
    margin-top: 14px;
}

.writing-page__beat {
    margin-inline: calc(-1 * var(--space-6));
}

.writing-page__save-mode {
    flex: none;
    min-width: 148px;
    max-width: 100%;
}

.writing-page__code {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.writing-page__sample {
    min-width: 0;
    margin: 0;
    padding: 14px 16px;
    overflow: hidden;
    border-right: var(--border-w) solid var(--divider);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--sample-font-size);
    line-height: 1.65;
}

.writing-page__line {
    display: flex;
}

.writing-page__line i {
    width: 2ch;
    flex: none;
    margin-right: 1.4ch;
    color: var(--text-muted);
    font-style: normal;
    text-align: right;
}

.writing-page__line code {
    min-width: 0;
    font: inherit;
    overflow-wrap: anywhere;
}

.writing-page__line b {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.writing-page__code-rows {
    container-type: inline-size;
    min-width: 0;
    padding-inline: var(--space-6);
}

.writing-page__code-rows > * + * {
    border-top: var(--border-w) solid var(--divider);
}

/* 半张卡片宽：标题让窄一点，数字框与分段仍排在右边。 */
.writing-page__code-rows :deep(.settings-row) {
    --settings-row-text-min: 88px;
    --settings-row-gap-x: var(--space-5);
}

.writing-page__path {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    margin: 0;
    padding-block: var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.writing-page__path span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.writing-page__path span[data-file] {
    color: var(--text-main);
}

.writing-page__path i {
    width: 14px;
    height: 14px;
    flex: none;
}

@container (max-width: 600px) {
    .writing-page__code {
        grid-template-columns: minmax(0, 1fr);
    }

    .writing-page__sample {
        border-right: 0;
        border-bottom: var(--border-w) solid var(--divider);
    }
}
</style>
