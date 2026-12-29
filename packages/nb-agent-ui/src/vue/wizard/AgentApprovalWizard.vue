<script setup lang="ts">
/**
 * 审批向导（docs/specs/agent/conversation.md 输出 11、12）：一条回复要批准的调用是一批，一步一个，全部选完才能提交。
 * 不加“全部批准”，开发者第 3 轮定的。选了的只在界面状态里，由 `AgentWizard` 管。
 *
 * 预览失败降级保护：当预览加载中、查询失败、存在过大/读失败文件或文件修改工具拿不到改动对比时，直说真实原因，
 * 不把“批准”画成深色主按钮，且按回车不会触发批准，防误批看不见的改动。
 */
import {computed, nextTick, ref, watch} from "vue";
import {Button, Collapsible, Textarea} from "@notnotype/nb-ui/components";

import type {JsonValue, PendingApprovalView} from "../../types";
import {describeToolIdentity, formatWithinTool, humanizeToolAction, isTrustedBuiltinTool} from "../../tool-humanize";
import {allChosen, approvalDrawing, choose, nextUnchosen} from "../../wizard";
import type {ApprovalDecision, WizardState} from "../../wizard";
import {useAgentText} from "../host";
import AgentDiffView from "./AgentDiffView.vue";
import AgentWizardFrame from "./AgentWizardFrame.vue";
import {formatDisplayAddress} from "./display-address";

const props = defineProps<{
    items: readonly PendingApprovalView[];
    state: WizardState;
}>();

const emit = defineEmits<{
    "update:state": [state: WizardState];
    submit: [];
    denyAll: [note: string];
    collapse: [];
}>();

const {t, locale} = useAgentText();

const step = computed(() => Math.min(props.state.step, props.items.length - 1));
const item = computed(() => props.items[step.value]!);
const chosen = computed(() => props.state.approvals[item.value.id]);
const note = computed(() => props.state.notes[item.value.id] ?? chosen.value?.note ?? "");
const noted = computed(() => note.value.trim() !== "");
const batch = computed(() => props.items.length > 1);
const ready = computed(() => allChosen(props.state, props.items));

const args = computed<{readonly [key: string]: JsonValue}>(() => (item.value.args !== null && typeof item.value.args === "object" && !Array.isArray(item.value.args) ? item.value.args : {}));
const drawing = computed(() => approvalDrawing(item.value));
const isShell = computed(() => drawing.value === "shell");
const trustedTool = computed(() => isTrustedBuiltinTool(item.value.toolId, item.value.tool));
const toolIdentity = computed(() => describeToolIdentity(item.value.toolId, item.value.tool));
const command = computed(() => (typeof args.value.command === "string" ? args.value.command : ""));
const files = computed(() => (item.value.preview.state === "ready" ? item.value.preview.files : []));
const hasPreview = computed(() => files.value.length > 0);

/** 拿不到改动对比（加载中、查询失败、单文件过大或读失败、文件改写工具没有任何 diff）：降级批准按钮并禁回车批准。 */
const previewUnavailable = computed(() => {
    if (isShell.value) return false;
    if (item.value.preview.state !== "ready") return true;
    if (files.value.some((file) => file.kind !== "diff")) return true;
    return drawing.value === "edit" && files.value.length === 0;
});

/** 算不出来、读不了，或是未知/第三方工具时把参数摆出来：用户总得知道批的是什么。 */
const showArgs = computed(() => !isShell.value && (item.value.preview.state !== "loading") && (!trustedTool.value || !hasPreview.value || files.value.some((file) => file.kind !== "diff")));
/** 宿主给了一句话时，确认内置工具的原始参数可收进“详情”；未知/第三方工具绝不折叠参数，避免盲批。 */
const hasSummary = computed(() => item.value.summary !== undefined && item.value.summary !== "");
const foldArgsBehindSummary = computed(() => hasSummary.value && trustedTool.value);
const detailsOpen = ref(false);
/** 拒绝原因框默认收起，点“附说明”按需展开，把有限阅读高度留给 Diff；已填字时始终保持可见。 */
const noteOpen = ref(false);
const noteWrapRef = ref<HTMLElement | null>(null);
const showNoteInput = computed(() => noteOpen.value || noted.value);
watch(() => item.value.id, () => {
    detailsOpen.value = false;
    noteOpen.value = noted.value;
});

