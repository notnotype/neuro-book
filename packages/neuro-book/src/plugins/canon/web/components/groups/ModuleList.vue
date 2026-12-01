<script setup lang="ts">
/**
 * 技能、物品栏、关系三个分页的展示层（同名 .md，docs/specs/canon/author-ui.md 输出 58）：一行一项的列表。只收属性、发事件；
 * 改一项、去掉、添加的对话框与数量的就地改归绑定层（`ModuleListView`）。
 */
import {shallowRef} from "vue";

import {Button, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import {keyedShape, type ModuleListRow, type ModuleListShape} from "./module-list";

const props = withDefaults(defineProps<{
    shape: ModuleListShape;
    rows: readonly ModuleListRow[];
    /** 写不了的原因：按钮不可用、悬停写它；可以写时为空。 */
    editReason?: string;
    /** 数量按钮的 `data-edit`（完整路径），宿主保存以后按它把焦点还回来。 */
    countPath?: (id: string) => string;
}>(), {editReason: "", countPath: undefined});

const emit = defineEmits<{
    (event: "edit", id: string): void;
    (event: "remove", id: string): void;
    (event: "add"): void;
    (event: "count", id: string, anchor: HTMLElement): void;
    (event: "open-entry", id: string): void;
}>();

defineSlots<{
    /** 数量的就地改编辑器（浮层，锚在 `anchor`）。 */
    editor?(props: {id: string; anchor: HTMLElement | null}): unknown;
}>();

const text = useCanonText();
const blocked = (): boolean => props.editReason !== "";
const anchors = shallowRef<Record<string, HTMLElement | null>>({});
const keep = (id: string) => (element: unknown) => {
    const next = element as HTMLElement | null;
    if (anchors.value[id] === next) return;
    anchors.value = {...anchors.value, [id]: next};
};
/** 数量：1 与未知那一格常驻占位、平时透明（`--quiet`），指着或焦点在这一行时淡出。 */
const countText = (count: number | null | undefined): string => (count === null || count === undefined ? "—" : `×${count.toLocaleString("zh-CN")}`);
const quietCount = (count: number | null | undefined): boolean => count === null || count === undefined || count === 1;
const menu = [{id: "edit", label: text("moduleList.edit")}, {id: "remove", label: text("moduleList.remove"), tone: "danger" as const}];
</script>

<template>
    <div class="module-list" :class="`module-list--${props.shape}`">
        <!-- 空着与有内容之间换的时候原地淡入淡出（第一项加上、最后一项去掉）。 -->
        <Transition name="module-list-swap" mode="out-in">
        <p v-if="props.rows.length === 0" class="module-list__empty" data-list-empty>{{ text(`moduleList.empty.${props.shape}`) }}</p>
        <TransitionGroup v-else tag="ul" name="module-list-row" class="module-list__rows">
            <li v-for="row in props.rows" :key="row.id" class="module-list__row" :data-element="row.id">
                <div class="module-list__head">
                    <template v-if="keyedShape(props.shape)">
                        <button type="button" class="module-list__target nb-ui-focus-ring" :title="row.name" :data-open-entry="row.id" @click="emit('open-entry', row.id)">{{ row.name }}</button>
                        <button
                            type="button"
                            class="module-list__name module-list__name--plain nb-ui-focus-ring"
                            :class="{'module-list__name--empty': row.tag === null || row.tag === undefined}"
                            :disabled="blocked()"
                            :title="props.editReason || undefined"
                            :aria-label="text('moduleList.editItem', {name: row.name})"
                            :data-edit-element="row.id"
                            @click="emit('edit', row.id)"
                        >{{ row.tag ?? text(props.shape === "rel" ? "moduleList.noRelation" : "moduleList.noPosition") }}</button>
                    </template>
                    <template v-else>
                        <button
                            type="button"
                            class="module-list__name nb-ui-focus-ring"
                            :disabled="blocked()"
                            :title="props.editReason || row.name"
                            :aria-label="text('moduleList.editItem', {name: row.name})"
                            :data-edit-element="row.id"
                            @click="emit('edit', row.id)"
                        >{{ row.name }}</button>
                        <span v-if="props.shape === 'skill' && row.tag" class="module-list__tag" :title="row.tag">{{ row.tag }}</span>
                        <span v-if="props.shape === 'bag' && row.note" class="module-list__inline-note" :title="row.note">{{ row.note }}</span>
                    </template>
                    <span class="module-list__end">
                        <span v-if="props.shape === 'skill' && row.cost" class="module-list__cost" :title="row.cost">{{ row.cost }}</span>
                        <template v-if="props.shape === 'bag'">
                            <button
                                :ref="keep(row.id)"
                                type="button"
                                class="module-list__count nb-ui-focus-ring"
                                :class="{'module-list__count--quiet': quietCount(row.count)}"
                                :disabled="blocked()"
                                :title="props.editReason || undefined"
                                :aria-label="text('moduleList.count', {name: row.name, count: row.count === null || row.count === undefined ? text('moduleList.unknown') : String(row.count)})"
                                :data-count="row.id"
                                :data-edit="props.countPath?.(row.id)"
                                :data-shown="quietCount(row.count) ? countText(row.count) : undefined"
                                @click="emit('count', row.id, $event.currentTarget as HTMLElement)"
                            >{{ quietCount(row.count) ? "" : countText(row.count) }}</button>
                            <slot name="editor" :id="row.id" :anchor="anchors[row.id] ?? null" />
                        </template>
                        <DropdownMenu
                            :items="menu"
                            :disabled="blocked()"
                            @select="(action: string) => (action === 'edit' ? emit('edit', row.id) : emit('remove', row.id))"
                        >
                            <IconButton size="sm" icon-class="i-lucide-ellipsis" :title="props.editReason || undefined" :aria-label="text('moduleList.more', {name: row.name})" :data-more="row.id" />
                        </DropdownMenu>
                    </span>
                </div>
                <p v-if="props.shape !== 'bag' && row.note" class="module-list__note">{{ row.note }}</p>
            </li>
        </TransitionGroup>
        </Transition>
        <Button size="sm" variant="ghost" class="module-list__add" :disabled="blocked()" :title="props.editReason || undefined" data-list-add @click="emit('add')">
            <span class="i-lucide-plus size-3.5" aria-hidden="true" />{{ text(`moduleList.add.${props.shape}`) }}
        </Button>
    </div>
</template>

<style scoped>
.module-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    font-size: var(--text-sm);
}
.module-list__rows {
    position: relative;
    margin: 0;
    padding: 0;
    list-style: none;
}
.module-list__row {
    padding: 0.5rem 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.module-list__head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: 1.75rem;
}
.module-list__name,
.module-list__target {
    flex-shrink: 0;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0.125rem 0.25rem;
    margin-left: -0.25rem;
    border-radius: var(--radius-control);
    text-align: left;
    transition: background var(--motion-fast) var(--ease-layout);
}
.module-list__name {
    font-weight: 600;
    color: var(--text-main);
}
.module-list__name--plain {
    font-weight: 400;
    margin-left: 0;
}
.module-list__name--empty {
    color: var(--text-muted);
}
.module-list__target {
    min-width: 6rem;
    font-weight: 600;
    color: var(--accent-text);
}
.module-list__name:not(:disabled):hover,
.module-list__target:hover,
.module-list__count:not(:disabled):hover {
    background: var(--bg-hover);
}
/* 等级与消耗是作者写的短词，写长了截断、悬停看全文，不把一行撑出内容列。 */
.module-list__tag,
.module-list__cost {
    min-width: 0;
    max-width: 12em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.module-list__tag {
    color: var(--text-secondary);
}
.module-list__inline-note {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}
.module-list__end {
    display: flex;
    flex-shrink: 1;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
}
.module-list__cost {
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}
.module-list__count {
    min-width: 2.5rem;
    min-height: 1.5rem;
    padding: 0 0.25rem;
    border-radius: var(--radius-control);
    text-align: right;
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
    transition: background var(--motion-fast) var(--ease-layout);
}
/*
 * 1 与未知不写（按钮里没有字，读屏名照样写数量）：那一格占着位，指着这一行或焦点在行里时淡出“×1”“—”（`data-shown`），仍可点。
 */
.module-list__count--quiet {
    color: var(--text-muted);
}
.module-list__count--quiet::before {
    content: attr(data-shown);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.module-list__row:hover .module-list__count--quiet::before,
.module-list__row:focus-within .module-list__count--quiet::before {
    opacity: 1;
}
/* 没有悬停的设备（触屏）上常显，不然找不到改数量的入口。 */
@media (hover: none) {
    .module-list__count--quiet::before {
        opacity: 1;
    }
}
.module-list__note {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.module-list__empty {
    padding: 0.5rem 0;
    color: var(--text-muted);
}
.module-list__add {
    align-self: flex-start;
}
/* 空着与有内容之间换：只淡入淡出，原地换，不位移（“从无到有”不是从哪一边来）。 */
.module-list-swap-enter-active,
.module-list-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.module-list-swap-enter-from,
.module-list-swap-leave-to {
    opacity: 0;
}
.module-list-row-enter-active,
.module-list-row-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.module-list-row-enter-from,
.module-list-row-leave-to {
    opacity: 0;
    transform: scale(0.97);
}
.module-list-row-leave-active {
    position: absolute;
    width: 100%;
}
.module-list-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
@media (prefers-reduced-motion: reduce) {
    .module-list-row-enter-active,
    .module-list-row-leave-active,
    .module-list-row-move,
    .module-list-swap-enter-active,
    .module-list-swap-leave-active,
    .module-list__count,
    .module-list__count--quiet::before {
        transition: none;
    }
}
</style>
