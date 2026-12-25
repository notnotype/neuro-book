<script setup lang="ts">
/**
 * 主动反馈的窗口外壳（同名 .md；docs/specs/feedback/messages.md 输出 15 到 22）：外框、页签、页脚（状态行与按钮）、焦点与关窗前的冲刷。
 * 页签里的内容在四个子组件里（编辑、发送前确认与结果、草稿、已发送），它们经 `FEEDBACK_WINDOW_KEY` 取会话，不碰远程；“Agent 遇到的问题”
 * 页是 `IssuesTab`（宿主给了 `issues` 数据时；`issues` 插槽可以换掉它）。页脚状态行的文字由这里按 `session.status` 的结构取，会话不碰界面文案。
 */
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, FloatingWindow, Tabs} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";
import {computed, nextTick, provide, ref, useId, watch} from "vue";

import {MAX_PENDING_MESSAGES} from "../../shared/messages";
import type {IssueActionFailure, IssuesStore} from "../issues";
import type {ActionFailure, ComposeStep as Step, FeedbackSession, FeedbackTab, FooterStatus} from "../session";
import {FEEDBACK_WINDOW_KEY, requestFieldFocus} from "../session-context";
import {useFeedbackText} from "../text";
import ComposeStep from "./ComposeStep.vue";
import DraftsTab from "./DraftsTab.vue";
import IssuesTab from "./IssuesTab.vue";
import PreviewStep from "./PreviewStep.vue";
import SentTab from "./SentTab.vue";

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    /** 会话控制器：宿主建、`start`、`stop`，窗口只用。 */
    session: FeedbackSession;
    /** 此刻的环境：预览里“附上应用版本与环境”显示的与发送时交给服务端的是同一份。 */
    environment: () => Environment;
    /** Agent 草稿来源会话的标题；返回 null 表示会话已删除。 */
    sessionTitle?: (sessionId: string) => string | null;
    /** “Agent 遇到的问题”页的数据：宿主建、`start`、`stop`；给了时页签的计数与那一页的内容都来自它。 */
    issues?: IssuesStore | null;
    /** “Agent 遇到的问题”页签的计数；没给 `issues` 时用它（Lab 与只测外壳的场景）。 */
    issueCount?: number;
}>(), {
    sessionTitle: () => null,
    issues: null,
    issueCount: 0,
});

const open = defineModel<boolean>("open", {required: true});

const emit = defineEmits<{
    (event: "closed"): void;
}>();

defineSlots<{
    issues?: () => unknown;
}>();

const text = useFeedbackText();
const baseId = useId();

// 取值函数的形式：会话、环境随 props 变时子组件读到新的。
provide(FEEDBACK_WINDOW_KEY, {
    get session() {
        return props.session;
    },
    environment: () => props.environment(),
    sessionTitle: (sessionId) => props.sessionTitle(sessionId),
    get issues() {
        return props.issues;
    },
});

const floating = ref<{raise(): void; confirmDiscard(): Promise<boolean>} | null>(null);

// 会话换掉缓冲之前要问“放弃没保存的修改”（`session.leaveBuffer`）：问的框是外框自带的那一个，会话经这里借用。
watch(() => props.session, (session, _before, onCleanup) => {
    onCleanup(session.bindDiscardPrompt(() => floating.value?.confirmDiscard() ?? Promise.resolve(false)));
}, {immediate: true});

const tab = computed(() => props.session.tab.value);
const step = computed(() => props.session.step.value);
const buffer = computed(() => props.session.buffer.value);

const TABS: readonly FeedbackTab[] = ["compose", "drafts", "sent", "issues"];

const tabItems = computed<TabsItem[]>(() => {
    const counts: Record<FeedbackTab, number | undefined> = {compose: undefined, drafts: props.session.draftCount.value, sent: props.session.sentCount.value, issues: props.issues === null ? props.issueCount : props.issues.reports.value.length};
    return TABS.map((value) => ({
        value,
        label: text(`window.tabs.${value}`),
        ...(counts[value] === undefined ? {} : {count: counts[value]}),
        id: `${baseId}-tab-${value}`,
        controls: `${baseId}-panel-${value}`,
        attrs: {"data-feedback-tab": value},
    }));
});

function selectTab(value: string): void {
    const next = TABS.find((candidate) => candidate === value);
    if (next !== undefined) void props.session.setTab(next);
}

// ---- 关闭：先冲刷，成功才关 ----

/**
 * 点关闭、Esc：先把没存的改动存下，存下了才关。冲突、没能保存而缓冲里还有没落盘的字时，问一句“放弃没保存的修改”，放弃才关；
 * 没有没落盘的字（别处改了而自己没动过）直接关。输入随时自动保存，平时关掉不丢字。
 */
async function requestClose(): Promise<void> {
    if (await props.session.leaveBuffer()) open.value = false;
}

