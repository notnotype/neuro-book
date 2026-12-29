<script setup lang="ts">
import type {ModelRow as ModelRowData} from "@notnotype/nb-models/contract";
import {Button, IconButton, Popover, Switch, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import type {CheckState} from "../models-store";
import {priceText, tokensText, useModelsText} from "../text";
import CapabilityIcons from "./CapabilityIcons.vue";

/**
 * 服务商详情里的单行模型（同名 .md，docs/specs/models/settings-pages.md 输出 6 到 8、22）：
 * 38px 舒展无行间横线单行：先看到模型显示名，其后紧跟浅一档、小一号的短 id（由外层去掉与分组重复的前缀；
 * 完整放不下时整段隐藏不出现半截省略号，悬停提示与编辑仍给完整 id），
 * 视觉退后的 CapabilityIcons、上下文窗口与单价，悬停/聚焦现身的测试与编辑按钮，以及与全站同色的 nb-ui Switch 开关。
 * 停用被角色用着的模型时先在行内确认。
 */
const props = withDefaults(defineProps<{
    model: ModelRowData;
    check?: CheckState;
    /** 绑着这个模型的角色名。 */
    roles?: readonly string[];
    /** 展示用短 id（如已去掉分组重复前缀的 `claude-opus-5.6`）；缺省用完整 `model.id`。 */
    displayId?: string;
    /** 外层整张表批量测量后决定本行是否隐藏短 id（单行不自建 ResizeObserver）。 */
    hideId?: boolean;
    /** 所属服务商是登录型订阅账号（`key.kind === "login"`）：单价列与提示写“订阅包含”。 */
    includedInPlan?: boolean;
    /** 所属服务商是登录型：测模型鉴权失败时改写登录失效与“去重新登录”。 */
    isLogin?: boolean;
    /** 计费方式轻提示（如硅基流动 `Pro/` 模型的“仅扣充值余额，不可用赠送代金券”），为空时不显示。 */
    billingHint?: string;
    disabled?: boolean;
}>(), {check: undefined, roles: () => [], displayId: "", hideId: false, includedInPlan: false, isLogin: false, billingHint: "", disabled: false});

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

/** 短 id 与显示名完全相同时（例如 `o4-mini`）不重复写两遍。 */
const shownId = computed(() => {
    const value = props.displayId !== "" ? props.displayId : props.model.id;
    return value === props.model.name ? "" : value;
});
const hasTags = computed(() => props.roles.length > 0 || props.model.overridden.length > 0 || props.model.origin === "manual" || props.model.unlisted || props.billingHint !== "");

/** 缺上下文窗口时已有“缺上下文窗口”行内按钮提醒，不再多排短横线。 */
const windowLabel = computed(() => (props.model.contextWindow === null ? "" : tokensText(props.model.contextWindow)));
/** 单价列：登录型订阅服务商写“订阅包含”；没有单价时留空不排一整列短横线（悬停提示里仍写“单价未知”）。 */
const priceColumn = computed(() => {
    if (props.includedInPlan) return text("models.priceIncluded");
    return props.model.price === null ? "" : priceText(text, props.model.price);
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
            <div class="model-row__ident">
                <Tooltip>
                    <span class="model-row__identity">
                        <span class="model-row__name">{{ model.name }}</span>
                        <span
                            v-if="shownId !== ''"
                            class="model-row__id"
                            :class="{'model-row__id--hidden': hideId}"
                            :aria-hidden="hideId ? 'true' : undefined"
                            data-model-id
                        >{{ shownId }}</span>
                    </span>
                    <template #content>
                        <span v-if="incomplete" class="model-row__tip">{{ text("models.incompleteTip") }}</span>
                        <span v-if="billingHint !== ''" class="model-row__tip">{{ billingHint }}</span>
                        <span class="model-row__tip" data-model-facts>{{ facts }}</span>
                    </template>
                </Tooltip>
                <span v-if="hasTags" class="model-row__tags">
                    <span v-for="role in roles" :key="role" class="model-row__tag">{{ role }}</span>
                    <span v-if="model.overridden.length > 0" class="model-row__tag model-row__tag--muted" data-model-edited>{{ text("models.edited") }}</span>
                    <span v-else-if="model.origin === 'manual'" class="model-row__tag model-row__tag--muted" data-model-manual>{{ text("models.manual") }}</span>
                    <!-- 服务商的列表里没有、用户配置过的：照用，只标出来（docs/specs/models/service.md 输出 9）。 -->
                    <Transition name="model-row-fade">
                        <span v-if="model.unlisted" class="model-row__tag model-row__tag--info" data-model-unlisted>{{ text("models.unlisted") }}</span>
                    </Transition>
                    <span v-if="billingHint !== ''" class="model-row__tag model-row__tag--warn" :title="billingHint" data-model-billing-hint>{{ billingHint }}</span>
                </span>
                <span v-if="missing" class="model-row__warn" :title="text('models.missing')">{{ text("models.missing") }}</span>
                <span v-else-if="unsupported" class="model-row__warn" :title="text('models.unsupported')" data-model-unsupported>{{ text("models.unsupported") }}</span>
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

            <span class="model-row__window" data-model-window>{{ windowLabel }}</span>

            <span class="model-row__price" data-model-price>{{ priceColumn }}</span>

            <span class="model-row__actions">
                <Tooltip :text="text('models.checkTip')">
                    <IconButton size="xs" icon-class="i-lucide-play" :aria-label="text('models.check', {name: model.name})" :disabled="disabled || !model.enabled || check?.status === 'running'" @click="emit('check')" />
                </Tooltip>
                <Tooltip :text="text('models.editTip')">
                    <IconButton size="xs" icon-class="i-lucide-settings-2" :aria-label="text('models.edit', {name: model.name})" :disabled="disabled" @click="emit('edit')" />
                </Tooltip>
            </span>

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
        </div>

        <div v-if="confirming" class="model-row__confirm" role="alert" data-model-confirm>
            <span>{{ text("models.confirmDisable", {roles: roles.join("、")}) }}</span>
            <Button size="sm" variant="ghost" @click="confirming = false">{{ text("models.cancel") }}</Button>
            <Button size="sm" variant="danger" :disabled="disabled" @click="confirmDisable">{{ text("models.confirmDisableAction") }}</Button>
        </div>
    </li>
</template>

<style scoped>
/* 同级模型行之间不画横线，靠圆角悬停底色、行距与对齐区分（design-language.md“线只表示这里换了一节”）。 */
.model-row {
    min-width: 0;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.model-row:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

/* 与外层列轨共用 `--model-cols`：左侧 20px 内缩与品牌组头文字齐平（箭头挂在外侧）；名字最先入眼，元数据明显轻一档。 */
.model-row__main {
    display: grid;
    height: 38px;
    grid-template-columns: var(--model-cols, minmax(0, 1fr) 34px 40px 76px 50px 32px);
    align-items: center;
    gap: 8px;
    padding: 0 8px 0 20px;
}

.model-row__switch {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.model-row__switch-wrap {
    display: inline-flex;
}

.model-row__ident {
    position: relative;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
}

/* 窄栏下保住模型名可读宽度（至少 96px 或占列宽 55%），多标签先让位不把名字挤成 0px。 */
.model-row__identity {
    position: relative;
    display: inline-flex;
    min-width: min(96px, 55%);
    max-width: 100%;
    flex: 0 1 auto;
    align-items: baseline;
    gap: 6px;
    overflow: hidden;
}

/* 显示名优先完整呈现（仅自身超宽时兜底省略）；短 id 绝不半截省略，宽度不够时由 `model-row__id--hidden` 整段收起。 */
.model-row__name {
    max-width: 100%;
    flex: 0 1 auto;
    min-width: 0;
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
    font-weight: var(--weight-normal);
}

.model-row__id {
    flex: 0 0 auto;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 18px;
    white-space: nowrap;
    color: color-mix(in srgb, var(--text-muted) 88%, transparent);
    transition: color var(--motion-fast) var(--ease-layout);
}

.model-row:hover .model-row__id,
.model-row:focus-within .model-row__id {
    color: var(--text-secondary);
}

.model-row--off .model-row__id {
    color: color-mix(in srgb, var(--text-muted) 82%, transparent);
}

.model-row__id--hidden {
    position: absolute;
    left: 0;
    top: 0;
    visibility: hidden;
    pointer-events: none;
}

.model-row__tip {
    display: block;
}

/* 角色与属性小标一律用克制中性墨灰底（house-style.md 第 8 条）；单枚小标保持完整不被长模型名压碎，多标签超过 45% 才收缩以保住模型名最小宽度。 */
.model-row__tags {
    display: inline-flex;
    min-width: 0;
    max-width: 45%;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-2);
    overflow: hidden;
}

.model-row__tag {
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 6px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 6.5%, transparent);
    font-size: var(--text-2xs);
    line-height: 18px;
    color: var(--text-secondary);
    white-space: nowrap;
    user-select: none;
}

.model-row__tag--muted {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
    color: var(--text-muted);
}

.model-row__tag--info {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.model-row__tag--warn {
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    color: var(--status-warning);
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
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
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

/* 能力图标、窗口、单价三列在静止态明显轻于模型名，一眼先看模型名；悬停或聚焦本行时略显清晰。 */
.model-row__caps {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    opacity: 0.5;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.model-row__caps :deep(.capability-icons__icon) {
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.model-row:hover .model-row__caps,
.model-row:focus-within .model-row__caps {
    opacity: 0.92;
}

.model-row:hover .model-row__caps :deep(.capability-icons__icon),
.model-row:focus-within .model-row__caps :deep(.capability-icons__icon) {
    color: var(--text-secondary);
}

.model-row--off .model-row__caps {
    opacity: 0.3;
}

.model-row__window {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--text-muted);
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

.model-row__price {
    overflow: hidden;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.model-row:hover .model-row__window,
.model-row:focus-within .model-row__window,
.model-row:hover .model-row__price,
.model-row:focus-within .model-row__price {
    color: var(--text-secondary);
}

.model-row--off .model-row__window,
.model-row--off .model-row__price {
    color: color-mix(in srgb, var(--text-muted) 84%, transparent);
}

/* 测试与编辑：桌面精细指针平时隐退，悬停或键盘聚焦时平滑显现；触屏常显。 */
.model-row__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.model-row:hover .model-row__actions,
.model-row:focus-within .model-row__actions {
    opacity: 1;
}

@media (hover: none), (pointer: coarse) {
    .model-row__actions {
        opacity: 0.78;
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
    padding: 0 10px 10px 20px;
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.model-row__confirm > span {
    flex: 1 1 100%;
}

@container (max-width: 580px) {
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
