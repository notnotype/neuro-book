<script setup lang="ts">
/** 文件视图里按名称找到的文件（同名 .md）：替换树显示，一行一个；点了先看看，回车打开第一个由头上的查找框发起。 */
import {computed} from "vue";

import FileIcon from "nbook/ui/file-icons/FileIcon.vue";
import "nbook/ui/sidebar/sidebar-paper.css";

import type {FileFindState} from "../file-find";
import {fileIconOf} from "../icons/file-icons";
import {useExplorerText} from "../text";

const props = defineProps<{state: FileFindState}>();
const emit = defineEmits<{
    (event: "open", address: string, keep: boolean): void;
}>();

const text = useExplorerText();
const wanted = computed(() => props.state.query.trim().toLowerCase());
const iconOf = (name: string) => fileIconOf({kind: "file", name, folder: null, expanded: false, node: false, body: false});
/** 命中的那一段标亮；命中的是路径而不是名字时原样写。 */
const parts = (name: string): readonly [string, string, string] => {
    const at = name.toLowerCase().indexOf(wanted.value);
    return at < 0 || wanted.value === "" ? [name, "", ""] : [name.slice(0, at), name.slice(at, at + wanted.value.length), name.slice(at + wanted.value.length)];
};
</script>

<template>
    <div class="file-matches" data-file-matches>
        <div v-if="props.state.failed || props.state.matches?.length === 0" class="file-matches__none" role="status" data-file-matches-none>
            <p class="file-matches__title">{{ text(props.state.failed ? "find.failed" : "find.none", {query: props.state.query.trim()}) }}</p>
            <p v-if="!props.state.failed" class="file-matches__hint">{{ text("find.scope") }}</p>
        </div>
        <template v-else-if="props.state.matches !== null">
            <ul class="file-matches__list">
                <li v-for="match in props.state.matches" :key="match.address">
                    <button type="button" class="file-matches__row nb-ui-focus-ring-inset" :title="match.address" data-file-match @click="emit('open', match.address, false)" @dblclick="emit('open', match.address, true)">
                        <FileIcon v-if="iconOf(match.name)" :icon="iconOf(match.name)!" />
                        <span class="file-matches__name">{{ parts(match.name)[0] }}<mark v-if="parts(match.name)[1] !== ''" class="file-matches__hit">{{ parts(match.name)[1] }}</mark>{{ parts(match.name)[2] }}</span>
                        <span class="file-matches__folder">{{ match.folder }}</span>
                    </button>
                </li>
            </ul>
            <p class="file-matches__count" role="status">{{ text(props.state.truncated ? "find.countMore" : "find.count", {count: props.state.matches.length}) }}</p>
        </template>
    </div>
</template>

<style scoped>
.file-matches {
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 12px;
}

.file-matches__list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.file-matches__row {
    display: flex;
    width: 100%;
    height: 30px;
    align-items: center;
    gap: 8px;
    padding-inline: 8px;
    border-radius: 9px;
    font-size: var(--text-sm);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.file-matches__row:hover {
    background: var(--side-hover);
}

.file-matches__name {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.file-matches__folder {
    min-width: 0;
    flex: 1 1 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.file-matches__hit {
    border-radius: 2px;
    background: color-mix(in srgb, var(--status-warning) 26%, transparent);
    color: inherit;
}

.file-matches__count {
    margin: 0;
    padding: 6px 8px 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.file-matches__none {
    display: grid;
    gap: 8px;
    justify-items: center;
    padding: 40px 14px;
    text-align: center;
}

.file-matches__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.file-matches__hint {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
