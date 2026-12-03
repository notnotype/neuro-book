<script setup lang="ts">
/**
 * 活书桌台内黄铜剧目签（w00056 t06 第 18 轮，方案 A）：
 * 仿古籍装帧目录签条，默认点亮「高光导览」，并列放置完整版剧目：
 * - 「高光导览」：主滚动路径的 5 拍精剪（约 35–40 秒）
 * - 「工作台布局」：第一幕完整版
 * - 「中文长篇编辑」：第二幕完整版
 * - 「星璃与 Agent」：第四幕完整版（已修完 8 类 bug）
 * - 「世界引擎·敬请期待」：只读预告态（点击展开简短暗金预告浮条，不切走工作台）
 *
 * 切换在当前工作台内原地热换，不拉长主滚动条；右侧低调提供「跳过演示，继续下览」锚点。
 */
export type PlaybillId = "curated" | "act-one" | "act-two" | "act-four";

export interface PlaybillEntry {
    readonly id: PlaybillId | "world-soon";
    readonly label: string;
    readonly badge?: string;
    readonly disabled?: boolean;
}

const ENTRIES: readonly PlaybillEntry[] = [
    {id: "curated", label: "高光导览"},
    {id: "act-one", label: "工作台布局"},
    {id: "act-two", label: "中文长篇编辑"},
    {id: "act-four", label: "星璃与 Agent"},
    {id: "world-soon", label: "世界引擎", badge: "敬请期待", disabled: true},
];
const props = withDefaults(defineProps<{
    current: PlaybillId;
    day?: boolean;
    switching?: boolean;
}>(), {day: false, switching: false});
const emit = defineEmits<{
    (event: "select", id: PlaybillId): void;
    (event: "skip"): void;
}>();

const ENABLED_IDS: readonly PlaybillId[] = ["curated", "act-one", "act-two", "act-four"];

function onClick(entry: PlaybillEntry): void {
    if (entry.disabled || entry.id === "world-soon") return;
    emit("select", entry.id);
}

function onTabKeydown(event: KeyboardEvent, entry: PlaybillEntry): void {
    if (entry.disabled || entry.id === "world-soon") return;
    const idx = ENABLED_IDS.indexOf(entry.id);
    if (idx === -1) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % ENABLED_IDS.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + ENABLED_IDS.length) % ENABLED_IDS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = ENABLED_IDS.length - 1;
    if (nextIdx === -1) return;
    event.preventDefault();
    const nextId = ENABLED_IDS[nextIdx]!;
    emit("select", nextId);
    const list = (event.currentTarget as HTMLElement | null)?.closest("[role='tablist']");
    list?.querySelector<HTMLButtonElement>(`[data-pb-item='${nextId}']`)?.focus();
}
</script>

<template>
    <div class="pb" :class="{'pb--day': day}" role="toolbar" aria-label="活书桌演示剧目">
        <span class="pb__label" aria-hidden="true">剧目</span>
        <div class="pb__tabs" role="tablist" aria-label="切换演示剧目">
            <button
                v-for="entry in ENTRIES"
                :key="entry.id"
                type="button"
                role="tab"
                class="pb__tab"
                :class="{'is-active': entry.id === props.current, 'is-soon': entry.disabled}"
                :aria-selected="entry.id === props.current"
                :tabindex="entry.disabled ? -1 : entry.id === props.current ? 0 : -1"
                :disabled="entry.disabled"
                :data-pb-item="entry.id"
                @click="onClick(entry)"
                @keydown="onTabKeydown($event, entry)"
            >
                <span>{{ entry.label }}</span>
                <span v-if="entry.badge" class="pb__badge">{{ entry.badge }}</span>
            </button>
        </div>
        <button type="button" class="pb__skip" data-pb-skip @click="emit('skip')">
            <span>跳过演示，继续下览</span>
            <span class="i-lucide-arrow-down pb__skip-icon" aria-hidden="true"></span>
        </button>
    </div>
</template>

