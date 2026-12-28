<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed, mergeProps, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuPortal,
    DropdownMenuRoot,
    DropdownMenuTrigger,
} from "reka-ui";

import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {usePopupScroll} from "../../composables/usePopupScroll";
import {useUiText} from "../../text-port";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {elementOf} from "../../utils/element-of";
import {moveRoving, rovingMove} from "../../utils/roving";
import PopupScrollbar from "../popup/PopupScrollbar.vue";
import {toPopoverReference} from "../popup/popover-anchor";
import type {ControlSize} from "../shared-types";
import {packFilterBar} from "./filter-bar-pack";
import {focusRingClass} from "./focus-ring";
import type {FocusRingStyle} from "./focus-ring";

defineOptions({inheritAttrs: false});

/**
 * 单行浮纸筛选条（同名 .md，w00076 t15 定稿，对照 `filter.html#a-1200` 线条图标版）：
 * - 永远单行、不折行、不溢出；每项带线条图标与零跳动标签；
 * - 放不下的自动收进末端“更多”菜单，“更多”触发器与菜单项均带线条图标；
 * - 选中收起项时“更多”原地浮起显影该项，前排各项数量、位置与宽度不变；
 * - 可选 `hideEmpty` 自动隐藏 count === 0 且未选中的项。
 */

export type FilterBarValue = string | number | boolean | null;
export type FilterBarSize = Extract<ControlSize, "sm" | "md" | "touch">;

export type FilterBarOption = {
    value: FilterBarValue;
    label: string;
    iconClass?: string;
    count?: number;
    disabled?: boolean;
    title?: string;
    testId?: string;
};

const props = withDefaults(defineProps<{
    modelValue: FilterBarValue;
    options: readonly FilterBarOption[];
    ariaLabel?: string;
    size?: FilterBarSize;
    hideEmpty?: boolean;
    moreLabel?: string;
    moreIconClass?: string;
    disabled?: boolean;
    readonly?: boolean;
    focusRing?: FocusRingStyle;
    itemClass?: string;
    activeItemClass?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    ariaLabel: "",
    size: "sm",
    hideEmpty: false,
    moreLabel: undefined,
    moreIconClass: "i-lucide-ellipsis",
    disabled: false,
    readonly: false,
    focusRing: "outer",
    itemClass: "",
    activeItemClass: "",
});

const emit = defineEmits<{
    (e: "update:modelValue", value: FilterBarValue): void;
}>();

const text = useUiText();
const moreText = computed(() => props.moreLabel ?? text("filterBar.more"));
const moreMenuLabel = computed(() => text("filterBar.moreMenu"));

function optionKey(option: FilterBarOption): string {
    return `${typeof option.value}:${String(option.value)}`;
}

function isSelected(option: FilterBarOption): boolean {
    return option.value === props.modelValue;
}

function optionDisabled(option: FilterBarOption): boolean {
    return props.disabled || option.disabled === true;
}

/** 经过 hideEmpty 过滤后的有效项：count === 0 且当前未选中的项不出现，正停在它上面时保留以免踏空。 */
const effectiveOptions = computed(() => {
    if (!props.hideEmpty) return props.options;
    return props.options.filter((option) => option.count === undefined || option.count > 0 || isSelected(option));
});

/** 有数字计数时预留同量级最小宽度（至少 2ch），数字在 0–99 间变动时不推动相邻项。 */
const countMinWidth = computed(() => {
    let maxDigits = 0;
    for (const option of effectiveOptions.value) {
        if (option.count !== undefined) {
            maxDigits = Math.max(maxDigits, String(option.count).length);
        }
    }
    return maxDigits > 0 ? `${String(Math.max(2, maxDigits))}ch` : undefined;
});

/** 测量层“更多 N”闲置态使用的代表位数字符串：同量级预留，避免测出来的闲置宽度小于真实宽度。 */
const idleCountPlaceholder = computed(() => String(Math.max(effectiveOptions.value.length, 10)));

const rootRef = ref<HTMLDivElement | null>(null);
const measureRef = ref<HTMLDivElement | null>(null);
const moreTriggerRef = ref<HTMLElement | null>(null);
const visibleCount = ref(effectiveOptions.value.length);
const moreOpen = ref(false);

function setMoreTriggerRef(element: unknown): void {
    moreTriggerRef.value = elementOf(element);
}

const unscaledAnchor = computed(() => toPopoverReference(moreTriggerRef.value));
const {zIndex} = usePopoverLayer();
const scroll = usePopupScroll();

