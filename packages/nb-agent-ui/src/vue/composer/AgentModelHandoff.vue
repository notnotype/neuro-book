<script setup lang="ts">
/** 换模型接着聊：输入框上方的一张浮签（同名 .md）。 */
import {computed, ref, watch} from "vue";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {ComposerHandoffChoice, ComposerHandoffView} from "../../types";
import {useAgentText} from "../host";
import AgentIcon from "./AgentIcon.vue";
import AgentSlipCard from "./AgentSlipCard.vue";
import type {SlipAction} from "./slip";

defineOptions({name: "AgentModelHandoff"});

const props = defineProps<{handoff: ComposerHandoffView}>();
const emit = defineEmits<{
    (e: "choose", choice: ComposerHandoffChoice): void;
    /** 按了 Esc：不换，也不回选单。 */
    (e: "dismiss"): void;
}>();

const {t, text} = useAgentText();
const step = computed(() => props.handoff.step);
const busy = computed(() => step.value.kind === "moving" || step.value.kind === "settling");

const face = computed((): {readonly tone: "accent" | "warning" | "danger"; readonly icon: string | null; readonly title: string; readonly tag?: string; readonly message: string} => {
    const now = step.value;
    const model = props.handoff.to.name;
    switch (now.kind) {
        case "confirm": return {tone: "accent", icon: null, title: t("composer.handoff.title", {model}), tag: text(props.handoff.tag), message: text(props.handoff.note)};
        case "running":
        case "approval": return {
            tone: "warning", icon: now.kind === "running" ? "i-lucide-message-circle-more" : "i-lucide-file-clock",
            title: text(now.text), tag: t("composer.handoff.switchTo", {model}), message: text(props.handoff.note),
        };
        case "settling":
        case "moving": return {tone: "accent", icon: null, title: t("composer.handoff.switching", {model}), message: now.kind === "moving" && now.cancelling === true ? t("composer.handoff.cancelling") : text(now.text)};
        case "failed": return {tone: "danger", icon: "i-lucide-circle-alert", title: text(now.title), message: t("composer.handoff.failed", {reason: text(now.reason)}).trim()};
    }
});

/** `main` 是换到这一步时焦点落的按钮：会打断回复或撤下审批的那几步，落在“先不换”上。 */
const actions = computed((): SlipAction[] => {
    const button = (id: ComposerHandoffChoice, look: SlipAction["look"], label: string, more: {readonly main?: boolean; readonly disabled?: boolean} = {}): SlipAction => ({
        id, look, label, disabled: more.disabled === true, attrs: {"data-handoff-choice": id, ...(more.main === true ? {"data-handoff-main": ""} : {})},
    });
    const now = step.value;
    switch (now.kind) {
        case "confirm": return [button("back", "ghost", t("composer.handoff.again")), button("confirm", "primary", t("composer.handoff.confirm"), {main: true})];
        case "running": return [button("back", "ghost", t("composer.handoff.notNow"), {main: true}), button("stop", "secondary", t("composer.handoff.stop")), button("wait", "primary", t("composer.handoff.wait"))];
        case "approval": return [button("back", "ghost", t("composer.handoff.notNow"), {main: true}), button("withdraw", "secondary", t("composer.handoff.withdraw")), button("review", "primary", t("composer.handoff.review"))];
        case "failed": return [
            button("back", "ghost", t("composer.handoff.back")),
            ...(now.fix === undefined ? [] : [button("fix", "secondary", text(now.fix))]),
            button("retry", "primary", t("composer.handoff.retry"), {main: true}),
        ];
        case "settling":
        case "moving": return [button("cancel", "secondary", t("composer.handoff.cancel"), {main: true, disabled: now.kind === "moving" && now.cancelling === true})];
    }
});

function onEscape(event: KeyboardEvent): void {
    event.stopPropagation();
    event.preventDefault();
    if (!busy.value) emit("dismiss");
}

const cardRef = ref<InstanceType<typeof AgentSlipCard> | null>(null);
const root = (): HTMLElement | null => (cardRef.value?.$el as HTMLElement | undefined) ?? null;

// 换了一步：纸签留在原处，里面的字与按钮淡入。
watch(() => step.value.kind, () => {
    const body = root()?.firstElementChild;
    if (body instanceof HTMLElement) playContentEnter(body);
}, {flush: "post"});

defineExpose({
    focusMain: () => root()?.querySelector<HTMLElement>("[data-handoff-main]")?.focus({preventScroll: true}),
    hasFocus: () => root()?.contains(document.activeElement) === true,
});
</script>

<template>
    <!-- 整张签是一块实时播报区：换了步骤或阶段，读屏念新的标题与说明。 -->
    <AgentSlipCard
        ref="cardRef"
        class="acv-handoff"
        :tone="face.tone"
        :title="face.title"
        :tag="face.tag"
        :message="face.message"
        :actions="actions"
        role="status"
        data-model-handoff
        :data-handoff-step="step.kind"
        @act="emit('choose', $event as ComposerHandoffChoice)"
        @escape="onEscape"
    >
        <template #icon>
            <span v-if="face.icon !== null" :class="[face.icon, 'acv-handoff__icon']" />
            <AgentIcon v-else-if="props.handoff.to.icon !== undefined" :icon="props.handoff.to.icon" :size="17" />
            <span v-else class="i-lucide-arrow-left-right acv-handoff__icon" />
        </template>
        <template v-if="busy" #below>
            <span class="acv-handoff__track" role="progressbar" :aria-label="face.message"><span class="acv-handoff__flow" /></span>
        </template>
    </AgentSlipCard>
</template>

<style scoped>
.acv-handoff__icon {
    width: 15px;
    height: 15px;
}

.acv-handoff__track {
    position: relative;
    display: block;
    max-width: 260px;
    height: 2px;
    margin-top: 4px;
    overflow: hidden;
    border-radius: 1px;
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.acv-handoff__flow {
    position: absolute;
    inset: 0;
    width: 38%;
    border-radius: inherit;
    background: var(--accent-main);
    animation: acv-handoff-flow calc(var(--motion-base) * 8) ease-in-out infinite;
}

@keyframes acv-handoff-flow {
    from {
        transform: translateX(-100%);
    }

    to {
        transform: translateX(264%);
    }
}

@media (prefers-reduced-motion: reduce) {
    .acv-handoff__flow {
        width: 100%;
        opacity: 0.45;
        animation: none;
    }
}
</style>
