<script setup lang="ts">
import {ContextMenu, Tooltip, type ContextMenuCloseReason, type ContextMenuItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import type {RailContext} from "../host/nav.js";
import type {Appearance} from "../host/prefs.js";
import {isPlainClick, nowHref} from "../host/routes.js";

/** 左缘 52px 图标轨：上段是去处，下段只有系统状态与明暗。契约见同名 .md。 */
const props = withDefaults(defineProps<{
    activeContext: RailContext;
    /** null 是还没读到，不画角标。 */
    pending?: number | null;
    /** 在干活的代理数；null 是读不到 Orca，不画绿点也不写 0。 */
    working?: number | null;
    workCount?: number;
    liveCount?: number;
    appearance: Appearance;
    /** 跟随系统时换算出来的实际明暗。 */
    resolvedAppearance: "light" | "dark";
}>(), {
    pending: null,
    working: null,
    workCount: 0,
    liveCount: 0,
});

const emit = defineEmits<{
    "select-context": [context: RailContext, href: string | null];
    "toggle-appearance": [];
    "set-appearance": [value: Appearance];
}>();

type RailLink = {context: RailContext; href: string; icon: string; label: string; tip: string; badge: number; tone: "amber" | "soft"; pulse: boolean};

const homeLinks = computed<RailLink[]>(() => {
    const pending = props.pending ?? 0;
    const working = props.working ?? 0;
    return [
        {context: "home", href: "/", icon: "i-lucide-inbox", label: "首页与收件箱", tip: pending > 0 ? `首页与收件箱 · ${pending} 件等你` : "首页与收件箱", badge: pending, tone: "amber", pulse: false},
        {context: "now", href: nowHref(), icon: "i-lucide-radio", label: "此刻", tip: props.working === null ? "此刻 · 读不到 Orca" : working > 0 ? `此刻 · ${working} 个在动` : "此刻", badge: working, tone: "soft", pulse: working > 0},
    ];
});
const resourceLinks = computed<RailLink[]>(() => [
    {context: "artifacts", href: "/artifacts", icon: "i-lucide-layers", label: "产物与评审板", tip: "产物与评审板", badge: 0, tone: "soft", pulse: false},
    {context: "docs", href: "/docs", icon: "i-lucide-book-open", label: "文档", tip: "文档", badge: 0, tone: "soft", pulse: false},
    {context: "live", href: "/live/sessions", icon: "i-lucide-activity", label: "现场", tip: props.liveCount > 0 ? `现场 · ${props.liveCount} 项活跃` : "现场", badge: props.liveCount, tone: "soft", pulse: false},
]);

function follow(event: MouseEvent, link: RailLink): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("select-context", link.context, link.href);
}

// ---- 明暗：点击在亮暗间切，跟随系统收在右键菜单里（键盘用菜单键或 Shift+F10） ----
const nextAppearance = computed(() => (props.resolvedAppearance === "dark" ? "亮色" : "暗色"));
const themeButton = ref<HTMLButtonElement | null>(null);
const themeMenu = ref({open: false, x: 0, y: 0});
const themeItems = computed<ContextMenuItem[]>(() => ([["light", "亮色"], ["dark", "暗色"], ["system", "跟随系统"]] as const).map(([value, label]) => ({
    label,
    type: "radio",
    checked: props.appearance === value,
    action: () => emit("set-appearance", value),
})));
function openThemeMenu(): void {
    const box = themeButton.value?.getBoundingClientRect();
    if (box) themeMenu.value = {open: true, x: box.right + 6, y: box.top};
}
function onThemeMenuClose(reason: ContextMenuCloseReason): void {
    if (reason !== "outside") themeButton.value?.focus();
}
</script>

