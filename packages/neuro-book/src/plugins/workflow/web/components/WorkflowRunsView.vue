<script setup lang="ts">
/**
 * 底部面板“工作流”运行列表视图（同名 .md）：36px 紧凑多列书目清单表（状态徽点、工作流标题与轻灰范围、中列步骤/待裁提示与迷你进度条、
 * 等宽耗时与时刻、右端柔声直达文字钮），选中行采用温润暖纸微抬（零左边框色条），点击任意一行在主画布打开或聚焦对应运行图。
 */
import {computed} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";
import {formatDuration} from "@notnotype/nb-workflow-ui";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {shortTime} from "nbook/shared/short-time";
import {useSecondClock} from "nbook/ui/second-clock";

import type {FlowRunSummary} from "../../shared/contracts";
import {failureText, isLive, runDuration, stateText, toneOf} from "../run-state";
import {useWorkflowRunText} from "../text";
import type {RunsUiSession} from "../runs-ui";

const props = defineProps<{
    context: ViewContext;
    session: RunsUiSession;
    onOpenRun?: (run: string) => void;
}>();

const text = useWorkflowRunText();
const port = useText();

const runs = computed(() => props.session.runs.value);
const activeRun = computed(() => props.session.opened.value?.run ?? null);
const now = useSecondClock(() => props.context.visible.value && runs.value.some(isLive));
const titleOf = (run: FlowRunSummary): string => (run.title === null ? run.flow : port.t(run.title));

function scopeOf(run: FlowRunSummary): string | null {
    const scope = props.session.describeRun(run)?.scope;
    return scope == null ? run.note ?? null : port.t(scope);
}

function stepTextOf(run: FlowRunSummary): string {
    const custom = props.session.describeRun(run)?.step;
    if (custom != null) return port.t(custom);
    const base = port.t(stateText(run.state));
    if (run.phase !== null) return `${base} · ${port.t(run.phase)}`;
    if (toneOf(run.state) === "failed") {
        const reason = failureText(run);
        if (reason !== null) return `${base} · ${port.t(reason)}`;
    }
    return base;
}

function progressPctOf(run: FlowRunSummary): number | null {
    if (toneOf(run.state) !== "running") return null;
    const custom = props.session.describeRun(run)?.progress;
    if (typeof custom === "number" && Number.isFinite(custom)) {
        return Math.round(Math.min(1, Math.max(0.06, custom)) * 100);
    }
    if (run.limits.calls !== null && run.limits.calls > 0 && run.spend.calls > 0) {
        return Math.round(Math.min(0.92, Math.max(0.12, run.spend.calls / run.limits.calls)) * 100);
    }
    return null;
}

function momentOf(run: FlowRunSummary): string {
    if (isLive(run) && now.value - run.updatedAt < 90_000) return text("list.justNow");
    return shortTime(run.endedAt ?? run.updatedAt, now.value, port.locale.value, text("list.yesterday"));
}

function pick(run: string): void {
    props.session.show(run);
    props.onOpenRun?.(run);
}
</script>

<template>
    <div class="runs-view select-none" data-workflow-runs>
        <ul v-if="runs.length > 0" class="runs-view__list" role="list" :aria-label="text('list.label')">
            <li v-for="run in runs" :key="run.run">
                <button
                    type="button"
                    class="runs-view__row nb-ui-focus-ring-inset"
                    :class="{'runs-view__row--active': activeRun === run.run}"
                    :aria-current="activeRun === run.run ? 'true' : undefined"
                    :data-tone="toneOf(run.state)"
                    :data-run="run.run"
                    data-workflow-row
                    @click="pick(run.run)"
                >
                    <span class="runs-view__status" aria-hidden="true">
                        <span v-if="toneOf(run.state) === 'running'" class="i-lucide-loader-circle runs-view__spin"></span>
                        <span v-else class="runs-view__dot"></span>
                    </span>

                    <span class="runs-view__main">
                        <span class="runs-view__title nb-ui-bold-stable" :data-label="titleOf(run)" :title="titleOf(run)">
                            <span>{{ titleOf(run) }}</span>
                        </span>
                        <span v-if="scopeOf(run) !== null" class="runs-view__scope" :title="scopeOf(run)!">{{ scopeOf(run) }}</span>
                    </span>

                    <span class="runs-view__step">
                        <span class="runs-view__step-text" :title="stepTextOf(run)">{{ stepTextOf(run) }}</span>
                        <span v-if="progressPctOf(run) !== null" class="runs-view__bar" aria-hidden="true">
                            <i class="runs-view__bar-fill" :style="{width: `${progressPctOf(run)}%`}"></i>
                        </span>
                    </span>

                    <span class="runs-view__time">
                        <span class="runs-view__dur">{{ formatDuration(runDuration(run, now)) }}</span>
                        <span class="runs-view__moment"> · {{ momentOf(run) }}</span>
                    </span>

                    <span class="runs-view__act-col" aria-hidden="true">
                        <span class="runs-view__action" :class="{'runs-view__action--warn': toneOf(run.state) === 'waiting'}">
                            <span class="runs-view__action-label">{{ text(toneOf(run.state) === 'waiting' ? 'list.decide' : 'list.view') }}</span>
                            <span class="i-lucide-arrow-up-right runs-view__action-icon"></span>
                        </span>
                    </span>
                </button>
            </li>
        </ul>
        <div v-else class="runs-view__empty" role="status" data-workflow-empty>
            <span class="runs-view__empty-icon i-lucide-workflow" aria-hidden="true"></span>
            <p class="runs-view__empty-text">{{ text(session.bound ? "list.empty" : "list.noProject") }}</p>
        </div>
    </div>
