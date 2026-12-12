<script setup lang="ts">
/**
 * 收不回的操作前的确认（同名 .md）：建在 ModalDialog 上，固定 alertdialog 角色、点遮罩不关、打开时焦点在取消。
 *
 * 不用 Reka 的 AlertDialog 原语：它的确认按钮点了就关，框里等不了结果、也写不了失败原因（`run` 要的正是这个）。
 * 关闭全由这里决定（ModalDialog 的 `closeOnRequest=false`），所以 `update:open(false)` 先于 `confirm`、`cancel`、
 * `alternate` 发出，与换底座之前的先后相同。
 *
 * 与 ModalDialog 互相导入（它的放弃确认是本组件）：两边只在渲染时用到对方，顶层代码不要引用对方导出的值，否则按导入
 * 先后会读到还没初始化的模块。
 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {reportUnexpectedError} from "../../report-error";
import {useUiText} from "../../text-port";
import Button from "../controls/Button.vue";
import type {Tone} from "../shared-types";
import ModalDialog from "./ModalDialog.vue";
import type {ModalDialogCloseReason} from "./ModalDialog.vue";

/** `danger`：确认按钮用危险样式；`neutral`：用主按钮样式。 */
export type AlertDialogTone = Extract<Tone, "danger" | "neutral">;
export type AlertDialogSize = "default" | "wide";

/** `wide` 的像素宽：比 default 的 420 宽一档，正文放得下一行带标签的属性。 */
const WIDE_PX = 480;

const props = withDefaults(defineProps<{
    /** 受控的打开态：组件只发 `update:open`，自己不翻转。 */
    open: boolean;
    title: string;
    description?: string;
    /** 确认按钮写这一步做什么（“删除”“吊销”）；没有缺省的“确定”。 */
    confirmLabel: string;
    cancelLabel?: string;
    tone?: AlertDialogTone;
    /** 第三个出口（例如“不保存”旁边的“另存一份”）：点了先关再发 `alternate`。 */
    alternateLabel?: string;
    /** `wide`：480 宽，正文里有一小块属性行（版本、来源）或较长的提醒时用；按钮仍平分整行。默认 `default`（420）。 */
    size?: AlertDialogSize;
    /**
     * 给了就在框里等结果：resolve `null` 关闭；resolve 字符串留着，并把它写在正文里；reject 写通用的失败文字，
     * 错误交给 `reportError`。宿主应自己 catch、按错误码交回给人看的原因。
     */
    run?: () => Promise<string | null>;
}>(), {
    description: "",
    cancelLabel: undefined,
    tone: "danger",
    alternateLabel: undefined,
    size: "default",
    run: undefined,
});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    /** 没给 `run` 时点确认发出（先关再发）；给了 `run` 时不发，结果由 `run` 自己处理。 */
    (e: "confirm"): void;
    (e: "cancel"): void;
    (e: "alternate"): void;
    (e: "closed"): void;
}>();

const text = useUiText();
const cancelText = computed(() => props.cancelLabel ?? text("alertDialog.cancel"));

/** `run` 进行中：按钮停用、Esc 不关（经 ModalDialog 的 `busy`）。 */
const running = ref(false);
/** 写在正文里的失败原因；空串表示没有。 */
const failure = ref("");
/**
 * 每次打开、关闭与卸载都换一个号：`run` 完成时号已经变了，说明这次的结果作废（宿主中途关掉了它，或它已卸载），
 * 不再改界面、不再发事件。失败照样交给 `reportError`，不因作废而吞掉。
 */
let attempt = 0;

watch(() => props.open, (open) => {
    attempt += 1;
    // 只在重开时清：关的那一下还在播退场动画，失败文字跟着淡出，不在半途消失。
    if (open) {
        running.value = false;
        failure.value = "";
    }
});
onBeforeUnmount(() => {
    attempt += 1;
});

/** 先关再发事件：宿主在事件里读到的打开态已经是关。 */
function closeWith(event: "confirm" | "cancel" | "alternate" | null): void {
    emit("update:open", false);
    if (event === "confirm") emit("confirm");
    else if (event === "cancel") emit("cancel");
    else if (event === "alternate") emit("alternate");
}

