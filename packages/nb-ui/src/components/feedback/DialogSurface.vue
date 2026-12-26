<script setup lang="ts">
/**
 * 对话框的外框（内部零件，同名 .md）：面、标题栏、正文、页脚、关闭按钮，`Dialog` 与 `FloatingWindow` 共用这一份。
 * 它不管定位、叠放、焦点与关闭判定：位置与尺寸由宿主经 `style` 给，关闭按钮与取消按钮只发事件，由宿主判定。
 *
 * 单根：宿主的 class、style、`data-*` 与 `@pointerdown`（窗口拖动）落到外框 `<section>` 上；reka 的 `DialogContent
 * as-child` 也把角色与标题关联挂在它上面。窗口的缩放手柄从 `edges` 插槽放进来。
 */
import {computed, onBeforeUnmount, ref, useSlots, watch} from "vue";
import type {HTMLAttributes} from "vue";
import {DialogTitle} from "reka-ui";

import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import Button from "../controls/Button.vue";
import IconButton from "../controls/IconButton.vue";
import {DIALOG_FLUSH_FOOTER_STYLE, DIALOG_FLUSH_HEADER_STYLE, footerFillsRow} from "./dialog-frame";
import type {DialogSize} from "./dialog-frame";

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    size: DialogSize;
    /** 宿主给的宽度（数字或 `Npx`）折成的像素；没给或是别的写法时为 null，页脚按档位排。 */
    widthPx?: number | null;
    /** 直接指定页脚按钮是否平分整行；不给时按外框宽度与档位判（dialog-frame.ts 的 footerFillsRow）。 */
    footerFill?: boolean;
    /** 可见的标题；为空时标题只给读屏（`titleText`）。 */
    title: string;
    /** 读屏用的标题：`title` 为空时是缺省名字。 */
    titleText: string;
    showHeader: boolean;
    /** 对象种类（“场景”“剧情线”）：非空时标题区画成对象窗口的抬头（拖动条、名字、一句话），见 FloatingWindow.md。 */
    kind?: string;
    closable: boolean;
    closeText: string;
    showFooter: boolean;
    showCancel: boolean;
    cancelText: string;
    /** 默认页脚的确认按钮写什么；不给就没有确认按钮（缺省不画一颗叫“确认”的按钮，见 ui-development-spec 第 8 节）。 */
    confirmText?: string;
    busy: boolean;
    /** 只禁用默认页脚的确认按钮（例如必填项还空着）；关闭、取消与缩放照常。 */
    confirmDisabled?: boolean;
    /** 面板不留白，正文贴满面板的宽（dialog-frame.ts 的 flush）；宿主同时把面板上的留白换成零。 */
    flush?: boolean;
    status: string;
    /** 错误原因旁的一个动作按钮（例如“查看正在发送”）的名字；没给就没有按钮，点击发 `status-action`。只在 `status` 非空时有。 */
    statusAction?: string;
    headerClass?: string;
    bodyClass?: string;
    /** 叠在另一个对话框或窗口里：画二级的面。由宿主从 useOverlayLayer 拿到后传进来。 */
    nested: boolean;
    /** 浮动窗口：标题栏可拖动、外框带窗口的圆角。 */
    window: boolean;
} & /* @vue-ignore */ HTMLAttributes>(), {
    // 缺省必须显式写 undefined：Vue 对没有 default 的布尔属性，在宿主不传时转成 false，会被当成“指定不平分”（FloatingWindow 就不传）。
    footerFill: undefined,
});

const emit = defineEmits<{
    (e: "request-close", reason: "close-button" | "cancel"): void;
    (e: "confirm"): void;
    (e: "status-action"): void;
}>();

const panel = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
defineExpose({panel});

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

/** 外框量到的宽度（含边框）；宿主给的宽度会被容器夹窄，页脚按实际的宽排（dialog-frame.ts 的 footerFillsRow）。 */
const measuredWidth = ref<number | null>(null);
const fillsRow = (): boolean => footerFillsRow(props.size, measuredWidth.value ?? props.widthPx ?? null, props.footerFill);
const slots = useSlots();
/** 页脚里有东西才画：宿主的页脚插槽、取消按钮或有名字的确认按钮，三样都没有时不留一条空页脚。插槽有没有不是响应式的：每次渲染现取，不放进 computed，否则开着时才给的页脚画不出来。 */
const hasFooter = (): boolean => props.showFooter && (slots.footer !== undefined || slots["footer-leading"] !== undefined || props.showCancel || props.confirmText !== undefined);

