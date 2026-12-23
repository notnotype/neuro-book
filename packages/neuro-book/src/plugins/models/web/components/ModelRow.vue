<script setup lang="ts">
import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {Button, Checkbox, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import type {CheckState} from "../models-store";
import {priceText, tokensText, useModelsText} from "../text";

/**
 * 服务商详情里的一格模型（docs/specs/models/settings-pages.md 输出 6 到 8）：勾选即启用，后面是角色小标、要用户处理的问题与检测
 * 结果；检测与编辑在指针移上来或焦点在这一格里时出现。id、窗口与单价在名字的提示里。停用被角色用着的模型时先在格内确认。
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

/** 名字的提示：id、上下文窗口、单价；窗口不明的不写那一段。 */
const facts = computed(() => [props.model.id, props.model.contextWindow === null ? null : tokensText(props.model.contextWindow), priceText(text, props.model.price)].filter((part) => part !== null).join(" · "));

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
            <Tooltip>
                <span class="model-row__pick">
                    <Checkbox class="model-row__check" :model-value="model.enabled" :aria-label="text('models.enable', {name: model.name})" :disabled="disabled || (incomplete && !model.enabled)" @update:model-value="toggle">
                        <span class="model-row__name">{{ model.name }}</span>
                    </Checkbox>
                </span>
                <template #content>
                    <span v-if="incomplete" class="model-row__tip">{{ text("models.incompleteTip") }}</span>
                    <span class="model-row__tip" data-model-facts>{{ facts }}</span>
                </template>
            </Tooltip>
            <span v-for="role in roles" :key="role" class="model-row__role">{{ role }}</span>
            <span v-if="model.overridden.length > 0" class="model-row__role" data-model-edited>{{ text("models.edited") }}</span>
            <span v-else-if="model.origin === 'manual'" class="model-row__role" data-model-manual>{{ text("models.manual") }}</span>
            <!-- 服务商的列表里没有、用户配置过的：照用，只标出来（docs/specs/models/service.md 输出 9）。 -->
            <Transition name="model-row-fade">
                <span v-if="model.unlisted" class="model-row__role" data-model-unlisted>{{ text("models.unlisted") }}</span>
            </Transition>
            <span v-if="missing" class="model-row__warn">{{ text("models.missing") }}</span>
            <span v-else-if="unsupported" class="model-row__warn" data-model-unsupported>{{ text("models.unsupported") }}</span>
            <!-- 缺窗口的行里就地补：点了打开编辑对话框、焦点在“上下文窗口”（settings-pages.md 输出 22）。24px 高的强调色文字按钮，带图标，看得出能点。 -->
            <Button v-else-if="incomplete" size="xs" variant="accent" icon-class="i-lucide-triangle-alert" class="model-row__fill" :aria-label="text('models.incompleteOf', {name: model.name})" :disabled="disabled" data-model-fill-window @click="emit('edit')">{{ text("models.incomplete") }}</Button>
            <span class="model-row__status">
                <Tooltip v-if="check?.status === 'running'" :text="text('check.cancel', {name: model.name})">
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
                        <Button size="sm" variant="secondary" icon-class="i-lucide-play" @click="retry">{{ text("check.retry") }}</Button>
                    </div>
                </Popover>
                <Tooltip v-else-if="check?.status === 'unknown'" :text="text('check.unknown')">
                    <span class="i-lucide-circle-help model-row__unknown" role="img" :aria-label="text('check.unknown')" data-check-unknown />
                </Tooltip>
                <Tooltip v-else-if="check?.status === 'done'" :text="text('check.okAt', {time: checkedAt})">
                    <span class="model-row__result model-row__result--ok" data-check-ok><span class="i-lucide-check" aria-hidden="true" />{{ text("check.ok") }}</span>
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
    min-width: 0;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.model-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.model-row__main {
    display: flex;
    height: 36px;
    align-items: center;
    gap: var(--space-3);
    padding-inline: var(--space-3);
}

/* 名字占住剩下的宽度：整段都能点，放不下时截断。 */
.model-row__pick {
    display: flex;
    min-width: 0;
    flex: 1;
}

.model-row__check {
    min-width: 0;
    flex: 1;
}

.model-row__name {
    overflow: hidden;
    line-height: 20px;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.model-row__tip {
    display: block;
}

.model-row__role {
    flex-shrink: 0;
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    font-size: var(--text-2xs);
    color: var(--accent-text);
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

.model-row__fill {
    flex-shrink: 0;
}

.model-row__status {
    display: inline-flex;
    flex-shrink: 0;
}

/* 检测的结果：图标加几个字；进行中与失败的能点（取消、看原因），通过的只是写着。 */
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

/* 检测与编辑平时让开，移上来或键盘走到这一格时出现；位置一直留着，出现时名字不挪。没有悬停的设备上一直显示。 */
.model-row__actions {
    display: flex;
    flex-shrink: 0;
    gap: var(--space-1);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

@media (hover: hover) {
    .model-row:not(:hover, :focus-within) .model-row__actions {
        opacity: 0;
    }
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
</style>
