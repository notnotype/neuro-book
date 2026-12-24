<script setup lang="ts">
import {Switch} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {CARD_GRANT_LEVEL} from "../../shared/card-client";
import type {CardGrant} from "../../shared/card-client";
import type {CardGrants} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import "../roleplay.css";

/** 逐项允许卡片界面的能力（同名 .md）。 */
const props = withDefaults(defineProps<{
    wants: readonly CardGrant[];
    grants: CardGrants;
    /** 能请模型写的几处的名字。 */
    slots?: readonly string[];
}>(), {slots: () => []});
const emit = defineEmits<{(e: "change", grant: CardGrant, on: boolean): void}>();

const text = useRoleplayText();
const groups = computed(() => ([1, 2] as const).map((level) => ({level, items: props.wants.filter((grant) => CARD_GRANT_LEVEL[grant] === level)})).filter((group) => group.items.length > 0));
const noteOf = (grant: CardGrant): string => (grant === "generate" && props.slots.length > 0 ? text("card.note.generateSlots", {names: props.slots.slice(0, 6).join("、")}) : text(`card.note.${grant}`));
</script>

<template>
    <div class="rp-grants">
        <section v-for="group in groups" :key="group.level" :aria-label="text(`card.level.${group.level}`)" :data-rp-grant-level="group.level">
            <h4 class="rp-grants__level">{{ text(`card.level.${group.level}`) }}</h4>
            <Switch
                v-for="grant in group.items"
                :key="grant"
                size="sm"
                class="rp-grants__item"
                label-position="start"
                :label="text(`card.can.${grant}`)"
                :description="noteOf(grant)"
                :model-value="grants[grant] === true"
                :data-rp-grant="grant"
                @update:model-value="(on: boolean) => emit('change', grant, on)"
            />
        </section>
    </div>
</template>

<style scoped>
.rp-grants {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.rp-grants__level {
    margin: 0 0 2px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.rp-grants__item {
    justify-content: space-between;
    width: 100%;
    padding: 7px 0;
}
</style>
