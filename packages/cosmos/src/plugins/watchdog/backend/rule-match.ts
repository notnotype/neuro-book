/**
 * Watchdog 的规则匹配：关键词、正则、@ 机器人。语义分诊由调用方注入的分类器完成，不在这里。
 */

import type {WatchdogRuleKind} from "../shared/contracts";
import type {RegexRunner} from "./regex-runner";

const MAX_TEXT = 2_000;
const MAX_PATTERN = 200;
/**
 * `(a+)+`、`(.*)*` 这类常见的嵌套量词在创建时直接拒绝，给用户即时反馈。
 * 这只是便利性的预筛：`((a+))+$`、`^(a|aa)+$` 这类写法它拦不住，真正的保证是匹配在可强杀的子进程里执行（见 regex-runner）。
 */
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/u;

export function keywordList(pattern: string): string[] {
    return pattern.split(/[,，、\n]/u).map((word) => word.trim().toLowerCase()).filter((word) => word !== "");
}

/** 创建规则时校验正则：长度、合法性、常见的嵌套量词。返回编译好的正则或失败原因。 */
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

/** 命中给出人读的原因（不含正文）；`regex_timeout` 表示这条正则在硬时限内没跑完，调用方应停用该规则。 */
export type MatchResult =
    | {readonly status: "hit"; readonly reason: string}
    | {readonly status: "miss"}
    | {readonly status: "regex_timeout"}
    | {readonly status: "regex_unavailable"};

const MISS: MatchResult = {status: "miss"};

export async function matchRule(input: MatchInput, regexRunner: RegexRunner, regexTimeoutMs: number): Promise<MatchResult> {
    const text = input.text.slice(0, MAX_TEXT);
    switch (input.kind) {
        case "mention":
            return input.mentionsSelf ? {status: "hit", reason: "有人 @ 了机器人"} : MISS;
        case "keyword": {
            const lowered = text.toLowerCase();
            const hit = keywordList(input.pattern).find((word) => lowered.includes(word));
            return hit === undefined ? MISS : {status: "hit", reason: `命中关键词「${hit}」`};
        }
        case "regex": {
            if (!compileRulePattern(input.pattern).ok) return MISS;
            const outcome = await regexRunner.test(input.pattern, text, regexTimeoutMs);
            if (outcome === "hit") return {status: "hit", reason: "命中正则规则"};
            if (outcome === "timeout") return {status: "regex_timeout"};
            if (outcome === "unavailable") return {status: "regex_unavailable"};
            return MISS;
        }
    }
}
