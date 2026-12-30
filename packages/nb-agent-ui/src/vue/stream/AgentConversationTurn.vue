<script setup lang="ts">
import {computed, nextTick, ref, watch} from "vue";
import {Spinner} from "@notnotype/nb-ui/components";
import type {
    AgentConversationContext,
    AgentConversationServices,
    AssistantMessageView,
    MessageView,
    UserMessageView,
} from "../../types";
import {visibleEntries, type AgentViewRegistry, type RoleEntry} from "../../registry";
import {buildTurn, defaultTurnExpanded} from "../../conversation-turns";
import AgentChainSummary from "./AgentChainSummary.vue";
import AgentDeliveryNotice from "./AgentDeliveryNotice.vue";
import AgentInsertedEntry from "./AgentInsertedEntry.vue";
import AgentFileChanges from "./AgentFileChanges.vue";
import AgentMessageActions from "./AgentMessageActions.vue";
import AgentMessageEditor from "./AgentMessageEditor.vue";
import AgentRetryNotice from "./AgentRetryNotice.vue";
import AgentTurnBlock from "./AgentTurnBlock.vue";
import AgentUserContent from "./AgentUserContent.vue";
import {describeTurn, describeUsage} from "../../process-summary";
import {formatClockMinute, formatFullTimestamp} from "../../format";
import {useBrokenAvatar} from "../broken-avatar";
import {useAgentRenderers, useAgentText} from "../host";
import type {ViewAction} from "../view-action";

const props = withDefaults(defineProps<{
    messages: readonly MessageView[];
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
    latest: boolean;
    /** 它后面的组都是插进来的消息（最新一组自己也算）：默认展开与前一组还在跑的工具按它判断。缺省同 `latest`（没有插进来的消息的宿主）。 */
    latestSpoken?: boolean;
    first: boolean;
    /** 对话视图的 processDisclosure：live 时运行中这一轮的思维链与工具组默认展开。 */
    processDisclosure?: "collapsed" | "live";
}>(), {
    processDisclosure: "collapsed",
});

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
}>();

const {t, text, locale} = useAgentText();

/*
 * 整理这一轮只依赖下面几个值，各自算成 computed：宿主整体替换 ctx 时（例如每秒换 now）它们的值没变，这一轮就不重新整理。
 * 只有运行中的最新一轮（含它之后只隔着插进来的消息的）用 now 算用时。
 */
const latestSpoken = computed(() => props.latestSpoken ?? props.latest);
const run = computed(() => props.ctx.run);
const history = computed(() => props.ctx.history);
const now = computed(() => (latestSpoken.value && props.ctx.run.status !== "idle" ? props.ctx.now : 0));
const runSpans = computed(() => props.ctx.runSpans);

const placement = computed(() => props.ctx.interaction.placement ?? "wizard");

const turn = computed(() => buildTurn(props.messages, {
    registry: props.registry,
    run: run.value,
    history: history.value,
    now: now.value,
    runSpans: runSpans.value,
    placement: placement.value,
}, {isLatest: props.latest, isLatestSpoken: latestSpoken.value, isFirst: props.first}));

/** 运行中逐步展开：只对运行中与等待回答的这一轮生效，结束后回到默认折叠。 */
const live = computed(() => props.processDisclosure === "live" && (turn.value.status === "running" || turn.value.status === "waiting"));

/** 刚到的消息才淡入：消息时间离宿主的“现在”不超过这个值。打开历史会话时挂上来的都比它旧，不播入场。 */
const INSERTED_FRESH_MS = 5_000;
/** 容许消息时间比宿主时钟略晚（两处时钟的小误差）；更晚的不算刚到。 */
const INSERTED_FUTURE_SLACK_MS = 1_000;

/**
 * 只在挂载时判一次：插进来的这一组整个生命周期里消息不变，之后 `now` 走远不该让它再动。宿主与写日志的是同一台机器时钟才可比；
 * 时钟差得多时顶多不淡入，不影响内容。消息时间比 `now` 晚得多（对不上的时钟）同样不淡入，免得打开历史会话时每条都播一次。
 */
