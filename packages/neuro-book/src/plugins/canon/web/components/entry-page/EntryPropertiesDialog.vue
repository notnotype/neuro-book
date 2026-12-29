<script setup lang="ts">
/**
 * 条目属性对话框（同名 .md，docs/specs/canon/author-ui.md 输出 41）：左栏是条目在设定里的位置与身份，右栏是模块的增删。版式照新建条目
 * 对话框（`NewEntryDialog`）。受控：填的、勾的、两个选择器的结果都由宿主给（`EntryPageHost`），保存由宿主发一次写入。
 */
import {computed, ref, shallowRef, useId, watch} from "vue";

import {Button, Collapsible, FloatingWindow, Field, Input, SearchSelect} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import EntryPicker from "../entries/EntryPicker.vue";
import type {EntryResults} from "../entries/entry-picker";
import ComponentChecklist from "./ComponentChecklist.vue";
import type {ChecklistItem, ChecklistPreset} from "./component-checklist";
import {APPEARS_KEEP, placeMoved, propertiesChanged} from "./entry-properties";
import type {PlaceDraft, PropertiesDraft, PropertiesFocus} from "./entry-properties";

const props = withDefaults(defineProps<{
    open: boolean;
    /** 这个条目：名字写在标题里，id 在两个选择器里排除。 */
    entry: {readonly id: string; readonly name: string};
    /** 打开时读到的位置与身份：比较出改了什么（页脚的汇总、“保存”可不可用）。 */
    from: PlaceDraft;
    draft: PropertiesDraft;
    /** 登记的类型：勾选列表的各行，条目上已有的 `present`。 */
    items: readonly ChecklistItem[];
    /** 各种类的模板（`kindPresets`），按左栏填的种类取。 */
    kindPresets?: Readonly<Record<string, readonly ChecklistPreset[]>>;
    /** 常用种类的按钮。 */
    kinds?: readonly string[];
    parentResults?: EntryResults;
    sameAsResults?: EntryResults;
    /** 章表：出场的选项。 */
    chapters?: readonly {readonly id: string; readonly index: number}[];
    /** 原来存着的出场点不是某一章的开头时（`APPEARS_KEEP`），选项里写它的样子，例如“「银行提醒」之后”。 */
    appearsCurrent?: string;
    /** 打开时焦点落在哪。 */
    focus?: PropertiesFocus;
    saving?: boolean;
    /** 失败的原因，写在页脚的状态行。 */
    error?: string;
}>(), {kindPresets: () => ({}), kinds: () => [], parentResults: () => ({kind: "idle"}), sameAsResults: () => ({kind: "idle"}), chapters: () => [], focus: "kind", saving: false, error: ""});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "update:draft", value: PropertiesDraft): void;
    (event: "search-parent", query: string): void;
    (event: "search-same-as", query: string): void;
    (event: "confirm"): void;
    /** 关上、内容卸载并把焦点还回去以后。 */
    (event: "closed"): void;
}>();

const text = useCanonText();
const frame = shallowRef<{raise(): void} | null>(null);
/** 同一个条目再点属性时，宿主把已经开着的窗口提到最上，不开第二个。 */
defineExpose({raise: (): void => frame.value?.raise()});
const START = "start";
const modulesLabel = `entry-properties-modules-${useId()}`;

const place = (change: Partial<PlaceDraft>): void => emit("update:draft", {...props.draft, place: {...props.draft.place, ...change}});
const kind = computed(() => props.draft.place.kind.trim());

/** 窄时（对话框不到 560 像素）两栏换成两页：入口决定先看哪页，每次打开重来。 */
const page = shallowRef<"basic" | "modules">(props.focus === "modules" ? "modules" : "basic");
const placeOpen = ref(false);
watch(() => props.open, (open) => {
    if (!open) return;
    page.value = props.focus === "modules" ? "modules" : "basic";
    placeOpen.value = false;
}, {immediate: true});
/** 打开时焦点给入口对应的那一项（`FloatingWindow` 的 `initial-focus`）。 */
const initialFocus = computed(() => ({kind: "[data-entry-properties-kind] input", appears: "[data-entry-properties-appears] input, [data-entry-properties-appears] button", modules: "[data-component-checklist] input"})[props.focus]);

