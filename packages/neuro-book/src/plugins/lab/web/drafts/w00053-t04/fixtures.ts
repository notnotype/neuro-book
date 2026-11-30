/**
 * w00053 t04（调查问卷）第 1 轮静态稿：应用一侧的邀请、作答（对话框与标签页两种放法）、设置里的“问卷”页。
 * 评审板在那个 Task 的 artifacts/review。
 */
import {defineLabFixture} from "../../fixtures/define";
import type SurveyAnswerBody from "./SurveyAnswerBody.vue";
import type SurveyAnswerDraftDialog from "./SurveyAnswerDraftDialog.vue";
import type SurveyInviteDraft from "./SurveyInviteDraft.vue";
import type SurveySettingsDraft from "./SurveySettingsDraft.vue";

type AnswerProps = InstanceType<typeof SurveyAnswerDraftDialog>["$props"];
type BodyProps = InstanceType<typeof SurveyAnswerBody>["$props"];
type SettingsProps = InstanceType<typeof SurveySettingsDraft>["$props"];
const answer = (id: string, label: string, props: AnswerProps) => ({id, label, input: {props}});
const body = (id: string, label: string, props: BodyProps) => ({id, label, input: {props}});
const settings = (id: string, label: string, props: SettingsProps) => ({id, label, input: {props}});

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
];
