<script setup lang="ts">
import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {Button, IconButton, Popover, Switch, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import type {CheckState} from "../models-store";
import {priceText, tokensText, useModelsText} from "../text";
import CapabilityIcons from "./CapabilityIcons.vue";

/**
 * 服务商详情里的单行模型（同名 .md，docs/specs/models/settings-pages.md 输出 6 到 8、22）：
 * 固定 36px 行高、与表头共用列轨道：nb-ui Switch 开关、模型名与等宽 id、角色/状态标与测试结果、CapabilityIcons、
 * 右对齐上下文窗口、右对齐单价、常驻可见的测一下与编辑按钮。停用被角色用着的模型时先在行内确认。
 */
const props = withDefaults(defineProps<{
    model: ModelRowData;
    check?: CheckState;
    /** 绑着这个模型的角色名。 */
    roles?: readonly string[];
    /** 所属服务商是登录型订阅账号（`key.kind === "login"`）：单价列与提示写“订阅包含”。 */
    includedInPlan?: boolean;
    /** 所属服务商是登录型：测模型鉴权失败时改写登录失效与“去重新登录”。 */
    isLogin?: boolean;
    disabled?: boolean;
}>(), {check: undefined, roles: () => [], includedInPlan: false, isLogin: false, disabled: false});

const emit = defineEmits<{
    (e: "toggle", enabled: boolean): void;
    (e: "check"): void;
    /** 取消这个模型进行中的检测（点转圈）。 */
    (e: "cancel"): void;
    (e: "edit"): void;
    /** 在测试失败详情里点“去换密钥”时让父组件展开连接区并聚焦密钥框。 */
    (e: "replace-key"): void;
}>();

const text = useModelsText();
const confirming = ref(false);
const detailOpen = ref(false);
const incomplete = computed(() => props.model.status === "incomplete");
const missing = computed(() => props.model.status === "missing");
/** 目录里有、但不能当对话模型发（v1 留下的 Bedrock、Cursor 这类，或图片生成模型）。 */
const unsupported = computed(() => props.model.status === "unsupported");

const showId = computed(() => props.model.id !== props.model.name);
const windowLabel = computed(() => (props.model.contextWindow === null ? "—" : tokensText(props.model.contextWindow)));
/** 单价列：登录型订阅服务商写“订阅包含”；按量计费时未知写短横线保持整洁，悬停提示写“单价未知”。 */
const priceColumn = computed(() => {
    if (props.includedInPlan) return text("models.priceIncluded");
    return props.model.price === null ? "—" : priceText(text, props.model.price);
});

/** 名字的提示：id、上下文窗口、单价、能力；窗口不明的不写那一段。 */
const facts = computed(() => [
    props.model.id,
    props.model.contextWindow === null ? null : tokensText(props.model.contextWindow),
    props.includedInPlan ? text("models.priceIncluded") : priceText(text, props.model.price),
    props.model.vision ? text("caps.vision") : null,
    props.model.reasoning ? text("caps.reasoning") : null,
].filter((part) => part !== null).join(" · "));

function toggle(enabled: boolean): void {
    if (props.disabled) return;
    if (!enabled && props.roles.length > 0) {
        confirming.value = true;
        return;
    }
    emit("toggle", enabled);
}

function confirmDisable(): void {
    if (props.disabled) return;
    confirming.value = false;
    emit("toggle", false);
}

watch(() => props.disabled, (off) => {
    if (off) confirming.value = false;
});

const failed = computed(() => (props.check?.status === "done" && !props.check.result.ok ? props.check.result : null));
const failedReason = computed(() => {
    if (failed.value === null) return "";
    const kind = failed.value.kind;
    // 网络出口选不出路：比“本机这边的问题”具体，告诉用户去改代理（docs/specs/network/egress.md）。
    const code = failed.value.code;
    if (kind === "local" && (code === "proxy-unsupported" || code === "proxy-invalid" || code === "proxy-unreadable")) return text(`check.proxy.${code}`);
    if (kind === "auth" && props.isLogin) return text("check.kinds.authLogin");
    return ["network", "rate_limit", "auth", "quota", "context_overflow", "provider", "local"].includes(kind) ? text(`check.kinds.${kind}` as "check.kinds.other") : text("check.kinds.other");
});
const checkedAt = computed(() => (props.check?.status === "done" ? new Date(props.check.at).toLocaleTimeString() : ""));
const root = ref<HTMLElement | null>(null);

/** 重新检测：失败图标随即换成转圈，焦点跟着到转圈（取消按钮）上，不掉到 body。 */
async function retry(): Promise<void> {
    detailOpen.value = false;
    emit("check");
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-check-cancel]")?.focus();
}

function goToKey(): void {
    detailOpen.value = false;
    emit("replace-key");
}
</script>

