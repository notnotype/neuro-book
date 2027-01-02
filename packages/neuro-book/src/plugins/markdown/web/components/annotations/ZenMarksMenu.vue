<script setup lang="ts">
/** 禅模式顶条的“标记”弹层（同名 .md）：一个临时的总开关，下面几个和平时是同一份的开关。只显示与发事件。 */
import {Popover, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";
import "nbook/shared/zen-popover.css";

import type zhCN from "../../../locales/zh-CN.json";
import type {AnnotationRow} from "../../parts/annotations/useAnnotations";

const props = defineProps<{
    /** 全部标记暂时收着。 */
    hidden: boolean;
    rows: ReadonlyArray<AnnotationRow>;
    /** 这个标签页的随手总开关。 */
    shown: boolean;
    commentsShown: boolean;
    /** 这一章有几条批注。 */
    comments: number;
    /** 上一次没写进设置。 */
    failed: boolean;
}>();
const emit = defineEmits<{"update:hidden": [hidden: boolean]; open: [open: boolean]; toggle: [ids: ReadonlyArray<string>, on: boolean]; toggleComments: [on: boolean]; settings: []}>();
defineSlots<{trigger?(props: {menu: boolean}): unknown}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");

const open = ref(false);
watch(open, (value) => emit("open", value));

interface Row {
    readonly key: string;
    readonly ids: ReadonlyArray<string>;
    readonly title: string;
    readonly description: string | undefined;
    readonly on: boolean;
}
const isOn = (row: AnnotationRow): boolean => row.enabled && !row.hidden && props.shown;
/** 行下的提醒（`note`）有好几类，作者眼里是一件事：并成一个开关，有一类开着就算开着。 */
const isNote = (row: AnnotationRow): boolean => (row.declaration.channel as string) === "note";
const list = computed((): ReadonlyArray<Row> => {
    const notes = props.rows.filter(isNote);
    return [
        ...props.rows.filter((row) => !isNote(row)).map((row): Row => {
            const {described, title} = row.declaration;
            return {key: row.id, ids: [row.id], title: port.t(described?.title ?? title), description: described === undefined ? undefined : port.t(described.description), on: isOn(row)};
        }),
        ...(notes.length === 0 ? [] : [{key: "notes", ids: notes.map((row) => row.id), title: t("annotations.zen.notes"), description: t("annotations.zen.notesHint"), on: notes.some(isOn)}]),
    ];
});

function settings(): void {
    open.value = false;
    emit("settings");
}
</script>

<template>
    <Popover v-model:open="open" align="end" :side-offset="8" :label="t('annotations.zen.label')" content-class="zen-popover">
        <template #trigger><slot name="trigger" :menu="true" /></template>
        <div data-zen-marks-menu>
            <Switch class="zen-popover__switch" size="compact" label-position="start" :model-value="hidden" :label="t('annotations.zen.hideAll')" :description="t('annotations.zen.hideAllHint')" data-zen-marks-all @update:model-value="(value) => emit('update:hidden', value)" />
            <div class="zen-popover__gap"></div>
            <h3 class="zen-popover__title">{{ t("annotations.zen.usual") }}</h3>
            <Switch v-for="row in list" :key="row.key" class="zen-popover__switch" size="compact" label-position="start" :model-value="row.on" :label="row.title" :description="row.description" :data-dim="hidden ? '' : undefined" :data-zen-marks-row="row.key" @update:model-value="(value) => emit('toggle', row.ids, value)" />
            <Switch class="zen-popover__switch" size="compact" label-position="start" :model-value="commentsShown" :label="t('annotations.zen.comments')" :description="comments === 0 ? t('annotations.zen.commentsNone') : t('annotations.zen.commentsHint', {count: comments})" :data-dim="hidden ? '' : undefined" data-zen-marks-row="comments" @update:model-value="(value) => emit('toggleComments', value)" />
            <p v-if="failed" class="zen-popover__note" role="alert">{{ t("annotations.menu.saveFailed") }}</p>
            <div class="zen-popover__gap"></div>
            <button type="button" class="zen-popover__link nb-ui-focus-ring-inset" data-zen-marks-settings @click="settings">
                <span class="i-lucide-settings" aria-hidden="true"></span>
                {{ t("annotations.zen.settings") }}
            </button>
        </div>
    </Popover>
</template>
