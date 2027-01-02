/**
 * 界面里的样例（弹层、设置页的样张与小卡）：一行小标记变成和正文里一样的几层元素与类名，画出来就是正文的样子。
 *
 * 写法：`“……”` 里是对话（`"……"` 不算），`[person:星瑾]` 是名字，冒号前是颜色名；`[quiet:想买什么就买|埋下]` 是行下的线与小字。
 */

import type {AnnotationTone} from "../../../shared/annotations";

export interface SampleRun {
    readonly text: string;
    /** 从外到内几层元素的类名；空的是没有标记的字。 */
    readonly layers: ReadonlyArray<string>;
    readonly tone: AnnotationTone | null;
    /** 行下的小字。 */
    readonly note?: string;
}

const TOKEN = /\[(?<tone>[a-z]+):(?<marked>[^|\]]*)(?:\|(?<note>[^\]]*))?\]|“|”|[^[“”]+/gu;

export function sampleRuns(sample: string): ReadonlyArray<SampleRun> {
    let speaking = false;
    return [...sample.matchAll(TOKEN)].map(({0: raw, groups}): SampleRun => {
        if (raw === "“" || raw === "”") {
            speaking = raw === "“";
            return {text: raw, layers: [`nb-mark-speech ${speaking ? "nb-mark-speech-open" : "nb-mark-speech-close"}`], tone: "speech"};
        }
        const speech = speaking ? ["nb-mark-speech nb-mark-speech-fold", "nb-mark-speech nb-mark-speech-body"] : [];
        const tone = groups?.tone as AnnotationTone | undefined;
        if (tone === undefined) return {text: raw, layers: speech, tone: speaking ? "speech" : null};
        const {marked = "", note} = groups!;
        if (note !== undefined) return {text: marked, layers: [...speech, `nb-mark-note nb-mark-${tone}-note${tone === "caution" ? " nb-mark-note-warning" : ""}`], tone, note};
        return {text: marked, layers: [...speech, `nb-mark-name nb-mark-${tone}-name nb-mark-start nb-mark-end`], tone};
    });
}
