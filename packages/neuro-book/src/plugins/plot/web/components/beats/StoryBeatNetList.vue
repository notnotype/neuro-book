<script setup lang="ts" generic="T extends ListRowBase">
/**
 * 侧栏的长列表（w00039 t54 第五段）：只挂视口里的行，行高由调用方给。合同见同名 `.md`。
 *
 * 偏移按行高的前缀和算（行一变整份重算一次，O(n)）；滚动时二分找第一行，挂到视口下沿为止。键盘只在列表这一站上处理，焦点不进行里，
 * 当前行写在 `aria-activedescendant` 上。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

export interface ListRowBase {
    readonly key: string;
    readonly h: number;
    readonly kind: "group" | "item";
    readonly option?: boolean;
    readonly expanded?: boolean;
}

/** 宿主拿到的口子（泛型组件取不了 `InstanceType`，宿主按这个类型接 ref）。 */
export interface ListHandle {
    scrollToKey(key: string, align?: "nearest" | "center"): void;
    focus(): void;
}

const props = withDefaults(defineProps<{rows: readonly T[]; activeKey: string | null; label: string; overscan?: number}>(), {overscan: 6});

const emit = defineEmits<{
    (event: "activate", key: string): void;
    (event: "toggle", key: string, open: boolean): void;
}>();

defineSlots<{row(props: {row: T; active: boolean}): unknown}>();

const uid = Math.random().toString(36).slice(2, 8);
const optionId = (key: string) => `bnl-${uid}-${key.replace(/[^\w-]/gu, "_")}`;

const viewportRef = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewH = ref(400);

const offsets = computed(() => {
    const out = new Float64Array(props.rows.length + 1);
    for (let i = 0; i < props.rows.length; i += 1) out[i + 1] = out[i]! + props.rows[i]!.h;
    return out;
});
const total = computed(() => offsets.value[props.rows.length] ?? 0);
const indexOfKey = computed(() => new Map(props.rows.map((r, i) => [r.key, i])));

const mounted = computed(() => {
    const off = offsets.value;
    const n = props.rows.length;
    if (n === 0) return [];
    const top = scrollTop.value;
    let lo = 0;
    let hi = n;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (off[mid + 1]! <= top) lo = mid + 1;
        else hi = mid;
    }
    const first = Math.max(0, lo - props.overscan);
    const out: {row: T; top: number}[] = [];
    let i = first;
    for (; i < n && off[i]! < top + viewH.value; i += 1) out.push({row: props.rows[i]!, top: off[i]!});
    for (let k = 0; k < props.overscan && i < n; k += 1, i += 1) out.push({row: props.rows[i]!, top: off[i]!});
    return out;
});

function onScroll() {
    scrollTop.value = viewportRef.value?.scrollTop ?? 0;
}

/** 把一行滚进视口：`nearest` 已经看得到就不动，`center` 滚到中间。 */
function scrollToKey(key: string, align: "nearest" | "center" = "nearest") {
    const el = viewportRef.value;
    const i = indexOfKey.value.get(key);
    if (!el || i === undefined) return;
    const top = offsets.value[i]!;
    const h = props.rows[i]!.h;
    let next = el.scrollTop;
    if (align === "center") next = top - (el.clientHeight - h) / 2;
    else if (top < el.scrollTop) next = top;
    else if (top + h > el.scrollTop + el.clientHeight) next = top + h - el.clientHeight;
    next = Math.max(0, Math.min(total.value - el.clientHeight, next));
    if (Math.abs(next - el.scrollTop) < 1) return;
    el.scrollTop = next;
    scrollTop.value = el.scrollTop;
}

function focus() {
    viewportRef.value?.focus({preventScroll: true});
}

defineExpose({scrollToKey, focus});

watch(
    () => props.activeKey,
    (key) => {
        if (key) void nextTick(() => scrollToKey(key));
    },
);

function step(from: number, dir: 1 | -1): number | null {
    for (let i = from + dir; i >= 0 && i < props.rows.length; i += dir) if (props.rows[i]!.option !== false) return i;
    return null;
}

