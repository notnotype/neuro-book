<script setup lang="ts">
/**
 * 设置窗口的“隐私”页（同名 .md；docs/specs/telemetry/client.md 输出 5、13、15、16）：三个开关与“最近一次发送”、下一份将要发送的内容、
 * 页底的完整说明。开关经传入的配置服务写用户层，写失败交给设置窗口的通知；“最近一次发送”与下一份的内容取宿主读到的状态，宿主在
 * 页面挂上、窗口拿到焦点、收到 `changed` 时重读，展开着时连下一份一起重读（`web/privacy-page.ts`）。
 */
import {INGEST_PATHS} from "@notnotype/nb-site-telemetry-contract/constants";
import {Button, CodeBlock, Collapsible, CopyButton, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {telemetrySettings} from "../../shared/contracts";
import type {LastSent, PreviewState, TelemetryPreview} from "../../shared/contracts";
import {useTelemetryText} from "../text";
import TelemetryDetailsDialog from "./TelemetryDetailsDialog.vue";

const props = defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的最近一次发送；还没读到或读不到为 null。 */
    lastSent: LastSent | null;
    /** 宿主读到的下一份将要发送的内容；还没读到为 null，读不到为 `{state: "unreadable"}`。 */
    preview: TelemetryPreview | {state: "unreadable"} | null;
}>();

/** “下一份将要发送的内容”展开着：受控，宿主据此在焦点与 `changed` 时连下一份一起重读。 */
const previewOpen = defineModel<boolean>("previewOpen", {required: true});

const text = useTelemetryText();
const port = useText();
const sendingId = useId();
const contentId = useId();
const regionId = useId();
const {basic, heartbeat, usage} = telemetrySettings.settings;

type Name = "basic" | "heartbeat" | "usage";
const ROWS: ReadonlyArray<{readonly name: Name; readonly setting: SettingDefinition<boolean>}> = [
    {name: "basic", setting: basic},
    {name: "heartbeat", setting: heartbeat},
    {name: "usage", setting: usage},
];

/** 在线心跳与使用统计只在基础统计开着时有效（输出 5）：基础统计关着时停用，存下的值不动，打开基础统计后回到原来的样子。 */
const basicOn = computed(() => props.settings.get(basic));
/** 这一行此刻把说明换成了原因（从属的两行、基础统计关着）。 */
const showsReason = (name: Name): boolean => name !== "basic" && !basicOn.value;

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

/** 没有原文时的状态文字。“此构建不上报”与环境变量关掉的说法和“最近一次发送”那一行共用一份。 */
const NEXT_KEY = {
    sent: "page.preview.sent",
    "next-run": "page.preview.nextRun",
    off: "page.preview.off",
    "not-release": "page.lastSent.notRelease",
    "env-off": "page.lastSent.envOff",
    unreadable: "page.lastSent.unknown",
} as const satisfies Record<Exclude<PreviewState, "pending"> | "unreadable", string>;
/** 展开区的 `data-telemetry-next`：服务端的状态，或读不到时的 `unreadable`；还没读到时没有。 */
const nextState = computed(() => props.preview?.state);
const body = computed(() => (props.preview?.state === "pending" ? props.preview.body : null));
/**
 * 代码块里显示的行：把原文排成缩进的多行，字段与值和原文一一对应（第 1 轮评审板的定稿就是这样）；复制交出的是原文本身，与随后
 * 发出的请求体逐字节相同。原文是服务端用 `JSON.stringify` 组出来的，总能解析。
 */
const bodyLines = computed(() => (body.value === null ? [] : JSON.stringify(JSON.parse(body.value), null, 2).split("\n").map((line) => ({text: line}))));
const nextText = computed(() => (props.preview === null || props.preview.state === "pending" ? null : text(NEXT_KEY[props.preview.state])));

const details = ref(false);
</script>

