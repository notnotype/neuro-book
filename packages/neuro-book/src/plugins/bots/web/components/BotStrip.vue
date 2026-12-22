<script setup lang="ts">
/** “Bot”页顶上的一排 Bot（同名 .md）：选中的放在纸上，后面跟着“添一位”。 */
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

export interface BotStripItem {
    readonly id: string;
    readonly name: string;
    readonly avatar: string | null;
}

const props = defineProps<{
    items: readonly BotStripItem[];
    current: string;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "create"): void;
}>();

const t = useBotsPageText();
const root = ref<HTMLElement | null>(null);

const options = computed(() => props.items.map((item) => ({value: item.id, label: item.name})));
const avatarOf = (id: unknown): string | null => props.items.find((item) => item.id === id)?.avatar ?? null;

defineExpose({
    focusItem: (id: string) => root.value?.querySelector<HTMLElement>(`[data-value="${CSS.escape(id)}"]`)?.focus(),
});
</script>

<template>
    <div ref="root" class="bot-strip">
        <SegmentedControl
            :model-value="current"
            :options="options"
            :aria-label="t('page.strip')"
            size="touch"
            wrap
            item-class="max-w-[220px] flex-none gap-2.5 pl-1.5 pr-3.5"
            data-bot-strip
            @update:model-value="(id) => emit('select', String(id))"
        >
            <template #option-prefix="{option}">
                <BotAvatar :src="avatarOf(option.value)" :name="option.label ?? ''" :size="28" />
            </template>
        </SegmentedControl>
        <Button size="touch" variant="ghost" class="bot-strip__add" data-bot-create="strip" @click="emit('create')">
            <span class="bot-strip__plus" aria-hidden="true"><span class="i-lucide-plus" /></span>{{ t("page.add") }}
        </Button>
    </div>
</template>

<style scoped>
.bot-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
}

/* 和左边的头像一样大的一圈虚线：空着的一个位子。 */
.bot-strip__plus {
    display: grid;
    width: 28px;
    height: 28px;
    place-items: center;
    border: var(--border-w) dashed color-mix(in srgb, currentcolor 55%, transparent);
    border-radius: 50%;
}

.bot-strip__add {
    padding-inline: var(--space-2) var(--space-4);
}
</style>
