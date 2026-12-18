<script setup lang="ts">
/** 书架右上角的账号头像（同名 .md）：点开浮层，里面是账号面板。 */
import {Popover} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import type {AccountView} from "../../shared/contracts";
import {useAccountText} from "../text";
import AccountPanel from "./AccountPanel.vue";

defineOptions({name: "AccountAvatar"});

const props = defineProps<{view: AccountView}>();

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
</script>

<template>
    <Popover v-model:open="open" side="bottom" align="end" :label="text('avatar.label')" content-class="account-avatar__popover">
        <template #trigger>
            <button type="button" class="account-avatar nb-ui-focus-ring" :class="{'is-signed-in': signedIn, 'is-expired': expired}" :aria-label="label" :title="label" data-account-avatar>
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
    cursor: pointer;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.account-avatar.is-signed-in {
    border-color: transparent;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-weight: 600;
}

.account-avatar__dot {
    position: absolute;
    top: -1px;
    right: -1px;
    width: 9px;
    height: 9px;
    border: 2px solid var(--bg-main);
    border-radius: 999px;
    background: var(--status-warning);
}
</style>

<style>
.account-avatar__popover {
    width: min(18rem, 92vw);
    padding: var(--space-4);
}
</style>
