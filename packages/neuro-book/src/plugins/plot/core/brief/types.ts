import type {ObjectRef} from "@notnotype/nb-canon/schema";

/** 拼简报时给出的提示（不登记成内核诊断：它们依赖“要写哪一章”，见 brief.md 输入与输出 2）。 */
export interface BriefHint {
    readonly code: "nbook.plot.brief.noPresentation" | "nbook.plot.brief.noSceneConditions" | "nbook.plot.brief.payoffWithheld" | "nbook.plot.brief.noteWithheld" | "nbook.plot.brief.beatWithheld" | "nbook.plot.instruction.flashbackMismatch";
    readonly objects?: readonly ObjectRef[];
    readonly range?: {readonly from: string; readonly to: string};
    /**
     * `payoffWithheld` 的原因：答案不给内容，或主文字哪一类写不出去（brief.md 输出 8）。`noteWithheld` 的原因：写到了不能给的名字，或
     * 挂的拍还没定（plot/outline.md 输出 13）；`beatWithheld` 只有前一种。
     */
    readonly reason?: "answer" | "placeholder" | "rename" | "problem" | "name" | "unsettled";
}

/** 简报里的一段：段标题、各项（裁剪按项从后往前），`protect` 的项不裁。 */
export interface BriefItem {
    readonly label: string;
    readonly text: string;
    readonly protect?: boolean;
    /** 细纲里已经写进正文的一拍，或只讲这样的拍的一场：接着写的稿不再给。 */
    readonly written?: boolean;
}

export interface BriefSection {
    readonly key: string;
    readonly title: string;
    readonly items: readonly BriefItem[];
}
