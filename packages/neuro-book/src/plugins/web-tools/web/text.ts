/**
 * `nbook.web` 的消息目录与组件里取文字的函数（docs/specs/ui/i18n.md 的“目录与键”）。目录随前端构建：`web/plugins.ts` 的
 * `builtinPluginCatalogs` 登记它，窗口挂载界面前登记进翻译引擎，命名空间是插件 id；文字引用的构造函数在 `shared/text.ts`。
 */

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import type {TextResolver} from "nbook/shared/localized-text";
import {remoteFailureText} from "nbook/web/failure-text";

import type {WebFailureCode} from "../shared/contracts";
import {webText, WEB_TEXT_NAMESPACE} from "../shared/text";
import type {WebFailure} from "./search-store";
import {detailText} from "./search-store";

export const webCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export type WebText = BoundText<typeof zhCN>;

/** 组件里取文字：`const text = useWebText();` 然后 `text("key.label")`。 */
export const useWebText = (): WebText => usePluginText<typeof zhCN>(WEB_TEXT_NAMESPACE);

const FAILURE_KEYS = {
    "no-key": "failure.no-key",
    "credentials-unavailable": "failure.credentials-unavailable",
    "invalid-value": "failure.invalid-value",
    "invalid-request": "failure.invalid-request",
    "auth": "failure.auth",
    "quota": "failure.quota",
    "rate-limited": "failure.rate-limited",
    "rejected": "failure.rejected",
    "not-found": "failure.not-found",
    "unreachable": "failure.unreachable",
    "timeout": "failure.timeout",
    "too-large": "failure.too-large",
    "bad-response": "failure.bad-response",
    "failed": "failure.failed",
    "unavailable": "failure.unavailable",
    "unknown-outcome": "failure.unknown-outcome",
} as const satisfies Readonly<Record<WebFailureCode | "invalid-value" | "unavailable" | "unknown-outcome", `failure.${string}`>>;

/** 失败码（远程调用的，或检测结果里的）写成原因，`provider` 是服务名（服务那一侧的失败带它）；其余路由码与不认识的码用宿主的文案。 */
export function failureReason(text: TextResolver, failure: WebFailure, provider: string): string {
    const {code} = failure;
    return text.t(Object.hasOwn(FAILURE_KEYS, code) ? webText(FAILURE_KEYS[code as keyof typeof FAILURE_KEYS], {provider}) : remoteFailureText(code));
}

/** `reportWriteFailure` 的 `detail`：有服务端说明才带。 */
export function failureDetail(failure: WebFailure): {readonly detail?: string} {
    const detail = detailText(failure.detail);
    return detail === "" ? {} : {detail};
}
