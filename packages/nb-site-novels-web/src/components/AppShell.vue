<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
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
                        <span class="novels-brand__mark" aria-hidden="true">NB</span>
                        <span class="novels-brand__text">{{ t("brand.name") }}</span>
                    </RouterLink>
                    <nav class="novels-nav" aria-label="主导航">
                        <RouterLink to="/" class="novels-nav__link" active-class="novels-nav__link--active">
                            {{ t("brand.library") }}
                        </RouterLink>
                        <RouterLink to="/studio" class="novels-nav__link" active-class="novels-nav__link--active">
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
                    <Button
                        variant="ghost"
                        size="sm"
                        data-novels-appearance
                        @click="cycleAppearance"
                    >
                        {{ t("brand.appearance") }}：{{ appearanceLabel }}
                    </Button>

                    <template v-if="ctx.sessionState.value === 'authenticated' && ctx.user.value">
                        <a
                            v-if="ctx.meta.value"
                            :href="ctx.meta.value.accountUrl"
                            class="novels-user-link"
                            rel="noopener"
                        >
                            {{ ctx.user.value.displayName }}
                        </a>
                        <span v-else class="novels-user-link">{{ ctx.user.value.displayName }}</span>
                        <Button variant="subtle" size="sm" data-novels-logout @click="onLogout">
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
                        <Button variant="subtle" size="sm" @click="onLogout">
                            {{ t("brand.logout") }}
                        </Button>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'unavailable'">
                        <Button variant="subtle" size="sm" @click="ctx.refreshSession()">
                            {{ t("common.retry") }}
                        </Button>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'loading'">
                        <span class="novels-user-link">{{ t("common.loading") }}</span>
                    </template>
                    <template v-else-if="ctx.sessionState.value === 'banned'">
                        <span class="novels-user-link">{{ t("session.bannedTitle") }}</span>
                    </template>
                    <template v-else>
                        <Button variant="primary" size="sm" data-novels-login @click="goLogin">
                            {{ t("brand.login") }}
                        </Button>
                    </template>
                </div>
            </div>
        </header>

        <!-- 固定预留槽位用于全站会话异常通知（consent_required / banned / unavailable），避免常规流 Banner 跳动 -->
        <div
            v-if="!props.hideChrome && (ctx.sessionState.value === 'consent_required' || ctx.sessionState.value === 'banned' || ctx.sessionState.value === 'unavailable')"
            class="novels-session-rail"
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
}

.novels-topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    border-bottom: var(--border-w) solid var(--border-color);
    background: color-mix(in srgb, var(--bg-main) 92%, transparent);
    backdrop-filter: blur(8px);
}

.novels-topbar__inner {
    max-width: 1120px;
    margin: 0 auto;
    min-height: 52px;
    padding: 8px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.novels-topbar__left,
.novels-topbar__right {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

.novels-brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    color: var(--text-main);
    font-weight: 600;
}

.novels-brand__mark {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    background: var(--accent-primary);
    color: var(--accent-on-primary, var(--bg-panel));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-serif, Georgia, serif);
    font-size: var(--text-xs);
    font-weight: 700;
}

.novels-nav {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.novels-nav__link {
    min-height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.novels-nav__link:hover,
.novels-nav__link--active {
    color: var(--text-main);
    background: var(--bg-surface, var(--bg-panel));
}

.novels-user-link,
.novels-consent-link,
.novels-rail-link {
    color: var(--accent-primary);
    text-decoration: none;
    font-size: var(--text-sm);
    font-weight: 500;
}

.novels-session-rail {
    border-bottom: var(--border-w) solid var(--border-color);
    background: var(--bg-surface, var(--bg-panel));
}

.novels-session-rail__inner {
    max-width: 1120px;
    margin: 0 auto;
    padding: 8px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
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
}

.novels-footer {
    border-top: var(--border-w) solid var(--border-color);
    background: var(--bg-main);
}

.novels-footer__inner {
    max-width: 1120px;
    margin: 0 auto;
    padding: 16px 20px;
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
</style>
