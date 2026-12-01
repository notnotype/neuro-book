<script setup lang="ts">
/**
 * 条目主文字的富文本输入框的夹具：整篇是受控的模型（Lab 用受控模型时，交出的整篇传回来就是回声）。夹具当宿主给 `@` 的找条目：
 * 查一份内存里的条目（场景输入要能 JSON 往返，放不进函数）。编辑版式的场景同理只写各字段的提示（`layoutHints`），夹具换成
 * `layout`；Lab 里没有插件的界面，视图标签照旧写标题。
 */
import {computed} from "vue";

import type {RichLayout} from "nbook/plugins/canon/web/components/text/entry-text-editor";
import type {EntryFind} from "nbook/plugins/canon/web/components/entries/entry-picker";
import EntryRichInput from "nbook/plugins/canon/web/components/text/EntryRichInput.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof EntryRichInput>(() => props.input, ["update:modelValue", "focus", "blur", "discarded"]);

const ENTRIES = [
    {id: "e2", name: "星瑾", kind: "人物"},
    {id: "e3", name: "星辰议会", kind: "组织"},
    {id: "e4", name: "哥哥能回溯", kind: "知识点"},
];
const find: EntryFind = async (query) => ({ok: true, items: ENTRIES.filter((entry) => entry.name.includes(query))});

/** 场景给了 `layoutHints`（字段地址到提示）时按编辑版式画。 */
const layout = computed((): RichLayout | null => {
    const hints = (props.input as {readonly props?: {readonly layoutHints?: Readonly<Record<string, string>>}} | undefined)?.props?.layoutHints;
    return hints === undefined ? null : {viewContext: () => null, emptyHint: (path) => hints[path] ?? null};
});
/** `layoutHints` 不是输入框的属性：交给它之前拿掉。 */
const bindings = computed(() => {
    const {layoutHints: _hints, ...rest} = subject.bindings.value as typeof subject.bindings.value & {readonly layoutHints?: unknown};
    return rest;
});
</script>

<template>
    <EntryRichInput data-lab-subject class="w-full" :find="find" v-bind="bindings" :layout="layout" />
</template>