function toggleNoteInput(): void {
    if (showNoteInput.value && !noted.value) {
        noteOpen.value = false;
        return;
    }
    noteOpen.value = true;
    void nextTick(() => {
        noteWrapRef.value?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    });
}

const title = computed(() => {
    const what = item.value.title ?? (drawing.value === "shell"
        ? t("wizard.approval.shell")
        : drawing.value === "edit"
            ? t("wizard.approval.edit")
            : humanizeToolAction(item.value.toolId, item.value.tool, locale.value));
    // 代码里调的工具（例如 eval 的 `tool.write`）：写明是哪个工具里的调用，第三方外层工具露完整 ID，不冒充内置。
    return item.value.within === undefined
        ? what
        : t("wizard.within", {tool: formatWithinTool(item.value.within, locale.value), what});
});
const detail = computed(() => {
    if (typeof args.value.path === "string" && args.value.path !== "") return args.value.path;
    if (typeof args.value.file_path === "string" && args.value.file_path !== "") return args.value.file_path;
    return files.value.length === 1 ? files.value[0]!.address : undefined;
});
const count = computed(() => (batch.value ? t("wizard.count", {index: step.value + 1, total: props.items.length}) : undefined));

/** 8 行大约这么多字（中文一段就是一行，按字算比按行准）。 */
const tall = computed(() => files.value.some((file) => file.kind === "diff" && file.before.length + file.after.length > 400));

function formatArgValue(value: JsonValue): {readonly text: string; readonly multiline: boolean} {
    if (typeof value === "string") {
        return {text: value, multiline: value.includes("\n") || value.length > 64};
    }
    const pretty = JSON.stringify(value, null, 2);
    return {text: pretty, multiline: pretty.includes("\n") || pretty.length > 64};
}

const argEntries = computed(() => Object.entries(args.value).map(([key, value]) => ({key, ...formatArgValue(value)})));
const extraShellEntries = computed(() => argEntries.value.filter((entry) => entry.key !== "command" && entry.key !== "cwd" && entry.key !== "timeout"));
const hasShellCommand = computed(() => command.value.trim() !== "");
/** 运行命令缺 command 或带了除 command/cwd/timeout 外的额外字段（如 env）时，把全部相关内容摆出来。 */
const shellDisplayEntries = computed(() => {
    if (!isShell.value) return [];
    if (!hasShellCommand.value) return argEntries.value;
    return extraShellEntries.value.length > 0 ? extraShellEntries.value : [];
});

function fileFailedReason(code: string | undefined): string {
    switch (code) {
        case "no-project": return t("wizard.approval.reasons.noProject");
        case "not-found": return t("wizard.approval.reasons.notFound");
        case "not-text": return t("wizard.approval.reasons.notText");
        case "invalid-address":
        case "unknown-scheme": return t("wizard.approval.reasons.invalidAddress");
        case "permission-denied":
        case "forbidden": return t("wizard.approval.reasons.permissionDenied");
        case "edit-stale":
        case "no-match":
        case "ambiguous": return t("wizard.approval.reasons.editStale");
        default: return code !== undefined && code !== "" ? t("wizard.approval.reasons.withCode", {code}) : t("wizard.approval.fileFailed");
    }
}

/** 外部 Agent 没有用户看得到的会话：它的放行记到应用重启为止（docs/specs/agent/external.md 输出 20）。 */
const allowSessionLabel = computed(() => {
    const external = item.value.source?.kind === "external";
    const remember = item.value.remember;
    if (remember === undefined || remember === false) return t(external ? "wizard.approval.allowRun" : "wizard.approval.allowSession");
    return t(external ? "wizard.approval.allowRunRule" : "wizard.approval.allowSessionRule", {rule: remember.label});
});

/** 未知或第三方工具的“以后都允许”必须写明永久放行的是哪一个工具，避免误授永久权限。 */
const allowAlwaysLabel = computed(() => (!trustedTool.value && toolIdentity.value.fullId !== ""
    ? t("wizard.approval.allowAlwaysFor", {tool: toolIdentity.value.fullId})
    : t("wizard.approval.allowAlways")));