const insertedEntering = (() => {
    const inserted = turn.value.inserted;
    if (inserted === null) return false;
    const age = props.ctx.now - inserted.timestamp;
    return age >= -INSERTED_FUTURE_SLACK_MS && age <= INSERTED_FRESH_MS;
})();

/**
 * 助手一侧的角色行：有内容或还没结束时画。被插进来的消息拆开的后一组（`continued`）有内容时同样重新出一次角色行，
 * 没内容（只有分隔线、空回复）就不画：一个下面什么都没有的角色行只是噪声。
 * 插进来的那一组（`inserted`）自己没有助手一侧；它是运行中的最新一组时 `status` 随运行状态，角色行（带转圈）就是下面“正在回复”的位置。
 */
const hasAssistantSide = computed(() => turn.value.blocks.length > 0 || turn.value.status !== "done");

// ─── 整轮收起 ───────────────────────────────────────────────────────────

/** 用户手动设定过的整轮展开状态；为 null 时跟随默认规则，所以运行结束时会自动收起。 */
const manualExpanded = ref<boolean | null>(null);

/**
 * 进行中的调用：含它们的轮次不自动收起（ctx `activeCalls`）。宿主在集合没变时不换数组的引用；先单独取出数组，ctx 整体换了而
 * 数组没换时 computed 的值不变，下游不重算。
 */
const activeList = computed(() => props.ctx.activeCalls);
const activeCalls = computed(() => new Set(activeList.value ?? []));
const expanded = computed(() => !turn.value.foldable || (manualExpanded.value ?? defaultTurnExpanded(turn.value, latestSpoken.value, activeCalls.value)));
const processBlocks = computed(() => turn.value.blocks.slice(0, turn.value.outcomeStart));
/** 批活条始终独立挂载在过程容器之外，轮次结束自动收起或手动切换过程时不重挂，展开态与内部焦点不丢。 */
const pinnedIds = computed(() => new Set(turn.value.pinnedGroups.map((block) => block.id)));
const collapsibleProcessBlocks = computed(() => processBlocks.value.filter((block) => !pinnedIds.value.has(block.id)));
const showSummary = computed(() => turn.value.foldable && collapsibleProcessBlocks.value.length > 0);
const outcomeBlocks = computed(() => turn.value.blocks.slice(turn.value.outcomeStart));

const summaryRef = ref<InstanceType<typeof AgentChainSummary> | null>(null);
const processRef = ref<HTMLElement | null>(null);

// 运行结束、整轮自动收起时，焦点若在将被收起的过程里，移到整轮摘要行，免得落回页面开头。
// 侦听器在界面更新之前执行，这时过程还在页面上。
watch(expanded, (now, before) => {
    if (before && !now && typeof document !== "undefined" && processRef.value?.contains(document.activeElement)) {
        void nextTick(() => (summaryRef.value?.$el as HTMLElement | undefined)?.focus());
    }
});

const turnDescription = computed(() => describeTurn(turn.value.metrics));
const turnLabel = computed(() => turnDescription.value.parts.map(text).join(" · "));
const turnAlert = computed(() => turnDescription.value.alert === null ? "" : text(turnDescription.value.alert));

// ─── 角色行 ─────────────────────────────────────────────────────────────

const FALLBACK_ROLE: RoleEntry = {id: "unknown", icon: "i-lucide-circle-user", label: "", tone: "neutral"};

function role(id: string): RoleEntry {
    return props.registry.list("roles").find((entry) => entry.id === id) ?? FALLBACK_ROLE;
}

/** 开这一轮的话是谁说的：别的会话发来的（父 Agent）用它带的头像与名称，否则是用户角色。色调都是用户的。 */
const userRole = computed((): RoleEntry => {
    const base = role("user");
    const author = turn.value.user?.author;
    return author === undefined ? base : {...base, icon: author.icon, label: author.label};
});
const assistantRole = computed(() => role("assistant"));
/** 会话 Profile 的图标比角色的默认图标更具体。 */
const assistantIcon = computed(() => props.ctx.session?.profileIcon || assistantRole.value.icon);
/** bot 档给出头像图时画圆角方头像，读不出来退回 Profile 图标。 */
const {src: assistantAvatar, onError: onAssistantAvatarError} = useBrokenAvatar(() => props.ctx.session?.avatar ?? null);
/**
 * 助手一侧写会话 Profile 的显示名（“写作助手”“星璃”），缺才写角色表里的名字。
 */
