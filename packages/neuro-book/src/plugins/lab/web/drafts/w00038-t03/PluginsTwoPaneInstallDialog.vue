<script setup lang="ts">
/**
 * 插件页第 2 轮原型统一安装对话框：唯一的来源输入框，收全部写法
 * （文件夹、.nbook.zip、owner/repo、GitHub 地址、git+https://…#v1、市场 id）。
 *
 * - 回车或点“安装…”后触发获取；远程获取期间遮罩锁定，但保留“取消获取”（Esc 同效），
 *   取消后保留已输入文字并把焦点放回输入框；
 * - 失败原因与详情写入预留的固定高度提示区，空闲 / 获取中 / 失败三态外框尺寸稳定；
 * - 获取成功后由宿主先关本框，等待 `closed` 事件再打开统一确认框 `PluginsConfirmDialog`。
 */
import {Button, ModalDialog, Field, Input} from "@notnotype/nb-ui/components";
import type {ModalDialogCloseReason} from "@notnotype/nb-ui/components";
import {nextTick, ref, watch} from "vue";

import type {ActionFailure} from "./model";

const props = defineProps<{
    open: boolean;
    source: string;
    staging: boolean;
    error: ActionFailure | null;
    note: string;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "update:source", value: string): void;
    (event: "submit"): void;
    (event: "cancel-stage"): void;
    (event: "pick-local"): void;
    (event: "closed"): void;
}>();

const inputRef = ref<HTMLElement | {readonly $el?: HTMLElement} | null>(null);

function focusInput(): void {
    const root = inputRef.value instanceof HTMLElement ? inputRef.value : inputRef.value?.$el;
    const input = root instanceof HTMLInputElement ? root : root?.querySelector("input");
    input?.focus();
}

watch(
    () => props.error,
    (next) => {
        if (next !== null && props.open) void nextTick(focusInput);
    },
);

watch(
    () => props.staging,
    (next, prev) => {
        if (prev && !next && props.open) void nextTick(focusInput);
    },
);

function handleRequestClose(reason: ModalDialogCloseReason): void {
    if (reason === "outside") return;
    if (props.staging) {
        emit("cancel-stage");
        return;
    }
    emit("update:open", false);
}

function handleCancelClick(): void {
    if (props.staging) {
        emit("cancel-stage");
        return;
    }
    emit("update:open", false);
}

function handleSubmit(): void {
    if (props.staging) return;
    if (props.source.trim() === "") {
        focusInput();
        return;
    }
    emit("submit");
}

defineExpose({focusInput});
</script>

<template>
    <!-- 模态：安装插件需先完成来源获取或取消，成功后再无缝交接至安装确认框。 -->
    <ModalDialog :dirty="false"
        :open="open"
        size="md"
        title="安装插件"
        :close-on-overlay="false"
        :close-on-request="false"
        data-plugin-install-dialog
        @request-close="handleRequestClose"
        @closed="emit('closed')"
    >
        <form id="r2-install-plugin-form" class="install-form" @submit.prevent="handleSubmit">
            <Field label="插件来源" required>
                <Input
                    ref="inputRef"
                    :model-value="source"
                    autofocus
                    clearable
                    spellcheck="false"
                    placeholder="acme/nbook-tts、/path/to/plugin 或 git+https://…#v1"
                    :disabled="staging"
                    :aria-invalid="error !== null ? 'true' : undefined"
                    :aria-describedby="error !== null ? 'r2-install-error' : undefined"
                    data-plugin-path
                    @update:model-value="(val: string) => emit('update:source', val)"
                />
            </Field>

            <div class="install-form__aux">
                <span class="install-form__hint">
                    支持文件夹、.nbook.zip、owner/repo、GitHub 地址、git+https://…#v1
                </span>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    icon-class="i-lucide-folder-open"
                    :disabled="staging"
                    data-plugin-pick-local
                    @click="emit('pick-local')"
                >
                    选择离线包…
                </Button>
            </div>

            <div class="install-form__feedback">
                <div v-if="error !== null" id="r2-install-error" class="install-form__error" role="alert" data-plugin-install-error>
                    <p class="install-form__error-reason">
                        <span class="i-lucide-circle-alert install-form__error-icon" aria-hidden="true" />
                        <span class="select-text">{{ error.reason }}</span>
                    </p>
                    <p v-for="line in error.lines" :key="line" class="install-form__error-line select-text">
                        {{ line }}
                    </p>
                </div>
                <p v-else-if="note !== ''" class="install-form__note" role="status" data-plugin-install-note>
                    {{ note }}
                </p>
            </div>
        </form>

        <template #status>
            <span v-if="staging" class="install-form__staging" role="status" data-plugin-staging-status>
                正在获取 {{ source.trim() }}…
            </span>
        </template>

        <template #footer>
            <Button
                type="button"
                variant="secondary"
                :data-plugin-stage-cancel="staging ? '' : undefined"
                data-plugin-install-close
                @click="handleCancelClick"
            >
                {{ staging ? "取消获取" : "取消" }}
            </Button>
            <Button
                type="submit"
                form="r2-install-plugin-form"
                variant="primary"
                class="install-form__submit"
                :loading="staging"
                :disabled="!staging && source.trim() === ''"
                data-plugin-install-submit
            >
                {{ staging ? "正在获取…" : "安装…" }}
            </Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.install-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    user-select: none;
}

.install-form__aux {
    display: flex;
    min-height: var(--control-h-sm);
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
}

.install-form__hint {
    min-width: 0;
    flex: 1 1 200px;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
}

/* 预留固定高度槽位：空闲、获取中、取消与常见失败之间对话框外框不跳动。 */
.install-form__feedback {
    display: flex;
    min-height: 48px;
    max-height: 112px;
    flex-direction: column;
    justify-content: center;
    overflow-y: auto;
}

.install-form__error {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.install-form__error-reason {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
}

.install-form__error-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
}

.install-form__error-line {
    margin: 0;
    padding-left: calc(14px + var(--space-2));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.install-form__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.install-form__staging {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.install-form__submit {
    min-width: 108px;
}
</style>
