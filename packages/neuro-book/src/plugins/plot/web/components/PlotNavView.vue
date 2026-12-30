<script setup lang="ts">
/** 侧栏“剧情”分节的内容：两张画布与五张核查表的入口（docs/specs/plot/author-ui.md 输出 1）。 */
import {computed, useId} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import {AUDIT_ITEMS, auditLine, CANVAS_ITEMS} from "../nav-items";
import type {AuditStats} from "../nav-items";
import {usePlotText} from "../text";

const props = defineProps<{
    /** 五张表的数；某一张是 null 时那一行写说明句。 */
    stats: AuditStats;
    /** 窗口绑着作品。 */
    bound: boolean;
    /** 编辑器活动组当前页面的类型 id；普通文件或没有时为空串。 */
    activePage: string;
}>();

const emit = defineEmits<{
    (event: "open", command: string): void;
    (event: "open-aside", page: string): void;
}>();

const text = usePlotText();
const uid = useId();
const audits = computed(() => AUDIT_ITEMS.map((item) => ({...item, name: text(`nav.${item.id}.title`), line: auditLine(item.id, props.stats, text)})));
const currentOf = (page: string): "page" | undefined => (props.activePage === page ? "page" : undefined);
</script>

<template>
    <div class="plot-nav" data-plot-nav>
        <p v-if="!props.bound" class="plot-nav__unbound">{{ text("page.unbound") }}</p>
        <template v-else>
            <nav class="plot-nav__canvases" :aria-label="text('nav.canvases')">
                <button v-for="item in CANVAS_ITEMS" :key="item.id" type="button" class="plot-nav__canvas nb-ui-focus-ring" :aria-current="currentOf(item.page)" :data-plot-nav-item="item.id" @click="emit('open', item.command)">
                    <span :class="[item.icon, 'plot-nav__icon']" aria-hidden="true"></span>
                    <span class="plot-nav__name">{{ text(`nav.${item.id}.title`) }}</span>
                </button>
            </nav>
            <nav :aria-label="text('nav.checks')">
                <ul class="plot-nav__checks">
                    <li v-for="item in audits" :key="item.id" class="plot-nav__row" :data-current="currentOf(item.page) === undefined ? undefined : ''">
                        <button type="button" class="plot-nav__open nb-ui-focus-ring" :aria-label="item.name" :aria-describedby="`${uid}-${item.id}`" :aria-current="currentOf(item.page)" :data-plot-nav-item="item.id" @click="emit('open', item.command)">
                            <span :class="[item.icon, 'plot-nav__icon']" aria-hidden="true"></span>
                            <span class="plot-nav__words">
                                <span class="plot-nav__name">{{ item.name }}</span>
                                <span :id="`${uid}-${item.id}`" class="plot-nav__note" :data-warning="item.line.warning ? '' : undefined" data-plot-nav-note>{{ item.line.note }}</span>
                            </span>
                            <!-- 这个数那一句里已经写了，读屏不用再念一遍 -->
                            <span v-if="item.line.count !== null" class="plot-nav__count" :data-warning="item.line.countWarning ? '' : undefined" aria-hidden="true" data-plot-nav-count>{{ item.line.count }}</span>
                        </button>
                        <IconButton class="plot-nav__aside" size="xs" icon-class="i-lucide-columns-2" focus-ring="inset" :title="text('nav.openAside', {name: item.name})" :data-plot-nav-aside="item.id" @click="emit('open-aside', item.page)" />
                    </li>
                </ul>
            </nav>
        </template>
    </div>
</template>

<style scoped>
.plot-nav {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3) var(--space-3);
    color: var(--text-main);
}

.plot-nav__unbound {
    padding: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.plot-nav__canvases {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
}

.plot-nav__canvas {
    display: flex;
    min-width: 0;
    height: 40px;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding-inline: var(--space-3);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.plot-nav__checks {
    display: flex;
    flex-direction: column;
    gap: 1px;
}

/* 底色画在整行上：行里有两个按钮，指针从名字移到右边的按钮时底不断。 */
.plot-nav__row {
    position: relative;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.plot-nav__open {
    display: flex;
    width: 100%;
    min-width: 0;
    height: 40px;
    align-items: center;
    gap: var(--space-4);
    padding-inline: var(--space-3);
    border-radius: inherit;
    text-align: left;
    transition: color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.plot-nav__icon {
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--text-muted);
}

.plot-nav__words {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
}

.plot-nav__name {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.plot-nav__note {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 15px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 至少和右边的按钮一样宽：悬停时两者原地互换，名字不跳。 */
.plot-nav__count {
    min-width: 24px;
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
}

.plot-nav__note[data-warning],
.plot-nav__count[data-warning] {
    color: var(--status-warning);
}

.plot-nav__aside {
    position: absolute;
    top: 8px;
    right: var(--space-2);
}

.plot-nav__canvas:hover,
.plot-nav__row:hover {
    background: var(--bg-hover);
}

.plot-nav__canvas[aria-current="page"],
.plot-nav__row[data-current] {
    background: var(--accent-bg);
}

.plot-nav__canvas[aria-current="page"] {
    border-color: transparent;
}

[aria-current="page"] .plot-nav__name {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

[aria-current="page"] .plot-nav__icon {
    color: var(--accent-text);
}

/* 键盘焦点才算：点过一行之后焦点还留在行里，不该一直盖着数。 */
@media (hover: hover) {
    .plot-nav__aside {
        opacity: 0;
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .plot-nav__count {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .plot-nav__row:hover .plot-nav__aside,
    .plot-nav__row:has(:focus-visible) .plot-nav__aside {
        opacity: 1;
    }

    .plot-nav__row:hover .plot-nav__count,
    .plot-nav__row:has(:focus-visible) .plot-nav__count {
        opacity: 0;
    }
}

/* 触屏没有悬停：按钮一直在，数让到它左边。 */
@media (hover: none) {
    .plot-nav__open {
        padding-right: 34px;
    }
}
</style>
