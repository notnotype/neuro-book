---
标签: [state:local]
别名: ["名单的搜索框", "List search"]
---

# AgentListSearch

名单顶上的搜索凹槽：会话面板与 Bot 名单共用。没有边框、只比纸面深一点点，退在列表后面；聚焦时抬成一张纸，出一圈中性的细边，不用强调色。

## 布局与交互

高 32px，左边放大镜，右端是 `suffix` 插槽（清空、筛选）。`Esc`、方向键等按键原样经 `keydown` 交给调用方。

## 数据

```ts
type AgentListSearchProps = {
    modelValue: string;
    placeholder: string;
    /** 读屏名。 */
    label: string;
};
type AgentListSearchEmits = {
    (e: "update:modelValue", value: string): void;
    (e: "keydown", event: KeyboardEvent): void;
};
```

expose `focus()`：聚焦并选中已有的字。

## 状态

底色与细边的变化用 `--motion-fast`。

## 隐藏通道理由

`state:local`：输入框的元素引用，`focus()` 用。
