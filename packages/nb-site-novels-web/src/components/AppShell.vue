<script setup lang="ts">
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import type {Appearance} from "../host/theme";
import {useNovelsText} from "../text";

const props = withDefaults(
    defineProps<{
        readonly hideChrome?: boolean;
    }>(),
    {hideChrome: false},
);

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const currentPath = computed(() => route.fullPath || "/");

const nextAppearance = computed<Appearance>(() => {
    const cur = ctx.theme.appearance.value;
    if (cur === "system") return "light";
    if (cur === "light") return "dark";
    return "system";
});

const appearanceLabel = computed(() => {
    const cur = ctx.theme.appearance.value;
    if (cur === "light") return t("brand.appearanceLight");
    if (cur === "dark") return t("brand.appearanceDark");
    return t("brand.appearanceSystem");
});

const appearanceIcon = computed(() => {
    const cur = ctx.theme.appearance.value;
    if (cur === "light") return "i-lucide-sun";
    if (cur === "dark") return "i-lucide-moon";
    return "i-lucide-monitor";
});

const userInitial = computed(() => {
    const name = ctx.user.value?.displayName.trim();
    return name ? Array.from(name)[0] ?? "读" : "读";
});

function cycleAppearance(): void {
    ctx.theme.setAppearance(nextAppearance.value);
}

function goLogin(): void {
    ctx.navigateExternal(ctx.loginUrl(currentPath.value));
}

async function onLogout(): Promise<void> {
    await ctx.logout();
    if (route.path.startsWith("/studio") || route.path.startsWith("/admin")) {
        await router.push("/");
    }
}
</script>

<template>
    <div class="novels-shell">
        <header v-if="!props.hideChrome" class="novels-topbar">
            <div class="novels-topbar__inner">
                <div class="novels-topbar__left">
                    <RouterLink to="/" class="novels-brand" data-novels-brand>
                        <span class="novels-brand__en">NeuroBook</span>
                        <span class="novels-brand__sep" aria-hidden="true">/</span>
                        <span class="novels-brand__cn">小说</span>
                    </RouterLink>
                    <nav class="novels-nav" aria-label="主导航">
                        <RouterLink
                            to="/"
                            class="novels-nav__link"
                            exact-active-class="novels-nav__link--active"
                        >
                            {{ t("brand.library") }}
                        </RouterLink>
                        <RouterLink
                            to="/studio"
                            class="novels-nav__link"
                            active-class="novels-nav__link--active"
                        >
                            {{ t("brand.studio") }}
                        </RouterLink>
                        <RouterLink
                            v-if="ctx.user.value?.role === 'admin'"
                            to="/admin"
                            class="novels-nav__link"
                            active-class="novels-nav__link--active"
                        >
                            {{ t("brand.admin") }}
                        </RouterLink>
                    </nav>
                </div>

                <div class="novels-topbar__right">
                    <IconButton
                        :icon-class="appearanceIcon"
                        size="sm"
                        :title="`${t('brand.appearance')}：${appearanceLabel}`"
                        :aria-label="`${t('brand.appearance')}：${appearanceLabel}`"
                        data-novels-appearance
                        @click="cycleAppearance"
                    />

                    <template v-if="ctx.sessionState.value === 'authenticated' && ctx.user.value">
                        <a
                            v-if="ctx.meta.value"
                            :href="ctx.meta.value.accountUrl"
                            class="novels-user-pill"
                            rel="noopener"
                        >
                            <span class="novels-avatar" aria-hidden="true">{{ userInitial }}</span>
                            <span class="novels-user-name">{{ ctx.user.value.displayName }}</span>
                        </a>
                        <span v-else class="novels-user-pill">
                            <span class="novels-avatar" aria-hidden="true">{{ userInitial }}</span>
                            <span class="novels-user-name">{{ ctx.user.value.displayName }}</span>
                        </span>
                        <Button variant="ghost" size="sm" data-novels-logout @click="onLogout">
                            {{ t("brand.logout") }}
                        </Button>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'consent_required'">
                        <a
                            v-if="ctx.meta.value"
                            :href="ctx.meta.value.accountUrl"
                            class="novels-consent-link"
                            rel="noopener"
                        >
                            {{ t("session.consentAction") }}
                        </a>
                        <Button variant="ghost" size="sm" @click="onLogout">
                            {{ t("brand.logout") }}
                        </Button>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'unavailable'">
                        <Button variant="subtle" size="sm" @click="ctx.refreshSession()">
                            {{ t("common.retry") }}
                        </Button>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'loading'">
                        <span class="novels-user-muted">{{ t("common.loading") }}</span>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'banned'">
                        <span class="novels-user-muted">{{ t("session.bannedTitle") }}</span>
                    </template>
                    <template v-else>
                        <Button variant="secondary" size="sm" data-novels-login @click="goLogin">
                            {{ t("brand.login") }}
                        </Button>
                    </template>
                </div>
            </div>
        </header>

        <!-- 会话异常固定提示轨（consent_required / banned / unavailable） -->
        <div
            v-if="!props.hideChrome && (ctx.sessionState.value === 'consent_required' || ctx.sessionState.value === 'banned' || ctx.sessionState.value === 'unavailable')"
            class="novels-session-rail"
            :class="{
                'novels-session-rail--danger': ctx.sessionState.value === 'banned',
                'novels-session-rail--warning': ctx.sessionState.value !== 'banned',
            }"
            role="status"
            data-novels-session-rail
        >
            <div class="novels-session-rail__inner">
                <template v-if="ctx.sessionState.value === 'consent_required'">
                    <span>{{ t("session.consentDesc") }}</span>
                    <div class="novels-session-rail__actions">
                        <a v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" class="novels-rail-link" rel="noopener">
                            {{ t("session.consentAction") }}
                        </a>
                        <Button variant="subtle" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                    </div>
                </template>
                <template v-else-if="ctx.sessionState.value === 'banned'">
                    <span>{{ t("session.bannedDesc") }}</span>
                </template>
                <template v-else>
                    <span>{{ t("session.unavailableNotice") }}</span>
                    <Button variant="subtle" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                </template>
            </div>
        </div>

        <main class="novels-shell__main">
            <slot />
        </main>

        <footer v-if="!props.hideChrome" class="novels-footer">
            <div class="novels-footer__inner">
                <span>{{ t("brand.name") }}</span>
                <div class="novels-footer__links">
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" rel="noopener">{{ t("brand.accountCenter") }}</a>
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.termsUrl" rel="noopener">{{ t("brand.terms") }}</a>
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.privacyUrl" rel="noopener">{{ t("brand.privacy") }}</a>
                </div>
            </div>
        </footer>
    </div>
