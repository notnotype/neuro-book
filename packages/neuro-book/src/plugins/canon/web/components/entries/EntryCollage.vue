<script setup lang="ts">
/**
 * 图鉴墙入口左边的 2×2 小拼贴（`EntriesPanel.md`）：人物、地点、物品、概念各一枚色纸，微微斜着叠放，指过来转正。
 * 是图案不是数据；四枚各用自己分类的色相，换主题时跟着换。
 */
</script>

<template>
    <span class="entry-collage" aria-hidden="true">
        <svg class="entry-collage__art entry-collage__art--person" viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice">
            <rect class="entry-collage__ground" width="120" height="90" />
            <path class="entry-collage__pale" d="M40 40Q43 17 60 17t20 23q4 26 3 42H37q-1-16 3-42z" />
            <path class="entry-collage__ink" d="M30 92q4-24 30-24t30 24z" />
            <ellipse class="entry-collage__skin" cx="60" cy="45" rx="12" ry="15" />
            <path class="entry-collage__pale" d="M46 45q0-20 14-20t14 20q-4-9-10-12-8 7-18 12z" />
        </svg>
        <svg class="entry-collage__art entry-collage__art--place" viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice">
            <rect class="entry-collage__ground" width="120" height="90" />
            <circle class="entry-collage__ink" cx="60" cy="45" r="28" />
            <path class="entry-collage__pale" d="M36 34q14-14 22-4t-4 14-16 8zM62 52q14-8 20 0-4 14-16 18-8-8-4-18z" />
            <ellipse class="entry-collage__line" cx="60" cy="45" rx="42" ry="9" transform="rotate(-14 60 45)" />
        </svg>
        <svg class="entry-collage__art entry-collage__art--item" viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice">
            <rect class="entry-collage__ground" width="120" height="90" />
            <circle class="entry-collage__skin" cx="60" cy="30" r="13" />
            <path class="entry-collage__ink" d="M46 44h28l5 30H41z" />
            <path class="entry-collage__limb" d="M46 48L28 62m46-14l18 14" />
        </svg>
        <svg class="entry-collage__art entry-collage__art--idea" viewBox="0 0 120 90" preserveAspectRatio="xMidYMid slice">
            <rect class="entry-collage__ground" width="120" height="90" />
            <circle class="entry-collage__ink" cx="55" cy="45" r="30" opacity="0.2" />
            <circle class="entry-collage__ink" cx="60" cy="45" r="21" opacity="0.44" />
            <circle class="entry-collage__ink" cx="65" cy="45" r="12" opacity="0.68" />
        </svg>
    </span>
</template>

<style scoped>
.entry-collage {
    display: grid;
    width: 60px;
    height: 46px;
    flex: none;
    gap: 3px;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
}

.entry-collage__art {
    --collage-tone: var(--side-tone-plain);
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    border-radius: 4px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.entry-collage__art--person {
    --collage-tone: var(--side-tone-person);
    transform: rotate(-2.5deg);
}

.entry-collage__art--place {
    --collage-tone: var(--side-tone-place);
    transform: rotate(2deg) translateY(1px);
}

.entry-collage__art--item {
    --collage-tone: var(--side-tone-item);
    transform: rotate(1.5deg);
}

.entry-collage__art--idea {
    --collage-tone: var(--side-tone-idea);
    transform: rotate(-2deg);
}

.entry-collage__ground {
    fill: color-mix(in srgb, var(--collage-tone) 34%, var(--bg-panel));
}

.entry-collage__ink {
    fill: color-mix(in srgb, var(--collage-tone) 82%, var(--bg-panel));
}

.entry-collage__pale {
    fill: color-mix(in srgb, var(--collage-tone) 14%, var(--bg-panel));
}

.entry-collage__skin {
    fill: color-mix(in srgb, var(--status-warning) 14%, var(--bg-panel));
}

.entry-collage__line {
    fill: none;
    stroke: color-mix(in srgb, var(--side-tone-item) 80%, var(--bg-panel));
    stroke-width: 3;
}

.entry-collage__limb {
    fill: none;
    stroke: color-mix(in srgb, var(--status-warning) 14%, var(--bg-panel));
    stroke-linecap: round;
    stroke-width: 6;
}

:where([data-collage-scope]):is(:hover, :focus-visible) .entry-collage__art {
    transform: none;
}

@media (prefers-reduced-motion: reduce) {
    .entry-collage__art {
        transform: none;
    }
}
</style>