const assistantName = computed(() => props.ctx.session?.profileName || text(assistantRole.value.label));
const userHasBranch = computed(() => turn.value.user !== null && (props.ctx.branches[turn.value.user.id]?.total ?? 0) > 1);
const assistantHasBranch = computed(() => turn.value.outcomeMessage !== null && (props.ctx.branches[turn.value.outcomeMessage.id]?.total ?? 0) > 1);

/** 这一轮最后一条助手消息，角色行的模型与时间取自它。 */
const lastAssistant = computed(() => props.messages.findLast((message): message is AssistantMessageView => message.kind === "assistant") ?? null);

const statusLabel = computed(() => {
    switch (turn.value.status) {
        case "running": return props.ctx.run.phase || t("turn.running");
        case "waiting": return t("turn.waiting");
        case "error": return t("turn.error");
        // 被停止的一轮在末尾那一行写“已停止”（它停在停下的位置、整轮收起时也露出），角色行不重复。
        case "stopped":
        case "done": return "";
    }
});

// ─── 轮末汇总 ───────────────────────────────────────────────────────────

const usage = computed(() => describeUsage(turn.value.metrics, props.ctx.usage.currency, {showDuration: hasAssistantSide.value}));

function openFileDiff(path: string) {
    const file = turn.value.changedFiles.find((item) => item.change.path === path);
    if (file !== undefined) {
        emit("action", {type: "file.openDiff", path, toolCallId: file.toolCallId});
    }
}

// ─── 消息操作 ───────────────────────────────────────────────────────────

function messageActionItems(message: MessageView): Array<{id: string; icon: string; label: string}> {
    return visibleEntries(props.registry.list("messageActions"), props.ctx)
        .filter((entry) => entry.messageKinds.includes(message.kind) && (entry.appliesTo?.(message) ?? true))
        .map((entry) => ({id: entry.id, icon: entry.icon, label: text(entry.label)}));
}

/** 用户一侧的消息没有结果节点；助手一侧带上这一轮的结果调用。 */
function runMessageAction(message: MessageView, id: string, outcomeCallId: string | null = null) {
    const entry = props.registry.list("messageActions").find((item) => item.id === id);
    if (entry !== undefined) {
        emit("action", entry.toAction(message, {outcomeCallId}));
    }
}

const renderers = useAgentRenderers();

function pendingLabel(message: UserMessageView): string {
    return message.ahead === undefined || message.ahead === 0 ? t("user.sending") : t("user.ahead", {count: message.ahead});
}

/**
 * 只有表情的用户消息不画气泡（Spec“消息”）：有附件、正文被省略时照常画（省略时旁边还有“仅显示预览”）；就地编辑时整块换成编辑器，
 * 不走这里。判断由宿主给（`promptBareness`）。
 */
function bare(message: UserMessageView): boolean {
    if (message.contentOmitted) return false;
    const texts: string[] = [];
    for (const block of message.blocks) {
        if (block.kind !== "text") return false;
        texts.push(block.text);
    }
    return renderers.value.promptBareness(texts);
}
</script>

