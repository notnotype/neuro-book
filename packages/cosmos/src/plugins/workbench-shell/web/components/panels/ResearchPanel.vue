<script setup lang="ts">
import {computed, nextTick, ref, watch} from "vue";

import {Button, IconButton, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";

import type {MemoryPort} from "../../data/memory";
import type {ResearchSession} from "../../state/research";
import {useCosmosText} from "../../text";

const props = defineProps<{
    session: ResearchSession;
    memory: MemoryPort;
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
const tabs = computed(() => [{value: "chat", label: text.t("research.chat")}, {value: "memory", label: text.t("research.memory")}]);
const transcript = ref<HTMLElement | null>(null);

watch(() => props.session.messages.value.length, async () => {
    await nextTick();
    transcript.value?.scrollTo({top: transcript.value.scrollHeight});
});

const FILES = ["PROFILE.md", "vocab.md", "notes.md"] as const;
const file = ref<(typeof FILES)[number]>("notes.md");
const content = ref("");
const hash = ref<string | undefined>(undefined);
const dirty = ref(false);
const loading = ref(false);
let latestRead = 0;

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function loadFile(): Promise<void> {
    const readId = ++latestRead;
    loading.value = true;
    try {
        const current = await props.memory.read(file.value);
        if (readId !== latestRead) return;
        content.value = current?.content ?? "";
        hash.value = current?.hash;
        dirty.value = false;
    } catch (error) {
        if (readId === latestRead) emit("failed", reasonOf(error));
    } finally {
        if (readId === latestRead) loading.value = false;
    }
}

async function save(): Promise<void> {
    try {
        const outcome = await props.memory.write(file.value, content.value, hash.value);
        if (outcome.status === "conflict") {
            await loadFile();
            emit("conflict");
            return;
        }
        hash.value = outcome.hash;
        dirty.value = false;
        emit("saved");
    } catch (error) {
        emit("failed", reasonOf(error));
    }
}

watch([tab, file], () => {
    if (tab.value === "memory") void loadFile();
});

function edit(value: string): void {
    content.value = value;
    dirty.value = true;
}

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
        <SegmentedControl v-model="tab" size="sm" variant="raised" full-width :options="tabs" :aria-label="text.t('research.tabs')" />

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
                <Button v-for="name in FILES" :key="name" size="xs" :variant="file === name ? 'accent' : 'subtle'" :aria-pressed="file === name" :data-cosmos-memory-file="name" @click="file = name">{{ name }}</Button>
            </div>
            <Textarea
                :model-value="content"
                class="min-h-0 flex-1 font-[family-name:var(--font-mono)]"
                :disabled="loading"
                :aria-label="text.t('research.fileLabel')"
                data-cosmos-memory-editor
                @update:model-value="edit"
            />
            <div class="flex justify-end gap-2">
                <Button size="sm" variant="ghost" @click="loadFile">{{ text.t("research.reload") }}</Button>
                <Button size="sm" variant="primary" :disabled="!dirty || loading" data-cosmos-memory-save @click="save">{{ text.t("research.save") }}</Button>
            </div>
        </template>
    </section>
</template>
