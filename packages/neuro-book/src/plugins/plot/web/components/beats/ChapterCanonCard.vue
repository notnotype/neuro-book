<script setup lang="ts">
/** 「设定」页签单条词条博物签（同名 .md）：供 ChapterCanonPane 在 5 处列表复用，统一扫读态、键盘焦点环、结构化展开与双向定位动作。 */
import {Button} from "@notnotype/nb-ui/components";

import type {CanonProseCard, CanonSpecimen} from "../../beats/use-chapter-canon";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterCanonCard"});

const props = withDefaults(defineProps<{
    entry: CanonSpecimen;
    prose?: CanonProseCard | null;
    sourceTag?: string;
    reason?: string;
    kindColor: string;
    kindShort: string;
    expanded: boolean;
    linked?: boolean;
}>(), {prose: null, sourceTag: "", reason: "", linked: false});

const emit = defineEmits<{
    (event: "toggle"): void;
    (event: "locate", prose: CanonProseCard): void;
    (event: "open-entry", entryId: string): void;
}>();

const text = usePlotText();
</script>

<template>
    <article
        class="ccc-card"
        :class="{'is-expanded': props.expanded, 'is-linked-pulse': props.linked}"
        :data-canon-card="props.entry.id"
    >
        <div
            class="ccc-card__top nb-ui-focus-ring"
            role="button"
            tabindex="0"
            :aria-expanded="props.expanded"
            @click="emit('toggle')"
            @keydown.enter.prevent="emit('toggle')"
            @keydown.space.prevent="emit('toggle')"
        >
            <div class="ccc-card__id">
                <span class="ccc-card__lead">
                    <span class="ccc-card__dot" :style="{background: props.kindColor}" aria-hidden="true" />
                    <span class="ccc-card__name">{{ props.entry.name }}</span>
                </span>
                <span class="ccc-card__kind">{{ props.kindShort }}</span>
                <span v-if="props.entry.aliases.length > 0" class="ccc-card__alias">{{ text("cheat.canon.aliasPrefix", {aliases: props.entry.aliases.join(text("fmt.list"))}) }}</span>
            </div>

            <button
                v-if="props.prose !== null"
                type="button"
                class="ccc-hit-btn nb-ui-focus-ring"
                :title="text('cheat.canon.proseHitTip', {word: props.prose.matchedWords[0] ?? props.entry.name})"
                data-canon-locate
                @click.stop="emit('locate', props.prose)"
            >
                <span class="i-lucide-search" aria-hidden="true" />
                <span>{{ text("cheat.canon.proseHit", {count: props.prose.count}) }}</span>
            </button>
            <span v-else-if="props.sourceTag !== ''" class="ccc-source-tag">{{ props.sourceTag }}</span>
        </div>

        <p
            v-if="props.entry.summary !== '' || (props.entry.ruleNote !== null && !props.expanded)"
            class="ccc-card__summary"
            @click="emit('toggle')"
        >
            {{ props.entry.summary }}<template v-if="props.entry.ruleNote !== null && !props.expanded"><template v-if="props.entry.summary !== ''"> · </template>{{ props.entry.ruleNote }}</template>
        </p>

        <div v-if="props.expanded" class="ccc-detail" data-canon-detail>
            <div v-if="props.reason !== ''" class="ccc-kv">
                <span class="ccc-kv__k">{{ text("cheat.canon.relationLabel") }}</span>
                <span class="ccc-kv__v">{{ props.reason }}</span>
            </div>
            <div v-for="field in props.entry.fields" :key="`${field.label}:${field.value}`" class="ccc-kv">
                <span class="ccc-kv__k">{{ field.label }}</span>
                <span class="ccc-kv__v">{{ field.value }}</span>
            </div>
            <div v-if="props.entry.ruleNote !== null" class="ccc-rule-note">{{ props.entry.ruleNote }}</div>
            <template v-else-if="props.entry.textLines.length > 0">
                <p v-for="(line, idx) in props.entry.textLines" :key="idx" class="ccc-text-line">{{ line }}</p>
            </template>
            <div class="ccc-detail__foot">
                <Button
                    v-if="props.prose !== null"
                    size="xs"
                    variant="paper"
                    icon-class="i-lucide-locate-fixed"
                    data-canon-locate-btn
                    @click="emit('locate', props.prose)"
                >{{ text("cheat.canon.locateProse") }}</Button>
                <Button size="xs" variant="ghost" data-canon-open-entry @click="emit('open-entry', props.entry.id)">{{ text("cheat.canon.editEntry") }}</Button>
            </div>
        </div>
    </article>
</template>

<style scoped>
.ccc-card {
    padding: 10px 12px;
    border: 1px solid color-mix(in srgb, var(--border-color) 85%, transparent);
    border-radius: 10px;
    background: var(--bg-panel);
    transition: border-color var(--motion-fast), box-shadow var(--motion-fast), background-color var(--motion-fast);
}

.ccc-card:hover {
    border-color: var(--border-strong);
}

.ccc-card.is-expanded {
    border-color: var(--border-strong);
    box-shadow: var(--elevation-paper);
}

.ccc-card.is-linked-pulse {
    border-color: color-mix(in srgb, var(--ccp-kind-item) 65%, var(--border-strong));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--ccp-kind-item) 55%, transparent), var(--elevation-paper);
}

.ccc-card__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    border-radius: 6px;
    cursor: pointer;
}

.ccc-card__id {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
}

.ccc-card__lead {
    display: inline-flex;
    min-width: 0;
    max-width: 100%;
    align-items: baseline;
    gap: 6px;
}

.ccc-card__dot {
    display: inline-block;
    width: 6.5px;
    height: 6.5px;
    flex: none;
    border-radius: 99px;
    transform: translateY(-1px);
}

.ccc-card__name {
    min-width: 0;
    color: var(--text-main);
    font-family: var(--cp-serif);
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: break-word;
}

.ccc-card__kind,
.ccc-card__alias {
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.85;
}

.ccc-hit-btn {
    display: inline-flex;
    height: 21px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border-radius: 5px;
    background: var(--ccp-prose-bg);
    color: var(--text-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.ccc-hit-btn:hover {
    background: var(--ccp-prose-bg-hover);
    color: var(--text-main);
}

.ccc-hit-btn > .i-lucide-search {
    width: 11px;
    height: 11px;
}

.ccc-source-tag {
    flex: none;
    padding-top: 2px;
    color: var(--text-muted);
    font-size: 11px;
    opacity: 0.82;
    white-space: nowrap;
}

.ccc-card__summary {
    margin: 4px 0 0;
    color: var(--text-secondary);
    font-size: 12.5px;
    line-height: 1.55;
    cursor: pointer;
    overflow-wrap: anywhere;
}

/* 展开的结构化字段详情：左列自适应中英文键名不折行 */
.ccc-detail {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 9px;
    padding-top: 9px;
    border-top: 1px solid var(--cp-line);
}

.ccc-kv {
    display: grid;
    grid-template-columns: minmax(54px, max-content) minmax(0, 1fr);
    gap: 6px 10px;
    font-size: 12px;
    line-height: 1.5;
}

.ccc-kv__k {
    color: var(--text-muted);
    opacity: 0.88;
    white-space: nowrap;
}

.ccc-kv__v {
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.ccc-text-line {
    margin: 0;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.55;
}

.ccc-rule-note {
    padding: 6px 8px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
    color: var(--status-warning);
    font-size: 12px;
    line-height: 1.55;
}

.ccc-detail__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 4px;
}

@container chapter-plot (max-width: 280px) {
    .ccc-card {
        padding: 9px 10px;
    }
}
</style>
