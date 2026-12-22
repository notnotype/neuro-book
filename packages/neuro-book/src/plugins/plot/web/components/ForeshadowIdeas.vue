<script setup lang="ts">
/**
 * 脉络轴右下角的“待排章”浮钮与向上展开的待排构想浮笺（docs/specs/plot/author-ui.md 输出 11）：还没排上章的伏笔收在这里，
 * 每条给一个建议章，可改章号后“落轴”（页面替它加一个节点）；也能从这里新建一条构想。
 *
 * 浮笺用 nb-ui 的 Popover 贴在浮钮上方（焦点、Esc、点外面关闭由它管）。落轴进行中的那一条按钮进入进行中，成功后这一条从列表里
 * 消失（页面重读后不再是待排）。
 */
import {computed, shallowRef, watch} from "vue";

import {Button, NumberInput, Popover} from "@notnotype/nb-ui/components";

import type {AuthorName} from "../../core/author/knowing";
import type {UnplacedItem} from "../foreshadow-timeline";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    items: readonly (UnplacedItem & {readonly suggested: number})[];
    names: Readonly<Record<string, AuthorName>>;
    /** 章数；0 时不能落轴。 */
    total: number;
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
    /** 落轴：resolve 失败原因或 null。 */
    place: (rowId: string, role: UnplacedItem["role"], chapter: number) => Promise<string | null>;
}>(), {
    blockedReason: "",
});

const emit = defineEmits<{
    (event: "create-idea"): void;
}>();

const text = usePlotText();
const open = shallowRef(false);
/** 每条改过的章号（NumberInput 给字符串）；没改过的用建议章。 */
const chosen = shallowRef<Readonly<Record<string, string>>>({});
const placing = shallowRef<string | null>(null);
const error = shallowRef("");

const keyOf = (item: UnplacedItem) => `${item.row.id}:${item.role}`;
const valueOf = (item: UnplacedItem & {readonly suggested: number}) => chosen.value[keyOf(item)] ?? String(item.suggested);
const chapterOf = (item: UnplacedItem & {readonly suggested: number}): number | null => {
    const value = Number(valueOf(item));
    return Number.isInteger(value) && value >= 1 && value <= props.total ? value : null;
};
const nameOf = (id: string) => props.names[id]?.name ?? id;
const disabledReason = computed(() => (props.blockedReason !== "" ? props.blockedReason : props.total === 0 ? text("timeline.noChapters") : ""));

watch(open, (value) => {
    if (!value) error.value = "";
});

const placeItem = async (item: UnplacedItem & {readonly suggested: number}): Promise<void> => {
    const chapter = chapterOf(item);
    if (chapter === null || placing.value !== null || disabledReason.value !== "") return;
    placing.value = keyOf(item);
    error.value = "";
    try {
        const failure = await props.place(item.row.id, item.role, chapter);
        if (failure !== null) error.value = failure;
        else {
            chosen.value = Object.fromEntries(Object.entries(chosen.value).filter(([key]) => key !== keyOf(item)));
        }
    } finally {
        placing.value = null;
    }
};
</script>

<template>
    <Popover
        :open="open"
        side="top"
        align="end"
        :side-offset="10"
        :title="text('timeline.unplaced.title')"
        :label="text('timeline.unplaced.title')"
        content-class="w-[min(428px,calc(100cqw-32px))] max-h-[min(440px,70svh)]"
        @update:open="(value: boolean) => (open = value)"
    >
        <template #trigger>
            <button type="button" class="fs-fab nb-ui-focus-ring-offset" :class="{'is-open': open}" :aria-expanded="open" data-fs-unplaced-fab>
                <span class="i-lucide-file-text size-4 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>{{ text("timeline.unplaced.fab") }}</span>
                <span class="fs-fab-count tabular-nums" data-fs-unplaced-count>{{ items.length }}</span>
                <span class="i-lucide-chevron-up fs-fab-caret size-4" aria-hidden="true" />
            </button>
        </template>
        <template #header-extra>
            <span class="tabular-nums">{{ text("timeline.unplaced.count", {count: items.length}) }}</span>
        </template>
        <div class="flex flex-col" data-fs-unplaced>
            <p v-if="items.length === 0" class="py-3 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("timeline.unplaced.empty") }}</p>
            <article v-for="item in items" :key="keyOf(item)" class="fs-idea" data-fs-unplaced-item :data-fs-unplaced-role="item.role">
                <div class="flex items-center justify-between gap-2">
                    <h4 class="min-w-0 truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">{{ nameOf(item.row.id) }}</h4>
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
        <template #footer-leading>
            <span v-if="disabledReason !== ''" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ disabledReason }}</span>
        </template>
        <template #footer>
            <Button size="sm" variant="ghost" :disabled="blockedReason !== ''" data-fs-unplaced-new @click="open = false; emit('create-idea')">
                <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                <span>{{ text("timeline.unplaced.newIdea") }}</span>
            </Button>
        </template>
    </Popover>
</template>

<style scoped>
.fs-fab {
    display: inline-flex;
    height: 36px;
    align-items: center;
    gap: 8px;
    padding: 0 12px 0 14px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    box-shadow: var(--elevation-popover);
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
        transform var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.fs-fab:hover,
.fs-fab.is-open {
    border-color: var(--accent-main);
}
.fs-fab:active {
    transform: scale(0.97);
}
.fs-fab-count {
    display: inline-flex;
    min-width: 20px;
    height: 20px;
    align-items: center;
    justify-content: center;
    padding: 0 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}
.fs-fab-caret {
    color: var(--text-muted);
    transition: transform var(--motion-base) var(--ease-layout);
}
.fs-fab.is-open .fs-fab-caret {
    transform: rotate(180deg);
}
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
.fs-idea-role {
    flex-shrink: 0;
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
</style>
