---
标签: ["state:local"]
---

# ImageDropArea

给一块区域加上“贴图”的三种入口（事项 #86）：在区域里粘贴（Ctrl+V / ⌘V）剪贴板里的截图、把图片文件拖进区域、点区域里某个按钮从文件里选。三种入口都只发一个 `files` 事件，交出图片文件，上传与显示由宿主管；零件自己不发请求、不读写系统剪贴板（只读发到它自己子树里的 `paste` 事件带的 `clipboardData`，不碰 `navigator.clipboard`，所以没有 `env:clipboard`）。

它和普通的文件选择框不同：不占版面、不画“拖到这里”的框，平时就是包住的那块内容本身（答复表单里的一道题、备注框）；只在拖着文件经过时整块描一圈强调色的虚线并铺一层浅底，松手就附上。粘贴的是文字时什么都不做，文字照常进输入框。

## 布局

根是一个 `div`，默认插槽原样放在里面，不加内边距与间距（`class` 透传到根，调用方自己排版）。拖着文件经过时根上有 `data-dragging`，样式是 `outline: 2px dashed` 强调色、`outline-offset: 4px` 加强调色 8% 的底，圆角 `--radius-control`；外框尺寸不变，不推开周围的内容。根里另有一个隐藏的 `<input type="file">`（`accept` 是 PNG、JPEG、WebP、GIF，可多选），不占位。

## 交互

- **粘贴**：子树里任何元素（输入框、单选、按钮）获得焦点时粘贴，剪贴板里有图片文件就取消缺省行为、发 `files`；剪贴板里只有文字时不拦，照常粘进输入框。
- **拖入**：拖着的东西里有文件（`dataTransfer.types` 含 `Files`）时接受拖放并显示拖入态；拖离或松手后取消。松手时只交出其中的图片文件，一张也没有就什么都不发（拖进来一个文本文件不算错）。拖着的是文字或链接时不接受，保持浏览器的缺省行为。
- **选文件**：默认插槽拿到 `pick()`，调用方放一个按钮调它，打开系统的文件选择框；选好后发 `files`，再把选择框清空（同一张图可以再选一次）。
- `disabled` 时三种入口都不响应：不拦粘贴、不接受拖放、`pick()` 不打开选择框。

## 数据

```ts
interface ImageDropAreaProps {
    /** 不响应粘贴、拖放与选文件（表单只读、提交中）；可选，默认 false */
    disabled?: boolean;
}
interface ImageAttachSource {
    /** 触发方式：粘贴、拖入或点按钮选文件 */
    kind: "paste" | "drop" | "pick";
    /** 原始事件的 target（粘贴/拖入时的输入框或节点），选文件时为 null */
    target: EventTarget | null;
}
interface ImageDropAreaEmits {
    /** 粘贴、拖入或选好了图片文件；至少一张，按剪贴板、拖放或选择框给的顺序，附带触发来源 */
    (event: "files", files: File[], source: ImageAttachSource): void;
}
interface ImageDropAreaSlots {
    /** 被包住的内容；`pick()` 打开文件选择框，`dragging` 是现在是不是拖入态（调用方想换文字时用） */
    default: (props: {pick: () => void; dragging: boolean}) => unknown;
}
```

`class`、`style` 等属性透传到根。没有 expose。

## 状态

- 平时：没有任何外观，只是包住的内容。
- 拖入态：虚线描边与浅底用 `--motion-fast` 淡入淡出（`outline-color`、`background-color` 两项，缓动 `--ease-layout`），来回拖进拖出可以折返；减弱动效时直接切换。
- 禁用：同平时，三种入口不响应。

## 不支持

- 不判断图片的种类与大小，不压缩、不读尺寸：这些由宿主（上传前的本地检查与服务端的文件头识别）负责。
- 不支持拖入文件夹、不展开压缩包。
- 不监听整页的粘贴与拖放：焦点或指针要在这块区域里。

## 注意事项

- 拖入态用一个计数器跟踪进出：拖过子元素时浏览器会成对地发 `dragenter` 与 `dragleave`，只看最后一个事件会闪。
- 有的浏览器粘贴截图时 `clipboardData.files` 为空、只在 `items` 里给文件，零件两处都看。
