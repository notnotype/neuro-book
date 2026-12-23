<script setup lang="ts">
/**
 * 待排构想的列表（docs/specs/plot/author-ui.md 输出 11）：还没排上章的伏笔一条一行，每条给一个建议章，可改章号后“落轴”。脉络轴的
 * 待排浮笺与编排景右岛的“伏笔构想”共用；放在哪、头脚写什么由外面定。
 *
 * 落轴进行中的那一条按钮进入进行中，成功后这一条从列表里消失（页面重读后不再是待排）。给了 `open` 时名字是按钮，点了打开编辑抽屉。
 */
import {computed, shallowRef} from "vue";

import {Button, NumberInput} from "@notnotype/nb-ui/components";

import type {AuthorName} from "../../core/author/knowing";
import type {UnplacedItem} from "../foreshadow-timeline";
import {usePlotText} from "../text";

type Item = UnplacedItem & {readonly suggested: number};

const props = withDefaults(defineProps<{
    items: readonly Item[];
    names: Readonly<Record<string, AuthorName>>;
    /** 章数；0 时不能落轴。 */
    total: number;
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
    /** 落轴：resolve 失败原因或 null。 */
    place: (rowId: string, role: UnplacedItem["role"], chapter: number) => Promise<string | null>;
    /** 打开一条的编辑抽屉。 */
    open?: ((rowId: string) => void) | null;
}>(), {
    blockedReason: "",
    open: null,
});

const text = usePlotText();
/** 每条改过的章号（NumberInput 给字符串）；没改过的用建议章。 */
const chosen = shallowRef<Readonly<Record<string, string>>>({});
const placing = shallowRef<string | null>(null);
const error = shallowRef("");

const keyOf = (item: UnplacedItem) => `${item.row.id}:${item.role}`;
const valueOf = (item: Item) => chosen.value[keyOf(item)] ?? String(item.suggested);
const chapterOf = (item: Item): number | null => {
    const value = Number(valueOf(item));
    return Number.isInteger(value) && value >= 1 && value <= props.total ? value : null;
};
const nameOf = (id: string) => props.names[id]?.name ?? id;
const disabledReason = computed(() => (props.blockedReason !== "" ? props.blockedReason : props.total === 0 ? text("timeline.noChapters") : ""));

const placeItem = async (item: Item): Promise<void> => {
    const chapter = chapterOf(item);
    if (chapter === null || placing.value !== null || disabledReason.value !== "") return;
    placing.value = keyOf(item);
    error.value = "";
    try {
        const failure = await props.place(item.row.id, item.role, chapter);
        if (failure !== null) error.value = failure;
        else chosen.value = Object.fromEntries(Object.entries(chosen.value).filter(([key]) => key !== keyOf(item)));
    } finally {
        placing.value = null;
    }
};
</script>

<template>
    <div class="flex flex-col" data-fs-unplaced>
        <p v-if="items.length === 0" class="py-3 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("timeline.unplaced.empty") }}</p>
        <article v-for="item in items" :key="keyOf(item)" class="fs-idea" data-fs-unplaced-item :data-fs-unplaced-role="item.role">
            <div class="flex items-center justify-between gap-2">
                <h4 class="min-w-0 truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                    <button v-if="open !== null" type="button" class="fs-idea-name nb-ui-focus-ring-inset" data-fs-unplaced-open @click="open(item.row.id)">{{ nameOf(item.row.id) }}</button>
                    <template v-else>{{ nameOf(item.row.id) }}</template>
                </h4>
                <span class="fs-idea-role">{{ text(item.role === "plant" ? "timeline.unplaced.plant" : "timeline.unplaced.payoff") }}</span>
            </div>
            <div class="flex items-center justify-end gap-2">
                <span class="whitespace-nowrap text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("timeline.unplaced.chapter") }}</span>
                <!-- NumberInput 的根是全宽的槽，宽度由外面这层给。 -->
                <div class="w-28 shrink-0">
                    <NumberInput
                        size="sm"
                        min="1"
                        :max="String(Math.max(1, total))"
                        :model-value="valueOf(item)"
                        :disabled="disabledReason !== '' || placing !== null"
                        :invalid="chapterOf(item) === null"
                        :aria-label="text('timeline.unplaced.chapter')"
                        data-fs-unplaced-chapter
                        @update:model-value="(value: string) => (chosen = {...chosen, [keyOf(item)]: value})"
                        @submit="placeItem(item)"
                    />
                </div>
                <Button
                    size="sm"
                    variant="secondary"
                    :loading="placing === keyOf(item)"
                    :disabled="disabledReason !== '' || chapterOf(item) === null || (placing !== null && placing !== keyOf(item))"
                    :title="disabledReason || undefined"
                    data-fs-unplaced-place
                    @click="placeItem(item)"
                >{{ text("timeline.unplaced.place") }}</Button>
            </div>
        </article>
        <p role="alert" class="min-h-0 text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ error }}</p>
    </div>
</template>

<style scoped>
.fs-idea {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 0;
    border-bottom: 1px solid var(--divider);
}
.fs-idea:last-of-type {
    border-bottom: 0;
}
.fs-idea-name {
    max-width: 100%;
    overflow: hidden;
    border-radius: var(--radius-inline);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.fs-idea-name:hover {
    color: var(--accent-text);
}
.fs-idea-role {
    flex-shrink: 0;
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
</style>
