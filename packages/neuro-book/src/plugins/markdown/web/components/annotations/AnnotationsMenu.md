---
标签: [state:local, state:inject, env:portal]
别名: ["正文标记", "随手开关", "Text marks"]
---

# AnnotationsMenu

编辑组标签条右侧的“正文标记”按钮与它的弹层：看这份正文里各类标记有几处，临时藏起一类、只看一类或全都不看。它只管这个标签页，关掉标签就恢复；长期开不开在设置里。行按插件交来的标记长出来，不写死有哪几类。

## 布局

按钮 28×28。弹层宽 308、内边距 6，从上到下：标题与总开关（36 高）、每类一行（36 高，样例列 52 宽、名称占满、右端是条数）、一行提示（至少 30 高）、“正文标记设置…”（34 高）。类别多到超过视口时弹层自己滚。

## 交互

- 点一行：藏起或重新显示这一类。设置里没有打开的，点一下就在设置里打开。
- 指针停在一行上或键盘走到它时出现“只看”：别的都藏起来；再点一次全部显示。
- 总开关管这个标签页；设置里的总开关关着时，打开它就是在设置里打开。
- 藏了东西时提示行写明只影响这个标签页，带一个“恢复”。
- 禅模式的顶条不用它，另有 `ZenMarksMenu`；两处拨的是同一份状态。
- Escape 与点外面关闭，焦点回到按钮。

## 数据

```ts
defineProps<{
    rows: ReadonlyArray<AnnotationRow>;
    /** 这个标签页的总开关。 */
    shown: boolean;
    /** 设置里的总开关。 */
    enabled: boolean;
    /** 上一次在设置里打开时没写进去：提示行写明。 */
    enableFailed: boolean;
}>();
defineEmits<{
    /** 这个标签页的开关换成这样。 */
    update: [next: AnnotationTabState];
    /** 在设置里打开一类，交出它的 id；`null` 是总开关。 */
    enable: [id: string | null];
    settings: [];
    /** 点了提示行里的去处，交出命令 id。 */
    execute: [command: string];
    /** 弹层开合。 */
    open: [open: boolean];
}>();
```

没有插槽与外露方法，属性不透传。

## 状态

全都不看时按钮变淡；藏起的行样例与名称变淡，右端写“已隐藏”；没打开的写“没有打开”；还没有可标的写“还没有”；连着失败停下的写“暂时标不出来”。变淡用 `--motion-fast`，弹层的出现与消失归 `Popover`。

## 隐藏通道理由

`env:portal`：弹层由 nb-ui 的 `Popover` 画到页面顶层。`state:inject`：只取翻译端口。

列表下面、“设置…”上面是“每行字数”一行（`ui/LineCharsInput`）：`chars` 属性给当前值，改动经 `chars` 事件交出；`fits` 是编辑区此刻放得下几个字，`chars` 比它大时在下面写一句（[`workbench/editor.md`](../../../../../../../../docs/specs/workbench/editor.md) 输出 52）。
