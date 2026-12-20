/**
 * 配置写入失败码的文字（docs/specs/settings/settings-window.md 输出 14）：闭合的“码 → `nbook.settings` 目录里的键”。放在
 * `shared/` 是因为设置页（`ui/settings/`）与切换命令（`plugins/settings/shared/contracts.ts`）都要用，两处互相引不到。
 * 键都在源语言目录里由 `plugins/settings/locales.test.ts` 核对。
 */

import {textRef} from "@notnotype/nb-ui/text";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {SettingsFailure} from "./settings";

const KEYS = {
    "layer-invalid": "writeFailure.layer-invalid",
    "write-failed": "writeFailure.write-failed",
    "unavailable": "writeFailure.unavailable",
    "invalid-value": "writeFailure.invalid-value",
    "unknown-outcome": "writeFailure.unknown-outcome",
    "conflict": "writeFailure.conflict",
    "denied": "writeFailure.denied",
    "undeclared": "writeFailure.undeclared",
    "layer-not-allowed": "writeFailure.layer-not-allowed",
    "no-project": "writeFailure.no-project",
    "read-failed": "writeFailure.read-failed",
    "invalid-text": "writeFailure.invalid-text",
} as const satisfies Readonly<Record<SettingsFailure, `writeFailure.${SettingsFailure}`>>;

/** 写入失败的原因。码来自比页面新的服务端时不在表里，用宿主的未知码文案（docs/specs/ui/i18n.md 输出 13）。 */
export function settingsFailureRef(code: SettingsFailure): TextRef {
    return Object.hasOwn(KEYS, code) ? textRef(KEYS[code], undefined, "nbook.settings") : textRef("unknownResult", {code}, "nbook.host");
}
