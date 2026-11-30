/**
 * w00053 t04（调查问卷）静态稿：应用一侧的邀请、作答、设置里的“问卷”页。
 * 第 1 轮比较对话框与标签页两种放法；第 2 轮（组件名带 R2）在对话框里重做视觉；第 3 轮（Site 开头）是官方站后台的列表、出题与结果三页。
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
import type SiteAdminFrameDraft from "./SiteAdminFrameDraft.vue";
import type SiteSurveyEditorDraft from "./SiteSurveyEditorDraft.vue";
import type SiteSurveyListDraft from "./SiteSurveyListDraft.vue";
import type SiteSurveyResultsDraft from "./SiteSurveyResultsDraft.vue";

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
type SiteListProps = InstanceType<typeof SiteSurveyListDraft>["$props"];
type SiteEditorProps = InstanceType<typeof SiteSurveyEditorDraft>["$props"];
type SiteResultsProps = InstanceType<typeof SiteSurveyResultsDraft>["$props"];
const siteList = (id: string, label: string, props: SiteListProps) => ({id, label, input: {props}});
const siteEditor = (id: string, label: string, props: SiteEditorProps) => ({id, label, input: {props}});
const siteResults = (id: string, label: string, props: SiteResultsProps) => ({id, label, input: {props}});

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
    defineLabFixture<typeof SiteAdminFrameDraft>({
        component: "SiteAdminFrameDraft",
        noInput: "外框没有参数：导航写死，当前项是“问卷”",
        scenes: [{id: "r3-frame", label: "官方站管理面板的外框"}],
        load: async () => (await import("./SiteAdminFrameDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SiteSurveyListDraft>({
        component: "SiteSurveyListDraft",
        scenes: [
            siteList("r3-list", "五份问卷，三种状态", {list: "some"}),
            siteList("r3-empty", "还没有问卷", {list: "empty"}),
        ],
        load: async () => (await import("./SiteSurveyListDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SiteSurveyEditorDraft>({
        component: "SiteSurveyEditorDraft",
        scenes: [
            siteEditor("r3-editing", "出题：平常", {state: "editing"}),
            siteEditor("r3-audience", "出题：展开邀请条件", {state: "editing", audienceOpen: true}),
            siteEditor("r3-invalid", "出题：点了发布，还有没填好的", {state: "invalid"}),
            siteEditor("r3-stale", "出题：别人改过这份草稿", {state: "stale"}),
            siteEditor("r3-full", "出题：已发布满 5 份", {state: "full"}),
        ],
        load: async () => (await import("./SiteSurveyEditorDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof SiteSurveyResultsDraft>({
        component: "SiteSurveyResultsDraft",
        scenes: [
            siteResults("r3-published", "结果：已发布，逐份收起", {state: "published", responses: "collapsed"}),
            siteResults("r3-open", "结果：展开逐份答卷", {state: "published", responses: "open"}),
            siteResults("r3-closed", "结果：已关闭", {state: "closed", responses: "collapsed"}),
            siteResults("r3-purged", "结果：逐份答卷已删除", {state: "closed", responses: "purged"}),
        ],
        load: async () => (await import("./SiteSurveyResultsDraftFixture.vue")).default as never,
    }),
];
