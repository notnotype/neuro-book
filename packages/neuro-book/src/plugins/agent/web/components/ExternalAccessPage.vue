<script setup lang="ts">
/**
 * 设置窗口“外部 Agent → 读写作品”上半段（同名 .md；docs/specs/agent/mcp-server.md 输出 12）：
 * 外部 Agent 读写总开关、全站唯一一处外部写入两档审批（`ChoiceGroup`：执行前先问 / 都放手）、
 * 桌面壳窗口里的关窗行为与终端 `nbook` 命令开关，以及底部可展开的全站已记住权限规则列表（人话翻译与逐条撤回）。
 */
import {Button, ChoiceGroup, Collapsible} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref} from "vue";

import {desktopSettings as desktopSettingDefinitions} from "nbook/plugins/desktop/shared/contracts";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import type {Rule} from "../../shared/permissions";
import {agentSettings} from "../../shared/settings";
import {formatPermissionRule} from "../permission-rule-text";
import {createRulesWriter} from "../permission-rules";
import {useAgentPageText} from "../text";

defineOptions({name: "ExternalAccessPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    desktopSettings?: SettingsService | null;
    showTerminalCommand?: boolean;
}>(), {
    desktopSettings: null,
    showTerminalCommand: false,
});

const text = useAgentPageText();
const port = useText();
const {externalCalls, externalApprovalMode, permissionRules} = agentSettings.settings;
const {closeLastWindow, terminalCommand} = desktopSettingDefinitions;

const inactive = computed(() => (props.settings.get(externalCalls) ? null : text("settingsPages.external.off")));

const approvalOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "ask", label: text("settings.externalApprovalMode.choices.ask.title"), iconClass: "i-lucide-shield"},
    {value: "yolo", label: text("settings.externalApprovalMode.choices.yolo.title"), iconClass: "i-lucide-zap"},
]);

const closeOptions = computed<ChoiceGroupOption[]>(() => {
    const locale = port.locale.value === "en-US" ? "en-US" : "zh-CN";
    return [
        {value: "tray", label: locale === "en-US" ? "Stay in system tray" : "留在系统托盘", iconClass: "i-lucide-panel-bottom-dashed"},
        {value: "quit", label: locale === "en-US" ? "Quit NeuroBook" : "退出 NeuroBook", iconClass: "i-lucide-power"},
    ];
});

const hasRulesSetting = computed(() => props.settings.declaration(permissionRules) !== null);
const rules = computed<readonly Rule[]>(() => (hasRulesSetting.value ? props.settings.get(permissionRules) : []));
const formattedRules = computed(() => {
    const locale = port.locale.value === "en-US" ? "en-US" : "zh-CN";
    return rules.value.map((rule, index) => ({
        index,
        rule,
        formatted: formatPermissionRule(rule, locale),
    }));
});

const rulesOpen = ref(false);
const revokingIndex = ref<number | null>(null);
const rulesWriter = computed(() => createRulesWriter(props.settings));

async function revokeRule(rule: Rule, index: number): Promise<void> {
    if (!props.context.writable.value || revokingIndex.value !== null) return;
    revokingIndex.value = index;
    try {
        const result = await rulesWriter.value.revoke(rule, index);
        if (!result.ok) {
            props.context.reportWriteFailure(text("settings.permissionRules.title"), {
                reason: settingsFailureText(result.code, port),
                ...(result.code === "unknown-outcome" ? {uncertain: true} : {}),
            });
        }
    } finally {
        revokingIndex.value = null;
    }
}
</script>

