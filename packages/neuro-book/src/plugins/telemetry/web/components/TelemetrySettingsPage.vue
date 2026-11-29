<script setup lang="ts">
/**
 * 设置窗口的“隐私”页（同名 .md；docs/specs/telemetry/client.md 输出 5、13、15）：三个开关与“最近一次发送”。开关经传入的配置服务写
 * 用户层，写失败交给设置窗口的通知；“最近一次发送”取宿主读到的状态，宿主在页面挂上、窗口拿到焦点、收到 `changed` 时重读。
 */
import {Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, useId} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {telemetrySettings} from "../../shared/contracts";
import type {LastSent} from "../../shared/contracts";
import {useTelemetryText} from "../text";

const props = defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的最近一次发送；还没读到或读不到为 null。 */
    lastSent: LastSent | null;
}>();

const text = useTelemetryText();
const port = useText();
const groupId = useId();
const {basic, heartbeat, usage} = telemetrySettings.settings;

type Name = "basic" | "heartbeat" | "usage";
const ROWS: ReadonlyArray<{readonly name: Name; readonly setting: SettingDefinition<boolean>}> = [
    {name: "basic", setting: basic},
    {name: "heartbeat", setting: heartbeat},
    {name: "usage", setting: usage},
];

/** 在线心跳与使用统计只在基础统计开着时有效（输出 5）：基础统计关着时停用，存下的值不动，打开基础统计后回到原来的样子。 */
const basicOn = computed(() => props.settings.get(basic));
const dependentReasons = computed(() => (basicOn.value ? [] : [{tone: "muted" as const, text: text("page.basicOff")}]));

async function write(name: Name, setting: SettingDefinition<boolean>, value: boolean): Promise<void> {
    const result = await props.settings.update(setting, value, {layer: "user"});
    if (!result.ok) props.reportWriteFailure(text(`settings.${name}.title`), {reason: settingsFailureText(result.code, result.detail, port), uncertain: result.code === "unknown-outcome"});
}

const LAST_SENT_KEY = {never: "page.lastSent.never", off: "page.lastSent.off", "not-release": "page.lastSent.notRelease", "env-off": "page.lastSent.envOff"} as const;
const lastSentText = computed(() => {
    const current = props.lastSent;
    if (current === null) return text("page.lastSent.unknown");
    return current.state === "date" ? current.day : text(LAST_SENT_KEY[current.state]);
});
</script>

<template>
    <div class="telemetry-settings" data-telemetry-settings>
        <section class="telemetry-settings__group" :aria-labelledby="groupId">
            <h3 :id="groupId" class="telemetry-settings__title">{{ text("page.group") }}</h3>
            <SettingsRow
                v-for="row in ROWS"
                v-slot="slot"
                :key="row.name"
                :settings="settings"
                :setting="row.setting"
                layer="user"
                :reasons="row.name === 'basic' ? [] : dependentReasons"
            >
                <Switch
                    :id="slot.id"
                    :model-value="slot.value === true"
                    :disabled="slot.disabled || !writable || (row.name !== 'basic' && !basicOn)"
                    :aria-describedby="slot.describedby"
                    :data-telemetry-setting="row.name"
                    @update:model-value="(value: boolean) => write(row.name, row.setting, value)"
                />
            </SettingsRow>
            <SettingsActionRow :title="text('page.lastSent.title')">
                <Transition name="telemetry-settings-fade" mode="out-in">
                    <span
                        :key="lastSentText"
                        class="telemetry-settings__fact"
                        :class="{'is-muted': lastSent === null || lastSent.state !== 'date'}"
                        :data-telemetry-last-sent="lastSent?.state"
                    >{{ lastSentText }}</span>
                </Transition>
            </SettingsActionRow>
        </section>
    </div>
</template>

<style scoped>
.telemetry-settings__group {
    display: flex;
    flex-direction: column;
}

/* 同网络页的小组标题：带分隔线的小号粗体。 */
.telemetry-settings__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

/* 只读的值：等宽数字；不是日期（关着、不上报、读不到）时淡色。 */
.telemetry-settings__fact {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    color: var(--text-main);
}

.telemetry-settings__fact.is-muted {
    color: var(--text-muted);
}

.telemetry-settings-fade-enter-active,
.telemetry-settings-fade-leave-active {
    transition-property: opacity;
    transition-duration: var(--motion-fast);
}

.telemetry-settings-fade-enter-from,
.telemetry-settings-fade-leave-to {
    opacity: 0;
}
</style>
