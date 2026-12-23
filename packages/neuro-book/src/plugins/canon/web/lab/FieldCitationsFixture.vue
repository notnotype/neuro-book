<script setup lang="ts">
/** 字段引处的夹具：引处由这里 provide，场景只选哪个字段。 */
import FieldCitations from "nbook/plugins/canon/web/components/groups/FieldCitations.vue";
import {CITATIONS_KEY} from "nbook/plugins/canon/web/citations";
import "nbook/plugins/canon/web/sheet-tone.css";
import {provide} from "vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);
const quote = (where: string, words: string) => ({where, quote: words});
const SAMPLES = {
    one: [quote("第 2 章", "店长塞给她三千，说这个月辛苦了。")],
    many: [quote("第 1 章", "她把煎蛋的焦边切掉，端给妹妹。"), quote("第 2 章", "店长塞给她三千。"), quote("第 3 章", "口袋里空空的，钱包不见了。"), quote("第 5 章", "她把门反锁，背靠着门板坐下来。")],
};
provide(CITATIONS_KEY, (path) => SAMPLES[path as keyof typeof SAMPLES] ?? []);

const subject = useLabSubject<typeof FieldCitations>(() => props.input, []);
</script>

<template>
    <div class="canon-sheet-tone w-full">
        <FieldCitations data-lab-subject v-bind="subject.bindings.value" />
    </div>
</template>
