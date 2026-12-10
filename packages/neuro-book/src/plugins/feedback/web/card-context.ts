/**
 * 对话里的反馈卡片从宿主拿到的一个能力：打开反馈窗口并定位一份草稿（`ReportIssueLine` 不用）。卡片不依赖窗口组件，点“审阅”等只调它。
 *
 * 两条来路，先看 `provide`：测试与 Lab 场景用 `provide(openFeedbackDraftKey, fn)` 扮演宿主；产品里卡片挂在对话视图的组件树里，
 * 没有谁在那条树上 `provide`，所以窗口接上来时调 `setFeedbackDraftOpener`。都没有时点击什么也不发生（开发构建里写一条警告）。
 * 点“审阅”时若草稿还是 Agent 的，归用户由窗口那边做（messages.md 输出 6），卡片不调远程。
 */

import {inject} from "vue";
import type {InjectionKey} from "vue";

/** `tab` 给了就按页签打开（待发送与已发送的草稿已不在“草稿”页，落到“已发送”页）；不给就打开那一份草稿。 */
export type OpenFeedbackDraft = (draftId: string, tab?: "sent") => void;

export const openFeedbackDraftKey: InjectionKey<OpenFeedbackDraft> = Symbol("nbook.feedback.openDraft");

let opener: OpenFeedbackDraft | null = null;

/** 窗口接上来时设；交回收回它的函数。 */
export function setFeedbackDraftOpener(next: OpenFeedbackDraft): () => void {
    opener = next;
    return () => {
        if (opener === next) opener = null;
    };
}

const fallback: OpenFeedbackDraft = (draftId, tab) => {
    if (opener !== null) {
        opener(draftId, tab);
        return;
    }
    if (import.meta.env.DEV) console.warn(`nbook.feedback: nothing opens the feedback window yet, draft ${draftId} was not opened`);
};

/** 在组件的 setup 里调。 */
export function useOpenFeedbackDraft(): OpenFeedbackDraft {
    return inject(openFeedbackDraftKey, fallback);
}
