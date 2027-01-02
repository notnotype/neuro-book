<script setup lang="ts">
/**
 * 书籍信息窗口（同名 .md）：点标题栏的书名打开的居中模态。关闭请求、护栏与“先问再走”都在模型里（`book-info.ts`），这里只接外框的
 * 事件；里面的目录与各页在 `BookInfoPanel.vue`，随窗口开合挂载、卸载。
 */
import {ModalDialog} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted} from "vue";

import {TITLEBAR_BOOK_SELECTOR} from "nbook/plugins/workbench/shared/contracts";

import type {BookInfo} from "../book-info";
import {useProjectsText} from "../text";
import BookInfoPanel from "./BookInfoPanel.vue";

defineOptions({name: "BookInfoDialog"});

const props = defineProps<{
    model: BookInfo;
    /** 打开这本书的设置文件。 */
    openSettingsFile: () => void;
    openProject: () => void;
    backToShelf: () => void;
    /** 这本书设置文件的全文，给“当前配置预览”；读不到为 null。 */
    readSettings: () => Promise<string | null>;
}>();

const model = props.model;
const text = useProjectsText();
const open = computed(() => model.open.value);

/**
 * 双击书名时，第二下落在刚铺开的遮罩上，不当成要关。比两次按下的事件时刻，不比处理它们的时刻：窗口挂载要一会儿，第二下常常排在后面才处理。
 * 两下还要按在同一处：刚点完“继续编辑”马上去点遮罩，不是双击。
 */
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_PX = 8;
let lastPress = {at: Number.NEGATIVE_INFINITY, x: 0, y: 0};
let secondPress = false;
function onPress(event: PointerEvent): void {
    const {timeStamp: at, clientX: x, clientY: y} = event;
    secondPress = at - lastPress.at < DOUBLE_CLICK_MS && Math.hypot(x - lastPress.x, y - lastPress.y) <= DOUBLE_CLICK_PX;
    lastPress = {at, x, y};
}

function onRequestClose(reason: string): void {
    if (reason === "outside" && secondPress) return;
    if (reason === "escape") {
        // 一次退一层：护栏、二级页、窗口。
        if (model.guard.value !== null) return model.guardStay();
        if (model.sub.value !== null) return model.closeSub();
    }
    model.requestClose();
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (model.unsaved.value) event.preventDefault();
}
onMounted(() => {
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pointerdown", onPress, true);
});
onBeforeUnmount(() => {
    window.removeEventListener("beforeunload", onBeforeUnload);
    window.removeEventListener("pointerdown", onPress, true);
});
</script>

<template>
    <!-- 挡页面：例外，书籍信息是开发者 2026-12-30 选定的居中弹窗（w00076 t20 乙稿） -->
    <ModalDialog
        :open="open"
        :title="text('bookInfo.title', {title: model.title.value})"
        :show-header="false"
        :show-footer="false"
        flush
        :dirty="false"
        :close-on-request="false"
        overlay-type="blur"
        width="min(860px, calc(100cqw - 40px))"
        height="min(636px, calc(100cqh - 32px))"
        max-height="calc(100cqh - 32px)"
        initial-focus="[aria-current='page']"
        :origin-target="TITLEBAR_BOOK_SELECTOR"
        content-class="book-info-dialog"
        body-class="book-info-dialog__body"
        data-book-info
        @request-close="onRequestClose"
        @closed="model.closed()"
    >
        <BookInfoPanel :model="model" :open-settings-file="openSettingsFile" :open-project="openProject" :back-to-shelf="backToShelf" :read-settings="readSettings" />
    </ModalDialog>
</template>

<!-- 面板画在组件树之外，scoped 选不到。两个类名叠着写，压过外框自己的圆角与投影。 -->
<style>
/*
 * 这扇窗的底是侧栏色，比纸面深半档，主题给的次要字色与投影落在上面偏淡、偏黄：从正文色调回来。左栏在窗口底与页面底之间，直接用页面底
 * 会发灰。都从主题变量算，换主题、换亮暗跟着走。
 */
