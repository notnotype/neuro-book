<script setup lang="ts">
import {computed} from "vue";
import {isPlainClick, nowHref} from "../host/routes.js";
import type {SwarmActiveAgentCard} from "../host/swarm-graph.js";

/**
 * 顶部「此刻在动 N 席」实时直达条（纯零件，耦合度 0）。
 * 0 席在动且无其他项目在动时自动收隐不占位；点击任一活跃卡平滑居中画布对应节点并展开右侧 L2 实况监视窗。
 * 行为与状态合同见并列同名 SwarmActiveStrip.md。
 */
const props = withDefaults(defineProps<{
    agents: readonly SwarmActiveAgentCard[];
    selectedId?: string | null;
    orcaOnline?: boolean;
    otherActiveCount?: number;
}>(), {
    selectedId: null,
    orcaOnline: true,
    otherActiveCount: 0,
});

const emit = defineEmits<{
    select: [nodeId: string];
    navigate: [href: string];
}>();

const visible = computed(() =>
    props.orcaOnline && (props.agents.length > 0 || props.otherActiveCount > 0),
);

function onClickOtherLink(event: MouseEvent): void {
    const href = nowHref();
    if (!isPlainClick(event)) return;
    event.preventDefault();
    emit("navigate", href);
}
</script>

<template>
    <section
        v-if="visible"
        class="active-strip"
        aria-label="此刻在动代理直达条"
        data-testid="swarm-active-strip"
    >
        <div class="active-strip__lead tabular">
            <span class="active-dot-wrap" aria-hidden="true">
                <span v-if="agents.length > 0" class="active-dot-halo" />
                <span
                    class="active-dot"
                    :class="agents.length > 0 ? 'active-dot--running' : 'active-dot--idle'"
                />
            </span>
            <span v-if="agents.length > 0" class="active-strip__count" data-testid="swarm-active-strip-count">
                此刻在动 {{ agents.length }} 席
            </span>
            <span v-else class="active-strip__count active-strip__count--muted" data-testid="swarm-active-strip-count">
                本项目此刻 0 席在动
            </span>
        </div>

        <div v-if="agents.length > 0" class="active-strip__cards" data-testid="swarm-active-strip-cards">
            <button
                v-for="ag in agents"
                :key="ag.nodeId"
                type="button"
                class="active-card nb-ui-focus-ring"
                :data-tone="ag.tone"
                :aria-pressed="selectedId === ag.nodeId"
                :data-active-strip-node="ag.nodeId"
                :title="`${ag.title}（${ag.runnerLabel}）· ${ag.actionText}`"
                @click="emit('select', ag.nodeId)"
            >
                <span class="active-card__top">
                    <span class="active-dot-wrap" aria-hidden="true">
                        <span v-if="ag.tone === 'running'" class="active-dot-halo" />
                        <span class="active-dot" :class="`active-dot--${ag.tone}`" />
                    </span>
                    <span class="active-card__title">{{ ag.title }}</span>
                    <span class="active-card__runner" data-testid="active-card-runner">{{ ag.runnerLabel }}</span>
                    <span class="active-card__elapsed tabular">{{ ag.elapsedText }}</span>
                </span>
                <span class="active-card__sub">
                    <span class="active-card__action">{{ ag.actionText }}</span>
                    <span v-if="ag.worktreeLabel" class="active-card__wt font-mono">{{ ag.worktreeLabel }}</span>
                </span>
            </button>
        </div>

        <a
            v-if="otherActiveCount > 0"
            :href="nowHref()"
            class="active-strip__other tabular nb-ui-focus-ring"
            data-testid="swarm-active-strip-other"
            @click="onClickOtherLink"
        >
            <span>另有 {{ otherActiveCount }} 席在其他项目 · 去看此刻 →</span>
        </a>
    </section>
</template>

<style scoped>
.tabular {
    font-variant-numeric: tabular-nums;
}

.active-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    padding: 8px 14px;
    border-bottom: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-panel) 88%, var(--bg-subtle));
    flex-shrink: 0;
    user-select: none;
}

:root[data-nb-appearance="dark"] .active-strip {
    background-color: color-mix(in srgb, var(--bg-panel) 92%, var(--bg-subtle));
}

