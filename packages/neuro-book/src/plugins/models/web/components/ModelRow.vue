<script setup lang="ts">
import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {Button, IconButton, Popover, Switch, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import type {CheckState} from "../models-store";
import {priceText, tokensText, useModelsText} from "../text";
import CapabilityIcons from "./CapabilityIcons.vue";

/**
 * 服务商详情里的一行模型（docs/specs/models/settings-pages.md 输出 6 到 8）：启用开关、名称、能力、淡色的窗口与单价、检测状态、
 * 检测与编辑。停用被角色用着的模型时先在行内确认。
 */
const props = withDefaults(defineProps<{
    model: ModelRowData;
    check?: CheckState;
    /** 绑着这个模型的角色名。 */
    roles?: readonly string[];
    disabled?: boolean;
}>(), {check: undefined, roles: () => [], disabled: false});

const emit = defineEmits<{
    (e: "toggle", enabled: boolean): void;
    (e: "check"): void;
    /** 取消这个模型进行中的检测（点转圈）。 */
    (e: "cancel"): void;
    (e: "edit"): void;
}>();

const text = useModelsText();
const confirming = ref(false);
const detailOpen = ref(false);
const incomplete = computed(() => props.model.status === "incomplete");
const missing = computed(() => props.model.status === "missing");
/** 目录里有、但不能当对话模型发（v1 留下的 Bedrock、Cursor 这类，或图片生成模型）。 */
const unsupported = computed(() => props.model.status === "unsupported");

function toggle(enabled: boolean): void {
    if (!enabled && props.roles.length > 0) {
        confirming.value = true;
        return;
    }
    emit("toggle", enabled);
}

function confirmDisable(): void {
    confirming.value = false;
    emit("toggle", false);
}

const failed = computed(() => (props.check?.status === "done" && !props.check.result.ok ? props.check.result : null));
const failedReason = computed(() => {
    if (failed.value === null) return "";
    const kind = failed.value.kind;
    // 网络出口选不出路：比“本机这边的问题”具体，告诉用户去改代理（docs/specs/network/egress.md）。
    const code = failed.value.code;
    if (kind === "local" && (code === "proxy-unsupported" || code === "proxy-invalid" || code === "proxy-unreadable")) return text(`check.proxy.${code}`);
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
</script>

<template>
    <li ref="root" class="model-row" :data-model-row="model.id">
        <div class="model-row__main">
            <Tooltip :text="text('models.incompleteTip')" :disabled="!incomplete">
                <span class="model-row__switch">
                    <Switch :model-value="model.enabled" size="sm" :aria-label="text('models.enable', {name: model.name})" :disabled="disabled || (incomplete && !model.enabled)" @update:model-value="toggle" />
                </span>
            </Tooltip>
            <span class="model-row__name">{{ model.name }}<span v-if="model.name !== model.id" class="model-row__id">{{ model.id }}</span></span>
            <span v-for="role in roles" :key="role" class="model-row__role">{{ role }}</span>
            <span v-if="model.overridden.length > 0" class="model-row__role" data-model-edited>{{ text("models.edited") }}</span>
            <span v-else-if="model.origin === 'manual'" class="model-row__role" data-model-manual>{{ text("models.manual") }}</span>
            <!-- 服务商的列表里没有、用户配置过的：照用，只标出来（docs/specs/models/service.md 输出 9）。 -->
            <Transition name="model-row-fade">
                <span v-if="model.unlisted" class="model-row__role" data-model-unlisted>{{ text("models.unlisted") }}</span>
            </Transition>
            <CapabilityIcons :vision="model.vision" :reasoning="model.reasoning" :efforts="model.efforts" />
            <span v-if="missing" class="model-row__warn">{{ text("models.missing") }}</span>
            <span v-else-if="unsupported" class="model-row__warn" data-model-unsupported>{{ text("models.unsupported") }}</span>
            <!-- 缺窗口的行里就地补：点了打开编辑对话框、焦点在“上下文窗口”（settings-pages.md 输出 22）。 -->
            <button v-else-if="incomplete" type="button" class="model-row__warn model-row__warn--action nb-ui-focus-ring" :aria-label="text('models.incompleteOf', {name: model.name})" :disabled="disabled" data-model-fill-window @click="emit('edit')">{{ text("models.incomplete") }}</button>
            <template v-else>
                <span class="model-row__fact">{{ model.contextWindow === null ? "" : tokensText(model.contextWindow) }}</span>
                <span class="model-row__fact model-row__fact--price">{{ priceText(text, model.price) }}</span>
            </template>
            <span class="model-row__status">
                <Tooltip v-if="check?.status === 'running'" :text="text('check.cancel', {name: model.name})">
                    <button type="button" class="model-row__cancel nb-ui-focus-ring" :aria-label="text('check.cancel', {name: model.name})" data-check-cancel @click="emit('cancel')">
                        <span class="i-lucide-loader-circle model-row__spin" aria-hidden="true" />
                    </button>
                </Tooltip>
                <Popover v-else-if="failed !== null" :open="detailOpen" side="bottom" align="end" @update:open="(value: boolean) => (detailOpen = value)">
                    <template #trigger>
                        <button type="button" class="model-row__failed nb-ui-focus-ring" :aria-label="text('check.failedOf', {name: model.name})" data-check-failed>
                            <span class="i-lucide-circle-alert" aria-hidden="true" />
                        </button>
                    </template>
                    <div class="model-row__detail" data-check-detail>
                        <strong>{{ text("check.failedAt", {time: checkedAt}) }}</strong>
                        <p>{{ failedReason }}</p>
                        <code v-if="failed.raw !== ''">{{ failed.raw }}</code>
                        <Button size="sm" variant="secondary" icon-class="i-lucide-play" @click="retry">{{ text("check.retry") }}</Button>
                    </div>
                </Popover>
                <Tooltip v-else-if="check?.status === 'unknown'" :text="text('check.unknown')">
                    <span class="i-lucide-circle-help model-row__unknown" role="img" :aria-label="text('check.unknown')" data-check-unknown />
                </Tooltip>
                <Tooltip v-else-if="check?.status === 'done'" :text="text('check.okAt', {time: checkedAt})">
                    <span class="i-lucide-circle-check model-row__ok" role="img" :aria-label="text('check.okAt', {time: checkedAt})" data-check-ok />
                </Tooltip>
            </span>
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
            <Button size="sm" variant="danger" @click="confirmDisable">{{ text("models.confirmDisableAction") }}</Button>
        </div>
    </li>
</template>

<style scoped>
.model-row {
    border-bottom: var(--border-w) solid var(--divider);
}

.model-row__main {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding-block: var(--space-3);
}

.model-row__switch {
    display: inline-flex;
}

.model-row__name {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: baseline;
    gap: var(--space-2);
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    text-overflow: ellipsis;
}

.model-row__id {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.model-row__role {
    flex-shrink: 0;
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    color: var(--accent-text);
}

.model-row__fact {
    flex-shrink: 0;
    width: 44px;
    font-size: var(--text-xs);
    text-align: right;
    color: var(--text-muted);
}

.model-row__fact--price {
    width: 84px;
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
}

/* 按钮形态的警示：去掉按钮的底与边，悬停加下划线表示能点。 */
.model-row__warn--action {
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
}

.model-row__warn--action:hover:not(:disabled) {
    text-decoration: underline;
}

.model-row__warn--action:disabled {
    cursor: not-allowed;
}

.model-row__status {
    display: inline-flex;
    width: 16px;
    flex-shrink: 0;
    justify-content: center;
}

.model-row__ok {
    color: var(--status-success);
}

.model-row__unknown {
    color: var(--text-muted);
}

.model-row__spin {
    color: var(--text-muted);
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

.model-row__cancel {
    display: inline-flex;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: pointer;
}

.model-row__failed {
    display: inline-flex;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--status-danger);
    cursor: pointer;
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

.model-row__actions {
    display: flex;
    flex-shrink: 0;
    gap: var(--space-1);
}

/* 页面窄（容器是 ProvidersPage 的根）：窗口与单价让位给名称，进编辑对话框与“全部模型”里看。 */
@container (max-width: 480px) {
    .model-row__fact {
        display: none;
    }
}

.model-row__confirm {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0 0 var(--space-3) var(--space-8);
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.model-row__confirm > span {
    flex: 1;
}
</style>
