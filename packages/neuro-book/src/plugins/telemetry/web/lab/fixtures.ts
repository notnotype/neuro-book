/**
 * `nbook.telemetry` 的 Lab 场景（docs/specs/telemetry/client.md 输出 3、5、13）：首次启动向导里“发送哪些数据”那一步的内容，与设置页
 * “隐私”，与两处共用的完整说明“会发送什么”。场景 id 以 `english` 结尾的用英文界面。
 */

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type TelemetryDetailsDialog from "nbook/plugins/telemetry/web/components/TelemetryDetailsDialog.vue";
import type TelemetrySettingsPage from "nbook/plugins/telemetry/web/components/TelemetrySettingsPage.vue";
import type TelemetryWizardStep from "nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue";

import {withTelemetryText} from "./telemetry-text";

const SENT = {state: "date", day: "2026-11-28"} as const;
/** 一份真实形状的每日上报原文（测试写入口收到的样子，单行、不排版）。 */
const PENDING = {
    state: "pending",
    body: '{"manifest":{"anonymous":1},"reportId":"aY9oxB06wgCf2WepNeRUZC","appVersion":"0.18.0","channel":"canary","form":"cli","osVersion":"linux","arch":"x64","locale":"zh-CN","region":"other","daysSinceLast":"first","installWeek":"2026-W48","usageEnabled":true,"noticeSeen":"wizard"}',
} as const;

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
            {id: "date", label: "发送过：写出最近一次的日期", input: {props: {writable: true, lastSent: SENT, preview: PENDING}, model: {previewOpen: false}}},
            {id: "never", label: "开着、还没发送过", input: {props: {writable: true, lastSent: {state: "never"}, preview: {state: "next-run"}}, model: {previewOpen: false}}},
            {id: "basic-off", label: "基础统计关着：另两项停用，说明换成原因", input: {props: {writable: true, lastSent: {state: "off"}, preview: {state: "off"}}, model: {previewOpen: false}}},
            {id: "not-release", label: "开发构建：此构建不上报", input: {props: {writable: true, lastSent: {state: "not-release"}, preview: {state: "not-release"}}, model: {previewOpen: false}}},
            {id: "env-off", label: "环境变量关掉了", input: {props: {writable: true, lastSent: {state: "env-off"}, preview: {state: "env-off"}}, model: {previewOpen: false}}},
            {id: "loading", label: "还没读到：最近一次发送空着", input: {props: {writable: true, lastSent: null, preview: null}, model: {previewOpen: false}}},
            {id: "unreadable", label: "读不到：最近一次发送写“读不到”", input: {props: {writable: true, lastSent: {state: "unreadable"}, preview: {state: "unreadable"}}, model: {previewOpen: false}}},
            {id: "readonly", label: "设置窗口不可写", input: {props: {writable: false, lastSent: SENT, preview: PENDING}, model: {previewOpen: false}}},
            {id: "write-failed", label: "写不进去（窗口通知记进事件）", input: {props: {writable: true, lastSent: SENT, preview: PENDING}, model: {previewOpen: false}}},
            {id: "preview-body", label: "展开预览：下一份的原文与复制", input: {props: {writable: true, lastSent: SENT, preview: PENDING}, model: {previewOpen: true}}},
            {id: "preview-sent", label: "展开预览：今天已发送", input: {props: {writable: true, lastSent: SENT, preview: {state: "sent"}}, model: {previewOpen: true}}},
            {id: "preview-next-run", label: "展开预览：下次启动后才有", input: {props: {writable: true, lastSent: {state: "never"}, preview: {state: "next-run"}}, model: {previewOpen: true}}},
            {id: "preview-basic-off", label: "展开预览：基础统计关着，已关闭", input: {props: {writable: true, lastSent: {state: "off"}, preview: {state: "off"}}, model: {previewOpen: true}}},
            {id: "preview-not-release", label: "展开预览：此构建不上报", input: {props: {writable: true, lastSent: {state: "not-release"}, preview: {state: "not-release"}}, model: {previewOpen: true}}},
            {id: "preview-env-off", label: "展开预览：环境变量关掉了", input: {props: {writable: true, lastSent: {state: "env-off"}, preview: {state: "env-off"}}, model: {previewOpen: true}}},
            {id: "preview-unreadable", label: "展开预览：读不到", input: {props: {writable: true, lastSent: {state: "unreadable"}, preview: {state: "unreadable"}}, model: {previewOpen: true}}},
            {id: "date-english", label: "英文界面：发送过", input: {props: {writable: true, lastSent: SENT, preview: PENDING}, model: {previewOpen: false}}},
            {id: "preview-body-english", label: "英文界面：展开预览的原文（按 390 宽看截断）", input: {props: {writable: true, lastSent: SENT, preview: PENDING}, model: {previewOpen: true}}},
            {id: "env-off-english", label: "英文界面：环境变量关掉了", input: {props: {writable: true, lastSent: {state: "env-off"}, preview: {state: "env-off"}}, model: {previewOpen: true}}},
            {id: "basic-off-english", label: "英文界面：基础统计关着", input: {props: {writable: true, lastSent: {state: "off"}, preview: {state: "off"}}, model: {previewOpen: true}}},
        ],
        load: async () => withTelemetryText((await import("./TelemetrySettingsPageFixture.vue")).default),
    }),
    defineLabFixture<typeof TelemetryDetailsDialog>({
        component: "TelemetryDetailsDialog",
        scenes: [
            {id: "open", label: "开着：会发送什么", input: {model: {open: true}}},
            {id: "open-english", label: "英文界面", input: {model: {open: true}}},
        ],
        load: async () => withTelemetryText(createSubjectFixture<typeof TelemetryDetailsDialog>((await import("nbook/plugins/telemetry/web/components/TelemetryDetailsDialog.vue")).default)),
    }),
];
