/** 没拆成时怎么说（docs/specs/plot/split.md 的“失败与恢复”）：出了什么事，接着能做什么。没接模型的另有一块说明，见 `isNoModel`。 */

import {SPLIT_FAILURES} from "../../shared/split";
import type {SplitChoices} from "../../shared/split-settings";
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
    [SPLIT_FAILURES.model]: "cheat.split.failed.model",
} as const;

/** 光说出了什么事还不知道怎么办的，另有一句；其余的说粗纲没有动、能再试。 */
const HINTS = {
    "cheat.split.failed.auth": "cheat.split.hint.auth",
    "cheat.split.failed.quota": "cheat.split.hint.quota",
    "cheat.split.failed.rateLimit": "cheat.split.hint.rateLimit",
    "cheat.split.failed.tooLong": "cheat.split.hint.tooLong",
    "cheat.split.failed.unreadable": "cheat.split.hint.unreadable",
    "cheat.split.failed.empty": "cheat.split.hint.empty",
    "cheat.split.failed.model": "cheat.split.hint.model",
} as const;
/** 去默认模型里换“剧情整理”模型的。 */
const TO_ROLE = new Set<string>(["cheat.split.failed.quota", "cheat.split.failed.tooLong", "cheat.split.failed.model"]);
/** 去服务商页看密钥的。 */
const TO_MODELS = new Set<string>(["cheat.split.failed.auth"]);

export interface SplitFailureWords {
    readonly title: string;
    readonly detail: string;
    /** 旁边的“去设置”到哪儿：服务商页、默认模型的“剧情整理”行，或“拆节拍”那一处；null 是不给。 */
    readonly settings: "models" | "role" | "split" | null;
}
const UNSET: SplitChoices = {extra: ""};
/** `choices` 是作者在“拆节拍”设置里存着的：写了额外要求，模型可能照它答成了别的样子。 */
export function splitFailureWords(code: string, text: PlotText, choices: SplitChoices = UNSET): SplitFailureWords {
    const key = code in WORDS ? WORDS[code as keyof typeof WORDS] : "cheat.split.failed.other";
    const title = text(key);
    if (key === "cheat.split.failed.unreadable" && choices.extra.trim() !== "") return {title, detail: text("cheat.split.hint.unreadableExtra"), settings: "split"};
    const detail = text(key in HINTS ? HINTS[key as keyof typeof HINTS] : "cheat.split.hint.other");
    return {title, detail, settings: TO_ROLE.has(key) ? "role" : TO_MODELS.has(key) ? "models" : null};
}
