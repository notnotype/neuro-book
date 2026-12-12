/**
 * 插件的斜杠命令交回的界面效果（docs/specs/agent/conversation.md 输出 69）：三种，浏览器收到后照做。
 *
 * - `open-session`：打开某个会话；
 * - `submit`：把一段文字作为一条新消息发出；
 * - `notice`：在输入框上方说明一句。
 *
 * 命令的返回值写成 `{value: <效果>}`，用下面的三个构造函数最省事：它们的返回值编译期就是内核认的 JSON 值，空字符串这类
 * 一定读不懂的值在构造时抛 `RangeError`，不会等到用户敲了命令才发现“已执行，结果没有显示”。命令交回 `null` 或不交回值
 * 不是效果，没有任何界面动作。
 *
 * 这一份同时被两处使用：服务端的远程方法用 `isSlashEffect` 核对命令交回的值（读不懂时写诊断 `slash-effect-invalid`），
 * 浏览器对服务端放过的值再核对一遍作兜底。两处必须同一个判断，所以只在这里写。
 *
 * 类型用对象类型别名而不是接口，并且文字值不直接用 `@notnotype/nb-ui/text` 的 `Text`：接口没有索引签名，内核的
 * `JsonValue` 不收它，返回值会编译不过。结构上 `Text` 可以直接传进来。
 */

import {isLocaleMap, isTextRef} from "@notnotype/nb-ui/text";

/** `notice` 的文字：字面文字、目录里的键（`@notnotype/nb-ui/text` 的 `textRef`），或按语言给出的几份。 */
export type SlashNoticeText =
    | string
    | {readonly kind: "text"; readonly key: string; readonly ns?: string; readonly params?: {readonly [name: string]: string | number}}
    | {readonly [language: string]: string};

export type SlashEffect =
    | {readonly kind: "open-session"; readonly sessionId: string}
    | {readonly kind: "submit"; readonly text: string}
    | {readonly kind: "notice"; readonly text: SlashNoticeText};

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** `notice` 的文字读得出：非空字符串、文字引用或非空的语言映射。 */
function isNoticeText(value: unknown): value is SlashNoticeText {
    if (typeof value === "string") return value.length > 0;
    if (isTextRef(value)) return true;
    return isLocaleMap(value) && Object.keys(value).length > 0;
}

/** 值是不是上面三种效果之一（多余的字段不拦）。 */
export function isSlashEffect(value: unknown): value is SlashEffect {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const effect = value as {readonly kind?: unknown; readonly sessionId?: unknown; readonly text?: unknown};
    switch (effect.kind) {
        case "open-session":
            return nonEmpty(effect.sessionId);
        case "submit":
            return nonEmpty(effect.text);
        case "notice":
            return isNoticeText(effect.text);
        default:
            return false;
    }
}

/** 在输入框上方说明一句。文字为空字符串或空的语言映射时抛 `RangeError`。 */
export function slashNotice(text: SlashNoticeText): {readonly value: SlashEffect} {
    if (!isNoticeText(text)) throw new RangeError("slashNotice 的文字不能是空字符串或空的语言映射");
    return {value: {kind: "notice", text}};
}

/** 把一段文字作为一条新消息发出。文字为空字符串时抛 `RangeError`。 */
export function slashSubmit(text: string): {readonly value: SlashEffect} {
    if (!nonEmpty(text)) throw new RangeError("slashSubmit 的文字不能是空字符串");
    return {value: {kind: "submit", text}};
}

/** 打开某个会话。会话 id 为空字符串时抛 `RangeError`。 */
export function slashOpenSession(sessionId: string): {readonly value: SlashEffect} {
    if (!nonEmpty(sessionId)) throw new RangeError("slashOpenSession 的会话 id 不能是空字符串");
    return {value: {kind: "open-session", sessionId}};
}