/*
 * 正文是滚动容器，会裁掉贴边控件的外扩光环（焦点环、色块的选中环）。四边留一圈给光环，再用等量负外边距抵掉，
 * 内容的位置不变；这一圈藏在面板的留白里（面板四边的留白都比它宽）。
 */
const BODY_STYLE = {fontSize: "var(--text-sm)", padding: "var(--space-3)", margin: "calc(var(--space-3) * -1)"};
// flush 时正文贴着面板的边，外面没有留白可借：不留这一圈，贴边控件的光环由宿主在自己的分区里留内边距。
const FLUSH_BODY_STYLE = {fontSize: "var(--text-sm)"};
const bodyStyle = computed(() => (props.flush === true ? FLUSH_BODY_STYLE : BODY_STYLE));

/*
 * 头尾的分隔线只在正文**真的滚动得起来**的时候才画（设计语言坑 #32）。常驻两条通栏细线会把对话框切成三段；
 * macOS 的 sheet 平时一条线都没有，内容滚到标题下面去了才浮出一条分隔。
 */
const scrolledFromTop = ref(false);
const scrollableBelow = ref(false);
let panelResizeObserver: ResizeObserver | null = null;

function syncBodyScroll(): void {
    const element = body.value;
    if (!element) return;
    scrolledFromTop.value = element.scrollTop > 0;
    // 留 1px 容差：缩放比例不是整数时 scrollTop + clientHeight 会差出零点几个像素
    scrollableBelow.value = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
}

// 面板高度会随内容变（异步加载的内容最典型），正文自己的滚动事件那时还没发生过：尺寸变了也重算一次。宽度也在这里量。
// 正文另看一份：面板已经满高时，开着时才给的页脚只挤矮正文，面板的尺寸不变。
function syncPanelSize(): void {
    syncBodyScroll();
    const width = panel.value?.offsetWidth ?? 0;
    measuredWidth.value = width > 0 ? width : null;
}

watch(panel, (element) => {
    panelResizeObserver?.disconnect();
    panelResizeObserver = null;
    scrolledFromTop.value = false;
    scrollableBelow.value = false;
    measuredWidth.value = null;
    if (element === null) return;
    syncPanelSize();
    if (typeof ResizeObserver !== "undefined") {
        panelResizeObserver = new ResizeObserver(syncPanelSize);
        panelResizeObserver.observe(element);
        if (body.value !== null) panelResizeObserver.observe(body.value);
    }
});
onBeforeUnmount(() => panelResizeObserver?.disconnect());

function surfaceClass(extraClass: unknown): string {
    return cn(
        "nb-dialog nb-ui-popover-surface nb-ui-dialog-surface nb-ui-surface-rim flex flex-col overflow-hidden text-[var(--text-main)] outline-none",
        props.window ? "nb-dialog--window nb-ui-dialog-surface--window" : "nb-dialog--modal",
        props.nested ? "nb-ui-dialog-surface--nested" : "",
        props.showHeader && props.kind && props.flush === true ? (fillsRow() ? "nb-dialog--object nb-dialog--object-narrow" : "nb-dialog--object") : "",
        extraClass as ClassValue,
    );
}
const objectHeaderClass = computed(() => cn("nb-dialog__header nb-object-header flex flex-col", props.flush === true ? "nb-object-header--inset" : "", props.headerClass));
const standardHeaderClass = computed(() => cn("nb-dialog__header flex items-center justify-between gap-3", props.headerClass));
const mergedBodyClass = computed(() => cn("nb-dialog__body min-h-0 flex-1 overflow-y-auto leading-relaxed", props.bodyClass));
</script>

