<script setup lang="ts">
import {computed, nextTick, onMounted, ref, watch} from "vue";

import {Button, IconButton, OverlayScrollbar} from "@notnotype/nb-ui/components";

import {guideOf} from "../../../shared/contracts";
import type {ExternalAgentConnect} from "../../../shared/contracts";
import ProviderIcon from "../ProviderIcon.vue";
import {useModelsText} from "../../text";
import AllModelsList from "./AllModelsList.vue";
import AllProviders from "./AllProviders.vue";
import ExternalAgentSetup from "./ExternalAgentSetup.vue";
import ModelQuestions from "./ModelQuestions.vue";
import {CHATGPT_TARGET, EXTERNAL_TARGET, LOCAL_APPS, LOCAL_TARGET, RELAY_TARGET, relayName} from "../../connect/panel-state";
import type {ConnectPanelState} from "../../connect/panel-state";
import PickModel from "./PickModel.vue";
import PickProvider from "./PickProvider.vue";
import ProviderKeyForm from "./ProviderKeyForm.vue";

/**
 * 接上模型面板（同名 .md，docs/specs/models/connect.md）：头上是返回与这一页的标题，下面是各页。换页时前进从右进、返回从左进，
 * 减弱动效时只淡入；Esc 等同返回（输入法组字、菜单开着时不算）。选一家再返回发 `leave`，交给宿主回到第一屏。接好了没有由宿主
 * 看快照，面板不另发事件。
 */
const props = withDefaults(defineProps<{
    panel: ConnectPanelState;
    /** 放进别的页面里（设置的“服务商与模型”页）：高度随内容，由外面滚；选一家页上用“先不接”代替返回。 */
    inline?: boolean;
    /** 选一家页上能不能离开；一家都还没有时宿主没有别的可看，不给出口。 */
    leavable?: boolean;
    /** 别的接法里的“ChatGPT 账号”：宿主接得住 `sign-in` 时给，`added` 是已经添加过；为 null 时那一行停用。 */
    chatgpt?: {readonly added: boolean} | null;
    /** 打开设置里的“服务商与模型”；填密钥页据此给一个去处。放在设置里（`inline`）时不给。 */
    openSettings?: () => void;
    /** 本机外部 Agent 的检测与登录；不给时“别的接法”里没有这一组。 */
    external?: ExternalAgentConnect | null;
}>(), {inline: false, leavable: true, chatgpt: null, openSettings: undefined, external: null});
const emit = defineEmits<{
    (e: "leave"): void;
    /** 点了“ChatGPT 账号”：登录不在面板里做，交给宿主。 */
    (e: "sign-in"): void;
}>();
const text = useModelsText();
const view = computed(() => props.panel.view.value);
const scroller = ref<HTMLElement | null>(null);
const root = ref<HTMLElement | null>(null);
const keyForm = ref<InstanceType<typeof ProviderKeyForm> | null>(null);

onMounted(() => void props.panel.load());

const target = computed(() => view.value.target ?? "");
const agent = computed(() => props.external?.rows().find((row) => `${EXTERNAL_TARGET}${row.id}` === target.value) ?? null);
const targetName = computed(() => {
    if (agent.value !== null) return agent.value.name;
    if (target.value === LOCAL_TARGET) return text("connect.all.local");
    if (target.value === RELAY_TARGET) return text("connect.all.relay");
    return guideOf(target.value)?.name ?? view.value.templates.find((template) => template.id === target.value)?.name ?? target.value;
});
/** 选模型页“某某接上了”：中转站写地址的主机名（服务商就叫这个名字，connect.md 输出 4），本机写选的软件。 */
const connectedName = computed(() => {
    if (target.value === RELAY_TARGET) return relayName(view.value.draft.url) ?? targetName.value;
    if (target.value === LOCAL_TARGET) return LOCAL_APPS[view.value.draft.local].name;
    return targetName.value;
});
/** 填密钥页标题里的图标：本机按选的软件，中转站用空白模板的首字母块。 */
const iconTemplate = computed(() => (agent.value !== null ? agent.value.template : target.value === LOCAL_TARGET ? view.value.draft.local : target.value === RELAY_TARGET ? "blank-openai" : target.value));
const iconName = computed(() => (target.value === LOCAL_TARGET ? LOCAL_APPS[view.value.draft.local].name : targetName.value));