<template>
    <article class="acv-turn" :data-turn-status="turn.status" :data-inserted-turn="turn.inserted !== null || undefined" :data-continued="turn.continued || undefined">
        <div v-if="turn.user" class="acv-message" data-role="user" :data-self="turn.user.author === undefined ? 'true' : undefined">
            <header class="acv-message__head">
                <span v-if="turn.user.author !== undefined" class="acv-avatar" :data-tone="userRole.tone" aria-hidden="true"><span :class="userRole.icon" /></span>
                <span class="acv-role" :class="{'sr-only': turn.user.author === undefined}">{{ text(userRole.label) }}</span>
                <time class="acv-meta" :title="formatFullTimestamp(turn.user.timestamp, locale)">{{ formatClockMinute(turn.user.timestamp, locale) }}</time>
                <template v-if="turn.user.delivery === 'pending'">
                    <!-- 合并留着的话发出的那一条：前面别人的话先跑，写还有几条，免得看着像卡住（ui/agent-conversation-view.md）。 -->
                    <Spinner size="sm" :label="pendingLabel(turn.user)" />
                    <span class="acv-meta" aria-hidden="true" data-user-pending>{{ pendingLabel(turn.user) }}</span>
                </template>
                <AgentMessageActions
                    class="acv-message__actions"
                    :class="{'is-pinned': userHasBranch}"
                    :actions="messageActionItems(turn.user)"
                    :branch="props.ctx.branches[turn.user.id] ?? null"
                    :branch-disabled="props.ctx.run.status !== 'idle'"
                    :compact="turn.user.author === undefined"
                    @select="runMessageAction(turn.user, $event)"
                    @branch="emit('action', {type: 'branch.switch', messageId: turn.user.id, direction: $event})"
                />
            </header>
            <AgentMessageEditor
                v-if="props.ctx.editing?.messageId === turn.user.id"
                class="acv-user-editor"
                :text="props.ctx.editing.text"
                :loading="props.ctx.editing.loading"
                :services="props.services"
                @submit="emit('action', {type: 'message.editSubmit', messageId: turn.user!.id, text: $event})"
                @cancel="emit('action', {type: 'message.editCancel'})"
            />
            <div v-else-if="bare(turn.user)" class="acv-user-bare" data-user-bare>
                <AgentUserContent
                    :message="turn.user"
                    :resolve-attachment-url="props.services.resolveAttachmentUrl"
                    @action="emit('action', $event)"
                />
            </div>
            <div v-else class="acv-user-bubble">
                <AgentUserContent
                    :message="turn.user"
                    :resolve-attachment-url="props.services.resolveAttachmentUrl"
                    @action="emit('action', $event)"
                />
            </div>
            <AgentDeliveryNotice
                v-if="turn.user.delivery === 'unknown'"
                class="acv-user-delivery"
                @resend="emit('action', {type: 'message.resend', messageId: turn.user!.id})"
                @dismiss="emit('action', {type: 'message.dismiss', messageId: turn.user!.id})"
            />
        </div>

        <!-- 对话里还没有轮次时的线（空对话里先 /reload、/clear）：不属于任何回复，画在气泡之外 -->
        <AgentTurnBlock
            v-for="block in turn.leading"
            :key="block.id"
            :block="block"
            :ctx="props.ctx"
            :services="props.services"
            :registry="props.registry"
            :turn-status="turn.status"
            :last="false"
            @action="emit('action', $event)"
        />

        <!-- 插进来的消息：自成一组，不在 blocks 里，不受整轮收起管 -->
        <AgentInsertedEntry
            v-if="turn.inserted"
            :message="turn.inserted"
            :services="props.services"
            :entering="insertedEntering"
            @action="emit('action', $event)"
        />

        <div v-if="hasAssistantSide" class="acv-message" data-role="assistant" :data-status="turn.status">
            <header class="acv-message__head">
                <img v-if="assistantAvatar !== null" :src="assistantAvatar" alt="" class="acv-avatar-img" draggable="false" data-turn-avatar @error="onAssistantAvatarError">
                <span v-else class="acv-avatar" :data-tone="assistantRole.tone" aria-hidden="true"><span :class="assistantIcon" /></span>
                <span class="acv-role" :title="assistantName">{{ assistantName }}</span>
                <time v-if="lastAssistant" class="acv-meta acv-meta--reply-time" :title="formatFullTimestamp(lastAssistant.timestamp, locale)">{{ formatClockMinute(lastAssistant.timestamp, locale) }}</time>
                <Spinner v-if="turn.status === 'running'" size="sm" :label="statusLabel" />
                <span v-if="statusLabel" class="acv-badge acv-badge--state" :data-status="turn.status">{{ statusLabel }}</span>
                <span v-if="lastAssistant?.model" class="acv-badge acv-badge--model" :title="lastAssistant.model">{{ lastAssistant.model }}</span>
                <AgentMessageActions
                    v-if="turn.outcomeMessage"
                    class="acv-message__actions"
                    :class="{'is-pinned': assistantHasBranch}"
                    :actions="messageActionItems(turn.outcomeMessage)"
                    :branch="props.ctx.branches[turn.outcomeMessage.id] ?? null"
                    :branch-disabled="props.ctx.run.status !== 'idle'"
                    @select="runMessageAction(turn.outcomeMessage, $event, turn.outcomeCallId)"
                    @branch="emit('action', {type: 'branch.switch', messageId: turn.outcomeMessage!.id, direction: $event})"
                />
            </header>

            <div class="acv-blocks">
                <!-- 已结束的轮次：过程收成一行摘要，翻看历史时只看结果与轮末汇总 -->
                <AgentChainSummary
                    v-if="showSummary"
                    ref="summaryRef"
                    class="acv-turn-summary"
                    :expanded="expanded"
                    :label="turnLabel"
                    :alert="turnAlert"
                    :title="turnLabel"
                    data-turn-summary
                    @update:expanded="manualExpanded = $event"
                />
                <!-- 一轮中途压缩过：收起时分隔线也要看得到（展开时它就在过程里） -->
                <AgentTurnBlock
                    v-for="block in (expanded ? [] : turn.processDividers)"
                    :key="block.id"
                    :block="block"
                    :ctx="props.ctx"
                    :services="props.services"
                    :registry="props.registry"
                    :turn-status="turn.status"
                    :last="false"
                    @action="emit('action', $event)"
                />
                <div v-if="expanded && collapsibleProcessBlocks.length > 0" ref="processRef" class="acv-process" :data-foldable="showSummary || undefined">
                    <AgentTurnBlock
                        v-for="(block, index) in collapsibleProcessBlocks"
                        :key="block.id"
                        :block="block"
                        :ctx="props.ctx"
                        :services="props.services"
                        :registry="props.registry"
                        :turn-status="turn.status"
                        :live="live"
                        :last="index === collapsibleProcessBlocks.length - 1 && turn.pinnedGroups.length === 0 && outcomeBlocks.length === 0"
                        @action="emit('action', $event)"
                    />
                </div>
                <!-- 批活折叠条：始终留在同一挂载点，过程收起或展开时不重挂，保持展开态与焦点 -->
                <AgentTurnBlock
                    v-for="block in turn.pinnedGroups"
                    :key="block.id"
                    :block="block"
                    :ctx="props.ctx"
                    :services="props.services"
                    :registry="props.registry"
                    :turn-status="turn.status"
                    :last="false"
                    @action="emit('action', $event)"
                />
                <AgentTurnBlock
                    v-for="block in outcomeBlocks"
                    :key="block.id"
                    :block="block"
                    :ctx="props.ctx"
                    :services="props.services"
                    :registry="props.registry"
                    :turn-status="turn.status"
                    :last="false"
                    @action="emit('action', $event)"
                />
                <p v-if="turn.status === 'stopped'" class="acv-stopped">
                    <span class="i-lucide-square acv-stopped__icon" aria-hidden="true" />{{ t("turn.stopped") }}
                </p>
            </div>

            <!-- 等重发的一行：自己读 ctx.now，所以这一轮的 now 计算量不必随秒变。是否可见由它按 run.retry 定。 -->
            <AgentRetryNotice v-if="props.latest && turn.status === 'running'" :ctx="props.ctx" />

            <!-- 轮末汇总：改动文件常显靠左，用量默认安静隐藏、悬停或键盘聚焦该条消息时显现 -->
            <footer v-if="turn.changedFiles.length > 0 || usage.parts.length > 0" class="acv-turn-end" :class="{'acv-turn-end--usage-only': turn.changedFiles.length === 0}">
                <AgentFileChanges
                    v-if="turn.changedFiles.length > 0"
                    :files="turn.changedFiles.map((file) => file.change)"
                    @open="openFileDiff"
                />
                <span v-if="usage.parts.length > 0" class="acv-usage nb-ui-focus-ring" tabindex="0" :title="usage.detail === null ? undefined : text(usage.detail)">
                    <span v-for="part in usage.parts" :key="part.icon" class="acv-usage__part">
                        <span :class="[part.icon, 'acv-usage__icon']" aria-hidden="true" />{{ text(part.text) }}
                    </span>
                </span>
            </footer>
        </div>

        <AgentTurnBlock
            v-for="block in turn.trailing"
            :key="block.id"
            :block="block"
            :ctx="props.ctx"
            :services="props.services"
            :registry="props.registry"
            :turn-status="turn.status"
            :last="false"
            @action="emit('action', $event)"
        />
    </article>
