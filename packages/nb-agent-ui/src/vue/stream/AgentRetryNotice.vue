<script setup lang="ts">
import {computed, shallowRef, watch} from "vue";
import {causePhrase} from "../../cause";
import {retrySeconds} from "../../format";
import type {AgentConversationContext, Cause} from "../../types";
import {useAgentText} from "../host";

/**
 * 等重发的一行（同名 `.md`）。单独成组件是为了把 `ctx.now` 的每秒变化关在这里：`AgentConversationTurn` 有意让整轮不随秒重算，
 * 倒计时写在它的模板里就会让整轮每秒重算。
 */
const props = defineProps<{ctx: AgentConversationContext}>();

const {t, text} = useAgentText();

type Shown = {attempt: number; max: number; resumeAt: number | null; cause: Cause};

/** 原因还没到（或压缩、审批的请求在重发）时没有原因可写，这一行不画。 */
const current = computed((): Shown | null => {
    const retry = props.ctx.run.retry;
    return retry === undefined || retry === null || retry.cause == null ? null : {...retry, cause: retry.cause};
});

/**
 * 淡出期间根节点还在，但 `current` 已经是 null：文字取最后一次有值的快照，免得先清空再淡出。
 * 先于渲染同步更新，所以内容变化与出现落在同一次渲染里。
 */
const last = shallowRef<Shown | null>(current.value);
watch(current, (value) => {
    if (value !== null) last.value = value;
}, {flush: "sync"});

const view = computed(() => current.value ?? last.value);
const phase = computed(() => (view.value?.resumeAt == null ? "sending" : "waiting"));
const cause = computed(() => view.value === null ? "" : text(causePhrase(view.value.cause)));
const line = computed(() => {
    const shown = view.value;
    if (shown === null) return "";
    const params = {cause: cause.value, attempt: shown.attempt, max: shown.max};
    return shown.resumeAt === null
        ? t("retryNotice.sending", params)
        : t("retryNotice.waiting", {...params, seconds: retrySeconds(shown.resumeAt, props.ctx.now)});
});
</script>

<template>
    <!-- 播报区常驻：读屏对“带着文字一起插进来的”播报区不播，所以区在这一轮运行期间一直挂着，里面的一行出现时才有文字可播 -->
    <div class="acv-retry-region" role="status">
        <Transition name="acv-retry">
            <div
                v-if="current !== null"
                class="acv-retry"
                data-retry-notice
                :data-attempt="view?.attempt"
                :data-max="view?.max"
                :data-phase="phase"
            >
                <span class="i-lucide-loader-circle animate-spin acv-retry__icon" aria-hidden="true" />
                <!-- 读屏只读原因：整句里的秒数每秒变，不该每秒播报 -->
                <span class="acv-retry__cause">{{ cause }}</span>
                <span class="acv-retry__line" aria-hidden="true">{{ line }}</span>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.acv-retry {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    /* 与内容同缩进，紧跟在结果下面；缩进量由所在的轮次给，单独挂载时没有这个变量，外边距按零算。边距放在这一行上，播报区空着时不占位。 */
    margin: 6px 0 0 var(--nb-agent-block-indent);
    color: var(--status-warning);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.acv-retry__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.acv-retry__line {
    min-width: 0;
    overflow-wrap: anywhere;
}

/* 视觉上被可见的整句取代：只留给读屏。 */
.acv-retry__cause {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.acv-retry-enter-active,
.acv-retry-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.acv-retry-enter-from,
.acv-retry-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .acv-retry-enter-active,
    .acv-retry-leave-active {
        transition: none;
    }
}
</style>
