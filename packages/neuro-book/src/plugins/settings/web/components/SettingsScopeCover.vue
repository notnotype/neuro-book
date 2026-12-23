<script setup lang="ts">
/** 设置窗口范围切换里的小封面（同名 .md）：一摞书是所有作品，单独一本是打开的这本书。 */
import {useId} from "vue";

import type {SettingLayer} from "nbook/shared/settings";

defineOptions({name: "SettingsScopeCover"});

defineProps<{layer: SettingLayer}>();

const clip = useId();
</script>

<template>
    <svg class="settings-scope-cover" viewBox="0 0 27 38" aria-hidden="true">
        <defs><clipPath :id="clip"><rect width="27" height="38" rx="2.5" /></clipPath></defs>
        <template v-if="layer === 'user'">
            <g transform="translate(4.5 -.5) rotate(5 13 38)" :clip-path="`url(#${clip})`"><path class="rust" d="M0 0h27v38H0z" /></g>
            <g transform="translate(2.5 -.5) rotate(2.5 13 38)" :clip-path="`url(#${clip})`"><path class="sand" d="M0 0h27v38H0z" /><path class="spine" d="M0 0h1.6v38H0z" /></g>
            <g transform="translate(-2 0) rotate(-3 13 38)" :clip-path="`url(#${clip})`"><path class="green" d="M0 0h27v38H0z" /><path class="label" d="M6 7h15v9H6z" /><path class="spine" d="M0 0h1.6v38H0z" /></g>
        </template>
        <g v-else :clip-path="`url(#${clip})`">
            <path class="night" d="M0 0h27v38H0z" />
            <path class="haze" d="M0 17h27v15H0z" />
            <path class="dusk" d="M0 28h27v5H0z" />
            <path class="ridge" d="M0 32l6-2 4 1 2.4-7 1.1-5 1.1 5 2.4 7.5 4-1.5 6 2v6H0z" />
            <path class="star" d="M18 6l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
            <path class="spine" d="M0 0h1.6v38H0z" />
        </g>
    </svg>
</template>

<style scoped>
.settings-scope-cover {
    width: 25px;
    height: 35px;
    flex: none;
    overflow: visible;
    filter: drop-shadow(0 1px 1.5px color-mix(in srgb, var(--shadow-color) 40%, transparent));
}

.rust { fill: var(--settings-cover-rust); }
.sand { fill: var(--settings-cover-sand); }
.green { fill: var(--settings-cover-green); }
.label { fill: var(--settings-cover-label); opacity: 0.9; }
.night { fill: var(--settings-cover-night); }
.haze { fill: var(--settings-cover-haze); opacity: 0.55; }
.dusk { fill: var(--settings-cover-dusk); opacity: 0.75; }
.ridge { fill: var(--settings-cover-ridge); }
.star { fill: var(--settings-cover-star); }
.spine { fill: var(--settings-cover-spine); opacity: 0.18; }
</style>