.active-strip__lead {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    padding-right: 2px;
}

.active-strip__count {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
}

.active-strip__count--muted {
    font-weight: 500;
    color: var(--text-secondary);
}

.active-strip__cards {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1 1 auto;
    max-height: 124px;
    overflow-y: auto;
    overscroll-behavior: contain;
}

.active-card {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    max-width: min(420px, 100%);
    padding: 6px 10px;
    border-radius: var(--radius-button-md);
    border: 1px solid color-mix(in srgb, var(--status-success) 56%, var(--divider));
    background-color: var(--bg-panel);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--status-success) 34%, transparent),
        0 2px 8px -2px color-mix(in srgb, var(--status-success) 15%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent);
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .active-card {
    background-color: color-mix(in srgb, var(--bg-panel) 84%, var(--text-main) 6%);
    border-color: color-mix(in srgb, var(--status-success) 62%, var(--divider));
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--status-success) 36%, transparent),
        0 3px 10px -2px color-mix(in srgb, var(--shadow-color) 42%, transparent);
}

.active-card[data-tone="quiet"] {
    border-color: color-mix(in srgb, var(--status-warning) 56%, var(--divider));
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--status-warning) 30%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 7%, transparent);
}

.active-card:hover {
    border-color: color-mix(in srgb, var(--status-success) 82%, var(--text-main));
    background-color: color-mix(in srgb, var(--status-success) 4%, var(--bg-panel));
}

.active-card[data-tone="quiet"]:hover {
    border-color: color-mix(in srgb, var(--status-warning) 80%, var(--text-main));
    background-color: color-mix(in srgb, var(--status-warning) 5%, var(--bg-panel));
}

.active-card[aria-pressed="true"] {
    border-color: var(--accent-main);
    box-shadow:
        0 0 0 1.5px color-mix(in srgb, var(--accent-main) 36%, transparent),
        0 2px 10px -2px color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.active-card__top {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.active-card__title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1 1 auto;
}

.active-card__runner {
    flex-shrink: 0;
    padding: 0 5px;
    height: 18px;
    line-height: 18px;
    border-radius: calc(var(--radius-control) - 2px);
    background-color: color-mix(in srgb, var(--status-success) 11%, transparent);
    color: color-mix(in srgb, var(--status-success) 88%, var(--text-main));
    font-size: 10.5px;
    font-weight: 500;
    white-space: nowrap;
}

.active-card[data-tone="quiet"] .active-card__runner {
    background-color: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}

.active-card__elapsed {
    flex-shrink: 0;
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
}

.active-card__sub {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    padding-left: 16px;
    font-size: 11.5px;
}

.active-card__action {
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1 1 auto;
}

.active-card__wt {
    flex-shrink: 0;
    max-width: 124px;
    font-size: 10.5px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.active-strip__other {
    margin-left: auto;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    min-height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-button-sm);
    border: 1px solid var(--divider);
    background-color: var(--bg-panel);
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.active-strip__other:hover {
    background-color: var(--bg-hover);
    border-color: color-mix(in srgb, var(--accent-main) 44%, var(--divider));
    color: var(--accent-main);
}

.active-dot-wrap {
    position: relative;
    width: 10px;
    height: 10px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.active-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    display: inline-block;
}

.active-dot--running {
    background-color: var(--status-success);
}

.active-dot--quiet {
    background-color: var(--status-warning);
}

.active-dot--idle {
    background-color: transparent;
    border: 1.5px solid var(--text-muted);
}

.active-dot-halo {
    position: absolute;
    inset: 1px;
    border-radius: var(--radius-pill);
    background-color: var(--status-success);
    opacity: 0;
    animation: strip-dot-breathe 2.1s var(--ease-loop) infinite;
}

@keyframes strip-dot-breathe {
    0% { opacity: 0.48; transform: scale(1); }
    75%, 100% { opacity: 0; transform: scale(2.5); }
}

@media (max-width: 640px) {
    .active-strip {
        padding: 7px 10px;
    }
    .active-card {
        width: 100%;
        max-width: 100%;
    }
    .active-strip__other {
        margin-left: 0;
    }
}

@media (prefers-reduced-motion: reduce) {
    .active-dot-halo {
        animation: none;
        opacity: 0;
    }
}
</style>