/**
 * 宿主在窗口已经开着时又被要求打开（命令、卡片的“审阅”、通知）：提到最上，焦点放到该放的地方（messages.md 输出 18）：编辑页放正文，
 * 别的页放当前页签（草稿页等没有字段可放）。页签与字段是请求落下之后才换的，所以等下一帧再放。
 */
function reveal(): void {
    floating.value?.raise();
    void nextTick(() => {
        if (tab.value === "compose" && step.value === "edit" && buffer.value !== null) {
            requestFieldFocus(props.session, "body");
            return;
        }
        scrollElement.value?.closest("[data-feedback-window]")?.querySelector<HTMLElement>("[data-feedback-tab][aria-selected='true']")?.focus();
    });
}

defineExpose({reveal});

// ---- 页脚 ----

interface StatusLine {
    readonly text: string;
    readonly action?: string;
    readonly run?: () => void;
}

const FIELD_STATUS_KEY = {required: "window.status.required", too_long: "window.status.tooLong", control: "window.status.control"} as const;

/** 会话的状态里要画成危险色一行的那几种；`saving`、`saved`、`none` 不是。 */
function dangerLine(status: FooterStatus): StatusLine | null {
    switch (status.kind) {
        case "field": {
            const field = text(`window.fieldNames.${status.field}`);
            const key = status.reason === "required" || status.reason === "too_long" || status.reason === "control" ? FIELD_STATUS_KEY[status.reason] : "window.status.invalid";
            return {text: text(key, {field})};
        }
        case "conflict":
            return {text: text("window.status.conflict"), action: text("window.status.reload"), run: () => void props.session.reload()};
        case "save-failed":
            return {text: text("window.status.saveFailed")};
        case "too-long":
            return {text: text("window.status.storageTooLong")};
        case "send-failed":
            return {text: text("window.status.sendFailed")};
        case "preview-stale":
            return {text: text("window.status.previewStale")};
        case "pending-full":
            return pendingFullLine();
        case "returned":
            return {text: status.reason === "too-large" ? text("window.status.returnedTooLarge") : text("window.status.returnedInvalid")};
        case "disconnected":
            return {text: text("window.status.disconnected")};
        default:
            return null;
    }
}

function pendingFullLine(): StatusLine {
    return {text: text("window.status.pendingFull", {max: MAX_PENDING_MESSAGES}), action: text("window.status.viewPending"), run: () => void props.session.setTab("sent")};
}

/**
 * 冲突、没能保存、超长：这三种原因在每个页签都看得到（别的页签没有页脚时页脚单为它出现）。否则人在“草稿”页，点页签与草稿都没有
 * 说法可看，只会觉得窗口坏了。
 */
const blockingLine = computed<StatusLine | null>(() => {
    if (buffer.value === null) return null;
    const status = props.session.status.value;
    return status.kind === "conflict" || status.kind === "save-failed" || status.kind === "too-long" ? dangerLine(status) : null;
});

const ACTION_FAILURE_KEY = {
    "delete-draft": "window.status.deleteDraftFailed",
    "cancel": "window.status.cancelFailed",
    "cancel-unavailable": "window.status.cancelUnavailable",
    "abandon": "window.status.abandonFailed",
    "delete-sent": "window.status.deleteSentFailed",
} as const satisfies Record<ActionFailure, string>;

const ISSUE_FAILURE_KEY = {
    remove: "window.status.issueRemoveFailed",
    clear: "window.status.issueClearFailed",
    answer: "window.status.issueAnswerFailed",
} as const satisfies Record<IssueActionFailure, string>;

/**
 * 草稿、已发送、问题记录三页上的动作没做成（删除、取消、放弃、回答发送设置）：在页脚状态行里写一句带下一步的话。列表行与按钮
 * 不动，不往列表上方插横幅（页面会跳）；换页签或下一次动作开始时清掉。
 */
const actionLine = computed<StatusLine | null>(() => {
    if (tab.value === "compose") return null;
    if (tab.value === "issues") {
        const failure = props.issues?.failure.value ?? null;
        return failure === null ? null : {text: text(ISSUE_FAILURE_KEY[failure])};
    }
    const failure = props.session.actionFailure.value;
    return failure === null ? null : {text: text(ACTION_FAILURE_KEY[failure])};
});

/** 发送前确认一步另有两条前提，会话的状态里没有：联网前提、待发已满。它们成立时“发送”停用。 */
const sendBlocked = computed<StatusLine | null>(() => {
    const network = props.session.network.value;
    if (network === "dev") return {text: text("window.status.networkDev")};
    if (network === "env") return {text: text("window.status.networkEnv")};
    if (props.session.pendingCount.value >= MAX_PENDING_MESSAGES) return pendingFullLine();
    return null;
});

