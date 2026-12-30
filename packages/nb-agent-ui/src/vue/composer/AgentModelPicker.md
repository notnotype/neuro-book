---
标签: [env:portal, state:inject]
别名: ["模型选择", "思考档位", "Model Picker"]
---

# AgentModelPicker

输入框工具栏里的一个下拉：选模型，也选思考档位。两样合在一个触发器上，窄屏的工具栏不至于放不下；触发器写出当前模型名和档位，例如“Claude Sonnet ｜ 星标 低”。它是受控零件，选中后只发出事件，由输入框转成 `model.set`、`thinking.set`。

## 布局与交互

- 触发器：一行文字，次要色的模型名（过长截断）、一道细线、[`AgentThinkingMark`](AgentThinkingMark.md) 加星色的档名与向下的箭头，高度与工具栏的图标按钮一致。没有选着的模型时显示“未选择模型”，停用着的写“模型不可用”（那时没有清单，用户可能选过）。给了 `faultTone`（`"warning"` 或 `"danger"`）时触发器左侧出现 `6px` 语义状态圆点（`data-model-picker-fault-dot`）与极轻淡染描边（`data-fault-tone`），故障解除后归回原态。
- 菜单：先列模型，单选，带勾；模型有组名（例如服务商）时组名写在右侧，同名模型分得清；用不了的模型灰掉、不能选，悬停看原因（例如密钥没有设置）。`showImageSupport` 为真（默认）时不支持图片的模型右侧有一个划掉的图片图标，悬停说明“不支持图片”。分隔线下是一项“思考 · 低”，悬停或点击在旁边展开档位子菜单，单选。没有档位时没有这一项。
- `canManage` 为真时最后一项是“管理模型…”，点了发出 `manage`。
- 选中当前项也会发出事件，是否忽略由调用方决定。
- 档位的显示名沿用旧输入框：`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` 依次为“关闭”“极低”“低”“中”“高”“极高”“Max”；其他取值原样显示。
- `disabled` 时触发器不可点；给了 `disabledReason` 时悬停写它。

文字选择：触发器是原生按钮，自己写了不可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
interface AgentModelPickerProps {
    /** 必填。 */
    models: ReadonlyArray<{key: string; label: string; supportsImages: boolean; group?: string; unavailable?: string}>;
    /** 必填，受控。 */
    modelKey: string | null;
    /** 必填；为空数组时不显示档位一组。 */
    thinkingLevels: readonly string[];
    /** 必填，受控。 */
    thinking: string | null;
    /** 默认 false。 */
    disabled?: boolean;
    /** 停用的原因，写在悬停提示里；默认 null。 */
    disabledReason?: string | null;
    /** 默认 true；为 false 时不标“不支持图片”（宿主收不了附件时）。 */
    showImageSupport?: boolean;
    /** 默认 false；为 true 时末尾有“管理模型…”。 */
    canManage?: boolean;
    /** 当前会话存在模型故障时的语调提示；默认 null。 */
    faultTone?: "warning" | "danger" | null;
}

interface AgentModelPickerEmits {
    (e: "select-model", modelKey: string): void;
    (e: "select-thinking", level: string): void;
    /** 点了“管理模型…”。 */
    (e: "manage"): void;
}
```

没有插槽与 expose。未声明的 attribute 落到触发器上。

## 隐藏通道理由

- `env:portal`：菜单使用 nb-ui `Dropdown`，浮层渲染到 `body`，不被输入框所在的滚动容器裁剪。
