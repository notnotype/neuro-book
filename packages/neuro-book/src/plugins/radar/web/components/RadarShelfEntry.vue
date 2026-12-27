<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";

import {useRadarText} from "../text";

defineOptions({name: "RadarShelfEntry"});

const emit = defineEmits<{open: []}>();

const t = useRadarText();
</script>

<template>
    <Button size="sm" variant="ghost" icon-class="i-lucide-radar" data-radar-shelf-entry @click="emit('open')">
        {{ t("shelfEntry") }}
    </Button>
</template>
