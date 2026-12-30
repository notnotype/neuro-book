/**
 * 点目录里的一拍跳到正文：把拍的原句位置（`ChapterBeatSpot`，按段与段内位置记）换成源码里的 UTF-16 区间，交给编辑器的
 * “定位到命中”（docs/specs/workbench/editor.md 输出 81）。切段的口径同内核的讲述定位（nb-canon `world/tellings.ts` 的 `paragraphsOf`）。
 */

import type {ChapterBeatSpot} from "../shared/contracts";

export interface SourceRange {
    readonly rawStart: number;
    readonly rawEnd: number;
}

/** 目录读到拍以后正文可能又改过：先认原来那一段那一处，对不上时取离它最近的一处原句；整章里都没有时为 null。 */
export function beatRange(source: string, spot: ChapterBeatSpot): SourceRange | null {
    const {quote} = spot;
    if (quote === "") return null;
    let paragraph = 0;
    let best: {readonly start: number; readonly distance: number} | null = null;
    for (const match of source.matchAll(/[^\r\n]+/gu)) {
        const line = match[0];
        const text = line.trim();
        if (text === "") continue;
        paragraph += 1;
        const from = match.index + line.indexOf(text);
        for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + quote.length)) {
            const distance = Math.abs(paragraph - spot.paragraph) * 1_000_000 + Math.abs(at - spot.offset);
            if (best === null || distance < best.distance) best = {start: from + at, distance};
        }
    }
    return best === null ? null : {rawStart: best.start, rawEnd: best.start + quote.length};
}
