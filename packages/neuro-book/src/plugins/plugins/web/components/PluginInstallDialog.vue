<script setup lang="ts">
/**
 * 安装对话框（同名 .md 的“安装对话框”）：一个来源输入框收全部写法（文件夹、`.nbook.zip`、owner/repo、GitHub 地址、
 * `git+https://…#v1`），也能选文件夹上传。
 *
 * - 提交后远程来源要先取得：这期间提交按钮换成 `data-plugin-staging`，点它（或取消、Esc）放弃获取，已输入的文字保留，
 *   焦点回到输入框；上传文件夹期间同样不能再提交，状态行写上传进度；
 * - 失败写在固定高度的提示区（`data-plugin-problem`），空闲、获取中、失败三态外框不跳动；
 * - 取得成功后由页面先关本框，等 `closed` 事件再打开确认框，两个模态不叠放；
 * - 来源是外部链接预填的（`fromLink`，docs/specs/runtime/plugin-sources.md 输出 23）：框里的预留位置写一行提示，焦点在“取消”上而不是输入框，
 *   外部网页把窗口抢到前台的那一刻用户可能正在打字，一个回车不能直接发出获取请求。`fromLink` 说明的是“这个框由外部链接打开”，
 *   由页面在框关闭时收回；用户改了输入它仍然为真。
 */
import {Button, Field, Input, ModalDialog} from "@notnotype/nb-ui/components";
import type {ModalDialogCloseReason} from "@notnotype/nb-ui/components";
import {nextTick, ref, shallowRef, watch} from "vue";

import {usePluginsText} from "../text";

export interface InstallProblem {
    readonly serial: number;
    readonly code: string;
    readonly reason: string;
    readonly lines: ReadonlyArray<string>;
}

const props = defineProps<{
    open: boolean;
    source: string;
    /** 远程来源在取得。 */
    staging: boolean;
    /** 文件夹在收集、上传（百分比）；没有为 null。 */
    uploadPercent: number | null;
    /** 别的写操作在进行：不能提交。 */
    blocked: boolean;
    problem: InstallProblem | null;
    /** 页面给了上传客户端：显示“选择文件夹…”。 */
    canUpload: boolean;
    /** 输入框里的来源是外部链接预填的：写一行提示，初始焦点在“取消”。 */
    fromLink?: boolean;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "update:source", value: string): void;
    (event: "submit"): void;
    (event: "cancel-stage"): void;
    (event: "folder-picked", files: ReadonlyArray<File>): void;
    (event: "closed"): void;
}>();

const text = usePluginsText();
const inputRef = ref<HTMLElement | {readonly $el?: HTMLElement} | null>(null);
const folderInput = shallowRef<HTMLInputElement | null>(null);
const cancelRef = ref<{readonly $el?: Element} | null>(null);

function focusInput(): void {
    const root = inputRef.value instanceof HTMLElement ? inputRef.value : inputRef.value?.$el;
    const input = root instanceof HTMLInputElement ? root : root?.querySelector("input");
    input?.focus();
}

function focusCancel(): void {
    const element = cancelRef.value?.$el;
    if (element instanceof HTMLElement) element.focus();
}

// 外部链接预填后焦点落在“取消”有两条路，分工如下，两条都要留：
// - 框从关到开（首次挂载）：由模板上的 `initial-focus` 在对话框打开时声明式地放焦点；
// - 框已经开着（里面没有输入）时来链接：不会再有“打开”，`initial-focus` 管不到，由这个 watch 把焦点移过去。
// 冷打开时这个 watch 也会触发，恰好后于对话框的自动聚焦而覆盖它；这只是时序巧合，不能当成可以省掉 `initial-focus` 的理由。
watch(() => props.fromLink, (next) => {
    if (next === true && props.open) void nextTick(focusCancel);
});
// 失败或取消获取之后输入框重新可用：焦点放回去，键盘用户马上能改。
watch(() => props.problem, (next) => {
    if (next !== null && props.open) void nextTick(focusInput);
});
watch(() => props.staging, (next, previous) => {
    if (previous && !next && props.open) void nextTick(focusInput);
});

const working = (): boolean => props.staging || props.uploadPercent !== null;

function close(): void {
    // 获取中的取消是放弃获取，框留着；上传中不能放弃（请求已发出），框也留着。
    if (props.staging) emit("cancel-stage");
    else if (props.uploadPercent === null) emit("update:open", false);
}

function onRequestClose(reason: ModalDialogCloseReason): void {
    if (reason === "outside") return;
    close();
}

function submit(): void {
    if (working() || props.blocked) return;
    if (props.source.trim() === "") {
        focusInput();
        return;
    }
    emit("submit");
}

/** `webkitdirectory` 是非标准属性（Chrome、Edge、Firefox、Safari 都支持），Vue 的 input 属性类型里没有它：挂上元素时设。 */
function bindFolderInput(element: unknown): void {
    folderInput.value = element instanceof HTMLInputElement ? element : null;
    folderInput.value?.setAttribute("webkitdirectory", "");
}

function onFolderPicked(): void {
    const input = folderInput.value;
    const files = Array.from(input?.files ?? []);
    // 清空，选同一个文件夹第二次时才会再触发 change。
    if (input !== null) input.value = "";
    emit("folder-picked", files);
}