<template>
    <div class="external-access-page" data-external-access-settings>
        <SettingsGroup :title="text('settingsPages.external.access')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalCalls" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalApprovalMode" wide :inactive="inactive">
                <template #default="field">
                    <ChoiceGroup
                        :id="field.id"
                        size="sm"
                        :model-value="field.value === 'yolo' ? 'yolo' : 'ask'"
                        :options="approvalOptions"
                        :disabled="field.disabled"
                        :aria-labelledby="field.labelId"
                        :describedby="field.describedby"
                        @update:model-value="(value) => void field.write(value as 'yolo' | 'ask')"
                    />
                </template>
            </SettingsFieldRow>
            <SettingsFieldRow v-if="desktopSettings !== null" :context="context" :settings="desktopSettings" :setting="closeLastWindow" wide>
                <template #default="field">
                    <ChoiceGroup
                        :id="field.id"
                        size="sm"
                        :model-value="field.value"
                        :options="closeOptions"
                        :disabled="field.disabled"
                        :aria-labelledby="field.labelId"
                        :describedby="field.describedby"
                        @update:model-value="(value) => void field.write(value as 'quit' | 'tray')"
                    />
                </template>
            </SettingsFieldRow>
            <SettingsFieldRow
                v-if="desktopSettings !== null && showTerminalCommand"
                :context="context"
                :settings="desktopSettings"
                :setting="terminalCommand"
            />

            <div v-if="hasRulesSetting" class="external-access-page__rules" data-external-permission-rules>
                <button
                    type="button"
                    class="external-access-page__rules-toggle nb-ui-focus-ring"
                    :aria-expanded="rulesOpen ? 'true' : 'false'"
                    data-external-rules-toggle
                    @click="rulesOpen = !rulesOpen"
                >
                    <span class="external-access-page__rules-title">{{ text("settingsPages.external.rules.toggle", {count: rules.length}) }}</span>
                    <span class="external-access-page__rules-action">
                        <span>{{ rulesOpen ? text("settingsPages.external.rules.collapse") : text("settingsPages.external.rules.expand") }}</span>
                        <span :class="rulesOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="external-access-page__rules-chev" aria-hidden="true" />
                    </span>
                </button>

                <Collapsible :open="rulesOpen">
                    <div class="external-access-page__rules-body" data-external-rules-panel>
                        <p class="external-access-page__rules-note">{{ text("settingsPages.external.rules.scopeNote") }}</p>
                        <p v-if="formattedRules.length === 0" class="external-access-page__rules-empty">
                            {{ text("settingsPages.external.rules.empty") }}
                        </p>
                        <ul v-else class="external-access-page__rules-list">
                            <li
                                v-for="item in formattedRules"
                                :key="`${item.index}:${item.formatted.summary}`"
                                class="external-access-page__rule-row"
                                data-external-rule-item
                            >
                                <span
                                    class="external-access-page__rule-dot"
                                    :class="`external-access-page__rule-dot--${item.formatted.action}`"
                                    aria-hidden="true"
                                />
                                <div class="external-access-page__rule-text">
                                    <span class="external-access-page__rule-summary">{{ item.formatted.summary }}</span>
                                    <span v-if="item.formatted.reason !== null" class="external-access-page__rule-reason">{{ item.formatted.reason }}</span>
                                </div>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    :disabled="!context.writable.value || revokingIndex !== null"
                                    :loading="revokingIndex === item.index"
                                    data-external-rule-revoke
                                    @click="revokeRule(item.rule, item.index)"
                                >
                                    {{ text("settingsPages.external.rules.revoke") }}
                                </Button>
                            </li>
                        </ul>
                    </div>
                </Collapsible>
            </div>
        </SettingsGroup>
    </div>
</template>

<style scoped>
.external-access-page__rules {
    border-top: var(--border-w) solid var(--divider);
    padding-top: var(--space-3);
    margin-top: var(--space-2);
}

.external-access-page__rules-toggle {
    display: flex;
    width: 100%;
    min-height: 36px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-2);
    margin-inline: calc(-1 * var(--space-2));
    width: calc(100% + 2 * var(--space-2));
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.external-access-page__rules-toggle:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
    color: var(--text-main);
}

.external-access-page__rules-title {
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.external-access-page__rules-action {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-muted);
}

.external-access-page__rules-chev {
    width: 14px;
    height: 14px;
}

.external-access-page__rules-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3) 0 var(--space-2);
}

.external-access-page__rules-note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.external-access-page__rules-empty {
    margin: 0;
    padding: var(--space-2) 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.external-access-page__rules-list {
    display: flex;
    margin: 0;
    padding: 0;
    list-style: none;
    flex-direction: column;
    gap: 4px;
}

.external-access-page__rule-row {
    display: flex;
    min-height: 34px;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 3.5%, transparent);
}

.external-access-page__rule-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}

.external-access-page__rule-dot--allow {
    background: var(--status-success);
}

.external-access-page__rule-dot--ask {
    background: var(--status-warning);
}

.external-access-page__rule-dot--deny {
    background: var(--status-danger);
}

.external-access-page__rule-text {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    user-select: text;
}

.external-access-page__rule-summary {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.external-access-page__rule-reason {
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-muted);
}
</style>
