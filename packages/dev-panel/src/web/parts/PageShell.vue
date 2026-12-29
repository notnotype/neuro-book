<script setup lang="ts">
import type {HTMLAttributes} from "vue";
import {computed, inject, onBeforeUnmount, watchEffect} from "vue";
import {isPlainClick} from "../host/routes.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";

/** 每一页的骨架：页头（面包屑、状态与标题、操作、说明行、写入结果）加正文，内容宽度三档。契约见同名 .md。 */
const props = withDefaults(defineProps<{
    crumbs?: Array<{label: string; href?: string}>;
    title: string;
    width?: "reading" | "list" | "full";
    /** 收起页头、不留内边距（会话页手机上的详情一屏）：根与正文不换，切换时正文里的零件不重建。 */
    bare?: boolean;
    /** 工具页的一行页头（t17，会话页）：面包屑当标题行，内边距与间隙收小，把高度让给正文。`bare` 同时为真时 `bare` 优先。 */
    compact?: boolean;
} & /* @vue-ignore */ HTMLAttributes>(), {crumbs: () => [], width: "list", bare: false, compact: false});
const emit = defineEmits<{navigate: [href: string]}>();
const shell = inject(SHELL_HEADER_KEY, null);
const owner = Symbol("page-shell");
/** 面包屑交给外壳的岛头画；窄屏的岛头放不下，页面自己画。 */
const inHeader = computed(() => shell !== null && shell.crumbsInHeader.value && props.crumbs.length > 0);
/** 岛头已经写着同一个名字：`h1` 只留给读屏与换页时的焦点，不再写第二遍。 */
const titleInHeader = computed(() => inHeader.value && props.crumbs.at(-1)?.label === props.title);
watchEffect(() => shell?.registerCrumbs(owner, inHeader.value ? props.crumbs : null));
onBeforeUnmount(() => shell?.registerCrumbs(owner, null));

