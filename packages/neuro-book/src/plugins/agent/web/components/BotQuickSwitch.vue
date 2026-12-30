<script setup lang="ts">
/**
 * 对话视图内容头内的高频 Bot 小头像快切条（同名 .md）：
 * 展示最多 3–4 位高频/最近活跃搭子的 24×24px 圆角方小头像（6px 圆角），当前 Bot 呈温润微抬高亮，
 * 其他 Bot 有「等你处理」时右上角亮一颗极克制的提示点；所在头窄于 380px 时自动收起，不挤压分区切换与 `+`、`⋯`。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch} from "vue";
import {Tooltip} from "@notnotype/nb-ui/components";

import {pickQuickSwitchContacts, QUICK_SWITCH_COLLAPSE_PX, QUICK_SWITCH_DEFAULT_MAX, quickSwitchMaxVisible} from "./quick-switch";
import type {QuickSwitchContact} from "./quick-switch";

defineOptions({name: "BotQuickSwitch"});

const props = withDefaults(defineProps<{
    contacts: readonly QuickSwitchContact[];
    currentKey: string | null;
    maxVisible?: number;
    includeCurrent?: boolean;
    collapseAt?: number;
    hostEl?: HTMLElement | null;
    containerWidth?: number | null;
    label: string;
}>(), {
    maxVisible: QUICK_SWITCH_DEFAULT_MAX,
    includeCurrent: true,
    collapseAt: QUICK_SWITCH_COLLAPSE_PX,
    hostEl: null,
    containerWidth: null,
});

const emit = defineEmits<{
    (event: "select", key: string): void;
    /** 此刻最多露几位（含当前 Bot），0 是收起：宿主据此算出哪些等你处理的 Bot 没露出来，改在名牌上提醒。 */
    (event: "update:limit", limit: number): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const measuredWidth = ref<number | null>(null);

let observer: ResizeObserver | null = null;
let observedEl: HTMLElement | null = null;

function resolveHost(): HTMLElement | null {
    const selector = "[data-panel-head], [data-agent-head], [data-quick-switch-host]";
    const fromProp = props.hostEl?.closest<HTMLElement>(selector) ?? props.hostEl ?? null;
    if (fromProp !== null) return fromProp;
    return rootRef.value?.closest<HTMLElement>(selector) ?? rootRef.value?.parentElement ?? null;
}

function updateWidth(): void {
    if (props.containerWidth !== null) return;
    const host = observedEl ?? resolveHost();
    if (host === null) return;
    const next = host.getBoundingClientRect().width;
    if (next > 0 && Math.abs(next - (measuredWidth.value ?? -1)) >= 0.5) {
        measuredWidth.value = next;
    }
}

function syncObserver(): void {
    if (props.containerWidth !== null) {
        observer?.disconnect();
        observer = null;
        observedEl = null;
        return;
    }
    const next = resolveHost();
    if (next !== observedEl) {
        observer?.disconnect();
        observer = null;
        observedEl = next;
        if (next !== null && typeof ResizeObserver === "function") {
            observer = new ResizeObserver(updateWidth);
            observer.observe(next);
        }
    }
    updateWidth();
}

onMounted(syncObserver);
onUpdated(syncObserver);
onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    observedEl = null;
});

watch(() => [props.hostEl, props.containerWidth] as const, () => {
    void nextTick(syncObserver);
}, {flush: "post"});

const effectiveWidth = computed(() => props.containerWidth ?? measuredWidth.value);
const totalLimit = computed(() => quickSwitchMaxVisible(effectiveWidth.value, {collapseAt: props.collapseAt, maxVisible: props.maxVisible}));
const collapsed = computed(() => totalLimit.value === 0);

watch(totalLimit, (next) => {
    emit("update:limit", next);
}, {immediate: true});

const visibleContacts = computed(() => pickQuickSwitchContacts(props.contacts, props.currentKey, totalLimit.value, {includeCurrent: props.includeCurrent}));

// 头像加载失败记录：换了地址再试。
const brokenAvatars = ref<ReadonlyMap<string, string>>(new Map());
const avatarOf = (contact: QuickSwitchContact): string | null => (contact.avatar !== undefined && brokenAvatars.value.get(contact.key) !== contact.avatar ? contact.avatar : null);
function onAvatarError(contact: QuickSwitchContact, event: Event): void {
    const src = (event.target as HTMLImageElement).getAttribute("src");
    if (src === null || src !== contact.avatar) return;
    brokenAvatars.value = new Map([...brokenAvatars.value, [contact.key, src]]);
}
watch(() => props.contacts.map((item) => `${item.key}\n${item.avatar ?? ""}`).join("\n"), () => {
    const current = new Map(props.contacts.map((item) => [item.key, item.avatar]));
    const kept = [...brokenAvatars.value].filter(([key, src]) => current.get(key) === src);
    if (kept.length !== brokenAvatars.value.size) brokenAvatars.value = new Map(kept);
});

const initialOf = (name: string): string => Array.from(name.trim())[0] ?? "?";
const hasUnread = (contact: QuickSwitchContact): boolean => (contact.unread ?? 0) > 0 || contact.othersUnread === true;
function tipOf(contact: QuickSwitchContact): string {
    if (contact.status != null && contact.status.text.trim() !== "") return `${contact.name} · ${contact.status.text}`;
    return contact.name;
}

function onKeydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const buttons = [...(rootRef.value?.querySelectorAll<HTMLButtonElement>("[data-quick-switch-contact]") ?? [])];
    const fromTarget = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>("[data-quick-switch-contact]") : null;
    const active = fromTarget ?? (document.activeElement instanceof HTMLButtonElement ? document.activeElement : null);
    const index = active === null ? -1 : buttons.indexOf(active);
    if (index === -1 || buttons.length <= 1) return;
    const next = event.key === "ArrowRight" ? buttons[(index + 1) % buttons.length]
        : event.key === "ArrowLeft" ? buttons[(index - 1 + buttons.length) % buttons.length]
            : event.key === "Home" ? buttons[0]
                : event.key === "End" ? buttons.at(-1)
                    : undefined;
    if (next === undefined) return;
    event.preventDefault();
    next.focus();
}
</script>

<template>
    <div
        v-if="!collapsed && visibleContacts.length > 0"
        ref="rootRef"
        class="bot-quick-switch"
        role="group"
        :aria-label="props.label"
        data-bot-quick-switch
        @keydown="onKeydown"
    >
        <Tooltip v-for="contact in visibleContacts" :key="contact.key" :text="tipOf(contact)" side="bottom">
            <button
                type="button"
                class="bot-quick-switch__btn nb-ui-focus-ring"
                :class="{'is-active': contact.key === props.currentKey}"
                :aria-label="tipOf(contact)"
                :aria-current="contact.key === props.currentKey ? 'true' : undefined"
                :data-quick-switch-contact="contact.key"
                :data-quick-switch-active="contact.key === props.currentKey ? '' : undefined"
                @click="emit('select', contact.key)"
            >
                <img
                    v-if="avatarOf(contact) !== null"
                    :src="avatarOf(contact)!"
                    alt=""
                    class="bot-quick-switch__avatar"
                    draggable="false"
                    @error="onAvatarError(contact, $event)"
                >
                <span v-else class="bot-quick-switch__avatar bot-quick-switch__avatar--initial" aria-hidden="true">{{ initialOf(contact.name) }}</span>
                <span
                    v-if="contact.activity === 'waiting'"
                    class="bot-quick-switch__dot bot-quick-switch__dot--waiting"
                    data-quick-switch-waiting
                    aria-hidden="true"
                />
                <span
                    v-else-if="hasUnread(contact)"
                    class="bot-quick-switch__dot bot-quick-switch__dot--unread"
                    data-quick-switch-unread
                    aria-hidden="true"
                />
            </button>
        </Tooltip>
    </div>
</template>

<style scoped>
.bot-quick-switch {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 2px;
    padding: 0 1px;
    user-select: none;
}

.bot-quick-switch__btn {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: var(--border-w, 1px) solid transparent;
    border-radius: 7px;
    background: transparent;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.bot-quick-switch__btn:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

/* 当前对话 Bot：温润微抬高亮，与无底槽浮纸风格完全统一。 */
.bot-quick-switch__btn.is-active,
.bot-quick-switch__btn.is-active:hover {
    border-color: color-mix(in srgb, var(--accent-main) 46%, var(--border-color));
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 12%, transparent);
    transform: translateY(-0.5px);
}

:root[data-nb-appearance="dark"] .bot-quick-switch__btn.is-active,
:root[data-nb-appearance="dark"] .bot-quick-switch__btn.is-active:hover {
    border-color: color-mix(in srgb, var(--accent-main) 54%, var(--border-color));
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 7%, transparent),
        0 1px 4px color-mix(in srgb, var(--shadow-color) 38%, transparent);
}

.bot-quick-switch__avatar {
    width: 24px;
    height: 24px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--text-main) 10%, transparent);
    border-radius: 6px;
    background: var(--bg-subtle);
    object-fit: cover;
}

.bot-quick-switch__btn.is-active .bot-quick-switch__avatar {
    border-color: transparent;
}

.bot-quick-switch__avatar--initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: var(--weight-strong);
    line-height: 1;
}

/* 极克制的角标提示点：等你处理为 6px 暖橙点，其余未读为 5px 柔和强调点，纸面描边切口与头像清晰分离。 */
.bot-quick-switch__dot {
    position: absolute;
    top: 0;
    right: 0;
    border-radius: var(--radius-pill);
    box-shadow: 0 0 0 1.5px var(--panel-surface);
    pointer-events: none;
}

.bot-quick-switch__dot--waiting {
    width: 6px;
    height: 6px;
    background: var(--status-warning-accent, var(--status-warning));
}

.bot-quick-switch__dot--unread {
    width: 5px;
    height: 5px;
    background: color-mix(in srgb, var(--accent-main) 76%, var(--panel-surface));
}

@media (prefers-reduced-motion: reduce) {
    .bot-quick-switch__btn {
        transition: none;
    }

    .bot-quick-switch__btn.is-active,
    .bot-quick-switch__btn.is-active:hover {
        transform: none;
    }
}
</style>
