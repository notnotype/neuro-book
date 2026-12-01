---
标签: [state:local, state:inject]
别名: ["添加数值", "Panel Add"]
---

# PanelAdd

数值分页的“添加数值”（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 14）：值卡下面的按钮与它打开的浮层。只收属性、发事件；`PanelDataView` 把预设、去掉过的项与能当上限的字段交进来，把事件翻成 `context.fieldAdd`、`fieldRestore`。

## 布局与交互

- 按钮“添加数值”（`data-add-number`），点了在下面开浮层（nb-ui `Popover`，同人物的“添加一项资料”）。
- 浮层上半是菜单：预设里这个条目还没有的各项（`data-preset`），成对的写成一项、右边淡字“含上限”，带单位的右边写单位；去掉过的各项写“恢复‘某某’”（`data-restore`）。点了发 `add-preset(id)`、`restore(id)`，在途时（`adding`）各项不可用。
- 带单位的预设（金钱）点了不发事件：把名字与单位填进下面一栏，焦点给单位，作者改了单位再加。
- 下半是自己写的一栏（`data-own-number`）：名字（`data-own-name`）、单位（`data-own-unit`）、上限（`data-own-max`，nb-ui `Select`：没有上限、新加上限、这个模块里已有的精确档数各项）。名字空着时“添加”不可用；按“添加”或在名字里回车发 `add-own({label, unit, cap})`。
- 被拒时原因（`error`）写在这一栏下面（`role="alert"`），填的不清掉；加上了以后宿主关上浮层，这一栏清空。
- 写不了时（`editReason` 非空）按钮不可用、悬停写原因。

## 数据

```ts
type PanelAddProps = {
    presets: readonly PanelPresetItem[];
    removed?: readonly {readonly id: string; readonly label: string}[];
    /** 上限能选的已有字段。 */
    caps?: readonly {readonly id: string; readonly label: string}[];
    open?: boolean;
    adding?: boolean;
    error?: string;
    editReason?: string;
};

type PanelAddEmits = {
    (event: "update:open", open: boolean): void;
    (event: "add-preset", id: string): void;
    (event: "restore", id: string): void;
    (event: "add-own", input: {label: string; unit: string; cap: OwnCap}): void;
};
```

## 状态

- 浮层开合同 nb-ui `Popover`（入退场由它定）；预设加上以后那一项从菜单里消失，不做过渡（菜单随即关上）。
- 原因出现与消失淡入淡出（`nb-ui-switch`）。

## 隐藏通道理由

- `state:local`：自己写的一栏填到一半的名字、单位与上限（随组件，关上浮层时清空）。
- `state:inject`：canon 的翻译端口。