</template>

<style scoped>
.runs-view {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--panel-surface);
}

.runs-view__list {
    display: flex;
    overflow: auto;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 6px 10px 8px;
    list-style: none;
}

.runs-view__row {
    display: grid;
    grid-template-columns: 18px minmax(160px, 1.32fr) minmax(145px, 1.12fr) auto auto;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.runs-view__row:hover {
    background: var(--bg-hover);
}

/* 温润暖纸微抬选中态：绝无左侧粗边框色条。 */
.runs-view__row--active,
.runs-view__row--active:hover {
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--border-strong) 55%, transparent);
}

.runs-view__row--active[data-tone="waiting"],
.runs-view__row--active[data-tone="waiting"]:hover {
    background: color-mix(in srgb, var(--status-warning) 7%, var(--panel-surface));
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--status-warning) 28%, transparent);
}

.runs-view__status {
    display: grid;
    place-items: center;
}

.runs-view__dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--text-muted);
}

.runs-view__row[data-tone="waiting"] .runs-view__dot {
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 14%, transparent);
}

.runs-view__row[data-tone="completed"] .runs-view__dot {
    background: var(--status-success);
    box-shadow: none;
}

.runs-view__row[data-tone="failed"] .runs-view__dot {
    background: var(--status-danger);
    box-shadow: none;
}

@keyframes runs-view-spin {
    to {
        transform: rotate(360deg);
    }
}

.runs-view__spin {
    width: 13px;
    height: 13px;
    color: var(--status-info);
    animation: runs-view-spin calc(var(--motion-enter) * 3.6) linear infinite;
}

.runs-view__main {
    display: flex;
    align-items: baseline;
    gap: 7px;
    min-width: 0;
    overflow: hidden;
}

.runs-view__title {
    flex: 0 1 auto;
    max-width: 100%;
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.runs-view__row--active .runs-view__title {
    font-weight: var(--weight-strong);
}

.runs-view__scope {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.runs-view__step {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.runs-view__step-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.runs-view__row[data-tone="waiting"] .runs-view__step-text {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.runs-view__row[data-tone="running"] .runs-view__step-text {
    color: var(--status-info);
    font-weight: var(--weight-medium);
}

.runs-view__row[data-tone="failed"] .runs-view__step-text {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.runs-view__row[data-tone="stopped"] .runs-view__step-text {
    color: var(--text-muted);
}

.runs-view__bar {
    flex: none;
    overflow: hidden;
    width: 38px;
    height: 3.5px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.runs-view__bar-fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-pill);
    background: var(--status-info);
    transition: width var(--motion-base) var(--ease-layout);
}

.runs-view__time {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: end;
    white-space: nowrap;
}

.runs-view__moment {
    color: var(--text-muted);
}

.runs-view__act-col {
    display: flex;
    justify-content: flex-end;
}

.runs-view__action {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 23px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    opacity: 0.56;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.runs-view__row:hover .runs-view__action,
.runs-view__row:focus-visible .runs-view__action,
.runs-view__row--active .runs-view__action,
.runs-view__row[data-tone="waiting"] .runs-view__action {
    opacity: 1;
}

.runs-view__row:hover .runs-view__action {
    background: var(--accent-bg);
}

.runs-view__action--warn {
    color: var(--status-warning);
    font-weight: var(--weight-strong);
}

.runs-view__row:hover .runs-view__action--warn {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
}

.runs-view__action-icon {
    width: 11px;
    height: 11px;
}

@container (max-width: 660px) {
    .runs-view__row {
        grid-template-columns: 18px minmax(125px, 1.25fr) minmax(115px, 1.05fr) auto auto;
        gap: var(--space-4);
        padding: 0 var(--space-4);
    }
}

@container (max-width: 500px) {
    .runs-view__scope,
    .runs-view__moment {
        display: none;
    }

    .runs-view__row {
        grid-template-columns: 16px minmax(0, 1.15fr) minmax(0, 0.95fr) auto auto;
        gap: var(--space-3);
        padding: 0 var(--space-3);
    }

    .runs-view__bar {
        width: 28px;
    }
}

@container (max-width: 395px) {
    .runs-view__action-label {
        display: none;
    }

    .runs-view__action {
        padding: 0 4px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .runs-view__spin {
        animation: none;
    }
}

.runs-view__empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    color: var(--text-secondary);
    text-align: center;
}

.runs-view__empty-icon {
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.runs-view__empty-text {
    margin: 0;
    font-size: var(--text-xs);
}
</style>
