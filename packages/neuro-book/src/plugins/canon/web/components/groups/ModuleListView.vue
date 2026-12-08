<script setup lang="ts">
/**
 * 技能、物品栏、关系三个分页（同名 .md，docs/specs/canon/author-ui.md 输出 58）：把 `context` 里那个列表字段折成 `ModuleList` 的行，
 * 事件翻成元素对话框、去掉的确认、数量的就地改与打开条目。
 */
import {computed} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {ComponentViewContext} from "../../component-views";
import ModuleList from "./ModuleList.vue";
import {MODULE_LISTS, moduleListRows, type ModuleListShape} from "./module-list";

const props = defineProps<{context: ComponentViewContext; shape: ModuleListShape}>();

const port = useText();
const context = props.context;
const slots = MODULE_LISTS[props.shape];
const rows = computed(() => {
    const state = context.fields[slots.list] as {readonly value?: unknown; readonly notReducedElements?: readonly string[]} | undefined;
    return moduleListRows(props.shape, state?.value, {refNames: context.refNames, notReducedElements: state?.notReducedElements});
});
const editReason = computed(() => (context.blocked === null ? "" : port.t(context.blocked)));
/** 数量的路径（这个命名空间里的）：一项的子字段，就地改按地址写回（canon.revisions 输出 8）。 */
const countPath = (id: string): string => `${slots.list}[${id}].${slots.count ?? ""}`;
</script>

<template>
    <div class="min-w-0" :data-module-list="context.namespace">
        <ModuleList
            :shape="props.shape"
            :rows="rows"
            :edit-reason="editReason"
            :count-path="slots.count === undefined ? undefined : (id: string) => `${context.namespace}.${countPath(id)}`"
            @edit="(id: string) => context.listEdit?.(slots.list, id)"
            @remove="(id: string) => context.listRemove?.(slots.list, id)"
            @add="context.listAdd?.(slots.list)"
            @count="(id: string) => context.edit(countPath(id), {inline: true})"
            @open-entry="(id: string) => context.open({kind: 'entry', id})"
        >
            <template #editor="{id, anchor}">
                <component :is="context.FieldEditor" v-if="context.FieldEditor !== undefined" :path="countPath(id)" :anchor="anchor" />
            </template>
        </ModuleList>
    </div>
</template>
