<script setup lang="ts">
/**
 * 伏笔的编辑面（docs/specs/plot/author-ui.md 输出 11）：悬浮抽屉、它的背衬与新建窗口，状态全在 `foreshadow-desk.ts`。放进一个
 * `position: relative` 的容器里，背衬铺满那个容器（抽屉在 body 上，压在背衬上面），点空白走抽屉自己的收起（有没保存的改动先问）。
 */
import {nextTick, shallowRef, watch} from "vue";

import type {ForeshadowDesk} from "../foreshadow-desk";
import ForeshadowCreateWindow from "./ForeshadowCreateWindow.vue";
import ForeshadowDrawer from "./ForeshadowDrawer.vue";

const props = defineProps<{desk: ForeshadowDesk}>();

const emit = defineEmits<{
    (event: "open-entry", id: string): void;
    (event: "open-chapter", chapter: string): void;
}>();

// 同一个组件的一生里 desk 不换。
const {options, drawer, drawerRow, entries, total, createOpen, createLater, create} = props.desk;
const drawerEl = shallowRef<InstanceType<typeof ForeshadowDrawer> | null>(null);

/** 收起后把焦点还给那一行的名字（抽屉没有触发器，不还的话焦点落在 body 上）。 */
let lastOpened: string | null = null;
watch(() => drawer.target.value?.row ?? null, (id) => {
    if (id !== null) lastOpened = id;
});
const onClosed = async (): Promise<void> => {
    const id = lastOpened;
    await nextTick();
    if (id === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(`[data-fs-lane-id="${CSS.escape(id)}"] [data-fs-lane-name]`)?.focus();
};
</script>

<template>
    <Transition name="fs-veil">
        <div v-if="drawer.open.value" class="fs-veil" aria-hidden="true" data-fs-veil @click="drawerEl?.requestClose()" />
    </Transition>

    <ForeshadowDrawer
        ref="drawerEl"
        :open="drawer.open.value"
        :row="drawerRow"
        :focus-node="drawer.target.value?.node ?? null"
        :names="options.names()"
        :chapters="options.chapters()"
        :entries="entries"
        :blocked-reason="options.blockedReason()"
        :stale="drawer.stale.value"
        :base-version="drawer.snapshot.value?.version ?? null"
        :writer="options.writer()"
        @update:open="(value: boolean) => { if (!value) drawer.close(); }"
        @closed="onClosed"
        @open-entry="(id: string) => { drawer.close(); emit('open-entry', id); }"
        @open-chapter="(chapter: string) => { drawer.close(); emit('open-chapter', chapter); }"
    />
    <ForeshadowCreateWindow
        :open="createOpen"
        :total="total"
        :suggested="Math.max(1, Math.min(total, options.now() + 1))"
        :later="createLater"
        :submit="create"
        @update:open="(value: boolean) => (createOpen = value)"
    />
</template>

<style scoped>
.fs-veil {
    position: absolute;
    inset: 0;
    z-index: 30;
    background: color-mix(in srgb, var(--overlay-bg) 55%, transparent);
}
.fs-veil-enter-active,
.fs-veil-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.fs-veil-enter-from,
.fs-veil-leave-to {
    opacity: 0;
}
</style>
