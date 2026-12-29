<script setup lang="ts">
/** 对话还没有消息时的第一屏（同名 .md）：欢迎、最近对话、试试这些。 */
import {computed} from "vue";
import {Button, Tooltip} from "@notnotype/nb-ui/components";

import {formatListTime} from "../../format";
import type {AgentWelcomeView, SessionView} from "../../types";
import {useBrokenAvatar} from "../broken-avatar";
import {useAgentText} from "../host";

defineOptions({name: "AgentWelcome"});

const props = defineProps<{
    welcome: AgentWelcomeView;
    now: number;
    canOpenSessions: boolean;
    /** 有归属的会话（bot 档）的身份：给了就画头像与名字、不画最近对话（点一张会把这条 bot 的聊天换走）。 */
    identity?: SessionView["identity"];
    /** 会话不能发言（岗位不可用、已归档、打开失败）：起手式不可点，悬停写 `reason`（空时不挂提示）；`actions` 非空时标题行右边换成恢复动作。 */
    blocked?: {reason: string; actions: ReadonlyArray<{id: string; label: string}>} | null;
}>();

const emit = defineEmits<{
    (e: "select", sessionId: string): void;
    (e: "open-sessions"): void;
    (e: "starter", text: string): void;
    /** 点了恢复动作（`blocked.actions` 的 id）。 */
    (e: "act", id: string): void;
}>();

const {t, locale} = useAgentText();

/** 两块都只显示前 3 条：多给的不显示（Profile 声明的指令不设条数上限）。 */
const LIMIT = 3;
// 最近对话只在这里过滤一次，副标题、列表与“查看全部”都读它：不会出现列表没画、说明却写“从最近对话继续”。
const recent = computed(() => (props.identity === undefined ? props.welcome.recent.slice(0, LIMIT) : []));
const starters = computed(() => props.welcome.starters.slice(0, LIMIT));
const lock = computed(() => props.blocked ?? null);
const subtitle = computed(() => {
    const name = props.identity?.name;
    // 起手式点不了时不再邀请“点一条试试”。
    if (name !== undefined) return t(starters.value.length > 0 && lock.value === null ? "welcome.withIdentity" : "welcome.plainIdentity", {name});
    if (recent.value.length > 0) return t(starters.value.length > 0 ? "welcome.withRecent" : "welcome.recentOnly");
    return t(starters.value.length > 0 ? "welcome.withStarters" : "welcome.plain");
});
/** 头像读不出来时退回星标徽章。 */
const {src: avatar, onError: onAvatarError} = useBrokenAvatar(() => props.identity?.avatar ?? null);

/** 恢复按钮换动作时（例如岗位不可用换成已归档）按动作 id 重新淡入。 */
const actionsKey = computed(() => lock.value?.actions.map((item) => item.id).join(",") ?? "");
/** 悬停提示：点不了时写原因；原因为空就还是写指令全文（不挂空提示）。 */
function hoverOf(text: string): string {
    return lock.value?.reason || text;
}
function pick(text: string): void {
    if (lock.value === null) emit("starter", text);
}
</script>

<template>
    <section class="acv-welcome" :class="{'acv-welcome--identity': props.identity !== undefined}" data-agent-welcome>
        <div class="acv-welcome__hero">
            <!-- 头像读不出来时换成徽章、说明随状态换字：都是同位置的淡入淡出（AgentWelcome.md“状态”）。 -->
            <Transition name="acv-welcome-fade" mode="out-in">
                <img v-if="avatar !== null" key="avatar" :src="avatar" alt="" class="acv-welcome__avatar" draggable="false" data-welcome-avatar @error="onAvatarError">
                <span v-else key="badge" class="acv-welcome__badge" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
            </Transition>
            <h2 class="acv-welcome__title">{{ props.identity?.name ?? props.welcome.title ?? t("welcome.title") }}</h2>
            <Transition name="acv-welcome-fade" mode="out-in">
                <p :key="subtitle" class="acv-welcome__subtitle">{{ subtitle }}</p>
            </Transition>
        </div>

        <section v-if="recent.length > 0" class="acv-welcome__group" :aria-label="t('welcome.recent')" data-welcome-recent>
            <div class="acv-welcome__group-head">
                <span class="acv-welcome__group-title"><span class="i-lucide-history acv-welcome__group-icon" aria-hidden="true" />{{ t("welcome.recent") }}</span>
                <button v-if="props.canOpenSessions" type="button" class="acv-welcome__link nb-ui-focus-ring" data-welcome-all @click="emit('open-sessions')">
                    {{ t("welcome.viewAll", {total: props.welcome.total}) }}
                    <span class="i-lucide-arrow-right acv-welcome__link-arrow" aria-hidden="true" />
                </button>
            </div>
            <ul class="acv-welcome__list">
                <li v-for="session in recent" :key="session.id">
                    <button type="button" class="acv-welcome__card nb-ui-focus-ring" :data-welcome-session="session.id" @click="emit('select', session.id)">
                        <span class="i-lucide-message-square acv-welcome__card-icon" aria-hidden="true" />
                        <span class="acv-welcome__card-title">{{ session.title || t("header.untitled") }}</span>
                        <span class="acv-welcome__card-time">{{ formatListTime(session.at, props.now, locale) }}</span>
                        <span class="i-lucide-arrow-right acv-welcome__card-arrow" aria-hidden="true" />
                    </button>
                </li>
            </ul>
        </section>

        <!-- 起手式随 Profile 目录晚到：整块淡入，上面的头像与名字不动。 -->
        <Transition name="acv-welcome-fade">
            <section v-if="starters.length > 0" class="acv-welcome__group" :aria-label="t('welcome.starters')" data-welcome-starters>
                <div class="acv-welcome__group-head acv-welcome__group-head--starters">
                    <span class="acv-welcome__group-title"><span class="i-lucide-sparkles acv-welcome__group-icon" aria-hidden="true" />{{ t("welcome.starters") }}</span>
                    <!-- 提示与恢复按钮占同一个位置：淡出再淡入，不同时可见。 -->
                    <Transition name="acv-welcome-fade" mode="out-in">
                        <span v-if="lock === null" key="hint" class="acv-welcome__hint">{{ t("welcome.startersHint") }}</span>
                        <span v-else-if="lock.actions.length > 0" :key="`actions:${actionsKey}`" class="acv-welcome__actions">
                            <Button v-for="item in lock.actions" :key="item.id" size="sm" variant="subtle" :data-welcome-action="item.id" @click="emit('act', item.id)">{{ item.label }}</Button>
                        </span>
                    </Transition>
                </div>
                <ul class="acv-welcome__list acv-welcome__starters">
                    <li v-for="(starter, index) in starters" :key="index">
                        <Tooltip :text="hoverOf(starter.text)" side="top">
                            <button type="button" class="acv-welcome__starter nb-ui-focus-ring" :class="{'acv-welcome__starter--blocked': lock !== null}" :aria-disabled="lock !== null ? 'true' : undefined" data-welcome-starter @click="pick(starter.text)">
                                <span :class="[starter.icon ?? 'i-lucide-sparkles', 'acv-welcome__starter-icon']" aria-hidden="true" />
                                <span class="acv-welcome__starter-text">{{ starter.text }}</span>
                            </button>
                        </Tooltip>
                    </li>
                </ul>
            </section>
        </Transition>
    </section>
