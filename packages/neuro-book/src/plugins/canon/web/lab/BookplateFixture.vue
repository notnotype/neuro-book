<script setup lang="ts">
/** 藏书票的夹具：注入 canon 的翻译端口与样本图（`canon-images.ts`）；点了记成事件。 */
import Bookplate from "nbook/plugins/canon/web/components/entry-page/Bookplate.vue";
import "nbook/plugins/canon/web/sheet-tone.css";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideSampleImages} from "./canon-images";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
provideSampleImages();

const subject = useLabSubject<typeof Bookplate>(() => props.input, ["pick"]);
</script>

<template>
    <div class="canon-sheet-tone w-full">
        <Bookplate data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
