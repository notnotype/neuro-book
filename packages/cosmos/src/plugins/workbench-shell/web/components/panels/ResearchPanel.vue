<script setup lang="ts">
import {computed, nextTick, ref, watch} from "vue";

import {Button, IconButton, Textarea, ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";

import {MEMORY_FILES} from "../../state/memory-editor";
import type {MemoryEditor, MemoryFileName} from "../../state/memory-editor";
import type {ResearchSession} from "../../state/research";
import {useCosmosText} from "../../text";

const props = defineProps<{
    session: ResearchSession;
    /** 草稿在组件外面：这个面板随时会被卸载。 */
    editor: MemoryEditor;
    context?: string;
}>();

const emit = defineEmits<{
    close: [];
    saved: [];
    conflict: [];
    failed: [reason: string];
}>();

const text = useCosmosText();

const tab = ref<"chat" | "memory">("chat");
const tabs = computed<readonly ViewSwitchOption[]>(() => [
    {value: "chat", label: text.t("research.chat"), iconClass: "i-lucide-message-square"},
    {value: "memory", label: props.editor.dirty.value ? `${text.t("research.memory")} •` : text.t("research.memory"), iconClass: "i-lucide-folder-open"},
]);

function selectTab(value: ViewSwitchValue): void {
    if (value === "chat" || value === "memory") tab.value = value;
}
const transcript = ref<HTMLElement | null>(null);

watch(() => props.session.messages.value.length, async () => {
    await nextTick();
    transcript.value?.scrollTo({top: transcript.value.scrollHeight});
});

const draft = computed(() => props.editor.drafts.value[props.editor.file.value]);
const changed = computed(() => draft.value.text !== draft.value.base);

function isChanged(name: MemoryFileName): boolean {
    const entry = props.editor.drafts.value[name];
    return entry.text !== entry.base;
}

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function run(task: () => Promise<unknown>): Promise<void> {
    try {
        await task();
    } catch (error) {
        emit("failed", reasonOf(error));
    }
}

async function save(): Promise<void> {
    await run(async () => {
        const outcome = await props.editor.save();
        if (outcome === "saved") emit("saved");
        if (outcome === "conflict") emit("conflict");
    });
}

watch([tab, () => props.editor.file.value], () => {
    if (tab.value === "memory") void run(() => props.editor.open());
});

function onEnter(event: KeyboardEvent): void {
    // 输入法组字时的回车是在选词，不是发送
    if (event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void props.session.send(props.context);
}
</script>

<template>
    <section class="flex h-full min-h-0 flex-col gap-3 p-4" data-cosmos-research>
        <header class="flex items-center gap-2">
            <span class="i-lucide-bot size-4" style="color: var(--accent-text);" />
            <h2 class="cosmos-serif mr-auto text-base">{{ text.t("research.title") }}</h2>
            <IconButton size="sm" icon-class="i-lucide-x" :title="text.t('research.close')" data-cosmos-research-close @click="emit('close')" />
        </header>
        <ViewSwitch :model-value="tab" size="sm" full-width :options="tabs" :aria-label="text.t('research.tabs')" @update:model-value="selectTab" />

        <template v-if="tab === 'chat'">
            <div ref="transcript" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto" aria-live="polite">
                <p v-if="props.session.unavailable.value" class="rounded-[var(--radius-panel)] p-3 text-xs" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">{{ text.t("research.unavailable") }}</p>
                <div v-for="message in props.session.messages.value" :key="message.id" class="cosmos-enter flex flex-col gap-1.5" :class="message.role === 'user' ? 'items-end' : 'items-start'" :data-cosmos-chat="message.role">
                    <ul v-if="message.tools.length > 0" class="flex w-full flex-col gap-1">
                        <li v-for="(tool, index) in message.tools" :key="index" class="flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[length:var(--text-2xs)]" style="color: var(--text-muted);" data-cosmos-tool>
                            <span class="size-3" :class="tool.status === 'ok' ? 'i-lucide-check' : 'i-lucide-triangle-alert'" />
                            <span class="truncate">{{ tool.tool }} · {{ tool.summary }}</span>
                        </li>
                    </ul>
                    <p
                        class="max-w-[92%] whitespace-pre-wrap rounded-[var(--cosmos-radius-card)] px-3 py-2 text-[13px] leading-[1.7]"
                        :style="message.role === 'user' ? {background: 'var(--accent-bg)'} : message.failed ? {background: 'var(--cosmos-clay-bg)', color: 'var(--cosmos-clay)'} : {background: 'var(--bg-subtle)'}"
                    >{{ message.failed ? text.t("research.failed", {reason: message.text}) : message.text }}</p>
                </div>
                <p v-if="props.session.busy.value" class="flex items-center gap-2 text-xs" style="color: var(--text-muted);">
                    <span class="i-lucide-loader-circle size-3.5 animate-spin motion-reduce:animate-none" />{{ text.t("research.thinking") }}
                </p>
            </div>
            <p v-if="props.context" class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ props.context }}</p>
            <div class="flex items-end gap-2">
                <Textarea
                    :model-value="props.session.draft.value"
                    class="min-w-0 flex-1"
                    autosize
                    :min-rows="1"
                    :max-rows="5"
                    :placeholder="text.t('research.placeholder')"
                    :aria-label="text.t('research.placeholder')"
                    data-cosmos-research-input
                    @update:model-value="(value: string) => (props.session.draft.value = value)"
                    @keydown.enter="onEnter"
                />
                <Button variant="primary" :disabled="props.session.busy.value || props.session.draft.value.trim() === ''" data-cosmos-research-send @click="props.session.send(props.context)">{{ text.t("research.send") }}</Button>
            </div>
        </template>

        <template v-else>
            <div class="flex flex-wrap gap-1.5" role="group" :aria-label="text.t('research.files')">
                <Button v-for="name in MEMORY_FILES" :key="name" size="xs" :variant="props.editor.file.value === name ? 'accent' : 'subtle'" :aria-pressed="props.editor.file.value === name" :data-cosmos-memory-file="name" :data-changed="isChanged(name)" @click="props.editor.file.value = name">{{ isChanged(name) ? `${name} •` : name }}</Button>
            </div>
            <p v-if="draft.status === 'failed'" role="alert" class="text-xs" style="color: var(--status-danger);" data-cosmos-memory-failed>{{ text.t("research.readFailed") }}</p>
            <p v-else-if="draft.conflict && changed" role="status" class="rounded-[var(--radius-panel)] p-2.5 text-xs" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);" data-cosmos-memory-conflict>{{ text.t("research.conflictNote") }}</p>
            <Textarea
                :model-value="draft.text"
                class="min-h-0 flex-1 font-[family-name:var(--font-mono)]"
                :disabled="draft.status !== 'ready'"
                :aria-label="text.t('research.fileLabel')"
                data-cosmos-memory-editor
                @update:model-value="props.editor.edit"
            />
            <div class="flex justify-end gap-2">
                <Button size="sm" variant="ghost" data-cosmos-memory-reload @click="run(() => props.editor.discard())">{{ text.t(changed ? "research.discard" : "research.reload") }}</Button>
                <Button size="sm" variant="primary" :disabled="!changed || draft.status !== 'ready' || draft.saving" data-cosmos-memory-save @click="save">{{ text.t("research.save") }}</Button>
            </div>
        </template>
    </section>
</template>