function onKeydown(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const cur = props.activeKey ? (indexOfKey.value.get(props.activeKey) ?? -1) : -1;
    const row = cur >= 0 ? props.rows[cur]! : null;
    let next: number | null = null;
    switch (ev.key) {
        case "ArrowDown":
            next = step(cur, 1);
            break;
        case "ArrowUp":
            next = cur < 0 ? step(props.rows.length, -1) : step(cur, -1);
            break;
        case "Home":
            next = step(-1, 1);
            break;
        case "End":
            next = step(props.rows.length, -1);
            break;
        case "Enter":
        case " ":
            if (!row) return;
            ev.preventDefault();
            if (row.kind === "group") emit("toggle", row.key, !row.expanded);
            else emit("activate", row.key);
            return;
        case "ArrowRight":
        case "ArrowLeft":
            if (row?.kind !== "group") return;
            ev.preventDefault();
            emit("toggle", row.key, ev.key === "ArrowRight");
            return;
        default:
            return;
    }
    ev.preventDefault();
    if (next !== null) emit("activate", props.rows[next]!.key);
}

function onRowClick(row: T) {
    if (row.option === false) return;
    emit("activate", row.key);
    if (row.kind === "group") emit("toggle", row.key, !row.expanded);
}

let resize: ResizeObserver | null = null;
onMounted(() => {
    const el = viewportRef.value;
    if (!el) return;
    viewH.value = el.clientHeight;
    resize = new ResizeObserver(() => {
        viewH.value = el.clientHeight;
    });
    resize.observe(el);
});
onBeforeUnmount(() => resize?.disconnect());
</script>

<template>
    <div
        ref="viewportRef"
        class="bnl nb-ui-scrollbar-thin"
        role="listbox"
        tabindex="0"
        :aria-label="label"
        :aria-activedescendant="activeKey && indexOfKey.has(activeKey) ? optionId(activeKey) : undefined"
        :data-bn-list-rows="mounted.length"
        :data-bn-list-total="rows.length"
        @scroll.passive="onScroll"
        @keydown="onKeydown"
    >
        <div class="bnl-space" :style="{height: `${total}px`}">
            <div
                v-for="m in mounted"
                :id="optionId(m.row.key)"
                :key="m.row.key"
                class="bnl-row"
                :class="[`is-${m.row.kind}`, {'is-active': m.row.key === activeKey, 'is-static': m.row.option === false}]"
                :style="{transform: `translateY(${m.top}px)`, height: `${m.row.h}px`}"
                :role="m.row.option === false ? 'presentation' : 'option'"
                :aria-selected="m.row.option === false ? undefined : m.row.key === activeKey"
                :aria-expanded="m.row.kind === 'group' && m.row.option !== false ? Boolean(m.row.expanded) : undefined"
                :data-bn-list-key="m.row.key"
                @click="onRowClick(m.row)"
            >
                <slot name="row" :row="m.row" :active="m.row.key === activeKey" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.bnl {
    position: relative;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    outline: none;
    overscroll-behavior: contain;
}

.bnl:focus-visible {
    box-shadow: inset 0 0 0 2px var(--focus-outline);
}

.bnl-space {
    position: relative;
}

.bnl-row {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    box-sizing: border-box;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bnl-row.is-static {
    cursor: default;
}

.bnl-row:not(.is-static):hover {
    background-color: color-mix(in srgb, var(--bg-hover) 70%, transparent);
}

/* 当前行：淡强调底，左边一道竖条（和画布上选中的强调色是同一个东西） */
.bnl-row.is-active {
    background-color: color-mix(in srgb, var(--accent-bg) 55%, transparent);
}

.bnl-row::before {
    content: "";
    position: absolute;
    left: 0;
    top: 4px;
    bottom: 4px;
    width: 2px;
    border-radius: 0 2px 2px 0;
    background: var(--accent-main);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bnl-row.is-active::before {
    opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
    .bnl-row,
    .bnl-row::before {
        transition: none;
    }
}
</style>
