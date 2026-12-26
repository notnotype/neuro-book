<script setup lang="ts">
/** 外部 Agent（Codex 或 Antigravity）的套餐额度（同名 .md）：每个窗口一条进度、用了多少、什么时候重置。设置页与输入框旁的弹层共用。 */
import {Progress, Skeleton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import type {CodexOverview, CodexUsageWindow, ExternalRuntime} from "../../shared/external-chats";
import {resetIn, windowName} from "../codex-usage-text";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {useAgentPageText} from "../text";

defineOptions({name: "CodexUsage"});

const props = withDefaults(defineProps<{
    /** 还没取到时为 null。 */
    overview: Pick<CodexOverview, "usage" | "account" | "at"> | null;
    /** 时刻写成月日时分。 */
    formatTime: (at: number) => string;
    /** 所属外部引擎，缺省 `"codex"`。 */
    runtime?: ExternalRuntime;
}>(), {
    runtime: "codex",
});

const text = useAgentPageText();
const port = useText();

const WARNING = 80;
const FULL = 100;

const agentName = computed(() => EXTERNAL_RUNTIME_META[props.runtime].name);

const meters = computed(() => {
    const usage = props.overview?.usage;
    if (usage?.state !== "ready") return [];
    return usage.limits.flatMap(({name, windows}, limit) => windows.map((window, index) => ({
        key: `${String(limit)}-${String(index)}`,
        name: name === null ? port.t(windowName(window.minutes)) : `${name} · ${port.t(windowName(window.minutes))}`,
        percent: Math.round(window.usedPercent),
        tone: toneOf(window),
        reset: window.resetsAt === null ? null : {left: port.t(resetIn(window.resetsAt, props.overview!.at)), at: props.formatTime(window.resetsAt)},
    })));
});
const note = computed(() => {
    const {usage, account} = props.overview ?? {};
    if (usage === undefined || usage.state === "ready") return null;
    if (usage.state === "failed") return text("externalChats.usage.failed");
    if (account?.kind === "api-key") return text("externalChats.usage.noneApiKey");
    if (account?.kind === "gcp") return text("externalChats.usage.noneGcp");
    return text("externalChats.usage.none", {agent: agentName.value});
});

function toneOf({usedPercent}: CodexUsageWindow): "accent" | "warning" | "danger" {
    return usedPercent >= FULL ? "danger" : usedPercent >= WARNING ? "warning" : "accent";
}
</script>

<template>
    <div class="codex-usage" data-codex-usage :aria-busy="overview === null">
        <div v-if="overview === null" class="codex-usage__meter" role="status" :aria-label="text('externalChats.usage.loading')">
            <Skeleton width="33%" height="20px" />
            <Skeleton width="100%" height="6px" />
            <Skeleton width="60%" height="18px" />
        </div>
        <p v-else-if="note !== null" class="codex-usage__note" data-codex-usage-note>{{ note }}</p>
        <template v-else>
            <div v-for="meter in meters" :key="meter.key" class="codex-usage__meter" data-codex-usage-window>
                <div class="codex-usage__line">
                    <span class="codex-usage__name">{{ meter.name }}</span>
                    <span class="codex-usage__percent" :data-tone="meter.tone">{{ text("externalChats.usage.used", {percent: meter.percent}) }}</span>
                </div>
                <Progress :model-value="meter.percent" :tone="meter.tone" size="sm" :aria-label="meter.name" />
                <div v-if="meter.reset !== null" class="codex-usage__line codex-usage__reset">
                    <span>{{ meter.reset.left }}</span>
                    <span>{{ meter.reset.at }}</span>
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.codex-usage {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    user-select: text;
}

.codex-usage__meter {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.codex-usage__line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 var(--space-5);
    font-size: var(--text-sm);
    line-height: 20px;
}

.codex-usage__name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.codex-usage__percent {
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.codex-usage__percent[data-tone="danger"] {
    color: color-mix(in srgb, var(--status-danger) 65%, var(--text-main));
}

.codex-usage__percent[data-tone="warning"] {
    color: color-mix(in srgb, var(--status-warning) 65%, var(--text-main));
}

.codex-usage__reset {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    color: var(--text-muted);
}

.codex-usage__note {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-muted);
}
</style>
