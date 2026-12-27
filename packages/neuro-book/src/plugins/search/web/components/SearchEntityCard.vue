<script setup lang="ts">
/**
 * 设定实体智能卡与可勾选别名联动芯片（同名 .md）：
 * - 展示命中的设定条目种类、主名、简介、出场态与「设定笺详情」直达按钮；
 * - 渲染带勾选标记、可选马甲/称呼语境标注（有则展示、无则简洁不留空）与各自命中计数的别名联动芯片。
 */
import {computed} from "vue";

import type {SearchEntityCardModel} from "../search-controller";
import {useSearchText} from "../text";

defineOptions({name: "SearchEntityCard"});

const props = defineProps<{
    entity: SearchEntityCardModel;
    excludedAliases: ReadonlySet<string>;
    aliasCounts: Readonly<Record<string, number>>;
    replaceMode: boolean;
}>();

const emit = defineEmits<{
    (event: "toggle-alias", term: string): void;
    (event: "open-entry", entryId: string): void;
}>();

const text = useSearchText();

const kindLabel = computed(() => {
    switch (props.entity.entryKind) {
        case "character":
        case "person":
            return text("ui.entityKindCharacter");
        case "place":
        case "location":
            return text("ui.entityKindPlace");
        case "item":
        case "artifact":
            return text("ui.entityKindItem");
        case "org":
        case "organization":
        case "faction":
            return text("ui.entityKindOrg");
        default:
            return text("ui.entityKindDefault");
    }
});

const allChips = computed(() => {
    const main = {
        term: props.entity.mainTerm.term,
        isMain: true,
        context: props.entity.mainTerm.context,
        count: props.aliasCounts[props.entity.mainTerm.term],
        included: !props.excludedAliases.has(props.entity.mainTerm.term),
    };
    const aliases = props.entity.aliases.map((alias) => ({
        term: alias.term,
        isMain: false,
        context: alias.context,
        count: props.aliasCounts[alias.term],
        included: !props.excludedAliases.has(alias.term),
    }));
    return [main, ...aliases];
});
</script>

<template>
    <section class="search-entity-card" data-search-entity-card>
        <div class="search-entity-card__top">
            <div class="search-entity-card__identity">
                <span class="search-entity-card__kind">{{ kindLabel }}</span>
                <strong class="search-entity-card__name select-text">{{ entity.entryName }}</strong>
            </div>
            <button
                type="button"
                class="search-entity-card__detail-btn nb-ui-focus-ring"
                data-search-entity-open
                @click="emit('open-entry', entity.entryId)"
            >
                {{ text("ui.entityCardAction") }}
            </button>
        </div>

        <p v-if="entity.summary !== null" class="search-entity-card__summary select-text">
            {{ entity.summary }}
        </p>

        <div v-if="entity.aliases.length > 0 && !replaceMode" class="search-entity-card__aliases">
            <span class="search-entity-card__alias-hint">{{ text("ui.entityAliasHint") }}</span>
            <button
                v-for="chip in allChips"
                :key="chip.term"
                type="button"
                class="search-entity-card__chip nb-ui-focus-ring"
                :class="{'search-entity-card__chip--excluded': !chip.included}"
                :aria-pressed="chip.included"
                :data-search-alias-chip="chip.term"
                @click="emit('toggle-alias', chip.term)"
            >
                <span
                    class="search-entity-card__check"
                    :class="chip.included ? 'i-lucide-check' : 'i-lucide-plus'"
                    aria-hidden="true"
                />
                <span v-if="chip.context !== null" class="search-entity-card__context">{{ chip.context }}</span>
                <span class="search-entity-card__term">
                    <template v-if="chip.isMain">{{ text("ui.entityMainPrefix") }}·</template>{{ chip.term }}
                </span>
                <span
                    v-if="chip.count !== undefined"
                    class="search-entity-card__count tabular-nums"
                    :data-search-alias-count="chip.term"
                >
                    {{ chip.count }}
                </span>
            </button>
        </div>
    </section>
</template>

<style scoped>
.search-entity-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    margin-bottom: var(--space-5);
    padding: 11px 12px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    border: var(--border-w) solid var(--border-color);
    user-select: none;
}

.search-entity-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.search-entity-card__identity {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
}

.search-entity-card__kind {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.search-entity-card__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.search-entity-card__detail-btn {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-entity-card__detail-btn:hover {
    background: var(--accent-bg);
}

.search-entity-card__summary {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.search-entity-card__aliases {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-3);
}

.search-entity-card__alias-hint {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.search-entity-card__chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 26px;
    padding: 2px 9px;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 28%, transparent);
    color: var(--accent-text);
    font-size: var(--text-xs);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}

.search-entity-card__chip:hover {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.search-entity-card__chip--excluded {
    background: transparent;
    border-style: dashed;
    border-color: var(--border-strong);
    color: var(--text-muted);
    opacity: 0.78;
}

.search-entity-card__chip--excluded .search-entity-card__term {
    text-decoration: line-through;
}

.search-entity-card__check {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
}

.search-entity-card__context {
    font-size: var(--text-2xs);
    color: var(--text-secondary);
    opacity: 0.88;
}

.search-entity-card__term {
    font-weight: var(--weight-medium);
}

.search-entity-card__count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--bg-panel) 72%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
}

@media (prefers-reduced-motion: reduce) {
    .search-entity-card__detail-btn,
    .search-entity-card__chip {
        transition: none;
    }
}
</style>
