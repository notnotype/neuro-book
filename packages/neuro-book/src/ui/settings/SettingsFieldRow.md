---
标签: [state:local, state:inject]
别名: ["设置字段行", "Settings Field Row"]
---

# SettingsFieldRow

插件自己画的设置页里的一项设置：[`SettingsRow`](SettingsRow.md) 加控件与写入。页面只说“这里放哪一项”，标题、改过的圆点、“还原”、所有作品共用这些照 `SettingsRow` 的规则，写入落在窗口当前的范围。

## 布局

排法由 `variant` 与 `wide` 决定，都同 `SettingsRow`。不给默认插槽时控件由 nb-form 按声明选（`settingForm`），宽度档位与设置窗口的通用列表一致：数字框至少 120px、下拉 220px、单行输入 200 到 320px（按外层 `SettingsGroup` 卡片的宽度收窄）。给了默认插槽时控件由页面画，宽度也由页面定。

## 交互

- 改值：写当前范围那一层（`settings.update(setting, value, {layer})`）；结算之前控件显示这次的值，没写成时回到实际值，经 `context.reportWriteFailure` 让窗口发通知。连着改几次时，先发的那次结算不会把后一次的值盖掉。
- “还原”没写成时同样由窗口发通知。
- 换范围时丢掉在途的值。
- 字段的警告与状态（选项拿不到之类）收在标题后面的图标里。
- 给了 `inactive` 时控件停用，原因也收在那个图标里；存着的值不动。

只用于单个值。列表、对象这类要先凑成合格的值再写的结构字段仍由设置窗口的通用列表画。

## 数据

```ts
type Props<T> = {
    /** 设置窗口给页面的 `context`，用到范围、书名、选项源与失败通知。 */
    context: Pick<SettingsPageContext, "layer" | "projectTitle" | "options" | "reportWriteFailure">;
    /** 配置服务，页面传自己插件的。 */
    settings: SettingsService;
    setting: SettingDefinition<T>;
    /** 同 `SettingsRow`；缺省 `row`。 */
    variant?: "row" | "heading" | "cell";
    /** 宽排法；缺省按声明选出的控件定，页面自己画控件时缺省不宽。 */
    wide?: boolean;
    /** 这一项此刻不起作用的原因（例如它跟着的总开关关着）；缺省 null。 */
    inactive?: string | null;
};

type Slots<T> = {
    /** 页面自己画的控件。`write` 写当前范围那一层，交回写成了没有（没写成时已经通知过），其余参数同 `SettingsRow` 的默认插槽。 */
    default?(props: {value: T; disabled: boolean; id: string; label: string; labelId: string; describedby: string | undefined; write: (value: T) => Promise<boolean>}): unknown;
    /** 行下信息、标题右端的另一个控件，转给 `SettingsRow`。 */
    below?(props: {value: unknown}): unknown;
    aside?(): unknown;
};
```

没有 emits 与 expose；attrs 落在 `SettingsRow` 的根上。

## 隐藏通道理由

- `state:local`：在途的值与字段交出的警告，只活到这次写入结算。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口翻标题与失败原因，同 `SettingsRow`。
