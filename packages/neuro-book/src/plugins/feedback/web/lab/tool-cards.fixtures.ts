/**
 * 对话里反馈工具卡片的 Lab 场景（docs/specs/feedback/messages.md 输出 7、23；issue-reports.md 输出 17）：`feedback_draft` 卡片的各个状态与
 * `report_issue` 行的折叠、展开、失败。由同目录的 `fixtures.ts` 并进总表。场景 id 以 `english` 或 `-english` 结尾的用英文界面；带
 * `narrow` 的看 390 宽：场景定不了画布尺寸，在工具栏把视口选成 phone（390 × 844）再看。
 * 卡片的场景有控件条，可以把草稿“确认发送”“发送完成”“取消发送”“删除”，看状态变化时卡片高度不变。
 */

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type FeedbackDraftCard from "nbook/plugins/feedback/web/components/FeedbackDraftCard.vue";
import type ReportIssueLine from "nbook/plugins/feedback/web/components/ReportIssueLine.vue";

import {withFeedbackText} from "./feedback-text";
import {draftCallOf, failedDraftCallOf, failedIssueCallOf, issueCallOf, runningDraftCallOf, runningIssueCallOf} from "./tool-cards-samples";

const card = (call: ReturnType<typeof draftCallOf>) => ({props: {call, sessionId: null}});
const line = (call: ReturnType<typeof issueCallOf>, initiallyExpanded = false) => ({props: {call, sessionId: null, initiallyExpanded}});

export const toolCardFixtures: LabFixture[] = [
    defineLabFixture<typeof FeedbackDraftCard>({
        component: "FeedbackDraftCard",
        scenes: [
            {id: "draft", label: "草稿还在：“审阅”（点了记进事件）", input: card(draftCallOf("zh-CN"))},
            {id: "pending", label: "正在发送", input: card(draftCallOf("zh-CN"))},
            {id: "sent", label: "已发送", input: card(draftCallOf("zh-CN"))},
            {id: "missing", label: "草稿已不在", input: card(draftCallOf("zh-CN"))},
            {id: "error", label: "工具失败", input: card(failedDraftCallOf("zh-CN"))},
            {id: "running", label: "调用还在生成", input: card(runningDraftCallOf("zh-CN"))},
            {id: "loading", label: "摘要还没读到（控件条点“读到摘要”）", input: card(draftCallOf("zh-CN"))},
            {id: "draft-english", label: "英文界面：草稿还在", input: card(draftCallOf("en-US"))},
            {id: "pending-narrow-english", label: "390 宽（视口选 phone）、英文界面：正在发送，长标题", input: card(draftCallOf("en-US"))},
            {id: "error-narrow-english", label: "390 宽（视口选 phone）、英文界面：工具失败", input: card(failedDraftCallOf("en-US"))},
        ],
        load: async () => withFeedbackText((await import("./ToolCardsFixture.vue")).default),
    }),
    defineLabFixture<typeof ReportIssueLine>({
        component: "ReportIssueLine",
        scenes: [
            {id: "collapsed", label: "默认收起一行", input: line(issueCallOf("zh-CN"))},
            {id: "expanded", label: "展开：工具与脱敏后的简述", input: line(issueCallOf("zh-CN"), true)},
            {id: "running", label: "调用还在执行", input: line(runningIssueCallOf("zh-CN"))},
            {id: "failed", label: "调用失败", input: line(failedIssueCallOf("zh-CN"))},
            {id: "expanded-english", label: "英文界面：展开", input: line(issueCallOf("en-US"), true)},
            {id: "failed-narrow-english", label: "390 宽（视口选 phone）、英文界面：调用失败", input: line(failedIssueCallOf("en-US"), true)},
        ],
        load: async () => withFeedbackText(createSubjectFixture<typeof ReportIssueLine>((await import("nbook/plugins/feedback/web/components/ReportIssueLine.vue")).default, {
            class: "w-full max-w-[560px]",
        })),
    }),
];
