<script setup lang="ts">
/**
 * Bot 面板头的分区切换（同名 .md）：按 2026-12-28 通过稿画法（house-style.md / right-final/draft.html），
 * 不用浅色底槽分段条，各项直接排开，选中的单独浮起一块（宣纸白面 + 轻阴影），图标与暖橙角标保留。
 * 文字按粗体预留宽度，角标在选中与未选中间始终占位，确保来回切换时每一项的左边位置和宽度一个像素都不挪。
 * 宽度收窄（右栏 300–450px 或 390px 窄屏）时按所在面板头宽度自动收成固定宽高图标按钮，角标挂图标右上角，同样零挪位。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch} from "vue";

export interface BotFaceOption {
    readonly value: string;
    readonly label: string;
    /** 悬停提示与读屏名；不给时同 `label`。`label` 写短名时在这里写全称。 */
    readonly title?: string;
    readonly iconClass: string;
    readonly count?: number;
    readonly attention?: boolean;
}

const props = withDefaults(defineProps<{
    modelValue: string;
    options: readonly BotFaceOption[];
    label: string;
    /** 所在头宽小于该值时收成仅图标；缺省 3 项以上 400px、2 项 320px。 */
    compactBelow?: number;
    /** 经 Teleport 迁入的工作台头槽位元素：跨布局切换时据它即时重绑宽度观察者（B5）。 */
    hostEl?: HTMLElement | null;
}>(), {
    compactBelow: undefined,
    hostEl: null,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const compact = ref(false);
/** 中间一档：只写字、不画图标。右栏常见的 400 到 500px 里三个词放得下，三个词加三枚图标放不下。 */
const plain = ref(false);

const threshold = computed(() => props.compactBelow ?? (props.options.length >= 3 ? 400 : 320));
const fullThreshold = computed(() => (props.options.length >= 3 ? 500 : threshold.value));
const selectedIndex = computed(() => props.options.findIndex((opt) => opt.value === props.modelValue));
const tabStopValue = computed(() => (selectedIndex.value >= 0 ? props.options[selectedIndex.value]!.value : (props.options[0]?.value ?? "")));

let headObserver: ResizeObserver | null = null;
let observedHeader: HTMLElement | null = null;

function hostHeader(): HTMLElement | null {
    const fromProp = props.hostEl?.closest<HTMLElement>("[data-panel-head], [data-agent-head], [data-companion-head]") ?? null;
    if (fromProp !== null) return fromProp;
    return rootRef.value?.closest<HTMLElement>("[data-panel-head], [data-agent-head], [data-companion-head]") ?? null;
}

function updateCompact(): void {
    const header = observedHeader ?? hostHeader();
    if (header === null) return;
    const width = header.getBoundingClientRect().width;
    if (width <= 0) return;
    const next = width < threshold.value;
    if (next !== compact.value) compact.value = next;
    const nextPlain = !next && width < fullThreshold.value;
    if (nextPlain !== plain.value) plain.value = nextPlain;
}

/** 每次挂载、跨布局 Teleport 迁移或更新时核对所在头容器：头容器换了就立刻解绑旧观察者、重绑新头并重算紧凑态。 */
function syncHostHeader(): void {
    const next = hostHeader();
    if (next !== observedHeader) {
        headObserver?.disconnect();
        headObserver = null;
        observedHeader = next;
        if (next !== null && typeof ResizeObserver === "function") {
            headObserver = new ResizeObserver(updateCompact);
            headObserver.observe(next);
        }
    }
    updateCompact();
}

onMounted(() => {
    syncHostHeader();
});

onUpdated(() => {
    syncHostHeader();
});

onBeforeUnmount(() => {
    headObserver?.disconnect();
    headObserver = null;
    observedHeader = null;
});

watch(() => props.hostEl, () => {
    void nextTick(syncHostHeader);
}, {flush: "post"});

watch(() => props.options.length, () => {
    syncHostHeader();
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
        class="bf-switch"
        :class="{'is-compact': compact, 'is-plain': plain}"
        :aria-label="props.label"
        data-delegates-switch
        @keydown="onKeydown"
    >
        <button
            v-for="option in props.options"
            :key="option.value"
            type="button"
            role="radio"
            class="bf-switch__tab nb-ui-focus-ring"
            :class="{'is-active': option.value === props.modelValue}"
            :data-value="option.value"
            :aria-checked="option.value === props.modelValue"
            :aria-label="option.title ?? option.label"
            :title="option.title ?? option.label"
            :tabindex="option.value === tabStopValue ? 0 : -1"
            @click="select(option.value)"
        >
            <span v-if="!plain" :class="[option.iconClass, 'bf-switch__icon']" aria-hidden="true" />
            <span class="bf-switch__label" :class="{'sr-only': compact}" :data-label="option.label">{{ option.label }}</span>
            <span v-if="option.count !== undefined && option.count > 0" class="bf-switch__count" aria-hidden="true">{{ option.count > 99 ? "99+" : option.count }}</span>
            <span v-else-if="option.attention" class="bf-switch__dot" aria-hidden="true" />
        </button>
    </div>
</template>

<style scoped>
/*
 * 无浅色底槽分段条（house-style.md 2026-12-28 / right-final/draft.html `.r-nav`）：
 * 各项直接排开，选中项单独浮起一块（宣纸白面 + 轻阴影）；面板头常经 Teleport 送进工作台头里，
 * 因此组件自带圆角作用域，保证与白纸圆角一致且不影响全局 nb-ui。
 */
.bf-switch {
    --radius-control: 12px;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 2px 1px;
    overflow: visible;
    background: transparent;
    user-select: none;
}

.bf-switch__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    overflow: visible;
    border: var(--border-w, 1px) solid transparent;
    border-radius: calc(var(--radius-control) - 3px);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.bf-switch__tab:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

/* 选中项消费 --surface-elevated（亮色纯白 #ffffff、暗色高一阶暖炭 #2e2a26），真浮于纸面之上（P1-5 / P0-6）。 */
.bf-switch__tab.is-active {
    border-color: color-mix(in srgb, var(--text-main) 11%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

:root[data-nb-appearance="dark"] .bf-switch__tab.is-active {
    border-color: color-mix(in srgb, var(--text-main) 12%, transparent);
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 35%, transparent);
}

/* 粗体预留宽：选中态字重变粗时按钮宽度保持 0px 变化，不推挤相邻项。 */
.bf-switch__label {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}

.bf-switch__label::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
    user-select: none;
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
    flex-shrink: 0;
    min-width: 17px;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 10.5px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 17px;
    text-align: center;
}

.bf-switch__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
}

.bf-switch.is-plain {
    gap: 1px;
}

.bf-switch.is-plain .bf-switch__tab {
    height: 28px;
    padding: 0 8px;
}

/* 窄栏紧凑态：每个图标按钮固定 36×30px，角标外挂右上角加纸面色切口，与居中 14px 图标保持 0% 重叠（P0-2）。 */
.bf-switch.is-compact {
    gap: 5px;
}

.bf-switch.is-compact .bf-switch__tab {
    width: 36px;
    height: 30px;
    padding: 0;
    gap: 0;
}

.bf-switch.is-compact .bf-switch__count {
    position: absolute;
    top: -3px;
    right: -4px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    font-size: 9.5px;
    line-height: 14px;
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}

.bf-switch.is-compact .bf-switch__dot {
    position: absolute;
    top: 2px;
    right: 3px;
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}

@media (prefers-reduced-motion: reduce) {
    .bf-switch__tab {
        transition: none;
    }
}
</style>
