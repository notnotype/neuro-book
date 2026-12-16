<script setup lang="ts">
/**
 * 站点分页条（原 nb-ui `Pagination` 下沉至官方站共用外壳）：页数多时折成固定 7 格，翻页时宽度与箭头位置不变。
 */
import {computed, ref, watch} from "vue";
import {IconButton} from "@notnotype/nb-ui/components";
import {useUiText} from "@notnotype/nb-ui/text-port";

const props = withDefaults(defineProps<{
    modelValue: number;
    pageCount: number;
    disabled?: boolean;
    prevLabel?: string;
    nextLabel?: string;
    navLabel?: string;
}>(), {
    disabled: false,
});

const emit = defineEmits<{
    "update:modelValue": [page: number];
}>();

const text = useUiText();
const navRef = ref<HTMLElement | null>(null);
const MAX_CELLS = 7;

const lastPage = computed(() => (Number.isFinite(props.pageCount) ? Math.max(1, Math.floor(props.pageCount)) : 1));
const current = computed(() => {
    const page = Number.isFinite(props.modelValue) ? Math.round(props.modelValue) : 1;
    return Math.min(Math.max(page, 1), lastPage.value);
});

type Cell = {kind: "page"; page: number} | {kind: "gap"; side: "start" | "end"};

const cells = computed<Cell[]>(() => {
    const last = lastPage.value;
    const page = current.value;
    const pages = (...list: number[]): Cell[] => list.map((value) => ({kind: "page", page: value}));
    if (last <= MAX_CELLS) return pages(...Array.from({length: last}, (_, index) => index + 1));
    if (page <= 4) return [...pages(1, 2, 3, 4, 5), {kind: "gap", side: "end"}, ...pages(last)];
    if (page >= last - 3) return [...pages(1), {kind: "gap", side: "start"}, ...pages(last - 4, last - 3, last - 2, last - 1, last)];
    return [...pages(1), {kind: "gap", side: "start"}, ...pages(page - 1, page, page + 1), {kind: "gap", side: "end"}, ...pages(last)];
});

let focusWasInside = false;
watch([current, lastPage, () => props.disabled], () => {
    focusWasInside = navRef.value?.contains(document.activeElement) ?? false;
}, {flush: "pre"});
watch([current, lastPage, () => props.disabled], () => {
    const nav = navRef.value;
    if (!focusWasInside || !nav) return;
    const active = document.activeElement;
    const stillUsable = nav.contains(active) && !(active instanceof HTMLButtonElement && active.disabled);
    if (stillUsable) return;
    const target = nav.querySelector<HTMLButtonElement>("button[aria-current='page']");
    if (target && !target.disabled) target.focus();
}, {flush: "post"});

function go(page: number): void {
    if (props.disabled || page === current.value || page < 1 || page > lastPage.value) return;
    emit("update:modelValue", page);
}
</script>

<template>
    <nav ref="navRef" class="site-pagination" :aria-label="props.navLabel ?? text('pagination.nav')">
        <IconButton
            size="sm"
            icon-class="i-lucide-chevron-left"
            :title="props.prevLabel ?? text('pagination.prev')"
            :disabled="props.disabled || current <= 1"
            @click="go(current - 1)"
        />
        <template v-for="cell in cells" :key="cell.kind === 'page' ? cell.page : `gap-${cell.side}`">
            <span v-if="cell.kind === 'gap'" class="site-pagination__cell site-pagination__gap" aria-hidden="true">…</span>
            <button
                v-else
                type="button"
                class="site-pagination__cell site-pagination__page nb-ui-focus-ring"
                :class="{'is-current': cell.page === current}"
                :disabled="props.disabled"
                :aria-current="cell.page === current ? 'page' : undefined"
                :aria-label="text('pagination.page', {page: cell.page})"
                @click="go(cell.page)"
            >{{ cell.page }}</button>
        </template>
        <IconButton
            size="sm"
            icon-class="i-lucide-chevron-right"
            :title="props.nextLabel ?? text('pagination.next')"
            :disabled="props.disabled || current >= lastPage"
            @click="go(current + 1)"
        />
    </nav>
</template>

<style scoped>
.site-pagination {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    user-select: none;
}

.site-pagination__cell {
    display: inline-grid;
    place-items: center;
    box-sizing: border-box;
    min-width: 32px;
    height: 26px;
    padding: 0 var(--space-2);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.site-pagination__gap {
    color: var(--text-muted);
    user-select: none;
}

.site-pagination__page {
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    cursor: pointer;
    transition-property: background-color, color, transform;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.site-pagination__page:not(:disabled):hover {
    background: color-mix(in srgb, var(--text-main) 15%, transparent);
    color: var(--text-main);
}

.site-pagination__page:not(:disabled):active {
    background: color-mix(in srgb, var(--text-main) 24%, transparent);
    transform: scale(0.93);
}

.site-pagination__page.is-current:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: color-mix(in srgb, var(--accent-main) 75%, var(--text-main));
    font-weight: var(--weight-strong);
}

.site-pagination__page:disabled {
    cursor: not-allowed;
    opacity: 0.4;
}
</style>
