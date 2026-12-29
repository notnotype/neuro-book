<script setup lang="ts">
/** 图鉴墙的一枚展签（说明在 `GalleryPage.md`）：左边藏书票，右边这份设定是谁、常和谁同场。 */
import type {CatalogItem} from "../../entry-catalog";
import "../../sheet-tone.css";
import {useCanonText} from "../../text";
import GalleryBars from "./GalleryBars.vue";

const props = defineProps<{
    item: CatalogItem;
    iconClass: string;
    companions: readonly {readonly id: string; readonly name: string}[];
    volumes: readonly string[];
    foreshadows: number;
}>();
const emit = defineEmits<{(event: "open", id: string): void}>();
const text = useCanonText();
/** 朱印上的字：名字的最后一个字，按字素取，免得切开组合字符。 */
const seal = (name: string): string => [...new Intl.Segmenter(undefined, {granularity: "grapheme"}).segment(name.trim())].at(-1)?.segment ?? "";
</script>

<template>
    <article class="gallery-plate" data-gallery-plate>
        <span class="gallery-plate__book" aria-hidden="true">
            <span :class="props.iconClass" class="gallery-plate__icon"></span>
            <span class="gallery-plate__seal">{{ seal(props.item.name) }}</span>
        </span>
        <div class="gallery-plate__body">
            <div class="gallery-plate__line">
                <h2 class="gallery-plate__name">
                    <button type="button" class="gallery-plate__open" :data-gallery-item="props.item.id" @click="emit('open', props.item.id)">{{ props.item.name }}</button>
                </h2>
                <span class="gallery-plate__kind">{{ props.item.kind === "" ? text("entriesPanel.unsorted") : props.item.kind }}</span>
            </div>
            <p class="gallery-plate__summary" :data-empty="props.item.summary === '' ? '' : undefined">{{ props.item.summary === "" ? text("gallery.noSummary") : props.item.summary }}</p>
            <div class="gallery-plate__foot">
                <span class="gallery-plate__near">
                    <button v-for="other in props.companions" :key="other.id" type="button" class="gallery-plate__chip nb-ui-focus-ring" :title="text('gallery.companion', {name: other.name})" @click="emit('open', other.id)">{{ other.name }}</button>
                </span>
                <span v-if="props.foreshadows > 0" class="gallery-plate__count"><span class="i-lucide-link-2 size-3" aria-hidden="true"></span>{{ text("gallery.foreshadows", {count: props.foreshadows}) }}</span>
                <span class="gallery-plate__count"><GalleryBars v-if="props.item.volumes.size > 0 && props.volumes.length > 1" :counts="props.item.perVolume" :volumes="props.volumes" />{{ text("gallery.changes", {count: props.item.changes}) }}</span>
            </div>
        </div>
    </article>
</template>

<style scoped>
.gallery-plate {
    position: relative;
    display: flex;
    min-width: 0;
    gap: 18px;
    padding: 18px;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.gallery-plate:hover {
    border-color: var(--border-strong);
    box-shadow: var(--canon-folio-shadow-hover);
    transform: translateY(-1px);
}

/* 整枚可点：名字的按钮铺满展签，小按钮再浮在它上面。 */
.gallery-plate__open::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
}

.gallery-plate__open {
    max-width: 100%;
    overflow: hidden;
    border-radius: var(--radius-panel);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.gallery-plate__open:focus-visible {
    outline: none;
}

.gallery-plate:has(.gallery-plate__open:focus-visible) {
    outline: var(--focus-outline-width) solid var(--focus-outline);
    outline-offset: var(--focus-outline-offset);
}

/* 藏书票：外框一圈、里面再一圈细线，像贴在扉页上的一张纸。 */
.gallery-plate__book {
    position: relative;
    display: flex;
    width: 82px;
    height: 98px;
    flex: none;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--border-color);
    border-radius: calc(var(--radius-control) + 2px);
    background: var(--canon-inset-bg);
    color: var(--text-main);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.gallery-plate__book::before {
    content: "";
    position: absolute;
    inset: 4px;
    border: var(--border-w) solid var(--divider);
    border-radius: max(2px, calc(var(--radius-control) - 3px));
}

.gallery-plate__icon {
    width: 28px;
    height: 28px;
    color: var(--text-secondary);
}

.gallery-plate__seal {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: flex;
    width: 19px;
    height: 19px;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: var(--radius-inline);
    background: var(--status-danger-bg);
    color: var(--status-danger);
    font-family: var(--font-display);
    font-size: 11px;
    font-weight: var(--weight-strong);
    line-height: 1;
}

.gallery-plate__body {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
}

.gallery-plate__line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
}

.gallery-plate__name {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    line-height: 1.3;
}

.gallery-plate__kind,
.gallery-plate__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.gallery-plate__count {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.gallery-plate__summary {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.gallery-plate__summary[data-empty] {
    color: var(--text-muted);
}

.gallery-plate__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    margin-top: auto;
}

.gallery-plate__near {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
    gap: var(--space-2);
}

.gallery-plate__chip {
    position: relative;
    z-index: 1;
    max-width: 10em;
    height: 22px;
    overflow: hidden;
    padding-inline: var(--space-3);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.gallery-plate__chip:hover {
    background: var(--accent-bg);
    color: var(--accent-text);
}

/* 图鉴墙只有一条窄栏那么宽时，藏书票会把名字挤没。 */
@container (max-width: 320px) {
    .gallery-plate__book {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .gallery-plate:hover {
        transform: none;
    }
}
</style>
