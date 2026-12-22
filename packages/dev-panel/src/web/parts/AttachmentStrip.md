---
标签: ["state:local", "env:portal"]
---

# AttachmentStrip

答复里图片的缩略图条（事项 #86）：答复表单里贴进草稿的图（上传中、已暂存、上传失败）与已入库的答复里的图都用它画。一排紧凑的方形缩略图，点一张在模态框里看原图；能删的每张右上角有一个去掉的小按钮；上传失败的不画成图，而是一格失败占位，下面写清哪一张、为什么。

与普通的图片列表不同：同一格里能切换“上传中、已暂存、失败”三种状态，外框尺寸不变；看原图用的是同一份地址（草稿里的图在面板的暂存里，已入库的在产物来源上），零件不知道也不关心是哪一种。

## 布局

- 一排 `64×64` 的方格，`gap` 8px，放不下就换行；宽度跟父级走，`390px` 窄屏一行放四五张。没有图时什么都不画（不留空行）。
- 每格：圆角 `--radius-control`、1px `--divider` 描边、图片按 `object-fit: cover` 填满、靠上对齐（截图的要点通常在上方）。上传中的格子在预览图上盖一层半透明的面色与转圈；失败的格子是危险色的“图片坏了”图标。
- `removable` 时每格右上角压一个 `xs` 的去掉按钮（圆形、带面色，压在格子外沿上），常显不靠悬停：触屏上也要点得到。
- 失败的原因在整排下面逐条写一行（`role="alert"`）：`<文件名>：<原因>`。
- 看原图：nb-ui `ModalDialog`（`xl`，只看一样东西），标题是文件名，正文是按比例缩到框里的原图（最高 70vh），下面一行写宽高、大小、属于哪道题（`caption`）与“在新标签页打开”。

## 交互

- 点一张已暂存或已入库的缩略图（它是按钮，名字是“看大图：<文件名>”）打开原图；Esc、关闭按钮、点遮罩关闭，焦点回到那张缩略图。上传中、失败的格子不能点。
- 点去掉按钮（名字是“去掉 <文件名>”）发 `remove`；零件自己不删，等宿主换掉 `items`。
- 图片地址读不出（入库的图还没同步到这个 checkout、暂存过期）时，那一格换成“图片坏了”的图标，仍可去掉。

## 数据

```ts
interface AttachmentTile {
    /** 稳定的键：同一张图从“上传中”变成“已暂存”时宿主沿用同一个键，格子原地换状态、不重播入场 */
    key: string;
    /** 原文件名（显示与读屏用） */
    name: string;
    /** 缩略图与原图的地址；上传中可以是本地预览（data:），失败时为 null */
    src: string | null;
    state: "ready" | "uploading" | "failed";
    /** 失败的原因（state 为 failed 时） */
    error: string | null;
    width: number | null;
    height: number | null;
    /** 字节数；上传中、失败时可为 null */
    size: number | null;
    /** 补充说明，例如属于哪道题；可选 */
    caption?: string | null;
}
interface AttachmentStripProps {
    /** 要画的图；必填，受控（零件不增删） */
    items: AttachmentTile[];
    /** 每格给去掉按钮；可选，默认 false */
    removable?: boolean;
    /** 整排的可读名（列表的 aria-label），例如“这道题附的图片”；必填 */
    label: string;
}
interface AttachmentStripEmits {
    /** 点了某一格的去掉按钮 */
    (event: "remove", key: string): void;
}
```

没有插槽、没有 expose；属性透传到根（列表外的那层 `div`）。

## 状态

- 新加的格子原地淡入（`opacity`，`--motion-base`、`--ease-layout`），去掉的立刻离开，后面的格子用 `transform` 滑过来补位（`--motion-move`、`--ease-layout`）；首次挂载不播入场。
- 上传中到已暂存：同一个键，遮罩与转圈淡出（`--motion-fast`），格子不动。
- 失败：图标换上，原因进 `role="alert"`。
- 减弱动效时以上都直接到终态；转圈停住不转。
- 空：不画任何东西。

## 不支持

- 不排序、不拖动换序、不裁剪或标注图片。
- 不翻页浏览（看原图一次看一张）。

## 隐藏通道理由

- `env:portal`：看原图的 `ModalDialog` 传送到 `body`（nb-ui 缺省的传送目标），盖在整页之上；目标总在，不存在缺失的情况。
