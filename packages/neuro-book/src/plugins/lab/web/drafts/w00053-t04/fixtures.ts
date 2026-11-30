/**
 * w00053 t04（调查问卷）静态稿：应用一侧的邀请、作答、设置里的“问卷”页。
 * 第 1 轮比较对话框与标签页两种放法；第 2 轮（组件名带 R2）在对话框里重做视觉。
 * 评审板在那个 Task 的 artifacts/review。
 */
import {defineLabFixture} from "../../fixtures/define";
import type SurveyAnswerBody from "./SurveyAnswerBody.vue";
import type SurveyAnswerDraftDialog from "./SurveyAnswerDraftDialog.vue";
import type SurveyInviteDraft from "./SurveyInviteDraft.vue";
import type SurveySettingsDraft from "./SurveySettingsDraft.vue";
import type SurveyAnswerR2Dialog from "./SurveyAnswerR2Dialog.vue";
import type SurveyInviteR2 from "./SurveyInviteR2.vue";
import type SurveyR2Body from "./SurveyR2Body.vue";
import type SurveySettingsR2 from "./SurveySettingsR2.vue";

type AnswerProps = InstanceType<typeof SurveyAnswerDraftDialog>["$props"];
type BodyProps = InstanceType<typeof SurveyAnswerBody>["$props"];
type SettingsProps = InstanceType<typeof SurveySettingsDraft>["$props"];
const answer = (id: string, label: string, props: AnswerProps) => ({id, label, input: {props}});
const body = (id: string, label: string, props: BodyProps) => ({id, label, input: {props}});
const settings = (id: string, label: string, props: SettingsProps) => ({id, label, input: {props}});
type R2Props = InstanceType<typeof SurveyAnswerR2Dialog>["$props"];
type R2BodyProps = InstanceType<typeof SurveyR2Body>["$props"];
type R2InviteProps = InstanceType<typeof SurveyInviteR2>["$props"];
type R2SettingsProps = InstanceType<typeof SurveySettingsR2>["$props"];
const r2 = (id: string, label: string, props: R2Props) => ({id, label, input: {props}});
const r2Body = (id: string, label: string, props: R2BodyProps) => ({id, label, input: {props}});
const r2Invite = (id: string, label: string, props: R2InviteProps) => ({id, label, input: {props}});
const r2Settings = (id: string, label: string, props: R2SettingsProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof SurveyInviteDraft>({
        component: "SurveyInviteDraft",
        noInput: "邀请没有参数：样本问卷的标题与题数写死在样本里",
        scenes: [{id: "invite", label: "右下角的邀请"}],
        load: async () => (await import("./SurveyInviteDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveyAnswerDraftDialog>({
        component: "SurveyAnswerDraftDialog",
        scenes: [
            answer("dialog", "A 对话框：作答（空白）", {placement: "dialog"}),
            answer("dialog-invalid", "A 对话框：必答题没答完", {placement: "dialog", invalid: true}),
            answer("dialog-filled", "A 对话框：答好了", {placement: "dialog", filled: true}),
            answer("dialog-preview", "A 对话框：将要发送的内容", {placement: "dialog", step: "preview", filled: true}),
            answer("dialog-preview-env", "A 对话框：勾上附上环境", {placement: "dialog", step: "preview", filled: true, withEnvironment: true}),
            answer("dialog-done", "A 对话框：已提交", {placement: "dialog", step: "done"}),
            answer("dialog-pending", "A 对话框：已保存，稍后发送", {placement: "dialog", step: "pending"}),
            answer("tab", "B 标签页：作答（空白）", {placement: "tab"}),
            answer("tab-filled", "B 标签页：答好了", {placement: "tab", filled: true}),
            answer("tab-invalid", "B 标签页：必答题没答完", {placement: "tab", invalid: true}),
            answer("tab-preview", "B 标签页：将要发送的内容", {placement: "tab", step: "preview", filled: true}),
            answer("tab-preview-env", "B 标签页：勾上附上环境", {placement: "tab", step: "preview", filled: true, withEnvironment: true}),
            answer("tab-done", "B 标签页：已提交", {placement: "tab", step: "done"}),
        ],
        load: async () => (await import("./SurveyAnswerDraftDialogFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveyAnswerBody>({
        component: "SurveyAnswerBody",
        scenes: [
            body("answer", "作答：答好了", {filled: true}),
            body("invalid", "作答：漏答只标题干", {invalid: true}),
            body("preview", "将要发送的内容", {step: "preview", filled: true}),
        ],
        load: async () => (await import("./SurveyAnswerBodyFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveySettingsDraft>({
        component: "SurveySettingsDraft",
        scenes: [
            settings("default", "缺省：三份问卷，各一种状态", {invites: true, list: "some"}),
            settings("empty", "现在没有问卷", {list: "empty"}),
            settings("stale", "取不到新的问卷", {list: "stale"}),
            settings("dev", "开发构建：此构建不取问卷", {offline: "dev"}),
            settings("invites-off", "关掉邀请", {invites: false}),
        ],
        load: async () => (await import("./SurveySettingsDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveyAnswerR2Dialog>({
        component: "SurveyAnswerR2Dialog",
        scenes: [
            r2("r2-answer", "作答（空白）", {step: "answer"}),
            r2("r2-invalid", "必答题没答完", {invalid: true}),
            r2("r2-filled", "答好了", {filled: true}),
            r2("r2-preview", "将要发送的内容", {step: "preview", filled: true}),
            r2("r2-preview-env", "勾上附上环境", {step: "preview", filled: true, withEnvironment: true}),
            r2("r2-done", "已提交", {step: "done"}),
            r2("r2-pending", "已保存，稍后发送", {step: "pending"}),
        ],
        load: async () => (await import("./SurveyAnswerR2DialogFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveyR2Body>({
        component: "SurveyR2Body",
        scenes: [
            r2Body("r2-answer", "作答：答好了", {filled: true}),
            r2Body("r2-invalid", "作答：漏答只标题干", {invalid: true}),
            r2Body("r2-preview-env", "将要发送的内容（附上环境）", {step: "preview", filled: true, withEnvironment: true}),
        ],
        load: async () => (await import("./SurveyR2BodyFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveyInviteR2>({
        component: "SurveyInviteR2",
        scenes: [
            r2Invite("r2-notice", "工作台通知，中性色调", {variant: "notice"}),
            r2Invite("r2-card", "问卷自己的邀请卡", {variant: "card"}),
        ],
        load: async () => (await import("./SurveyInviteR2Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof SurveySettingsR2>({
        component: "SurveySettingsR2",
        scenes: [
            r2Settings("r2-default", "三份问卷，各一种状态", {invites: true, list: "some"}),
            r2Settings("r2-stale", "取不到新的问卷", {list: "stale"}),
        ],
        load: async () => (await import("./SurveySettingsR2Fixture.vue")).default as never,
    }),
];
