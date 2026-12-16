<script setup lang="ts">
/**
 * 对象窗口的抬头（同名 .md）：拖动条（对象种类、header-extra、关闭按钮）加名字一档与名字下的一句话。
 * 从 DialogSurface 抽出来，让对象详情能放进 Splitter 面板这类没有对话框的容器；所以这里不用 reka 的 DialogTitle
 * （它要求在 DialogRoot 里），窗口的读屏名字仍由 DialogSurface 画。
 *
 * 留白由 `inset` 决定：DialogSurface 在 flush 时传它（面板的留白被换成了零，抬头自己留）；不 flush 时面板的内边距就是留白。
 */
import IconButton from "../controls/IconButton.vue";
import {useUiText} from "../../text-port";
import {computed} from "vue";

const props = defineProps<{
    kind: string;
    dragHandle?: boolean;
    closable?: boolean;
    closeDisabled?: boolean;
    closeLabel?: string;
    inset?: boolean;
}>();

const emit = defineEmits<{
    (e: "close"): void;
}>();

const text = useUiText();
const closeText = computed(() => props.closeLabel ?? text("dialog.close"));
</script>

<template>
    <header
        class="nb-object-header flex flex-col"
        :class="props.inset === true ? 'nb-object-header--inset' : ''"
        :data-dialog-drag="props.dragHandle === true ? '' : undefined"
    >
        <div class="nb-object-header__bar flex items-center gap-[var(--space-4)]" :class="props.closable === true ? 'has-close' : ''">
            <span class="nb-object-header__kind min-w-0 flex-1 truncate select-none" :class="props.dragHandle === true ? 'cursor-move' : ''" data-dialog-kind>{{ props.kind }}</span>
            <slot name="header-extra"></slot>
            <IconButton v-if="props.closable === true" size="sm" :title="closeText" :aria-label="closeText" :disabled="props.closeDisabled === true" @click="emit('close')">
                <span class="i-lucide-x h-4 w-4"></span>
            </IconButton>
        </div>
        <div v-if="$slots.heading" class="nb-object-header__heading min-w-0" data-dialog-heading><slot name="heading" /></div>
        <div v-if="$slots.subheading" class="nb-object-header__subheading min-w-0" data-dialog-subheading><slot name="subheading" /></div>
    </header>
</template>

<style scoped>
/*
 * 拖动条一行高同 sm 控件；名字一档是窗口里最大的字（--text-xl），里面的 Input inline 从这里继承字号字重；
 * 一句话是正文小一档的次要色。
 */
.nb-object-header__bar {
    min-height: var(--control-h-sm);
}

.nb-object-header__kind {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    color: var(--text-muted);
}

.nb-object-header__heading {
    margin-top: var(--space-1);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
    color: var(--text-main);
}

.nb-object-header__subheading {
    margin-top: var(--space-1);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

/*
 * inset：左右留白读 --nb-dialog-pad-inline，缺省放宽一档：名字与一句话是就地编辑的 inline 输入框，左右各借出 --space-4 加边框，
 * 留白只有 --panel-p 时悬停的底色几乎贴到边。DialogSurface 在对象窗口上写这个变量（窄框退回 --panel-p），正文各分区读同一个，
 * 与抬头、页脚同一条左边线；变量没人写（放进 Splitter 面板）时用这里的缺省。
 */
.nb-object-header--inset {
    padding-block: var(--space-4);
}

.nb-object-header--inset > * {
    padding-inline: var(--nb-dialog-pad-inline, calc(var(--panel-p) + var(--space-4)));
}

/* 关闭按钮停在没有标题栏时角上的同一处：离右边一档。 */
.nb-object-header--inset > .nb-object-header__bar.has-close {
    padding-inline-end: var(--space-4);
}
</style>
