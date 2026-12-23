<script setup lang="ts">
/** 时光胶囊的夹具：位置与展开是场景的双向绑定，展开的那一块只放一条占位。 */
import TimeCapsule from "nbook/plugins/canon/web/components/entry-page/TimeCapsule.vue";
import "nbook/plugins/canon/web/sheet-tone.css";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof TimeCapsule>(() => props.input, []);
</script>

<template>
    <div class="canon-sheet-tone w-full">
        <TimeCapsule data-lab-subject v-bind="subject.bindings.value" />
        <div id="lab-time" class="mt-3 text-[length:var(--text-sm)] text-[var(--text-muted)]">（展开的那一块由条目页画）</div>
    </div>
</template>
