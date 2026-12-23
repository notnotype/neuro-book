<script setup lang="ts">
/** 题名立契（同名 .md）：书名、一句话与三件定调的事，加上基因与模板。 */
import {Select} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import type {TemplateInfo} from "nbook/plugins/projects/shared/contracts";

import {dropOffer, PREMISE_MAX, releaseField, takeOffer, TITLE_MAX, writeField} from "../draft";
import type {FieldId} from "../draft";
import type {Opening} from "../opening";
import {SAMPLE_TEMPLATE} from "../seeds/genres";
import {useBookOpeningText} from "../text";
import DraftField from "./DraftField.vue";
import GeneBar from "./GeneBar.vue";

defineOptions({name: "PactSheet"});

const props = defineProps<{opening: Opening; templates: ReadonlyArray<TemplateInfo> | null}>();
const text = useBookOpeningText();
const port = useText();
const draft = computed(() => props.opening.draft);
const REST: readonly FieldId[] = ["premise", "hero", "foe", "stakes"];
const NONE = "none";
const options = computed(() => [
    {value: NONE, label: text("field.noTemplate")},
    // 示例书是整本成品，不当底本：想看它的人从星海里直接装入。
    ...(props.templates ?? []).filter((template) => template.id !== SAMPLE_TEMPLATE).map((template) => ({value: template.id, label: port.t(template.title)})),
]);
const template = computed({
    get: () => (options.value.some((option) => option.value === draft.value.template) ? draft.value.template! : NONE),
    set: (value: string) => {
        props.opening.draft.template = value === NONE ? null : value;
    },
});
const title = ref<InstanceType<typeof DraftField> | null>(null);
watch(() => props.opening.refusal.value, (refusal) => {
    if (refusal?.field === "title") title.value?.focus();
});

function write(id: FieldId, value: string): void {
    if (id === "title") props.opening.clearRefusal();
    writeField(props.opening.draft, id, value);
}
</script>

<template>
    <div class="pact">
        <DraftField ref="title" name="title" display :label="text('field.title')" :hint="text('field.titleHint')" :field="draft.fields.title" :maxlength="TITLE_MAX" :problem="opening.refusal.value?.field === 'title' ? opening.refusal.value.message : null" @write="write('title', $event)" @release="releaseField(opening.draft, 'title')" @take="takeOffer(opening.draft, 'title')" @drop="dropOffer(opening.draft, 'title')" />
        <GeneBar class="genes" layout="rows" :draft="draft" @change="Object.assign(opening.draft, $event)" />
        <DraftField v-for="id in REST" :key="id" class="line" :name="id" :label="text(`field.${id}`)" :hint="text(`field.${id}Hint`)" :field="draft.fields[id]" :maxlength="PREMISE_MAX" @write="write(id, $event)" @release="releaseField(opening.draft, id)" @take="takeOffer(opening.draft, id)" @drop="dropOffer(opening.draft, id)" />
        <div class="line template">
            <span class="template-name">{{ text("field.template") }}</span>
            <Select v-model="template" class="template-pick" size="sm" :options="options" :aria-label="text('field.template')" data-field-template />
        </div>
    </div>
</template>

<style scoped>
.pact {
    display: grid;
}

.genes,
.line {
    padding: var(--space-5) 0;
    border-top: 1px solid var(--divider);
}

.genes {
    margin-top: var(--space-4);
}

.template {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-6);
}

.template-name {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.template .template-pick {
    width: 220px;
}
</style>