/** 发送前确认一步不画字段原因、退回原因与保存状态（那是编辑页的）；其余的原因会话在先，再是发送的前提。 */
const dangerStatus = computed<StatusLine | null>(() => {
    if (tab.value !== "compose") return blockingLine.value ?? actionLine.value;
    const status = props.session.status.value;
    if (step.value === "edit") return dangerLine(status);
    if (status.kind === "field" || status.kind === "returned") return sendBlocked.value;
    return dangerLine(status) ?? sendBlocked.value;
});

/**
 * 非“写反馈”页平时没有页脚，出错时页脚与它的播报区（aria-live）同一次挂上，读屏只念已有区域里的变化，会漏念。
 * 所以另放一个一直挂着、视觉隐藏的播报区，非“写反馈”页的失败文字写进它；“写反馈”页的页脚是常驻的，不重复。
 */
const announcement = computed(() => (tab.value === "compose" ? "" : (dangerStatus.value?.text ?? "")));

const footerVisible = computed(() => (tab.value === "compose" ? buffer.value !== null && (step.value === "edit" || step.value === "preview") : blockingLine.value !== null || actionLine.value !== null));
const saveState = computed<"saving" | "saved" | null>(() => {
    if (tab.value !== "compose" || step.value !== "edit") return null;
    const kind = props.session.status.value.kind;
    return kind === "saving" || kind === "saved" ? kind : null;
});

function onStatusAction(): void {
    dangerStatus.value?.run?.();
}

const next = (): void => void props.session.next();
const back = (): void => props.session.back();
const send = (): void => void props.session.send();

// ---- 步骤的方向与焦点 ----

const STEP_ORDER: Record<Step, number> = {edit: 0, preview: 1, result: 2};
const direction = ref<"forward" | "back">("forward");

/** 等着放的焦点：字段（被拦下、新建之后）或换步之后新一步的开头。内容挂上（过渡进场结束）之后才放得上，所以先记着。 */
type FocusWish = {readonly kind: "field"; readonly selector: string} | {readonly kind: "step"};
let wish: FocusWish | null = null;
const scrollElement = ref<HTMLElement | null>(null);

function focusableOf(element: HTMLElement): HTMLElement {
    // 无装饰的输入控件把属性落在原生元素上，带装饰的落在外层，所以按需往里找。
    return element.matches("input, textarea, select, button") ? element : (element.querySelector<HTMLElement>("input, textarea") ?? element);
}

function settleFocus(): void {
    const container = scrollElement.value;
    const wanted = wish;
    if (container === null || wanted === null) return;
    let target: HTMLElement | null = null;
    if (wanted.kind === "field") {
        const found = container.querySelector<HTMLElement>(wanted.selector);
        target = found === null ? null : focusableOf(found);
    } else if (step.value === "preview") {
        target = container.querySelector<HTMLElement>("[data-feedback-summary]");
    } else if (step.value === "result") {
        target = container.querySelector<HTMLElement>("[data-feedback-done]");
    }
    if (target === null) return;
    target.focus();
    wish = null;
}

function wishFor(next: FocusWish | null): void {
    wish = next;
    void nextTick(settleFocus);
}

watch(() => props.session.focusRequest.value, (request) => {
    if (request !== null) wishFor({kind: "field", selector: `[data-feedback-${request.field}]`});
});

watch(step, (now, before) => {
    direction.value = STEP_ORDER[now] >= STEP_ORDER[before] ? "forward" : "back";
    // 回编辑页时焦点由被拦下的字段或用户自己定；只有前进到确认与结果才放到新一步的开头。
    wishFor(now === "edit" ? null : {kind: "step"});
    resetScroll();
});

watch(tab, () => {
    props.issues?.clearFailure();
    wishFor(null);
    resetScroll();
});

const scrolled = ref(false);
function onScroll(): void {
    scrolled.value = (scrollElement.value?.scrollTop ?? 0) > 0;
}

function resetScroll(): void {
    if (scrollElement.value !== null) scrollElement.value.scrollTop = 0;
    scrolled.value = false;
}
</script>

