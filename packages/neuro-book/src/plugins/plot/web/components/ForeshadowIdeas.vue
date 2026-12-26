<script setup lang="ts">
/**
 * 脉络轴右下角的“待排章”浮钮与向上展开的待排构想浮笺（docs/specs/plot/author-ui.md 输出 11）：还没排上章的伏笔收在这里，
 * 每条给一个建议章，可改章号后“落轴”（页面替它加一个节点）；也能从这里新建一条构想。
 *
 * 浮笺用 nb-ui 的 Popover 贴在浮钮上方（焦点、Esc、点外面关闭由它管），列表是 `ForeshadowIdeaList`。
 */
import {computed, shallowRef, watch} from "vue";

import {Button, Popover} from "@notnotype/nb-ui/components";

import type {AuthorName} from "../../core/author/knowing";
import type {UnplacedItem} from "../foreshadow-timeline";
import {useHubActive} from "../hub-pane";
import {usePlotText} from "../text";
import ForeshadowIdeaList from "./ForeshadowIdeaList.vue";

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
const hubActive = useHubActive("ledger");
watch(hubActive, (now) => {
    if (!now) open.value = false;
});
const disabledReason = computed(() => (props.blockedReason !== "" ? props.blockedReason : props.total === 0 ? text("timeline.noChapters") : ""));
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
        <ForeshadowIdeaList :items="items" :names="names" :total="total" :blocked-reason="blockedReason" :place="place" />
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
</style>
