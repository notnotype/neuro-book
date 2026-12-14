---
标签: [state:local, state:inject, env:portal]
---

# ModelRow

服务商详情模型列表里的一行（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 6 到 8）：启用开关、名称（与 id 不同时 id 淡色跟在后面）、绑着它的角色小标、能力图标、淡色的上下文窗口与单价（未知写“单价未知”，输入输出都是 0 写“免费”）、检测状态、检测与编辑两个按钮。有效上下文窗口不明的模型开关停用（悬停说明），行里写“缺上下文窗口”，它是个按钮（`data-model-fill-window`，可访问名称“缺上下文窗口：模型名”）：点了发 `edit`，编辑对话框打开后焦点在窗口字段，只读时停用（外观是 nb-ui 的 `Button`：`xs`、`accent`、带警示图标，高度 24px，看得出能点；补上窗口保存后这一行不再缺窗口、按钮被摘掉，焦点由 `ProvidersPage` 放到这一行的启用开关）；目录里没有了的写“目录里没有了”。改过来源值的标“已改”（`data-model-edited`），手加的标“手动添加”（`data-model-manual`）；服务商的列表里没有、但用户配置过的标“列表里没有”（`data-model-unlisted`），照常可用。停用被角色用着的模型时，行下出现一条确认（列出这些角色），确认后才发 `toggle(false)`。检测中是一个转圈按钮，点它取消这个模型的检测；通过的图标悬停写检测时间；检测失败的红色图标点开看归类后的原因、服务商原文与“重新检测”，重新检测后焦点到转圈按钮上；检测发出后被取消的（结果未知，请求可能已经到了服务商）是灰色问号，悬停写原因（`data-check-unknown`）。页面窄于约 480px 时窗口与单价两格让位给名称。

## 数据

```ts
defineProps<{
    model: ModelRow;              // 模型行（`providerModels` 读到的）
    check?: CheckState;           // 检测状态，缺省没有检测过
    roles?: readonly string[];    // 绑着它的角色名，缺省 []
    disabled?: boolean;           // 只读时停用全部控件，缺省 false
}>();
defineEmits<{
    (e: "toggle", enabled: boolean): void;   // 停用被角色用着的模型时，行内确认之后才发
    (e: "check"): void;                      // 检测或“重新检测”
    (e: "cancel"): void;                     // 取消这个模型进行中的检测（点转圈）
    (e: "edit"): void;
}>();
```

根元素是 `<li>`，放在 `<ul>` 里；没有 slots 与 expose，attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：行内确认是否展开、失败详情是否打开。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：失败详情的 `Popover` 与提示传送到 `body`。