const labelOf = (type: string): string => props.items.find((item) => item.value === type)?.label ?? type;
const changed = computed(() => propertiesChanged(props.from, props.draft));
/** 页脚左边的一行：这次保存会改什么（输出 41）；没有改动时空着。 */
const summary = computed(() => {
    const parts: string[] = [];
    if (kind.value !== props.from.kind.trim()) parts.push(text("properties.summary.kind", {kind: kind.value === "" ? text("entry.kindNone") : kind.value}));
    if (props.draft.place.appears !== props.from.appears) parts.push(text("properties.summary.appears", {appears: appearsLabel(props.draft.place.appears)}));
    if (placeMoved(props.from, props.draft.place)) parts.push(text("properties.summary.place"));
    const names = (types: readonly string[]): string => types.map(labelOf).join("、");
    if (props.draft.adding.length > 0) parts.push(text("properties.summary.added", {names: names(props.draft.adding)}));
    if (props.draft.removing.length > 0) parts.push(text("properties.summary.removed", {names: names(props.draft.removing)}));
    return parts.join(text("properties.summary.separator"));
});
const ready = computed(() => changed.value && !props.saving);

const appearsLabel = (appears: string | null): string => {
    if (appears === APPEARS_KEEP) return props.appearsCurrent ?? "";
    const chapter = props.chapters.find((item) => item.id === appears);
    return chapter === undefined ? text("newEntry.fromStart") : text("newEntry.chapterStart", {index: chapter.index});
};
const appearsOptions = computed(() => [{value: START, label: text("newEntry.fromStart")}, ...(props.from.appears === APPEARS_KEEP ? [{value: APPEARS_KEEP, label: appearsLabel(APPEARS_KEEP)}] : []), ...props.chapters.map((chapter) => ({value: chapter.id, label: text("newEntry.chapterStart", {index: chapter.index})}))]);
/** 收起时段头写的现在的值：分组、马甲或上级。 */
const placeSummary = computed(() => {
    const draft = props.draft.place;
    const parts = [draft.folder.trim() === "" ? text("newEntry.noFolder") : draft.folder.trim()];
    if (draft.sameAs !== null) parts.push(text("newEntry.sameAsOf", {name: draft.sameAsName}));
    else if (draft.parent !== null) parts.push(text("newEntry.under", {name: draft.parentName}));
    return parts.join(" · ");
});
/** 窄时“模块”子层入口的摘要：当前生效与待添加的模块名（去掉拟移除的）。 */
const modulesSummary = computed(() => {
    const adding = new Set(props.draft.adding);
    const removing = new Set(props.draft.removing);
    return props.items
        .filter((item) => (item.present && !removing.has(item.value)) || (!item.present && adding.has(item.value)))
        .map((item) => item.label)
        .join(" · ");
});
/** 选择器只交回 id：名字从这一次查找的结果里取。 */
const nameIn = (results: EntryResults, id: string): string => (results.kind === "done" ? (results.items.find((item) => item.id === id)?.name ?? "") : "");

/** 点“保存”，或在对话框里任何地方按 Ctrl（⌘）加回车（输出 41）。 */
const submit = (): void => {
    if (ready.value) emit("confirm");
};
/** 勾选列表自己也认 Ctrl 加回车（并 preventDefault），这里不看 `defaultPrevented`，只在外层收一次，不另接它的 `submit`。组字中的不算。 */
const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
};
</script>

