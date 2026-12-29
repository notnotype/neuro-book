<script setup lang="ts">
import {Tooltip} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {RailContext} from "../host/nav.js";
import type {Appearance} from "../host/prefs.js";
import {isPlainClick} from "../host/routes.js";

/**
 * S01 宣纸浮岛双层壳左缘 52px 常驻轻透图标轨（纯零件，耦合度 0）。契约见同名 .md。
 */
const props = withDefaults(defineProps<{
    activeContext: RailContext;
    inboxCount?: number;
    runningSwarmCount?: number;
    swarmPendingCount?: number;
    swarmTotalCount?: number;
    workCount?: number;
    liveCount?: number;
    writable: {ok: boolean; code: string | null; message?: string | null} | null;
    appearance: Appearance;
    appearanceLabel: string;
}>(), {
    inboxCount: 0,
    runningSwarmCount: 0,
    swarmPendingCount: 0,
    swarmTotalCount: 0,
    workCount: 0,
    liveCount: 0,
});

const emit = defineEmits<{
    "select-context": [context: RailContext, href: string | null];
    navigate: [href: string];
    "open-search": [];
    "cycle-appearance": [];
}>();

const canCreate = computed(() => props.writable?.ok === true);
const createTip = computed(() => {
    if (canCreate.value) return "新建 Work 或 Task";
    if (!props.writable) return "正在检查主工作区可写状态";
    return `主工作区当前只读（${props.writable.code ?? "不可写"}）`;
});

const swarmTip = computed(() => {
    const parts = ["蜂群中枢"];
    if (props.runningSwarmCount > 0) parts.push(`${props.runningSwarmCount} 个运行中`);
    if (props.swarmPendingCount > 0) parts.push(`${props.swarmPendingCount} 项待拍板`);
    else if (props.swarmTotalCount > 0) parts.push(`共 ${props.swarmTotalCount} 个蜂群`);
    return parts.join(" · ");
});

const homeTip = computed(() =>
    props.inboxCount > 0 ? `首页与收件箱 · ${props.inboxCount} 项待拍板` : "首页与收件箱",
);

const worksTip = computed(() =>
    props.workCount > 0 ? `工作树 (${props.workCount}) · 含蜂群置顶` : "工作树 · 含蜂群置顶",
);

const liveTip = computed(() =>
    props.liveCount > 0 ? `实时现场 · ${props.liveCount} 项活跃` : "实时现场（会话 / 在跑 / checkout / GitHub）",
);

const appearanceIcon = computed(() =>
    props.appearance === "dark"
        ? "i-lucide-moon"
        : props.appearance === "light"
            ? "i-lucide-sun"
            : "i-lucide-sun-moon",
);

function onBrandClick(event: MouseEvent): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", "/");
}

function onContextLinkClick(event: MouseEvent, context: RailContext, href: string): void {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("select-context", context, href);
}

function onNewClick(event: MouseEvent): void {
    if (!canCreate.value) {
        event.preventDefault();
        return;
    }
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", "/new");
}
</script>

