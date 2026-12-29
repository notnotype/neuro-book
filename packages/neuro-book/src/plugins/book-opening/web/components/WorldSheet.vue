<script setup lang="ts">
/** 初筑世界（同名 .md）：地貌、规矩与代价、故事的舞台。每一条都是能直接改的字；指到一条规矩，星球外面它那道轨道就亮。 */
import {Button, ChoiceGroup, IconButton, Textarea, Tooltip} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, ChoiceGroupValue} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import {addPlace, addRule, editPlace, editRule, MAX_PLACES, MAX_RULES, releaseItem, removeItem, settleItemOffer} from "../draft";
import type {Opening} from "../opening";
import {BIOMES} from "../seeds/genres";
import type {Biome} from "../seeds/genres";
import {useBookOpeningText} from "../text";

defineOptions({name: "WorldSheet"});

const props = defineProps<{opening: Opening}>();
const emit = defineEmits<{light: [rule: string | null]}>();
const text = useBookOpeningText();
const root = ref<HTMLElement | null>(null);
const draft = computed(() => props.opening.draft);
const biome = computed(() => draft.value.biome);
const biomeOptions = computed<ChoiceGroupOption[]>(() =>
    BIOMES.map((id) => ({value: id, label: text(`world.biomes.${id}`)})),
);
function onBiome(value: ChoiceGroupValue): void {
    if (typeof value === "string" && BIOMES.includes(value as Biome)) {
        props.opening.draft.biome = value as Biome;
    }
}

async function add(kind: "rule" | "place"): Promise<void> {
    const added = kind === "rule" ? addRule(props.opening.draft, {name: "", text: "", cost: ""}, "human") : addPlace(props.opening.draft, {name: "", text: ""}, "human");
    if (added === null) return;
    await nextTick();
    root.value?.querySelector<HTMLElement>(`[data-item="${added.id}"] textarea`)?.focus();
}
const single = (value: string): string => value.replaceAll("\n", "");
</script>