/** 测量并计算前排可见项数。不依赖当前选中项，因此选中切换不挪动前排。 */
function measure(): void {
    const root = rootRef.value;
    const layer = measureRef.value;
    const items = effectiveOptions.value;
    if (items.length === 0) {
        visibleCount.value = 0;
        return;
    }
    if (root === null || layer === null) {
        visibleCount.value = items.length;
        return;
    }
    const available = root.clientWidth;
    if (available <= 0) {
        visibleCount.value = items.length;
        return;
    }

    const itemNodes = Array.from(layer.querySelectorAll<HTMLElement>("[data-measure-item]"));
    const moreActiveNodes = Array.from(layer.querySelectorAll<HTMLElement>("[data-measure-more-active]"));
    const moreIdleNode = layer.querySelector<HTMLElement>("[data-measure-more-idle]");
    if (itemNodes.length !== items.length || moreActiveNodes.length !== items.length) {
        visibleCount.value = items.length;
        return;
    }

    const gap = Number.parseFloat(getComputedStyle(root).columnGap) || 2;
    const moreIdleW = moreIdleNode?.getBoundingClientRect().width ?? 0;
    const packItems = items.map((option, index) => ({
        key: optionKey(option),
        width: itemNodes[index]!.getBoundingClientRect().width,
        moreWidth: moreActiveNodes[index]!.getBoundingClientRect().width,
    }));

    const packed = packFilterBar({
        items: packItems,
        moreIdleWidth: () => moreIdleW,
        gap,
        available,
    });
    visibleCount.value = packed.visibleCount;
}

let observer: ResizeObserver | null = null;
onMounted(() => {
    if (typeof ResizeObserver === "function") {
        observer = new ResizeObserver(() => measure());
    }
    watch([rootRef, measureRef], ([root, layer], _previous, onCleanup) => {
        if (root === null || layer === null) return;
        observer?.observe(root);
        observer?.observe(layer);
        onCleanup(() => observer?.disconnect());
        measure();
    }, {immediate: true});
    // 字体加载完毕后复测一次，防止自定义字体替换导致字宽变大而溢出。
    if (typeof document !== "undefined" && document.fonts?.ready) {
        void document.fonts.ready.then(() => measure());
    }
});
onBeforeUnmount(() => observer?.disconnect());

watch(
    () => [
        effectiveOptions.value.map((opt) => `${optionKey(opt)}:${opt.label}:${opt.iconClass ?? ""}:${opt.count ?? ""}`).join("|"),
        props.size,
        moreText.value,
        props.moreIconClass,
    ],
    () => {
        measure();
    },
    {flush: "post"},
);

const clampedVisibleCount = computed(() => Math.min(visibleCount.value, effectiveOptions.value.length));
const visibleOptions = computed(() => effectiveOptions.value.slice(0, clampedVisibleCount.value));
const hiddenOptions = computed(() => effectiveOptions.value.slice(clampedVisibleCount.value));
const activeHidden = computed(() => hiddenOptions.value.find((option) => isSelected(option)) ?? null);
const allHiddenDisabled = computed(() => hiddenOptions.value.length > 0 && hiddenOptions.value.every((option) => optionDisabled(option)));

watch(() => hiddenOptions.value.length, (len) => {
    if (len === 0 && moreOpen.value) moreOpen.value = false;
});
watch(() => props.readonly || props.disabled, (locked) => {
    if (locked && moreOpen.value) moreOpen.value = false;
});

/** Tab 停靠点：选中的前排启用项 > 含选中隐藏项的“更多”按钮 > 第一个启用项（或“更多”）。 */
const tabStopTarget = computed<string | null>(() => {
    if (props.disabled) return null;
    const activeVisible = visibleOptions.value.find((opt) => isSelected(opt) && !optionDisabled(opt));
    if (activeVisible !== undefined) return optionKey(activeVisible);
    if (activeHidden.value !== null && !allHiddenDisabled.value) return "__more__";
    const firstEnabled = visibleOptions.value.find((opt) => !optionDisabled(opt));
    if (firstEnabled !== undefined) return optionKey(firstEnabled);
    if (hiddenOptions.value.length > 0 && !allHiddenDisabled.value) return "__more__";
    return null;
});

function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}

function rootAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
    return mergeProps(
        {
            "aria-label": props.ariaLabel || undefined,
            "aria-disabled": props.disabled || undefined,
        },
        omitClass(attrs),
    );
}

function rootClass(extraClass: unknown): string {
    return cn(
        "relative flex w-full min-w-0 max-w-full flex-nowrap items-center gap-[var(--space-1)] select-none box-border",
        props.disabled ? "opacity-45" : "",
        extraClass as ClassValue,
    );
}

