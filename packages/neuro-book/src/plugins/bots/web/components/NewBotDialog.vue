<script setup lang="ts">
/** “Bot”页的新建对话框（同名 .md）：选预设、起名字；写法照 Profile 页的 `NewProfileDialog`。 */
import {Button, FloatingWindow, Field, Input, RadioGroup, Spinner} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useId, watch} from "vue";

import {presetsFailedText} from "../failure-text";
import type {PresetOption, PresetsView} from "../settings-page";
import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

const props = withDefaults(defineProps<{
    open: boolean;
    presets: PresetsView;
    presetAvatar: (presetId: string) => string | null;
    busy?: boolean;
    status?: string;
}>(), {busy: false, status: ""});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "create", preset: string, name: string): void;
    (event: "retry"): void;
    (event: "edit"): void;
    (event: "closed"): void;
}>();

const t = useBotsPageText();
const reasonId = `new-bot-reason-${useId()}`;

const options = computed((): readonly PresetOption[] => (props.presets.state === "ready" ? props.presets.presets : []));
const selected = ref<string | null>(null);
const preset = computed(() => options.value.find((option) => option.id === selected.value) ?? null);
const name = ref("");
/** 用户改过名字框：之后换预设不再覆盖；也是“有没保存的改动”的一部分。 */
const edited = ref(false);
/** 改过名字、或没选第一个预设（打开时缺省选第一个）：关窗先问“放弃没保存的修改？”。 */
const dirty = computed(() => edited.value || (selected.value !== null && selected.value !== options.value[0]?.id));

// 同名的预设才写来源插件，区分得开就不添字。
const radioOptions = computed(() => options.value.map((option) => {
    const duplicate = options.value.some((other) => other.id !== option.id && other.name === option.name);
    return {value: option.id, label: option.name, ...(duplicate ? {description: t("create.from", {plugin: option.plugin})} : {})};
}));

const field = ref<HTMLElement | null>(null);
const nameInput = (): HTMLInputElement | null => field.value?.querySelector("input") ?? null;

/** 打开后名字框还没给过焦点：预设取到、表单换进来（正文的淡入淡出是先出后进，晚于 `nextTick`）时再给。 */
let focusPending = false;
function selectName(): void {
    const input = nameInput();
    if (input === null) return;
    if (focusPending) {
        focusPending = false;
        input.focus();
    }
    input.setSelectionRange(0, input.value.length);
}
/** 名字框换成 `next` 的名字并全选；`focus` 时同时给它焦点。 */
function prefill(next: PresetOption, focus: boolean): void {
    name.value = next.name;
    if (focus) focusPending = true;
    void nextTick(selectName);
}
watch(field, (element) => {
    if (element !== null) void nextTick(selectName);
});

// 打开时清掉上一次的选择；预设到了（打开时已取到，或之后才取到）就选第一个、填名字，名字框得到焦点。
watch(() => props.open, (open) => {
    if (!open) return;
    selected.value = null;
    name.value = "";
    edited.value = false;
}, {immediate: true});
watch([() => props.open, options], ([open, list]) => {
    if (!open || selected.value !== null) return;
    const first = list[0];
    if (first === undefined) return;
    selected.value = first.id;
    prefill(first, true);
}, {immediate: true});

function choose(id: string): void {
    selected.value = id;
    const next = preset.value;
    if (next !== null && !edited.value) prefill(next, false);
    emit("edit");
}

function onNameInput(value: string): void {
    name.value = value;
    edited.value = true;
    emit("edit");
}

// 提交之后才知道的错：名字框得到焦点（ui-development-spec 的表单校验）。
watch(() => props.status, (status) => {
    if (status !== "") void nextTick(() => nameInput()?.focus());
});

const ready = computed(() => preset.value !== null);
/** “新建”停用时的原因：正文里那一句。 */
const blockedReason = computed(() => (ready.value ? undefined : reasonId));

function submit(): void {
    const chosen = preset.value;
    if (props.busy || chosen === null) return;
    emit("create", chosen.id, name.value);
}

const avatarName = computed(() => (name.value.trim() === "" ? (preset.value?.name ?? "") : name.value));
</script>

<template>
    <FloatingWindow
        :open="open"
        size="md"
        :width="440"
        :title="t('create.title')"
        closable
        initial-focus="[data-new-bot-name]"
        :busy="busy"
        :dirty="dirty"
        :status="status"
        data-new-bot-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
        @closed="emit('closed')"
    >
        <Transition name="new-bot-swap" mode="out-in">
            <div v-if="presets.state === 'loading'" key="loading" class="new-bot__state" role="status" aria-busy="true">
                <Spinner size="sm" />
                <p :id="reasonId">{{ t("create.loading") }}</p>
            </div>
            <div v-else-if="presets.state === 'failed'" key="failed" class="new-bot__state" role="alert">
                <span class="i-lucide-circle-alert new-bot__state-icon" aria-hidden="true" />
                <p :id="reasonId">{{ presetsFailedText(presets.code, t) }}</p>
                <Button size="sm" variant="secondary" data-new-bot-retry @click="emit('retry')">{{ t("create.retry") }}</Button>
            </div>
            <div v-else-if="options.length === 0" key="none" class="new-bot__state">
                <p :id="reasonId">{{ t("create.none") }}</p>
            </div>
            <div v-else key="form" class="new-bot__form">
                <Field v-if="options.length > 1" :label="t('create.preset')">
                    <RadioGroup :model-value="selected ?? undefined" :options="radioOptions" variant="tile" data-new-bot-presets @update:model-value="choose" />
                </Field>
                <div class="new-bot__identity">
                    <Transition name="new-bot-swap" mode="out-in">
                        <BotAvatar :key="preset?.id" class="new-bot__avatar" :src="preset === null ? null : presetAvatar(preset.id)" :name="avatarName" :size="48" />
                    </Transition>
                    <div ref="field" class="new-bot__name">
                        <Field :label="t('create.name')" :error="status">
                            <Input :model-value="name" size="sm" data-new-bot-name @update:model-value="onNameInput" @keydown.enter.prevent="submit" />
                        </Field>
                    </div>
                </div>
            </div>
        </Transition>
        <template #footer>
            <Button variant="primary" :loading="busy" :disabled="!ready" :aria-describedby="blockedReason" data-new-bot-confirm @click="submit">{{ t("create.confirm") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
/* 取的过程中、取失败、没有预设：给接近表单的最小高度，表单换进来时对话框不先缩再长。 */
.new-bot__state {
    display: flex;
    min-height: 7.5rem;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.new-bot__state p {
    margin: 0;
}

.new-bot__state-icon {
    width: 20px;
    height: 20px;
    color: var(--status-danger);
}

.new-bot__form {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.new-bot__identity {
    display: flex;
    align-items: flex-end;
    gap: var(--space-4);
}

.new-bot__name {
    min-width: 0;
    flex: 1;
}

.new-bot-swap-enter-active,
.new-bot-swap-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.new-bot-swap-enter-from,
.new-bot-swap-leave-to {
    opacity: 0;
}
</style>
