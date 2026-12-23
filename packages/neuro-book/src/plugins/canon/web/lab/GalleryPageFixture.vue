<script setup lang="ts">
/** 图鉴墙：看哪一类与怎么排是场景的双向绑定；打开、新建、重试记成事件。每条的出场卷与伏笔计数是集合，写不成场景的 JSON，由夹具补上。 */
import {computed} from "vue";

import GalleryPage from "nbook/plugins/canon/web/components/gallery/GalleryPage.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof GalleryPage>(() => props.input, ["open", "create", "retry"]);
const FORESHADOWS: ReadonlyMap<string, number> = new Map([["e1", 3], ["e3", 1]]);
const items = computed(() => subject.bindings.value.items.map((item) => ({...item, volumes: new Set(item.perVolume.flatMap((count, index) => (count > 0 ? [index] : [])))})));
</script>

<template>
    <GalleryPage data-lab-subject class="w-full" v-bind="subject.bindings.value" :items="items" :foreshadows="FORESHADOWS" />
</template>
