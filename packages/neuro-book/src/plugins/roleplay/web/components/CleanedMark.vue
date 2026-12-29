<script setup lang="ts">
import {Popover} from "@notnotype/nb-ui/components";
import {ref, shallowRef, watch} from "vue";

import type {CardCleaned} from "../../shared/contracts";
import {useRoleplayText} from "../text";

/** “清理了几处”，点开看明细（同名 .md）。 */
const props = defineProps<{count: number; load: () => Promise<CardCleaned | null>}>();

const text = useRoleplayText();
const open = ref(false);
/** `null` 是没读到。 */
const found = shallowRef<CardCleaned | null | "loading">("loading");
watch(open, async (now) => {
    if (!now) return;
    found.value = "loading";
    found.value = await props.load();
});
</script>

<template>
    <Popover v-model:open="open" align="center" :label="text('cleaned.title')">
        <template #trigger><button type="button" class="rp-cleaned__trigger nb-ui-focus-ring" data-rp-cleaned><span class="rp-cleaned__dot" aria-hidden="true" />{{ text("stage.cleaned", {count}) }}</button></template>
        <div class="rp-cleaned" data-rp-cleaned-detail>
            <p v-if="found === 'loading'" class="rp-cleaned__note" role="status">{{ text("common.loading") }}</p>
            <p v-else-if="found === null" class="rp-cleaned__note" role="alert">{{ text("cleaned.failed") }}</p>
            <template v-else>
                <p v-if="found.groups.length === 0" class="rp-cleaned__note">{{ text("cleaned.none") }}</p>
                <section v-for="group in found.groups" :key="group.group" :data-rp-cleaned-group="group.group">
                    <h4><span>{{ text(`import.group.${group.group}`) }}</span><span>{{ text("import.count", {count: group.count}) }}</span></h4>
                    <code v-for="(sample, index) in group.samples" :key="index">{{ sample }}</code>
                </section>
                <section v-if="found.regexSkipped.length > 0">
                    <h4><span>{{ text("cleaned.regex") }}</span><span>{{ text("import.items", {count: found.regexSkipped.length}) }}</span></h4>
                    <p class="rp-cleaned__note">{{ found.regexSkipped.join("、") }}</p>
                </section>
            </template>
        </div>
    </Popover>
</template>

<style scoped>
.rp-cleaned__trigger {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
    padding: 0 6px;
    border-radius: var(--radius-inline);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-cleaned__trigger:hover {
    background: color-mix(in srgb, var(--status-success) 11%, transparent);
    color: var(--status-success);
}

.rp-cleaned__dot {
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--status-success);
}

.rp-cleaned {
    display: flex;
    overflow: hidden auto;
    flex-direction: column;
    gap: 14px;
    width: min(340px, 82vw);
    max-height: min(380px, 60vh);
    text-align: left;
}

.rp-cleaned section {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.rp-cleaned h4 {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.rp-cleaned code {
    display: -webkit-box;
    overflow: hidden;
    flex: none;
    padding: 6px 8px;
    border-radius: var(--radius-inline);
    background: var(--bg-subtle);
    -webkit-box-orient: vertical;
    font-family: var(--font-mono);
    font-size: 11px;
    -webkit-line-clamp: 4;
    line-height: 1.6;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.rp-cleaned__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}
</style>
