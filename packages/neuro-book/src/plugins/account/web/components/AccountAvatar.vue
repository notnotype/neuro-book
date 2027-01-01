<script setup lang="ts">
/** 账号头像（同名 .md）：书架右上角、工作台场景最底细栏左端与 IDE 活动栏底部（及隐藏活动栏时的标题栏最右）共用；点开浮层，里面是账号面板。 */
import {Popover} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import type {AccountView} from "../../shared/contracts";
import {useAccountText} from "../text";
import AccountPanel from "./AccountPanel.vue";

export type AccountAvatarPlacement = "header" | "titlebar" | "rail" | "bottom-bar";

defineOptions({name: "AccountAvatar"});

const props = withDefaults(defineProps<{
    view: AccountView;
    /** 所在位置：`header` 书架 30px；`titlebar` 标题栏 28px；`rail` 活动栏底部 28px 且向右展开并接入侧轨焦点漫游；`bottom-bar` 场景最底细栏 24px 且向上左对齐展开。 */
    placement?: AccountAvatarPlacement;
}>(), {placement: "header"});

const emit = defineEmits<{
    (event: "login"): void;
    (event: "cancel"): void;
    (event: "logout"): void;
}>();

const text = useAccountText();
const open = ref(false);

const phase = computed(() => (props.view.unavailable ? null : props.view.status?.phase ?? null));
const account = computed(() => props.view.status?.account ?? null);
const name = computed(() => account.value?.name ?? account.value?.username ?? "");
const initial = computed(() => Array.from(name.value)[0] ?? "");
const signedIn = computed(() => phase.value === "signed-in");
const expired = computed(() => phase.value === "expired");
const label = computed(() => (signedIn.value ? text("avatar.signedIn", {name: name.value}) : expired.value ? text("avatar.expired") : text("avatar.signedOut")));
const popoverSide = computed(() => (props.placement === "rail" ? "right" : props.placement === "bottom-bar" ? "top" : "bottom"));
const popoverAlign = computed(() => (props.placement === "bottom-bar" ? "start" : "end"));
const popoverOffset = computed(() => (props.placement === "rail" ? 10 : props.placement === "titlebar" || props.placement === "bottom-bar" ? 8 : 6));
</script>

<template>
    <Popover v-model:open="open" :side="popoverSide" :align="popoverAlign" :side-offset="popoverOffset" :label="text('avatar.label')" content-class="account-avatar__popover">
        <template #trigger>
            <button
                type="button"
                class="account-avatar nb-ui-focus-ring"
                :class="[`account-avatar--${placement}`, {'is-signed-in': signedIn, 'is-expired': expired, 'is-open': open}]"
                :aria-label="label"
                :title="label"
                :data-account-placement="placement"
                :data-rail-item="placement === 'rail' ? '' : undefined"
                data-account-avatar
            >
                <template v-if="signedIn || expired">{{ initial }}</template>
                <span v-else class="i-lucide-user-round" aria-hidden="true" />
                <span v-if="expired" class="account-avatar__dot" aria-hidden="true" />
            </button>
        </template>
        <AccountPanel :view="view" @login="emit('login')" @cancel="emit('cancel')" @logout="emit('logout')" />
    </Popover>
</template>

<style scoped>
.account-avatar {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 30px;
    height: 30px;
    padding: 0;
    border: var(--border-w) solid var(--control-outline);
    border-radius: 999px;
    background: var(--control-surface);
    color: var(--text-muted);
    font: inherit;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.account-avatar--titlebar,
.account-avatar--rail {
    width: 28px;
    height: 28px;
    font-size: 13px;
}

.account-avatar--bottom-bar {
    width: 24px;
    height: 24px;
    font-size: 11.5px;
}

.account-avatar:hover,
.account-avatar.is-open {
    border-color: color-mix(in srgb, var(--text-main) 24%, transparent);
    background: var(--workbench-wash-hover, var(--bg-hover));
    color: var(--text-main);
}

.account-avatar.is-signed-in {
    border-color: transparent;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-weight: var(--weight-strong);
}

.account-avatar.is-signed-in:hover,
.account-avatar.is-signed-in.is-open {
    border-color: transparent;
    background: color-mix(in srgb, var(--accent-main) 86%, var(--text-main));
    color: var(--text-inverse);
}

.account-avatar.is-expired {
    font-weight: var(--weight-strong);
}

.account-avatar__dot {
    position: absolute;
    top: -1px;
    right: -1px;
    width: 9px;
    height: 9px;
    border: 2px solid var(--account-avatar-cutout, var(--bg-main));
    border-radius: 999px;
    background: var(--status-warning);
}

@media (prefers-reduced-motion: reduce) {
    .account-avatar {
        transition: none;
    }
}
</style>

<style>
.account-avatar__popover {
    width: min(18rem, 92vw);
    padding: var(--space-6);
}
</style>
