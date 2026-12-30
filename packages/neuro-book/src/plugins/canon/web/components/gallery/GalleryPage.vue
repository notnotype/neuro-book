<script setup lang="ts">
/** 图鉴墙（同名 .md，docs/specs/canon/author-ui.md 的“图鉴墙”）：受控、只读，排法在 `gallery.ts`。 */
import {computed, useTemplateRef, watch} from "vue";

import {Button, FilterBar, Select, Switch} from "@notnotype/nb-ui/components";
import type {FilterBarOption} from "@notnotype/nb-ui/components";
import {playContentEnter, useDelayedVisibility} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CatalogItem} from "../../entry-catalog";
import {FILTER_ALL_ICON, resolveKindIcon} from "../../kind-icons";
import {chapterLabel} from "../../positions";
import type {ChapterRef} from "../../positions";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import GalleryBars from "./GalleryBars.vue";
import GalleryPlate from "./GalleryPlate.vue";
import {galleryLayout, GALLERY_LOOK} from "./gallery";
import type {GalleryLook, GallerySort} from "./gallery";

const props = defineProps<{
    status: "loading" | "failed" | "ready";
    items: readonly CatalogItem[];
    look: GalleryLook;
    kinds: readonly {readonly kind: string; readonly count: number; readonly iconClass: string}[];
    volumes: readonly string[];
    chapters: readonly ChapterRef[];
    counted: boolean;
    foreshadows: ReadonlyMap<string, number> | null;
    creatable: boolean;
}>();
const emit = defineEmits<{
    (event: "update:look", value: GalleryLook): void;
    (event: "open", id: string): void;
    (event: "create"): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
const port = useText();
const kindName = (kind: string): string => (kind === "" ? text("entriesPanel.unsorted") : kind);
const iconOf = computed(() => new Map(props.kinds.map((kind) => [kind.kind, kind.iconClass])));
const names = computed(() => new Map(props.items.map((item) => [item.id, item.name])));
const layout = computed(() => galleryLayout(props.items, props.look, props.kinds.map((kind) => kind.kind), new Map(props.chapters.map((chapter, index) => [chapter.id, index])), props.foreshadows, port.locale.value));
const changes = computed(() => props.items.reduce((sum, item) => sum + item.changes, 0));
const linked = (item: CatalogItem): number => props.foreshadows?.get(item.id) ?? 0;

const kindOptions = computed<FilterBarOption[]>(() => {
    const scoped = props.look.foreshadowed && props.foreshadows !== null;
    if (!scoped) {
        return [
            {value: null, label: text("gallery.all"), iconClass: FILTER_ALL_ICON, count: props.items.length},
            ...props.kinds.map((kind) => ({
                value: kind.kind,
                label: kindName(kind.kind),
                iconClass: resolveKindIcon(kind.kind, kind.iconClass),
                count: kind.count,
            })),
        ];
    }
    const counts = new Map<string, number>();
    let total = 0;
    for (const item of props.items) {
        if (linked(item) > 0) {
            total += 1;
            counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
        }
    }
    return [
        {value: null, label: text("gallery.all"), iconClass: FILTER_ALL_ICON, count: total},
        ...props.kinds.map((kind) => ({
            value: kind.kind,
            label: kindName(kind.kind),
            iconClass: resolveKindIcon(kind.kind, kind.iconClass),
            count: counts.get(kind.kind) ?? 0,
        })),
    ];
});
const sorts = computed(() => (["changes", "latest", "name"] as const).map((value) => ({value, label: text(`gallery.sort.${value}`)})));
const change = (part: Partial<GalleryLook>): void => emit("update:look", {...props.look, ...part});

const loading = computed(() => props.status === "loading");
const showLoading = useDelayedVisibility(loading);

const wall = useTemplateRef<HTMLElement>("wall");
watch(() => props.look, () => {
    if (wall.value !== null) playContentEnter(wall.value);
}, {flush: "post"});
</script>

<template>
    <div class="gallery" :aria-busy="loading ? 'true' : undefined" data-canon-gallery>
        <div class="gallery__column">
            <header class="gallery__head">
                <h1 class="gallery__title">{{ text("gallery.title") }}</h1>
                <p v-if="props.status === 'ready' && props.items.length > 0" class="gallery__meta">{{ text("gallery.files", {count: props.items.length}) }}<template v-if="props.counted && changes > 0"> · {{ text("gallery.changesTotal", {count: changes}) }}</template></p>
            </header>

            <template v-if="props.status === 'loading'">
                <div v-if="showLoading" class="gallery__grid" role="status" :aria-label="text('entries.loading')">
                    <span v-for="bar in 6" :key="bar" class="gallery__ghost nb-shimmer" aria-hidden="true"></span>
                </div>
            </template>
            <div v-else-if="props.status === 'failed'" class="gallery__state" role="alert">
                <p class="m-0">{{ text("world.failed") }}</p>
                <Button size="sm" variant="secondary" @click="emit('retry')">{{ text("world.retry") }}</Button>
            </div>
            <div v-else-if="props.items.length === 0" class="gallery__state" data-gallery-empty>
                <p class="m-0">{{ text("entries.emptyTitle") }}</p>
                <Button v-if="props.creatable" size="sm" variant="secondary" @click="emit('create')">{{ text("entries.createEntry") }}</Button>
            </div>
            <template v-else>
                <div class="gallery__bar">
                    <FilterBar class="gallery__kinds" size="sm" hide-empty :aria-label="text('entriesPanel.kind')" :options="kindOptions" :model-value="props.look.kind" data-gallery-kinds @update:model-value="(value) => change({kind: value as string | null})" />
                    <div class="gallery__tools">
                        <Switch v-if="props.foreshadows !== null" size="sm" label-position="start" label-tone="secondary" :label="text('entriesPanel.foreshadowed')" :model-value="props.look.foreshadowed" data-gallery-foreshadowed @update:model-value="(value: boolean) => change({foreshadowed: value})" />
                        <Select size="sm" width="9.5rem" :aria-label="text('gallery.sortLabel')" :options="sorts" :model-value="props.look.sort" data-gallery-sort @update:model-value="(value: string) => change({sort: value as GallerySort})" />
                    </div>
                </div>
                <div ref="wall" class="gallery__wall">
                    <div v-if="layout.featured.length > 0" class="gallery__plates">
                        <GalleryPlate
                            v-for="item in layout.featured"
                            :key="item.id"
                            :item="item"
                            :icon-class="iconOf.get(item.kind) ?? 'i-lucide-bookmark'"
                            :companions="item.companions.map((id) => ({id, name: names.get(id) ?? ''})).filter((other) => other.name !== '')"
                            :volumes="props.volumes"
                            :foreshadows="linked(item)"
                            @open="(id: string) => emit('open', id)"
                        />
                    </div>
                    <section v-for="section in layout.sections" :key="section.kind" class="gallery__section" :aria-label="kindName(section.kind)" :data-gallery-section="section.kind">
                        <div class="gallery__section-head">
                            <h2 class="gallery__section-title">{{ kindName(section.kind) }}</h2>
                            <span class="gallery__meta">{{ section.items.length }}</span>
                        </div>
                        <div class="gallery__grid">
                            <button v-for="item in section.items" :key="item.id" type="button" class="gallery-card nb-ui-focus-ring" :aria-label="item.name" :data-gallery-item="item.id" @click="emit('open', item.id)">
                                <span class="gallery-card__head">
                                    <span class="gallery-card__icon" aria-hidden="true"><span :class="iconOf.get(item.kind) ?? 'i-lucide-bookmark'" class="size-4"></span></span>
                                    <span class="gallery-card__name">{{ item.name }}</span>
                                    <span class="gallery-card__where">{{ item.first !== null ? chapterLabel(item.first, props.chapters, text) : item.appeared ? "" : text("entries.unappeared") }}</span>
                                </span>
                                <span class="gallery-card__summary" :data-empty="item.summary === '' ? '' : undefined">{{ item.summary === "" ? text("gallery.noSummary") : item.summary }}</span>
                                <span class="gallery-card__foot">
                                    <span v-if="linked(item) > 0" class="gallery-card__count"><span class="i-lucide-link-2 size-3" aria-hidden="true"></span>{{ text("gallery.foreshadows", {count: linked(item)}) }}</span>
                                    <span class="flex-1"></span>
                                    <span v-if="item.changes > 0" class="gallery-card__count"><GalleryBars v-if="item.volumes.size > 0 && props.volumes.length > 1" :counts="item.perVolume" :volumes="props.volumes" />{{ text("gallery.changes", {count: item.changes}) }}</span>
                                </span>
                            </button>
                        </div>
                    </section>
                    <div v-if="layout.sections.length === 0 && layout.featured.length === 0" class="gallery__state" role="status" data-gallery-none>
                        <p class="m-0">{{ text("entriesPanel.noneFiltered") }}</p>
                        <Button size="sm" variant="secondary" @click="emit('update:look', {...GALLERY_LOOK, sort: props.look.sort})">{{ text("gallery.showAll") }}</Button>
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<style scoped>
.gallery {
    container-type: inline-size;
    min-height: 100%;
    background-color: var(--canon-desk-bg);
    color: var(--text-main);
}

.gallery__column {
    max-width: 1224px;
    margin-inline: auto;
    padding: 28px 32px 48px;
}

.gallery__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) 14px;
}

