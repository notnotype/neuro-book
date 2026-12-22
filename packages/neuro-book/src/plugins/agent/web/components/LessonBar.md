---
标签: [state:inject]
别名: ["学一遍的那一条", "Lesson Bar"]
---

# LessonBar

“学一遍”画在对话输入框上面的一条（[`agent/conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 80，定稿 w00066 t15 `nomodel` v2 的 `coach`）。宿主是 `ConversationHost` 的 `composer-top` 插槽，状态都在 [`lesson.ts`](../lesson.ts)，这里只画与发事件。

## 布局与交互

- 一行：几步就几个 5 像素的圆点（走到的用 `--accent-main`），这一步的一句话（14 像素、600，单行，放不下省略），右端“跳过”（`ghost` 按钮）。
- 最后一步：右端换成“关掉”（`IconButton`），下面三句开场白（整行宽的 `ghost` 按钮，带图标、左对齐，高 34），点了就发出。
- 跳过之后：一行淡色的“想再学一遍，在‘帮助’里”与“关掉”。
- 点“跳过”“关掉”后那个按钮就没了，宿主把焦点放回输入框。
- 读屏：整条是带名字的区域（“学一遍，第 2 步，共 3 步”），这一步的一句话是 `role="status"`，换步时读出来；圆点 `aria-hidden`。要点的那个按钮的光由对话视图的 `attention` 画，不在这里。

## 数据

```ts
defineProps<{state: Exclude<LessonState, {kind: "off"}>}>();   // lesson.ts
defineEmits<{
    (e: "skip"): void;
    (e: "close"): void;            // 关掉最后一步，或跳过后的那一行
    (e: "starter", text: string): void;
}>();
```

## 状态

- 整条的出现与消失由宿主的 `<Transition name="lesson-rise">` 做（`ConversationHost.vue`）：出现从下方 8 像素浮起并淡入，`--motion-base` 配 `--ease-layout`（它贴着输入框，来处在下面）；消失只淡出，`--motion-fast` 配 `--ease-dialog-leave`。
- 换步：那一句话用基座的 `nb-ui-switch` 配方淡出再淡入；圆点的底色 `--motion-fast` 过渡。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
