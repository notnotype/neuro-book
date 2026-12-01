<script setup lang="ts">
/**
 * 条目属性对话框：草稿与开关是受控的模型。夹具当宿主：两个选择器照组件文档的用法接 `useEntryFind`，查一份内存里的条目。注入 canon 的
 * 翻译端口。
 */
import EntryPropertiesDialog from "nbook/plugins/canon/web/components/entry-page/EntryPropertiesDialog.vue";
import {useEntryFind, type EntryFind} from "nbook/plugins/canon/web/components/entries/entry-picker";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const ENTRIES = [{id: "e2", name: "学院", kind: "组织"}, {id: "e3", name: "主角团", kind: "组织"}, {id: "e4", name: "星瑾", kind: "人物"}];
const find: EntryFind = async (query) => ({ok: true, items: ENTRIES.filter((entry) => entry.name.includes(query))});
const parent = useEntryFind(() => find);
const sameAs = useEntryFind(() => find);
const subject = useLabSubject<typeof EntryPropertiesDialog>(() => props.input, ["confirm", "closed"]);
</script>

<template>
    <EntryPropertiesDialog data-lab-subject v-bind="subject.bindings.value" :parent-results="parent.results.value" :same-as-results="sameAs.results.value" @search-parent="parent.search" @search-same-as="sameAs.search" />
</template>