</template>

<style scoped>
.acv-welcome {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    max-width: 560px;
    margin: auto;
    padding: 8px 0;
    user-select: none;
}

.acv-welcome__hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
}

/* bot 档：顶对齐，起手式晚到时只是在下面多出一块，头像与名字不动；宽屏与定稿一致 680px 三列起手卡。 */
.acv-welcome--identity {
    max-width: 680px;
    margin: 32px auto auto;
}

.acv-welcome__avatar {
    width: 48px;
    height: 48px;
    margin-bottom: 12px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-panel);
    object-fit: cover;
}

.acv-welcome__badge {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    margin-bottom: 10px;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    color: var(--accent-text);
}

.acv-welcome__badge > span {
    width: 20px;
    height: 20px;
}

.acv-welcome__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: 600;
}

.acv-welcome__subtitle {
    margin: 2px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-welcome__group {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.acv-welcome__group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-inline: 4px;
}

/* 提示（小字）与恢复按钮（sm 高）互换时标题行不变高，下面的起手式列表不跟着跳；淡入淡出只管透明度，掩盖不了位移。 */
.acv-welcome__group-head--starters {
    min-height: var(--control-h-sm);
}

.acv-welcome__group-title {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: 600;
}

.acv-welcome__group-icon {
    width: 14px;
    height: 14px;
    color: var(--accent-text);
}

.acv-welcome__link {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-control);
    color: var(--accent-text);
    font-size: var(--text-2xs);
}

.acv-welcome__link:hover {
    text-decoration: underline;
}

.acv-welcome__link-arrow {
    width: 12px;
    height: 12px;
}

.acv-welcome__hint {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-welcome__list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.acv-welcome__card {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 12px;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-welcome__card:hover {
    border-color: var(--accent-main);
    background: var(--bg-hover);
}

.acv-welcome__card-icon,
.acv-welcome__card-arrow {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-welcome__card:hover .acv-welcome__card-icon,
.acv-welcome__card:hover .acv-welcome__card-arrow {
    color: var(--accent-text);
}

.acv-welcome__card-title {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-welcome__card-time {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-welcome__starters {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.acv-welcome__starter {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
    height: 100%;
    padding: 11px 13px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.acv-welcome__starter:hover {
    border-color: color-mix(in srgb, var(--accent-main) 34%, var(--divider));
    background: var(--bg-hover);
}

@container (max-width: 520px) {
    .acv-welcome__starters {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
    }

    .acv-welcome__starter {
        align-items: center;
        padding: 9px 11px;
    }
}

.acv-welcome__actions {
    display: flex;
    flex-shrink: 0;
    gap: 6px;
}

/* 不可点：看得出是停着的，悬停说原因；不改变布局。 */
.acv-welcome__starter--blocked,
.acv-welcome__starter--blocked:hover {
    border-color: var(--divider);
    background: var(--bg-subtle);
    cursor: not-allowed;
    opacity: 0.55;
}

.acv-welcome__starter-icon {
    flex-shrink: 0;
    width: 15px;
    height: 15px;
    margin-top: 2px;
    color: var(--accent-text);
}

.acv-welcome__starter-text {
    flex: 1 1 0;
    min-width: 0;
    display: -webkit-box;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 1.5;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

.acv-welcome__starter:hover .acv-welcome__starter-text {
    color: var(--accent-text);
}

.acv-welcome__starter--blocked:hover .acv-welcome__starter-text {
    color: var(--text-main);
}

/* 状态切换只淡入淡出（不位移，减弱动效下也保留）：时长取令牌。 */
.acv-welcome-fade-enter-active,
.acv-welcome-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-welcome-fade-enter-from,
.acv-welcome-fade-leave-to {
    opacity: 0;
}
</style>