.gallery__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: var(--weight-strong);
    line-height: 1.35;
}

.gallery__meta {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.gallery__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin-top: 16px;
}

.gallery__kinds {
    flex: 1 1 0;
    min-width: 0;
}

.gallery__tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 14px;
}

.gallery__wall {
    margin-top: 18px;
}

.gallery__plates {
    display: grid;
    gap: 14px;
    grid-template-columns: minmax(0, 1fr);
}

.gallery__section {
    margin-top: 30px;
}

.gallery__plates + .gallery__section {
    margin-top: 34px;
}

.gallery__wall > .gallery__section:first-child {
    margin-top: 0;
}

.gallery__section-head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    padding-bottom: 7px;
    border-bottom: var(--border-w) solid var(--divider);
}

.gallery__section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: var(--weight-strong);
}

.gallery__grid {
    display: grid;
    gap: 6px 14px;
    grid-template-columns: minmax(0, 1fr);
    margin-top: 10px;
}

@container (min-width: 620px) {
    .gallery__grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container (min-width: 780px) {
    .gallery__plates {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container (min-width: 960px) {
    .gallery__grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}

@container (max-width: 580px) {
    .gallery__column {
        padding: 18px 16px 72px;
    }

    .gallery__bar {
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
    }

    .gallery__kinds {
        flex: none;
        width: 100%;
    }

    .gallery__tools {
        justify-content: space-between;
    }
}

.gallery__ghost {
    height: 112px;
    border-radius: var(--radius-control);
}

.gallery__state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-4);
    margin-top: 22px;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

/* 每份常态不设白卡框以免切碎画布；预留 1px 透明描边防止位移，悬停时浮出温润宣纸卡面与印章强调色。 */
.gallery-card {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: var(--space-3);
    padding: 12px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-panel);
    text-align: left;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}

.gallery-card:hover {
    border-color: var(--canon-folio-border);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
}

.gallery-card__head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.gallery-card__icon {
    display: flex;
    width: 28px;
    height: 28px;
    flex: none;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--canon-inset-bg);
    color: var(--text-secondary);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.gallery-card:hover .gallery-card__icon {
    border-color: var(--border-accent);
    background: var(--accent-bg);
    color: var(--accent-text);
}

.gallery-card__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.gallery-card__where,
.gallery-card__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.gallery-card__summary {
    display: -webkit-box;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.gallery-card__summary[data-empty] {
    color: var(--text-muted);
}

.gallery-card__foot {
    display: flex;
    min-height: 16px;
    align-items: center;
    gap: var(--space-3);
    /* 一排等高，次数都落在底边上，不看简介是一行还是两行。 */
    margin-top: auto;
}

.gallery-card__count {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}
</style>