<template>
    <section
        v-bind="omitClass($attrs)"
        ref="panel"
        :class="surfaceClass($attrs.class)"
        data-dialog-surface
        :data-dialog-window="props.window ? '' : undefined"
    >
        <!--
            对象窗口的抬头（编辑一个对象的窗口）：拖动条（对象种类、header-extra、关闭按钮）加名字一档与名字下的一句话。
            窗口的名字（title）只给读屏，DialogTitle 留在这里（reka 要求它在 DialogRoot 里）。flush 时面板的留白是零，抬头自己留。
        -->
        <template v-if="props.showHeader && props.kind">
            <DialogTitle class="sr-only">{{ props.titleText }}</DialogTitle>
            <header
                :class="objectHeaderClass"
                :style="{boxShadow: scrolledFromTop ? '0 1px 0 var(--divider)' : 'none'}"
                :data-dialog-drag="props.window ? '' : undefined"
                data-dialog-object-header
            >
                <div class="nb-object-header__bar flex items-center gap-[var(--space-4)]" :class="props.closable ? 'has-close' : ''">
                    <span class="nb-object-header__kind min-w-0 flex-1 truncate select-none" :class="props.window ? 'cursor-move' : ''" data-dialog-kind>{{ props.kind }}</span>
                    <slot name="header-extra"></slot>
                    <IconButton v-if="props.closable" size="sm" :title="props.closeText" :aria-label="props.closeText" :disabled="props.busy" @click="emit('request-close', 'close-button')">
                        <span class="i-lucide-x h-4 w-4"></span>
                    </IconButton>
                </div>
                <div v-if="$slots.heading" class="nb-object-header__heading min-w-0" data-dialog-heading><slot name="heading" /></div>
                <div v-if="$slots.subheading" class="nb-object-header__subheading min-w-0" data-dialog-subheading><slot name="subheading" /></div>
            </header>
        </template>
        <!-- 浮动窗口里整条标题栏都能拖（按钮除外）；标题文字那一块给出移动光标。 -->
        <header
            v-else-if="props.showHeader"
            :class="standardHeaderClass"
            :style="{...(props.flush === true ? DIALOG_FLUSH_HEADER_STYLE : {}), boxShadow: scrolledFromTop ? '0 1px 0 var(--divider)' : 'none'}"
            :data-dialog-drag="props.window ? '' : undefined"
        >
            <div class="min-w-0 flex-1" :class="props.window ? 'cursor-move' : ''">
                <DialogTitle v-if="$slots.header" as="div" class="nb-ui-dialog-title truncate select-none">
                    <slot name="header" />
                </DialogTitle>
                <DialogTitle v-else class="nb-ui-dialog-title truncate select-none" :class="props.title === '' ? 'sr-only' : ''">{{ props.titleText }}</DialogTitle>
            </div>
            <slot name="header-extra"></slot>
            <IconButton v-if="props.closable" size="sm" :title="props.closeText" :aria-label="props.closeText" :disabled="props.busy" @click="emit('request-close', 'close-button')">
                <span class="i-lucide-x h-4 w-4"></span>
            </IconButton>
        </header>
        <template v-else>
            <DialogTitle class="sr-only">{{ props.titleText }}</DialogTitle>
            <!-- 没有标题栏时关闭按钮贴在面板右上角，浮在正文之上；正文要给它让出位置（见同名 .md）。 -->
            <IconButton
                v-if="props.closable"
                class="nb-dialog__corner-close"
                size="sm"
                :title="props.closeText"
                :aria-label="props.closeText"
                :disabled="props.busy"
                @click="emit('request-close', 'close-button')"
            >
                <span class="i-lucide-x h-4 w-4"></span>
            </IconButton>
        </template>
        <div
            ref="body"
            :class="mergedBodyClass"
            :style="bodyStyle"
            data-dialog-body
            @scroll="syncBodyScroll"
        >
            <slot />
        </div>
        <footer
            v-if="hasFooter()"
            class="nb-ui-dialog-footer"
            :class="fillsRow() ? 'flex-wrap' : 'justify-end'"
            :style="{...(props.flush === true ? DIALOG_FLUSH_FOOTER_STYLE : {}), ...(fillsRow() ? {rowGap: '0'} : {}), boxShadow: scrollableBelow ? '0 -1px 0 var(--divider)' : 'none'}"
        >
            <!-- 窄的框没有常驻的状态行：错误非空时才在按钮行上方长出一行（占整行宽，按钮随之下移）；平时的中性状态不画。
                 播报区（aria-live）先于错误挂载，读屏只念已有区域里的变化（ui-development-spec 的“表单与无障碍”第 9 条）。 -->
            <div v-if="fillsRow()" class="nb-dialog__status-live" aria-live="polite">
                <Transition name="nb-dialog-status">
                    <div v-if="props.status !== ''" class="nb-dialog__status-narrow">
                        <div class="nb-dialog__status-narrow-inner">
                            <p
                                class="nb-dialog__status m-0 flex items-start gap-1.5 text-[var(--status-danger)] select-text"
                                :style="{fontSize: 'var(--text-xs)'}"
                                data-dialog-status
                                data-dialog-status-error
                            >
                                <span class="i-lucide-circle-alert mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
                                <span class="line-clamp-2 min-w-0" :title="props.status">{{ props.status }}</span>
                                <Button v-if="props.statusAction !== undefined" variant="accent" size="xs" class="shrink-0" data-dialog-status-action @click="emit('status-action')">{{ props.statusAction }}</Button>
                            </p>
                        </div>
                    </div>
                </Transition>
            </div>
            <!-- 左缘的按钮（例如“上一步”）：和下面的按钮同一行，状态行只占剩下的宽度。 -->
            <slot name="footer-leading" :fills-row="fillsRow()" />
            <!-- 状态行一直占着按钮左边的位置（空着也在）：平时是 status 插槽的中性状态，出错时换成错误，按钮不动。出错时是服务端给的原文，
                 要能复制，所以可选（宿主可能在根上默认不可选，ui-development-spec 的“文字能否选中”）；标题是框架，不可选。 -->
            <p
                v-if="!fillsRow()"
                class="nb-dialog__status m-0 flex min-w-0 flex-1 items-center gap-1.5 select-text"
                :class="props.status !== '' ? 'text-[var(--status-danger)]' : 'text-[var(--text-muted)]'"
                :style="{fontSize: 'var(--text-xs)'}"
                :title="props.status || undefined"
                aria-live="polite"
                data-dialog-status
                :data-dialog-status-error="props.status !== '' ? '' : undefined"
            >
                <template v-if="props.status !== ''">
                    <span class="i-lucide-circle-alert h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
                    <span class="truncate">{{ props.status }}</span>
                    <Button v-if="props.statusAction !== undefined" variant="accent" size="xs" class="shrink-0" data-dialog-status-action @click="emit('status-action')">{{ props.statusAction }}</Button>
                </template>
                <span v-else class="truncate"><slot name="status" /></span>
            </p>
            <slot name="footer" :confirm="() => emit('confirm')" :cancel="() => emit('request-close', 'cancel')" :fills-row="fillsRow()">
                <Button v-if="props.showCancel" variant="secondary" :class="fillsRow() ? 'flex-1' : ''" :disabled="props.busy" @click="emit('request-close', 'cancel')">{{ props.cancelText }}</Button>
                <Button v-if="props.confirmText !== undefined" variant="primary" :class="fillsRow() ? 'flex-1' : ''" :disabled="props.busy || props.confirmDisabled === true" @click="emit('confirm')">{{ props.confirmText }}</Button>
            </slot>
        </footer>
        <slot name="edges" />
    </section>
