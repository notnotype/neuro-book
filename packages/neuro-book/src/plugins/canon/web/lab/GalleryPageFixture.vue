<script setup lang="ts">
/** 图鉴墙：看哪一类与怎么排是场景的双向绑定；打开、新建、重试记成事件。 */
import GalleryPage from "nbook/plugins/canon/web/components/gallery/GalleryPage.vue";

import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import {provideCanonText} from "./canon-text";

const props = defineProps<LabFixtureProps>();
provideCanonText(props.scene);

const subject = useLabSubject<typeof GalleryPage>(() => props.input, ["open", "create", "retry"]);
</script>

<template>
    <GalleryPage data-lab-subject class="w-full" v-bind="subject.bindings.value" />
</template>
