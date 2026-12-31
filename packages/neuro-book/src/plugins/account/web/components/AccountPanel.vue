<script setup lang="ts">
/** 账号面板（同名 .md）：未登录、等待授权、已登录、已过期四种状态的内容与动作；只画 `view`、把动作发出去。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {AccountView} from "../../shared/contracts";
import {useAccountText} from "../text";

defineOptions({name: "AccountPanel"});

const props = withDefaults(defineProps<{
    view: AccountView;
    /** `popover` 靠左紧凑，放进头像的浮层；`step` 居中舒展，放进向导的登录步骤。 */
    variant?: "popover" | "step";
}>(), {variant: "popover"});

const emit = defineEmits<{
    (event: "login"): void;
    (event: "cancel"): void;
    (event: "logout"): void;
}>();

const text = useAccountText();

const status = computed(() => props.view.status);
const phase = computed(() => (props.view.unavailable || status.value === null ? null : status.value.phase));
const account = computed(() => status.value?.account ?? null);
const displayName = computed(() => account.value?.name ?? account.value?.username ?? "");
const initial = computed(() => Array.from(displayName.value)[0] ?? "");

/** 最近一次没成功的原因：发起时的失败优先，其次是回调之后留下的 `lastError`；已登录时不显示旧错误。 */
const problem = computed((): string | null => {
    if (props.view.startError !== null) return text(`errors.start.${props.view.startError}`);
    const last = status.value?.lastError ?? null;
    if (last === null || phase.value !== "signed-out") return null;
    if (last === "access-denied") return text("errors.last.access-denied");
    if (last === "network") return text("errors.last.network");
    return text("errors.last.other");
});
</script>

<template>
    <section class="account-panel" :class="`account-panel--${variant}`" :data-account-phase="phase ?? 'unknown'">
        <template v-if="phase === null">
            <p class="account-panel__title">{{ text(view.unavailable ? 'panel.unavailable' : 'panel.starting') }}</p>
        </template>

        <template v-else-if="status !== null && !status.configured">
            <p class="account-panel__title">{{ text('panel.notConfigured') }}</p>
        </template>

        <template v-else-if="phase === 'signed-in' || phase === 'expired'">
            <div class="account-panel__identity">
                <span class="account-panel__avatar" :class="{'is-expired': phase === 'expired'}" aria-hidden="true">{{ initial }}</span>
                <div class="account-panel__who">
                    <p class="account-panel__title" data-account-name>{{ phase === 'expired' ? text('panel.expired.title') : displayName }}</p>
                    <p v-if="phase === 'signed-in' && account?.username" class="account-panel__detail">{{ text('panel.username', {username: account.username}) }}</p>
                    <p v-else-if="phase === 'expired'" class="account-panel__detail">{{ text('panel.expired.detail', {name: displayName}) }}</p>
                </div>
            </div>
            <div class="account-panel__actions">
                <Button v-if="phase === 'expired'" variant="primary" size="sm" :loading="view.starting" data-account-login @click="emit('login')">{{ text('panel.reSignIn') }}</Button>
                <Button :variant="phase === 'expired' ? 'ghost' : 'secondary'" size="sm" data-account-logout @click="emit('logout')">{{ text('panel.signOut') }}</Button>
            </div>
        </template>

        <template v-else-if="phase === 'pending'">
            <p class="account-panel__title">
                <span v-if="!view.blocked" class="account-panel__spinner i-lucide-loader-circle" aria-hidden="true" />
                {{ text(view.blocked ? 'panel.blocked.title' : 'panel.pending.title') }}
            </p>
            <p class="account-panel__detail">{{ text(view.blocked ? 'panel.blocked.detail' : 'panel.pending.detail') }}</p>
            <!-- 用链接不用脚本开窗：用户点链接打开新标签页不会被拦。 -->
            <a v-if="view.loginUrl !== null" class="account-panel__link nb-ui-focus-ring" :href="view.loginUrl" target="_blank" rel="noopener noreferrer" data-account-login-link>{{ text(view.blocked ? 'panel.blocked.open' : 'panel.pending.reopen') }}</a>
            <div class="account-panel__actions">
                <!-- 刷新过页面，手里没有授权地址：重新发起一次，旧的那次随之作废。 -->
                <Button v-if="view.loginUrl === null" variant="secondary" size="sm" :loading="view.starting" data-account-login @click="emit('login')">{{ text('panel.pending.restart') }}</Button>
                <Button variant="secondary" size="sm" data-account-cancel @click="emit('cancel')">{{ text('panel.cancel') }}</Button>
            </div>
        </template>

        <template v-else>
            <!-- 引导的登录步骤自己有大标题，面板里不再重复一遍 -->
            <p v-if="variant === 'popover'" class="account-panel__title">{{ text('panel.signedOut.title') }}</p>
            <p class="account-panel__detail">{{ text('panel.signedOut.detail') }}</p>
            <div class="account-panel__actions">
                <Button variant="primary" size="sm" :loading="view.starting" data-account-login @click="emit('login')">{{ text('panel.signIn') }}</Button>
            </div>
        </template>

        <!-- 错误常驻 DOM 以保留 role="status" 播报；浮层里无错误时收零高度，上下留白与左右一致。 -->
        <p class="account-panel__problem" :class="{'is-empty': problem === null}" role="status" data-account-problem>{{ problem ?? '' }}</p>
    </section>
</template>

<style scoped>
.account-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    color: var(--text-main);
}

.account-panel--step {
    align-items: center;
    text-align: center;
}

.account-panel__title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 1.35;
}

.account-panel--step .account-panel__title {
    justify-content: center;
    font-family: var(--font-display);
    font-size: var(--text-xl);
}

.account-panel__detail {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--text-muted);
}

.account-panel__identity {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.account-panel--step .account-panel__identity {
    flex-direction: column;
}

.account-panel__who {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.account-panel__avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 999px;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: var(--text-lg);
    font-weight: 600;
}

.account-panel__avatar.is-expired {
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
    color: var(--text-muted);
}

.account-panel__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-top: var(--space-1);
}

.account-panel__link {
    width: fit-content;
    border-radius: var(--radius-inline);
    font-size: var(--text-sm);
    color: var(--accent-main);
    text-decoration: underline;
}

.account-panel__spinner {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--accent-main);
}

@media (prefers-reduced-motion: no-preference) {
    .account-panel__spinner {
        animation: account-panel-spin 1.2s var(--ease-loop) infinite;
    }
}

@keyframes account-panel-spin {
    to {
        transform: rotate(360deg);
    }
}

.account-panel__problem {
    min-height: 1.5em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--status-danger);
}

.account-panel--popover .account-panel__problem.is-empty {
    min-height: 0;
    height: 0;
    margin-top: calc(-1 * var(--space-2));
    overflow: hidden;
}
</style>
