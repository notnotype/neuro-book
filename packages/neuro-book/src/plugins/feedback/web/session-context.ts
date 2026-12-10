/**
 * 反馈窗口外壳（`components/FeedbackWindow.vue`）向子组件提供的东西：会话控制器、此刻的环境、Agent 草稿来源会话的标题。
 * 外壳 `provide`，`ComposeStep`、`PreviewStep`、`DraftsTab`、`SentTab`、`IssuesTab` `inject`，所以子组件自己不碰远程，Lab 与测试换一份会话就能挂。
 *
 * 只含类型、key 与一个不碰 DOM 的小函数：后端的类型检查范围也引得到。
 */

import type {DraftField, Environment} from "@notnotype/nb-site-feedback-contract/constants";
import {inject} from "vue";
import type {InjectionKey} from "vue";

import type {IssuesStore} from "./issues";
import type {FeedbackSession} from "./session";

export interface FeedbackWindowContext {
    readonly session: FeedbackSession;
    /** 此刻窗口的环境（`environment.ts`）：预览勾上“附上应用版本与环境”时画出五项、进原文，点“发送”时交给服务端的是同一份。 */
    readonly environment: () => Environment;
    /** Agent 草稿来源会话的标题；会话已删除（或取不到）时回 null，界面写“来自一次已删除的对话”。 */
    readonly sessionTitle: (sessionId: string) => string | null;
    /** “Agent 遇到的问题”页的数据（`issues.ts`）；宿主没有接 `issuesContract`（Lab 之外的测试、没有这条合同的窗口）时为 null，那一页只画插槽。 */
    readonly issues: IssuesStore | null;
}

export const FEEDBACK_WINDOW_KEY: InjectionKey<FeedbackWindowContext> = Symbol("nbook.feedback.window");

/**
 * 请求把焦点放到编辑页的某个字段：外壳看着 `session.focusRequest`，等那个字段挂上之后再聚焦。
 * 从“草稿”页点“新建反馈”时编辑页还没挂上，所以不能由编辑页自己看。
 */
export function requestFieldFocus(session: FeedbackSession, field: DraftField): void {
    session.focusRequest.value = {field, n: (session.focusRequest.value?.n ?? 0) + 1};
}

/** 子组件取上下文：没有外壳提供时抛错（子组件只在 `FeedbackWindow` 里挂，Lab 与测试也经它挂）。 */
export function useFeedbackWindow(): FeedbackWindowContext {
    const context = inject(FEEDBACK_WINDOW_KEY, null);
    if (context === null) throw new Error("feedback window parts must be mounted inside FeedbackWindow");
    return context;
}

/** `IssuesTab` 取问题报告的数据；窗口没有接 `issuesContract` 时抛错（外壳只在有数据时才画这一页）。 */
export function useIssuesStore(): IssuesStore {
    const {issues} = useFeedbackWindow();
    if (issues === null) throw new Error("the issues tab needs the window to provide an IssuesStore");
    return issues;
}
