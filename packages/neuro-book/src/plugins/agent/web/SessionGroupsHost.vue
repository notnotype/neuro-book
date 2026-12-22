<script setup lang="ts">
/**
 * “会话”视图（docs/specs/agent/conversation.md 输出 82）：会话面板（搜索、筛选、新对话与“自己开的”列表）前面放按 bot 分组的派出去的活。
 * 活的数据与聊天里那一条共用按根借来的树（`dispatch.ts`）：只在视图有效可见时借，看不见 30 秒后由借用管理退订。
 * 点一行、停掉、“在会话里看”的标记交给插件（`plugin.ts` 的 `focusWork`、`stopWork`），这里只画与转发。
 */
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";
import type {ShallowRef} from "vue";

import {AgentWorkGroups} from "@notnotype/nb-agent-ui/vue";
import type {AgentWorkGroup} from "@notnotype/nb-agent-ui";
import {formatListTime} from "@notnotype/nb-agent-ui";

import type {ViewContext} from "nbook/plugins/workbench/web/contracts";

import {contactKey} from "./contact-opener";
import {worksOf} from "./dispatch";
import type {DispatchTrees, Work} from "./dispatch";
import type {OwnerProvider} from "./owner-providers";
import type {SessionHost} from "./session-host";
import type {SessionListStore} from "./session-list";
import SessionPanelHost from "./SessionPanelHost.vue";
import {duration} from "./subagent-card";
import {useAgentPageText} from "./text";
import {workLine, workTitle} from "./work-text";

const props = defineProps<{
    context: ViewContext;
    host: SessionHost;
    list: SessionListStore;
    pickProfile: () => Promise<string | null | undefined>;
    labels: {readonly renameTitle: string; readonly rename: string; readonly cancel: string};
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    trees: DispatchTrees;
    locale: "zh-CN" | "en-US";
    now: () => number;
    /** 没成的原因（取到了才有）。 */
    errorOf: (sessionId: string, runId: string) => string | null;
    /** 要标出来的那一件（“在会话里看”）；点了别的行或离开视图时这里写回 null。 */
    highlight: ShallowRef<{readonly root: string; readonly workId: string} | null>;
    /** 命令“搜索会话”每来一次加一：视图挂着或挂上时聚焦搜索框。 */
    searchRequest: ShallowRef<number>;
    /** 点了一件活：回到消息视图、那个 bot 的主对话里摊开它。 */
    showWork: (contact: string, root: string, workId: string) => void;
    stopWork: (root: string, workId: string) => void;
    /** “自己开的”里选了会话或新建了：把消息视图带到前面、焦点给输入框；新建时带新建之前的会话 id（见 SessionPanelHost 的 `opened`）。 */
    opened: (created: {readonly from: string | null} | null) => void;
}>();

const t = useAgentPageText();

/** 有主对话的联系人，按名单的次序。 */
const contacts = computed(() => props.providers.flatMap(({plugin, provider}) => provider.contacts.value.flatMap((contact) => (contact.sessionId === null ? [] : [{key: contactKey({plugin, id: contact.id}), name: contact.name, avatar: contact.avatar, root: contact.sessionId}]))));

// 只在有效可见时借各主对话的树（输出 82 的最后一条）；换了联系人集合时还掉不在的。
const visible = computed(() => props.context.visible.value);
const borrows = new Map<string, () => void>();
watch([visible, contacts] as const, ([shown, list]) => {
    const wanted = new Set(shown ? list.map((contact) => contact.root) : []);
    for (const [root, release] of [...borrows]) {
        if (wanted.has(root)) continue;
        release();
        borrows.delete(root);
    }
    for (const root of wanted) if (!borrows.has(root)) borrows.set(root, props.trees.borrow(root));
}, {immediate: true});
onBeforeUnmount(() => {
    for (const release of borrows.values()) release();
    borrows.clear();
});
// 离开视图时标记消失（输出 82）。
watch(visible, (shown) => {
    if (!shown) props.highlight.value = null;
});

// 命令“搜索会话”：聚焦会话面板的搜索框。视图这时才挂上的话挂上时给（`handled` 记着取过的那一次）。
const rootRef = ref<HTMLElement | null>(null);
let handled = 0;
watch([() => props.searchRequest.value, rootRef] as const, async ([request, root]) => {
    if (request === handled || root === null) return;
    handled = request;
    await nextTick();
    root.querySelector<HTMLInputElement>("[data-panel-search] input, input[data-panel-search]")?.focus();
}, {immediate: true});

const collapsed = ref<ReadonlySet<string>>(new Set());
/** 搜索词同时查活的标题（输出 82）。 */
const needle = computed(() => props.list.query.value.trim().toLocaleLowerCase());

const timeOf = (work: Work): string => {
    if (work.state === "run") return work.at > 0 ? duration(props.now() - work.at) : "";
    return work.at > 0 ? formatListTime(work.at, props.now(), props.locale) : "";
};

const groups = computed((): AgentWorkGroup[] => contacts.value.flatMap((contact): AgentWorkGroup[] => {
    const tree = props.trees.trees.value.get(contact.root);
    const base = {key: contact.key, name: contact.name, ...(contact.avatar === undefined ? {} : {avatar: contact.avatar}), expanded: !collapsed.value.has(contact.key)};
    if (tree === undefined) return [];
    if (tree.items === null) return tree.failed ? [{...base, state: {kind: "failed", message: t("conversation.dispatch.groupFailed")}, works: []}] : [];
    const works = worksOf(contact.root, tree.items)
        .map((work) => ({work, view: {id: work.id, title: workTitle(work, t), state: work.state, line: workLine(work, t, props.errorOf), time: timeOf(work)}}))
        .filter(({view}) => needle.value === "" || view.title.toLocaleLowerCase().includes(needle.value))
        .map(({view}) => view);
    // 没派过活的联系人不出组；在搜索时没有命中的组也不出。
    return works.length === 0 ? [] : [{...base, state: {kind: "ready"}, works}];
}));

const rootOf = (key: string): string | null => contacts.value.find((contact) => contact.key === key)?.root ?? null;
const highlight = computed(() => {
    const wanted = props.highlight.value;
    if (wanted === null) return null;
    const contact = contacts.value.find((entry) => entry.root === wanted.root);
    return contact === undefined ? null : {groupKey: contact.key, workId: wanted.workId};
});

function toggle(key: string, expanded: boolean): void {
    const next = new Set(collapsed.value);
    if (expanded) next.delete(key);
    else next.add(key);
    collapsed.value = next;
}

function show(key: string, workId: string): void {
    const root = rootOf(key);
    props.highlight.value = null;
    if (root !== null) props.showWork(key, root, workId);
}

function stop(key: string, workId: string): void {
    const root = rootOf(key);
    if (root !== null) props.stopWork(root, workId);
}

function retry(key: string): void {
    const root = rootOf(key);
    if (root !== null) props.trees.reload(root);
}
</script>

<template>
    <div ref="rootRef" class="h-full w-full" data-session-groups>
        <SessionPanelHost :store="props.list" :host="props.host" :pick-profile="props.pickProfile" :labels="props.labels" :list-title="groups.length > 0 ? t('conversation.dispatch.own') : null" @opened="props.opened">
            <template #lead>
                <AgentWorkGroups :groups="groups" :highlight="highlight" :locale="props.locale" @toggle-group="toggle" @show-work="show" @stop-work="stop" @retry-group="retry" />
            </template>
        </SessionPanelHost>
    </div>
</template>
