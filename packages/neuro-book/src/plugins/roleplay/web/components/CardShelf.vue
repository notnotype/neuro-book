<script setup lang="ts">
import {Button, DropdownMenu, IconButton, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {fillUser} from "@notnotype/nb-tavern-card";
import {computed, ref} from "vue";

import type {CardSummary, GameSummary, Library} from "../../shared/contracts";
import {tagsOf} from "../library";
import {useRoleplayText} from "../text";
import CardCover from "./CardCover.vue";
import TagFilter from "./TagFilter.vue";

/** 卡架（同名 .md）。 */
const props = withDefaults(defineProps<{
    library: Library | null;
    error?: string;
    /** 正在演的那张卡。 */
    current?: string | null;
    /** 有一局可以回去。 */
    playing?: boolean;
}>(), {error: "", current: null, playing: false});

const emit = defineEmits<{
    (e: "import"): void;
    (e: "create"): void;
    (e: "edit", card: string): void;
    (e: "back"): void;
    (e: "start", card: string): void;
    (e: "resume", game: string): void;
    (e: "delete", card: CardSummary): void;
    (e: "retry"): void;
}>();

const text = useRoleplayText();
const tag = ref("");
const scroller = ref<HTMLElement | null>(null);
const tags = computed(() => tagsOf(props.library?.cards ?? []));
const shown = computed(() => (props.library?.cards ?? []).filter((card) => tag.value === "" || !tags.value.includes(tag.value) || card.tags.includes(tag.value)));
/** 局按最近演过的在前，所以找到的第一局就是最近的。 */
const menu = computed(() => [{id: "edit", label: text("library.editCard"), iconClass: "i-lucide-pencil"}, {id: "delete", label: text("library.deleteCard"), iconClass: "i-lucide-trash-2", tone: "danger" as const}]);
const latest = (card: string): GameSummary | undefined => props.library?.games.find((game) => game.cardId === card);
const byline = (card: CardSummary): string => [card.creator, ...card.tags.slice(0, 2)].filter((part) => part !== "").join(" · ");
</script>

<template>
    <div class="rp-shelf" data-rp-shelf>
        <div ref="scroller" class="rp-shelf__scroll" tabindex="-1">
            <div class="rp-shelf__page">
                <header class="rp-shelf__head">
                    <h1 class="rp-shelf__title">{{ text("shelf.title") }}</h1>
                    <span class="rp-shelf__mark" data-rp-experimental>{{ text("common.experimental") }}</span>
                    <div class="rp-shelf__tools">
                        <Button v-if="playing" size="md" variant="secondary" data-rp-back @click="emit('back')">{{ text("shelf.back") }}</Button>
                        <Button size="md" variant="secondary" data-rp-create @click="emit('create')">{{ text("library.create") }}</Button>
                        <Button size="md" variant="primary" data-rp-import @click="emit('import')">{{ text("library.import") }}</Button>
                        <slot name="scene-actions" />
                    </div>
                </header>
                <p v-if="library === null && error === ''" class="rp-shelf__note" role="status">{{ text("common.loading") }}</p>
                <div v-else-if="library === null" class="rp-shelf__note" role="alert">
                    <span>{{ text("library.loadFailed", {code: error}) }}</span>
                    <Button size="sm" variant="secondary" @click="emit('retry')">{{ text("common.retry") }}</Button>
                </div>
                <div v-else-if="library.cards.length === 0" class="rp-shelf__empty" data-rp-empty>
                    <span class="rp-shelf__empty-seal i-lucide-drama" aria-hidden="true" />
                    <h2>{{ text("shelf.emptyTitle") }}</h2>
                    <p>{{ text("shelf.emptyHint") }}</p>
                </div>
                <template v-else>
                    <div class="rp-shelf__filter">
                        <TagFilter v-model="tag" :tags="tags" class="rp-shelf__tags" />
                        <span class="rp-shelf__count">{{ text("shelf.count", {count: library.cards.length}) }}</span>
                    </div>
                    <ul class="rp-shelf__grid">
                        <li v-for="card in shown" :key="card.id" class="rp-plate" :class="{'is-current': card.id === current}" :data-rp-card="card.id">
                            <div class="rp-plate__inner">
                                <CardCover :card="card" seal="round" class="rp-plate__cover" />
                                <div class="rp-plate__title">
                                    <h2 class="rp-plate__name">{{ card.name }}</h2>
                                    <DropdownMenu align="end" :items="menu" @select="(id: string) => (id === 'edit' ? emit('edit', card.id) : emit('delete', card))">
                                        <IconButton size="xs" icon-class="i-lucide-ellipsis" :title="text('library.cardMenu', {name: card.name})" />
                                    </DropdownMenu>
                                </div>
                                <p class="rp-plate__byline">{{ byline(card) }}</p>
                                <p class="rp-plate__excerpt">{{ fillUser(card.excerpt, text("start.defaultPlayer")) }}</p>
                                <p class="rp-plate__facts">{{ text("shelf.openings", {count: card.openings}) }} · {{ text("shelf.entries", {count: card.entries}) }}</p>
                                <div class="rp-plate__foot">
                                    <Button v-if="latest(card.id)" size="sm" variant="accent" data-rp-resume @click="emit('resume', latest(card.id)!.id)">{{ text("shelf.resume") }}</Button>
                                    <Button size="sm" :variant="latest(card.id) ? 'ghost' : 'accent'" data-rp-start @click="emit('start', card.id)">{{ latest(card.id) ? text("library.newGame") : text("shelf.start") }}</Button>
                                </div>
                            </div>
                        </li>
                    </ul>
                </template>
            </div>
        </div>
        <OverlayScrollbar :target="scroller" />
    </div>
</template>

<style scoped>
.rp-shelf {
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--paper-surface);
    container: rp-shelf / inline-size;
}

