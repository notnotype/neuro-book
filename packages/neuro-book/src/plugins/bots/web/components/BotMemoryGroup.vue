<script setup lang="ts">
/** “Bot”页的“人设与记忆”一组（同名 .md）：两行，按钮只发事件，命令由页面执行。 */
import {Button} from "@notnotype/nb-ui/components";
import {useId} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {useBotsPageText} from "../text";

const emit = defineEmits<{
    (event: "open-persona"): void;
    (event: "reveal-memory"): void;
}>();

const t = useBotsPageText();
const titleId = useId();
</script>

<template>
    <section class="bot-memory" :aria-labelledby="titleId" data-bot-memory-group>
        <h3 :id="titleId" class="bot-memory__title">{{ t("memory.title") }}</h3>
        <SettingsActionRow :title="t('memory.persona')" stack-narrow>
            <template #default="{describedby}">
                <Button variant="secondary" size="sm" icon-class="i-lucide-file-text" :aria-describedby="describedby" data-bot-open-persona @click="emit('open-persona')">{{ t("memory.openPersona") }}</Button>
            </template>
        </SettingsActionRow>
        <SettingsActionRow :title="t('memory.memory')" stack-narrow>
            <template #default="{describedby}">
                <Button variant="secondary" size="sm" icon-class="i-lucide-folder-open" :aria-describedby="describedby" data-bot-reveal-memory @click="emit('reveal-memory')">{{ t("memory.revealMemory") }}</Button>
            </template>
        </SettingsActionRow>
    </section>
</template>

<style scoped>
.bot-memory {
    display: flex;
    flex-direction: column;
}

/* 同 `BotMainGroup` 的组标题：两组上下排在一起是同一种组。 */
.bot-memory__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}
</style>
