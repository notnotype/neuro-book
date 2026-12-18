<script setup lang="ts">
/** 第三步：工作台模式与 AI 辅助程度（同名 .md）；两项都只是缺省，不锁任何功能。每个选项配一幅纸墨线稿，点选即写。 */
import type {AiAssist, DefaultMode} from "../../shared/contracts";
import type {OnboardingChange, OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";

defineProps<{view: Omit<OnboardingView, "message">}>();
const emit = defineEmits<{(event: "change", change: OnboardingChange): void}>();

const text = useOnboardingText();
const MODES: ReadonlyArray<DefaultMode> = ["scene", "ide"];
const ASSISTS: ReadonlyArray<AiAssist> = ["manual", "light", "deep"];
</script>

<template>
    <div class="step-preferences" data-step-panel="preferences">
        <h2 class="step-preferences__title">{{ text("preferences.heading") }}</h2>
        <p class="step-preferences__hint">{{ text("preferences.hint") }}</p>

        <section class="step-preferences__group" :aria-label="text('preferences.mode.label')">
            <h3 class="step-preferences__label">{{ text("preferences.mode.label") }}</h3>
            <div class="step-preferences__choices step-preferences__choices--two" role="radiogroup" :aria-label="text('preferences.mode.label')">
                <button
                    v-for="mode in MODES"
                    :key="mode"
                    type="button"
                    role="radio"
                    class="step-preferences__choice nb-ui-focus-ring"
                    :aria-checked="view.defaultMode === mode"
                    :data-default-mode="mode"
                    @click="emit('change', {key: 'defaultMode', value: mode})"
                >
                    <span class="step-preferences__sketch step-preferences__sketch--mode" :class="`is-${mode}`" aria-hidden="true">
                        <template v-if="mode === 'scene'">
                            <span class="sketch-tabs"><i class="is-on">{{ text("preferences.sketch.write") }}</i><i>{{ text("preferences.sketch.canon") }}</i><i>{{ text("preferences.sketch.agent") }}</i></span>
                            <span class="sketch-page"><b>{{ text("preferences.sketch.body") }}</b><u /><u /><u class="is-short" /><u /><u class="is-short" /></span>
                        </template>
                        <template v-else>
                            <span class="sketch-tree"><b>{{ text("preferences.sketch.toc") }}</b><u /><u class="is-short" /><u /></span>
                            <span class="sketch-page"><b>{{ text("preferences.sketch.fileTab") }}</b><u /><u /><u class="is-short" /><u /></span>
                            <span class="sketch-inspector"><b>{{ text("preferences.sketch.inspector") }}</b><u /><u class="is-short" /></span>
                        </template>
                    </span>
                    <span class="step-preferences__choice-head">
                        <span class="step-preferences__choice-title">{{ text(`preferences.mode.${mode}.title`) }}</span>
                        <span class="step-preferences__badge" :class="{'is-accent': mode === 'scene'}">{{ text(`preferences.mode.${mode}.badge`) }}</span>
                    </span>
                    <span class="step-preferences__choice-detail">{{ text(`preferences.mode.${mode}.detail`) }}</span>
                </button>
            </div>
        </section>

        <section class="step-preferences__group" :aria-label="text('preferences.assist.label')">
            <h3 class="step-preferences__label">{{ text("preferences.assist.label") }}</h3>
            <div class="step-preferences__choices step-preferences__choices--three" role="radiogroup" :aria-label="text('preferences.assist.label')">
                <button
                    v-for="assist in ASSISTS"
                    :key="assist"
                    type="button"
                    role="radio"
                    class="step-preferences__choice nb-ui-focus-ring"
                    :aria-checked="view.aiAssist === assist"
                    :data-ai-assist="assist"
                    @click="emit('change', {key: 'aiAssist', value: assist})"
                >
                    <span class="step-preferences__sketch step-preferences__sketch--assist" :class="`is-${assist}`" aria-hidden="true">
                        <span class="sketch-page"><u /><u /><u class="is-short" /><u /></span>
                        <i v-if="assist === 'manual'" class="sketch-pen i-lucide-pen-line" />
                        <i v-else-if="assist === 'light'" class="sketch-pill" />
                        <i v-else class="sketch-panel"><u /><u class="is-short" /></i>
                    </span>
                    <span class="step-preferences__choice-title">{{ text(`preferences.assist.${assist}.title`) }}</span>
                    <span class="step-preferences__choice-detail">{{ text(`preferences.assist.${assist}.detail`) }}</span>
                </button>
            </div>
            <!-- 说明常驻两行的高度：换选项时文字换了、下面的东西不动。 -->
            <p class="step-preferences__note" aria-live="polite" data-ai-assist-note>{{ text(`preferences.assist.${view.aiAssist}.note`) }}</p>
        </section>
    </div>
</template>

<style scoped>
.step-preferences {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.step-preferences__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    text-align: center;
    color: var(--text-main);
}

.step-preferences__hint {
    margin: calc(var(--space-2) * -1) 0 0;
    font-size: var(--text-sm);
    text-align: center;
    color: var(--text-muted);
}

.step-preferences__group {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.step-preferences__label {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.step-preferences__choices {
    display: grid;
    gap: var(--space-3);
}

.step-preferences__choices--two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

.step-preferences__choices--three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.step-preferences__choice {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-2);
    border: 1px solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-radius: var(--radius-panel);
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--text-main);
    cursor: pointer;
    transition: border-color var(--motion-fast) var(--ease-standard), background-color var(--motion-fast) var(--ease-standard);
}

.step-preferences__choice:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.step-preferences__choice[aria-checked="true"] {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.step-preferences__choice-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}

.step-preferences__choice-title {
    font-size: var(--text-sm);
    font-weight: 600;
}

.step-preferences__choice-detail {
    font-size: var(--text-xs);
    line-height: 1.5;
    color: var(--text-muted);
}

.step-preferences__badge {
    flex: none;
    padding: 1px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.step-preferences__badge.is-accent {
    background: color-mix(in srgb, var(--accent-main) 16%, transparent);
    color: var(--accent-main);
}

.step-preferences__note {
    min-height: 2.8em;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
}

/* 线稿：纸色底、墨色线，只用文字色的不同透明度，亮暗主题自动跟着换。 */
.step-preferences__sketch {
    position: relative;
    display: flex;
    gap: 4px;
    height: 84px;
    padding: 6px;
    overflow: hidden;
    border-radius: 6px;
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent);
    font-size: 9px;
    line-height: 1.2;
    color: var(--text-muted);
}

.step-preferences__sketch--mode.is-scene {
    flex-direction: column;
}

.step-preferences__sketch b {
    display: block;
    margin-bottom: 3px;
    overflow: hidden;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-main);
}

