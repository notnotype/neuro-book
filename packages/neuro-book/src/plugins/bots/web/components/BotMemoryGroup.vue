<script setup lang="ts">
/** “Bot”页详情卡里人设与记忆的一行（同名 .md）：两个按钮只发事件，命令由页面执行。 */
import {Button} from "@notnotype/nb-ui/components";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {useBotsPageText} from "../text";

const emit = defineEmits<{
    (event: "open-persona"): void;
    (event: "reveal-memory"): void;
}>();

const t = useBotsPageText();
</script>

<template>
    <SettingsActionRow :title="t('memory.title')" stack-narrow data-bot-memory-group>
        <template #default="{describedby}">
            <Button variant="ghost" size="sm" :aria-describedby="describedby" data-bot-reveal-memory @click="emit('reveal-memory')">{{ t("memory.revealMemory") }}</Button>
            <Button variant="secondary" size="sm" :aria-describedby="describedby" data-bot-open-persona @click="emit('open-persona')">{{ t("memory.openPersona") }}</Button>
        </template>
    </SettingsActionRow>
</template>