const allowAlwaysTitle = computed(() => (!trustedTool.value && toolIdentity.value.fullId !== ""
    ? t("wizard.approval.allowAlwaysHintFor", {tool: toolIdentity.value.fullId})
    : t("wizard.approval.allowAlwaysHint")));

/** 预览不可用时，不把“批准”做成深色主按钮，退为次要按钮（批量时保持已选高亮或次要）。 */
const allowVariant = computed(() => {
    if (previewUnavailable.value) return "secondary";
    return chosen.value?.decision === "allow" || !batch.value ? "primary" : "subtle";
});

function setNote(value: string): void {
    emit("update:state", {...props.state, notes: {...props.state.notes, [item.value.id]: value}});
}

function pick(decision: ApprovalDecision): void {
    const trimmed = note.value.trim();
    const next = choose(props.state, props.items, item.value.id, decision, decision === "deny" ? trimmed : undefined);
    // 只有一个时选了就是提交；一批时走到下一个没选的，都选了就停在这里等提交。
    const following = nextUnchosen(next, props.items, step.value);
    emit("update:state", {...next, step: following ?? step.value});
    if (!batch.value) emit("submit");
}

/** 预览不可用时，按回车不批准：必须核对后用指针点击。 */
function onAllowKeydown(event: KeyboardEvent): void {
    if (!previewUnavailable.value) return;
    if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
    }
}

function go(delta: number): void {
    emit("update:state", {...props.state, step: step.value + delta});
}
</script>