<template>
    <FloatingWindow
        ref="floating"
        v-bind="$attrs"
        v-model:open="open"
        size="md"
        :height="680"
        :title="text('window.title')"
        closable
        :dirty="session.unsaved.value"
        flush
        :close-on-request="false"
        :show-footer="footerVisible"
        :status="dangerStatus?.text"
        :status-action="dangerStatus?.action"
        initial-focus="[data-feedback-body]"
        header-class="fb-win-header"
        body-class="fb-win-body"
        class="fb-win-surface"
        data-feedback-window
        @request-close="requestClose"
        @status-action="onStatusAction"
        @closed="emit('closed')"
    >
        <div class="fb-win__tabs" :data-scrolled="scrolled ? '' : undefined">
            <Tabs :model-value="tab" :items="tabItems" :aria-label="text('window.tabsLabel')" size="md" :baseline="false" flush plain-count overflow="scroll" @update:model-value="selectTab" />
        </div>

        <div ref="scrollElement" class="fb-win__scroll" tabindex="-1" @scroll="onScroll">
            <Transition name="nb-ui-switch" mode="out-in" @after-enter="settleFocus">
                <div v-if="tab === 'compose'" :id="`${baseId}-panel-compose`" key="compose" role="tabpanel" :aria-labelledby="`${baseId}-tab-compose`" class="fb-pane">
                    <Transition :name="direction === 'forward' ? 'fb-step-forward' : 'fb-step-back'" mode="out-in" @after-enter="settleFocus">
                        <ComposeStep v-if="step === 'edit'" key="edit" />
                        <PreviewStep v-else :key="step" />
                    </Transition>
                </div>
                <div v-else-if="tab === 'drafts'" :id="`${baseId}-panel-drafts`" key="drafts" role="tabpanel" :aria-labelledby="`${baseId}-tab-drafts`" class="fb-pane">
                    <DraftsTab />
                </div>
                <div v-else-if="tab === 'sent'" :id="`${baseId}-panel-sent`" key="sent" role="tabpanel" :aria-labelledby="`${baseId}-tab-sent`" class="fb-pane">
                    <SentTab />
                </div>
                <div v-else :id="`${baseId}-panel-issues`" key="issues" role="tabpanel" :aria-labelledby="`${baseId}-tab-issues`" class="fb-pane">
                    <slot name="issues"><IssuesTab v-if="issues !== null" /></slot>
                </div>
            </Transition>
        </div>

        <p class="sr-only" role="alert" data-feedback-announce>{{ announcement }}</p>

        <template #footer-leading="{fillsRow}">
            <Button v-if="tab === 'compose' && step === 'preview' && buffer !== null" variant="secondary" :class="fillsRow ? 'flex-1' : ''" :disabled="session.submitting.value" data-feedback-back @click="back">{{ text("window.preview.back") }}</Button>
        </template>

        <template #status>
            <Transition name="fb-fade" mode="out-in">
                <span v-if="saveState !== null" :key="saveState" :data-feedback-save-state="saveState">{{ saveState === "saving" ? text("window.status.saving") : text("window.status.saved") }}</span>
            </Transition>
        </template>

        <template #footer="{cancel, fillsRow}">
            <template v-if="tab !== 'compose'" />
            <template v-else-if="step === 'edit'">
                <Button :variant="fillsRow ? 'secondary' : 'ghost'" :class="fillsRow ? 'flex-1' : ''" data-feedback-close @click="cancel">{{ text("window.compose.close") }}</Button>
                <Button variant="primary" :class="fillsRow ? 'flex-1' : ''" :disabled="session.conflict.value" data-feedback-next @click="next">{{ text("window.compose.next") }}</Button>
            </template>
            <Button v-else variant="primary" :class="fillsRow ? 'flex-1' : ''" :disabled="sendBlocked !== null || session.submitting.value" :loading="session.submitting.value" data-feedback-send @click="send">{{ text("window.preview.send") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
:global(.fb-win-surface) {
    --fb-pad-x: 20px;
    --nb-dialog-pad-inline: var(--fb-pad-x);
    /* 这里要写要读长段的字，面用实的：暗色下半透的面会让背后的亮图透进输入框。 */
    --dialog-surface: var(--bg-panel);
    container-type: inline-size;
}

:global(.fb-win-header) {
    background: var(--strip-surface);
}

:global(.fb-win-body) {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.fb-win__tabs {
    flex-shrink: 0;
    padding-inline: var(--fb-pad-x);
    background: var(--strip-surface);
    border-bottom: var(--border-w) solid var(--divider);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.fb-win__tabs[data-scrolled] {
    box-shadow: 0 1px 0 var(--divider);
}

.fb-win__scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    outline: none;
}

.fb-pane {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

.fb-fade-enter-active,
.fb-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-fade-enter-from,
.fb-fade-leave-to {
    opacity: 0;
}

.fb-step-forward-enter-active,
.fb-step-forward-leave-active,
.fb-step-back-enter-active,
.fb-step-back-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.fb-step-forward-enter-from,
.fb-step-back-leave-to {
    opacity: 0;
    transform: translateX(10px);
}

.fb-step-forward-leave-to,
.fb-step-back-enter-from {
    opacity: 0;
    transform: translateX(-10px);
}

@media (prefers-reduced-motion: reduce) {
    .fb-step-forward-enter-from,
    .fb-step-forward-leave-to,
    .fb-step-back-enter-from,
    .fb-step-back-leave-to {
        transform: none;
    }
}
</style>
