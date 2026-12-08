<script setup lang="ts">
/**
 * w00039 t51 第 1 轮静态稿（见同名 .md）：“条目属性”对话框，合并原来的“移动到……”与“添加模块”。版式照新建条目对话框
 * （`NewEntryDialog`：左栏条目本身、右栏模块清单、窄时换排法），没有名字一栏（名字在页头就地改）。勾选在稿里能点，保存不写。
 */
import {computed, shallowRef} from "vue";

import {Button, Collapsible, ModalDialog, Field, Input, SearchSelect, SegmentedControl} from "@notnotype/nb-ui/components";

import EntryPicker from "nbook/plugins/canon/web/components/entries/EntryPicker.vue";
import SuggestInput from "nbook/plugins/canon/web/components/editing/SuggestInput.vue";

import ChecklistDraft from "./ChecklistDraft.vue";
import {CHAPTERS, ITEMS, KIND_PRESETS, KINDS} from "./samples";

const props = withDefaults(defineProps<{
    /** 打开时的种类。 */
    kind?: string;
    /** 打开时已经改了的（演示“改了以后”的样子）。 */
    adding?: readonly string[];
    removing?: readonly string[];
    changedKind?: string;
    /** 窄时先看哪一栏（入口决定：“＋”是模块，页头的种类、出场是基本）。 */
    tab?: "basic" | "modules";
}>(), {kind: "人物", adding: () => [], removing: () => [], changedKind: "", tab: "basic"});

const kind = shallowRef(props.changedKind || props.kind);
const appears = shallowRef("start");
const folder = shallowRef("人物");
const adding = shallowRef<readonly string[]>(props.adding);
const removing = shallowRef<readonly string[]>(props.removing);
const tab = shallowRef(props.tab);
const placeOpen = shallowRef(true);

const items = computed(() => ITEMS);
const label = (type: string): string => ITEMS.find((item) => item.value === type)?.label ?? type;
/** 页脚的一行汇总：这次保存会改什么；没有改动时空着，“保存”不可用。 */
const summary = computed(() => {
    const parts: string[] = [];
    if (kind.value !== props.kind) parts.push(`种类改成“${kind.value}”`);
    if (adding.value.length > 0) parts.push(`加上 ${adding.value.map(label).join("、")}`);
    if (removing.value.length > 0) parts.push(`去掉 ${removing.value.map(label).join("、")}`);
    return parts.join("；");
});
const placeSummary = computed(() => [folder.value === "" ? "不分组" : folder.value, "不是马甲", "上级：无"].join("，"));
const appearsOptions = [{value: "start", label: "一开始就在"}, ...CHAPTERS.map((chapter) => ({value: chapter.id, label: `第 ${String(chapter.index)} 章开头`}))];
const IDLE = {kind: "idle"} as const;
</script>

