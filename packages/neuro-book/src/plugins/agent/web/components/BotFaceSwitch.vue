<script setup lang="ts">
/**
 * Bot 面板头的分区切换（同名 .md）：对照定稿 `bot-delegates` `.tb-nav`，自然等高浅槽 + 真实滑动宣纸块 + 图标配文 + 暖橙胶囊角标。
 * 宽度收窄（右栏 300–450px 或 390px 窄屏）时按所在面板头宽度自动收成图标+角标，不溢出、不挤掉 Bot 名字。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

export interface BotFaceOption {
    readonly value: string;
    readonly label: string;
    readonly iconClass: string;
    readonly count?: number;
    readonly attention?: boolean;
}

const props = withDefaults(defineProps<{
    modelValue: string;
    options: readonly BotFaceOption[];
    label: string;
    /** 所在头宽小于该值时收成仅图标；缺省 3 项以上 480px、2 项 320px。 */
    compactBelow?: number;
}>(), {
    compactBelow: undefined,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const compact = ref(false);
const pill = ref<{readonly left: number; readonly width: number; readonly ready: boolean; readonly animated: boolean}>({
    left: 0,
    width: 0,
    ready: false,
    animated: false,
});

const threshold = computed(() => props.compactBelow ?? (props.options.length >= 3 ? 480 : 320));
const selectedIndex = computed(() => props.options.findIndex((opt) => opt.value === props.modelValue));
const tabStopValue = computed(() => (selectedIndex.value >= 0 ? props.options[selectedIndex.value]!.value : (props.options[0]?.value ?? "")));

function measurePill(animate: boolean): void {
    const root = rootRef.value;
    if (root === null) return;
    const active = root.querySelector<HTMLElement>(`[data-value="${CSS.escape(props.modelValue)}"]`);
    if (active === null || active.offsetWidth <= 0) {
        pill.value = {...pill.value, ready: false};
        return;
    }
    pill.value = {
        left: active.offsetLeft,
        width: active.offsetWidth,
        ready: true,
        animated: animate && pill.value.ready,
    };
}

let headObserver: ResizeObserver | null = null;
let selfObserver: ResizeObserver | null = null;

function hostHeader(): HTMLElement | null {
    return rootRef.value?.closest<HTMLElement>("[data-panel-head], [data-agent-head], [data-companion-head]") ?? null;
}

function updateCompact(): void {
    const header = hostHeader();
    if (header === null) return;
    const width = header.getBoundingClientRect().width;
    if (width <= 0) return;
    const next = width < threshold.value;
    if (next !== compact.value) {
        compact.value = next;
        void nextTick(() => measurePill(false));
    }
}

onMounted(() => {
    updateCompact();
    void nextTick(() => measurePill(false));
    if (typeof ResizeObserver === "function") {
        const header = hostHeader();
        if (header !== null) {
            headObserver = new ResizeObserver(() => {
                updateCompact();
                measurePill(false);
            });
            headObserver.observe(header);
        }
        if (rootRef.value !== null) {
            selfObserver = new ResizeObserver(() => measurePill(false));
            selfObserver.observe(rootRef.value);
        }
    }
});

onBeforeUnmount(() => {
    headObserver?.disconnect();
    selfObserver?.disconnect();
});

watch(() => props.modelValue, () => {
    void nextTick(() => measurePill(true));
});

watch(() => props.options.map((item) => `${item.value}:${item.label}:${item.count ?? 0}:${item.attention ? 1 : 0}`).join("|"), () => {
    updateCompact();
    void nextTick(() => measurePill(false));
});

function select(value: string): void {
    if (value !== props.modelValue) emit("update:modelValue", value);
}

function onKeydown(event: KeyboardEvent): void {
    const total = props.options.length;
    if (total <= 1) return;
    let nextIndex = -1;
    const current = Math.max(0, selectedIndex.value);
    if (event.key === "ArrowRight") nextIndex = (current + 1) % total;
    else if (event.key === "ArrowLeft") nextIndex = (current - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    else return;
    event.preventDefault();
    const target = props.options[nextIndex];
    if (target === undefined) return;
    select(target.value);
    void nextTick(() => {
        rootRef.value?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(target.value)}"]`)?.focus();
    });
}
</script>

<template>
    <div
        ref="rootRef"
        role="radiogroup"
        class="bf-switch nb-ui-focus-ring-offset-within"
        :class="{'is-compact': compact}"
        :aria-label="props.label"
        data-delegates-switch
        @keydown="onKeydown"
    >
        <span
            v-if="pill.ready"
            class="bf-switch__pill"
            :class="{'is-animated': pill.animated}"
            :style="{transform: `translateX(${pill.left}px)`, width: `${pill.width}px`}"
            data-segmented-indicator
            aria-hidden="true"
        />
        <button
            v-for="option in props.options"
            :key="option.value"
            type="button"
            role="radio"
            class="bf-switch__tab"
            :class="{'is-active': option.value === props.modelValue}"
            :data-value="option.value"
            :aria-checked="option.value === props.modelValue"
            :aria-label="option.label"
            :title="option.label"
            :tabindex="option.value === tabStopValue ? 0 : -1"
            @click="select(option.value)"
        >
            <span :class="[option.iconClass, 'bf-switch__icon']" aria-hidden="true" />
            <span class="bf-switch__label" :class="{'sr-only': compact}">{{ option.label }}</span>
            <span v-if="option.count !== undefined && option.count > 0" class="bf-switch__count" aria-hidden="true">{{ option.count > 99 ? "99+" : option.count }}</span>
            <span v-else-if="option.attention" class="bf-switch__dot" aria-hidden="true" />
        </button>
    </div>
</template>

<style scoped>
/* 面板头常经 Teleport 送进工作台头里，这里自带作用域圆角令牌，保证与白纸内圆角一致且不影响全局 nb-ui。 */
.bf-switch {
    --radius-control: 12px;
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    user-select: none;
}

.bf-switch__pill {
    position: absolute;
    top: 2px;
    bottom: 2px;
    left: 0;
    z-index: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: var(--panel-surface);
    box-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 0 0 0.5px color-mix(in srgb, var(--text-main) 7%, transparent);
    pointer-events: none;
    will-change: transform, width;
}

.bf-switch__pill.is-animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout);
}

.bf-switch__tab {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    padding: 0 11px;
    border: 0;
    border-radius: calc(var(--radius-control) - 3px);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    outline: none;
    transition: color var(--motion-fast) var(--ease-layout);
}

.bf-switch.is-compact .bf-switch__tab {
    padding: 0 8px;
    gap: 4px;
}

.bf-switch__tab:hover,
.bf-switch__tab.is-active {
    color: var(--text-main);
}

.bf-switch__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    opacity: 0.85;
}

.bf-switch__tab.is-active .bf-switch__icon {
    opacity: 1;
}

.bf-switch__count {
    min-width: 17px;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
    color: var(--text-inverse);
    font-size: 10.5px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 17px;
    text-align: center;
}

.bf-switch__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
}

@media (prefers-reduced-motion: reduce) {
    .bf-switch__pill.is-animated {
        transition: none;
    }
}
</style>
