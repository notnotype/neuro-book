<script setup lang="ts">
/** 设置页里的一组（同名 .md）：组标题与右边的操作，下面一张卡片，里面一行一项，行与行之间一条细线。 */
import {computed, inject, onBeforeUnmount, watch} from "vue";

import {SETTINGS_SHARED_NOTE} from "./page-chrome";

defineOptions({name: "SettingsGroup"});

const props = withDefaults(defineProps<{
    /** 组标题；缺省没有标题，只有卡片。 */
    title?: string | null;
    /** 里面不是一行行的设置（自己画版面的内容）：不留左右内边距，也不画行间的线。 */
    bare?: boolean;
}>(), {title: null, bare: false});

const slots = defineSlots<{
    /** 卡片里的内容：每个直接子元素是一行。 */
    default(): unknown;
    /** 自定义组标题（例如带品牌图标的标题）；不给时显示 `title` 文字。 */
    title?(): unknown;
    /** 标题右边的操作；没有标题时也可以给。 */
    actions?(): unknown;
}>();

const hasTitle = computed(() => props.title !== null || slots.title !== undefined);
const note = inject(SETTINGS_SHARED_NOTE, null);
let release: (() => void) | null = null;
watch(hasTitle, (titled) => {
    release?.();
    release = titled ? (note?.take() ?? null) : null;
}, {immediate: true});
onBeforeUnmount(() => release?.());
const shared = computed(() => (hasTitle.value ? (note?.text.value ?? null) : null));
</script>

<template>
    <section class="settings-group" data-settings-card>
        <header v-if="hasTitle || $slots.actions !== undefined" class="settings-group__head">
            <h3 v-if="hasTitle" class="settings-group__title"><slot name="title">{{ title }}</slot></h3>
            <span v-if="shared !== null" class="settings-group__shared" data-settings-shared-note>{{ shared }}</span>
            <div v-if="$slots.actions !== undefined" class="settings-group__actions"><slot name="actions" /></div>
        </header>
        <div class="settings-group__card" :class="{'settings-group__card--bare': bare}"><slot /></div>
    </section>
</template>

<style scoped>
.settings-group {
    min-width: 0;
}

/* 标题贴着自己的卡片（10px），离上一组远（28px）：组与组的距离由 `.settings-group + .settings-group` 给。 */
.settings-group__head {
    display: flex;
    min-height: 36px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    margin-bottom: 10px;
}

.settings-group + .settings-group {
    margin-top: 28px;
}

.settings-group__title {
    min-width: 0;
    margin: 0;
    /* 组标题是框架，不供选字（nb-ui 规范的“文字能否选中”）；设置项自己的名字与说明可选。 */
    user-select: none;
    font-size: 15px;
    font-weight: var(--weight-strong);
    line-height: 22px;
    color: var(--text-main);
}

.settings-group__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
    margin-left: auto;
}

.settings-group__shared {
    flex: none;
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.settings-group__shared + .settings-group__actions {
    margin-left: 0;
}

/* 单行输入按卡片的宽度收窄（SettingsListSection），卡片是它的尺寸容器。 */
.settings-group__card {
    container-type: inline-size;
    padding-inline: var(--space-6);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.settings-group__card--bare {
    padding-inline: 0;
}

.settings-group__card:not(.settings-group__card--bare) > :deep(* + *) {
    border-top: var(--border-w) solid var(--divider);
}
</style>