<template>
    <AgentWizardFrame icon="i-lucide-shield-question" :title="title" :detail="detail" :count="count" :tall="tall" @collapse="emit('collapse')">
        <div v-if="!trustedTool && toolIdentity.fullId !== ''" class="acv-approval__identity" data-approval-tool-identity>
            <span class="i-lucide-blocks acv-approval__identity-ico" aria-hidden="true" />
            <span class="acv-approval__identity-source" data-approval-tool-plugin>
                {{ toolIdentity.plugin !== null ? t("wizard.approval.fromPlugin", {plugin: toolIdentity.plugin}) : t("wizard.approval.unknownToolLabel") }}
            </span>
            <code class="acv-approval__identity-id" data-approval-tool-id>{{ toolIdentity.fullId }}</code>
        </div>
        <p v-if="hasSummary" class="acv-approval__summary" data-approval-summary>{{ item.summary }}</p>
        <p v-if="item.reason" class="acv-approval__reason" data-approval-reason>{{ item.reason }}</p>
        <template v-if="isShell">
            <code v-if="hasShellCommand" class="acv-approval__command" data-approval-command>{{ command }}</code>
            <div v-if="typeof args.cwd === 'string' || typeof args.timeout === 'number'" class="acv-approval__meta">
                <span v-if="typeof args.cwd === 'string'"><span class="i-lucide-folder" aria-hidden="true" />{{ args.cwd }}</span>
                <span v-if="typeof args.timeout === 'number'"><span class="i-lucide-timer" aria-hidden="true" />{{ t("wizard.approval.timeout", {seconds: args.timeout}) }}</span>
            </div>
            <p v-if="!hasShellCommand && argEntries.length === 0" class="acv-approval__no-args" data-approval-no-args>{{ t("wizard.approval.noArgs") }}</p>
            <div v-else-if="shellDisplayEntries.length > 0" class="acv-approval__shell-extra" data-approval-shell-args>
                <p v-if="hasShellCommand" class="acv-approval__shell-extra-label">{{ t("wizard.approval.shellExtraArgs") }}</p>
                <dl class="acv-approval__args">
                    <div v-for="entry in shellDisplayEntries" :key="entry.key" class="acv-approval__arg-row" :class="{'is-multiline': entry.multiline}">
                        <dt>{{ entry.key }}</dt>
                        <dd><pre class="acv-approval__arg-val">{{ entry.text }}</pre></dd>
                    </div>
                </dl>
            </div>
        </template>
        <template v-else>
            <p v-if="item.preview.state === 'loading'" class="acv-approval__alert" role="status" data-approval-preview-alert>
                <span class="i-lucide-loader-circle animate-spin acv-approval__alert-icon" aria-hidden="true" />
                <span>{{ t("wizard.approval.previewLoadingDetail") }}</span>
            </p>
            <p v-else-if="item.preview.state === 'failed'" class="acv-approval__alert acv-approval__alert--warn" role="status" data-approval-preview-alert>
                <span class="i-lucide-triangle-alert acv-approval__alert-icon" aria-hidden="true" />
                <span>{{ t("wizard.approval.previewFailedDetail") }}</span>
            </p>
            <div v-for="file in files" :key="file.address" class="acv-approval__file" :data-preview-file="file.kind">
                <AgentDiffView v-if="file.kind === 'diff'" embedded :before="file.before" :after="file.after" :label="files.length > 1 ? file.address : ''" />
                <p v-else-if="file.kind === 'too-large'" class="acv-approval__alert acv-approval__alert--warn">
                    <span class="i-lucide-triangle-alert acv-approval__alert-icon" aria-hidden="true" />
                    <span><strong class="acv-approval__file-name" :title="file.address">{{ formatDisplayAddress(file.address) }}</strong> {{ t("wizard.approval.tooLarge") }}</span>
                </p>
                <p v-else class="acv-approval__alert acv-approval__alert--warn" :data-preview-error-code="file.code">
                    <span class="i-lucide-triangle-alert acv-approval__alert-icon" aria-hidden="true" />
                    <span><strong class="acv-approval__file-name" :title="file.address">{{ formatDisplayAddress(file.address) }}</strong> {{ fileFailedReason(file.code) }}</span>
                </p>
            </div>
            <div v-if="showArgs && foldArgsBehindSummary && argEntries.length > 0" class="acv-approval__details" data-approval-details>
                <button
                    type="button"
                    class="acv-approval__details-btn nb-ui-focus-ring"
                    :aria-expanded="detailsOpen"
                    @click="detailsOpen = !detailsOpen"
                >
                    <span class="i-lucide-chevron-right acv-approval__details-chev" :class="{'is-open': detailsOpen}" aria-hidden="true" />
                    <span>{{ t("wizard.approval.details") }}</span>
                    <span class="acv-approval__details-count">{{ argEntries.length }}</span>
                </button>
                <Collapsible :open="detailsOpen">
                    <div class="acv-approval__details-body">
                        <dl class="acv-approval__args">
                            <div v-for="entry in argEntries" :key="entry.key" class="acv-approval__arg-row" :class="{'is-multiline': entry.multiline}">
                                <dt>{{ entry.key }}</dt>
                                <dd><pre class="acv-approval__arg-val">{{ entry.text }}</pre></dd>
                            </div>
                        </dl>
                    </div>
                </Collapsible>
            </div>
            <p v-else-if="showArgs && argEntries.length === 0 && !hasPreview" class="acv-approval__no-args" data-approval-no-args>{{ t("wizard.approval.noArgs") }}</p>
            <dl v-else-if="showArgs && argEntries.length > 0" class="acv-approval__args" data-approval-args>
                <div v-for="entry in argEntries" :key="entry.key" class="acv-approval__arg-row" :class="{'is-multiline': entry.multiline}">
                    <dt>{{ entry.key }}</dt>
                    <dd><pre class="acv-approval__arg-val">{{ entry.text }}</pre></dd>
                </div>
            </dl>
        </template>
        <template #foot>
            <div v-if="showNoteInput" ref="noteWrapRef" class="acv-approval__note-wrap">
                <Textarea
                    :model-value="note"
                    size="sm"
                    autosize
                    :min-rows="1"
                    :max-rows="4"
                    class="acv-approval__input"
                    :rows="1"
                    :placeholder="t('wizard.approval.notePlaceholder')"
                    :aria-label="t('wizard.approval.notePlaceholder')"
                    data-approval-note
                    @update:model-value="setNote($event)"
                />
            </div>
            <p v-if="noted" class="acv-approval__hint">{{ t("wizard.approval.noteHint") }}</p>
            <p v-else-if="previewUnavailable" class="acv-approval__hint acv-approval__hint--warn" data-approval-degraded-hint>{{ t("wizard.approval.degradedHint") }}</p>
            <div class="acv-approval__actions" :data-preview-degraded="previewUnavailable ? '' : undefined">
                <Button
                    size="sm"
                    :variant="allowVariant"
                    :disabled="noted"
                    data-approval-decision="allow"
                    :data-preview-degraded="previewUnavailable ? '' : undefined"
                    @keydown="onAllowKeydown"
                    @click="pick('allow')"
                >{{ t("wizard.approval.allow") }}</Button>
                <Button
                    v-if="item.remember !== false"
                    size="sm"
                    :variant="chosen?.decision === 'allow-session' && !previewUnavailable ? 'primary' : 'subtle'"
                    :disabled="noted"
                    class="acv-approval__opt-btn"
                    data-approval-decision="allow-session"
                    @keydown="onAllowKeydown"
                    @click="pick('allow-session')"
                >{{ allowSessionLabel }}</Button>
                <Button
                    v-if="item.remember !== false && item.always !== false"
                    size="sm"
                    :variant="chosen?.decision === 'allow-always' && !previewUnavailable ? 'primary' : 'subtle'"
                    :disabled="noted"
                    :title="allowAlwaysTitle"
                    class="acv-approval__opt-btn acv-approval__always-btn"
                    data-approval-decision="allow-always"
                    @keydown="onAllowKeydown"
                    @click="pick('allow-always')"
                ><span class="acv-approval__always-text">{{ allowAlwaysLabel }}</span></Button>
                <span v-if="!batch" class="acv-approval__deny-group">
                    <button
                        v-if="!noted"
                        type="button"
                        class="acv-approval__note-toggle nb-ui-focus-ring"
                        :aria-expanded="showNoteInput"
                        data-approval-note-toggle
                        @click="toggleNoteInput"
                    >{{ showNoteInput ? t("wizard.approval.hideNote") : t("wizard.approval.addNote") }}</button>
                    <Button size="sm" :variant="chosen?.decision === 'deny' ? 'primary' : 'subtle'" class="acv-approval__deny-btn" data-approval-decision="deny" @click="pick('deny')">{{ t("wizard.approval.deny") }}</Button>
                </span>
                <template v-else>
                    <button
                        v-if="!noted"
                        type="button"
                        class="acv-approval__note-toggle nb-ui-focus-ring"
                        :aria-expanded="showNoteInput"
                        data-approval-note-toggle
                        @click="toggleNoteInput"
                    >{{ showNoteInput ? t("wizard.approval.hideNote") : t("wizard.approval.addNote") }}</button>
                    <Button size="sm" :variant="chosen?.decision === 'deny' ? 'primary' : 'subtle'" class="acv-approval__deny-btn" data-approval-decision="deny" @click="pick('deny')">{{ t("wizard.approval.deny") }}</Button>
                </template>
            </div>
            <div v-if="batch" class="acv-approval__actions">
                <Button size="sm" variant="subtle" :disabled="step === 0" data-approval-step="previous" @click="go(-1)">{{ t("wizard.previousItem") }}</Button>
                <Button size="sm" variant="subtle" :disabled="step === props.items.length - 1" data-approval-step="next" @click="go(1)">{{ t("wizard.nextItem") }}</Button>
                <span class="acv-approval__spacer" />
                <Button size="sm" variant="subtle" class="acv-approval__deny-btn" data-approval-deny-all @click="emit('denyAll', note.trim())">{{ t("wizard.approval.denyAll") }}</Button>
                <Button size="sm" variant="primary" :disabled="!ready" data-approval-submit @click="emit('submit')">{{ t("wizard.submit") }}</Button>
            </div>
        </template>
    </AgentWizardFrame>
