<script setup lang="ts">
/**
 * 输入框上方安静的一行待处理与派活汇总（同名 .md，docs/specs/agent/conversation.md 输出 83）：
 * 只留一行汇总（如“1 件等你 · 2 件在做”），不再自带展开清单、看一件与就地追问（这三项由委托单接管）。
 * 点一行：有可就地作答的事项（选择题、单次非改稿审批、主对话自身审批）时发 `work.toggle` 就地展开停靠区；
 * 否则发 `work.show` 进入委托单详情（仅 1 件匹配直达该件，否则进清单）。
 */
import {computed} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import type {AgentLocale, AgentViewAction, AgentWorkState, AgentWorkTrayView} from "../../types";
import {provideAgentText} from "../text";

type WorkAction = Extract<AgentViewAction, {type: `work.${string}`}>;

const props = withDefaults(defineProps<{
    tray: AgentWorkTrayView;
    locale?: AgentLocale;
    /** 主对话自身（非派出去的活）正在等你处理的件数，并进“N 件等你”，不在输入框上方叠两行。 */
    extraWaiting?: number;
    /** 最紧要一件等你处理的事的简短预览，放得下时跟在汇总后、窄屏先截断。 */
    preview?: string;
    /** 点这一行是在聊天里就地展开停靠区（true），还是进入委托单详情（false）。 */
    inlineExpandable?: boolean;
    /** 就地停靠区当前是否展开着。 */
    inlineOpen?: boolean;
}>(), {
    locale: undefined,
    extraWaiting: 0,
    preview: "",
    inlineExpandable: false,
    inlineOpen: false,
});

const emit = defineEmits<{action: [action: WorkAction]}>();
defineSlots<{dock?: () => unknown}>();

const {t} = provideAgentText(() => props.locale);

const counts = computed(() => {
    const counted: Record<AgentWorkState, number> = {wait: 0, run: 0, fail: 0, stop: 0, done: 0};
    for (const work of props.tray.works) counted[work.state] += 1;
    return counted;
});

const waitCount = computed(() => counts.value.wait + props.extraWaiting);
/** 都不在等、不在做：写“N 件都完了”和“收走”。 */
const settled = computed(() => waitCount.value === 0 && counts.value.run === 0);

const parts = computed(() => {
    const result: Array<{state: "wait" | "run" | "fail"; text: string}> = [];
    if (waitCount.value > 0) result.push({state: "wait", text: t("work.wait", {n: waitCount.value})});
    if (counts.value.run > 0) result.push({state: "run", text: t("work.run", {n: counts.value.run})});
    if (counts.value.fail > 0) result.push({state: "fail", text: t("work.fail", {n: counts.value.fail})});
    return result;
});

/** 有等待项时即使此前收走过已完成汇总，也要重新露出一行。 */
const showRow = computed(() => !props.tray.dismissed || waitCount.value > 0);
const trayState = computed(() => (props.inlineOpen ? "inline" : "summary"));

/** 进委托单时优先直达唯一或最紧要的一件，否则打开委托单清单。 */
function targetWorkId(): string | null {
    const waiting = props.tray.works.filter((work) => work.state === "wait");
    if (waiting.length >= 1) return waiting[0]!.id;
    const active = props.tray.works.filter((work) => work.state === "run" || work.state === "fail");
    if (active.length === 1) return active[0]!.id;
    if (props.tray.works.length === 1) return props.tray.works[0]!.id;
    return null;
}

function onSummaryClick(): void {
    if (props.inlineExpandable) {
        emit("action", {type: "work.toggle", open: !props.inlineOpen});
        return;
    }
    emit("action", {type: "work.show", id: targetWorkId()});
}
</script>