<template>
    <div ref="root" class="world">
        <ChoiceGroup :model-value="biome" class="biomes" size="sm" :aria-label="text('world.biome')" :options="biomeOptions" data-world-biome @update:model-value="onBiome" />

        <section class="group" data-world-rules>
            <h3 class="group-name">{{ text("world.rules") }}</h3>
            <p v-if="draft.rules.length === 0" class="empty">{{ opening.thinking.value ? text("world.drafting") : text("world.empty") }}</p>
            <article v-for="rule in draft.rules" :key="rule.id" class="item" :data-item="rule.id" data-rule @pointerenter="emit('light', rule.id)" @pointerleave="emit('light', null)" @focusin="emit('light', rule.id)" @focusout="emit('light', null)">
                <div class="item-head">
                    <Textarea class="item-name" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="2" line-height="1.5" :maxlength="80" :model-value="rule.name" :placeholder="text('world.ruleName')" :aria-label="text('world.ruleName')" @update:model-value="editRule(opening.draft, rule.id, {name: single($event)})" />
                    <Tooltip v-if="rule.by === 'human'" :text="text('field.release')">
                        <IconButton size="xs" variant="accent" icon-class="i-lucide-feather" :aria-label="text('field.mine')" @click="releaseItem(opening.draft, 'rules', rule.id)" />
                    </Tooltip>
                    <IconButton size="xs" icon-class="i-lucide-x" :title="text('world.removeRule')" data-item-remove @click="removeItem(opening.draft, 'rules', rule.id)" />
                </div>
                <Textarea class="item-text" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="6" line-height="1.7" :maxlength="500" :model-value="rule.text" :placeholder="text('world.ruleText')" :aria-label="text('world.ruleText')" @update:model-value="editRule(opening.draft, rule.id, {text: $event})" />
                <div class="cost">
                    <span class="cost-name" aria-hidden="true">{{ text("world.ruleCost") }}</span>
                    <Textarea class="item-cost" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="1.7" :maxlength="300" :model-value="rule.cost" :aria-label="text('world.ruleCost')" @update:model-value="editRule(opening.draft, rule.id, {cost: $event})" />
                </div>
                <div v-if="rule.offer !== null" class="offer" data-field-offer>
                    <p><b>{{ rule.offer.name }}</b>{{ rule.offer.text }}<span v-if="rule.offer.cost !== ''" class="offer-cost">{{ text("world.ruleCost") }} · {{ rule.offer.cost }}</span></p>
                    <div class="offer-actions">
                        <Button size="sm" variant="ghost" @click="settleItemOffer(opening.draft, 'rules', rule.id, false)">{{ text("field.drop") }}</Button>
                        <Button size="sm" variant="secondary" @click="settleItemOffer(opening.draft, 'rules', rule.id, true)">{{ text("field.take") }}</Button>
                    </div>
                </div>
            </article>
            <Button v-if="draft.rules.length < MAX_RULES" class="add" size="sm" variant="ghost" icon-class="i-lucide-plus" data-add-rule @click="add('rule')">{{ text("world.addRule") }}</Button>
        </section>

        <section class="group" data-world-places>
            <h3 class="group-name">{{ text("world.places") }}</h3>
            <article v-for="place in draft.places" :key="place.id" class="item" :data-item="place.id" data-place>
                <div class="item-head">
                    <Textarea class="item-name" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="2" line-height="1.5" :maxlength="80" :model-value="place.name" :placeholder="text('world.placeName')" :aria-label="text('world.placeName')" @update:model-value="editPlace(opening.draft, place.id, {name: single($event)})" />
                    <IconButton size="xs" icon-class="i-lucide-x" :title="text('world.removePlace')" data-item-remove @click="removeItem(opening.draft, 'places', place.id)" />
                </div>
                <Textarea class="item-text" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="6" line-height="1.7" :maxlength="500" :model-value="place.text" :placeholder="text('world.placeText')" :aria-label="text('world.placeText')" @update:model-value="editPlace(opening.draft, place.id, {text: $event})" />
            </article>
            <Button v-if="draft.places.length < MAX_PLACES" class="add" size="sm" variant="ghost" icon-class="i-lucide-plus" data-add-place @click="add('place')">{{ text("world.addPlace") }}</Button>
        </section>
    </div>
</template>

<style scoped>
.world {
    display: grid;
    gap: var(--space-7);
}

.biomes {
    justify-self: start;
    max-width: 100%;
}

.group {
    display: grid;
}

.group-name {
    margin: 0 0 var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
}

.item {
    display: grid;
    gap: 2px;
    margin: 0 calc(-1 * var(--space-5));
    padding: var(--space-5);
    border-top: 1px solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-spring);
}

.item:hover,
.item:focus-within {
    background: var(--bg-hover);
}

.item-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.item-head > :deep(button) {
    opacity: 0.55;
}

.item:hover .item-head > :deep(button),
.item:focus-within .item-head > :deep(button) {
    opacity: 1;
}

.item :deep(textarea.item-name) {
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: var(--text-md);
}

.item :deep(textarea.item-text) {
    font-size: var(--text-sm);
}

.cost {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-4);
    align-items: baseline;
}

.cost-name {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.item :deep(textarea.item-cost) {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.empty {
    margin: 0;
    padding: var(--space-5) 0;
    border-top: 1px solid var(--divider);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.add {
    justify-self: start;
    margin: var(--space-2) 0 0 -8px;
}

.offer {
    display: grid;
    gap: var(--space-4);
    margin-top: var(--space-4);
    padding: var(--space-5);
    border-radius: var(--radius-control-lg);
    background: var(--accent-bg);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.7;
}

.offer p {
    margin: 0;
}

.offer b {
    display: block;
    color: var(--accent-text);
    font-weight: var(--weight-normal);
}

.offer-cost {
    display: block;
    color: var(--text-muted);
}

.offer-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-4);
}
</style>
