/**
 * `nbook.feedback` 的 Lab 场景（docs/specs/feedback/surveys.md 输出 6 到 13）：作答对话框与它的三块零件（一道题、发送一步、结果），
 * 设置窗口的“问卷”页。场景 id 以 `english` 结尾的用英文界面。带 `narrow` 的场景看 390 宽的窗口：场景定不了画布尺寸，在工具栏把视口
 * 选成 phone（390 × 844）再看。
 */

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type FeedbackWindow from "nbook/plugins/feedback/web/components/FeedbackWindow.vue";
import type SurveyDialog from "nbook/plugins/feedback/web/components/SurveyDialog.vue";
import type SurveyPreview from "nbook/plugins/feedback/web/components/SurveyPreview.vue";
import type SurveyQuestion from "nbook/plugins/feedback/web/components/SurveyQuestion.vue";
import type SurveyResult from "nbook/plugins/feedback/web/components/SurveyResult.vue";
import type SurveySettingsPage from "nbook/plugins/feedback/web/components/SurveySettingsPage.vue";

import type {FeedbackEntry, FeedbackView, StoredSurvey} from "../../shared/contracts";
import {rawBodyOf} from "../answers";
import {withFeedbackText} from "./feedback-text";
import {toolCardFixtures} from "./tool-cards.fixtures";
import {
    SAMPLE_DRAFT,
    SAMPLE_ENVIRONMENT,
    SAMPLE_FEATURES as FEATURES,
    SAMPLE_GENRE as GENRE,
    SAMPLE_GENRE_ENGLISH as GENRE_EN,
    SAMPLE_OVERALL as OVERALL,
    SAMPLE_SURVEY,
    SAMPLE_SURVEY_ENGLISH,
    SAMPLE_WISH as WISH,
    SAMPLE_WISH_ENGLISH as WISH_EN,
} from "./samples";
/** 一段超出 100 个码点上限的文字（含一个代理对的表情，按码点只算一个）。 */
const LONG_TEXT = `${"希望大纲能和正文对照着看，改了大纲以后正文里相关的段落能标出来。".repeat(3)}😀`;

const RUNNING: FeedbackEntry = {surveyId: SAMPLE_SURVEY.id, title: SAMPLE_SURVEY.title, survey: SAMPLE_SURVEY, state: "open", cancellable: false};
const ENTRIES: FeedbackEntry[] = [
    RUNNING,
    {surveyId: "editor-2026q4", title: "编辑器体验", survey: {...SAMPLE_SURVEY, id: "editor-2026q4", title: "编辑器体验"}, state: "pending", cancellable: true},
    {surveyId: "agent-2026q3", title: "Agent 对话的使用感受", survey: {...SAMPLE_SURVEY, id: "agent-2026q3", title: "Agent 对话的使用感受"}, state: "done", cancellable: false},
    {surveyId: "onboarding-2026q3", title: "第一次打开 NeuroBook", survey: null, state: "unconfirmed", cancellable: false},
    {surveyId: "sync-2026q3", title: "多设备同步", survey: null, state: "pending", cancellable: false},
];
const VIEW: FeedbackView = {network: "ok", stale: false, entries: ENTRIES};
const EMPTY: FeedbackView = {network: "ok", stale: false, entries: []};
const ENGLISH_VIEW: FeedbackView = {
    network: "ok",
    stale: false,
    entries: [
        {surveyId: SAMPLE_SURVEY.id, title: SAMPLE_SURVEY_ENGLISH.title, survey: SAMPLE_SURVEY_ENGLISH, state: "open", cancellable: false},
        {surveyId: "editor-2026q4", title: "The editor", survey: {...SAMPLE_SURVEY_ENGLISH, id: "editor-2026q4", title: "The editor"}, state: "pending", cancellable: true},
        {surveyId: "onboarding-2026q3", title: "Opening NeuroBook for the first time", survey: null, state: "unconfirmed", cancellable: false},
    ],
};

/**
 * 发送一步的场景输入。原文是对话框按草稿与勾选组出来的那份（`answers.ts` 的 `rawBodyOf`），这里照样组好放进 props 层；夹具在勾选
 * 变了之后重组（`SurveyPreviewFixture.vue`）。草稿只写答了的题：场景输入是 JSON。
 */
