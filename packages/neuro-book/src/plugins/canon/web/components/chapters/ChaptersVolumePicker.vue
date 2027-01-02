<script setup lang="ts">
/** 从目录的标题打开的选卷菜单（`ChaptersView.md` 的“选卷”）：全部与每一卷，带章数。选了哪一卷、开着没有由 `ChaptersView` 管。 */
import {OverlayScrollbar, Popover} from "@notnotype/nb-ui/components";
import {computed, nextTick, shallowRef, useId, useTemplateRef, watch} from "vue";

import {useCanonText} from "../../text";
import {volumeLabel} from "./chapters-outline";

const props = defineProps<{
    volumes: readonly {readonly key: string; readonly title: string; readonly count: number}[];
    /** 全书章数。 */
    total: number;
    /** null 是“全部”。 */
    picked: string | null;
    open: boolean;
    /** 贴着标题打开；关闭以后焦点还给它。 */
    anchor: HTMLElement | null;
}>();
const emit = defineEmits<{
    (event: "pick", key: string | null): void;
    (event: "update:open", open: boolean): void;
}>();

/** 多于这么多卷时顶上有一格搜索：再多就要滚着找了。 */
const SEARCH_FROM = 9;

const text = useCanonText();
const uid = useId();
const query = shallowRef("");
const searchable = computed(() => props.volumes.length >= SEARCH_FROM);
const options = computed<readonly {readonly key: string | null; readonly title: string; readonly count: number}[]>(() => {
    const asked = searchable.value ? query.value.trim().toLowerCase() : "";
    const volumes = props.volumes.map((volume) => ({...volume, title: volumeLabel(volume.title), raw: volume.title})).filter((volume) => [volume.title, volume.raw].some((title) => title.toLowerCase().includes(asked)));
    return asked === "" ? [{key: null, title: text("chapterOutline.allVolumes"), count: props.total}, ...volumes] : volumes;
});

/** 高亮的那一项：焦点一直在搜索框或列表上，高亮经 `aria-activedescendant` 交给读屏。 */
const at = shallowRef(0);
const optionId = (index: number): string => `${uid}-${String(index)}`;
const list = useTemplateRef<HTMLElement>("list");
function show(index: number): void {
    at.value = index;
    void nextTick(() => list.value?.querySelector("[data-highlighted]")?.scrollIntoView?.({block: "nearest"}));
}
watch(() => props.open, (open) => {
    if (!open) return;
    query.value = "";
    at.value = Math.max(0, options.value.findIndex((option) => option.key === props.picked));
}, {immediate: true});
// 浮层的内容在打开之后才挂上：等列表出现了再把选中的那一卷滚进来。
watch(list, (box) => {
    if (box !== null) show(at.value);
}, {flush: "post"});
watch(query, () => show(0));

function pick(key: string | null): void {
    emit("pick", key);
    emit("update:open", false);
}
function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || options.value.length === 0) return;
    const last = options.value.length - 1;
    if (event.key === "ArrowDown") show(at.value >= last ? 0 : at.value + 1);
    else if (event.key === "ArrowUp") show(at.value <= 0 ? last : at.value - 1);
    else if (event.key === "Enter") pick(options.value[at.value]!.key);
    else if (!searchable.value && event.key === "Home") show(0);
    else if (!searchable.value && event.key === "End") show(last);
    else return;
    event.preventDefault();
}
</script>

<template>
    <Popover :open="props.open" :anchor="props.anchor" align="start" :label="text('chapterOutline.volumes')" content-class="w-[260px] p-1" data-chapters-volumes @update:open="(open) => emit('update:open', open)">
        <div class="chapters-volumes" @keydown="onKeydown">
            <input
                v-if="searchable"
                v-model="query"
                type="text"
                class="chapters-volumes__search nb-ui-native-input"
                role="combobox"
                aria-expanded="true"
                autocomplete="off"
                spellcheck="false"
                :aria-controls="uid"
                :aria-activedescendant="options.length === 0 ? undefined : optionId(at)"
                :aria-label="text('chapterOutline.volumeSearch')"
                :placeholder="text('chapterOutline.volumeSearch')"
                data-chapters-volume-search
            />
            <div class="chapters-volumes__main">
                <div
                    :id="uid"
                    ref="list"
                    class="chapters-volumes__list"
                    role="listbox"
                    :tabindex="searchable ? -1 : 0"
                    :aria-label="text('chapterOutline.volumes')"
                    :aria-activedescendant="searchable || options.length === 0 ? undefined : optionId(at)"
                >
                    <div
                        v-for="(option, index) in options"
                        :id="optionId(index)"
                        :key="option.key ?? ''"
                        class="nb-ui-menu-item chapters-volumes__item"
                        role="option"
                        :aria-selected="option.key === props.picked"
                        :data-highlighted="index === at ? '' : undefined"
                        :title="option.title"
                        data-chapters-volume
                        @mousedown.prevent
                        @pointermove="at = index"
                        @click="pick(option.key)"
                    >
                        <span class="chapters-volumes__check i-lucide-check" aria-hidden="true"></span>
                        <span class="chapters-volumes__title">{{ option.title }}</span>
                        <span class="chapters-volumes__count">{{ text("chapterOutline.volumeChapters", {count: option.count}) }}</span>
                    </div>
                </div>
                <OverlayScrollbar :target="list" />
            </div>
            <p v-if="options.length === 0" class="chapters-volumes__none" role="status">{{ text("chapterOutline.volumeNone") }}</p>
        </div>
    </Popover>
</template>

<style scoped>
.chapters-volumes {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.chapters-volumes__search {
    height: 30px;
    padding-inline: 10px;
    border-radius: var(--radius-button-md);
    background: var(--bg-input);
    box-shadow: 0 0 0 1px var(--border-color);
    color: var(--text-main);
    font-size: var(--text-xs);
    outline: none;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.chapters-volumes__search:focus {
    box-shadow: 0 0 0 2px var(--accent-main);
}

.chapters-volumes__search::placeholder {
    color: var(--text-muted);
}

.chapters-volumes__main {
    position: relative;
}

/* 露出半行，看得出还能滚。 */
.chapters-volumes__list {
    max-height: min(calc(var(--menu-item-h, 30px) * 9.5), 60vh);
    overflow-y: auto;
    outline: none;
    scrollbar-width: none;
}

.chapters-volumes__check {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-text);
    opacity: 0;
}

.chapters-volumes__item[aria-selected="true"] > .chapters-volumes__check {
    opacity: 1;
}

.chapters-volumes__title {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.chapters-volumes__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.chapters-volumes__none {
    margin: 0;
    padding: 10px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