<template>
    <nav class="nbdev-icon-rail hidden lg:flex" aria-label="主导航轨">
        <div class="nbdev-rail-group">
            <Tooltip side="right" text="nbdev 开发者工作台 · 回首页">
                <a
                    href="/"
                    class="nbdev-rail-brand"
                    aria-label="回到首页"
                    data-rail-brand="true"
                    @click="onBrandClick"
                >
                    <span class="i-lucide-book-open-check size-[18px]" aria-hidden="true" />
                </a>
            </Tooltip>

            <Tooltip side="right" :text="homeTip">
                <a
                    href="/"
                    class="nbdev-rail-btn"
                    :data-active="activeContext === 'home'"
                    data-rail="home"
                    aria-label="首页与收件箱"
                    :aria-current="activeContext === 'home' ? 'page' : undefined"
                    @click="onContextLinkClick($event, 'home', '/')"
                >
                    <span class="i-lucide-inbox size-[18px]" aria-hidden="true" />
                    <span
                        v-if="inboxCount > 0"
                        class="nbdev-rail-badge"
                        :class="inboxCount > 0 ? 'nbdev-rail-badge--amber' : 'nbdev-rail-badge--soft'"
                        aria-hidden="true"
                    >{{ inboxCount }}</span>
                </a>
            </Tooltip>

            <Tooltip side="right" :text="swarmTip">
                <a
                    href="/swarms"
                    class="nbdev-rail-btn"
                    :data-active="activeContext === 'swarms'"
                    data-rail="swarms"
                    aria-label="蜂群中枢"
                    :aria-current="activeContext === 'swarms' ? 'page' : undefined"
                    @click="onContextLinkClick($event, 'swarms', '/swarms')"
                >
                    <span v-if="runningSwarmCount > 0" class="nbdev-rail-live-dot" aria-hidden="true" />
                    <span class="i-lucide-network size-[18px]" aria-hidden="true" />
                    <span
                        v-if="swarmPendingCount > 0"
                        class="nbdev-rail-badge nbdev-rail-badge--amber"
                        aria-hidden="true"
                    >{{ swarmPendingCount }}</span>
                    <span
                        v-else-if="swarmTotalCount > 0"
                        class="nbdev-rail-badge nbdev-rail-badge--soft"
                        aria-hidden="true"
                    >{{ swarmTotalCount }}</span>
                </a>
            </Tooltip>

            <Tooltip side="right" :text="worksTip">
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

            <Tooltip side="right" text="产物与评审板">
                <a
                    href="/artifacts"
                    class="nbdev-rail-btn"
                    :data-active="activeContext === 'artifacts'"
                    data-rail="artifacts"
                    aria-label="产物与评审板"
                    :aria-current="activeContext === 'artifacts' ? 'page' : undefined"
                    @click="onContextLinkClick($event, 'artifacts', '/artifacts')"
                >
                    <span class="i-lucide-layers size-[18px]" aria-hidden="true" />
                </a>
            </Tooltip>

            <Tooltip side="right" text="规范与架构文档">
                <a
                    href="/docs"
                    class="nbdev-rail-btn"
                    :data-active="activeContext === 'docs'"
                    data-rail="docs"
                    aria-label="文档"
                    :aria-current="activeContext === 'docs' ? 'page' : undefined"
                    @click="onContextLinkClick($event, 'docs', '/docs')"
                >
                    <span class="i-lucide-book-open size-[18px]" aria-hidden="true" />
                </a>
            </Tooltip>

            <Tooltip side="right" :text="liveTip">
                <a
                    href="/live/sessions"
                    class="nbdev-rail-btn"
                    :data-active="activeContext === 'live'"
                    data-rail="live"
                    aria-label="现场"
                    :aria-current="activeContext === 'live' ? 'page' : undefined"
                    @click="onContextLinkClick($event, 'live', '/live/sessions')"
                >
                    <span class="i-lucide-activity size-[18px]" aria-hidden="true" />
                    <span
                        v-if="liveCount > 0"
                        class="nbdev-rail-badge nbdev-rail-badge--soft"
                        aria-hidden="true"
                    >{{ liveCount }}</span>
                </a>
            </Tooltip>
        </div>

        <div class="nbdev-rail-group">
            <div class="nbdev-rail-divider" aria-hidden="true" />

            <Tooltip side="right" :text="createTip">
                <a
                    :href="canCreate ? '/new' : undefined"
                    role="link"
                    :aria-disabled="!canCreate || undefined"
                    :tabindex="canCreate ? 0 : -1"
                    class="nbdev-rail-btn"
                    :class="!canCreate ? 'opacity-45 cursor-not-allowed' : ''"
                    data-rail="new"
                    :aria-label="createTip"
                    @click="onNewClick"
                >
                    <span class="i-lucide-plus size-[18px]" aria-hidden="true" />
                </a>
            </Tooltip>

            <Tooltip side="right" text="全局搜索与直达 (⌘K / /)">
                <button
                    type="button"
                    class="nbdev-rail-btn"
                    data-rail="search"
                    aria-label="全局搜索"
                    @click="emit('open-search')"
                >
                    <span class="i-lucide-search size-[17px]" aria-hidden="true" />
                </button>
            </Tooltip>

            <slot name="status" />

            <Tooltip side="right" :text="appearanceLabel">
                <button
                    type="button"
                    class="nbdev-rail-btn"
                    data-rail="theme"
                    :aria-label="appearanceLabel"
                    @click="emit('cycle-appearance')"
                >
                    <span :class="appearanceIcon" class="size-[17px]" aria-hidden="true" />
                </button>
            </Tooltip>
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

.nbdev-rail-brand {
    width: 34px;
    height: 34px;
    border-radius: calc(var(--radius-button-md) + 1px);
    display: grid;
    place-items: center;
    margin-bottom: 8px;
    background: var(--bg-panel);
    color: var(--accent-main);
    border: var(--border-w, 1px) solid var(--nbdev-island-border);
    box-shadow: var(--nbdev-rail-active-shadow);
    text-decoration: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.nbdev-rail-brand:hover {
    background: var(--bg-subtle);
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

.nbdev-rail-divider {
    width: 20px;
    height: 1px;
    background: var(--divider);
    margin: 4px 0;
}

.nbdev-rail-live-dot {
    position: absolute;
    top: 5px;
    left: 5px;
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