function back(): void {
    if (props.panel.back()) emit("leave");
}
function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    // 没有可返回的：留给外面（设置窗口按 Esc 关掉自己）。
    if (view.value.page === "pick" && !props.leavable) return;
    event.preventDefault();
    back();
}

// 换页后焦点：填密钥页在第一个空着的输入框，别的页在页上第一个控件，没有就在返回按钮（输出 9）。
watch(() => view.value.page, async (page) => {
    await nextTick();
    scroller.value?.scrollTo({top: 0});
    if (page === "key") {
        keyForm.value?.focusFirst();
        return;
    }
    const first = scroller.value?.querySelector<HTMLElement>("input, button:not(:disabled), a[href]");
    (first ?? root.value?.querySelector<HTMLElement>("[data-connect-back]"))?.focus({preventScroll: true});
});
</script>

<template>
    <section ref="root" class="connect-panel" :class="{'connect-panel--inline': inline}" :data-connect-page="view.page" :data-connect-phase="view.phase" :data-connect-failure="view.failure ?? undefined" @keydown="onKeydown">
        <header class="connect-panel__head">
            <IconButton v-if="view.page !== 'pick' || (leavable && !inline)" :aria-label="text('connect.back')" :title="text('connect.back')" icon-class="i-lucide-arrow-left" size="md" data-connect-back @click="back" />
            <component :is="inline ? 'h4' : 'h2'" class="connect-panel__title">
                <template v-if="view.page === 'pick'">{{ !inline ? text("connect.pick.title") : leavable ? text("connect.pick.another") : text("connect.pick.first") }}</template>
                <template v-else-if="view.page === 'ask'">{{ text("connect.ask.title") }}</template>
                <template v-else-if="view.page === 'all'">{{ text("connect.all.title") }}</template>
                <template v-else-if="view.page === 'key' || view.page === 'external'">
                    <ProviderIcon :template="iconTemplate" :name="iconName" :size="20" />
                    <span class="truncate">{{ targetName }}</span>
                </template>
                <template v-else-if="view.page === 'pick-model'">
                    <span class="connect-panel__ok" aria-hidden="true"><span class="i-lucide-check size-3.5" /></span>
                    <span class="truncate">{{ text("connect.model.connected", {name: connectedName}) }}</span>
                </template>
                <template v-else>{{ text("connect.model.main") }}</template>
            </component>
            <button v-if="view.page === 'pick'" type="button" class="connect-panel__ask nb-focus-ring" data-connect-ask @click="panel.go('ask')">{{ text("connect.pick.whatIs") }}</button>
            <Button v-if="view.page === 'pick' && inline && leavable" size="sm" variant="ghost" data-connect-leave @click="back">{{ text("connect.pick.leave") }}</Button>
        </header>
        <div class="connect-panel__body">
            <div ref="scroller" class="connect-panel__scroll">
                <div :key="view.page" class="connect-panel__page" :class="view.direction === 'back' ? 'connect-panel__page--back' : 'connect-panel__page--forward'">
                    <PickProvider v-if="view.page === 'pick'" :templates="view.templates" :recommended-price="view.recommendedPrice" @choose="panel.choose($event)" @others="panel.go('all')" />
                    <ModelQuestions v-else-if="view.page === 'ask'" :recommended-price="view.recommendedPrice" />
                    <AllProviders v-else-if="view.page === 'all'" :templates="view.templates" :chatgpt="chatgpt" :external="external?.rows() ?? []" @choose="(id) => id === CHATGPT_TARGET ? emit('sign-in') : panel.choose(id)" />
                    <template v-else-if="view.page === 'external'">
                        <ExternalAgentSetup v-if="agent !== null && external !== null" :key="agent.id" :row="agent" @detect="external.detect(agent.id)" @install="external.install(agent.id)" @sign-in="external.signIn(agent.id)" @start="external.start(agent.id)" />
                    </template>
                    <ProviderKeyForm v-else-if="view.page === 'key'" ref="keyForm" :panel="panel" :name="targetName" :open-settings="inline ? undefined : openSettings" />
                    <PickModel v-else-if="view.page === 'pick-model'" :panel="panel" />
                    <AllModelsList v-else :panel="panel" />
                </div>
            </div>
            <OverlayScrollbar v-if="!inline" :target="scroller" />
        </div>
    </section>
