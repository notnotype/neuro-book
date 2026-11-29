/**
 * w00053 t07（遥测插件）第 1 轮静态稿：首次启动向导里新加的一步、向导被跳过时工作台里的告知、设置里的“隐私”页。
 * 评审板在那个 Task 的 artifacts/review。
 */
import {defineLabFixture} from "../../fixtures/define";
import type TelemetrySettingsDraft from "./TelemetrySettingsDraft.vue";
import type WizardNoticeDraft from "./WizardNoticeDraft.vue";
import type WorkbenchNoticeDraft from "./WorkbenchNoticeDraft.vue";

type WizardProps = InstanceType<typeof WizardNoticeDraft>["$props"];
type NoticeProps = InstanceType<typeof WorkbenchNoticeDraft>["$props"];
type SettingsProps = InstanceType<typeof TelemetrySettingsDraft>["$props"];
const wizard = (id: string, label: string, props: WizardProps) => ({id, label, input: {props}});
const notice = (id: string, label: string, props: NoticeProps) => ({id, label, input: {props}});
const settings = (id: string, label: string, props: SettingsProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof WizardNoticeDraft>({
        component: "WizardNoticeDraft",
        scenes: [
            wizard("both", "A 两行开关：基础统计开、使用统计关", {variant: "both"}),
            wizard("usage-only", "B 只给使用统计一行", {variant: "usage-only"}),
            wizard("basic-off", "A 关掉基础统计：使用统计跟着不可用", {variant: "both", anonymous: false}),
            wizard("details", "点开“会发送什么”", {variant: "both", details: true}),
        ],
        load: async () => (await import("./WizardNoticeDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof WorkbenchNoticeDraft>({
        component: "WorkbenchNoticeDraft",
        scenes: [
            notice("toast", "A 工作台通知：打开设置、知道了", {variant: "toast"}),
            notice("card", "B 带使用统计开关的小卡片", {variant: "card"}),
        ],
        load: async () => (await import("./WorkbenchNoticeDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof TelemetrySettingsDraft>({
        component: "TelemetrySettingsDraft",
        scenes: [
            settings("default", "缺省：基础统计与心跳开、使用统计关", {next: "pending"}),
            settings("expanded", "点开下一份将要发送的内容（使用统计开）", {usage: true, expanded: true}),
            settings("off", "关掉基础统计：两个从属开关不可用", {anonymous: false}),
            settings("sent", "今天已发送", {next: "sent"}),
            settings("dev", "开发构建：此构建不发送", {build: "dev"}),
        ],
        load: async () => (await import("./TelemetrySettingsDraftFixture.vue")).default as never,
    }),
];
