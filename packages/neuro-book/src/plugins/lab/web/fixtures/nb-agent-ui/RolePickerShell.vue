<script setup lang="ts">
/**
 * 模型选择器的上下文壳：真实的对话视图（消息、输入框、底栏）铺满画布，挂上后点底栏的触发按钮打开浮层，看浮层压在正文上、
 * 贴着输入框右缘的样子。换模型的场景不开浮层，看输入框上方的浮签。扮演宿主：选模型、标星、调档都就地回写，选了角色或模型之后实际用的模型与思考档跟着换。
 */
import {computed, onMounted, ref, shallowRef, watch} from "vue";
import type {AgentConversationContext, AgentConversationServices, AgentViewAction, ComposerView} from "@notnotype/nb-agent-ui";
import {AgentConversationView} from "@notnotype/nb-agent-ui/vue";

import {answerMessages, conversationContext} from "./data";
import {useLabComposerHost} from "./composer-host";
import {useLabHandoff} from "./lab-handoff";
import type {LabHandoff} from "./lab-handoff";
import type {SampleLocale} from "./external-samples";
import {labAgentRegistry, labAgentRenderers, labAgentServices} from "./host";

const props = defineProps<{
    /** 场景给的那几项输入框数据。 */
    composer: Partial<ComposerView>;
    /** 打开后停在哪一页。 */
    page: "roles" | "models";
    /** 还没说过话的对话；不写是聊到一半的。 */
    fresh?: boolean;
    /** 聊到一半换到另一边；给了就挂上后在输入框上方出浮签。 */
    handoff?: LabHandoff;
    locale?: SampleLocale;
    /** 壳的宽；不写就铺满画布。 */
    width?: number;
}>();

const seed = (): AgentConversationContext => {
    const base = conversationContext({messages: props.fresh === true ? [] : answerMessages});
    return {...base, interaction: {...base.interaction, canManageModels: true, canManageExternal: props.composer.groups?.some((group) => group.origin === "external") === true}, composer: {...base.composer, ...props.composer}};
};
const ctx = shallowRef<AgentConversationContext>(seed());
watch(() => props.composer, () => {
    ctx.value = seed();
});

const host = useLabComposerHost({ctx: () => ctx.value, write: (patch) => {
    ctx.value = {...ctx.value, ...patch};
}});
const handoff = props.handoff === undefined ? null : useLabHandoff({
    handoff: props.handoff, locale: props.locale ?? "zh-CN", ctx: () => ctx.value,
    write: (patch) => {
        ctx.value = {...ctx.value, ...patch};
    },
});
const shown = computed(() => handoff?.shown(ctx.value) ?? ctx.value);
const services = computed<AgentConversationServices>(() => ({...labAgentServices(), resolveAttachmentUrl: host.resolveAttachmentUrl, resolveTriggerMenu: host.resolveTriggerMenu.value}));
const registry = labAgentRegistry();

/** 真实宿主由服务端算出“现在用的是谁、能调哪几档”，这里按角色绑定的模型就地算。 */
function resolved(composer: ComposerView): Partial<ComposerView> {
    const role = composer.modelKey === "" ? composer.roles?.find((item) => item.isDefault) : composer.roles?.find((item) => item.key === composer.modelKey);
    const model = composer.models.find((item) => (role === undefined ? item.key === composer.modelKey : item.label === role.modelLabel));
    const value = role?.effort ?? "medium";
    const follow = {source: role === undefined ? "model" as const : "role" as const, ...(role === undefined ? {} : {name: role.name}), value};
    return {
        effectiveModel: role === undefined ? model?.label ?? null : role.modelLabel,
        effort: model?.reasoning === true
            ? {kind: "levels", levels: ["low", "medium", "high", "xhigh", "max"], canOff: true, verified: true, value, source: follow.source, follow}
            : {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null, follow: null},
    };
}
function onAction(action: AgentViewAction): void {
    if (handoff?.handle(action) === true) return;
    host.handle(action);
    if (action.type === "model.set") ctx.value = {...ctx.value, composer: {...ctx.value.composer, ...resolved(ctx.value.composer)}};
}

const root = ref<HTMLElement | null>(null);
onMounted(async () => {
    // 输入框要等编辑器加载好才有最终的位置，浮层按打开时的位置放。
    await document.fonts.ready;
    if (handoff !== null) {
        handoff.start();
        return;
    }
    root.value?.querySelector<HTMLElement>("[data-model-picker]")?.click();
    if (props.page !== "models") return;
    // 浮层传送在壳外面，第一次打开时晚于打开那一拍才挂上。
    for (let frame = 0; frame < 60; frame += 1) {
        await new Promise(requestAnimationFrame);
        const tab = document.querySelectorAll<HTMLElement>("[data-model-picker-pages] button")[1];
        if (tab !== undefined) {
            tab.click();
            return;
        }
    }
});
</script>

<template>
    <div ref="root" class="h-[720px] max-w-full" :style="{width: props.width === undefined ? '100%' : `${String(props.width)}px`}">
        <AgentConversationView class="h-full w-full" :ctx="shown" :services="services" :registry="registry" :renderers="labAgentRenderers" view-mode="turns" @action="onAction" />
    </div>
</template>
