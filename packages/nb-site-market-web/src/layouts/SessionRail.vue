<script setup lang="ts">
/** 会话异常时的固定提示（要确认条款、账号被封禁、服务暂不可达）。 */
import {Button, Link} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useAppContext} from "../app-context";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();

const state = computed(() => ctx.sessionState.value);
const visible = computed(() => state.value === "consent_required" || state.value === "banned" || state.value === "unavailable" || ctx.sessionDegraded.value);
</script>

<template>
    <div
        v-if="visible"
        class="market-session-rail"
        :class="state === 'banned' ? 'market-session-rail--danger' : 'market-session-rail--warning'"
        role="status"
        data-market-session-rail
    >
        <div class="market-session-rail__inner">
            <template v-if="state === 'consent_required'">
                <span>{{ t("session.consentDesc") }}</span>
                <div class="market-session-rail__actions">
                    <Link v-if="ctx.meta.value" :href="ctx.meta.value.termsUrl" class="market-session-rail__link" rel="noopener" data-session-terms>
                        {{ t("session.consentTerms") }}
                    </Link>
                    <Link v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" class="market-session-rail__link" rel="noopener">
                        {{ t("session.consentAction") }}
                    </Link>
                    <Button variant="subtle" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                </div>
            </template>
            <span v-else-if="state === 'banned'">{{ t("session.bannedDesc") }}</span>
            <template v-else>
                <span>{{ t("session.unavailableNotice") }}</span>
                <Button variant="subtle" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
            </template>
        </div>
    </div>
</template>

<style scoped>
.market-session-rail {
    border-bottom: var(--border-w) solid var(--divider);
}

.market-session-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
}

.market-session-rail--danger {
    background: var(--status-danger-bg);
    border-bottom-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
}

.market-session-rail__inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    min-height: 40px;
    margin-inline: auto;
    padding: 6px var(--market-shell-gutter);
    color: var(--text-main);
    font-size: var(--text-xs);
}

.market-session-rail__actions {
    display: inline-flex;
    align-items: center;
    gap: 10px;
}

.market-session-rail__link {
    font-weight: var(--weight-medium);
}
</style>