/**
 * 取消按钮与 Escape 都是取消：先关再发 `cancel`。ModalDialog 在 busy 时不发关闭请求；点遮罩已关掉（closeOnOverlay=false），
 * 关闭按钮不画，所以只有这两种。宿主在 `cancel` 里答复“不做了”，不用再从 `update:open(false)` 里猜是不是 Escape。
 */
function onRequestClose(_reason: ModalDialogCloseReason): void {
    closeWith("cancel");
}

function onConfirm(): void {
    if (running.value) return;
    if (props.run === undefined) {
        closeWith("confirm");
        return;
    }
    void execute(props.run);
}

async function execute(run: () => Promise<string | null>): Promise<void> {
    attempt += 1;
    const mine = attempt;
    running.value = true;
    failure.value = "";
    let outcome: string | null;
    try {
        outcome = await run();
    } catch (error) {
        reportUnexpectedError(error);
        if (mine !== attempt) return;
        running.value = false;
        failure.value = text("alertDialog.failed");
        return;
    }
    if (mine !== attempt) return;
    running.value = false;
    if (outcome === null) closeWith(null);
    else failure.value = outcome;
}
</script>

<template>
    <!-- 挡页面：确认，收不回的操作前问一句（ui-development-spec 的“4.2 同类零件的分工”）。 -->
    <ModalDialog
        :open="props.open"
        :title="props.title"
        size="default"
        :width="props.size === 'wide' ? WIDE_PX : undefined"
        footer-fill
        role="alertdialog"
        class="nb-ui-dialog-surface--compact"
        :close-on-overlay="false"
        :close-on-request="false"
        :dirty="false"
        :busy="running"
        initial-focus="[data-alert-cancel]"
        @request-close="onRequestClose"
        @closed="emit('closed')"
    >
        <template v-if="props.description || $slots.description" #description>
            <slot name="description">{{ props.description }}</slot>
        </template>
        <Transition name="nb-alert-dialog-failure">
            <div v-if="failure !== ''" class="nb-alert-dialog__failure">
                <div class="min-h-0 overflow-hidden">
                    <p role="alert" class="nb-alert-dialog__failure-text m-0 flex items-start gap-1.5 text-[var(--status-danger)] select-text" data-alert-failure>
                        <span class="i-lucide-circle-alert mt-[0.2em] h-3.5 w-3.5 shrink-0" aria-hidden="true"></span>
                        <span>{{ failure }}</span>
                    </p>
                </div>
            </div>
        </Transition>
        <template #footer="{cancel}">
            <div class="nb-alert-dialog__actions">
                <Button variant="secondary" class="nb-alert-dialog__action" :disabled="running" data-alert-cancel @click="cancel">{{ cancelText }}</Button>
                <Button v-if="props.alternateLabel !== undefined" variant="secondary" class="nb-alert-dialog__action" :disabled="running" data-alert-alternate @click="closeWith('alternate')">{{ props.alternateLabel }}</Button>
                <Button :variant="props.tone === 'danger' ? 'danger' : 'primary'" class="nb-alert-dialog__action" :loading="running" data-alert-confirm @click="onConfirm">{{ props.confirmLabel }}</Button>
            </div>
        </template>
    </ModalDialog>
</template>

<style scoped>
/*
 * 按钮放得下时等宽排一行；名字长（英文、三个出口）放不下时折到下一行并铺满，不溢出框。等宽靠从 0 长起（flex-basis 0），
 * 不窄于自己的字靠 min-width: fit-content（它不超过可用宽度，单个名字比框还长时才截断）。
 */
.nb-alert-dialog__actions {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
}
.nb-alert-dialog__action {
    flex: 1 1 0;
    min-width: fit-content;
}

/* 失败原因是后来补上的一段：出现与消失时高度从 0 展开（grid 的 0fr 到 1fr）并淡入淡出，框不一下子跳高，按钮不在指针下跳开。 */
.nb-alert-dialog__failure {
    display: grid;
    grid-template-rows: 1fr;
}
.nb-alert-dialog-failure-enter-active,
.nb-alert-dialog-failure-leave-active {
    transition: grid-template-rows var(--motion-layout) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}
.nb-alert-dialog-failure-enter-from,
.nb-alert-dialog-failure-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}
/* 说明与失败原因之间留一档，留在收起的那一层里，跟着一起收掉。 */
.nb-alert-dialog__failure:not(:first-child) .nb-alert-dialog__failure-text {
    padding-top: var(--space-3);
}
</style>
