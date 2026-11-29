/**
 * `nbook.telemetry` 的 Lab 场景（docs/specs/telemetry/client.md 输出 3、5、13）：首次启动向导里“发送哪些数据”那一步的内容，与设置页
 * “隐私”。场景 id 以 `english` 结尾的用英文界面。
 */

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type TelemetrySettingsPage from "nbook/plugins/telemetry/web/components/TelemetrySettingsPage.vue";
import type TelemetryWizardStep from "nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue";

import {withTelemetryText} from "./telemetry-text";

const SENT = {state: "date", day: "2026-11-28"} as const;

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof TelemetryWizardStep>({
        component: "TelemetryWizardStep",
        scenes: [
            {id: "default", label: "初值：基础统计开、使用统计关", input: {model: {basic: true, usage: false}}},
            {id: "both", label: "两项都开", input: {model: {basic: true, usage: true}}},
            {id: "basic-off", label: "基础统计关：使用统计停用，说明换成原因", input: {model: {basic: false, usage: false}}},
            {id: "english", label: "英文界面", input: {model: {basic: true, usage: false}}},
        ],
        load: async () => withTelemetryText(createSubjectFixture<typeof TelemetryWizardStep>((await import("nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue")).default, {
            class: "w-full",
        })),
    }),
    defineLabFixture<typeof TelemetrySettingsPage>({
        component: "TelemetrySettingsPage",
        scenes: [
            {id: "date", label: "发送过：写出最近一次的日期", input: {props: {writable: true, lastSent: SENT}}},
            {id: "never", label: "开着、还没发送过", input: {props: {writable: true, lastSent: {state: "never"}}}},
            {id: "basic-off", label: "基础统计关着：另两项停用", input: {props: {writable: true, lastSent: {state: "off"}}}},
            {id: "not-release", label: "开发构建：此构建不上报", input: {props: {writable: true, lastSent: {state: "not-release"}}}},
            {id: "env-off", label: "环境变量关掉了", input: {props: {writable: true, lastSent: {state: "env-off"}}}},
            {id: "loading", label: "还没读到", input: {props: {writable: true, lastSent: null}}},
            {id: "readonly", label: "设置窗口不可写", input: {props: {writable: false, lastSent: SENT}}},
            {id: "write-failed", label: "写不进去（窗口通知记进事件）", input: {props: {writable: true, lastSent: SENT}}},
            {id: "date-english", label: "英文界面：发送过", input: {props: {writable: true, lastSent: SENT}}},
        ],
        load: async () => withTelemetryText((await import("./TelemetrySettingsPageFixture.vue")).default),
    }),
];
