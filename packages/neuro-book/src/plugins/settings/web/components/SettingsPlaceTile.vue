<script setup lang="ts">
/** 设置窗口左栏每一页前面的小色块（同名 .md）：固定的几页各有颜色与图形，别的分区用灰色块加它自己的图标。 */
import type {SettingsPlace} from "../../shared/contracts";

defineOptions({name: "SettingsPlaceTile"});

defineProps<{
    /** 固定的哪一页；分区自己占的一页为 null。 */
    place: SettingsPlace | null;
    /** 没有固定图形时画的图标类名。 */
    icon: string;
}>();

/** 高级的齿轮：八个齿的角度。 */
const TEETH = [0, 45, 90, 135, 180, 225, 270, 315];
</script>

<template>
    <span class="settings-place-tile" :data-place="place ?? 'other'" aria-hidden="true">
        <span v-if="place === null" :class="icon" class="settings-place-tile__icon"></span>
        <!-- 图形画在 24×24 里：a 实一层，m、b 依次浅一档，c 用色块自己的颜色挖空；as、cs 是同样两种颜色的线。 -->
        <svg v-else viewBox="0 0 24 24">
            <template v-if="place === 'appearance'"><circle class="b" cx="12" cy="12" r="6.8" /><path class="a" d="M12 5.2a6.8 6.8 0 0 1 0 13.6z" /></template>
            <g v-else-if="place === 'writing'" transform="rotate(42 12 12)">
                <rect class="b" x="9" y="3.4" width="6" height="3.5" rx=".9" />
                <path class="a" d="M8.7 7.9h6.6l1.5 4.3c.15.45.1.8-.15 1.2L12.5 20.2c-.25.35-.75.35-1 0l-4.15-6.8c-.25-.4-.3-.75-.15-1.2z" />
                <path class="cs" d="M12 19.4v-5.2" stroke-width="1" />
                <circle class="c" cx="12" cy="13" r="1.25" />
            </g>
            <template v-else-if="place === 'palette'">
                <path class="a" d="M12 5.1c-4 0-7.1 2.95-7.1 6.75 0 3.9 3.05 6.95 6.9 6.95 1.05 0 1.7-.75 1.7-1.65 0-.45-.15-.8-.4-1.15-.25-.3-.4-.65-.4-1.05 0-.9.7-1.6 1.65-1.6h1.75c1.7 0 3-1.3 3-3 0-3.05-3.15-5.25-7.1-5.25z" />
                <circle class="c" cx="8.1" cy="12.3" r="1.15" />
                <circle class="c" cx="10" cy="8.7" r="1.15" />
                <circle class="c" cx="14.1" cy="8.4" r="1.15" />
            </template>
            <template v-else-if="place === 'works'">
                <rect class="a" x="5.2" y="5.8" width="3.7" height="12.6" rx="1" />
                <rect class="b" x="9.7" y="5.8" width="3.7" height="12.6" rx="1" />
                <rect class="a" x="14.6" y="6" width="3.5" height="12.4" rx="1" transform="rotate(-13 16.35 12.2)" />
            </template>
            <template v-else-if="place === 'models'">
                <path class="a" d="M11.6 4.9a.9.9 0 0 1 .8 0l5.5 2.9c.35.2.35.7 0 .9l-5.5 2.9a.9.9 0 0 1-.8 0L6.1 8.7c-.35-.2-.35-.7 0-.9z" />
                <path class="m" d="M5.3 10.3c0-.35.4-.6.7-.4l5 2.65c.25.15.4.4.4.7v5.3c0 .4-.4.65-.75.45l-4.85-2.6a.95.95 0 0 1-.5-.85z" />
                <path class="b" d="M18.7 10.3c0-.35-.4-.6-.7-.4l-5 2.65c-.25.15-.4.4-.4.7v5.3c0 .4.4.65.75.45l4.85-2.6c.3-.15.5-.5.5-.85z" />
            </template>
            <template v-else-if="place === 'bots'">
                <rect class="b" x="3.7" y="11.4" width="1.7" height="4.4" rx=".85" />
                <rect class="b" x="18.6" y="11.4" width="1.7" height="4.4" rx=".85" />
                <path class="as" d="M12 8.4V6.2" stroke-width="1.5" />
                <circle class="a" cx="12" cy="5.6" r="1.55" />
                <rect class="a" x="6.2" y="8.3" width="11.6" height="10" rx="3.2" />
                <circle class="c" cx="9.7" cy="12.9" r="1.2" />
                <circle class="c" cx="14.3" cy="12.9" r="1.2" />
            </template>
            <template v-else-if="place === 'skills'">
                <path class="a" d="M10.3 5.4c.25 0 .42.17.47.42.75 3.75 1.85 4.85 5.6 5.6.25.05.42.22.42.47s-.17.42-.42.47c-3.75.75-4.85 1.85-5.6 5.6-.05.25-.22.42-.47.42s-.42-.17-.47-.42c-.75-3.75-1.85-4.85-5.6-5.6-.25-.05-.42-.22-.42-.47s.17-.42.42-.47c3.75-.75 4.85-1.85 5.6-5.6.05-.25.22-.42.47-.42z" />
                <path class="b" d="M17.2 4.2c.16 0 .27.1.3.27.35 1.6.8 2.06 2.4 2.4.17.04.28.15.28.3 0 .16-.1.27-.27.3-1.6.35-2.06.8-2.4 2.4-.04.17-.15.28-.3.28-.16 0-.27-.1-.3-.27-.35-1.6-.8-2.06-2.4-2.4-.17-.04-.28-.15-.28-.3 0-.16.1-.27.27-.3 1.6-.35 2.06-.8 2.4-2.4.04-.17.15-.28.3-.28z" />
            </template>
            <template v-else-if="place === 'external'">
                <rect class="a" x="4.8" y="6.2" width="14.4" height="11.6" rx="2.6" />
                <path class="cs" d="M8.1 10l2.3 2-2.3 2M12.3 14.4h3.4" stroke-width="1.35" stroke-linejoin="round" />
            </template>
            <template v-else-if="place === 'network'">
                <circle class="a" cx="12" cy="12" r="6.9" />
                <ellipse class="cs" cx="12" cy="12" rx="3" ry="7" stroke-width="1.15" />
                <path class="cs" d="M4.8 9.7h14.4M4.8 14.3h14.4" stroke-width="1.15" />
            </template>
            <template v-else-if="place === 'privacy'">
                <rect class="b" x="5.4" y="11.4" width="3.5" height="6.9" rx="1" />
                <rect class="a" x="10.25" y="5.7" width="3.5" height="12.6" rx="1" />
                <rect class="m" x="15.1" y="8.6" width="3.5" height="9.7" rx="1" />
            </template>
            <template v-else-if="place === 'plugins'">
                <rect class="a" x="5.3" y="8.4" width="10.4" height="10.2" rx="1.7" />
                <circle class="a" cx="10.5" cy="7.5" r="2.15" />
                <circle class="b" cx="17" cy="13.5" r="2.15" />
                <rect class="a" x="14" y="12.6" width="1.7" height="1.8" />
            </template>
            <template v-else-if="place === 'about'">
                <rect class="a" x="5.6" y="4.8" width="12.8" height="14.4" rx="2.2" />
                <path class="c" d="M13.2 4.8h2.8v6.1l-1.4-1.05-1.4 1.05z" />
                <rect class="c" x="8.2" y="13.8" width="5.2" height="1.35" rx=".67" />
            </template>
            <template v-else>
                <rect v-for="angle in TEETH" :key="angle" class="a" x="10.75" y="4.5" width="2.5" height="4" rx=".75" :transform="`rotate(${angle} 12 12)`" />
                <circle class="a" cx="12" cy="12" r="5.3" />
                <circle class="c" cx="12" cy="12" r="2.05" />
            </template>
        </svg>
    </span>