<template>
    <li ref="root" class="model-row" :class="{'model-row--off': !model.enabled}" :data-model-row="model.id">
        <div class="model-row__main">
            <div class="model-row__switch">
                <Tooltip v-if="incomplete && !model.enabled" :text="text('models.incompleteTip')">
                    <span class="model-row__switch-wrap">
                        <Switch
                            size="sm"
                            :model-value="model.enabled"
                            :aria-label="text('models.enable', {name: model.name})"
                            :disabled="disabled || (incomplete && !model.enabled)"
                            data-model-switch
                            @update:model-value="toggle"
                        />
                    </span>
                </Tooltip>
                <Switch
                    v-else
                    size="sm"
                    :model-value="model.enabled"
                    :aria-label="text('models.enable', {name: model.name})"
                    :disabled="disabled"
                    data-model-switch
                    @update:model-value="toggle"
                />
            </div>

            <div class="model-row__ident">
                <Tooltip>
                    <span class="model-row__identity">
                        <span class="model-row__name">{{ model.name }}</span>
                        <span v-if="showId" class="model-row__id">{{ model.id }}</span>
                    </span>
                    <template #content>
                        <span v-if="incomplete" class="model-row__tip">{{ text("models.incompleteTip") }}</span>
                        <span class="model-row__tip" data-model-facts>{{ facts }}</span>
                    </template>
                </Tooltip>
                <span v-for="role in roles" :key="role" class="model-row__tag">{{ role }}</span>
                <span v-if="model.overridden.length > 0" class="model-row__tag model-row__tag--muted" data-model-edited>{{ text("models.edited") }}</span>
                <span v-else-if="model.origin === 'manual'" class="model-row__tag model-row__tag--muted" data-model-manual>{{ text("models.manual") }}</span>
                <!-- 服务商的列表里没有、用户配置过的：照用，只标出来（docs/specs/models/service.md 输出 9）。 -->
                <Transition name="model-row-fade">
                    <span v-if="model.unlisted" class="model-row__tag model-row__tag--info" data-model-unlisted>{{ text("models.unlisted") }}</span>
                </Transition>
                <span v-if="missing" class="model-row__warn">{{ text("models.missing") }}</span>
                <span v-else-if="unsupported" class="model-row__warn" data-model-unsupported>{{ text("models.unsupported") }}</span>
                <!-- 缺窗口的行里就地补：点了打开编辑对话框、焦点在“上下文窗口”（settings-pages.md 输出 22）。 -->
                <Button v-else-if="incomplete" size="xs" variant="accent" icon-class="i-lucide-triangle-alert" class="model-row__fill" :aria-label="text('models.incompleteOf', {name: model.name})" :disabled="disabled" data-model-fill-window @click="emit('edit')">{{ text("models.incomplete") }}</Button>
                <span v-if="check !== undefined" class="model-row__status">
                    <Tooltip v-if="check.status === 'running'" :text="text('check.cancel', {name: model.name})">
                        <button type="button" class="model-row__result nb-ui-focus-ring" :aria-label="text('check.cancel', {name: model.name})" data-check-cancel @click="emit('cancel')">
                            <span class="i-lucide-loader-circle model-row__spin" aria-hidden="true" />{{ text("check.running") }}
                        </button>
                    </Tooltip>
                    <Popover v-else-if="failed !== null" :open="detailOpen" side="bottom" align="end" @update:open="(value: boolean) => (detailOpen = value)">
                        <template #trigger>
                            <button type="button" class="model-row__result model-row__result--failed nb-ui-focus-ring" :aria-label="text('check.failedOf', {name: model.name})" data-check-failed>
                                <span class="i-lucide-circle-alert" aria-hidden="true" />{{ text("check.failed") }}
                            </button>
                        </template>
                        <div class="model-row__detail" data-check-detail>
                            <strong>{{ text("check.failedAt", {time: checkedAt}) }}</strong>
                            <p>{{ failedReason }}</p>
                            <code v-if="failed.raw !== ''">{{ failed.raw }}</code>
                            <div class="model-row__detail-actions">
                                <Button size="sm" variant="secondary" icon-class="i-lucide-play" :disabled="disabled" @click="retry">{{ text("check.retry") }}</Button>
                                <Button v-if="failed.kind === 'auth'" size="sm" variant="ghost" :disabled="disabled" @click="goToKey">{{ text(isLogin ? "check.goToRelogin" : "check.goToKey") }}</Button>
                            </div>
                        </div>
                    </Popover>
                    <Tooltip v-else-if="check.status === 'unknown'" :text="text('check.unknown')">
                        <span class="i-lucide-circle-help model-row__unknown" role="img" :aria-label="text('check.unknown')" data-check-unknown />
                    </Tooltip>
                    <Tooltip v-else-if="check.status === 'done'" :text="text('check.okAt', {time: checkedAt})">
                        <span class="model-row__result model-row__result--ok" data-check-ok><span class="i-lucide-check" aria-hidden="true" />{{ text("check.ok") }}</span>
                    </Tooltip>
                </span>
            </div>

            <div class="model-row__caps">
                <CapabilityIcons :vision="model.vision" :reasoning="model.reasoning" :efforts="model.efforts" />
            </div>

            <span class="model-row__window" :class="{'model-row__window--empty': model.contextWindow === null}" data-model-window>{{ windowLabel }}</span>

            <span class="model-row__price" data-model-price>{{ priceColumn }}</span>

            <span class="model-row__actions">
                <Tooltip :text="text('models.checkTip')">
                    <IconButton size="xs" icon-class="i-lucide-play" :aria-label="text('models.check', {name: model.name})" :disabled="disabled || !model.enabled || check?.status === 'running'" @click="emit('check')" />
                </Tooltip>
                <Tooltip :text="text('models.editTip')">
                    <IconButton size="xs" icon-class="i-lucide-settings-2" :aria-label="text('models.edit', {name: model.name})" :disabled="disabled" @click="emit('edit')" />
                </Tooltip>
            </span>
        </div>

        <div v-if="confirming" class="model-row__confirm" role="alert" data-model-confirm>
            <span>{{ text("models.confirmDisable", {roles: roles.join("、")}) }}</span>
            <Button size="sm" variant="ghost" @click="confirming = false">{{ text("models.cancel") }}</Button>
            <Button size="sm" variant="danger" :disabled="disabled" @click="confirmDisable">{{ text("models.confirmDisableAction") }}</Button>
        </div>
    </li>
