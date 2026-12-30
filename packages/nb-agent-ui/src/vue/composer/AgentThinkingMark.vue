<script setup lang="ts">
/** 思考档的小标记：滑杆上那颗四芒主星缩成一枚图标，随档位长大、添光（同名 .md）。只是画，不可点，不自己写字。 */
import {computed} from "vue";

import type {ComposerThinkingStyle} from "../../types";

defineOptions({name: "AgentThinkingMark"});

const props = withDefaults(defineProps<{
    /** 内核的档名；认不出的按中档画。 */
    level: string;
    /** 跟随来的档，不是用户选的：滑杆上主星这时是墨色，这里一样。 */
    inherited?: boolean;
    skyStyle?: ComposerThinkingStyle;
    size?: number;
}>(), {inherited: false, skyStyle: "armillary", size: 14});

/** 与滑杆同一张级别表（`sky/armillary.ts` 的 `STAGE`）：画面由档名决定，不由第几格决定。 */
const STAGE: Readonly<Record<string, number>> = {off: 0, minimal: 0.6, low: 1, medium: 2, high: 3, xhigh: 4, max: 5};
const stage = computed(() => STAGE[props.level] ?? 2);

/** 主星的半径：滑杆上是 4.6 到 8.7，这里收进 16 的画框，最小的一档也要看得出是四芒星。 */
const RADII = [0, 5, 5.7, 6, 6.2, 6.6] as const;

/** 四芒星：四个尖在轴上，腰收到 `waist`，与画布里的 `star4` 同一个形状。 */
function star(x: number, y: number, radius: number, waist = 0.2): string {
    const w = radius * waist;
    return `M${x} ${y - radius}L${x + w} ${y - w}L${x + radius} ${y}L${x + w} ${y + w}L${x} ${y + radius}L${x - w} ${y + w}L${x - radius} ${y}L${x - w} ${y - w}Z`;
}
const main = computed(() => (stage.value === 0 ? null : stage.value < 1 ? star(8, 8, 3, 0.26) : star(8, 8, RADII[stage.value as 1 | 2 | 3 | 4 | 5], 0.22)));
/** 中档起右上有一点微光，高档换成伴星，再高左下添一颗，最高档再添斜芒：档位高低在 14px 里也分得出来，不只靠颜色。 */
const companions = computed(() => [
    ...(stage.value >= 3 ? [star(13.4, 3, 2.2, 0.26)] : []),
    ...(stage.value >= 4 ? [star(2.9, 12.9, 1.9, 0.26)] : []),
]);
</script>

<template>
    <svg
        class="acv-thinking-mark"
        :class="[`is-${props.skyStyle}`, {'is-inherited': props.inherited, 'is-hot': stage >= 3}]"
        viewBox="0 0 16 16"
        :width="props.size"
        :height="props.size"
        aria-hidden="true"
        :data-thinking-mark="props.level"
    >
        <!-- 关与极低：滑杆上正对着人的那一圈环还在；低档起在这个尺寸里只留星，套着环会看成加号。 -->
        <circle v-if="stage < 1" class="acv-thinking-mark__ring" cx="8" cy="8" r="5.6" />
        <circle v-if="stage === 0" class="acv-thinking-mark__core" cx="8" cy="8" r="1.3" />
        <path v-if="stage === 5" class="acv-thinking-mark__ray" d="M4.6 4.6L11.4 11.4M11.4 4.6L4.6 11.4" />
        <path v-if="main !== null" class="acv-thinking-mark__core" :d="main" />
        <circle v-if="stage === 2" class="acv-thinking-mark__companion" cx="13" cy="3.2" r="1.1" />
        <path v-for="shape in companions" :key="shape" class="acv-thinking-mark__companion" :d="shape" />
        <circle v-if="stage >= 3" class="acv-thinking-mark__pip" cx="8" cy="8" r="0.9" />
    </svg>
</template>

<style scoped>
/* 颜色全取滑杆的那组 --sky-*：自己选的是金，跟随来的是墨，高档起烧成赤星（暗色是白热）。 */
.acv-thinking-mark {
    --mark-core: var(--sky-armillary-gold);
    --mark-light: var(--sky-armillary-hot);

    flex: none;
    overflow: visible;
}

.acv-thinking-mark.is-inherited {
    --mark-core: color-mix(in srgb, var(--sky-armillary-ink) 62%, transparent);
}

.acv-thinking-mark.is-hot {
    --mark-core: var(--sky-armillary-core);
}

.acv-thinking-mark.is-eclipse {
    --mark-core: var(--sky-eclipse-gold);
    --mark-light: var(--sky-eclipse-glint);
}

.acv-thinking-mark.is-eclipse.is-inherited {
    --mark-core: var(--sky-eclipse-idle);
}

.acv-thinking-mark.is-eclipse.is-hot {
    --mark-core: var(--sky-eclipse-own);
}

.acv-thinking-mark__core {
    fill: var(--mark-core);
}

.acv-thinking-mark__ring {
    fill: none;
    stroke: var(--mark-core);
    stroke-width: 1;
    opacity: 0.55;
}

.acv-thinking-mark__ray {
    fill: none;
    stroke: var(--mark-light);
    stroke-linecap: round;
    stroke-width: 1;
}

.acv-thinking-mark__companion {
    fill: var(--mark-light);
}

.acv-thinking-mark__pip {
    fill: var(--sky-armillary-pip);
}
</style>
