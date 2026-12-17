<script setup lang="ts">
/**
 * 贴窗口右边、全高的非模态面板（同名 .md）：不压暗页面，点外面不关，没有拖动手势。建在 Reka 的非模态 Dialog 上，不用
 * `Drawer`：Reka 的抽屉在内容上任何按下都开始滑动关闭、关不掉，面板里放对话时拖选文字、在输入框里拖动都会把它拖走。
 */
import {DialogContent, DialogPortal, DialogRoot, DialogTitle, DialogTrigger} from "reka-ui";
import {computed, provide, ref} from "vue";
import type {HTMLAttributes} from "vue";

import {useTeleportTarget} from "../../composables/useTeleportTarget";
import {NB_POPOVER_Z_INDEX, NB_Z_INDEX} from "../../theme/z-index";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {useCloseHandoff} from "./close-handoff";

defineOptions({name: "SidePanel", inheritAttrs: false});

const props = withDefaults(defineProps<{
    open: boolean;
    /** 读屏名（对话框角色的名字）；不画可见标题。 */
    label: string;
    /** 宽度（CSS 长度），不超过传送目标宽度的 90%。 */
    width?: string;
    /** 悬浮呼吸留白外观（服务 FA-2 右缘停靠）：启用 L1 `.nb-surface-glass-elevated` 与四缘呼吸边距。 */
    floating?: boolean;
    /** `floating` 为真时的四缘呼吸边距（px）；默认 14。 */
    inset?: number;
    /** 面板容器的附加样式类（与透传 `class` 一并经 `cn()` 合并）。 */
    contentClass?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    width: "420px",
    floating: false,
    inset: 14,
    contentClass: "",
});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    /** 关闭完成：内容已卸载、焦点栈已释放。 */
    (e: "closed"): void;
}>();

const teleportTo = useTeleportTarget(() => undefined);
// 面板不进模态序列，层级低于页面里的下拉；面板里的下拉、菜单取页面浮层档，压在面板上，不靠传送的先后。
provide(NB_POPOVER_Z_INDEX, NB_Z_INDEX.popover);

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

const panel = ref<HTMLElement | null>(null);
const panelStyle = computed(() => {
    if (props.floating) {
        const insetPx = `${String(Math.max(0, props.inset))}px`;
        return {
            zIndex: NB_Z_INDEX.sidePanel,
            width: `min(${props.width}, calc(100cqw - ${String(Math.max(0, props.inset) * 2)}px))`,
            top: `calc(var(--nb-side-panel-inset-top, 0px) + ${insetPx})`,
            right: insetPx,
            bottom: insetPx,
        };
    }
    return {zIndex: NB_Z_INDEX.sidePanel, width: `min(${props.width}, 90cqw)`};
});

function panelClass(extraClass: unknown): string {
    return cn(
        props.floating
            ? "nb-ui-side-panel nb-surface-glass-elevated fixed flex flex-col overflow-hidden rounded-[var(--radius-window)] text-[var(--text-main)] outline-none"
            : "nb-ui-side-panel nb-ui-popover-surface nb-ui-dialog-surface nb-ui-drawer-surface fixed right-0 flex flex-col text-[var(--text-main)] outline-none",
        props.contentClass,
        extraClass as ClassValue,
    );
}

const handoff = useCloseHandoff(() => props.open);
function onCloseAutoFocus(): void {
    handoff.schedule(() => emit("closed"));
}

/** 点外面、焦点移出都不关：边看页面边用面板。点触发器不算外面（Reka 判定），它切换开关。 */
function keepOpen(event: Event): void {
    event.preventDefault();
}

/**
 * Esc：只有焦点在面板里或触发器上时才关，焦点在页面别处时 Esc 是那里的事。内层控件已经处理过的（`.prevent`）、输入法
 * 正在组字时按的都不算，同 `dialog-close.ts`。Reka 在 window 上冒泡阶段监听，只有最上层收得到，面板里再开的浮层先拿到。
 */
function onEscapeKeyDown(event: KeyboardEvent): void {
    const handled = event.defaultPrevented || event.isComposing || event.keyCode === 229;
    event.preventDefault();
    if (handled || panel.value === null) return;
    const target = event.target instanceof Element ? event.target : null;
    const onTrigger = target?.closest("[aria-controls]")?.getAttribute("aria-controls") === panel.value.id;
    if (target !== null && (panel.value.contains(target) || onTrigger)) emit("update:open", false);
}
</script>

<template>
    <DialogRoot :open="props.open" :modal="false" @update:open="(value: boolean) => emit('update:open', value)">
        <DialogTrigger as-child>
            <slot name="trigger" />
        </DialogTrigger>
        <DialogPortal :to="teleportTo()">
            <DialogContent
                as-child
                :aria-describedby="undefined"
                @close-auto-focus="onCloseAutoFocus"
                @escape-key-down="onEscapeKeyDown"
                @pointer-down-outside="keepOpen"
                @focus-outside="keepOpen"
                @interact-outside="keepOpen"
            >
                <section
                    v-bind="omitClass($attrs)"
                    ref="panel"
                    :class="panelClass($attrs.class)"
                    :style="panelStyle"
                    data-side-panel
                    :data-side-panel-floating="props.floating ? '' : undefined"
                >
                    <DialogTitle class="sr-only">{{ props.label }}</DialogTitle>
                    <slot />
                </section>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