function previewInput(survey: StoredSurvey, draft: Readonly<Record<string, string | number | string[]>>, withEnvironment: boolean, disabled = false) {
    const environment = survey === SAMPLE_SURVEY_ENGLISH ? {...SAMPLE_ENVIRONMENT, locale: "en-US" as const} : SAMPLE_ENVIRONMENT;
    return {
        props: {survey, draft, environment, rawBody: rawBodyOf(survey, draft, withEnvironment ? environment : null), ...(disabled ? {disabled} : {})},
        model: {withEnvironment},
    };
}

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof FeedbackWindow>({
        component: "FeedbackWindow",
        scenes: [
            {id: "from-help", label: "从帮助菜单打开：新的空白草稿，光标落正文", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "from-card-review", label: "从卡片“审阅”打开：Agent 起草的草稿，带“AI 助手起草”", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "preview", label: "发送前确认：对照板、可折叠原文、可勾环境", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "preview-uncertain", label: "发送前确认，点“发送”回“结果不明”（控件里可改结局）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "preview-returned", label: "发送前确认，点“发送”被退回：回编辑页、页脚写原因", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "drafts", label: "草稿列表：用户的与 Agent 的（含已删除对话的来源）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "with-pending", label: "已发送页：顶部含正在发送（发出过与没发出过各一份）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "sent", label: "已发送列表：新的在上，副行是正文前 200 字", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "network-dev", label: "开发构建：能写能存，预览步“发送”不可用", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "limits-reached", label: "达到上限：用户草稿 20 份、待发 5 份，预览步“发送”不可用", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "empty", label: "空态：无草稿、无待发、无已发送", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "conflict", label: "冲突：草稿在别处改过，页脚给“重新载入”", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "returned", label: "被退回（需修改）：页脚写原因，草稿行带“需修改”", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "narrow-english", label: "390 宽（视口选 phone）、英文界面：写反馈", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "preview-narrow-english", label: "390 宽（视口选 phone）、英文界面：发送前确认", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "pending-narrow-english", label: "390 宽（视口选 phone）、英文界面：正在发送与已发送", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "drafts-narrow-english", label: "390 宽（视口选 phone）、英文界面：草稿列表", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "drafts-loading", label: "草稿页：第一份摘要还在读（控件“读取完成”放行）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "drafts-failed", label: "草稿页：第一次读不到，画“没能读取草稿”与重试（控件“恢复连接”后点重试）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "sent-loading", label: "已发送页：第一份摘要还在读", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "sent-failed", label: "已发送页：第一次读不到，画“没能读取已发送的反馈”与重试", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-loading", label: "Agent 遇到的问题：第一份列表还在读", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-failed", label: "Agent 遇到的问题：第一次读不到，画“没能读取问题报告”与重试", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-empty", label: "Agent 遇到的问题：还没有报告", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-inquiry", label: "Agent 遇到的问题：设置没回答、有待发的报告，询问页两个按钮", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-list", label: "Agent 遇到的问题：选了自动发送，四种状态与一份脱敏失败", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-clear-confirm", label: "Agent 遇到的问题：点“全部清空”看确认框", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-blocked-dev", label: "询问页，前提不成立：此构建不发送（按钮停用）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-blocked-env", label: "询问页，前提不成立：已关闭（环境变量）", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-blocked-basic-off", label: "询问页，前提不成立：基础统计已关", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-blocked-no-notice", label: "询问页，前提不成立：还没看过发送说明", input: {props: {issueCount: 0}, model: {open: true}}},
            {id: "issues-narrow-english", label: "390 宽（视口选 phone）、英文界面：询问页与报告列表", input: {props: {issueCount: 0}, model: {open: true}}},
        ],
        load: async () => withFeedbackText((await import("./FeedbackWindowFixture.vue")).default),
    }),
    defineLabFixture<typeof SurveyDialog>({
        component: "SurveyDialog",
        scenes: [
            {id: "default", label: "作答：四种题型，提交回“已提交”", input: {props: {survey: SAMPLE_SURVEY, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "pending", label: "提交回“已保存，稍后自动发送”", input: {props: {survey: SAMPLE_SURVEY, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "ended", label: "提交回“这份问卷已经结束”", input: {props: {survey: SAMPLE_SURVEY, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "full", label: "提交回“这份问卷已经收满”", input: {props: {survey: SAMPLE_SURVEY, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "failed", label: "提交回“提交失败”：可以重新作答", input: {props: {survey: SAMPLE_SURVEY, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "no-intro", label: "问卷没有说明", input: {props: {survey: {...SAMPLE_SURVEY, intro: ""}, environment: SAMPLE_ENVIRONMENT}, model: {open: true}}},
            {id: "english", label: "英文界面", input: {props: {survey: SAMPLE_SURVEY_ENGLISH, environment: {...SAMPLE_ENVIRONMENT, locale: "en-US"}}, model: {open: true}}},
            {id: "narrow-english", label: "390 宽（视口选 phone）、英文界面：作答，点“下一步”看状态行的原因", input: {props: {survey: SAMPLE_SURVEY_ENGLISH, environment: {...SAMPLE_ENVIRONMENT, locale: "en-US"}}, model: {open: true}}},
        ],
        load: async () => withFeedbackText((await import("./SurveyDialogFixture.vue")).default),
    }),
    defineLabFixture<typeof SurveyQuestion>({
        component: "SurveyQuestion",
        scenes: [
            {id: "single", label: "单选，必答，没答", input: {props: {question: GENRE, index: 1, missing: false}, model: {value: null}}},
            {id: "single-missing", label: "单选，被拦下：标出漏答", input: {props: {question: GENRE, index: 1, missing: true}, model: {value: null}}},
            {id: "multi", label: "多选，最多 2 项", input: {props: {question: FEATURES, index: 2, missing: false}, model: {value: null}}},
            {id: "multi-full", label: "多选选满：其余选项停用", input: {props: {question: FEATURES, index: 2, missing: false}, model: {value: ["outline", "agent"]}}},
            {id: "rating", label: "评分，两端有说明", input: {props: {question: OVERALL, index: 3, missing: false}, model: {value: 4}}},
            {id: "rating-bare", label: "评分，两端没有说明", input: {props: {question: {...OVERALL, lowLabel: "", highLabel: ""}, index: 3, missing: false}, model: {value: null}}},
            {id: "text", label: "文字，写了一句", input: {props: {question: WISH, index: 4, missing: false}, model: {value: SAMPLE_DRAFT.wish}}},
            {id: "text-over", label: "文字超出上限：计数与原因换成危险色", input: {props: {question: WISH, index: 4, missing: false}, model: {value: LONG_TEXT}}},
            {id: "text-bad", label: "文字里有控制字符", input: {props: {question: WISH, index: 4, missing: false}, model: {value: "第一行\u0007响铃"}}},
            {id: "disabled", label: "停用（提交中）", input: {props: {question: GENRE, index: 1, missing: false, disabled: true}, model: {value: "long"}}},
            {id: "single-english", label: "英文界面：单选", input: {props: {question: GENRE_EN, index: 1, missing: true}, model: {value: null}}},
            {id: "text-english", label: "英文界面：文字超出上限", input: {props: {question: WISH_EN, index: 4, missing: false}, model: {value: LONG_TEXT}}},
        ],
        load: async () => withFeedbackText(createSubjectFixture<typeof SurveyQuestion>((await import("nbook/plugins/feedback/web/components/SurveyQuestion.vue")).default, {
            class: "w-full max-w-[512px]",
        })),
    }),
    defineLabFixture<typeof SurveyPreview>({
        component: "SurveyPreview",
        scenes: [
            {id: "default", label: "不附环境", input: previewInput(SAMPLE_SURVEY, SAMPLE_DRAFT, false)},
            {id: "environment", label: "附上环境：展开五项，原文多出 environment", input: previewInput(SAMPLE_SURVEY, SAMPLE_DRAFT, true)},
            {id: "skipped", label: "只答了必答题：别的写“没答”", input: previewInput(SAMPLE_SURVEY, {genre: "short", overall: 2}, false)},
            {id: "disabled", label: "提交中：勾选框停用", input: previewInput(SAMPLE_SURVEY, SAMPLE_DRAFT, true, true)},
            {id: "environment-english", label: "英文界面：附上环境", input: previewInput(SAMPLE_SURVEY_ENGLISH, {...SAMPLE_DRAFT, wish: "Show the outline next to the text."}, true)},
            {id: "environment-narrow-english", label: "390 宽（视口选 phone）、英文界面：附上环境，一项一行", input: previewInput(SAMPLE_SURVEY_ENGLISH, {...SAMPLE_DRAFT, wish: "Show the outline next to the text."}, true)},
        ],
        load: async () => withFeedbackText((await import("./SurveyPreviewFixture.vue")).default),
    }),
    defineLabFixture<typeof SurveyResult>({
        component: "SurveyResult",
        scenes: [
            {id: "submitted", label: "已提交", input: {props: {outcome: "submitted", title: SAMPLE_SURVEY.title}}},
            {id: "pending", label: "已保存，稍后自动发送", input: {props: {outcome: "pending", title: SAMPLE_SURVEY.title}}},
            {id: "ended", label: "已经结束", input: {props: {outcome: "ended", title: SAMPLE_SURVEY.title}}},
            {id: "full", label: "已经收满", input: {props: {outcome: "full", title: SAMPLE_SURVEY.title}}},
            {id: "failed", label: "提交失败", input: {props: {outcome: "failed", title: SAMPLE_SURVEY.title}}},
            {id: "pending-english", label: "英文界面：已保存", input: {props: {outcome: "pending", title: SAMPLE_SURVEY_ENGLISH.title}}},
        ],
        load: async () => withFeedbackText(createSubjectFixture<typeof SurveyResult>((await import("nbook/plugins/feedback/web/components/SurveyResult.vue")).default, {
            class: "w-full max-w-[512px]",
        })),
    }),
    defineLabFixture<typeof SurveySettingsPage>({
        component: "SurveySettingsPage",
        scenes: [
            {id: "default", label: "四种状态：可以作答、待发送（能取消与不能取消）、已提交、没能确认", input: {props: {writable: true, view: VIEW, cancelling: []}}},
            {id: "cancelling", label: "取消发送在途", input: {props: {writable: true, view: VIEW, cancelling: ["editor-2026q4"]}}},
            {id: "empty", label: "现在没有问卷", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "loading", label: "还没读到：列表空着", input: {props: {writable: true, view: null, cancelling: []}}},
            {id: "dev", label: "此构建不取问卷", input: {props: {writable: true, view: {...EMPTY, network: "dev"}, cancelling: []}}},
            {id: "env", label: "已关闭（环境变量）", input: {props: {writable: true, view: {...EMPTY, network: "env"}, cancelling: []}}},
            {id: "stale", label: "暂时取不到新的问卷（列表照旧）", input: {props: {writable: true, view: {...VIEW, stale: true}, cancelling: []}}},
            {id: "invites-off", label: "“邀请我参加问卷”关着", input: {props: {writable: true, view: {network: "ok", stale: false, entries: [RUNNING]}, cancelling: []}}},
            {id: "readonly", label: "设置窗口不可写", input: {props: {writable: false, view: VIEW, cancelling: []}}},
            {id: "write-failed", label: "写不进去（窗口通知记进事件）", input: {props: {writable: true, view: VIEW, cancelling: []}}},
            {id: "default-english", label: "英文界面", input: {props: {writable: true, view: ENGLISH_VIEW, cancelling: []}}},
            {id: "default-narrow-english", label: "390 宽（视口选 phone）、英文界面", input: {props: {writable: true, view: ENGLISH_VIEW, cancelling: []}}},
            {id: "env-english", label: "英文界面：已关闭（环境变量）", input: {props: {writable: true, view: {...EMPTY, network: "env"}, cancelling: []}}},
            {id: "issue-auto", label: "发送设置：已选自动发送", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-never", label: "发送设置：已选不发送", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-blocked-dev", label: "发送设置：此构建不发送（两项停用，原因写在行里）", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-blocked-env", label: "发送设置：已关闭（环境变量）", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-blocked-basic-off", label: "发送设置：基础统计已关", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-blocked-no-notice", label: "发送设置：还没看过发送说明", input: {props: {writable: true, view: EMPTY, cancelling: []}}},
            {id: "issue-narrow-english", label: "390 宽（视口选 phone）、英文界面：发送设置没回答，两项都不选", input: {props: {writable: true, view: ENGLISH_VIEW, cancelling: []}}},
        ],
        load: async () => withFeedbackText((await import("./SurveySettingsPageFixture.vue")).default),
    }),
    ...toolCardFixtures,
];
