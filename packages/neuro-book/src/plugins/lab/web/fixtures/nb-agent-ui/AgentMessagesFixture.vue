<script setup lang="ts">
/**
 * “消息”视图的外框：聊天区放占位，真实的聊天在它自己的场景里。
 *
 * 场景名以 `docked` 开头的挂一条替身侧轨（工作台右轨的最小结构：入口、`head`、`main`、`foot`），视图段送进它的 `main`、`foot`，展开时顶行
 * 右端送进 `head`；轨宽收着 48、展开 300，场景名带 `-200`、`-420` 时按那个宽。`docked-guest` 借着常驻视图段（`guest`）。其余场景按场景给的
 * `placement`（右边缘、不画）。
 * 宿主那一半照真实宿主做：`show-list` 时展开，展开好了调 `focusSearch`；视图段的展开收起按钮（`toggle-expanded`）切换展开；加号开合写回 `addBot.open`；
 * `pin-contact` 时改那个联系人的置顶值、按显示次序重排再交回（messages-host.ts），场景控件里的“回了话”模拟收到消息引起的重排。
 */
import {AgentMessages} from "@notnotype/nb-agent-ui/vue";
import type {MessagesSegmentPlacement} from "@notnotype/nb-agent-ui/vue";
import type {MessagesContact, MessagesContactSection} from "@notnotype/nb-agent-ui";
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import LabFixtureControls from "../../LabFixtureControls.vue";
import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {agentSceneLocale, provideAgentSceneText} from "./agent-text";
import {orderContacts, pluginOrderOf, withPinned, withReply} from "./messages-host";

const props = defineProps<LabFixtureProps>();
// 不用 `withAgentSceneText` 包：包装组件不转发 expose，宿主这一半要调外框的 `focusSearch`。
provideAgentSceneText(() => agentSceneLocale(props.input?.props?.locale));
const subject = useLabSubject<typeof AgentMessages>(() => props.input, ["open-contact", "retry-contacts", "show-list", "escape-search", "pin-contact", "add-bot", "chat"]);

const docked = computed(() => props.scene.startsWith("docked"));
const expanded = computed(() => props.input?.props?.expanded === true);
const railWidth = computed(() => {
    if (!expanded.value) return 48;
    const match = /-(200|420)(?:-|$)/u.exec(props.scene);
    return match === null ? 300 : Number(match[1]);
});

const mainEl = ref<HTMLElement | null>(null);
const footEl = ref<HTMLElement | null>(null);
const headEl = ref<HTMLElement | null>(null);
const guest = computed(() => props.scene === "docked-guest");
const placement = computed((): MessagesSegmentPlacement | undefined => {
    if (!docked.value) return undefined;
    if (mainEl.value === null || footEl.value === null) return {kind: "none"};
    return {kind: "rail", main: mainEl.value, foot: footEl.value, head: expanded.value ? headEl.value : null, guest: guest.value, width: railWidth.value};
});

const frameRef = ref<InstanceType<typeof AgentMessages> | null>(null);
async function showList(): Promise<void> {
    subject.write("props", "expanded", true);
    await nextTick();
    frameRef.value?.focusSearch();
}
const addBot = computed(() => props.input?.props?.addBot as {open: boolean} | null | undefined);
function setAddOpen(open: boolean): void {
    if (addBot.value) subject.write("props", "addBot", {...addBot.value, open});
}

// 联系人的次序由宿主排：归属插件交出的次序从场景刚载入时的样本反推，之后每次推送都按它与显示次序重排。
// 场景输入是 JSON，这里证明不了它的形状；形状由 messages.scenes.ts 的 `LabFixtureDefinition<typeof AgentMessages>` 检查。
const sections = computed((): readonly MessagesContactSection[] => (props.input?.props?.sections as readonly MessagesContactSection[] | undefined) ?? []);
const pluginOrder = ref<string[]>([]);
watch(() => props.scene, () => {
    pluginOrder.value = sections.value.flatMap((section) => pluginOrderOf(section.contacts));
}, {immediate: true});
function push(update: (contacts: readonly MessagesContact[]) => MessagesContact[]): void {
    subject.write("props", "sections", sections.value.map((section) => ({...section, contacts: orderContacts(update(section.contacts), pluginOrder.value)})));
}
/** 置顶总是成功：先交回新次序，再告诉组件有了结果（同真实宿主的先后）。 */
function pin(key: string, pinned: boolean, settled: () => void): void {
    push((contacts) => withPinned(contacts, key, pinned));
    settled();
}
/** 排在最后、没置顶的那个回了话：挪到没置顶的最前面，不是用户动的，列表不滚动。 */
const lastUnpinned = computed(() => sections.value.flatMap((section) => section.contacts).filter((contact) => contact.pinnedAt === null || contact.pinnedAt === undefined).at(-1) ?? null);
function reply(): void {
    const key = lastUnpinned.value?.key;
    if (key !== undefined) push((contacts) => withReply(contacts, key, "刚看完你发的大纲，第二卷的节奏可以再紧一点。"));
}
</script>