</template>

<style scoped>
.connect-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    min-height: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
}
.connect-panel__head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 56px;
    padding: 0 16px 0 12px;
}
.connect-panel__title {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--text-md);
    font-weight: 600;
}
.connect-panel__ok {
    flex: none;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--status-success-bg);
    color: var(--status-success);
}
.connect-panel__ask {
    flex: none;
    padding: 4px;
    border-radius: var(--radius-inline);
    font-size: var(--text-xs);
    color: var(--accent-text);
}
.connect-panel__body {
    position: relative;
    flex: 1;
    min-height: 0;
}
.connect-panel__scroll {
    height: 100%;
    overflow-y: auto;
    scrollbar-width: none;
}
.connect-panel__page {
    padding: 2px 20px 28px;
}
/* 放在别的页面的卡片里：高度随内容，左右内边距同卡片里的行，头上没有返回时标题与内容对齐。 */
.connect-panel--inline,
.connect-panel--inline .connect-panel__scroll {
    height: auto;
    overflow: visible;
}
.connect-panel--inline .connect-panel__head {
    height: 52px;
    padding-inline: var(--space-6) var(--space-5);
}
.connect-panel--inline .connect-panel__head:has([data-connect-back]) {
    padding-left: var(--space-4);
}
.connect-panel--inline .connect-panel__title {
    margin: 0;
}
.connect-panel--inline .connect-panel__page {
    padding: 0 var(--space-6) var(--space-6);
}
.connect-panel__page--forward {
    animation: connect-page-forward var(--motion-move) var(--ease-layout);
}
.connect-panel__page--back {
    animation: connect-page-back var(--motion-move) var(--ease-layout);
}
@keyframes connect-page-forward {
    from {
        opacity: 0;
        transform: translateX(16px);
    }
}
@keyframes connect-page-back {
    from {
        opacity: 0;
        transform: translateX(-16px);
    }
}
@media (prefers-reduced-motion: reduce) {
    .connect-panel__page--forward,
    .connect-panel__page--back {
        animation-name: connect-page-fade;
    }
}
@keyframes connect-page-fade {
    from {
        opacity: 0;
    }
}
</style>

<style>
/* 各页共用的行、输入框、图标按钮与折叠区：只在面板里生效。 */
.connect-panel .connect-row {
    display: flex;
    align-items: center;
    gap: 11px;
    width: 100%;
    min-height: 40px;
    padding: 4px 10px;
    border-radius: 7px;
    text-align: left;
    color: var(--text-main);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.connect-panel .connect-row:not(:disabled):hover {
    background: var(--bg-hover);
}
.connect-panel .connect-row:disabled {
    cursor: default;
}
.connect-panel .connect-row:disabled > :not(.connect-row__end) {
    opacity: 0.62;
}
.connect-panel .connect-row__name {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.connect-panel .connect-row__end {
    flex: none;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.connect-panel .connect-field {
    display: block;
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--bg-input);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-main);
    outline: none;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.connect-panel .connect-field::placeholder {
    color: var(--text-muted);
    opacity: 1;
}
.connect-panel .connect-field:focus-visible {
    box-shadow: inset 0 0 0 1.5px var(--accent-main);
}
.connect-panel .connect-field--bad {
    box-shadow: inset 0 0 0 1.5px var(--status-danger);
}
.connect-panel .connect-icon {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.connect-panel .connect-icon:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.connect-panel .connect-fold {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-move) var(--ease-layout);
}
.connect-panel .connect-fold > div {
    min-height: 0;
    overflow: hidden;
}
.connect-panel .connect-fold--open {
    grid-template-rows: 1fr;
}
</style>
