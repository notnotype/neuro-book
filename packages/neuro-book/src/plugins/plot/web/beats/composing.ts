/**
 * 输入法正在组字：这时的回车、Esc、Ctrl+回车是选字、撤拼音，不是保存或放弃。Chrome 组字中的按键 `isComposing` 为真；WebKit（macOS 上的桌面壳）
 * 在组字结束以后才发选字的那次回车，`isComposing` 已为假、`keyCode` 是 229。
 */
export const isComposing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;
