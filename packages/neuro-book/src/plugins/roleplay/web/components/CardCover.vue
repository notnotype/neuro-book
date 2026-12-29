<script setup lang="ts">
import {coverUrl} from "../../shared/contracts";
import {sealOf} from "../prose";
import "../roleplay.css";

/** 一张卡的封面（同名 .md）。 */
withDefaults(defineProps<{card: {readonly id: string; readonly name: string; readonly cover: boolean}; seal?: "plain" | "round"}>(), {seal: "plain"});
</script>

<template>
    <span class="rp-cover" :class="{'is-round': seal === 'round' && !card.cover}" aria-hidden="true">
        <img v-if="card.cover" :src="coverUrl(card.id)" alt="" loading="lazy" draggable="false">
        <span v-else class="rp-cover__seal">{{ sealOf(card.name) }}</span>
    </span>
</template>

<style scoped>
.rp-cover {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: var(--border-w) solid var(--divider);
    background: var(--paper-surface);
    font-family: var(--rp-font-prose);
    color: var(--accent-text);
}

.rp-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.rp-cover.is-round {
    background: radial-gradient(circle at 50% 50%, var(--paper-surface) 0%, var(--bg-sidebar) 100%);
}

.is-round .rp-cover__seal {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 64px;
    border: var(--border-w) solid var(--divider);
    border-radius: 50%;
    background: var(--paper-surface);
    box-shadow: var(--elevation-raised);
    font-size: 28px;
}
</style>