</template>

<style scoped>
/*
 * 书房正文排版：助手头像 24px 圆角方 + 9px 间距 = 33px 缩进；回复是靠左的浅暖纸气泡（AgentTurnBlock），
 * 用户发言是靠右、深一档的暖色气泡；模型名、轮末用量与操作条平时隐藏，悬停或键盘聚焦该条消息时显现。
 */
.acv-turn {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 16px;
    /* 内容相对角色行的缩进；AgentTurnBlock 与 AgentChainBlock 读它，整轮展开的过程容器里改小。 */
    --nb-agent-block-indent: 33px;
    --nb-agent-bubble-radius: var(--radius-panel);
}

/* 只有悬停用量行的轮末已自带约 16px 隐形高度，收紧底边距让相邻两条消息的视觉间隔贴近 18px 节奏，悬停显现用量时不抖动版面。 */
.acv-turn:has(.acv-turn-end--usage-only) {
    margin-bottom: 2px;
}

/* 同一助手连说两段时再收紧一点，避免中间空出过大断层。 */
.acv-turn[data-continued] {
    margin-top: -2px;
}

/* 插进来的消息只有一行：与前后的轮挨得近一些，连着几条也不隔开一大段。 */
.acv-turn[data-inserted-turn] {
    margin-bottom: 10px;
}