<template>
    <ModalDialog :dirty="false" :open="true" size="lg" title="星瑕的条目属性" show-cancel>
        <div class="properties-frame">
            <div class="properties" :data-tab="tab" data-properties-draft>
                <div class="properties__tabs">
                    <SegmentedControl :model-value="tab" :options="[{value: 'basic', label: '基本'}, {value: 'modules', label: '模块', count: ITEMS.filter((item) => item.present).length - removing.length + adding.length}]" aria-label="条目属性" @update:model-value="(value) => (tab = value === 'modules' ? 'modules' : 'basic')" />
                </div>
                <div class="properties__basic">
                    <Field label="种类">
                        <div class="flex flex-col gap-2">
                            <Input :model-value="kind" @update:model-value="(value: string) => (kind = value)" />
                            <div class="flex flex-wrap gap-1.5" role="group" aria-label="常用种类">
                                <Button v-for="option in KINDS" :key="option" size="sm" variant="subtle" class="properties__kind" :aria-pressed="kind === option" @click="kind = option"><span v-if="kind === option" class="i-lucide-check size-3.5" aria-hidden="true" />{{ option }}</Button>
                            </div>
                        </div>
                    </Field>
                    <Field label="出场">
                        <SearchSelect :options="appearsOptions" :model-value="appears" @update:model-value="(value: string) => (appears = value)" />
                    </Field>
                    <div class="properties__section">
                        <Collapsible :open="placeOpen" @update:open="(value: boolean) => (placeOpen = value)">
                            <template #trigger>
                                <button type="button" class="properties__section-head">
                                    <span class="i-lucide-chevron-right properties__chevron" :data-open="placeOpen ? '' : undefined" aria-hidden="true" />
                                    <span class="properties__section-label">在设定里的位置</span>
                                    <span class="properties__section-summary">{{ placeSummary }}</span>
                                </button>
                            </template>
                            <div class="properties__section-body">
                                <Field label="分组">
                                    <SuggestInput size="md" :model-value="folder" :suggestions="['人物', '组织', '地点']" label="分组" placeholder="不分组" @update:model-value="(value: string) => (folder = value)" />
                                </Field>
                                <Field label="是谁的马甲">
                                    <EntryPicker :model-value="null" selected-name="" :results="IDLE" placeholder="不是马甲" clearable />
                                </Field>
                                <Field label="上级条目">
                                    <EntryPicker :model-value="null" selected-name="" :results="IDLE" placeholder="无" clearable />
                                </Field>
                            </div>
                        </Collapsible>
                    </div>
                </div>
                <div class="properties__modules">
                    <div class="properties__modules-inner" role="group" aria-label="模块">
                        <div class="properties__modules-head">
                            <span class="text-[length:var(--text-sm)] [font-weight:var(--weight-medium)] text-[var(--text-main)]">模块</span>
                        </div>
                        <ChecklistDraft
                            fill
                            :items="items"
                            :kind="kind"
                            :presets="KIND_PRESETS[kind] ?? []"
                            :model-value="adding"
                            :removing="removing"
                            @update:model-value="(value: readonly string[]) => (adding = value)"
                            @update:removing="(value: readonly string[]) => (removing = value)"
                        />
                    </div>
                </div>
            </div>
        </div>
        <template #status>{{ summary }}</template>
        <template #footer="{cancel}">
            <Button variant="ghost" @click="cancel()">取消</Button>
            <Button variant="primary" :disabled="summary === ''">保存</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
/* 同新建条目对话框：两栏各一半，行高由左栏定（至少 20rem），右栏绝对定位、列表在里面滚；按对话框自己的宽度决定窄时的排法。 */
.properties-frame {
    container-type: inline-size;
}
.properties {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: minmax(20rem, auto);
    gap: 16px 32px;
}
.properties__tabs {
    display: none;
}
.properties__basic {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 12px;
}
.properties__modules {
    position: relative;
    min-width: 0;
}
.properties__modules-inner {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.properties__modules-head {
    display: flex;
    height: 24px;
    align-items: center;
}
/* 窄时（390 宽的窗口里）两栏换成“基本”“模块”两页：上下排会让模块清单落到一屏以外。 */
@container (max-width: 560px) {
    .properties {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(22rem, auto);
    }
    .properties__tabs {
        display: block;
    }
    .properties[data-tab="basic"] .properties__modules,
    .properties[data-tab="modules"] .properties__basic {
        display: none;
    }
    .properties__modules-head {
        display: none;
    }
}
.properties__kind[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}
.properties__section {
    border-block: var(--border-w) solid var(--divider);
}
.properties__section-head {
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
.properties__section-head:hover,
.properties__section-head:focus-visible {
    background: var(--bg-hover);
}
.properties__chevron {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}
.properties__chevron[data-open] {
    transform: rotate(90deg);
}
.properties__section-label {
    flex-shrink: 0;
    font-weight: 600;
    color: var(--text-main);
}
.properties__section-summary {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: right;
    color: var(--text-secondary);
}
.properties__section-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 4px 2px 12px 24px;
}
</style>