<template>
    <nav class="nbdev-icon-rail hidden lg:flex" aria-label="主导航轨">
        <div class="nbdev-rail-group">
            <template v-for="(links, index) in [homeLinks, resourceLinks]" :key="index">
                <Tooltip v-if="index === 1" side="right" :text="workCount > 0 ? `工作树 · ${workCount}` : '工作树'">
                    <button
                        type="button"
                        class="nbdev-rail-btn"
                        :data-active="activeContext === 'works'"
                        data-rail="works"
                        aria-label="工作树"
                        @click="emit('select-context', 'works', null)"
                    >
                        <span class="i-lucide-folder-git-2 size-[18px]" aria-hidden="true" />
                    </button>
                </Tooltip>
                <Tooltip v-for="link in links" :key="link.context" side="right" :text="link.tip">
                    <a
                        :href="link.href"
                        class="nbdev-rail-btn"
                        :data-active="activeContext === link.context"
                        :data-rail="link.context"
                        :aria-label="link.tip"
                        :aria-current="activeContext === link.context ? 'page' : undefined"
                        @click="follow($event, link)"
                    >
                        <span v-if="link.pulse" class="nbdev-rail-live-dot" aria-hidden="true" />
                        <span :class="link.icon" class="size-[18px]" aria-hidden="true" />
                        <span v-if="link.badge > 0" class="nbdev-rail-badge" :class="`nbdev-rail-badge--${link.tone}`" aria-hidden="true">{{ link.badge }}</span>
                    </a>
                </Tooltip>
            </template>
        </div>

        <div class="nbdev-rail-group">
            <slot name="status" />

            <Tooltip side="right" :text="`切到${nextAppearance}（右键选跟随系统）`" :disabled="themeMenu.open">
                <button
                    ref="themeButton"
                    type="button"
                    class="nbdev-rail-btn"
                    data-rail="theme"
                    aria-haspopup="menu"
                    :aria-label="`切到${nextAppearance}`"
                    @click="emit('toggle-appearance')"
                    @contextmenu.prevent="openThemeMenu"
                >
                    <span :class="resolvedAppearance === 'dark' ? 'i-lucide-moon' : 'i-lucide-sun'" class="size-[17px]" aria-hidden="true" />
                </button>
            </Tooltip>
            <ContextMenu v-model:open="themeMenu.open" :x="themeMenu.x" :y="themeMenu.y" :items="themeItems" :anchor="themeButton" @request-close="onThemeMenuClose" />
        </div>
    </nav>
</template>

<style scoped>
.nbdev-icon-rail {
    width: 52px;
    flex: 0 0 52px;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 4px 0 6px;
    z-index: 30;
    user-select: none;
}

.nbdev-rail-group {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 100%;
}

.nbdev-rail-btn {
    position: relative;
    width: 36px;
    height: 36px;
    border-radius: calc(var(--radius-button-md) + 1px);
    border: none;
    background: transparent;
    color: var(--text-muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    text-decoration: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.nbdev-rail-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.nbdev-rail-btn[data-active="true"] {
    background: var(--bg-panel);
    color: var(--accent-main);
    box-shadow: var(--nbdev-rail-active-shadow);
}

.nbdev-rail-live-dot {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--status-success);
    box-shadow: 0 0 0 2px var(--bg-main);
}
.nbdev-rail-btn[data-active="true"] .nbdev-rail-live-dot {
    box-shadow: 0 0 0 2px var(--bg-panel);
}
.nbdev-rail-live-dot::after {
    content: "";
    position: absolute;
    inset: -2px;
    border-radius: var(--radius-pill);
    border: 1.5px solid var(--status-success);
    opacity: 0;
    animation: nbdev-rail-pulse 2.6s var(--ease-loop, ease-out) infinite;
}
@keyframes nbdev-rail-pulse {
    0% {
        transform: scale(0.8);
        opacity: 0.65;
    }
    75% {
        transform: scale(1.9);
        opacity: 0;
    }
    100% {
        transform: scale(1.9);
        opacity: 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-rail-live-dot::after {
        animation: none;
    }
}

.nbdev-rail-badge {
    position: absolute;
    top: 3px;
    right: 2px;
    min-width: 15px;
    height: 15px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    font-size: 10px;
    font-weight: 600;
    line-height: 15px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
}
.nbdev-rail-badge--amber {
    background: var(--status-warning);
    color: var(--text-inverse);
}
.nbdev-rail-badge--soft {
    background: var(--bg-panel);
    color: var(--text-secondary);
    box-shadow: 0 0 0 1px var(--nbdev-island-border);
}
</style>