<template>
    <div class="flex h-[520px] max-w-full" :class="props.scene.includes('390') ? 'w-[390px]' : props.scene.startsWith('docked') ? 'w-[720px]' : 'w-[480px]'" :style="props.scene.includes('short') ? {height: '300px'} : undefined">
        <AgentMessages ref="frameRef" data-lab-subject class="min-w-0 flex-1" v-bind="{...subject.bindings.value, ...(placement === undefined ? {} : {placement})}" @show-list="showList" @toggle-expanded="subject.write('props', 'expanded', !expanded)" @pin-contact="pin" @add-bot-open="setAddOpen">
            <div class="grid h-full place-items-center text-sm text-[var(--text-muted)]">聊天区（AgentConversationView）</div>
        </AgentMessages>
        <nav v-if="docked" class="lab-rail" :class="{'lab-rail--expanded': expanded}" :style="{width: `${railWidth}px`}" aria-label="替身侧轨" data-lab-rail>
            <div class="lab-rail__top">
                <div class="lab-rail__entries">
                    <span class="i-lucide-message-circle lab-rail__entry" :class="{'lab-rail__entry--off': guest}" aria-hidden="true"></span>
                    <span v-if="guest" class="i-lucide-messages-square lab-rail__entry" aria-hidden="true"></span>
                </div>
                <div v-show="expanded" ref="headEl" class="lab-rail__head"></div>
            </div>
            <div ref="mainEl" class="lab-rail__main"></div>
            <div ref="footEl" class="lab-rail__foot"></div>
        </nav>
    </div>
    <LabFixtureControls>
        <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="text-[var(--text-secondary)]">模拟宿主</span>
            <Button size="sm" variant="secondary" data-lab-action="reply" :disabled="lastUnpinned === null" @click="reply">{{ lastUnpinned === null ? "没有没置顶的 bot" : `${lastUnpinned.name} 回了话` }}</Button>
        </div>
    </LabFixtureControls>
</template>

<style scoped>
/* 工作台右轨（WorkbenchToolStrip 的视图段）的最小结构：收着一列；展开时顶行左边入口带、右边 `head`，`main` 占满，底段是右对齐的一行。 */
.lab-rail {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    align-items: center;
    max-width: 100%;
    height: 100%;
    padding-block: 6px;
    border-inline-start: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    transition: width var(--motion-layout) var(--ease-layout);
}

.lab-rail--expanded {
    align-items: stretch;
    padding-block: 0;
}

.lab-rail__entries {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-bottom: 6px;
}

.lab-rail__top {
    display: flex;
    flex-direction: column;
    align-items: center;
}

.lab-rail--expanded .lab-rail__top {
    flex-direction: row;
    align-items: center;
    min-height: 36px;
    border-bottom: var(--border-w) solid var(--border-color);
}

.lab-rail--expanded .lab-rail__entries {
    flex-direction: row;
    padding-bottom: 0;
}

.lab-rail__head {
    display: flex;
    flex: 1 1 auto;
    justify-content: flex-end;
    min-width: 0;
}

.lab-rail__head:has([data-rail-head-wide]) {
    flex-basis: 100%;
}

.lab-rail--expanded .lab-rail__top:has([data-rail-head-wide]) .lab-rail__entries {
    display: none;
}

.lab-rail__entry--off {
    color: var(--text-muted);
}

.lab-rail--expanded .lab-rail__foot {
    align-items: flex-end;
    padding-inline: 6px;
}

.lab-rail__entry {
    width: 20px;
    height: 20px;
    margin: 8px;
    color: var(--accent-text);
}

.lab-rail__main {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    width: 100%;
    min-height: 0;
    overflow: hidden;
}

.lab-rail--expanded .lab-rail__main {
    align-items: stretch;
}

.lab-rail__foot {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    padding-bottom: 6px;
}
</style>
