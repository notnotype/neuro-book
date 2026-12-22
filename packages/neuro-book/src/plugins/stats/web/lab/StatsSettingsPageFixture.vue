<script setup lang="ts">
/**
 * 设置里“统计”页的场景：清除函数由夹具按场景给结果，每次调用记进事件 tab。`idle` 立即成功（点了才看得到“已清除”），`confirm`
 * 挂上就点“清除…”打开确认框，`running` 一直不答，`done` 挂上就走完一次成功的清除，`failed` 交回 `stats_unavailable`，
 * `english` 交回 `unknown-outcome`。后三个挂上就自己确认一次。
 */
import {computed, nextTick, onMounted, ref} from "vue";

import {LabFixtureControls, useLabEventSink, useLabSubject, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import StatsSettingsPage from "nbook/plugins/stats/web/components/StatsSettingsPage.vue";

import type {DashboardRead, StatsClearResult} from "../dashboard-store";
import {SAMPLE_TODAY} from "./samples";
import {provideStatsLabText} from "./stats-lab-text";

const props = defineProps<LabFixtureProps>();
provideStatsLabText(props.scene);
const record = useLabEventSink();
const subject = useLabSubject<typeof StatsSettingsPage>(() => props.input);

const RESULTS: Readonly<Record<string, StatsClearResult>> = {
    failed: {ok: false, code: "stats_unavailable"},
    english: {ok: false, code: "unknown-outcome"},
};

/** 清除成功以后三个数归零，与宿主清除后重读一样；没清除时是场景登记的读数。 */
const cleared = ref(false);
const bindings = computed(() => (cleared.value ? {...subject.bindings.value, read: {status: "ready", today: SAMPLE_TODAY, days: []} satisfies DashboardRead} : subject.bindings.value));

function open(): void {
    record("open", {scene: props.scene});
}

function clear(): Promise<StatsClearResult> {
    record("clear", {scene: props.scene});
    if (props.scene === "running") return new Promise<StatsClearResult>(() => undefined);
    const result = RESULTS[props.scene] ?? {ok: true};
    if (result.ok) cleared.value = true;
    return Promise.resolve(result);
}

/** 等一帧。 */
const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** 走一遍“清除…”与确认框：确认框传送到 body，开出来要几帧；确认按钮是页脚的最后一个。 */
async function openAndConfirm(confirm: boolean): Promise<void> {
    await nextTick();
    document.querySelector<HTMLElement>("[data-lab-subject] [data-stats-clear]")?.click();
    if (!confirm) return;
    for (let tries = 0; tries < 60; tries += 1) {
        const button = document.querySelector<HTMLElement>("[role='alertdialog'] .nb-ui-dialog-footer button:last-child");
        if (button !== null) {
            button.click();
            return;
        }
        await frame();
    }
    record("fixture", "确认框没有打开");
}

onMounted(() => {
    if (props.scene === "confirm") void openAndConfirm(false);
    if (["running", "done", "failed", "english"].includes(props.scene)) void openAndConfirm(true);
});
</script>

<template>
    <div class="flex w-full flex-col gap-3">
        <StatsSettingsPage data-lab-subject v-bind="bindings" :open="open" :clear="clear" />
        <LabFixtureControls>
            <span class="text-xs text-[var(--text-muted)]">清除的结果按场景给，每次调用记进事件。</span>
        </LabFixtureControls>
    </div>
</template>
