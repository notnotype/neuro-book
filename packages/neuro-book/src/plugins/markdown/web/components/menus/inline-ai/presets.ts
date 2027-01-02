/**
 * 改写的预设（docs/specs/workbench/inline-ai.md 输出 4）：只有内置这几条，改写框的“预设”清单与选区菜单“改写”的小箭头用同一份。
 * 名字与填进输入框的那句话在语言包的 `ai.preset.<id>` 里。
 */

export const INLINE_PRESETS = [
    {id: "expand", icon: "i-lucide-unfold-vertical"},
    {id: "shorter", icon: "i-lucide-fold-vertical"},
    {id: "plain", icon: "i-lucide-eraser"},
    {id: "colder", icon: "i-lucide-thermometer-snowflake"},
    {id: "tone", icon: "i-lucide-audio-lines"},
] as const;

export type InlinePresetId = (typeof INLINE_PRESETS)[number]["id"];

export const isInlinePreset = (id: string): id is InlinePresetId => INLINE_PRESETS.some((preset) => preset.id === id);
