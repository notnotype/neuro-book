<script setup lang="ts">
/** 第一步：主题、明暗与界面语言（同名 .md）；点选即写，主题卡片的预览按当前明暗取。 */
import {computed, nextTick, onMounted, ref, useId, watch} from "vue";

import {Button, ChoiceGroup, Collapsible} from "@notnotype/nb-ui/components";

import type {OnboardingChange, OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";
import {FEATURED_THEME_COUNT} from "../theme-thumbnails";

type Appearance = "light" | "dark" | "system";

const props = defineProps<{view: Omit<OnboardingView, "message">}>();
const emit = defineEmits<{(event: "change", change: OnboardingChange): void}>();

const text = useOnboardingText();
const APPEARANCES: ReadonlyArray<Appearance> = ["light", "dark", "system"];

/** 宿主交来的次序就是主推在前（theme-thumbnails.ts）；某个主推的主题没装时，后面的补上来。 */
const featured = computed(() => props.view.themes.slice(0, FEATURED_THEME_COUNT));
const others = computed(() => props.view.themes.slice(FEATURED_THEME_COUNT));

/**
 * “更多主题”开着没有。选中的在里面时一直开着、收起的按钮也不给：收起会把选中的那张藏掉。这时把 `expanded` 也置真，之后改选
 * 主推的一张，这一块留在原处，不在用户移动选中项时突然收起。
 */
const selectedInOthers = computed(() => others.value.some((item) => item.id === props.view.theme));
const expanded = ref(selectedInOthers.value);
watch(selectedInOthers, (inside) => {
    if (inside) expanded.value = true;
});
const othersId = useId();

/** 窄屏上展开后比框高：打开时选中的在下面，把它滚进来。 */
const themesRoot = ref<HTMLElement | null>(null);
onMounted(() => {
    if (selectedInOthers.value) themesRoot.value?.querySelector("[aria-checked='true']")?.scrollIntoView({block: "nearest"});
});

const groups = computed(() => [{key: "featured", themes: featured.value}, {key: "others", themes: others.value}] as const);
const shownIds = computed(() => (expanded.value ? props.view.themes : featured.value).map((item) => item.id));
/** Tab 停在选中的那张；选中的不在列表里（用户自建的主题）时停在第一张。 */
const tabStop = computed(() => (shownIds.value.includes(props.view.theme) ? props.view.theme : shownIds.value[0]));

const chooseTheme = (id: string): void => emit("change", {key: "theme", value: id});

/**
 * 卡片组的键盘（ui-development-spec 的复合选择控件）：方向键在画出来的卡片之间移动并选中，两块卡片连成一圈，Home、End 到头尾。
 * 选中经 `change` 交宿主，焦点在下一拍挪到新卡片上。
 */
const onCardKeydown = (event: KeyboardEvent): void => {
    const ids = shownIds.value;
    const index = Math.max(0, ids.indexOf(props.view.theme));
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % ids.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index - 1 + ids.length) % ids.length
            : event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const group = event.currentTarget as HTMLElement | null;
    chooseTheme(ids[next]!);
    void nextTick(() => group?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus());
};
</script>

