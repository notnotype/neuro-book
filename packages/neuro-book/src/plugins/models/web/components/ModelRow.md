---
标签: [state:local, state:inject, env:portal]
---

# ModelRow

服务商详情模型列表里的单行（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 6 到 8、22），固定高 36px，与外层表头共用 `--model-cols` 网格轨道：

- **启用开关**：nb-ui `Switch`（`size="sm"`、`data-model-switch`），拨动立即触发 `toggle`。缺上下文窗口时开关停用并提示原因。
- **名称与标签**：模型名（`--text-sm`）与等宽 id（`--text-xs`，与名称不同时展示；窄容器自动隐藏），悬停 `Tooltip` 展示完整 `id · 窗口 · 单价 · 能力`（`data-model-facts`）；后跟角色小标、“已改”（`data-model-edited`）、“手动添加”（`data-model-manual`）、“未在最新名单”（`data-model-unlisted`）、“服务商已不再提供”或“不能当对话模型用”。
- **缺上下文窗口**：行内按钮（`data-model-fill-window`，可访问名称“缺上下文窗口：模型名”），点了发 `edit`，打开编辑窗口并聚焦“上下文窗口”；补完后按钮摘掉，焦点由 `ProvidersPage` 落到本行开关。
- **测试状态**：“正在试”（`data-check-cancel`，点它取消）、“能用”（`data-check-ok`）、“用不了”（`data-check-failed`，点开 `Popover` 看归类原因、服务商原文、“再试一次”及鉴权失败时的“去换密钥”）、“结果未知”（`data-check-unknown`）。
- **能力、窗口、单价与操作**：复用的 [`CapabilityIcons`](CapabilityIcons.md)（看图与推理）、右对齐上下文窗口（`tabular-nums`）、右对齐单价（登录型订阅服务商写“订阅包含”，免费写“免费”，未知列中写“—”并在提示里写“单价未知”）、常驻可见的测一下与编辑图标按钮（静止态 0.68 透明度，悬停或聚焦为 1）。
- 停用被角色用着的模型时，行下方展开确认条（列出受影响角色），确认后才发 `toggle(false)`。

## 数据

```ts
defineProps<{
    model: ModelRow;              // 模型行（`providerModels` 读到的）
    check?: CheckState;           // 检测状态，缺省没有检测过
    roles?: readonly string[];    // 绑着它的角色名，缺省 []
    includedInPlan?: boolean;     // 所属服务商为登录型订阅账号时单价写“订阅包含”，缺省 false
    isLogin?: boolean;            // 所属服务商为登录型时鉴权失败改写登录失效与“去重新登录”，缺省 false
    disabled?: boolean;           // 只读时停用全部控件，缺省 false
}>();
defineEmits<{
    (e: "toggle", enabled: boolean): void;   // 停用被角色用着的模型时，行内确认之后才发
    (e: "check"): void;                      // 检测或“重新检测”
    (e: "cancel"): void;                     // 取消这个模型进行中的检测（点转圈）
    (e: "edit"): void;
    (e: "replace-key"): void;                // 鉴权失败详情里点“去换密钥”
}>();
```

根元素是 `<li>`，放在 `<ul>` 里；没有 slots 与 expose，attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：行内确认是否展开、失败详情是否打开。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：失败详情的 `Popover` 与提示传送到 `body`。
