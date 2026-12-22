<script setup lang="ts">
/**
 * “学一遍”的那一条（docs/specs/agent/conversation.md 输出 80）：画在对话的输入框上面（`composer-top`）。圆点、这一步的一句话、右端“跳过”；
 * 最后一步换成三句开场白与“关掉”；跳过之后是一行“想再学一遍，在‘帮助’里”。状态都在 `lesson.ts`，这里只画与发事件。
 */
import {computed} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {LessonState} from "../lesson";
import {useAgentPageText} from "../text";

defineOptions({name: "LessonBar"});

const props = defineProps<{
    /** 不为 `off`：关着时宿主不画这个组件。 */
    state: Exclude<LessonState, {kind: "off"}>;
}>();

const emit = defineEmits<{
    (e: "skip"): void;
    /** 关掉最后一步，或跳过后的那一行。 */
    (e: "close"): void;
    /** 点了最后一步的一句开场白，带这句话。 */
    (e: "starter", text: string): void;
}>();

const t = useAgentPageText();

const STARTERS = [
    {id: "check", icon: "i-lucide-search"},
    {id: "plan", icon: "i-lucide-pen-line"},
    {id: "cast", icon: "i-lucide-users-round"},
] as const;

const on = computed(() => (props.state.kind === "on" ? props.state : null));
const last = computed(() => on.value?.step === "next");
</script>

<template>
    <div v-if="on === null" class="lesson-bar lesson-bar--skipped" data-lesson-skipped>
        <p class="lesson-bar__note">{{ t("conversation.lesson.skipped") }}</p>
        <IconButton size="sm" icon-class="i-lucide-x" :title="t('conversation.lesson.close')" :aria-label="t('conversation.lesson.close')" data-lesson-close @click="emit('close')" />
    </div>
    <section v-else class="lesson-bar" :aria-label="t('conversation.lesson.label', {index: String(on.index), total: String(on.total)})" :data-lesson-step="on.step">
        <div class="lesson-bar__head">
            <span class="lesson-bar__pips" aria-hidden="true">
                <i v-for="index in on.total" :key="index" :class="{'is-on': index <= on.index}" />
            </span>
            <Transition name="nb-ui-switch" mode="out-in">
                <h4 :key="on.step" class="lesson-bar__title" role="status">{{ t(`conversation.lesson.steps.${on.step}`) }}</h4>
            </Transition>
            <IconButton v-if="last" size="sm" icon-class="i-lucide-x" class="lesson-bar__end" :title="t('conversation.lesson.close')" :aria-label="t('conversation.lesson.close')" data-lesson-close @click="emit('close')" />
            <Button v-else size="sm" variant="ghost" class="lesson-bar__end" data-lesson-skip @click="emit('skip')">{{ t("conversation.lesson.skip") }}</Button>
        </div>
        <div v-if="last" class="lesson-bar__starters">
            <Button
                v-for="starter in STARTERS"
                :key="starter.id"
                size="sm"
                variant="ghost"
                block
                :icon-class="starter.icon"
                class="lesson-bar__starter"
                :data-lesson-starter="starter.id"
                @click="emit('starter', t(`conversation.lesson.starters.${starter.id}`))"
            >
                {{ t(`conversation.lesson.starters.${starter.id}`) }}
            </Button>
        </div>
    </section>
</template>

<style scoped>
.lesson-bar {
    margin: 0 12px 8px;
}

.lesson-bar__head {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 28px;
    padding-left: 4px;
}

.lesson-bar__pips {
    display: flex;
    flex: none;
    gap: 4px;
}
.lesson-bar__pips i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--text-main) 18%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.lesson-bar__pips i.is-on {
    background: var(--accent-main);
}

.lesson-bar__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-md);
    font-weight: 600;
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.lesson-bar__end {
    flex: none;
    margin-left: auto;
    color: var(--text-muted);
}

.lesson-bar__starters {
    display: flex;
    flex-direction: column;
    margin: 4px -4px 0;
}
.lesson-bar__starter {
    justify-content: flex-start;
    min-height: 34px;
}

.lesson-bar--skipped {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 4px;
}
.lesson-bar__note {
    min-width: 0;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}
.lesson-bar--skipped :deep([data-lesson-close]) {
    margin-left: auto;
}
</style>
