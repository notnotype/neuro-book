/** 设置文件不合格的原因到文字（docs/specs/settings/settings-window.md 输出 13、23）：标题区的警告与设置文件视图共用。 */

import type {LayerTextProblem} from "../shared/layers";
import {settingsText} from "../shared/text";
import type {SettingsTextKey} from "../shared/text";

const KEYS = {
    "invalid-symbol": "fileErrors.invalid-symbol",
    "invalid-number": "fileErrors.invalid-number",
    "key-expected": "fileErrors.key-expected",
    "value-expected": "fileErrors.value-expected",
    "colon-expected": "fileErrors.colon-expected",
    "comma-expected": "fileErrors.comma-expected",
    "close-brace-expected": "fileErrors.close-brace-expected",
    "close-bracket-expected": "fileErrors.close-bracket-expected",
    "trailing-content": "fileErrors.trailing-content",
    "invalid-comment": "fileErrors.invalid-comment",
    "unterminated-comment": "fileErrors.unterminated-comment",
    "unterminated-string": "fileErrors.unterminated-string",
    "unterminated-number": "fileErrors.unterminated-number",
    "invalid-unicode": "fileErrors.invalid-unicode",
    "invalid-escape": "fileErrors.invalid-escape",
    "invalid-character": "fileErrors.invalid-character",
    "not-object": "fileErrors.not-object",
    "duplicate-key": "fileErrors.duplicate-key",
} as const satisfies Readonly<Record<LayerTextProblem["code"], SettingsTextKey>>;

export function layerTextProblemText(problem: LayerTextProblem) {
    return settingsText(KEYS[problem.code], {key: problem.key ?? ""});
}
