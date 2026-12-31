/** 没拆成时说哪一句（docs/specs/plot/split.md 的“失败与恢复”）：说出了什么事，能做什么由旁边的按钮给。 */

import {SPLIT_FAILURES} from "../../shared/split";
import type {PlotText} from "../text";

const WORDS = {
    unconfigured: "cheat.split.failed.unconfigured",
    "role-unbound": "cheat.split.failed.unconfigured",
    "no-model": "cheat.split.failed.unconfigured",
    "no-credentials": "cheat.split.failed.auth",
    "unknown-model": "cheat.split.failed.unconfigured",
    "model-auth": "cheat.split.failed.auth",
    "model-quota": "cheat.split.failed.quota",
    "model-rate-limit": "cheat.split.failed.rateLimit",
    "model-network": "cheat.split.failed.network",
    "model-context-overflow": "cheat.split.failed.tooLong",
    "model-provider": "cheat.split.failed.provider",
    offline: "cheat.split.failed.offline",
    interrupted: "cheat.split.failed.interrupted",
    [SPLIT_FAILURES.unreadable]: "cheat.split.failed.unreadable",
    [SPLIT_FAILURES.empty]: "cheat.split.failed.empty",
    [SPLIT_FAILURES.world]: "cheat.split.failed.world",
} as const;

export const splitFailureText = (code: string, text: PlotText): string => text(code in WORDS ? WORDS[code as keyof typeof WORDS] : "cheat.split.failed.other");
