<script setup lang="ts">
import {Button, DropdownMenu, IconButton, Input, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {CardSummary, GameSummary, Library} from "../../shared/contracts";
import {matchCard, tagsOf} from "../library";
import {useRoleplayText} from "../text";
import CardCover from "./CardCover.vue";
import TagFilter from "./TagFilter.vue";

/** 左栏（同名 .md）。 */
const props = withDefaults(defineProps<{
    library: Library | null;
    error?: string;
    /** 正在演的局。 */
    current?: string | null;
    /** 舞台上现在是卡架。 */
    shelfOpen?: boolean;
    /** 面板头右端的位置。 */
    actionsAt?: object | null;
}>(), {error: "", current: null, shelfOpen: false, actionsAt: null});

const emit = defineEmits<{
    (e: "open-shelf"): void;
    (e: "import"): void;
    (e: "create"): void;
    (e: "edit-card", card: string): void;
    (e: "open", game: string): void;
    (e: "start", card: string): void;
    (e: "rename", game: GameSummary): void;
    (e: "delete-game", game: GameSummary): void;
    (e: "delete-card", card: CardSummary): void;
    (e: "retry"): void;
}>();

const text = useRoleplayText();
const query = ref("");
const tag = ref("");
const scroller = ref<HTMLElement | null>(null);
const open = ref(new Set<string>());
const tags = computed(() => tagsOf(props.library?.cards ?? []));
const shown = computed(() => (props.library?.cards ?? []).filter((card) => matchCard(card, query.value, tags.value.includes(tag.value) ? tag.value : "")));
const gamesOf = (card: string): GameSummary[] => (props.library?.games ?? []).filter((game) => game.cardId === card);
const currentCard = computed(() => props.library?.games.find((game) => game.id === props.current)?.cardId ?? null);
watch(currentCard, (card) => {
    if (card !== null) open.value = new Set([...open.value, card]);
}, {immediate: true});

function toggle(card: string): void {
    const next = new Set(open.value);
    if (!next.delete(card)) next.add(card);
    open.value = next;
}
const menu = computed(() => [{id: "edit", label: text("library.editCard"), iconClass: "i-lucide-pencil"}, {id: "delete", label: text("library.deleteCard"), iconClass: "i-lucide-trash-2", tone: "danger" as const}]);
const at = computed(() => (props.actionsAt instanceof HTMLElement ? props.actionsAt : null));
</script>

<template>
    <div class="rp-rail" data-rp-library>
        <div class="rp-rail__top">
            <Teleport :to="at ?? 'body'" :disabled="at === null">
                <div class="rp-rail__actions">
                    <IconButton size="sm" icon-class="i-lucide-layout-grid" :title="text('library.shelf')" :aria-pressed="shelfOpen" data-rp-open-shelf @click="emit('open-shelf')" />
                    <IconButton size="sm" icon-class="i-lucide-plus" :title="text('library.create')" data-rp-open-create @click="emit('create')" />
                    <IconButton size="sm" icon-class="i-lucide-import" :title="text('library.import')" data-rp-open-import @click="emit('import')" />
                </div>
            </Teleport>
            <Input v-model="query" size="sm" icon-class="i-lucide-search" clearable :placeholder="text('library.search')" :aria-label="text('library.search')" />
            <TagFilter v-model="tag" :tags="tags" class="rp-rail__tags" />
        </div>
        <div ref="scroller" class="rp-rail__scroll" tabindex="-1">
            <p v-if="library === null && error === ''" class="rp-rail__note" role="status">{{ text("common.loading") }}</p>
            <div v-else-if="library === null" class="rp-rail__note" role="alert">
                <span>{{ text("library.loadFailed", {code: error}) }}</span>
                <Button size="xs" variant="secondary" @click="emit('retry')">{{ text("common.retry") }}</Button>
            </div>
            <div v-else-if="library.cards.length === 0" class="rp-rail__note">
                <span>{{ text("library.empty") }}</span>
                <Button size="xs" variant="secondary" @click="emit('import')">{{ text("library.import") }}</Button>
            </div>
            <p v-else-if="shown.length === 0" class="rp-rail__note">{{ text("library.noMatch") }}</p>
            <ul v-else class="rp-rail__cards">
                <li v-for="card in shown" :key="card.id" :data-rp-rail-card="card.id">
                    <div class="rp-row is-card" :class="{'is-current': card.id === currentCard}">
                        <button type="button" class="rp-row__main nb-ui-focus-ring" :aria-expanded="open.has(card.id)" @click="toggle(card.id)">
                            <CardCover :card="card" class="rp-row__cover" />
                            <span class="rp-row__text">
                                <span class="rp-row__name">{{ card.name }}</span>
                                <span class="rp-row__sub">{{ [card.creator, gamesOf(card.id).length > 0 ? text("library.games", {count: gamesOf(card.id).length}) : text("library.noGames")].filter((part) => part !== "").join(" · ") }}</span>
                            </span>
                            <span class="rp-row__chevron i-lucide-chevron-right" :class="{'is-open': open.has(card.id)}" aria-hidden="true" />
                        </button>
                        <DropdownMenu align="end" root-class="rp-row__menu" :items="menu" @select="(id: string) => (id === 'edit' ? emit('edit-card', card.id) : emit('delete-card', card))">
                            <IconButton size="xs" icon-class="i-lucide-ellipsis" :title="text('library.cardMenu', {name: card.name})" />
                        </DropdownMenu>
                    </div>
                    <ul v-if="open.has(card.id)" class="rp-rail__games">
                        <li v-for="game in gamesOf(card.id)" :key="game.id" class="rp-row is-game" :class="{'is-current': game.id === current}" :data-rp-game="game.id">
                            <button type="button" class="rp-row__main nb-ui-focus-ring" :aria-current="game.id === current ? 'true' : undefined" @click="emit('open', game.id)">
                                <span class="rp-row__dot" aria-hidden="true" />
                                <span class="rp-row__text">
                                    <span class="rp-row__name">{{ game.name }}</span>
                                    <span class="rp-row__sub">{{ game.excerpt }}</span>
                                </span>
                                <span class="rp-row__rounds">{{ text("library.rounds", {count: game.rounds}) }}</span>
                            </button>
                            <DropdownMenu
                                align="end"
                                root-class="rp-row__menu"
                                :items="[{id: 'rename', label: text('library.renameGame'), iconClass: 'i-lucide-pencil'}, {id: 'delete', label: text('library.deleteGame'), iconClass: 'i-lucide-trash-2', tone: 'danger'}]"
                                @select="(id: string) => (id === 'rename' ? emit('rename', game) : emit('delete-game', game))"
                            >
                                <IconButton size="xs" icon-class="i-lucide-ellipsis" :title="text('library.gameMenu', {name: game.name})" />
                            </DropdownMenu>
                        </li>
                        <li>
                            <button type="button" class="rp-rail__new nb-ui-focus-ring" @click="emit('start', card.id)"><span class="i-lucide-plus" aria-hidden="true" />{{ text("library.newGame") }}</button>
                        </li>
                    </ul>
                </li>
            </ul>
        </div>
        <OverlayScrollbar :target="scroller" />
    </div>
</template>

<style scoped>
.rp-rail {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.rp-rail__top {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
    padding: 8px 12px;
}

.rp-rail__tags {
    margin: -4px;
}

.rp-rail__actions {
    display: flex;
    justify-content: flex-end;
    gap: 2px;
}

.rp-rail__scroll {
    flex: 1;
    overflow: hidden auto;
    min-height: 0;
    padding: 4px 8px 12px;
    outline: none;
    scrollbar-width: none;
}

.rp-rail__note {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    margin: 0;
    padding: 12px 8px;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.rp-rail__cards,
.rp-rail__games {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-rail__games {
    padding: 2px 0 8px 14px;
}

.rp-row {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-row:hover {
    background: var(--bg-hover);
}

.rp-row.is-card.is-current {
    background: var(--bg-subtle);
}

.rp-row.is-game.is-current {
    background: var(--accent-bg);
}

.rp-row.is-game.is-current .rp-row__name,
.rp-row.is-game.is-current .rp-row__rounds {
    color: var(--accent-text);
}

.rp-row__dot {
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--text-muted) 55%, transparent);
}

.rp-row.is-game.is-current .rp-row__dot {
    background: var(--accent-main);
}

.rp-row__main {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 7px 10px;
    border-radius: inherit;
    text-align: left;
}

.rp-row__cover {
    width: 30px;
    height: 38px;
    border-radius: var(--radius-tag);
    font-size: 15px;
}

.rp-row__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
}

.rp-row__name,
.rp-row__sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-row__name {
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-main);
}

.is-card .rp-row__name {
    font-weight: var(--weight-strong);
}

.rp-row__sub,
.rp-row__rounds {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.rp-row__rounds {
    flex: none;
    font-variant-numeric: tabular-nums;
}

.rp-row__chevron {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.rp-row__chevron.is-open {
    transform: rotate(90deg);
}

.rp-row :deep(.rp-row__menu) {
    flex: none;
    margin-right: 6px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.rp-row:hover :deep(.rp-row__menu),
.rp-row:focus-within :deep(.rp-row__menu) {
    opacity: 1;
}

/* 有指针时菜单盖在箭头与轮数上，不占位；触屏上一直可见，照常排。 */
@media (hover: hover) {
    .rp-row :deep(.rp-row__menu) {
        position: absolute;
        right: 6px;
        margin: 0;
    }

    .rp-row__chevron,
    .rp-row__rounds {
        transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
    }

    .rp-row:hover .rp-row__chevron,
    .rp-row:focus-within .rp-row__chevron,
    .rp-row:hover .rp-row__rounds,
    .rp-row:focus-within .rp-row__rounds {
        opacity: 0;
    }
}

@media (hover: none) {
    .rp-row :deep(.rp-row__menu) {
        opacity: 1;
    }
}

.rp-rail__new {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-rail__new:hover {
    background: var(--bg-hover);
}

.rp-rail__new > span {
    width: 13px;
    height: 13px;
}
</style>
