---
标签: [state:local, state:inject]
别名: ["改动文件", "diff 卡片", "File Changes"]
---

# AgentFileChanges

一轮里改动过的文件，每个文件一枚胶囊：diff 图标、文件名、增删行数。由 [`AgentTurnFoot`](AgentTurnFoot.md) 放在气泡外面：只改了一个时直接画在轮末那一行，几个时画在展开的列表里。点击请求打开该文件的 diff。

胶囊高 22px，浅底细边、没有阴影，放不下时省略文件名。

## 布局

- 文件胶囊：只写文件名，完整路径在悬停提示里；同一轮里有同名文件时改写成“上级目录/文件名”以便区分。增删行数跟在文件名后面；一侧为 0 而另一侧有改动时，0 那一侧不显示；增删未知时不显示数字。
- 文件多于 `limit` 时只显示前 `limit` 个，末尾一枚“+N”标签，点开后显示全部并变为“收起”。
- 根节点是行内伸缩容器，宽度随内容，几枚放不下时换行。

## 数据

```ts
type AgentFileChangesProps = {
    /** 改动过的文件，必填，按显示顺序；added、removed 为 null 表示未知。 */
    files: Array<{path: string; added: number | null; removed: number | null}>;
    /** 收起时最多显示的文件数；默认 5。 */
    limit?: number;
};

type AgentFileChangesEmits = {
    /** 点击某个文件时发出，携带路径。 */
    (e: "open", path: string): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。

## 隐藏通道理由

`state:local`：是否展开了超出 `limit` 的文件。纯界面状态，重新挂载时回到收起。
