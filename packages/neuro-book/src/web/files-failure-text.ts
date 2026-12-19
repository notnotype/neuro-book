/**
 * 文件客户端的失败码到给用户的一句（docs/specs/ui/i18n.md 输出 13）：编辑器与资源管理器共用，键在 `nbook.files` 的目录里。写成接在
 * “……没有完成：”后面的短句。原文（`FilesFailure.detail`）不进这里，交给“详情”。
 *
 * 放在 `web/`：两个插件都要用，而跨插件只能导入对方的 `shared/contracts.ts`，那里又引不到宿主的路由码文案。
 */

import type {Text} from "@notnotype/nb-ui/text";

import type {FilesFailureCode} from "nbook/plugins/files/shared/contracts";
import type zhCN from "nbook/plugins/files/locales/zh-CN.json";
import {pluginText} from "nbook/shared/plugin-text";

import {codeText, isRemoteFailureCode, remoteFailureText} from "./failure-text";

const filesText = pluginText<typeof zhCN>("nbook.files");

const KEYS = {
    "invalid-address": "failures.invalid-address",
    "unknown-scheme": "failures.unknown-scheme",
    "root-gone": "failures.root-gone",
    "outside-root": "failures.outside-root",
    "protected-path": "failures.protected-path",
    "permission-denied": "failures.permission-denied",
    "not-found": "failures.not-found",
    "not-a-file": "failures.not-a-file",
    "not-a-directory": "failures.not-a-directory",
    "not-text": "failures.not-text",
    "too-large": "failures.too-large",
    "conflict": "failures.conflict",
    "into-itself": "failures.into-itself",
    "source-changed": "failures.source-changed",
    "unsupported": "failures.unsupported",
    "invalid-order": "failures.invalid-order",
    "busy": "failures.busy",
    "io-failed": "failures.io-failed",
} as const satisfies Readonly<Record<FilesFailureCode, `failures.${FilesFailureCode}`>>;

/** 文件服务的业务码取自己的文字，路由码取宿主的，都不认识时是宿主的中性文案。 */
export function filesFailureText(code: string): Text {
    return isRemoteFailureCode(code) ? remoteFailureText(code) : codeText(filesText, KEYS, code);
}