.step-preferences__sketch u {
    display: block;
    height: 3px;
    margin-bottom: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 22%, transparent);
    text-decoration: none;
}

.step-preferences__sketch u.is-short {
    width: 60%;
}

.sketch-tabs {
    display: flex;
    gap: 4px;
}

.sketch-tabs i {
    padding: 1px 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    font-style: normal;
}

.sketch-tabs i.is-on {
    background: var(--accent-main);
    color: var(--text-inverse);
}

.sketch-page {
    flex: 1;
    min-width: 0;
    padding: 5px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 10%, transparent);
}

.sketch-tree {
    flex: 0 0 22%;
    min-width: 0;
}

.sketch-inspector {
    flex: 0 0 24%;
    min-width: 0;
    padding-left: 5px;
    border-left: 1px solid color-mix(in srgb, var(--text-main) 14%, transparent);
}

.sketch-pen {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 18px;
    height: 18px;
    color: var(--text-muted);
}

.sketch-pill {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 28px;
    height: 12px;
    border-radius: 999px;
    background: var(--accent-main);
}

.sketch-panel {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 46%;
    height: 56px;
    padding: 6px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--accent-main) 14%, var(--dialog-surface, transparent));
    box-shadow: 0 0 0 1.5px var(--accent-main);
}

@media (max-width: 480px) {
    .step-preferences__choices--three {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
