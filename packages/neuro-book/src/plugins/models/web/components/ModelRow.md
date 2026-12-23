---
标签: [state:local, state:inject, env:portal]
---

# ModelRow

服务商详情模型列表里的一格（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 6 到 8），高 36px，宽度由外面的网格给（宽时两列、窄时一列）：

- **启用框与名称**：勾上就是启用，整段名字都能点，放不下时截断。悬停写模型 id、上下文窗口与单价（未知写“单价未知”，输入输出都是 0 写“免费”；`data-model-facts`）。
- **小标**：绑着它的角色；改过来源值的“已改”（`data-model-edited`）、手加的（`data-model-manual`）、服务商的列表里没有但用户配置过的（`data-model-unlisted`，照常可用）；目录里没有了的写“目录里没有了”。
- **缺上下文窗口**：启用框停用，出现一个按钮（`data-model-fill-window`，可访问名称“缺上下文窗口：模型名”，`xs`、`accent`、带警示图标）：点了发 `edit`，编辑窗口打开后焦点在窗口字段，只读时停用；补上之后按钮被摘掉，焦点由 `ProvidersPage` 放到这一格的启用框。
- **测试的状态**，图标加文字：“正在试”（`data-check-cancel`，点它停下这一个）、“能用”（`data-check-ok`，悬停写时间）、“用不了”（`data-check-failed`，点开看归类后的原因、服务商原文与再试一次，再试后焦点到“正在试”上）；发出后被取消的是灰色问号（`data-check-unknown`，请求可能已经到了服务商）。
- **测一下、编辑**两个图标按钮：指针在这一格上或焦点在这一格里时才显出来。
- 停用被角色用着的模型时，这一格下面出现一条确认（列出这些角色），确认后才发 `toggle(false)`。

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
