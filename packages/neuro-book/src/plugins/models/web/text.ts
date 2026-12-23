/**
 * `nbook.models` 的消息目录与组件里取文字的函数（docs/specs/ui/i18n.md 的“目录与键”）。目录随前端构建：`web/plugins.ts` 的
 * `builtinPluginCatalogs` 登记它，窗口挂载界面前登记进翻译引擎，命名空间是插件 id；文字引用的构造函数在 `shared/text.ts`。
 * 还有两页共用的几处措辞：失败原因、角色名、单价。
 */

import type {ModelRow, modelsSettingsSpec, SnapshotRole} from "@notnotype/nb-models/contract";

import type {PluginCatalogs} from "nbook/shared/convention-keys";
import {usePluginText} from "nbook/shared/use-plugin-text";
import type {BoundText} from "nbook/shared/use-plugin-text";
import type {TextResolver} from "nbook/shared/localized-text";
import {remoteFailureText} from "nbook/web/failure-text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {builtinRoleNameKey, modelsText, MODELS_TEXT_NAMESPACE} from "../shared/text";
import type {ModelsFailure} from "./models-store";
import {detailText} from "./models-store";

export const modelsCatalogs: PluginCatalogs = {source: "zh-CN", catalogs: {"zh-CN": zhCN, "en-US": enUS}};

export type ModelsText = BoundText<typeof zhCN>;

/** 组件里取文字：`const text = useModelsText();` 然后 `text("list.add")`。 */
export const useModelsText = (): ModelsText => usePluginText<typeof zhCN>(MODELS_TEXT_NAMESPACE);

type MethodErrors<Methods> = {[Name in keyof Methods]: Methods[Name] extends {readonly errors: infer Errors} ? Extract<keyof Errors, string> : never}[keyof Methods];
/** 设置页合同里各方法声明的业务失败码；`icon-rejected` 由图标那一行自己写。 */
type ModelsBusinessCode = Exclude<MethodErrors<(typeof modelsSettingsSpec)["methods"]>, "icon-rejected">;

/** 业务码之外的三个路由码，这里说得比宿主的文案具体；其余路由码与不认识的码用宿主的。 */
const FAILURE_KEYS = {
    "unknown-template": "failure.unknown-template",
    "template-unavailable": "failure.template-unavailable",
    "catalog-disabled": "failure.catalog-disabled",
    "invalid-value": "failure.invalid-value",
    "write-conflict": "failure.write-conflict",
    "settings-unavailable": "failure.settings-unavailable",
    "credentials-unavailable": "failure.credentials-unavailable",
    "partially-applied": "failure.partially-applied",
    "model-incomplete": "failure.model-incomplete",
    "unknown-provider": "failure.unknown-provider",
    "unknown-model": "failure.unknown-model",
    "unknown-role": "failure.unknown-role",
    "builtin-role": "failure.builtin-role",
    "no-credentials": "failure.no-credentials",
    "unavailable": "failure.unavailable",
    "unknown-outcome": "failure.unknown-outcome",
    "timeout": "failure.timeout",
    "revision-changed": "failure.revision-changed",
    "no-model": "failure.no-model",
    "connection-changed": "failure.connection-changed",
    "login-unavailable": "failure.login-unavailable",
} as const satisfies Readonly<Record<ModelsBusinessCode | "unavailable" | "unknown-outcome" | "timeout", `failure.${string}`>>;

/** 远程方法失败的原因，交给 `reportWriteFailure` 或原位显示；服务端的说明另经 `failureDetail` 进通知的“详情”。 */
export function failureReason(text: TextResolver, failure: ModelsFailure): string {
    const {code} = failure;
    // 服务端说的是哪里不合规（地址不是 http、同名），用户要照着改，所以跟在后面。
    const detail = code === "invalid-value" ? detailText(failure.detail) : "";
    if (detail !== "") return text.t(modelsText("failure.invalidValueAt", {detail}));
    return text.t(Object.hasOwn(FAILURE_KEYS, code) ? modelsText(FAILURE_KEYS[code as keyof typeof FAILURE_KEYS]) : remoteFailureText(code));
}

/** `reportWriteFailure` 的 `detail`：有服务端说明才带。 */
export function failureDetail(failure: ModelsFailure): {readonly detail?: string} {
    const detail = detailText(failure.detail);
    return detail === "" ? {} : {detail};
}

type Role = Pick<SnapshotRole, "id" | "builtin" | "name" | "description">;

const BUILTIN = new Set(Object.keys(zhCN.roles.builtin));

/** 内置角色的名字与说明按界面语言给；用户改过名字（设置里写了）时用设置里的。 */
export function roleName(text: ModelsText, role: Role): string {
    const key = builtinRoleNameKey(role);
    if (key === null || !BUILTIN.has(role.id)) return role.name === "" ? role.id : role.name;
    return text(key as "roles.builtin.main.name");
}

export function roleDescription(text: ModelsText, role: Role): string {
    if (role.description !== "" || !role.builtin || !BUILTIN.has(role.id)) return role.description;
    return text(`roles.builtin.${role.id}.description` as "roles.builtin.main.description");
}

/** 单价：`null` 未知、输入与输出都是 0 为免费（决定 7）。 */
export function priceText(text: ModelsText, price: ModelRow["price"]): string {
    if (price === null) return text("models.priceUnknown");
    if (price[0] === 0 && price[1] === 0) return text("models.free");
    return text("models.price", {input: formatPrice(price[0]), output: formatPrice(price[1])});
}

const formatPrice = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(value < 1 ? 3 : 2).replace(/0+$/u, ""));

/** 上下文窗口写成“128K”“1M”。 */
export function tokensText(value: number): string {
    if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
    if (value >= 1000) return `${trim(value / 1000)}K`;
    return String(value);
}

const trim = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/u, ""));
