---
标签: ["state:local", "env:global"]
---

# ArtifactLightbox

评审画布的全窗图片放大预览层（t27 阶段 4）：铺满整个浏览器窗口查看评审板图片，支持滚轮缩放、拖拽平移、键盘翻页与关闭、放大态标注与 Agent 标注回复，以及 `data-nbdev-compare` 两张图（如定稿与真机）的并排对比和叠图滑块对比。

评审板里的图片用普通的 `<img>` 就行，不要自己做看图层：点开放大、返回键只关放大层都由平台给，旧板子也一样。页面自己做的看图层平台接不管。

## 布局

- 整窗覆盖（`fixed inset-0 z-50`、`role="dialog"`、`aria-modal="true"`），顶栏单行 44px（`h-11`）：
  - 左段：当前图片标题与画廊计数（`tabular-nums`）；
  - 中段（当前图片有 `data-nbdev-compare` 同伴时显示）：`SegmentedControl` 切换 **单图** / **并排** / **叠图**；
  - 右段：缩放控制（`-` / 百分比重置 / `+`）、**标注**模式开关、上一张/下一张与关闭按钮。
- 下方画布区占满剩余空间，按当前图片自然比例适配窗口尺寸并随 `scale` 缩放与 `(panX, panY)` 平移。
  - **并排**：左右两栏同步缩放与平移，各自显示标题、Agent 标注与用户标注；
  - **叠图**：两张图完全叠齐，上层按 `clip-path` 随可拖拽的竖向分割线裁切，支持鼠标拖拽与方向键调节；
  - **单图**：单张大图居中展示。
- 图上的 Agent 标注标签按当前显示尺寸实时跑 `layoutMarkLabels` 自动避让，随缩放重算，放大后自然展开完整短标签；用户草稿标注框按百分比随图同步缩放。

## 交互

- **缩放与平移**：滚轮围绕光标位置缩放（`1x..6x`），拖拽平移，双击在适应窗口与 `2x` 之间切换；`+`/`-`/`0` 快捷键缩放与重置。
- **翻页**：`←` / `→` 或顶栏按钮切换上一张/下一张（焦点在输入框或叠图分割线滑块上时不抢方向键）。
- **放大时标注与回复**：
  - 点击任意 Agent 标注标签就地弹出回复浮层，可一键点“不改”或输入一句话保存，直接写入草稿；
  - 开启顶栏“标注”后，在任意可见图上拖拽框选区域，弹出单句输入框保存后立即写入草稿并同步回原页与侧栏。
- **点图外空白**：在图与标注之外原地点一下关闭预览层；按住拖动仍是平移，标注模式与开着输入框时不关。
- **逐层关闭（`Esc` 与浏览器返回，见 [面板的“返回键与浮层”](../../../docs/panel.md#返回键与浮层t27)）**：有回复/新建输入框先关输入框 → 在标注模式先退标注模式 → 关闭预览层并通知原页归还焦点给原图。

## 数据

```ts
interface ArtifactLightboxProps {
    /** 是否显示；必填 */
    open: boolean;
    /** 当前页收集到的可放大图片画廊；必填 */
    gallery: readonly LightboxImageItem[];
    /** 当前激活的图片索引（v-model:activeIndex）；必填 */
    activeIndex: number;
    /** 当前产物的草稿标注列表（实时同步展示与修改）；必填 */
    draftAnnotations: readonly AnswerAnnotation[];
    /** 是否允许在放大视图里新增/回复/编辑标注；必填 */
    canAnnotate: boolean;
}

interface ArtifactLightboxEmits {
    "close": [];
    "update:activeIndex": [index: number];
    "add-annotation": [annotation: BridgeAnnotationInput];
    "update-annotation": [id: string, note: string];
    "remove-annotation": [id: string];
}
```

没有插槽与 expose。

## 状态

- **默认**：适应窗口（`100%`）；存在 `data-nbdev-compare` 同伴时缺省进 **单图** 铺满窗口，点击 **并排** 或 **叠图** 切换后记住本次选择（`host/prefs.ts`）。
- **平移与缩放**：直接跟手响应，不做拖拽延迟；关闭浮层与切图重置缩放与平移。
- **标注模式**：鼠标变十字准星，拖拽画出实时虚线选框，松手弹出单句输入浮层。

## 隐藏通道理由

- `env:global`：里面的标注模式与输入框经 `useBackLayer` 在浏览器历史里各垫一条记录（预览层本身由宿主登记）。
- `env:global`：打开期间在 `window` 上监听 `keydown`（缩放、翻页、`Esc` 捕获优先关闭）以及拖拽平移/分割线的 `pointermove`、`pointerup`，并在关闭或卸载时清理。

## 不支持

- 不负责提交答复；放大视图里的标注写入同一份草稿，提交仍在外壳侧栏完成。
