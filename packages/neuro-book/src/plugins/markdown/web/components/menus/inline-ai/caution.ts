/**
 * “留意”那一行什么时候写（docs/specs/workbench/inline-ai.md 输出 4）：只在这一处真的碰到在场的人还不知道的事时。碰到的意思是，要改的段落里有
 * 揭示它的原句或它的名字，或正要写的那一拍讲到它；章里别处有秘密不算。
 */

import type {InlineBeat, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

export function cautionFor(knowing: readonly InlineKnowing[], at: {readonly paragraphs?: readonly string[]; readonly beat?: InlineBeat | null}): string | null {
    const {paragraphs = [], beat = null} = at;
    const touched = knowing.find((item) => (beat !== null && item.beats.includes(beat.id)) || item.passages.some((passage) => passage !== "" && paragraphs.some((paragraph) => paragraph.includes(passage))));
    return touched?.text ?? null;
}