const buttonBoxClass = computed(() => {
    if (props.size === "touch") {
        return "h-[44px] px-3 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-md)]";
    }
    if (props.size === "md") {
        return "h-[var(--control-h-md)] px-2.5 gap-1.5 rounded-[var(--radius-button-md)] text-[length:var(--text-sm)]";
    }
    return "h-[var(--control-h-sm)] px-2 gap-1.5 rounded-[var(--radius-control)] text-[length:var(--text-xs)]";
});

const countTextClass = computed(() => (props.size === "md" || props.size === "touch" ? "text-[length:var(--text-xs)]" : "text-[length:var(--text-2xs)]"));

function itemButtonClass(option: FilterBarOption): string {
    const selected = isSelected(option);
    return cn(
        focusRingClass(props.focusRing),
        "group relative inline-flex min-w-0 shrink items-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent",
        "transition-[background-color,border-color,color,box-shadow,transform,opacity,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]",
        buttonBoxClass.value,
        selected
            ? "nb-ui-plate text-[var(--text-main)] [font-weight:var(--weight-strong)]"
            : props.readonly
                ? "text-[var(--text-secondary)] [font-weight:var(--weight-medium)]"
                : "text-[var(--text-secondary)] [font-weight:var(--weight-medium)] hover:bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)] hover:text-[var(--text-main)]",
        option.disabled === true && !props.disabled ? "opacity-35" : "",
        props.readonly ? "cursor-default" : "cursor-pointer not-disabled:active:scale-[0.975]",
        "disabled:cursor-not-allowed disabled:hover:bg-transparent",
        props.itemClass,
        selected ? props.activeItemClass : "",
    );
}

const moreButtonClass = computed(() => {
    const active = activeHidden.value !== null;
    return cn(
        focusRingClass(props.focusRing),
        "group relative inline-flex min-w-0 shrink items-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent",
        "transition-[background-color,border-color,color,box-shadow,transform,opacity,outline-color] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]",
        buttonBoxClass.value,
        active
            ? "nb-ui-plate text-[var(--text-main)] [font-weight:var(--weight-strong)]"
            : moreOpen.value
                ? "bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)] text-[var(--text-main)] [font-weight:var(--weight-medium)]"
                : props.readonly
                    ? "text-[var(--text-muted)] [font-weight:var(--weight-medium)]"
                    : "text-[var(--text-muted)] [font-weight:var(--weight-medium)] hover:bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)] hover:text-[var(--text-main)]",
        props.readonly ? "cursor-default" : "cursor-pointer not-disabled:active:scale-[0.975]",
        "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent",
        props.itemClass,
        active ? props.activeItemClass : "",
    );
});

const moreAriaLabel = computed(() => {
    if (activeHidden.value !== null) {
        return `${activeHidden.value.title || activeHidden.value.label}（${moreText.value}）`;
    }
    return `${moreText.value}（${String(hiddenOptions.value.length)}）`;
});

function selectOption(option: FilterBarOption): void {
    if (optionDisabled(option) || props.readonly) return;
    emit("update:modelValue", option.value);
}

function handleMoreOpenChange(next: boolean): void {
    if (next && (props.readonly || props.disabled || allHiddenDisabled.value)) return;
    moreOpen.value = next;
}

function selectFromMore(option: FilterBarOption): void {
    if (optionDisabled(option) || props.readonly) return;
    emit("update:modelValue", option.value);
    moreOpen.value = false;
}

let interactedOutside = false;
function onInteractOutside(): void {
    interactedOutside = true;
}
function onCloseAutoFocus(event: Event): void {
    event.preventDefault();
    const returning = !interactedOutside;
    interactedOutside = false;
    if (!returning) return;
    setTimeout(() => {
        const active = document.activeElement;
        if (active !== null && active !== document.body && active.isConnected) return;
        moreTriggerRef.value?.focus();
    }, 0);
}

/** 条上键盘漫游：ArrowLeft / ArrowRight / Home / End 在启用项与“更多”之间移动焦点；“更多”按 ArrowDown 展开菜单。 */
function handleBarKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target === null) return;
    const isMore = target.hasAttribute("data-filter-more");
    if (isMore && event.key === "ArrowDown") {
        if (!props.readonly && !props.disabled && !allHiddenDisabled.value) {
            event.preventDefault();
            moreOpen.value = true;
        }
        return;
    }

    const move = rovingMove(event.key, "horizontal");
    if (move === null) return;

    const buttons = Array.from(rootRef.value?.querySelectorAll<HTMLButtonElement>("button[data-filter-roving]:not(:disabled)") ?? []);
    if (buttons.length <= 1) return;
    const currentIndex = buttons.indexOf(target as HTMLButtonElement);
    if (currentIndex === -1) return;

    event.preventDefault();
    const nextIndex = moveRoving(buttons, currentIndex, move);
    buttons[nextIndex]?.focus();
}
</script>