.acv-message {
    display: flex;
    flex-direction: column;
    min-width: 0;
    container-type: inline-size;
}

/* 用户自己的发言：靠右温润气泡，元信息轻放其下（“我”只留给读屏，视觉只显示时分）。 */
.acv-message[data-self="true"] {
    align-items: flex-end;
}

.acv-message__head {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    min-height: 24px;
    margin-bottom: 4px;
}

.acv-message[data-self="true"] .acv-message__head {
    order: 2;
    justify-content: flex-end;
    gap: 6px;
    min-height: 20px;
    margin: 3px 2px 0 0;
}

.acv-message[data-self="true"] .acv-message__actions {
    order: -1;
    margin-left: 0;
    margin-right: 4px;
}

.acv-avatar-img {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: 8px;
    object-fit: cover;
}

.acv-avatar {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: 8px;
    background: var(--bg-subtle);
    color: var(--text-muted);
}

.acv-avatar[data-tone="accent"] {
    border-color: color-mix(in srgb, var(--accent-main) 24%, var(--divider));
    background: var(--accent-bg);
    color: var(--accent-text);
}

.acv-avatar > span {
    width: 13px;
    height: 13px;
}

/* Profile 名是用户可改的，可能很长：先收缩模型标签，再省略长名字，不挤掉时间与操作条。两者的收缩比要悬殊：名字只被分到零点几像素也会出省略号，两个字的名字就剩一个。 */
.acv-role {
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: 600;
}