defineExpose({focusInput});
</script>

<template>
    <!-- 挡页面：阻断，安装前要先取得来源或取消，成功后无缝交给确认框 -->
    <ModalDialog
        :open="open"
        size="md"
        :title="text('install.dialogTitle')"
        :dirty="false"
        :close-on-overlay="false"
        :close-on-request="false"
        :initial-focus="fromLink === true ? '[data-plugin-install-close]' : undefined"
        data-plugin-install-dialog
        @request-close="onRequestClose"
        @closed="emit('closed')"
    >
        <form id="nbook-plugins-install-form" class="install-form" @submit.prevent="submit">
            <!-- 预留位置：框已开着时来链接、或链接预填后用户改字，都只在位置里出现与消失，输入框与外框不动（nb-ui 规范 3.4） -->
            <div class="install-form__link-slot">
                <p v-if="fromLink === true" class="install-form__link" data-plugin-install-link>
                    <span class="i-lucide-link install-form__link-icon" aria-hidden="true" />
                    <span>{{ text("link.fromLink") }}</span>
                </p>
            </div>
            <Field :label="text('install.sourceLabel')" required>
                <Input
                    ref="inputRef"
                    :model-value="source"
                    autofocus
                    clearable
                    spellcheck="false"
                    :placeholder="text('install.sourcePlaceholder')"
                    :disabled="staging || uploadPercent !== null"
                    :aria-invalid="problem !== null ? 'true' : undefined"
                    data-plugin-path
                    @update:model-value="(value: string) => emit('update:source', value)"
                />
            </Field>

            <div class="install-form__aux">
                <span class="install-form__hint">{{ text("install.hint") }}</span>
                <template v-if="canUpload">
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        icon-class="i-lucide-folder-open"
                        :aria-disabled="working() || blocked ? 'true' : undefined"
                        data-plugin-choose-folder
                        @click="!(working() || blocked) && folderInput?.click()"
                    >
                        {{ text("upload.choose") }}
                    </Button>
                    <!-- 选目录：浏览器给的文件列表带相对路径（webkitRelativePath）。藏起来，由上面的按钮打开。 -->
                    <input :ref="bindFolderInput" type="file" class="install-form__folder-input" tabindex="-1" aria-hidden="true" data-plugin-folder-input @change="onFolderPicked" />
                </template>
            </div>

            <div class="install-form__feedback">
                <div class="install-form__problem" role="alert" :data-plugin-problem="problem?.code">
                    <template v-if="problem !== null">
                        <p :key="problem.serial" class="install-form__problem-reason select-text">
                            <span class="i-lucide-circle-alert install-form__problem-icon" aria-hidden="true" />
                            <span>{{ problem.reason }}</span>
                        </p>
                        <p v-for="line in problem.lines" :key="`${problem.serial}:${line}`" class="install-form__problem-line select-text">{{ line }}</p>
                    </template>
                </div>
            </div>
        </form>

        <template #status>
            <span v-if="staging" class="install-form__status" role="status" data-plugin-staging-status>{{ text("install.stagingStatus", {source: source.trim()}) }}</span>
            <span v-else-if="uploadPercent !== null" class="install-form__status" role="status" data-plugin-upload-progress>{{ text("upload.progress", {percent: uploadPercent}) }}</span>
        </template>

        <template #footer>
            <Button ref="cancelRef" type="button" variant="secondary" :disabled="uploadPercent !== null" data-plugin-install-close @click="close">
                {{ staging ? text("install.cancelStage") : text("dialog.cancel") }}
            </Button>
            <!-- 获取中提交按钮换成它，点它放弃获取：不用 `loading`（那会停用按钮），自己画进行中的转圈。 -->
            <Button v-if="staging" type="button" variant="primary" class="install-form__submit" aria-busy="true" data-plugin-staging @click="emit('cancel-stage')">
                <span class="i-lucide-loader-2 animate-spin" aria-hidden="true" />
                <span>{{ text("install.staging") }}</span>
            </Button>
            <Button
                v-else
                type="submit"
                form="nbook-plugins-install-form"
                variant="primary"
                class="install-form__submit"
                :loading="uploadPercent !== null"
                :disabled="blocked && uploadPercent === null"
                data-plugin-install
            >
                {{ text("install.start") }}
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

/* 两行的预留高度：英文提示在窄框里会折成两行；按提示同一套字号与行高算。 */
.install-form__link-slot {
    height: calc(2 * 1lh);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

/* 同添加市场框里的警告行（PluginMarketPage 的 `.add-market-warning`）：警告色的小字加图标。 */
.install-form__link {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.install-form__link-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
    margin-top: calc((1lh - 15px) / 2);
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

.install-form__folder-input {
    display: none;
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

/* 空着时不占高度；`display: none` 让它暂时不在无障碍树里，第一次失败时容器与文字一起出现，靠 alert 角色出现时的播报。 */
.install-form__problem:empty {
    display: none;
}

.install-form__problem {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.install-form__problem-reason {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
}

.install-form__problem-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
}

.install-form__problem-line {
    margin: 0;
    padding-left: calc(14px + var(--space-2));
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

.install-form__status {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.install-form__submit {
    min-width: 108px;
}
</style>
