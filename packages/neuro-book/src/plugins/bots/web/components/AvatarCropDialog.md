---
标签: [state:local, state:inject, env:portal]
标题: 调整头像对话框
别名: ["头像裁切", "Avatar crop dialog"]
---

# AvatarCropDialog

“Bot”页换头像时选好图片之后的模态对话框（挡页面的“阻断”：裁完才能回到设置页）“调整头像”（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 16）：方形取景区中间一个圆形取景框，框外压暗；拖动或方向键移动图片，滑块缩放。组件只管摆图与交出位置；解码、导出与上传在页面（`avatar-crop.ts`、`avatar-image.ts`），几何规则（初始短边填满、不露空白、绕中心缩放）也在 `avatar-crop.ts`。

## 布局

nb-ui `ModalDialog`（`sm`），标题“调整头像”，页脚“取消”“使用”。正文竖排居中：280×280 的取景区（圆角同控件，底色是悬停底），中间 240px 的圆形取景框（四周各 20px），框外用面色派生的半透明压暗，框边一条细线；下面 240px 宽的缩放一行：缩小图标、滑块、放大图标。取景区尺寸固定（几何按它算），`390×844` 下对话框仍放得下。

## 交互

- 打开时焦点在取景区，图片居中、1 倍（短边刚好填满取景框）；换一张图（`source` 变）回到这个状态。
- 拖动：在取景区里按下左键拖，图片跟着走，夹紧后拖不出空白。位置按“按下时的位置 + 指针总位移”算再夹紧，拖过界再往回拖时图片仍对着按下的那一点，不会从越界处起算。
- 方向键：焦点在取景区时每次移动 8px，按住 Shift 32px；拦下这次按键，不滚动页面。
- 滑块：1 到 3 倍，步长 0.05，以取景框中心为准缩放。
- “使用”发 `use`（当前位置），由页面关掉对话框、导出并上传；“取消”、Esc 经 `update:open(false)` 关掉；点遮罩不关（`closeOnOverlay=false`）；取消与 Esc 本身就是放弃取景，不再弹“放弃没保存的修改？”（`dirty` 为 false）。关掉完成（内容卸载、焦点栈放开）后发 `closed`，页面在这时把焦点放回头像按钮。

## 数据

```ts
type CropView = {zoom: number; x: number; y: number};

type Props = {
    /** 开着没有；受控，必填。 */
    open: boolean;
    /** 要裁的图：给 `<img>` 的地址与原图尺寸；关着时可以是 null。必填。 */
    source: {url: string; width: number; height: number} | null;
};

type Emits = {
    (event: "update:open", value: boolean): void;
    (event: "use", view: CropView): void;
    (event: "closed"): void;
};
```

没有 slots、expose。可观察的属性：正文根 `data-avatar-crop`，取景区 `data-avatar-crop-stage`，图片 `data-avatar-crop-image`，缩放滑块 `data-avatar-crop-zoom`（值在滑块的 `aria-valuenow`）。

读屏：取景区是 `role="group"`，`aria-roledescription` 是“取景区”，可访问名称写怎么操作（“头像取景：方向键移动图片，按住 Shift 一次移得更多”），同主题编辑器裁切框的做法；位置变化不播报。

## 状态

- **打开**：取景区、缩放一行与两个按钮。
- **关着**：什么都不画。
- 打开与关闭的动画由 `ModalDialog` 负责；拖动与缩放是直接操作，图片跟手、不加过渡。

## 不支持

- 旋转、自由比例、换背景色。
- 不解码、不导出：拿到的是已经解好的图的地址与尺寸。

## 隐藏通道理由

- `state:local`：当前的位置与缩放、拖动中的指针，只在对话框开着时有意义，“使用”时交出去。
- `state:inject`：经 `useBotsPageText()` 取标题、按钮与读屏文字。
- `env:portal`：`ModalDialog` 传送到宿主提供的目标（缺省 `body`）。
