<script setup lang="ts">
/** 会话异常时的固定提示（要确认条款、账号被封禁、服务暂不可达）。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();

const state = computed(() => ctx.sessionState.value);
const visible = computed(() => state.value === "consent_required" || state.value === "banned" || state.value === "unavailable");
</script>

<template>
    <div
        v-if="visible"
        class="novels-session-rail"
        :class="state === 'banned' ? 'novels-session-rail--danger' : 'novels-session-rail--warning'"
        role="status"
        data-novels-session-rail
    >
        <div class="novels-session-rail__inner">
            <template v-if="state === 'consent_required'">
                <span>{{ t("session.consentDesc") }}</span>
                <div class="novels-session-rail__actions">
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" class="novels-session-rail__link" rel="noopener">
                        {{ t("session.consentAction") }}
                    </a>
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
.novels-session-rail {
    border-bottom: var(--border-w) solid var(--divider);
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--novels-shell-width);
    min-height: 40px;
    margin-inline: auto;
    padding: 6px 24px;
    color: var(--text-main);
    font-size: var(--text-xs);
}

.novels-session-rail__actions {
    display: inline-flex;
    align-items: center;
    gap: 10px;
}

.novels-session-rail__link {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
    text-decoration: none;
}

.novels-session-rail__link:hover {
    text-decoration: underline;
}

@media (max-width: 960px) {
    .novels-session-rail__inner {
        padding-inline: 20px;
    }
}

@media (max-width: 720px) {
    .novels-session-rail__inner {
        padding-inline: 16px;
    }
}
</style>
