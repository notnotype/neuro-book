/**
 * 失败码到文字的对照（docs/specs/runtime/projects.md 输出 10、docs/specs/workbench/bookshelf.md 的“失败与恢复”）：
 * 服务端只给码和说明原文，说明原文只进诊断与“详情”，界面上的原因按码从目录里取。表按码查键，查不到就是不认识的码，用宿主的中性文案；
 * 不拼 `errors.${code}` 去碰运气。
 */

import type {Text} from "@notnotype/nb-ui/text";

import type {ProjectMetadataField, ProjectRegisterFailure} from "nbook/shared/projects";
import type {TextResolver} from "nbook/shared/localized-text";

import {codeText, remoteFailureText, unknownResultText} from "nbook/web/failure-text";

import {PROJECT_DESCRIPTION_MAX_LENGTH, PROJECT_TITLE_MAX_LENGTH} from "../shared/contracts";
import {projectsText} from "../shared/text";
import type {ProjectsTextKey} from "../shared/text";

/** 登记类失败（`register-failed` 的 `reason`、`invalid-parent` 的 `reason`）的原因。 */
export const REGISTER_FAILURE_KEYS = {
    "invalid-path": "registerFailures.invalid-path",
    "not-directory": "registerFailures.not-directory",
    "not-accessible": "registerFailures.not-accessible",
    "inside-state-root": "registerFailures.inside-state-root",
    "identity-invalid": "registerFailures.identity-invalid",
    "identity-conflict": "registerFailures.identity-conflict",
    "registry-invalid": "registerFailures.registry-invalid",
    "write-failed": "registerFailures.write-failed",
} as const satisfies Readonly<Record<ProjectRegisterFailure, ProjectsTextKey>>;

/** 登记失败后重新打开选择时的标题：原因写进整句，按失败码取一句。 */
const RETRY_TITLE_KEYS = {
    "invalid-path": "open.retryTitle.invalid-path",
    "not-directory": "open.retryTitle.not-directory",
    "not-accessible": "open.retryTitle.not-accessible",
    "inside-state-root": "open.retryTitle.inside-state-root",
    "identity-invalid": "open.retryTitle.identity-invalid",
    "identity-conflict": "open.retryTitle.identity-conflict",
    "registry-invalid": "open.retryTitle.registry-invalid",
    "write-failed": "open.retryTitle.write-failed",
} as const satisfies Readonly<Record<ProjectRegisterFailure, ProjectsTextKey>>;

/**
 * 封面路由（`backend/cover-routes.ts`，HTTP）自己的失败码；`network` 是页面没连上。`network` 之外的码路由按字符串给，漏了只会落到
 * 未知码文案。
 */
export const COVER_FAILURE_KEYS = {
    "no-cover": "errors.no-cover",
    "too-large": "errors.too-large",
    "unsupported-type": "errors.unsupported-type",
    "invalid-upload": "errors.invalid-upload",
    network: "errors.network",
} as const satisfies Readonly<Record<string, ProjectsTextKey>>;

/** 作品远程服务自己的业务失败码。新建作品的几种另有整句（`shelf-page.ts` 的 `create`），不在这里。 */
export const BUSINESS_FAILURE_KEYS = {
    "unknown-project": "errors.unknown-project",
    "read-only": "errors.read-only",
    "identity-invalid": "errors.identity-invalid",
    "identity-conflict": "errors.identity-conflict",
    "registry-invalid": "errors.registry-invalid",
    "write-failed": "errors.write-failed",
    "invalid-parent": "errors.invalid-parent",
} as const satisfies Readonly<Record<string, ProjectsTextKey>>;

/** 作品信息的字段名，给失败码 `invalid-metadata` 的提示用。 */
const FIELD_KEYS = {
    title: "shelf.fields.title",
    description: "shelf.fields.description",
    color: "shelf.fields.color",
    cover: "shelf.fields.cover",
} as const satisfies Readonly<Record<ProjectMetadataField, ProjectsTextKey>>;

/** 登记类失败的原因；不认识的失败码（服务端比页面新）用宿主的未知码文案。 */
export function registerFailureReason(text: TextResolver, code: string): string {
    return text.t(codeText(projectsText, REGISTER_FAILURE_KEYS, code));
}

/** 登记失败后重新打开选择时的标题；不认识的失败码用宿主的文案。随语言切换更新，所以交出引用而不是字符串。 */
export function retryTitle(code: string): Text {
    return codeText(projectsText, RETRY_TITLE_KEYS, code);
}

/**
 * 业务失败码与路由失败码的原因：业务码查本插件的表，路由码与不认识的码用宿主的文案。服务端说明不拼进来，经 `failureDetail`
 * 进通知的“详情”；原位显示的地方没有“详情”，由调用方记诊断。
 */
export function failureReason(text: TextResolver, code: string): string {
    if (Object.hasOwn(BUSINESS_FAILURE_KEYS, code)) return text.t(projectsText(BUSINESS_FAILURE_KEYS[code as keyof typeof BUSINESS_FAILURE_KEYS]));
    if (Object.hasOwn(COVER_FAILURE_KEYS, code)) return text.t(projectsText(COVER_FAILURE_KEYS[code as keyof typeof COVER_FAILURE_KEYS]));
    return text.t(remoteFailureText(code));
}

/** 远程失败带的服务端说明（`detail` 或 `detail.detail`）；没有时为 undefined。 */
export function failureDetail(detail: unknown): string | undefined {
    const said = typeof detail === "object" && detail !== null && "detail" in detail ? detail.detail : detail;
    return typeof said === "string" && said !== "" ? said : undefined;
}

/** 字段名；不认识的字段照原样显示。 */
export function fieldName(text: TextResolver, field: string): string {
    return Object.hasOwn(FIELD_KEYS, field) ? text.t(projectsText(FIELD_KEYS[field as ProjectMetadataField])) : field;
}

/** 作品信息的字段为什么不合规（`invalid-metadata`）：每个字段只有一条规则，按字段取。 */
export function metadataRule(text: TextResolver, field: string): string {
    switch (field) {
        case "title": return text.t(projectsText("metadataRules.title", {max: PROJECT_TITLE_MAX_LENGTH}));
        case "description": return text.t(projectsText("metadataRules.description", {max: PROJECT_DESCRIPTION_MAX_LENGTH}));
        case "color": return text.t(projectsText("metadataRules.color"));
        case "cover": return text.t(projectsText("metadataRules.cover"));
        default: return text.t(unknownResultText("invalid-metadata"));
    }
}
