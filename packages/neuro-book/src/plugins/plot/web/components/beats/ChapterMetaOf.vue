<script setup lang="ts">
/** 一章的作用、字数与不能说破，接到共用的那一份上（同名 .md）：粗纲与节拍两张纸各画一次。 */
import {keepTyping} from "../../beats/chapter-cheat-session";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import ChapterMetaStrip from "./ChapterMetaStrip.vue";

defineOptions({name: "ChapterMetaOf"});

const props = defineProps<{
    plot: ChapterPlot;
    /** 写给哪一章：旧的那份拆掉时还会报一次，那时看着的已经是别的章，所以由外面在画它时定下。 */
    chapterId: string;
}>();
const {slot, metaOpen, readonlyReason, instruct, session, drafts} = props.plot;
</script>

<template>
    <ChapterMetaStrip
        v-if="slot !== null"
        :open="metaOpen && slot.phase === 'ready'"
        :roles="slot.draft.roles"
        :target="slot.draft.target"
        :avoid="slot.avoid"
        :blocked="readonlyReason"
        :save-avoid="(avoid) => instruct({avoid})"
        :rule="session.typing.value[`avoid:${props.chapterId}`] ?? ''"
        @update:rule="(words) => keepTyping(session, `avoid:${props.chapterId}`, words === '' ? null : words)"
        @update:open="(open) => (metaOpen = open)"
        @update:roles="(roles) => drafts.edit(props.chapterId, {roles: [...roles]})"
        @update:target="(target) => drafts.edit(props.chapterId, {target})"
    />
</template>
