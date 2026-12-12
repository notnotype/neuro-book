/**
 * SegmentedControl 的 `option-prefix` 场景用的被测组件：包一层，把前缀画成各主题纸面色的圆点。
 *
 * 前缀内容要随选项变（每项一种色）。`slotPresets` 现在会把插槽参数 `{option, selected}` 交给预设，这个包装可以改成直接
 * 在预设里画；暂时留着，插槽开关走 `slotPresets`（场景的 `slots` 层打开时这里收到同名插槽），内容由这里按参数现画。
 */

import {SegmentedControl} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption} from "@notnotype/nb-ui/components";
import {defineComponent, h} from "vue";

/** 阅读主题三选一的纸面色：浅、深、跟随系统（一半一半）。 */
const THEME_SWATCH: Record<string, string> = {
    light: "#f7f3ea",
    dark: "#1d1f24",
    system: "linear-gradient(90deg, #f7f3ea 50%, #1d1f24 50%)",
};

export default defineComponent({
    name: "SegmentedControlSwatchSubject",
    setup(_, {attrs, slots}) {
        return () => h(SegmentedControl, attrs as never, slots["option-prefix"] === undefined
            ? {}
            : {
                "option-prefix": ({option, selected}: {option: SegmentedControlOption; selected: boolean}) => h("span", {
                    "data-lab-swatch": String(option.value),
                    "class": "h-3 w-3 shrink-0 rounded-full",
                    "style": {
                        background: THEME_SWATCH[String(option.value)] ?? "transparent",
                        boxShadow: `inset 0 0 0 1px ${selected ? "currentColor" : "color-mix(in srgb, currentColor 30%, transparent)"}`,
                    },
                    "aria-hidden": "true",
                }),
            });
    },
});
