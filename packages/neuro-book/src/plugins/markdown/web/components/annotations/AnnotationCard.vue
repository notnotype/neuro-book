<script setup lang="ts">
/** 停在正文标记上出的小卡片（同名 .md）。只画内容，位置与时机由 `AnnotationCardLayer` 给。 */
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import type {AnnotationCard, AnnotationCardItem, AnnotationTone} from "../../../shared/annotations";
import "../../parts/annotations/annotations.css";

const props = defineProps<{
    title: string;
    tone: AnnotationTone;
    state: "loading" | "ready" | "failed";
    card: AnnotationCard | null;
}>();
const emit = defineEmits<{open: [target: NonNullable<AnnotationCardItem["open"]>]; retry: []}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");

const items = computed(() => props.card?.items ?? []);
const only = computed(() => (items.value.length === 1 ? items.value[0]! : null));
const title = computed(() => (only.value === null ? props.title : port.t(only.value.title)));
const dot = (tone: AnnotationTone): {readonly background: string} => ({background: `var(--nb-mark-${tone})`});
/** 同名的几项各写什么：没有一句话说明的写它自己的名字。 */
const lineOf = (item: AnnotationCardItem): string => port.t(item.lead ?? item.title);
</script>

<template>
    <div class="annotation-card" role="dialog" :aria-label="title" :aria-busy="props.state === 'loading'" data-annotation-card :data-state="props.state">
        <div class="annotation-card__head">
            <i v-if="items.length < 2" class="annotation-card__dot" :style="dot(only?.tone ?? props.tone)" aria-hidden="true"></i>
            <span class="annotation-card__title">{{ title }}</span>
            <span v-if="only?.kind !== undefined" class="annotation-card__kind">{{ port.t(only.kind) }}</span>
            <span v-if="items.length > 1" class="annotation-card__kind annotation-card__kind--end">{{ t("annotations.card.same", {count: items.length}) }}</span>
            <button v-if="only?.open !== undefined" type="button" class="annotation-card__open nb-ui-focus-ring-inset" data-annotation-card-open @click="emit('open', only.open)">{{ port.t(only.open.title) }}</button>
        </div>
        <div v-if="props.state === 'loading'" class="annotation-card__skeleton" role="status" :aria-label="t('annotations.card.loading', {title})"><i></i><i></i><i></i></div>
        <div v-else-if="props.state === 'failed'" class="annotation-card__failed" role="alert">
            <span>{{ t("annotations.card.failed") }}</span>
            <button type="button" class="annotation-card__retry nb-ui-focus-ring" data-annotation-card-retry @click="emit('retry')">{{ t("annotations.card.retry") }}</button>
        </div>
        <template v-else-if="only !== null">
            <p v-if="only.lead !== undefined" class="annotation-card__lead" data-annotation-card-lead>{{ port.t(only.lead) }}</p>
            <dl v-if="only.rows.length > 0" class="annotation-card__rows">
                <div v-for="(row, index) in only.rows.slice(0, 3)" :key="index" class="annotation-card__row" :class="{'annotation-card__row--warn': row.warn === true}" data-annotation-card-row>
                    <dt>{{ port.t(row.label) }}</dt>
                    <dd>{{ port.t(row.text) }}</dd>
                </div>
            </dl>
        </template>
        <div v-else class="annotation-card__same">
            <component :is="item.open === undefined ? 'div' : 'button'" v-for="(item, index) in items" :key="index" :type="item.open === undefined ? undefined : 'button'" class="annotation-card__candidate nb-ui-focus-ring-inset" data-annotation-card-candidate @click="item.open !== undefined && emit('open', item.open)">
                <span class="annotation-card__candidate-kind"><i class="annotation-card__dot" :style="dot(item.tone)" aria-hidden="true"></i>{{ item.kind === undefined ? "" : port.t(item.kind) }}</span>
                <span class="annotation-card__candidate-line">{{ lineOf(item) }}</span>
            </component>
        </div>
    </div>
</template>

<style scoped>
.annotation-card {
    display: flex;
    flex-direction: column;
    width: 276px;
    max-height: 160px;
    overflow: hidden;
    padding: 10px 12px;
    border-radius: 11px;
    background: var(--bg-panel);
    box-shadow: var(--elevation-popover);
    color: var(--text-main);
    font-family: var(--font-ui);
    text-align: start;
}

.annotation-card__head {
    display: flex;
    flex: none;
    align-items: baseline;
    gap: 5px;
    min-height: 20px;
}
.annotation-card__dot {
    flex: none;
    align-self: center;
    width: 7px;
    height: 7px;
    border-radius: 2.5px;
}
.annotation-card__title {
    overflow: hidden;
    font: 600 13px/20px var(--font-display);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotation-card__kind {
    flex: 1 1 0;
    min-width: 36px;
    margin-inline-start: 2px;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotation-card__kind--end { text-align: end; }
.annotation-card__open {
    flex: none;
    height: 24px;
    margin-block: -2px;
    margin-inline: auto -5px;
    padding-inline: 5px;
    border-radius: 6px;
    color: var(--accent-text);
    font-size: 11.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.annotation-card__open:hover { background: var(--bg-hover); }

.annotation-card__lead {
    display: -webkit-box;
    flex: none;
    margin-top: 5px;
    overflow: hidden;
    font: 600 15.5px/1.38 var(--font-display);
    text-wrap: pretty;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.annotation-card__rows {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    margin-top: 7px;
}
.annotation-card__row {
    display: flex;
    gap: 6px;
    font-size: 11.5px;
    line-height: 16px;
}
.annotation-card__row dt { flex: none; color: var(--text-muted); }
.annotation-card__row dd {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotation-card__row--warn dt { color: var(--status-warning); font-weight: 600; }
.annotation-card__row--warn dd { color: var(--text-main); }

.annotation-card__same {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 6px -6px -4px;
    overflow-y: auto;
}
.annotation-card__candidate {
    display: flex;
    flex: none;
    align-items: baseline;
    gap: 7px;
    width: 100%;
    padding: 5px 7px;
    border-radius: 7px;
    text-align: start;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
button.annotation-card__candidate { cursor: pointer; }
button.annotation-card__candidate:hover { background: var(--bg-hover); }
.annotation-card__candidate-kind {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    min-width: 44px;
    max-width: 88px;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
    white-space: nowrap;
}
.annotation-card__candidate-line {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 12.5px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.annotation-card__skeleton {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin-top: 7px;
}
.annotation-card__skeleton i {
    width: 86%;
    height: 16px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    animation: annotation-card-pulse 1.1s ease-in-out infinite alternate;
}
.annotation-card__skeleton i + i { width: 72%; height: 11px; opacity: 0.75; }
.annotation-card__skeleton i + i + i { width: 54%; opacity: 0.65; }
@keyframes annotation-card-pulse { to { opacity: 0.38; } }

.annotation-card__failed {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 8px;
    color: var(--text-secondary);
    font-size: 12.5px;
    line-height: 18px;
}
.annotation-card__retry {
    height: 26px;
    padding-inline: 10px;
    border-radius: 7px;
    background: var(--bg-subtle);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-main);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.annotation-card__retry:hover { background: var(--bg-hover); }

@media (prefers-reduced-motion: reduce) {
    .annotation-card__skeleton i { animation: none; }
}
</style>
