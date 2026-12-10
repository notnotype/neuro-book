/**
 * 反馈窗口外壳（`components/FeedbackWindow.vue`）向子组件提供的东西：会话控制器、此刻的环境、Agent 草稿来源会话的标题。
 * 外壳 `provide`，`ComposeStep`、`PreviewStep`、`DraftsTab`、`SentTab` `inject`，所以子组件自己不碰远程，Lab 与测试换一份会话就能挂。
 *
 * 只含类型与 key：不碰 DOM 类型，后端的类型检查范围也引得到。
 */

import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";
import type {InjectionKey} from "vue";

import type {FeedbackSession} from "./session";

export interface FeedbackWindowContext {
    readonly session: FeedbackSession;
    /** 此刻窗口的环境（`environment.ts`）：预览勾上“附上应用版本与环境”时画出五项、进原文，点“发送”时交给服务端的是同一份。 */
    readonly environment: () => Environment;
    /** Agent 草稿来源会话的标题；会话已删除（或取不到）时回 null，界面写“来自一次已删除的对话”。 */
    readonly sessionTitle: (sessionId: string) => string | null;
}

export const FEEDBACK_WINDOW_KEY: InjectionKey<FeedbackWindowContext> = Symbol("nbook.feedback.window");
