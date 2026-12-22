---
标签: [state:local, state:inject]
别名: ["自动保存时间线", "Auto Save Beat"]
---

# AutoSaveBeat

“写作与编辑”页自动保存那一组的图：一串敲键的长短，后面是存下来的时刻。选“停手以后”时，中间空出的一段就是延迟，末尾的圆点能拖；另外三种在中间画那件事的图标。

## 交互

- 圆点拖着时先给看，松手发 `update:delay`；被系统打断时不改。焦点在圆点上用方向键，一次半秒。
- 能拖的一段是 0.5 到 5 秒。设置本身允许 0.1 秒到 10 分钟，线外的值圆点停在线头，写的仍是实际的秒数，精确的数在下面那一行填。

## 数据

```ts
type Props = {
    mode: "off" | "afterDelay" | "onFocusChange" | "onWindowChange";
    /** 停手多久以后存，毫秒。 */
    delay: number;
    disabled: boolean;
};
type Emits = {"update:delay": [delay: number]};
```

根带 `data-auto-save-beat` 与 `data-mode`，圆点带 `data-auto-save-knob`。

## 隐藏通道理由

- `state:local`：拖着的延迟，松手就丢。
- `state:inject`：经 `useEditorText()` 取宿主注入的翻译端口，文字在 `nbook.editor` 的 `settingsPages.nbook.editor.beat.*`。