.acv-meta {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.acv-badge {
    flex-shrink: 0;
    padding: 1px 6px;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    white-space: nowrap;
}

/* 模型名平时安静隐藏，悬停或键盘聚焦该条消息时以淡字显现（fusion.md 第 4 点）。 */
.acv-badge--model {
    flex-shrink: 100000;
    min-width: 0;
    max-width: 160px;
    padding: 0 2px;
    border: 0;
    background: transparent;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-badge--state[data-status="error"] {
    border-color: var(--status-danger-border);
    background: var(--status-danger-bg);
    color: var(--status-danger);
}

.acv-badge--state[data-status="waiting"] {
    color: var(--status-warning);
}

/* 操作条平时安静隐藏且不可点，避免误触；有分支切换、悬停或键盘聚焦该条消息时显现并可点。 */
.acv-message__actions {
    flex-shrink: 0;
    margin-left: auto;
    color: var(--text-muted);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-message__actions.is-pinned,
.acv-message:hover .acv-message__actions,
.acv-message:focus-within .acv-message__actions {
    opacity: 1;
    pointer-events: auto;
}

.acv-message:hover .acv-badge--model,
.acv-message:focus-within .acv-badge--model,
.acv-message:hover .acv-usage,
.acv-message:focus-within .acv-usage {
    opacity: 1;
}

/* 无悬停设备（触屏）上模型、用量与操作条直接可见可点，不要求盲点触发。 */
@media (hover: none) {
    .acv-badge--model,
    .acv-message__actions,
    .acv-usage {
        opacity: 1;
        pointer-events: auto;
    }
}

/* 窄屏（≤460px）释放左侧 33px 空白缩进，让助手正文与批活条齐平头像左缘（P1-6）。 */
@container (max-width: 460px) {
    .acv-blocks,
    .acv-turn-end,
    .acv-user-editor,
    .acv-user-bare,
    .acv-user-delivery {
        --nb-agent-block-indent: 0px;
    }
}

/* 窄屏（300-400px）仍保留时间，只压模型标签宽度。 */
@container (max-width: 400px) {
    .acv-badge--model {
        max-width: 80px;
    }

    .acv-message[data-self="true"] .acv-user-bubble {
        max-width: 90%;
    }
}

.acv-user-editor {
    order: 1;
    width: 100%;
    margin-left: 0;
}

.acv-message:not([data-self="true"]) .acv-user-editor {
    width: auto;
    margin-left: var(--nb-agent-block-indent);
}

.acv-user-bare {
    order: 1;
    min-width: 0;
    color: var(--text-main);
    font-size: var(--text-md);
    line-height: 1.65;
}

.acv-message:not([data-self="true"]) .acv-user-bare {
    margin-left: var(--nb-agent-block-indent);
}

.acv-user-bubble {
    order: 1;
    min-width: 0;
    max-width: 78%;
    padding: 10px 15px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 48%, transparent);
    border-radius: var(--nb-agent-bubble-radius);
    /* 暖宣纸浅暖气泡：四角与助手气泡同一档圆角，去尖角尾巴，亮暗统一消费 --surface-subtle-on-paper（P1-2 / P0-6）。 */
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    color: var(--text-main);
    font-size: var(--text-md);
    line-height: 1.65;
}

:root[data-nb-appearance="dark"] .acv-user-bubble {
    border-color: color-mix(in srgb, var(--text-main) 10%, transparent);
    background: color-mix(in srgb, var(--text-main) 4%, var(--surface-elevated, var(--bg-subtle)));
}

.acv-message:not([data-self="true"]) .acv-user-bubble {
    max-width: none;
    margin-left: var(--nb-agent-block-indent);
    border-radius: var(--nb-agent-bubble-radius);
}

.acv-user-delivery {
    order: 3;
    margin-top: 6px;
}

.acv-message:not([data-self="true"]) .acv-user-delivery {
    margin-left: var(--nb-agent-block-indent);
}

.acv-blocks {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
}

.acv-process {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

/* 整轮展开后，过程缩进一级，无左边框装饰线。 */
.acv-process[data-foldable] {
    margin-left: var(--nb-agent-block-indent);
    padding: 2px 0 4px 10px;
}

/* 归零写在子元素上：写在本元素上时，上面那条 margin-left 读到的也是 0，展开的过程会跑到正文左边去。 */
.acv-process[data-foldable] > * {
    --nb-agent-block-indent: 0px;
}

.acv-turn-summary {
    align-self: flex-start;
    max-width: calc(100% - 29px);
    margin-left: calc(var(--nb-agent-block-indent) - 4px);
    --nb-agent-summary-px: 4px;
}

.acv-stopped {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: var(--nb-agent-block-indent);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-stopped__icon {
    width: 12px;
    height: 12px;
}

.acv-turn-end {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin: 6px 0 0 var(--nb-agent-block-indent);
}

.acv-turn-end--usage-only {
    margin-top: 2px;
    line-height: 1.2;
}

/* 用量（耗时、token、费用）平时安静隐藏，悬停或键盘聚焦该条消息时显现，且自身可聚焦。 */
.acv-usage {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 2px 8px;
    margin-left: auto;
    padding: 1px 4px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-usage__part {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    white-space: nowrap;
}

.acv-usage__icon {
    width: 12px;
    height: 12px;
}

@media (prefers-reduced-motion: reduce) {
    .acv-badge--model,
    .acv-message__actions,
    .acv-usage {
        transition: none;
    }
}
</style>
