/**
 * 文末那条带子上的“留意”什么时候写（docs/specs/workbench/inline-ai.md 输出 12）：只在带子摆着的那一拍讲到在场的人还不知道的事时；章里别处
 * 有秘密不算。
 */

import type {InlineBeat, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

export function cautionFor(knowing: readonly InlineKnowing[], beat: InlineBeat | null): string | null {
    if (beat === null) return null;
    return knowing.find((item) => item.beats.includes(beat.id))?.text ?? null;
}
