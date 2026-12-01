<script setup lang="ts">
/**
 * 设置里的“统计”页（同名 .md）：“查看”一组一行“打开统计”（调宿主给的 `open`：关掉设置窗口、打开统计视图）；“数据”一组一行
 * “清除全部统计数据”，确认后调宿主给的 `clear`，行下写进行中与结果。
 */
import {AlertDialog, Button} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, useId} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import type {StatsClearResult} from "../dashboard-store";
import {useStatsText} from "../text";

const props = defineProps<{
    /** 打开统计视图；没有工作台的窗口不给，不画这一行。 */
    open?: () => void;
    clear: () => Promise<StatsClearResult>;
}>();

const text = useStatsText();
const groupId = useId();
const viewId = useId();

type Step = {readonly status: "idle" | "running" | "done"} | {readonly status: "failed"; readonly code: string};
const step = ref<Step>({status: "idle"});
const confirming = ref(false);
const button = ref<{$el: HTMLElement} | null>(null);
let unmounted = false;
onBeforeUnmount(() => {
    unmounted = true;
});

/** 失败码到原因：清除接口自己的 `stats_unavailable`、结果未知的 `unknown-outcome`，其余是连不上本机服务。 */
function reason(code: string): string {
    if (code === "stats_unavailable") return text("settings.clear.failed.stats_unavailable");
    if (code === "unknown-outcome") return text("settings.clear.failed.unknown-outcome");
    return text("settings.clear.failed.other");
}

const status = computed(() => {
    const current = step.value;
    if (current.status === "running") return {text: text("settings.clear.running"), tone: "info" as const};
    if (current.status === "done") return {text: text("settings.clear.done"), tone: "success" as const};
    if (current.status === "failed") return {text: reason(current.code), tone: "danger" as const};
    return {text: null, tone: "info" as const};
});

async function run(): Promise<void> {
    if (step.value.status === "running") return;
    step.value = {status: "running"};
    const result = await props.clear();
    if (unmounted) return;
    step.value = result.ok ? {status: "done"} : {status: "failed", code: result.code};
}

/** 确认框没有触发器，自己不还焦点：关上之后交回“清除…”。 */
function restoreFocus(): void {
    button.value?.$el.focus();
}
</script>

<template>
    <div class="stats-settings" data-stats-settings>
        <section v-if="props.open !== undefined" class="stats-settings__group" :aria-labelledby="viewId">
            <h3 :id="viewId" class="stats-settings__title">{{ text("settings.open.group") }}</h3>
            <SettingsActionRow v-slot="action" :title="text('settings.open.title')" :status="null">
                <Button variant="secondary" size="md" :aria-describedby="action.describedby" data-stats-open @click="props.open?.()">
                    <span class="i-lucide-chart-column" aria-hidden="true"></span>
                    {{ text("settings.open.button") }}
                </Button>
            </SettingsActionRow>
        </section>
        <section class="stats-settings__group" :aria-labelledby="groupId">
            <h3 :id="groupId" class="stats-settings__title">{{ text("settings.group") }}</h3>
            <SettingsActionRow
                v-slot="action"
                :title="text('settings.clear.title')"
                :description="text('settings.clear.description')"
                :status="status.text"
                :tone="status.tone"
                :data-stats-clear-status="step.status"
            >
                <Button ref="button" variant="danger" size="md" :aria-describedby="action.describedby" data-stats-clear @click="confirming = true">{{ text("settings.clear.button") }}</Button>
            </SettingsActionRow>
        </section>
        <AlertDialog
            v-model:open="confirming"
            :title="text('settings.clear.confirmTitle')"
            :description="text('settings.clear.confirmDescription')"
            :confirm-label="text('settings.clear.confirm')"
            :cancel-label="text('settings.clear.cancel')"
            tone="danger"
            @confirm="run"
            @closed="restoreFocus"
        />
    </div>
</template>

<style scoped>
.stats-settings__group {
    display: flex;
    flex-direction: column;
}

.stats-settings__group + .stats-settings__group {
    margin-top: var(--space-8);
}

/* 同网络页的小组标题：带分隔线的小号粗体。 */
.stats-settings__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}
</style>
