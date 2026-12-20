// 单独一个文件：合同模块（随插件 SDK 分发）只要这张码表，不该连带 `layers.ts` 的层合成实现（src/sdk/surface.test.ts）。

/** 设置文件不合格的原因（configuration.md 输出 5）：JSON 语法错误、最外层不是对象、同一对象里键重复。文字由界面按码取。 */
export const LAYER_TEXT_PROBLEMS = [
    "invalid-symbol",
    "invalid-number",
    "key-expected",
    "value-expected",
    "colon-expected",
    "comma-expected",
    "close-brace-expected",
    "close-bracket-expected",
    "trailing-content",
    "invalid-comment",
    "unterminated-comment",
    "unterminated-string",
    "unterminated-number",
    "invalid-unicode",
    "invalid-escape",
    "invalid-character",
    "not-object",
    "duplicate-key",
] as const;
