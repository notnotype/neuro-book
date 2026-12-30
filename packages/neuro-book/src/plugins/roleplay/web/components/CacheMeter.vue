<script setup lang="ts">
import {computed} from "vue";

import {hitRateOf} from "../../shared/contracts";
import type {GameView} from "../../shared/contracts";
import {useRoleplayText} from "../text";

/** 缓存诊断（同名 .md）。 */
const props = defineProps<{cache: GameView["cache"]}>();

const text = useRoleplayText();
const ZONES = ["fixed", "recap", "history", "tail"] as const;
const percent = (share: number | null): string => (share === null ? "—" : `${Math.round(share * 100)}%`);
const zones = computed(() => {
    const last = props.cache.last;
    if (last === null) return [];
    const total = ZONES.reduce((sum, id) => sum + last.zones[id].tokens, 0);
    return ZONES.map((id) => ({id, name: text(`cache.${id}`), tokens: last.zones[id].tokens, share: total === 0 ? 0 : last.zones[id].tokens / total}));
});
const input = computed(() => (props.cache.last === null ? 0 : props.cache.last.input + props.cache.last.cacheRead + props.cache.last.cacheWrite));
</script>

<template>
    <section class="rp-cache" :aria-label="text('cache.title')" data-rp-cache>
        <h3 class="rp-cache__title">{{ text("cache.title") }}</h3>
        <p v-if="cache.last === null" class="rp-cache__note">{{ text("cache.none") }}</p>
        <template v-else>
            <p class="rp-cache__rate"><strong data-rp-hit-rate>{{ percent(hitRateOf(cache.last)) }}</strong><span>{{ text("cache.average", {rate: percent(cache.average)}) }}</span></p>
            <div class="rp-cache__track" aria-hidden="true"><span v-for="zone in zones" :key="zone.id" class="rp-cache__part" :class="`is-${zone.id}`" :style="{flexGrow: zone.share}" /></div>
            <dl class="rp-cache__legend">
                <div v-for="zone in zones" :key="zone.id" :data-rp-zone="zone.id"><dt><span class="rp-cache__key" :class="`is-${zone.id}`" aria-hidden="true" />{{ zone.name }}</dt><dd>{{ text("cache.tokens", {count: zone.tokens}) }}</dd></div>
            </dl>
            <p class="rp-cache__note">{{ text("cache.usage", {input, output: cache.last.output}) }}</p>
            <p v-if="cache.epoch.id > 0" class="rp-cache__note" data-rp-epoch>{{ text(cache.epoch.degraded ? "cache.foldedShort" : "cache.folded", {count: cache.epoch.folded}) }}</p>
        </template>
    </section>
</template>

<style scoped>
.rp-cache {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-cache p,
.rp-cache dl,
.rp-cache dd {
    margin: 0;
}

.rp-cache__title {
    margin: 0;
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-strong);
    color: var(--text-muted);
}

.rp-cache__rate {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    color: var(--text-muted);
}

.rp-cache__rate strong {
    font-family: var(--rp-font-prose);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.2;
    color: var(--text-main);
}

.rp-cache__track {
    display: flex;
    gap: 2px;
    overflow: hidden;
    height: 6px;
    border-radius: 3px;
}

.rp-cache__part {
    flex-basis: 0;
    min-width: 0;
    transition: flex-grow var(--motion-base) var(--ease-layout);
}

.rp-cache__key {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 7px;
    border-radius: 2px;
}

.is-fixed {
    background: var(--accent-main);
}

.is-recap {
    background: color-mix(in srgb, var(--accent-main) 66%, var(--bg-panel));
}

.is-history {
    background: color-mix(in srgb, var(--accent-main) 40%, var(--bg-panel));
}

.is-tail {
    background: var(--border-strong);
}

.rp-cache__legend {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
    gap: 4px 18px;
}

.rp-cache__legend > div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
}

.rp-cache__legend dd,
.rp-cache__note {
    color: var(--text-muted);
}
</style>
