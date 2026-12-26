/**
 * 卡里附带的酒馆正则（`extensions.regex_scripts`）读成替换规则：只换写法，不编译也不执行，用不用得了由调用方的引擎说了算
 * （docs/specs/roleplay/trial.md 输出 23、25）。
 */

import {cleanText, plainName} from "./clean";
import {splitPages} from "./frontend";

/** `input` 玩家的话发出之前、`reply` 主持的话存下之前、`display` 只在显示时。 */
export type CardRegexStage = "input" | "reply" | "display";

export interface CardRegexScript {
    readonly name: string;
    readonly pattern: string;
    readonly ignoreCase: boolean;
    /** `$1` 到 `$9` 是分组，`$&` 是整个命中，`$$` 是一个 `$`；`{{user}}`、`{{char}}` 留着。 */
    readonly replace: string;
    readonly stage: CardRegexStage;
    readonly on: boolean;
}

export interface CardRegexScripts {
    readonly rules: readonly CardRegexScript[];
    /** 没有带进来的几条的名字：只改发给模型的内容、替换成网页、要裁掉命中的一部分，或本来就是空的。 */
    readonly skipped: readonly string[];
}

type Json = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** 酒馆的作用位置：1 玩家的话，2 主持的话。 */
const USER_INPUT = 1;
const AI_OUTPUT = 2;

function readPattern(source: string): {readonly pattern: string; readonly ignoreCase: boolean} {
    const literal = /^\/([\s\S]+)\/([a-z]{0,10})$/iu.exec(source);
    const flags = literal?.[2] ?? "";
    // `[^]` 是“任何字符”，只有 JavaScript 认。
    const body = (literal?.[1] ?? source).replaceAll("[^]", "[\\s\\S]");
    // 这里的规则缺省按行认首尾，酒馆的缺省按整段。
    const whole = !flags.includes("m") && /[\^$]/u.test(body.replace(/\\[\s\S]|\[\^/gu, ""));
    const inline = `${flags.includes("s") ? "s" : ""}${whole ? "-m" : ""}`;
    return {pattern: `${inline === "" ? "" : `(?${inline})`}${body}`, ignoreCase: flags.includes("i")};
}

/** 换成的文字：命中与分组换成这里的写法，标签去掉，因为舞台只画纯文字。 */
function readReplace(source: string, charName: string): string {
    const own = source.replace(/\{\{match\}\}/giu, "$0").replace(/\$(\d)?/gu, (_all, group: string | undefined) => (group === undefined ? "$$" : group === "0" ? "$&" : `$${group}`));
    return own.includes("<") ? cleanText(own, charName).text : own;
}

export function readRegexScripts(raw: unknown, charName: string): CardRegexScripts {
    const rules: CardRegexScript[] = [];
    const skipped: string[] = [];
    for (const item of Array.isArray(raw) ? raw : []) {
        if (!isObject(item)) continue;
        const name = plainName(text(item["scriptName"])) || `正则 ${String(rules.length + skipped.length + 1)}`;
        const find = text(item["findRegex"]);
        const replace = text(item["replaceString"]);
        const placement = Array.isArray(item["placement"]) ? item["placement"] : [AI_OUTPUT];
        const display = item["markdownOnly"] === true;
        const stages: CardRegexStage[] = display ? (placement.includes(USER_INPUT) || placement.includes(AI_OUTPUT) ? ["display"] : []) : [...(placement.includes(USER_INPUT) ? ["input" as const] : []), ...(placement.includes(AI_OUTPUT) ? ["reply" as const] : [])];
        const trims = Array.isArray(item["trimStrings"]) && item["trimStrings"].some((part) => text(part) !== "");
        const usable = find.trim() !== "" && stages.length > 0 && !trims && !/\$<[^>]+>/u.test(replace) && (display || item["promptOnly"] !== true) && splitPages(replace, true).pages.length === 0;
        if (!usable) {
            skipped.push(name);
            continue;
        }
        const pattern = readPattern(find);
        for (const stage of stages) rules.push({name, ...pattern, replace: readReplace(replace, charName), stage, on: item["disabled"] !== true});
    }
    return {rules, skipped};
}