<template>
    <div
        ref="rootRef"
        role="group"
        v-bind="rootAttrs($attrs)"
        :class="rootClass($attrs.class)"
        :data-visible-count="visibleOptions.length"
        :data-hidden-count="hiddenOptions.length"
        @keydown="handleBarKeydown"
    >
        <button
            v-for="option in visibleOptions"
            :key="optionKey(option)"
            type="button"
            data-filter-roving
            :data-filter-value="String(option.value)"
            :aria-pressed="isSelected(option)"
            :aria-readonly="props.readonly ? 'true' : undefined"
            :tabindex="optionKey(option) === tabStopTarget ? 0 : -1"
            :disabled="optionDisabled(option)"
            :aria-label="option.title || option.label"
            :title="option.title || option.label"
            :data-testid="option.testId"
            :class="itemButtonClass(option)"
            @click="selectOption(option)"
        >
            <span
                v-if="option.iconClass"
                :class="[
                    option.iconClass,
                    isSelected(option)
                        ? 'text-[var(--accent-main)]'
                        : props.readonly
                            ? 'text-[var(--text-muted)]'
                            : 'text-[var(--text-muted)] group-hover:text-[var(--text-main)]',
                ]"
                class="size-4 shrink-0 transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                aria-hidden="true"
            />
            <span class="nb-ui-bold-stable" :data-label="option.label">
                <span>{{ option.label }}</span>
            </span>
            <span
                v-if="option.count !== undefined"
                class="shrink-0 text-left tabular-nums leading-none [font-weight:var(--weight-medium)] transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                :class="[countTextClass, isSelected(option) ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]']"
                :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
            >
                {{ option.count }}
            </span>
        </button>

        <DropdownMenuRoot v-if="hiddenOptions.length > 0" :modal="false" :open="moreOpen" @update:open="handleMoreOpenChange">
            <DropdownMenuTrigger :ref="setMoreTriggerRef" as-child :disabled="props.disabled || allHiddenDisabled">
                <button
                    type="button"
                    data-filter-roving
                    data-filter-more
                    :data-has-active="activeHidden !== null ? 'true' : undefined"
                    :aria-label="moreAriaLabel"
                    :title="moreAriaLabel"
                    :aria-readonly="props.readonly ? 'true' : undefined"
                    :tabindex="tabStopTarget === '__more__' ? 0 : -1"
                    :disabled="props.disabled || allHiddenDisabled"
                    :class="moreButtonClass"
                >
                    <span
                        :class="[
                            activeHidden?.iconClass || props.moreIconClass,
                            activeHidden !== null
                                ? 'text-[var(--accent-main)]'
                                : props.readonly
                                    ? 'text-[var(--text-muted)]'
                                    : 'text-[var(--text-muted)] group-hover:text-[var(--text-main)]',
                        ]"
                        class="size-4 shrink-0 transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)]"
                        aria-hidden="true"
                    />
                    <span
                        v-if="activeHidden !== null"
                        class="nb-ui-bold-stable"
                        :data-label="activeHidden.label"
                    >
                        <span>{{ activeHidden.label }}</span>
                    </span>
                    <span v-else class="truncate">{{ moreText }}</span>
                    <span
                        v-if="activeHidden === null || activeHidden.count !== undefined"
                        class="shrink-0 text-left tabular-nums leading-none [font-weight:var(--weight-medium)]"
                        :class="[countTextClass, activeHidden !== null ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]']"
                        :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
                    >
                        {{ activeHidden !== null ? activeHidden.count : hiddenOptions.length }}
                    </span>
                    <span
                        class="i-lucide-chevron-down size-3.5 shrink-0 text-[var(--text-muted)] transition-transform motion-reduce:transition-none [transition-duration:var(--motion-base)] [transition-timing-function:var(--ease-layout)]"
                        :class="moreOpen ? 'rotate-180' : ''"
                        aria-hidden="true"
                    />
                </button>
            </DropdownMenuTrigger>

            <DropdownMenuPortal v-if="moreOpen">
                <DropdownMenuContent
                    :reference="unscaledAnchor"
                    align="end"
                    side="bottom"
                    :side-offset="6"
                    :avoid-collisions="true"
                    :collision-padding="8"
                    :aria-label="moreMenuLabel"
                    data-filter-more-menu
                    class="nb-ui-popover-surface nb-ui-menu-surface nb-ui-popover-motion relative flex min-w-[176px] max-h-[var(--reka-popper-available-height)] flex-col overflow-hidden"
                    :style="{zIndex}"
                    @interact-outside="onInteractOutside"
                    @close-auto-focus="onCloseAutoFocus"
                >
                    <div
                        :ref="scroll.setViewport"
                        class="nb-ui-popover-scroll w-full"
                        :class="scroll.fadeClass.value"
                        :style="scroll.viewportStyle.value"
                        @scroll="scroll.onScroll"
                    >
                        <DropdownMenuItem
                            v-for="option in hiddenOptions"
                            :key="optionKey(option)"
                            role="menuitemradio"
                            :aria-checked="isSelected(option)"
                            :disabled="optionDisabled(option)"
                            :text-value="option.label"
                            :data-filter-menu-value="String(option.value)"
                            class="nb-ui-menu-item"
                            :class="isSelected(option) ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] [font-weight:var(--weight-strong)]' : ''"
                            @select="selectFromMore(option)"
                        >
                            <span
                                v-if="option.iconClass"
                                :class="[option.iconClass, isSelected(option) ? 'text-[var(--accent-main)]' : 'text-[var(--text-muted)]']"
                                class="nb-ui-menu-item__icon shrink-0"
                                aria-hidden="true"
                            />
                            <span class="nb-ui-menu-item__label">{{ option.label }}</span>
                            <span class="ml-2 inline-flex shrink-0 items-center gap-1.5 tabular-nums text-[length:var(--text-xs)]" :class="isSelected(option) ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'">
                                <span v-if="isSelected(option)" class="i-lucide-check size-3.5 text-[var(--accent-main)]" aria-hidden="true" />
                                <span v-if="option.count !== undefined">{{ option.count }}</span>
                            </span>
                        </DropdownMenuItem>
                    </div>
                    <PopupScrollbar :scroll="scroll" />
                </DropdownMenuContent>
            </DropdownMenuPortal>
        </DropdownMenuRoot>

        <!-- 离屏测量层：按选中粗体态实测每项宽度与“更多”宽度；不含按钮、角色或 id，不进无障碍树。 -->
        <div ref="measureRef" class="nb-ui-filter-bar__measure" aria-hidden="true" inert>
            <span
                v-for="option in effectiveOptions"
                :key="`item:${optionKey(option)}`"
                data-measure-item
                class="inline-flex shrink-0 items-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent [font-weight:var(--weight-strong)]"
                :class="buttonBoxClass"
            >
                <span v-if="option.iconClass" class="size-4 shrink-0" />
                <span>{{ option.label }}</span>
                <span
                    v-if="option.count !== undefined"
                    class="shrink-0 tabular-nums leading-none [font-weight:var(--weight-medium)]"
                    :class="countTextClass"
                    :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
                >{{ option.count }}</span>
            </span>

            <span
                v-for="option in effectiveOptions"
                :key="`more:${optionKey(option)}`"
                data-measure-more-active
                class="inline-flex shrink-0 items-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent [font-weight:var(--weight-strong)]"
                :class="buttonBoxClass"
            >
                <span class="size-4 shrink-0" />
                <span>{{ option.label }}</span>
                <span
                    v-if="option.count !== undefined"
                    class="shrink-0 tabular-nums leading-none [font-weight:var(--weight-medium)]"
                    :class="countTextClass"
                    :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
                >{{ option.count }}</span>
                <span class="size-3.5 shrink-0" />
            </span>

            <span
                data-measure-more-idle
                class="inline-flex shrink-0 items-center whitespace-nowrap box-border border-[length:var(--border-w)] border-transparent [font-weight:var(--weight-medium)]"
                :class="buttonBoxClass"
            >
                <span class="size-4 shrink-0" />
                <span>{{ moreText }}</span>
                <span
                    class="shrink-0 tabular-nums leading-none [font-weight:var(--weight-medium)]"
                    :class="countTextClass"
                    :style="countMinWidth ? {minWidth: countMinWidth} : undefined"
                >{{ idleCountPlaceholder }}</span>
                <span class="size-3.5 shrink-0" />
            </span>
        </div>
    </div>
</template>

<style scoped>
.nb-ui-filter-bar__measure {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
    white-space: nowrap;
}
</style>