<template>
    <FloatingWindow
        ref="frame"
        :open="props.open"
        size="lg"
        :title="text('properties.title', {name: props.entry.name})"
        show-cancel
        :busy="props.saving"
        :dirty="changed"
        :status="props.error"
        :close-on-request="!props.saving"
        :initial-focus="initialFocus"
        @update:open="(value: boolean) => emit('update:open', value)"
        @closed="emit('closed')"
    >
        <div class="entry-properties-frame" @keydown="onKeydown">
            <div class="entry-properties" :data-page="page" data-entry-properties>
                <div class="entry-properties__basic" data-entry-properties-basic>
                    <Field :label="text('move.kind')">
                        <div class="flex flex-col gap-2">
                            <div data-entry-properties-kind><Input :model-value="props.draft.place.kind" @update:model-value="(value: string) => place({kind: value})" /></div>
                            <div v-if="props.kinds.length > 0" class="flex flex-wrap gap-1.5" role="group" :aria-label="text('properties.kinds')">
                                <!-- 选定的那个用强调色浅底加一个勾（同新建条目对话框）。 -->
                                <Button
                                    v-for="option in props.kinds"
                                    :key="option"
                                    size="sm"
                                    variant="subtle"
                                    class="entry-properties__kind"
                                    :aria-pressed="kind === option"
                                    @click="place({kind: option})"
                                ><span v-if="kind === option" class="i-lucide-check size-3.5" aria-hidden="true" />{{ option }}</Button>
                            </div>
                        </div>
                    </Field>
                    <Field :label="text('newEntry.appears')">
                        <div data-entry-properties-appears>
                            <SearchSelect :options="appearsOptions" :model-value="props.draft.place.appears ?? START" @update:model-value="(value: string) => place({appears: value === START ? null : value})" />
                        </div>
                    </Field>
                    <div class="entry-properties__section">
                        <Collapsible :open="placeOpen" @update:open="(value: boolean) => (placeOpen = value)">
                            <template #trigger>
                                <button type="button" class="entry-properties__section-head" data-entry-properties-place>
                                    <span class="i-lucide-chevron-right entry-properties__chevron" :data-open="placeOpen ? '' : undefined" aria-hidden="true" />
                                    <span class="entry-properties__section-label">{{ text("properties.place") }}</span>
                                    <span class="entry-properties__section-summary">{{ placeSummary }}</span>
                                </button>
                            </template>
                            <div class="entry-properties__section-body">
                                <Field :label="text('move.folder')">
                                    <Input :model-value="props.draft.place.folder" :placeholder="text('newEntry.noFolder')" @update:model-value="(value: string) => place({folder: value})" />
                                </Field>
                                <Field :label="text('newEntry.sameAs')" data-entry-properties-same-as>
                                    <EntryPicker
                                        :model-value="props.draft.place.sameAs"
                                        :selected-name="props.draft.place.sameAsName"
                                        :results="props.sameAsResults"
                                        :exclude="[props.entry.id]"
                                        :exclude-reason="text('move.self')"
                                        :placeholder="text('move.notSameAs')"
                                        clearable
                                        @search="(query: string) => emit('search-same-as', query)"
                                        @update:model-value="(value: string | null) => place({sameAs: value, sameAsName: value === null ? '' : nameIn(props.sameAsResults, value)})"
                                    />
                                </Field>
                                <Field :label="text('move.parent')" data-entry-properties-parent>
                                    <EntryPicker
                                        :model-value="props.draft.place.parent"
                                        :selected-name="props.draft.place.parentName"
                                        :results="props.parentResults"
                                        :exclude="[props.entry.id]"
                                        :exclude-reason="text('move.self')"
                                        :placeholder="text('move.top')"
                                        clearable
                                        @search="(query: string) => emit('search-parent', query)"
                                        @update:model-value="(value: string | null) => place({parent: value, parentName: value === null ? '' : nameIn(props.parentResults, value)})"
                                    />
                                </Field>
                                <Field :label="text('move.order')">
                                    <SearchSelect :options="[{value: 'keep', label: text('move.keep')}, {value: 'first', label: text('move.first')}]" :model-value="props.draft.place.order" @update:model-value="(value: string) => place({order: value === 'first' ? 'first' : 'keep'})" />
                                </Field>
                            </div>
                        </Collapsible>
                    </div>
                    <div class="entry-properties__drill-entry">
                        <button type="button" class="entry-properties__section-head nb-ui-focus-ring" data-entry-properties-enter-modules @click="page = 'modules'">
                            <span class="entry-properties__section-label">{{ text("properties.modules") }}</span>
                            <span class="entry-properties__section-summary">{{ modulesSummary }}</span>
                            <span class="i-lucide-chevron-right entry-properties__chevron" aria-hidden="true" />
                        </button>
                    </div>
                </div>
                <!-- 右栏不撑高这一行：高度跟左栏走，列表在栏里滚（同新建条目对话框）。 -->
                <div class="entry-properties__modules" data-entry-properties-modules>
                    <div class="entry-properties__modules-inner" role="group" :aria-labelledby="modulesLabel">
                        <div class="entry-properties__modules-head">
                            <button type="button" class="entry-properties__back nb-ui-focus-ring" data-entry-properties-back @click="page = 'basic'">
                                <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                                <span>{{ text("properties.basic") }}</span>
                            </button>
                            <span class="entry-properties__back-sep" aria-hidden="true">/</span>
                            <span :id="modulesLabel" class="text-[length:var(--text-sm)] [font-weight:var(--weight-medium)] text-[var(--text-main)]">{{ text("properties.modules") }}</span>
                        </div>
                        <ComponentChecklist
                            fill
                            removable
                            :items="props.items"
                            :kind="kind"
                            :presets="props.kindPresets[kind] ?? []"
                            :model-value="props.draft.adding"
                            :removing="props.draft.removing"
                            @update:model-value="(value: readonly string[]) => emit('update:draft', {...props.draft, adding: [...value]})"
                            @update:removing="(value: readonly string[]) => emit('update:draft', {...props.draft, removing: [...value]})"
                        />
                    </div>
                </div>
            </div>
        </div>
        <template #status><span :title="summary || undefined" data-entry-properties-summary>{{ summary }}</span></template>
        <template #footer="{cancel}">
            <Button variant="ghost" :disabled="props.saving" @click="cancel()">{{ text("edit.cancel") }}</Button>
            <Button variant="primary" :disabled="!ready" data-entry-properties-save @click="submit">{{ text("properties.save") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
/*
 * 同新建条目对话框：两栏各一半，行高只由左栏定（至少 20rem），右栏绝对定位、列表在里面滚；按对话框自己的宽度（容器查询）决定窄时的
 * 排法。窄时两栏换成“基本”“模块”两页（上下排会让模块清单落到一屏以外，输出 41）。
 */
.entry-properties-frame {
    container-type: inline-size;
}
.entry-properties {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: minmax(20rem, auto);
    gap: 16px 32px;
}
.entry-properties__drill-entry {
    display: none;
    margin-top: -12px;
    border-bottom: var(--border-w) solid var(--divider);
}
.entry-properties__basic {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 12px;
}
.entry-properties__modules {
    position: relative;
    min-width: 0;
}
.entry-properties__modules-inner {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.entry-properties__modules-head {
    display: flex;
    height: 24px;
    align-items: center;
    gap: 6px;
}
.entry-properties__back {
    display: none;
    min-height: 28px;
    align-items: center;
    gap: 4px;
    margin-left: -6px;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.entry-properties__back:hover,
.entry-properties__back:focus-visible {
    background: var(--bg-hover);
    color: var(--text-main);
}
.entry-properties__back-sep {
    display: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
@container (max-width: 560px) {
    .entry-properties {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(22rem, auto);
    }
    .entry-properties__drill-entry {
        display: block;
    }
    .entry-properties__modules-head {
        height: auto;
        min-height: 28px;
        padding-bottom: 6px;
        border-bottom: var(--border-w) solid var(--divider);
    }
    .entry-properties__back,
    .entry-properties__back-sep {
        display: inline-flex;
    }
    .entry-properties[data-page="basic"] .entry-properties__modules,
    .entry-properties[data-page="modules"] .entry-properties__basic {
        display: none;
    }
}
.entry-properties__kind[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}
.entry-properties__section {
    border-block: var(--border-w) solid var(--divider);
}
.entry-properties__section-head {
    display: flex;
    width: 100%;
    min-height: 36px;
    align-items: center;
    gap: 8px;
    padding-inline: 2px;
    border-radius: var(--radius-control);
    text-align: left;
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.entry-properties__section-head:hover,
.entry-properties__section-head:focus-visible {
    background: var(--bg-hover);
}
.entry-properties__chevron {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}
.entry-properties__chevron[data-open] {
    transform: rotate(90deg);
}
.entry-properties__section-label {
    flex-shrink: 0;
    font-weight: 600;
    color: var(--text-main);
}
/* 现在的值单行截断、靠右：长短不推动段头。 */
.entry-properties__section-summary {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: right;
    color: var(--text-secondary);
}
.entry-properties__section-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 2px 12px 24px;
}
</style>
