/**
 * 改写的预设（docs/specs/workbench/inline-ai.md 输出 4）：只有内置这几条，改写框的“预设”清单与选区菜单“改写”的小箭头用同一份。
 * 名字与交给模型的那句话在语言包的 `ai.preset.<id>` 里。
 */

export const INLINE_PRESETS = [
    {id: "expand", completes: false},
    {id: "shorter", completes: false},
    {id: "plain", completes: false},
    {id: "colder", completes: false},
    /** 话没说完：填进输入框，作者补上语气再生成。 */
    {id: "tone", completes: true},
] as const;

export type InlinePresetId = (typeof INLINE_PRESETS)[number]["id"];

export const isInlinePreset = (id: string): id is InlinePresetId => INLINE_PRESETS.some((preset) => preset.id === id);