</template>

<style scoped>
.novels-shell {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.novels-topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    background: var(--toolbar-surface);
    backdrop-filter: var(--overlay-blur);
    border-bottom: 1px solid var(--divider);
}

.novels-topbar__inner {
    max-width: 1080px;
    margin: 0 auto;
    height: 52px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.novels-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
}

.novels-topbar__right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.novels-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
    white-space: nowrap;
}

.novels-brand__en {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.01em;
}

.novels-brand__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.novels-brand__cn {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-secondary);
}

.novels-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.novels-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-sm);
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.novels-nav__link:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.novels-nav__link--active {
    color: var(--text-main);
    font-weight: 500;
    background: var(--overlay-item-active);
}

.novels-user-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 8px 0 4px;
    border-radius: var(--radius-control);
    color: var(--text-main);
    text-decoration: none;
    font-size: var(--text-xs);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.novels-user-pill:hover {
    background: var(--bg-hover);
}

.novels-avatar {
    width: 22px;
    height: 22px;
    border-radius: var(--radius-pill);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.novels-user-name {
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.novels-user-muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.novels-consent-link,
.novels-rail-link {
    color: var(--accent-text);
    text-decoration: none;
    font-size: var(--text-xs);
    font-weight: 500;
}

.novels-consent-link:hover,
.novels-rail-link:hover {
    text-decoration: underline;
}

.novels-session-rail {
    border-bottom: 1px solid var(--divider);
    background: var(--bg-subtle);
}

.novels-session-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
}

.novels-session-rail--danger {
    background: var(--status-danger-bg);
    border-bottom-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
}

.novels-session-rail__inner {
    max-width: 1080px;
    margin: 0 auto;
    min-height: 40px;
    padding: 6px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-main);
}

.novels-session-rail__actions {
    display: inline-flex;
    align-items: center;
    gap: 10px;
}

.novels-shell__main {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.novels-footer {
    border-top: 1px solid var(--divider);
    background: var(--bg-main);
}

.novels-footer__inner {
    max-width: 1080px;
    margin: 0 auto;
    padding: 16px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.novels-footer__links {
    display: inline-flex;
    align-items: center;
    gap: 16px;
}

.novels-footer__links a {
    color: var(--text-secondary);
    text-decoration: none;
}

.novels-footer__links a:hover {
    color: var(--text-main);
}

@media (max-width: 760px) {
    .novels-topbar__inner {
        padding: 0 12px;
        gap: 6px;
    }

    .novels-topbar__left {
        gap: 8px;
    }

    .novels-brand__en {
        font-size: 15px;
    }

    .novels-brand__sep,
    .novels-brand__cn {
        display: none;
    }

    .novels-nav {
        gap: 2px;
    }

    .novels-nav__link {
        padding: 0 7px;
        font-size: var(--text-xs);
    }

    .novels-topbar__right {
        gap: 2px;
    }

    .novels-user-pill {
        padding: 0 4px;
    }

    .novels-user-name {
        display: none;
    }

    .novels-session-rail__inner,
    .novels-footer__inner {
        padding-inline: 16px;
    }
}
</style>