</template>

<style scoped>
/*
 * 拖动区域不让浏览器拿触摸手势去滚动、也不起选字：按住就是拖窗口。面板自己只关触摸手势（它不继承，正文是滚动容器，
 * 里面照常滚）；选字是继承的，只关在区域上，正文能不能选由里面的内容自己声明（宿主可能在根上默认不可选）。
 */
.nb-dialog--window {
    touch-action: none;
}

.nb-dialog--window :deep([data-dialog-drag]) {
    touch-action: none;
    user-select: none;
}

/*
 * 有标题栏时关闭按钮在面板的内边距里；没有标题栏时退到角上，离两条边各一档，不贴圆角。它浮在正文之上，
 * `--nb-dialog-close-room` 是它从面板右边、上边算起要占的见方（离边一档、按钮的边长、再隔一档），正文按它让位。
 * 按钮是 `IconButton` 的 sm，边长取 `--control-h-sm`。
 */
.nb-dialog {
    --nb-dialog-close-room: calc(var(--space-4) * 2 + var(--control-h-sm));
}

/*
 * flush 的对象窗口缺省把左右留白放宽一档：名字与一句话是就地编辑的 inline 输入框，左右各借出 --space-4 加边框，
 * 留白只有 --panel-p 时悬停的底色几乎贴到窗边。窄的框（页脚按钮平分整行的那档）退回 --panel-p。宿主在面板上写了这个变量时
 * 以宿主为准（行内样式优先于这里）；正文各分区读同一个变量，与抬头、页脚同一条左边线。
 */
.nb-dialog--object {
    --nb-dialog-pad-inline: calc(var(--panel-p) + var(--space-4));
}

.nb-dialog--object-narrow {
    --nb-dialog-pad-inline: var(--panel-p);
}

.nb-dialog__corner-close {
    position: absolute;
    top: var(--space-4);
    right: var(--space-4);
    z-index: 1;
}

