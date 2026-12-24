<script setup lang="ts">
import {Switch} from "@notnotype/nb-ui/components";

import type {CardGrant} from "../../shared/card-client";
import type {CardFrontendView, CardGrants} from "../../shared/contracts";
import {useRoleplayText} from "../text";
import CardAudit from "./CardAudit.vue";
import CardGrantList from "./CardGrantList.vue";
import PanelSection from "./PanelSection.vue";
import "../roleplay.css";

/** 右侧“设定与缓存”里的卡片界面一节（同名 .md）。 */
defineProps<{view: CardFrontendView}>();
const emit = defineEmits<{(e: "toggle", on: boolean): void; (e: "grant", grants: CardGrants): void; (e: "compat", on: boolean): void}>();

const text = useRoleplayText();
const grant = (name: CardGrant, on: boolean): void => emit("grant", {[name]: on});
</script>

<template>
    <PanelSection :title="text('card.section')" data-rp-card-settings>
        <Switch size="sm" class="rp-cardset__row" label-position="start" :label="view.title" :model-value="view.on" data-rp-card-on @update:model-value="(on: boolean) => emit('toggle', on)" />
        <template v-if="view.on">
            <CardGrantList v-if="view.wants.length > 0" :wants="view.wants" :grants="view.grants" :slots="view.slots" @change="grant" />
            <Switch size="sm" class="rp-cardset__row" label-position="start" :label="text('card.compat')" :description="text('card.compatNote')" :model-value="view.compat" data-rp-card-compat @update:model-value="(on: boolean) => emit('compat', on)" />
        </template>
        <CardAudit v-if="view.audit.rows.length > 0 || view.usage.calls > 0" :audit="view.audit" :usage="view.usage" />
    </PanelSection>
</template>

<style scoped>
.rp-cardset__row {
    justify-content: space-between;
    width: 100%;
}
</style>