</template>

<style scoped>
/* 未知或第三方工具身份条：常显来源插件与完整工具 ID，不折叠、不套黄边框盒子，防盲批且无套娃。 */
.acv-approval__identity {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 8px;
    max-width: 100%;
    margin: 0 0 10px;
    font-size: var(--text-xs);
    line-height: 1.45;
}

.acv-approval__identity-ico {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--status-warning-accent, var(--status-warning));
}

.acv-approval__identity-source {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.acv-approval__identity-id {
    padding: 2px 7px;
    border-radius: var(--radius-tag);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
}

.acv-approval__no-args {
    margin: 4px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-approval__shell-extra {
    margin-top: 8px;
}

.acv-approval__shell-extra-label {
    margin: 0 0 6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.acv-approval__reason,
.acv-approval__hint {
    margin: 0 0 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.5;
}

.acv-approval__hint {
    margin: 0;
}

.acv-approval__hint--warn {
    color: var(--status-warning);
}

/* 一句话是这张卡的主角：用正文字体写清要改什么。 */
.acv-approval__summary {
    margin: 0 0 8px;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.58;
    overflow-wrap: anywhere;
}

.acv-approval__reason {
    overflow-wrap: anywhere;
}

.acv-approval__alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0 0 8px;
    padding: 9px 12px;
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.55;
}

.acv-approval__alert--warn {
    background: color-mix(in srgb, var(--status-warning-accent, var(--status-warning)) 9%, var(--surface-elevated, var(--panel-surface)));
    color: var(--text-main);
}

.acv-approval__alert-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
    color: var(--status-warning-accent, var(--status-warning));
}

.acv-approval__file-name {
    font-weight: var(--weight-strong);
    margin-inline-end: 4px;
}

.acv-approval__command {
    display: block;
    padding: 10px 12px;
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.acv-approval__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-approval__meta > span {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.acv-approval__file + .acv-approval__file {
    margin-top: 8px;
}

/* 可折叠参数详情触发器：紧凑内联胶囊 + 旋转箭头，取代全宽灰条与嵌套代码块。 */
.acv-approval__details {
    margin-top: 2px;
}

.acv-approval__details-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px 0 6px;
    border: var(--border-w, 1px) solid transparent;
    border-radius: calc(var(--radius-control) - 4px);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-approval__details-btn:hover {
    border-color: color-mix(in srgb, var(--divider) 70%, transparent);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
}

.acv-approval__details-chev {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.acv-approval__details-chev.is-open {
    transform: rotate(90deg);
}

.acv-approval__details-count {
    padding: 0 5px;
    border-radius: var(--radius-tag);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.acv-approval__details-body {
    padding-top: 8px;
}

/* 统一参数单表：无外框浅暖底、行间细线，不每个参数套一层带滚动条的 CodeBlock（去卡里套卡与嵌套滚动条）。 */
.acv-approval__args {
    margin: 4px 0 0;
    border-radius: calc(var(--radius-control) - 2px);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    overflow: hidden;
    font-size: var(--text-xs);
}

.acv-approval__arg-row {
    display: grid;
    grid-template-columns: minmax(112px, max-content) minmax(0, 1fr);
    align-items: baseline;
    gap: 4px 14px;
    padding: 7px 12px;
}

.acv-approval__arg-row + .acv-approval__arg-row {
    border-top: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.acv-approval__arg-row.is-multiline {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
}

.acv-approval__arg-row dt {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 1.5;
}

.acv-approval__arg-row dd {
    min-width: 0;
    margin: 0;
}

.acv-approval__arg-val {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.58;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.acv-approval__note-wrap {
    width: 100%;
}

/* 拒绝理由输入条：按需展开，克制单行自动长高、去掉浏览器拖拽角标，柔和暖底不抢正文焦点。 */
.acv-approval__input {
    resize: none !important;
    min-height: 32px;
    padding: 6px 11px;
    border-color: color-mix(in srgb, var(--divider) 85%, transparent);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    font-size: var(--text-xs);
    line-height: 1.5;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.acv-approval__input:focus {
    border-color: var(--accent-main);
    background: var(--surface-elevated, var(--panel-surface));
}

.acv-approval__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.acv-approval__opt-btn {
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 62%, transparent);
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
}

.acv-approval__always-btn {
    max-width: 100%;
    min-width: 0;
}

.acv-approval__always-text {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-approval__deny-group {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    margin-left: auto;
}

.acv-approval__note-toggle {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-button-sm, 8px);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-approval__note-toggle:hover {
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
}

.acv-approval__deny-btn {
    border: var(--border-w, 1px) solid transparent;
    background: transparent;
    color: var(--text-secondary);
}

.acv-approval__deny-btn:hover {
    border-color: color-mix(in srgb, var(--status-danger) 28%, transparent);
    background: color-mix(in srgb, var(--status-danger) 9%, var(--surface-elevated, var(--panel-surface)));
    color: var(--status-danger);
}

.acv-approval__spacer {
    flex: 1;
}

@media (prefers-reduced-motion: reduce) {
    .acv-approval__details-btn,
    .acv-approval__details-chev,
    .acv-approval__input,
    .acv-approval__deny-group {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    margin-left: auto;
}

.acv-approval__note-toggle {
        transition: none;
    }
}
</style>