.nb-dialog.book-info-dialog {
    --book-info-rail: color-mix(in srgb, var(--bg-main) 50%, var(--bg-sidebar));
    --text-secondary: color-mix(in srgb, var(--text-main) 78.5%, var(--bg-sidebar));
    --text-muted: color-mix(in srgb, var(--text-main) 69.6%, var(--bg-sidebar));
    --bg-subtle: color-mix(in srgb, var(--text-main) 2%, var(--bg-sidebar));
    overflow: hidden;
    border: 0;
    border-radius: 16px;
    background: var(--bg-sidebar);
    backdrop-filter: none;
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--text-main) 14%, transparent),
        inset 0 1px 0 rgb(255 255 255 / 0.65),
        0 4px 16px -4px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 28px 68px -12px color-mix(in srgb, var(--shadow-color) 32%, transparent);
    font-size: 14px;
    line-height: 1.5;
}

/* 投影画在窗口外面的那一层（`.book-pull--shadow`）与窗口自己的要是同一个颜色，翻开时才接得上。暗色的投影本来就是黑的。 */
:root:not([data-nb-appearance="dark"]) :is(.nb-dialog.book-info-dialog, .book-pull--shadow) {
    --shadow-color: color-mix(in srgb, var(--text-main) 90%, var(--bg-sidebar));
}

:root[data-nb-appearance="dark"] .nb-dialog.book-info-dialog {
    box-shadow:
        0 0 0 0.5px rgb(255 255 255 / 0.15),
        inset 0 1px 0 rgb(255 255 255 / 0.08),
        0 8px 24px -4px rgb(0 0 0 / 0.45),
        0 32px 80px -12px rgb(0 0 0 / 0.72);
}

.nb-dialog .book-info-dialog__body {
    display: flex;
    min-height: 0;
    flex: 1 1 auto;
    overflow: hidden;
    line-height: inherit;
}

/* 抽书的几层（`book-pull.ts`）：投影在窗口下面、封面在窗口上面。播着时窗口自己不投影，它的裁切会把投影一起裁掉。 */
.nb-dialog.book-info-dialog[data-pulling] {
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.65);
    will-change: transform, clip-path;
}

:root[data-nb-appearance="dark"] .nb-dialog.book-info-dialog[data-pulling] {
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
}

.book-pull {
    position: fixed;
    pointer-events: none;
}

.book-pull--shadow {
    border-radius: 16px;
    opacity: 0;
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--text-main) 14%, transparent),
        0 4px 16px -4px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 28px 68px -12px color-mix(in srgb, var(--shadow-color) 32%, transparent);
}

:root[data-nb-appearance="dark"] .book-pull--shadow {
    box-shadow:
        0 0 0 0.5px rgb(255 255 255 / 0.15),
        0 8px 24px -4px rgb(0 0 0 / 0.45),
        0 32px 80px -12px rgb(0 0 0 / 0.72);
}

.book-pull__case {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    backface-visibility: hidden;
    transform-origin: 0 0;
}

.book-pull__face {
    position: absolute;
    inset: 0;
}

/* 书沿：封面右缘的一道厚度。 */
.book-pull__rim {
    position: absolute;
    inset: 0 0 0 auto;
    width: 9px;
    border-radius: 0 12px 12px 0;
    background: linear-gradient(90deg, transparent, rgb(0 0 0 / 0.42) 45%, rgb(255 255 255 / 0.22) 60%, rgb(0 0 0 / 0.3));
}

/* 封面落在内容上的影子。 */
.book-pull__cast {
    position: absolute;
    inset: 0 auto 0 100%;
    width: 74px;
    background: linear-gradient(90deg, rgb(24 17 8 / 0.36), rgb(24 17 8 / 0.1) 45%, transparent);
}
</style>
