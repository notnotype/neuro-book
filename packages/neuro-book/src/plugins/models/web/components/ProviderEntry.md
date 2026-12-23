---
标签: [state:inject]
别名: ["服务商一行", "Provider Entry"]
---

# ProviderEntry

“服务商与模型”页里的一家（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 1）：公用的 [`SettingsDisclosureRow`](../../../../ui/settings/SettingsDisclosureRow.md) 上写图标、名字、几个模型在用与行尾的状态；点它展开或收起，详情（插槽）在这一行下面就地出现。同时只展开一家，由 `ProvidersPage` 记着。

行尾的状态只说有依据的话：没有密钥、环境变量没有值、有模型检测失败；检测通过过或刚从这家拉到过模型列表时写“连得上”；都没有时不写。用 ChatGPT 登录的服务商（输出 23）：没登录与登录中写“还没有登录”（提醒色），登录失效、额度用完写原因（错误色）。

## 数据

```ts
withDefaults(defineProps<{
    provider: SnapshotProvider;
    open: boolean;
    checks?: ReadonlyMap<string, CheckState>;   // 键是 `<服务商>/<模型>`
}>(), {checks: () => new Map()});
defineEmits<{(e: "toggle"): void}>();
defineSlots<{default(): unknown}>();            // 展开后的详情；收起后不渲染
```

根元素带 `data-provider-item`（服务商 id），按钮带 `data-provider-toggle`；状态的定位点见公用件。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