</template>

<style scoped>
/* 颜色在 `src/web/styles.css`（`--settings-tile-*`）：每一页一个，明暗各一份。 */
.settings-place-tile {
    --settings-tile: var(--settings-tile-other);

    display: grid;
    width: 24px;
    height: 24px;
    flex: none;
    place-items: center;
    /* 嵌在 12px 圆角的一行里、离边 6 到 8px：同心推出来只剩 4 到 6，色块自成一体，取 7。 */
    border-radius: 7px;
    background: linear-gradient(color-mix(in srgb, var(--settings-tile-glyph) 17%, var(--settings-tile)), var(--settings-tile));
    box-shadow: inset 0 0.5px 0 color-mix(in srgb, var(--settings-tile-glyph) 38%, transparent), 0 0.5px 1.5px color-mix(in srgb, var(--shadow-color) 38%, transparent);
    color: var(--settings-tile-glyph);
}

.settings-place-tile[data-place="appearance"] { --settings-tile: var(--settings-tile-appearance); }
.settings-place-tile[data-place="writing"] { --settings-tile: var(--settings-tile-writing); }
.settings-place-tile[data-place="palette"] { --settings-tile: var(--settings-tile-palette); }
.settings-place-tile[data-place="works"] { --settings-tile: var(--settings-tile-works); }
.settings-place-tile[data-place="models"] { --settings-tile: var(--settings-tile-models); }
.settings-place-tile[data-place="bots"] { --settings-tile: var(--settings-tile-bots); }
.settings-place-tile[data-place="skills"] { --settings-tile: var(--settings-tile-skills); }
.settings-place-tile[data-place="external"] { --settings-tile: var(--settings-tile-external); }
.settings-place-tile[data-place="network"] { --settings-tile: var(--settings-tile-network); }
.settings-place-tile[data-place="privacy"] { --settings-tile: var(--settings-tile-privacy); }
.settings-place-tile[data-place="plugins"] { --settings-tile: var(--settings-tile-plugins); }
.settings-place-tile[data-place="about"] { --settings-tile: var(--settings-tile-about); }
.settings-place-tile[data-place="advanced"] { --settings-tile: var(--settings-tile-other); }

.settings-place-tile svg {
    display: block;
    width: 24px;
    height: 24px;
}

.settings-place-tile__icon {
    width: 15px;
    height: 15px;
}

.a { fill: currentColor; }
.m { fill: currentColor; opacity: 0.78; }
.b { fill: currentColor; opacity: 0.56; }
.c { fill: var(--settings-tile); }

.as,
.cs {
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
}

.cs { stroke: var(--settings-tile); }
</style>
