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

/** 一个人（或读者）对一件秘密知道多少。 */
export type BriefDegree = "knows" | "suspects" | "misbelieves" | "unaware";

/**
 * 一项说的是什么事，给作者看的界面照它写，不去拆给写手的 `text`；不进给写手的文字。名字与内容都已经过关卡，扣下的在这里也没有。
 * `aside` 是只对写手有用的话（指到别的段、“其他人没有特别的态度”），界面不列。
 */
export type BriefTold =
    | {readonly kind: "secret"; readonly point: string; readonly name: string; readonly truth: string; readonly knowing: ReadonlyArray<{readonly who: string; readonly degree: BriefDegree; readonly believes?: string}>; readonly more: readonly string[]}
    | {readonly kind: "person"; readonly name: string; readonly lines: readonly string[]}
    | {readonly kind: "address"; readonly write: string; readonly person: string}
    | {readonly kind: "foreshadow"; readonly name: string; readonly steps: ReadonlyArray<{readonly what: string; readonly detail: string | null}>}
    /** `point` 只在它就是这一场的秘密里给了内容的那一项时有。 */
    | {readonly kind: "reader"; readonly point: string | null; readonly what: string; readonly degree: "knows" | "suspects"}
    | {readonly kind: "aside"};

/** 简报里的一段：段标题、各项（裁剪按项从后往前），`protect` 的项不裁。 */
export interface BriefItem {
    readonly label: string;
    readonly text: string;
    readonly protect?: boolean;
    /** 细纲里已经写进正文的一拍，或只讲这样的拍的一场：接着写的稿不再给。 */
    readonly written?: boolean;
    readonly told?: BriefTold;
}

export interface BriefSection {
    readonly key: string;
    readonly title: string;
    readonly items: readonly BriefItem[];
}
