<script setup lang="ts">
/**
 * 设置窗口“统计与隐私”页里的“我写了多少”（同名 .md）：今天、这个月写了多少字，这个月模型花了多少；“打开统计”调宿主给的 `open`
 * （关掉设置窗口、打开统计视图）；“清除全部统计…”确认后调宿主给的 `clear`：进行中与失败的原因都在确认框里，成功后写“已清除”。
 */
import {AlertDialog, Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref} from "vue";

import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {formatCompact, formatCost, settingsFigures} from "../dashboard";
import type {DashboardRead, StatsClearResult} from "../dashboard-store";
import {useStatsText} from "../text";

const props = defineProps<{
    /** 打开统计视图；没有工作台的窗口不给，不画这颗按钮。 */
    open?: () => void;
    clear: () => Promise<StatsClearResult>;
    /** 宿主读到的日记录（与统计视图同一份）；至少含这个月。 */
    read: DashboardRead;
}>();

const text = useStatsText();
const port = useText();
const NO_VALUE = "—";

/** 上一次清除成功了：按钮旁写“已清除”。再次确认清除时先清掉。 */
const cleared = ref(false);
const confirming = ref(false);
const button = ref<{$el: HTMLElement} | null>(null);

const figures = computed(() => (props.read.status === "ready" ? settingsFigures(props.read.days, props.read.today) : null));
const numbers = computed(() => {
    const locale = port.locale.value;
    const words = (value: number | null | undefined): {value: string; unit: string} => (value === null || value === undefined ? {value: NO_VALUE, unit: ""} : {value: formatCompact(value, locale), unit: text("settings.figures.unit")});
    return [
        {key: "today", label: text("settings.figures.today"), ...words(figures.value?.today)},
        {key: "month", label: text("settings.figures.month"), ...words(figures.value?.month)},
        {key: "cost", label: text("settings.figures.cost"), value: figures.value === null ? NO_VALUE : formatCost(figures.value.cost, locale), unit: ""},
    ];
});

/** 失败码到原因：清除接口自己的 `stats_unavailable`、结果未知的 `unknown-outcome`，其余是连不上本机服务。 */
function reason(code: string): string {
    if (code === "stats_unavailable") return text("settings.clear.failed.stats_unavailable");
    if (code === "unknown-outcome") return text("settings.clear.failed.unknown-outcome");
    return text("settings.clear.failed.other");
}

/** 确认框的 `run`：成功交回 null 关框；失败的原因写在框里，用户可以再点“清除”。 */
async function run(): Promise<string | null> {
    cleared.value = false;
    const result = await props.clear();
    if (!result.ok) return reason(result.code);
    cleared.value = true;
    return null;
}

/** 确认框没有触发器，自己不还焦点：关上之后交回“清除全部统计…”。 */
function restoreFocus(): void {
    button.value?.$el.focus();
}
</script>

<template>
    <div class="stats-settings" data-stats-settings>
        <SettingsGroup :title="text('settings.group')" bare>
            <template v-if="props.open !== undefined" #actions>
                <Button variant="secondary" size="sm" icon-class="i-lucide-chart-column" data-stats-open @click="props.open?.()">{{ text("settings.open") }}</Button>
            </template>
            <dl class="stats-settings__figures" :data-status="read.status" data-stats-figures>
                <div v-for="item in numbers" :key="item.key" class="stats-settings__figure" :data-stats-figure="item.key">
                    <dt>{{ item.label }}</dt>
                    <dd>{{ item.value }}<small v-if="item.unit !== ''">{{ item.unit }}</small></dd>
                </div>
            </dl>
            <div class="stats-settings__foot" :data-stats-clear-status="cleared ? 'done' : 'idle'">
                <span class="stats-settings__state" role="status" data-stats-state>{{ cleared ? text("settings.clear.done") : read.status === "failed" ? text("page.failed") : "" }}</span>
                <Button ref="button" variant="danger-ghost" size="sm" data-stats-clear @click="confirming = true">{{ text("settings.clear.button") }}</Button>
            </div>
        </SettingsGroup>
        <AlertDialog
            v-model:open="confirming"
            :title="text('settings.clear.confirmTitle')"
            :description="text('settings.clear.confirmDescription')"
            :confirm-label="text('settings.clear.confirm')"
            :cancel-label="text('settings.clear.cancel')"
            tone="danger"
            :run="run"
            @closed="restoreFocus"
        />
    </div>
</template>

<style scoped>
.stats-settings__figures {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin: 0;
    padding: 18px 16px 6px;
}

.stats-settings__figure {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: var(--space-2);
    padding-left: 4px;
}

.stats-settings__figure + .stats-settings__figure {
    padding-left: 20px;
    border-left: var(--border-w) solid var(--divider);
}

.stats-settings__figure dt {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.stats-settings__figure dd {
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: 26px;
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
    line-height: 32px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.stats-settings__figure small {
    margin-left: 4px;
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
}

.stats-settings__foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-4);
    padding: 6px 12px 12px;
}

.stats-settings__state {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

@container (max-width: 460px) {
    .stats-settings__figure dd {
        font-size: 20px;
        line-height: 26px;
    }

    .stats-settings__figure + .stats-settings__figure {
        padding-left: 12px;
    }
}
</style>
