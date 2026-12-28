---
标签: [state:local, state:inject, env:portal]
---

# ModelsFilterPopover

模型工具条里的单枚“筛选”按钮与弹层（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 6）：把粗品牌单选、状态与能力多选（仅已启用 / 能看图 / 支持推理 / 待补窗口）和带 `InfoTip` 说明的“服务商新出的模型自动加入”开关收进一个 nb-ui `Popover`，有筛选生效时在按钮上标出计数，由父组件在工具条下方画出可移除的已选芯片条。

## 数据

```ts
defineProps<{
    filters: ModelFilters;
    brands: readonly ModelBrand[];        // 当前模型集里实际出现的粗品牌
    showBrands: boolean;                  // 模型超过 12 个且有多个品牌时显示系列区
    followSource: boolean;
    disabled?: boolean;
}>();
defineEmits<{
    (e: "update:filters", value: ModelFilters): void;
    (e: "update:follow-source", value: boolean): void;
    (e: "reset"): void;
}>();
```

钩子：`data-models-filter`、`data-models-filter-panel`、`data-filter-brand`、`data-filter-flag`、`data-follow-source`、`data-filter-reset`。

## 隐藏通道理由

- `state:local`：弹层开关态。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：`Popover` 传送到 `body`。