<style scoped>
.pb {
    --pb-border: rgb(225 178 133 / 0.34);
    --pb-bg: linear-gradient(180deg, rgb(28 17 20 / 0.88), rgb(18 11 14 / 0.94));
    --pb-ink: rgb(247 240 226 / 0.74);
    --pb-hi: #f5d89e;
    --pb-serif: "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", serif;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 100%;
    padding: 4px 10px 4px 12px;
    border: 1px solid var(--pb-border);
    border-radius: 999px;
    background: var(--pb-bg);
    box-shadow:
        0 10px 24px rgb(0 0 0 / 0.36),
        inset 0 1px 0 rgb(255 241 206 / 0.14);
    pointer-events: auto;
}

.pb--day {
    --pb-border: rgb(154 107 59 / 0.32);
    --pb-bg: linear-gradient(180deg, rgb(252 248 240 / 0.9), rgb(244 236 222 / 0.92));
    --pb-ink: rgb(52 38 26 / 0.78);
    --pb-hi: #6d4112;
    box-shadow:
        0 8px 22px rgb(68 46 22 / 0.1),
        inset 0 1px 0 rgb(255 255 255 / 0.8);
}

.pb--day .pb__label {
    color: #8b5b24;
    border-right-color: rgb(154 107 59 / 0.24);
}

.pb--day .pb__tab:hover:not(:disabled) {
    color: #241911;
    background: rgb(154 107 59 / 0.1);
}

.pb--day .pb__tab.is-active {
    border-color: rgb(154 107 59 / 0.48);
    background: rgb(154 107 59 / 0.14);
    color: #63390e;
}

.pb--day .pb__badge {
    border-color: rgb(154 107 59 / 0.32);
    color: #825624;
}

.pb--day .pb__skip {
    border-left-color: rgb(154 107 59 / 0.22);
    color: #7d501d;
}

.pb--day .pb__skip:hover {
    color: #4a2c0a;
}
.pb__label {
    flex: none;
    color: rgb(225 178 133 / 0.65);
    font-family: var(--pb-serif);
    font-size: 11.5px;
    letter-spacing: 0.16em;
    padding-right: 4px;
    border-right: 1px solid rgb(225 178 133 / 0.24);
}

.pb__tabs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.pb__tabs::-webkit-scrollbar {
    display: none;
}

.pb__tab {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--pb-ink);
    font-family: var(--pb-serif);
    font-size: 12.5px;
    letter-spacing: 0.04em;
    cursor: pointer;
    white-space: nowrap;
    transition: color 160ms ease, background-color 160ms ease, border-color 160ms ease;
}

.pb__tab:hover:not(:disabled) {
    color: #fff5e0;
    background: rgb(225 178 133 / 0.12);
}

.pb__tab.is-active {
    border-color: rgb(245 216 158 / 0.52);
    background: linear-gradient(180deg, rgb(225 178 133 / 0.24), rgb(168 118 47 / 0.16));
    color: var(--pb-hi);
}

.pb__tab.is-soon {
    opacity: 0.55;
    cursor: default;
}

.pb__tab:focus-visible,
.pb__skip:focus-visible {
    outline: 2px solid var(--pb-hi);
    outline-offset: 2px;
}

.pb__badge {
    padding: 1px 5px;
    border: 1px solid rgb(225 178 133 / 0.34);
    border-radius: 999px;
    font-size: 10px;
    color: rgb(245 216 158 / 0.8);
}

.pb__skip {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    margin-left: auto;
    padding: 0 8px 0 10px;
    border: 0;
    border-left: 1px solid rgb(225 178 133 / 0.22);
    background: transparent;
    color: rgb(240 201 135 / 0.78);
    font-family: var(--pb-serif);
    font-size: 12px;
    letter-spacing: 0.04em;
    cursor: pointer;
    white-space: nowrap;
    transition: color 160ms ease;
}

.pb__skip:hover {
    color: #fff3d2;
}

.pb__skip-icon {
    width: 13px;
    height: 13px;
}

@media (max-width: 900px) {
    .pb {
        border-radius: 12px;
        flex-wrap: wrap;
        padding: 6px 8px;
    }

    .pb__label {
        display: none;
    }

    .pb__skip {
        border-left: 0;
        padding-left: 4px;
    }
}
</style>