<template>
    <div class="step-appearance" data-step-panel="appearance">
        <h2 class="step-appearance__title">{{ text("appearance.heading") }}</h2>
        <div class="step-appearance__themes">
            <div ref="themesRoot" role="radiogroup" :aria-label="text('appearance.theme')" @keydown="onCardKeydown">
                <component
                    :is="group.key === 'others' ? Collapsible : 'div'"
                    v-for="group in groups"
                    :id="group.key === 'others' ? othersId : undefined"
                    :key="group.key"
                    v-bind="group.key === 'others' ? {open: expanded} : {}"
                >
                    <div class="step-appearance__grid" :class="`is-${group.key}`">
                        <button
                            v-for="item in group.themes"
                            :key="item.id"
                            type="button"
                            role="radio"
                            class="step-appearance__card nb-ui-focus-ring-offset"
                            :aria-checked="item.id === view.theme"
                            :tabindex="item.id === tabStop ? 0 : -1"
                            :data-theme-card="item.id"
                            @click="chooseTheme(item.id)"
                        >
                            <span class="step-appearance__thumb">
                                <!-- 亮、暗两张叠着，换明暗只变上面那张的透明度：现取另一张会先空一下。 -->
                                <template v-if="item.thumbnails !== null">
                                    <img :src="item.thumbnails.light" alt="" data-theme-preview="light" />
                                    <img :src="item.thumbnails.dark" alt="" class="step-appearance__dark" :style="{opacity: view.dark ? 1 : 0}" data-theme-preview="dark" />
                                </template>
                                <span v-else class="step-appearance__no-preview i-lucide-palette" aria-hidden="true" />
                            </span>
                            <span class="step-appearance__caption">
                                <span class="step-appearance__name">{{ item.name }}</span>
                                <span class="step-appearance__check i-lucide-check" aria-hidden="true" />
                            </span>
                        </button>
                    </div>
                </component>
            </div>
            <!-- 不给收起时位置留着：选中项进出“更多主题”，下面一行不跳。 -->
            <Button
                v-if="others.length > 0"
                :style="{visibility: selectedInOthers ? 'hidden' : undefined}"
                variant="ghost"
                size="sm"
                :aria-expanded="expanded"
                :aria-controls="othersId"
                data-more-themes
                @click="expanded = !expanded"
            >
                {{ text(expanded ? "appearance.fewerThemes" : "appearance.moreThemes") }}
                <span class="step-appearance__chevron i-lucide-chevron-down" :class="{'is-open': expanded}" aria-hidden="true" />
            </Button>
        </div>
        <div class="step-appearance__controls">
            <div class="step-appearance__control">
                <span class="step-appearance__label" aria-hidden="true">{{ text("appearance.scheme") }}</span>
                <ChoiceGroup
                    :model-value="view.appearance"
                    :options="APPEARANCES.map((item) => ({value: item, label: text(`appearance.schemes.${item}`)}))"
                    size="sm"
                    :aria-label="text('appearance.scheme')"
                    data-first-run-scheme
                    @update:model-value="(value) => emit('change', {key: 'appearance', value: value as Appearance})"
                />
            </div>
            <div class="step-appearance__control">
                <span class="step-appearance__label" aria-hidden="true">{{ text("appearance.locale") }}</span>
                <ChoiceGroup
                    :model-value="view.locale"
                    :options="view.locales.map((item) => ({value: item.value, label: item.label}))"
                    size="sm"
                    :aria-label="text('appearance.locale')"
                    data-first-run-locale
                    @update:model-value="(value) => emit('change', {key: 'locale', value: String(value)})"
                />
            </div>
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
}

.step-appearance__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

.step-appearance__themes {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
}

.step-appearance__themes > [role="radiogroup"] {
    width: 100%;
}

.step-appearance__grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-3);
}

/* 两块卡片之间的间隔写在里面：收起时跟着高度一起收走。 */
.step-appearance__grid.is-others {
    padding-top: var(--space-3);
}

.step-appearance__card {
    --card-pad: 6px;

    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: var(--card-pad);
    border: 1px solid transparent;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-main);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.step-appearance__card:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.step-appearance__card[aria-checked="true"] {
    border-color: color-mix(in srgb, var(--accent-main) 55%, transparent);
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

/* 圆角与卡片同心。 */
.step-appearance__thumb {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    border-radius: max(2px, calc(var(--radius-panel) - var(--card-pad) - 1px));
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.step-appearance__thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top left;
}

/* 预览常与窗口同色：压一圈细线，边界不靠图自己的颜色。 */
.step-appearance__thumb::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent);
    content: "";
}

.step-appearance__dark {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.step-appearance__no-preview {
    width: 24px;
    height: 24px;
    color: var(--text-muted);
}

/* 勾的格子一直留着，选中时名字不挪位。 */
.step-appearance__caption {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 16px;
    align-items: center;
    gap: var(--space-1);
    padding: 0 4px 2px 6px;
    line-height: 20px;
    text-align: left;
}

.step-appearance__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.step-appearance__card[aria-checked="true"] .step-appearance__name {
    font-weight: 600;
}

.step-appearance__check {
    width: 16px;
    height: 16px;
    color: var(--accent-main);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.step-appearance__card[aria-checked="true"] .step-appearance__check {
    opacity: 1;
}

.step-appearance__chevron {
    width: 14px;
    height: 14px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.step-appearance__chevron.is-open {
    transform: rotate(180deg);
}

.step-appearance__controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-5);
    width: 100%;
}

.step-appearance__control {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.step-appearance__label {
    flex: none;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

@container (max-width: 640px) {
    .step-appearance {
        gap: var(--space-3);
    }

    .step-appearance__grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .step-appearance__controls {
        justify-content: center;
    }

    /* 英文的三项要占满一行；选项自己说得清，读屏名在控件上。 */
    .step-appearance__label {
        display: none;
    }
}
</style>