<template>
    <section v-if="showRow || props.inlineOpen" class="acv-work" :aria-label="t('work.label')" data-work-tray :data-work-tray-state="trayState">
        <!-- 就地展开停靠卡片时让位给卡片自身标题行（含唯一的收起按钮），避免上方汇总行与卡片头同时露出两枚向下收起箭头（B7）。 -->
        <div v-if="showRow && !props.inlineOpen" class="acv-work__row">
            <button
                type="button"
                class="acv-work__bar nb-ui-focus-ring-inset"
                :class="{'is-waiting': waitCount > 0}"
                :aria-expanded="props.inlineExpandable ? props.inlineOpen : undefined"
                :aria-label="props.inlineExpandable ? (props.inlineOpen ? t('work.collapse') : t('work.expand')) : t('delegates.label')"
                data-work-summary
                @click="onSummaryClick"
            >
                <span
                    v-if="waitCount > 0"
                    class="acv-work__dot acv-work__dot--wait"
                    aria-hidden="true"
                />
                <span
                    v-else-if="counts.run > 0"
                    class="acv-work__spin"
                    aria-hidden="true"
                />
                <span
                    v-else-if="counts.fail > 0"
                    class="i-lucide-circle-alert acv-work__icon acv-work__icon--fail"
                    aria-hidden="true"
                />
                <span
                    v-else
                    class="i-lucide-check acv-work__icon acv-work__icon--done"
                    aria-hidden="true"
                />

                <span class="acv-work__counts">
                    <template v-if="settled">
                        <span class="acv-work__part">{{ t("work.allDone", {n: props.tray.works.length}) }}</span>
                    </template>
                    <template v-for="(part, index) in parts" :key="part.state">
                        <span v-if="index > 0 || settled" class="acv-work__sep" aria-hidden="true">·</span>
                        <span class="acv-work__part" :data-work-count="part.state">{{ part.text }}</span>
                    </template>
                </span>

                <span v-if="props.preview !== ''" class="acv-work__sep" data-work-preview-sep aria-hidden="true">·</span>
                <span v-if="props.preview !== ''" class="acv-work__preview" :title="props.preview">{{ props.preview }}</span>
                <span class="acv-work__spacer" aria-hidden="true" />
                <span
                    :class="[
                        props.inlineExpandable ? (props.inlineOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up') : 'i-lucide-chevron-right',
                        'acv-work__chevron',
                    ]"
                    aria-hidden="true"
                />
            </button>
            <Button v-if="settled" size="sm" variant="ghost" class="acv-work__dismiss" data-work-dismiss @click="emit('action', {type: 'work.dismiss'})">{{ t("work.dismiss") }}</Button>
        </div>
        <div v-if="props.inlineOpen" class="acv-work__dock">
            <slot name="dock" />
        </div>
    </section>
</template>

<style scoped>
/* 与正文及输入框同宽居中（780px 上限），窄至 300px 自动收窄。 */
.acv-work {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    max-width: calc(var(--acv-column-max, 780px) + 24px);
    margin: 0 auto 6px;
    padding-inline: 12px;
    font-size: var(--text-xs);
}

.acv-work__row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.acv-work__bar {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 36px;
    padding: 0 10px 0 12px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 85%, transparent);
    border-radius: var(--radius-control);
    /* 暖宣纸微暖浅面：亮暗统一消费 --surface-subtle-on-paper。 */
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-secondary);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-work__bar:hover {
    border-color: var(--border-color);
    background: color-mix(in srgb, var(--text-main) 4%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-work__bar.is-waiting:hover {
    border-color: color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 38%, var(--divider));
}

.acv-work__dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: 50%;
}

.acv-work__dot--wait {
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 18%, transparent);
}

/* 统一全站暖琥珀旋转环，与 SubagentBatchCard / AgentDelegates / AgentChatTree 一致（P0-7）。 */
.acv-work__spin {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    border: 1.5px solid color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 26%, transparent);
    border-top-color: var(--status-warning-accent, var(--status-warning));
    border-radius: 50%;
    animation: acv-work-spin calc(var(--motion-base) * 5) var(--ease-loop) infinite;
}

@keyframes acv-work-spin {
    to {
        transform: rotate(360deg);
    }
}

.acv-work__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.acv-work__icon--fail {
    color: var(--status-danger);
}

.acv-work__icon--done {
    color: var(--status-success);
}

@media (prefers-reduced-motion: reduce) {
    .acv-work__spin {
        animation: none;
    }
}

.acv-work__counts {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
}

.acv-work__part {
    font-variant-numeric: tabular-nums;
}

.acv-work__part[data-work-count="wait"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.acv-work__part[data-work-count="fail"] {
    color: var(--status-danger);
}

.acv-work__sep {
    color: var(--text-muted);
}

.acv-work__preview {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-work__spacer {
    flex: 0 1 auto;
    margin-left: auto;
}

.acv-work__chevron {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-work__dismiss {
    flex-shrink: 0;
}

/* 展开的就地停靠区与这行同宽对齐，不套二次卡片外框；最高不超过视图可用高度的六成。 */
.acv-work__dock {
    display: flex;
    flex-direction: column;
    min-height: 0;
    --acv-dock-max-width: 100%;
    --acv-dock-margin: 0;
    --acv-dock-px: 0px;
}
</style>
