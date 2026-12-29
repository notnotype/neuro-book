<script setup lang="ts">
/** 抽页里的编辑区（同名 .md）：一张宣纸输入框，底下一条写字数、没保存的提示，要走时换成三个去处。 */
import {computed, nextTick, onMounted, useTemplateRef, watch} from "vue";
import {Button, Textarea} from "@notnotype/nb-ui/components";

import type {BotFileEdit} from "../bot-files";
import {wordsOf} from "../bot-files-text";
import {useAgentPageText} from "../text";

const props = defineProps<{
    edit: BotFileEdit;
    /** 读屏念的名字。 */
    label: string;
    /** 打开时滚到哪（0 到 1）：从阅读切过来时停在同一处。 */
    position: number;
}>();

const emit = defineEmits<{
    input: [text: string];
    overwrite: [];
    leave: [choice: "save" | "discard" | "stay"];
}>();

const t = useAgentPageText();
const root = useTemplateRef<HTMLElement>("root");
const area = (): HTMLTextAreaElement | null => root.value?.querySelector("textarea") ?? null;
const words = computed(() => wordsOf(props.edit.text));

onMounted(() => {
    const input = area();
    if (input === null) return;
    // 光标放在开头：浏览器缺省放在末尾，一聚焦就滚到底。
    input.setSelectionRange(0, 0);
    input.focus({preventScroll: true});
    input.scrollTop = props.position * (input.scrollHeight - input.clientHeight);
});

// 问去处时焦点到第一个按钮，留下时回到正文；保存期间输入框是只读的，没保存成就接着写。
watch(() => props.edit.leaving, (leaving) => {
    void nextTick(() => {
        if (leaving) root.value?.querySelector<HTMLElement>("[data-bot-files-leave] button")?.focus();
        else area()?.focus({preventScroll: true});
    });
});
watch(() => props.edit.problem, (problem) => {
    if (problem !== null) void nextTick(() => area()?.focus({preventScroll: true}));
});

defineExpose({
    /** 现在滚到哪（0 到 1），回到阅读时停在同一处。 */
    position: (): number => {
        const input = area();
        const room = input === null ? 0 : input.scrollHeight - input.clientHeight;
        return input === null || room <= 0 ? 0 : input.scrollTop / room;
    },
});
</script>

<template>
    <div ref="root" class="bfe" data-bot-files-editor>
        <div class="bfe__paper">
            <Textarea
                class="bfe__text nb-ui-scrollbar-thin"
                variant="bare"
                line-height="1.8"
                spellcheck="false"
                :model-value="props.edit.text"
                :readonly="props.edit.saving || props.edit.leaving"
                :aria-label="props.label"
                @update:model-value="(text: string) => emit('input', text)"
            />
        </div>
        <div v-if="props.edit.problem !== null" class="bfe__problem" role="alert" data-bot-files-problem>
            <span class="i-lucide-circle-alert bfe__problem-icon" aria-hidden="true" />
            <span class="bfe__problem-text">{{ props.edit.problem.text }}</span>
            <Button v-if="props.edit.problem.conflict" size="sm" variant="secondary" data-bot-files-overwrite @click="emit('overwrite')">{{ t("conversation.botFiles.overwrite") }}</Button>
        </div>
        <footer class="bfe__foot">
            <div v-if="props.edit.leaving" class="bfe__leave" role="alertdialog" :aria-label="t('conversation.botFiles.leaveTitle')" data-bot-files-leave>
                <span class="bfe__leave-title">{{ t("conversation.botFiles.leaveTitle") }}</span>
                <Button size="sm" variant="ghost" data-leave="stay" @click="emit('leave', 'stay')">{{ t("conversation.botFiles.leaveStay") }}</Button>
                <Button size="sm" variant="secondary" data-leave="discard" @click="emit('leave', 'discard')">{{ t("conversation.botFiles.leaveDiscard") }}</Button>
                <Button size="sm" variant="primary" data-leave="save" @click="emit('leave', 'save')">{{ t("conversation.botFiles.leaveSave") }}</Button>
            </div>
            <template v-else>
                <span class="bfe__words">{{ t("conversation.botFiles.words", {total: words}) }}</span>
                <span class="bfe__unsaved" :class="{'is-shown': props.edit.dirty}" :aria-hidden="props.edit.dirty ? undefined : 'true'" data-bot-files-unsaved>
                    <span class="bfe__dot" aria-hidden="true" />{{ t("conversation.botFiles.unsaved") }}
                </span>
            </template>
        </footer>
    </div>
</template>

<style scoped>
.bfe {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    width: 100%;
    max-width: 680px;
    min-height: 0;
    margin: 0 auto;
    padding: 16px 24px 0;
    box-sizing: border-box;
}

.bfe__paper {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    padding: 14px 4px 14px 18px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 80%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 34%, var(--panel-surface));
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.bfe__paper:focus-within {
    border-color: color-mix(in srgb, var(--accent-main) 34%, var(--border-color));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 10%, transparent);
}

:root[data-nb-appearance="dark"] .bfe__paper {
    background: color-mix(in srgb, var(--bg-hover) 26%, var(--panel-surface));
}

.bfe__text {
    flex: 1 1 auto;
    width: 100%;
    height: 100%;
    padding-right: 14px;
    border: 0;
    outline: none;
    resize: none;
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: 14.5px;
}

.bfe__problem {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    margin-top: 10px;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.bfe__problem-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.bfe__problem-text {
    flex: 1 1 0;
    min-width: 12em;
}

.bfe__foot {
    display: flex;
    flex: 0 0 48px;
    align-items: center;
    justify-content: space-between;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    user-select: none;
}

.bfe__unsaved {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bfe__unsaved.is-shown {
    opacity: 1;
}

.bfe__dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-danger);
}

.bfe__leave {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.bfe__leave-title {
    flex: 1 1 auto;
    min-width: 0;
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

@container bot-files (max-width: 540px) {
    .bfe {
        padding: 12px 12px 0;
    }

    .bfe__paper {
        padding: 12px 4px 12px 14px;
    }

    .bfe__text {
        font-size: 16px;
    }
}
</style>