const items = computed(() => props.crumbs.map((crumb, index) => (index === props.crumbs.length - 1 ? {label: crumb.label, current: true} : {label: crumb.label, href: crumb.href})));
/** 一行页头里，面包屑的最后一项（当前页）由紧跟的 h1 代替，不再写两遍。 */
const compactItems = computed(() => items.value.slice(0, -1));
function follow(item: {href?: string}, event: MouseEvent): void {
    if (!item.href || !isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", item.href);
}
</script>

<template>
    <div class="nbdev-page nbdev-stack-page" :class="[`nbdev-page-${width}`, {'nbdev-page-bare': bare, 'nbdev-page-compact': compact && !bare}]">
        <!-- 一行页头：面包屑接着 h1，说明行（meta）在同一行右侧，放不下就折行、不截断（herdr 不可用时那是一整句原因）。 -->
        <header v-if="!bare && compact" class="nbdev-page-header nbdev-stack-tight">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div class="flex min-w-0 items-center gap-1.5">
                    <template v-if="!inHeader && compactItems.length > 0">
                        <nav aria-label="面包屑导航" class="flex items-center">
                            <ol class="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                <template v-for="(item, index) in compactItems" :key="index">
                                    <li class="inline-flex items-center gap-1">
                                        <a
                                            v-if="item.href"
                                            :href="item.href"
                                            class="nb-ui-focus-ring inline-flex items-center gap-1 rounded-[calc(var(--radius-control)*0.5)] text-[var(--text-secondary)] transition-colors [transition-duration:var(--motion-fast)] hover:text-[var(--text-main)] hover:underline"
                                            @click="follow(item, $event)"
                                        >{{ item.label }}</a>
                                        <span v-else class="inline-flex items-center gap-1 select-none text-[var(--text-secondary)]">{{ item.label }}</span>
                                    </li>
                                    <li v-if="index < compactItems.length - 1" class="shrink-0 select-none text-[var(--text-muted)]" aria-hidden="true">
                                        <span class="i-lucide-chevron-right block h-3.5 w-3.5" />
                                    </li>
                                </template>
                            </ol>
                        </nav>
                        <span class="i-lucide-chevron-right block size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    </template>
                    <slot name="status" />
                    <h1 class="min-w-0 break-words font-semibold" :class="{'sr-only': titleInHeader}"><slot name="title">{{ title }}</slot></h1>
                </div>
                <div v-if="$slots.meta" class="nbdev-note flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                    <slot name="meta" />
                </div>
                <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
                    <slot name="actions" />
                </div>
            </div>
            <slot name="feedback" />
        </header>
        <!-- 岛头写了标题、这一页又没有别的页头内容：不留一行空页头。 -->
        <h1 v-else-if="!bare && titleInHeader && !$slots.status && !$slots.actions && !$slots.meta && !$slots.feedback" class="sr-only"><slot name="title">{{ title }}</slot></h1>
        <header v-else-if="!bare" class="nbdev-page-header nbdev-stack">
            <nav v-if="!inHeader && items.length > 1" aria-label="面包屑导航" class="flex items-center">
                <ol class="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    <template v-for="(item, index) in items" :key="index">
                        <li class="inline-flex items-center gap-1">
                            <a
                                v-if="item.href && !item.current"
                                :href="item.href"
                                class="nb-ui-focus-ring inline-flex items-center gap-1 rounded-[calc(var(--radius-control)*0.5)] text-[var(--text-secondary)] transition-colors [transition-duration:var(--motion-fast)] hover:text-[var(--text-main)] hover:underline"
                                @click="follow(item, $event)"
                            >{{ item.label }}</a>
                            <span
                                v-else
                                class="inline-flex items-center gap-1 select-none"
                                :class="item.current ? 'font-semibold text-[var(--text-main)]' : 'text-[var(--text-secondary)]'"
                                :aria-current="item.current ? 'page' : undefined"
                            >{{ item.label }}</span>
                        </li>
                        <li v-if="index < items.length - 1" class="shrink-0 select-none text-[var(--text-muted)]" aria-hidden="true">
                            <span class="i-lucide-chevron-right block h-3.5 w-3.5" />
                        </li>
                    </template>
                </ol>
            </nav>
            <!-- 只有当前页一项（首页）时与紧跟的 h1 写的是同一个名字：不显示，但留出同样的高度，标题仍停在各页同一处（t22）。 -->
            <nav v-else-if="!inHeader && items.length === 1" class="invisible flex items-center" aria-hidden="true">
                <ol class="m-0 flex list-none items-center gap-1.5 p-0 text-[length:var(--text-xs)]">
                    <li class="inline-flex items-center gap-1 font-semibold">{{ items[0]?.label }}</li>
                </ol>
            </nav>
            <!-- 标题行至少 2rem 高：状态徽章、操作按钮有没有都不改变标题的位置，换页时标题停在同一处。 -->
            <div v-if="!titleInHeader || $slots.status || $slots.actions" class="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
                <div class="flex min-h-8 min-w-0 flex-1 basis-64 items-center gap-2">
                    <slot name="status" />
                    <h1 class="nbdev-title min-w-0 break-words" :class="{'sr-only': titleInHeader}"><slot name="title">{{ title }}</slot></h1>
                </div>
                <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
                    <slot name="actions" />
                </div>
            </div>
            <h1 v-else class="sr-only"><slot name="title">{{ title }}</slot></h1>
            <div v-if="$slots.meta" class="nbdev-note flex flex-wrap items-center gap-x-3 gap-y-1">
                <slot name="meta" />
            </div>
            <slot name="feedback" />
        </header>
        <slot />
    </div>
</template>

<style scoped>
.nbdev-page {
    padding: 1rem;
}
@media (min-width: 768px) {
    .nbdev-page {
        padding: 1.5rem;
    }
}
.nbdev-page-list {
    width: 100%;
    max-width: 90rem;
    margin-inline: auto;
}
/* 阅读档：按内容收窄并居中；页头不参与撑宽（contain: inline-size），宽度只由正文里定宽的阅读卡片与侧栏决定。 */
.nbdev-page-reading {
    width: fit-content;
    max-width: 100%;
    margin-inline: auto;
}
.nbdev-page-reading > .nbdev-page-header {
    contain: inline-size;
}
.nbdev-page-full {
    width: 100%;
}
.nbdev-page.nbdev-page-compact {
    padding: 0.75rem;
    gap: 0.75rem;
}
.nbdev-page.nbdev-page-bare {
    padding: 0;
}
</style>
