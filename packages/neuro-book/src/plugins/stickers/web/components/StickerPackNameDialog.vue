<script setup lang="ts">
import {Field, FloatingWindow, Input} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {FOLDER_NAME} from "../../shared/contracts";
import {useStickersPageText} from "../text";

/** 新建表情包与改包名的窗口（同名 .md）：不挡页面，填的时候可以对照别的包；草稿与打开时不同时关窗先问（`dirty`）。 */
const props = withDefaults(defineProps<{
    open: boolean;
    mode: "create" | "rename";
    current?: string;
    busy?: boolean;
    status?: string;
    usage?: readonly string[] | null;
}>(), {current: "", busy: false, status: "", usage: undefined});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "submit", value: {folder: string; title: string}): void;
    (e: "edit"): void;
}>();

const text = useStickersPageText();
const folder = ref("");
const title = ref("");
const attempted = ref(false);
/** 打开时的包名：有没保存的改动是现在的包名或显示名与打开时不同。 */
const initialFolder = ref("");
watch(() => props.open, (open) => {
    if (!open) return;
    folder.value = props.mode === "rename" ? props.current : "";
    initialFolder.value = folder.value;
    title.value = "";
    attempted.value = false;
}, {immediate: true});
const dirty = computed(() => folder.value !== initialFolder.value || title.value !== "");
const frame = ref<InstanceType<typeof FloatingWindow> | null>(null);
/** 宿主在同一个对象上再点新建或改名时把已开着的窗口提到最上；`dirty` 给宿主判断换对象前要不要先问。 */
defineExpose({raise: () => frame.value?.raise(), confirmDiscard: (): Promise<boolean> => frame.value?.confirmDiscard() ?? Promise.resolve(true), dirty});

const field = ref<HTMLElement | null>(null);
watch(() => props.status, (status) => {
    if (status !== "") void nextTick(() => field.value?.querySelector<HTMLInputElement>("[data-sticker-folder]")?.focus());
});

const trimmed = computed(() => folder.value.trim());
const valid = computed(() => FOLDER_NAME.test(trimmed.value));
const error = computed(() => (attempted.value && !valid.value ? text("error.folder-invalid") : ""));
const confirmLabel = computed(() => (props.mode === "create" ? text("dialog.create.confirm") : text("dialog.rename.confirm", {name: trimmed.value || props.current})));
const usageText = computed(() => {
    if (props.usage === undefined) return text("dialog.rename.usageLoading");
    if (props.usage === null) return text("dialog.rename.usageGeneric");
    return props.usage.length === 0 ? "" : text("dialog.rename.usageList", {names: props.usage.join(text("dialog.rename.nameSeparator"))});
});

/** 输入法组字中的回车是在选词，不提交。 */
function onEnter(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
}

function submit(): void {
    if (props.busy) return;
    attempted.value = true;
    if (valid.value) emit("submit", {folder: trimmed.value, title: title.value});
}
</script>

<template>
    <FloatingWindow
        ref="frame"
        :open="open"
        size="sm"
        :title="mode === 'create' ? text('dialog.create.title') : text('dialog.rename.title')"
        closable
        :confirm-label="confirmLabel"
        :cancel-label="text('dialog.cancel')"
        :show-cancel="true"
        :dirty="dirty"
        :busy="busy"
        :status="error === '' ? status : error"
        data-sticker-name-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
        @confirm="submit"
    >
        <div ref="field" class="name-dialog">
            <Field v-if="mode === 'create'" :label="text('dialog.create.displayName')">
                <Input v-model="title" size="sm" autofocus data-sticker-title @update:model-value="emit('edit')" @keydown.enter="onEnter" />
            </Field>
            <Field :label="mode === 'create' ? text('dialog.create.folder') : text('dialog.rename.newName')" :error="error || status">
                <Input v-model="folder" size="sm" :autofocus="mode === 'rename'" data-sticker-folder @update:model-value="emit('edit')" @keydown.enter="onEnter" />
            </Field>
            <p v-if="mode === 'create'" class="name-dialog__hint">{{ text("dialog.create.hint", {syntax: `:${trimmed || "cat"}/…:`}) }}</p>
            <template v-else>
                <!-- 改名模式下从打开起就在，不随状态插拔。 -->
                <p class="name-dialog__warn" role="note">
                    <span class="name-dialog__warn-icon i-lucide-alert-triangle" aria-hidden="true" />
                    <span><strong>{{ text("dialog.rename.warnTitle") }}</strong> {{ text("dialog.rename.warnMessage", {example: `:${current}/…:`}) }}</span>
                </p>
                <p v-if="usageText !== ''" class="name-dialog__hint" data-sticker-usage>{{ usageText }}</p>
            </template>
        </div>
    </FloatingWindow>
</template>

<style scoped>
.name-dialog {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.name-dialog__warn {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--status-warning-bg);
    font-size: var(--text-xs);
    color: var(--text-main);
}

.name-dialog__warn-icon {
    flex: none;
    width: 14px;
    height: 14px;
    margin-top: 1px;
    color: var(--status-warning);
}

.name-dialog__hint {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
</style>
