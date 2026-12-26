<script setup lang="ts">
import {FloatingWindow, Field, Input} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import {PROFILE_TITLE_MAX, profileTitle} from "../../shared/profile-tools";
import {useAgentPageText} from "../text";

/** 新建用户级 Profile 的对话框（同名 .md）。 */
const props = withDefaults(defineProps<{
    open: boolean;
    busy?: boolean;
    status?: string;
}>(), {busy: false, status: ""});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "create", name: string): void;
    (e: "edit"): void;
}>();

const text = useAgentPageText();
const name = ref("");
const attempted = ref(false);
watch(() => props.open, (open) => {
    if (!open) return;
    name.value = "";
    attempted.value = false;
}, {immediate: true});

// 提交之后才知道的错：字段得到焦点（ui-development-spec.md 的表单校验）。
const field = ref<HTMLElement | null>(null);
watch(() => props.status, (status) => {
    if (status !== "") focusField();
});
function focusField(): void {
    void nextTick(() => field.value?.querySelector("input")?.focus());
}

const title = computed(() => profileTitle(name.value));
// 打字途中不报错：提交过一次之后才标红，同表单校验的时机。
const error = computed(() => {
    if (title.value !== null || !attempted.value) return "";
    return name.value.trim() === "" ? text("profiles.create.empty") : text("profiles.create.invalid", {max: PROFILE_TITLE_MAX});
});

function submit(): void {
    if (props.busy) return;
    attempted.value = true;
    if (title.value !== null) emit("create", title.value);
    else focusField();
}
</script>

<template>
    <FloatingWindow
        :open="open"
        size="sm"
        :title="text('profiles.create.title')"
        closable
        :confirm-label="text('profiles.create.confirm')"
        :busy="busy"
        :dirty="name !== ''"
        :status="error === '' ? status : error"
        data-profile-new
        @update:open="(value: boolean) => emit('update:open', value)"
        @confirm="submit"
    >
        <div ref="field">
            <Field :label="text('profiles.create.name')" :error="error || status">
                <Input v-model="name" size="sm" autofocus :placeholder="text('profiles.create.placeholder')" data-profile-new-name @update:model-value="emit('edit')" @keydown.enter.prevent="submit" />
            </Field>
        </div>
    </FloatingWindow>
</template>
