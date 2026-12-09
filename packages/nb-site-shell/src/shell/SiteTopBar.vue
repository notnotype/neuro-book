<script setup lang="ts">
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {nextTick, shallowRef, useTemplateRef} from "vue";
import type {HTMLAttributes} from "vue";

const props = defineProps<{searchLabel?: string; searchCloseLabel?: string} & /* @vue-ignore */ HTMLAttributes>();

// 只在手机宽起作用：宽屏的样式不看它。
const open = shallowRef(false);
const search = useTemplateRef<HTMLElement>("search");
const root = useTemplateRef<HTMLElement>("root");

async function openSearch(): Promise<void> {
    open.value = true;
    await nextTick();
    search.value?.querySelector("input")?.focus();
}

function closeSearch(): void {
    open.value = false;
}

function dismissSearch(): void {
    closeSearch();
    root.value?.querySelector<HTMLElement>("[data-nb-site-search-toggle]")?.focus();
}

function onEscape(event: KeyboardEvent): void {
    if (!open.value || event.isComposing) return;
    // 不让浏览器顺手清空 `type="search"` 的内容。
    event.preventDefault();
    dismissSearch();
}

/**
 * 搜索条铺在品牌与按钮上面：焦点走到它们身上（Tab、Shift+Tab）就收起，免得焦点落在看不见的控件上。没有去处的失焦（切到别的
 * 窗口、点到不可聚焦的地方）不收。
 */
function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof Node && search.value?.contains(next) === false) closeSearch();
}

defineExpose({closeSearch});
</script>

<template>
    <header ref="root" class="nb-site-top-bar" data-nb-site-top-bar>
        <div class="nb-site-top-bar__inner">
            <div class="nb-site-top-bar__brand">
                <slot name="brand" />
            </div>
            <div class="nb-site-top-bar__content">
                <div v-if="$slots.nav" class="nb-site-top-bar__nav">
                    <slot name="nav" />
                </div>
                <div
                    v-if="$slots.search"
                    ref="search"
                    class="nb-site-top-bar__search"
                    data-nb-site-search
                    :data-nb-site-search-open="open ? '' : undefined"
                    @keydown.esc="onEscape"
                    @submit="closeSearch"
                    @focusout="onFocusOut"
                >
                    <div class="nb-site-top-bar__field">
                        <slot name="search" />
                    </div>
                    <Button variant="ghost" class="nb-site-top-bar__close" data-nb-site-search-close @click="dismissSearch">{{ props.searchCloseLabel }}</Button>
                </div>
                <div class="nb-site-top-bar__actions">
                    <IconButton
                        v-if="$slots.search"
                        class="nb-site-top-bar__toggle"
                        icon-class="i-lucide-search"
                        :aria-label="props.searchLabel"
                        :aria-expanded="open"
                        data-nb-site-search-toggle
                        @click="openSearch"
                    />
                    <slot name="actions" />
                </div>
            </div>
        </div>
    </header>
</template>

<style scoped>
.nb-site-top-bar {
    position: sticky;
    top: 0;
    z-index: 10;
    flex: none;
    border-bottom: var(--border-w) solid var(--divider);
    background-color: var(--bg-main);
    color: var(--text-main);
}

.nb-site-top-bar__inner {
    display: grid;
    grid-template-columns: 208px minmax(0, 1fr);
    align-items: center;
    gap: 48px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--nb-site-top-bar-max-width, 1160px);
    height: 58px;
    margin-inline: auto;
    padding-inline: 24px;
}

.nb-site-top-bar__brand,
.nb-site-top-bar__content,
.nb-site-top-bar__actions {
    display: flex;
    align-items: center;
    min-width: 0;
}

.nb-site-top-bar__brand,
.nb-site-top-bar__nav {
    user-select: none;
}

.nb-site-top-bar__content {
    gap: var(--space-6);
}

.nb-site-top-bar__nav {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
}

.nb-site-top-bar__search {
    display: flex;
    flex: 1 1 200px;
    min-width: 0;
    max-width: 340px;
    margin-inline: auto;
}

.nb-site-top-bar__field {
    flex: 1;
    min-width: 0;
}

.nb-site-top-bar__actions {
    flex: none;
    justify-content: flex-end;
    gap: var(--space-3);
    margin-left: auto;
}

.nb-site-top-bar__toggle,
.nb-site-top-bar__close {
    display: none;
}

@media (max-width: 960px) {
    .nb-site-top-bar__inner {
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--space-5);
        padding-inline: 20px;
    }
}

@media (max-width: 720px) {
    .nb-site-top-bar__inner {
        display: flex;
        justify-content: space-between;
        gap: var(--space-3);
        height: 54px;
        padding-inline: 16px;
    }

    .nb-site-top-bar__content {
        flex: 1;
        justify-content: flex-end;
    }

    .nb-site-top-bar__nav {
        display: none;
    }

    /* 铺在顶栏上（顶栏吸顶，是定位的包含块）。底色要不透明：下面是品牌与按钮，半透明的材质面会让两层字叠在一起。`visibility` 收起时等淡出完才变，展开时立刻变：焦点要能马上进输入框。 */
    .nb-site-top-bar__search {
        position: absolute;
        inset: 0;
        z-index: 1;
        align-items: center;
        gap: var(--space-4);
        max-width: none;
        margin: 0;
        padding-inline: 16px;
        background-color: var(--bg-main);
        visibility: hidden;
        opacity: 0;
        transition: opacity var(--motion-fast) var(--ease-layout), visibility 0s linear var(--motion-fast);
    }

    .nb-site-top-bar__search[data-nb-site-search-open] {
        visibility: visible;
        opacity: 1;
        transition: opacity var(--motion-fast) var(--ease-layout), visibility 0s;
    }

    .nb-site-top-bar__toggle,
    .nb-site-top-bar__close {
        display: inline-flex;
    }
}
</style>