<template>
    <div class="telemetry-settings" data-telemetry-settings>
        <section class="telemetry-settings__group" :aria-labelledby="sendingId">
            <h3 :id="sendingId" class="telemetry-settings__title">{{ text("page.group") }}</h3>
            <SettingsRow
                v-for="row in ROWS"
                :key="row.name"
                :class="{'telemetry-settings__sub': row.name !== 'basic'}"
                :settings="settings"
                :setting="row.setting"
                layer="user"
            >
                <template #default="slot">
                    <Switch
                        :id="slot.id"
                        :model-value="slot.value === true"
                        :disabled="slot.disabled || !writable || showsReason(row.name)"
                        :aria-describedby="slot.describedby"
                        :data-telemetry-setting="row.name"
                        @update:model-value="(value: boolean) => write(row.name, row.setting, value)"
                    />
                </template>
                <!--
                    说明与原因叠在同一格里、按状态交叉淡入淡出：格子的高按两段里高的那段，换的时候行高不变、下面的行不动（输出 5 的“行的
                    位置不动”）。看不见的那段同时 `aria-hidden`，读屏只念看得见的。
                -->
                <template #description="{text: declared}">
                    <span class="telemetry-settings__swap">
                        <span class="telemetry-settings__swap-item" :class="{'is-hidden': showsReason(row.name)}" :aria-hidden="showsReason(row.name) ? 'true' : undefined">{{ declared }}</span>
                        <span
                            v-if="row.name !== 'basic'"
                            class="telemetry-settings__swap-item"
                            :class="{'is-hidden': !showsReason(row.name)}"
                            :aria-hidden="showsReason(row.name) ? undefined : 'true'"
                            :data-telemetry-reason="showsReason(row.name) ? '' : undefined"
                        >{{ text("page.basicOff") }}</span>
                    </span>
                </template>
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

        <section class="telemetry-settings__group" :aria-labelledby="contentId">
            <h3 :id="contentId" class="telemetry-settings__title">{{ text("page.preview.group") }}</h3>
            <SettingsActionRow v-slot="{describedby}" :title="text('page.preview.title')">
                <Button
                    variant="secondary"
                    size="md"
                    :aria-expanded="previewOpen ? 'true' : 'false'"
                    :aria-controls="regionId"
                    :aria-describedby="describedby"
                    data-telemetry-preview
                    @click="previewOpen = !previewOpen"
                >{{ text(previewOpen ? "page.preview.hide" : "page.preview.show") }}</Button>
            </SettingsActionRow>
            <Collapsible :open="previewOpen">
                <div :id="regionId" class="telemetry-settings__preview" :data-telemetry-next="nextState">
                    <Transition name="telemetry-settings-fade" mode="out-in">
                        <div v-if="body !== null" key="body" class="telemetry-settings__code">
                            <CodeBlock :lines="bodyLines" :label="`POST ${INGEST_PATHS.daily}`" data-telemetry-preview-body />
                            <CopyButton :text="body" icon-only class="telemetry-settings__copy" data-telemetry-preview-copy />
                        </div>
                        <p v-else-if="nextText !== null" :key="nextText" class="telemetry-settings__next" role="status">{{ nextText }}</p>
                    </Transition>
                </div>
            </Collapsible>
        </section>

        <div class="telemetry-settings__footer">
            <Button variant="ghost" size="sm" data-telemetry-details @click="details = true">{{ text("page.details") }}</Button>
        </div>
        <TelemetryDetailsDialog v-model:open="details" />
    </div>
</template>

<style scoped>
.telemetry-settings__group {
    display: flex;
    flex-direction: column;
}

.telemetry-settings__group + .telemetry-settings__group {
    margin-top: var(--space-7);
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

/* 从属于“基础统计”的两行缩进一格（第 1 轮评审板的定稿）。 */
.telemetry-settings__sub {
    padding-left: var(--space-6);
}

/* 说明与原因叠在同一格：两段都占位，看得见的那段不透明。 */
.telemetry-settings__swap {
    display: inline-grid;
}

.telemetry-settings__swap-item {
    grid-area: 1 / 1;
    transition-property: opacity, visibility;
    transition-duration: var(--motion-fast);
}

.telemetry-settings__swap-item.is-hidden {
    visibility: hidden;
    opacity: 0;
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

.telemetry-settings__preview {
    padding: var(--space-2) 0 var(--space-1);
}

.telemetry-settings__code {
    position: relative;
}

/* 复制按钮在代码块标题行的右端（定稿的版式）。 */
.telemetry-settings__copy {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
}

.telemetry-settings__next {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.telemetry-settings__footer {
    display: flex;
    margin-top: var(--space-5);
    margin-left: calc(-1 * var(--space-3));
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
