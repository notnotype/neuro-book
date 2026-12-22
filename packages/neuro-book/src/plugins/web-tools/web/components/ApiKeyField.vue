<script setup lang="ts">
import {Button, Input} from "@notnotype/nb-ui/components";
import {computed, ref, useId, watch} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {useWebText} from "../text";

/** 一家服务的密钥那一行（docs/specs/web/settings-page.md 输出 2 到 5、10）。只进不出：已存的密钥不回到浏览器，交出后清空。 */
const props = withDefaults(defineProps<{
    state: "loading" | "set" | "unset";
    /** 服务名，进输入框与“清除”按钮的可访问名称。 */
    service: string;
    disabled?: boolean;
    /** 标题下面的一句说明；缺省没有。 */
    tip?: string;
    /** 没有密钥时行下面写的一句状态；缺省不写。 */
    notice?: string;
}>(), {disabled: false, tip: undefined, notice: undefined});

const emit = defineEmits<{
    (e: "set", value: string): void;
    (e: "clear"): void;
    /** 框里有没有失焦就会交出的输入；页面据此让“检测”在第一次填写时就能点（点下去先失焦写入）。 */
    (e: "pending", value: boolean): void;
}>();

const text = useWebText();
const id = useId();
const draft = ref("");
const root = ref<HTMLElement | null>(null);
/** 页面在“等着启用”时把焦点放进这家的密钥框（settings-page.md 输出 11）；nb-ui 的 Input 不暴露方法，从根元素里找。 */
defineExpose({focus: () => root.value?.querySelector<HTMLInputElement>("input")?.focus()});

const off = computed(() => props.disabled || props.state === "loading");
const envProblem = computed(() => draft.value.trim().startsWith("env:"));
const placeholder = computed(() => {
    switch (props.state) {
        case "loading": return text("key.loading");
        case "set": return text("key.stored");
        default: return text("key.empty");
    }
});
const status = computed(() => (envProblem.value ? text("key.envUnsupported") : props.state === "set" ? null : props.notice ?? null));
const pending = computed(() => !off.value && !envProblem.value && draft.value.trim() !== "");
watch(pending, (value) => emit("pending", value));

/** 交出后清空：回车之后紧接着的失焦读到空框，不会再交一次。 */
function commit(): void {
    const value = draft.value.trim();
    if (value === "" || off.value || envProblem.value) return;
    emit("set", value);
    draft.value = "";
}
</script>

<template>
    <div ref="root" data-key-row>
        <SettingsActionRow :title="text('key.label')" :description="tip ?? null" :status="status" :tone="envProblem ? 'danger' : 'info'" stack-narrow>
            <template #default="{describedby}">
                <div class="api-key-field__control">
                    <Button
                        v-if="state === 'set'"
                        size="sm"
                        variant="ghost"
                        :disabled="off"
                        :aria-label="text('key.clearFor', {provider: service})"
                        data-key-clear
                        @click="emit('clear')"
                    >{{ text("key.clear") }}</Button>
                    <Input
                        :id="`${id}-input`"
                        v-model="draft"
                        class="api-key-field__input"
                        type="password"
                        size="sm"
                        autocomplete="new-password"
                        :placeholder="placeholder"
                        :disabled="off"
                        :invalid="envProblem"
                        :aria-label="text('subject.key', {provider: service})"
                        :aria-describedby="describedby"
                        data-key-input
                        @keydown.enter="commit"
                        @focusout="commit"
                    />
                </div>
            </template>
        </SettingsActionRow>
    </div>
</template>

<style scoped>
/* 输入框排在最右、宽度不变：有没有“清除”时它都在原处。 */
.api-key-field__control {
    display: flex;
    max-width: 100%;
    align-items: center;
    gap: var(--space-2);
}

.api-key-field__input {
    width: 220px;
    min-width: 0;
}
</style>
