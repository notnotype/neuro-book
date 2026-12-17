/**
 * Watchdog 的规则匹配：关键词、正则、@ 机器人。语义分诊由调用方注入的分类器完成，不在这里。
 */

import type {WatchdogRuleKind} from "../shared/contracts";

const MAX_TEXT = 2_000;
const MAX_PATTERN = 200;
/** `(a+)+`、`(.*)*` 这类嵌套量词是灾难性回溯的典型形状；JS 正则没有超时，只能在入口拒绝。 */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/u;

export function keywordList(pattern: string): string[] {
    return pattern.split(/[,，、\n]/u).map((word) => word.trim().toLowerCase()).filter((word) => word !== "");
}

/** 创建规则时校验正则：长度、合法性、嵌套量词。返回编译好的正则或失败原因。 */
export function compileRulePattern(pattern: string): {ok: true; regex: RegExp} | {ok: false; reason: string} {
    if (pattern.length > MAX_PATTERN) return {ok: false, reason: "Pattern is too long."};
    if (NESTED_QUANTIFIER.test(pattern)) return {ok: false, reason: "Pattern has nested quantifiers that can backtrack catastrophically."};
    try {
        return {ok: true, regex: new RegExp(pattern, "iu")};
    } catch {
        return {ok: false, reason: "Pattern is not a valid regular expression."};
    }
}

export interface MatchInput {
    readonly kind: Exclude<WatchdogRuleKind, "semantic">;
    readonly pattern: string;
    readonly text: string;
    readonly mentionsSelf: boolean;
}

/** 命中时返回给人读的原因（不含正文），否则 null。 */
export function matchRule(input: MatchInput): string | null {
    const text = input.text.slice(0, MAX_TEXT);
    switch (input.kind) {
        case "mention":
            return input.mentionsSelf ? "有人 @ 了机器人" : null;
        case "keyword": {
            const lowered = text.toLowerCase();
            const hit = keywordList(input.pattern).find((word) => lowered.includes(word));
            return hit === undefined ? null : `命中关键词「${hit}」`;
        }
        case "regex": {
            const compiled = compileRulePattern(input.pattern);
            return compiled.ok && compiled.regex.test(text) ? "命中正则规则" : null;
        }
    }
}
