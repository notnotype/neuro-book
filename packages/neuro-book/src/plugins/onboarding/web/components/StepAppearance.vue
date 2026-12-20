<script setup lang="ts">
/** 第一步：主题、明暗与界面语言（同名 .md）；点选即写，缩略图按当前明暗取。 */
import {computed, nextTick} from "vue";

import {SegmentedControl} from "@notnotype/nb-ui/components";

import type {OnboardingChange, OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";

type Appearance = "light" | "dark" | "system";

const props = defineProps<{view: Omit<OnboardingView, "message">}>();
const emit = defineEmits<{(event: "change", change: OnboardingChange): void}>();

const text = useOnboardingText();
const APPEARANCES: ReadonlyArray<Appearance> = ["light", "dark", "system"];

/** 明暗卡片用所选主题的缩略图；所选主题没有缩略图时用第一个有缩略图的。 */
const schemeThumbnails = computed(() => props.view.themes.find((item) => item.id === props.view.theme)?.thumbnails ?? props.view.themes.find((item) => item.thumbnails !== null)?.thumbnails ?? null);
const themeIds = computed(() => props.view.themes.map((item) => item.id));

/**
 * 卡片组的键盘（ui-development-spec 的复合选择控件）：方向键移动并选中，Home、End 到头尾；Tab 只停在选中的那张，都没选中时停在
 * 第一张。选中经 `change` 交宿主，焦点在下一拍挪到新卡片上。
 */
const onCardKeydown = (event: KeyboardEvent, ids: ReadonlyArray<string>, selected: string, choose: (id: string) => void): void => {
    const index = Math.max(0, ids.indexOf(selected));
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % ids.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index - 1 + ids.length) % ids.length
            : event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const group = event.currentTarget as HTMLElement | null;
    choose(ids[next]!);
    void nextTick(() => group?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus());
};
const tabStop = (ids: ReadonlyArray<string>, selected: string, id: string): number => ((ids.includes(selected) ? id === selected : id === ids[0]) ? 0 : -1);

const chooseTheme = (id: string): void => emit("change", {key: "theme", value: id});
const chooseAppearance = (id: string): void => emit("change", {key: "appearance", value: id as Appearance});
</script>

<template>
    <div class="step-appearance" data-step-panel="appearance">
        <h2 class="step-appearance__title">{{ text("appearance.heading") }}</h2>
        <div class="step-appearance__grid">
            <div class="step-appearance__themes" role="radiogroup" :aria-label="text('appearance.theme')" @keydown="onCardKeydown($event, themeIds, view.theme, chooseTheme)">
                <button
                    v-for="item in view.themes"
                    :key="item.id"
                    type="button"
                    role="radio"
                    class="step-appearance__card nb-ui-focus-ring"
                    :aria-checked="item.id === view.theme"
                    :tabindex="tabStop(themeIds, view.theme, item.id)"
                    :data-theme-card="item.id"
                    @click="chooseTheme(item.id)"
                >
                    <span class="step-appearance__thumb step-appearance__thumb--theme">
                        <img v-if="item.thumbnails !== null" :src="view.dark ? item.thumbnails.dark : item.thumbnails.light" alt="" />
                    </span>
                    <span class="step-appearance__name">{{ item.name }}</span>
                </button>
            </div>
            <div class="step-appearance__schemes" role="radiogroup" :aria-label="text('appearance.scheme')" @keydown="onCardKeydown($event, APPEARANCES, view.appearance, chooseAppearance)">
                <button
                    v-for="item in APPEARANCES"
                    :key="item"
                    type="button"
                    role="radio"
                    class="step-appearance__card nb-ui-focus-ring"
                    :aria-checked="item === view.appearance"
                    :tabindex="tabStop(APPEARANCES, view.appearance, item)"
                    :data-scheme-card="item"
                    @click="chooseAppearance(item)"
                >
                    <span class="step-appearance__thumb step-appearance__thumb--scheme" :class="`is-${item}`">
                        <template v-if="schemeThumbnails !== null">
                            <img v-if="item !== 'dark'" :src="schemeThumbnails.light" alt="" class="step-appearance__half-light" />
                            <img v-if="item !== 'light'" :src="schemeThumbnails.dark" alt="" class="step-appearance__half-dark" />
                        </template>
                    </span>
                    <span class="step-appearance__name">{{ text(`appearance.schemes.${item}`) }}</span>
                </button>
            </div>
            <SegmentedControl
                class="step-appearance__locale"
                :model-value="view.locale"
                :options="view.locales.map((item) => ({value: item.value, label: item.label}))"
                :aria-label="text('appearance.locale')"
                data-first-run-locale
                @update:model-value="(value) => emit('change', {key: 'locale', value: String(value)})"
            />
        </div>
    </div>
</template>

<style scoped>
.step-appearance {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-5);
    text-align: center;
}

.step-appearance__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

/* 主题与明暗两排卡片用同一套列，上下对齐。正文宽时正好七列（内置主题的张数），390 宽的窄屏三列，与明暗的三张一样多。 */
.step-appearance__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--space-6) var(--space-5);
    width: 100%;
}

.step-appearance__themes,
.step-appearance__schemes {
    display: grid;
    grid-template-columns: subgrid;
    row-gap: var(--space-5);
}

.step-appearance__themes {
    grid-column: 1 / -1;
}

.step-appearance__schemes {
    grid-column: 1 / span 3;
}

/* 靠右、与卡片底边对齐；右边放不下三列时自己落到下一行。 */
.step-appearance__locale {
    grid-column: span 3 / -1;
    align-self: end;
    justify-self: end;
}

.step-appearance__card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-panel);
    background: none;
    font: inherit;
    font-size: var(--text-xs);
    color: var(--text-main);
    cursor: pointer;
}

.step-appearance__card[aria-checked="true"] .step-appearance__thumb {
    box-shadow: 0 0 0 2px var(--accent-main);
}

.step-appearance__card[aria-checked="true"] .step-appearance__name {
    font-weight: 600;
}

.step-appearance__name {
    max-width: 100%;
    overflow-wrap: anywhere;
}

.step-appearance__thumb {
    position: relative;
    display: block;
    overflow: hidden;
    border-radius: 8px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.step-appearance__thumb--theme,
.step-appearance__thumb--scheme {
    width: 100%;
    aspect-ratio: 4 / 3;
}

.step-appearance__thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top left;
}

.step-appearance__thumb--scheme.is-system .step-appearance__half-dark {
    clip-path: polygon(100% 0, 100% 100%, 0 100%);
}
</style>