.rp-shelf__scroll {
    height: 100%;
    overflow: hidden auto;
    outline: none;
    scrollbar-width: none;
}

.rp-shelf__page {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 1040px;
    min-height: 100%;
    margin: 0 auto;
    padding: 32px 32px 48px;
}

.rp-shelf__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
}

.rp-shelf__title {
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
}

.rp-shelf__mark {
    padding: 1px 7px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-shelf__tools {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
}

.rp-shelf__filter {
    display: flex;
    align-items: flex-start;
    gap: 16px;
}

.rp-shelf__tags {
    margin: -4px;
}

.rp-shelf__count {
    flex: none;
    margin-left: auto;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 26px;
    color: var(--text-muted);
}

.rp-shelf__note {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.rp-shelf__empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding-bottom: 10vh;
    text-align: center;
}

.rp-shelf__empty-seal {
    width: 36px;
    height: 36px;
    margin-bottom: 8px;
    color: var(--text-muted);
}

.rp-shelf__empty h2 {
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 20px;
    font-weight: 600;
}

.rp-shelf__empty p {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.rp-shelf__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(214px, 1fr));
    gap: 20px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-plate {
    padding: 7px;
    border: var(--border-w) solid var(--divider);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--bg-sidebar);
    transition: transform var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.rp-plate:hover {
    transform: translateY(-2px);
    border-color: var(--border-strong);
    box-shadow: var(--paper-shadow);
}

.rp-plate.is-current {
    border-color: var(--accent-main);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 22%, transparent);
}

.rp-plate__inner {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 14px;
    border: var(--border-w) solid var(--divider);
    border-radius: max(2px, calc(var(--radius-panel) + 2px - 7px - var(--border-w)));
    background: var(--paper-surface);
}

.rp-plate__cover {
    width: 100%;
    aspect-ratio: 5 / 3;
    border-radius: var(--radius-tag);
}

.rp-plate__title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 14px;
}

.rp-plate__name {
    flex: 1;
    overflow: hidden;
    margin: 0;
    font-family: var(--rp-font-prose);
    font-size: 17px;
    font-weight: 600;
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-plate__byline {
    overflow: hidden;
    min-height: 18px;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-plate__excerpt {
    display: -webkit-box;
    overflow: hidden;
    min-height: calc(2 * 1.7 * 13px);
    margin: 12px 0;
    -webkit-box-orient: vertical;
    font-family: var(--rp-font-prose);
    font-size: 13px;
    -webkit-line-clamp: 2;
    line-height: 1.7;
    color: var(--text-secondary);
}

.rp-plate__facts {
    margin: auto 0 0;
    padding-top: 10px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.rp-plate__foot {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
}

@media (prefers-reduced-motion: reduce) {
    .rp-plate:hover {
        transform: none;
    }
}

@container rp-shelf (max-width: 560px) {
    .rp-shelf__page {
        gap: 16px;
        padding: 20px 16px 32px;
    }
}
</style>