</template>

<style scoped>
.model-row {
    min-width: 0;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.model-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

/* 与上方的列标签行共用 `--model-cols` 轨道，保证每列垂直对齐。 */
.model-row__main {
    display: grid;
    height: 36px;
    grid-template-columns: var(--model-cols, 36px minmax(0, 1fr) 44px 54px 88px 56px);
    align-items: center;
    gap: var(--space-3);
    padding-inline: var(--space-2);
}

.model-row__switch {
    display: flex;
    align-items: center;
}

.model-row__switch-wrap {
    display: inline-flex;
}

.model-row__ident {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
}

.model-row__identity {
    display: inline-flex;
    min-width: 0;
    flex: 0 1 auto;
    align-items: baseline;
    gap: var(--space-2);
    overflow: hidden;
}

.model-row__name {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-main);
}

.model-row--off .model-row__name {
    color: var(--text-muted);
}

.model-row__id {
    min-width: 0;
    flex: 0 2 auto;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 18px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-muted);
}

.model-row__tip {
    display: block;
}

.model-row__tag {
    flex-shrink: 0;
    padding: 0 6px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    line-height: 18px;
    color: var(--accent-text);
    white-space: nowrap;
    user-select: none;
}

.model-row__tag--muted {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-secondary);
}

.model-row__tag--info {
    background: color-mix(in srgb, var(--status-info) 12%, transparent);
    color: var(--status-info);
}

.model-row-fade-enter-active,
.model-row-fade-leave-active {
    transition-property: opacity;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.model-row-fade-enter-from,
.model-row-fade-leave-to {
    opacity: 0;
}

.model-row__warn {
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--status-warning);
    white-space: nowrap;
}

.model-row__fill {
    flex-shrink: 0;
}

.model-row__status {
    display: inline-flex;
    flex-shrink: 0;
}

.model-row__result {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-1);
    border: 0;
    border-radius: var(--radius-inline);
    background: none;
    font: inherit;
    font-size: var(--text-xs);
    line-height: 20px;
    color: var(--text-muted);
    white-space: nowrap;
}

button.model-row__result {
    cursor: pointer;
}

.model-row__result--ok {
    color: var(--status-success);
}

.model-row__result--failed {
    color: var(--status-danger);
}

.model-row__unknown {
    color: var(--text-muted);
}

.model-row__spin {
    animation: model-row-spin 1s linear infinite;
}

@keyframes model-row-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .model-row__spin {
        animation: none;
    }
}

.model-row__caps {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.model-row__window {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--text-secondary);
    white-space: nowrap;
}

.model-row__window--empty {
    color: var(--text-muted);
}

.model-row__price {
    overflow: hidden;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}

/* 检测与编辑按钮常驻可见（非悬停时低透明度，不再 opacity: 0 隐身）。 */
.model-row__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
}

.model-row__actions :deep(button) {
    opacity: 0.68;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.model-row:hover .model-row__actions :deep(button),
.model-row:focus-within .model-row__actions :deep(button) {
    opacity: 1;
}

.model-row__detail {
    display: flex;
    max-width: 320px;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    font-size: var(--text-sm);
}

.model-row__detail p {
    margin: 0;
    color: var(--text-secondary);
}

.model-row__detail code {
    max-width: 100%;
    max-height: 160px;
    padding: var(--space-2);
    overflow: auto;
    overflow-wrap: anywhere;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.model-row__detail-actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.model-row__confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    padding: 0 var(--space-3) var(--space-3);
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.model-row__confirm > span {
    flex: 1 1 100%;
}

@container (max-width: 580px) {
    .model-row__id,
    .model-row__price {
        display: none;
    }
}

@container (max-width: 400px) {
    .model-row__caps,
    .model-row__window {
        display: none;
    }
}
</style>
