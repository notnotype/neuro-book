/**
 * 失败怎么显示（docs/specs/ui/i18n.md 输出 13）：**按码取自己目录里的句子，原文只进“详情”**。三件事：
 *
 * 1. 出错的地方（`focus-store.ts`）只记码与原文，不拼句子。句子在显示时才取，失败还在时切换界面语言，它跟着换。
 * 2. 码到目录键写成一张表，不从码拼键（`errors.${code}`）：拼出来的键在目录里有没有，编译器查不出来。
 * 3. 表里没有的码也会来：服务端可能比窗口新，路由层还有别的失败码。这时说一句中性的话并附上码，不说“失败”，也不说“没有保存”，
 *    因为并不知道发生了什么。
 *
 * 原文（`detail`）是写给开发者的，语言由写它的那一方决定，所以不拼进句子：面板把它放在“详情”里，命令结果放在 `detail` 里，
 * 命令面板弹出的通知同样只在“详情”里显示它。
 */

import type {CatalogKey, TextRef} from "@notnotype/nb-plugin-sdk/text";

import {text} from "../shared/contracts";

/** 一次失败：稳定的码，以及给开发者看的原文（没有为 null）。 */
export interface FocusProblem {
    readonly code: string;
    readonly detail: string | null;
}

const PROBLEM_KEYS: Readonly<Record<string, CatalogKey<typeof import("../locales/zh-CN.json")>>> = {
    // 合同里声明的业务码。`already-running`、`not-running` 不在这里：store 重取一次状态，不算出错。
    "storage-failed": "errors.storage-failed",
    // 路由层的码，只写用户能据此做点什么的。写请求的 `unknown-outcome` 尤其要单独写：请求可能已经生效，不能说成“没有开始”。
    unavailable: "errors.unavailable",
    "unknown-outcome": "errors.unknown-outcome",
    // 本地的码：订阅结束了。
    "sync-ended": "errors.sync-ended",
};

export function problemText(code: string): TextRef {
    // `Object.hasOwn`：码是外面来的字符串，直接取下标时 `toString` 这样的码会取到对象原型上的东西。
    return Object.hasOwn(PROBLEM_KEYS, code) ? text(PROBLEM_KEYS[code]!) : text("problem.other", {code});
}

/** 远程失败的 `detail` 可能是一段说明，也可能是合同声明的结构：都收成一段文字。 */
export function detailText(detail: unknown): string | null {
    if (detail === undefined || detail === null) return null;
    return typeof detail === "string" ? detail : JSON.stringify(detail);
}