/* 对象窗口抬头：拖动条高同 sm 控件；名字一档用 --text-xl；一句话用正文小一档次要色。 */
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

.nb-object-header--inset {
    padding-block: var(--space-4);
}

.nb-object-header--inset > * {
    padding-inline: var(--nb-dialog-pad-inline, calc(var(--panel-p) + var(--space-4)));
}

.nb-object-header--inset > .nb-object-header__bar.has-close {
    padding-inline-end: var(--space-4);
}

/*
 * 窄框的错误行：网格行从 0fr 长到 1fr，高度有过渡又不用量内容；里面再包一层 overflow:hidden。内层四边留 6px 再用负外边距抵掉，
 * 免得动作按钮的焦点环被裁。减弱动效时只淡入淡出，高度直接到位。
 */
.nb-dialog__status-live {
    flex: 0 0 100%;
}

.nb-dialog__status-narrow {
    display: grid;
    grid-template-rows: 1fr;
}

.nb-dialog__status-narrow-inner {
    min-height: 0;
    overflow: hidden;
    padding: 6px;
    margin: -6px;
}

.nb-dialog__status-narrow p {
    padding-bottom: var(--space-4);
}

.nb-dialog-status-enter-active,
.nb-dialog-status-leave-active {
    transition:
        grid-template-rows var(--motion-base) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.nb-dialog-status-enter-from,
.nb-dialog-status-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}

/* 收着时内层的上下留白也收掉：否则 0fr 的行里文字还会露出一截压在按钮上。 */
.nb-dialog-status-enter-from .nb-dialog__status-narrow-inner,
.nb-dialog-status-leave-to .nb-dialog__status-narrow-inner {
    padding-block: 0;
    margin-block: 0;
}

@media (prefers-reduced-motion: reduce) {
    .nb-dialog-status-enter-active,
    .nb-dialog-status-leave-active {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }
}

.nb-dialog__header,
.nb-ui-dialog-footer {
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

/*
 * 入场：有来处的（用户点按钮或菜单项打开的）从来处长出来，关闭时收回去；没有来处的（快捷键、命令面板、程序打开）原地缩放淡入。
 * 起点、时长与曲线由宿主经 `--nb-dialog-from-x/y/scale`、`--nb-dialog-enter-*`、`--nb-dialog-leave-*` 写在面板上（useDialogOrigin，规则见
 * dialog-origin.ts），没写就是原地。系统要求减少动态效果时不从来处长出来、不缩放，原地淡入淡出（文件末尾的媒体块）。
 * 用关键帧而不是过渡：reka 关闭时等的是 animationend，过渡来不及播就被卸掉了。
 */
.nb-dialog[data-state="open"] {
    animation: nb-dialog-in var(--nb-dialog-enter-duration, var(--motion-base)) var(--nb-dialog-enter-ease, var(--ease-layout));
}

/* 退场中的面已经关了：不接指针，点在它上面就是点到它下面的东西。 */
.nb-dialog[data-state="closed"] {
    animation: nb-dialog-out var(--nb-dialog-leave-duration, var(--motion-fast)) var(--nb-dialog-leave-ease, var(--ease-dialog-leave)) forwards;
    pointer-events: none;
}

@keyframes nb-dialog-in {
    from {
        opacity: 0;
        transform: translate(var(--nb-dialog-from-x, 0px), var(--nb-dialog-from-y, 0px)) scale(var(--nb-dialog-from-scale, 0.96));
    }
}

@keyframes nb-dialog-out {
    to {
        opacity: 0;
        transform: translate(var(--nb-dialog-from-x, 0px), var(--nb-dialog-from-y, 0px)) scale(var(--nb-dialog-from-scale, 0.96));
    }
}

/*
 * 减弱动效：不从来处长出来、不缩放，原地淡入淡出（design-language.md“六、无障碍”）。来处的偏移与时长由宿主写在行内样式上，
 * 这里要 `!important` 才盖得过；时长换成留给透明度的那两档（有来处的 `--motion-dialog` 此时是 0，淡入也会没了）。
 */
@media (prefers-reduced-motion: reduce) {
    .nb-dialog {
        --nb-dialog-from-x: 0px !important;
        --nb-dialog-from-y: 0px !important;
        --nb-dialog-from-scale: 1 !important;
        --nb-dialog-enter-duration: var(--motion-base) !important;
        --nb-dialog-leave-duration: var(--motion-fast) !important;
    }
}
</style>
