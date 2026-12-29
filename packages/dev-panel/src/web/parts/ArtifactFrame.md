---
标签: ["state:local", "env:global"]
---

# ArtifactFrame

产物的原页画布（t15 抽出，t25 升级舞台工具条与全屏预览层，t27 升级贴边无框模式、受控顶栏与全屏子页标注入口）：负责在沙箱 iframe 里承载产物页面，并在收到 `fullscreenSubpage` 时弹出同产物子页全屏交互预览层。产物页左栏与 Task 页速览面板共用，两处的沙箱策略与底色一致。地址由产物接口给（`pageUrl`，产物来源上的随机前缀地址，见 docs/panel.md 的“产物来源”），零件不拼地址、不取数。

## 布局

- **内置工具条**（`toolbar` 为真时显示，默认开启；产物页单顶栏模式下传 `false`，改由产物页顶栏控制）：单行条，左端显示可选说明（`note`），右端依次是视口模拟（自适应 / `1440px` / `390px`）与全屏画布开关。
- **画布区**：占满剩余高度（`flex-1 min-h-0`）。`framed` 为 `false` 且视口为“自适应”时贴边铺满、去掉圆角框与外边线；选 `1440px` 或 `390px` 时外层带 `relative overflow-x-auto` 居中托盘，iframe 固定为目标宽度以便真实验证桌面与窄屏版式。开启全屏画布时，外层 `section` 切为 `fixed inset-0 z-40` 覆盖视口，同一个 iframe 保持挂载不重载。
- **同产物子页 / Lab 全屏预览层**：当 `fullscreenSubpage` 有值时覆盖视口（`fixed inset-0 z-40`，`role="dialog"`、`aria-modal="true"`），顶栏高 44px 含标题、标注按钮（`canAnnotate` 为真且非 Lab 时显示）、视口预设与关闭按钮，下方渲染独立的沙箱 iframe 载入目标页面，主评审板 iframe 在底层保持原状不卸载。当 `kind === "lab"` 时，顶栏提供扁平的 `满宽 / 1440 / 1280 / 1024 / 700 / 390` 宽度预设、实时 `宽 × 高`（缩小时附缩放百分比）像素读数与「复原」按钮；若目标宽度大于当前窗口可用宽度则平滑等比缩放适配，足够宽时 1:1 居中展示；画布右缘支持自由拖拽调宽（拖动时对 iframe 置 `pointer-events: none` 并显示读数气泡，双击把手复原，同步经 `nb-lab:set-state` 通知 `LabEmbedStage`）。

## 交互

- **视口模拟**：支持 `v-model:viewport` 受控或内部状态切换“自适应 / 1440px / 390px”。
- **全屏画布**：支持 `v-model:fullscreen` 受控或内部状态切换；开启后按 `Esc` 退出全屏。
- **同产物子页全屏预览**：点击“标注”发出 `toggle-annotate`；点击“关闭”按钮或按 `Esc`（若在标注模式则先退标注，否则关闭预览层）发出 `close-fullscreen-subpage` 事件。

## 数据

```ts
export type ArtifactViewport = "auto" | "1440" | "390";

interface FullscreenSubpage {
    url: string;
    title: string;
    page: string;
    /** 预览种类：同产物子页（`"subpage"`，默认）或 Component Lab 全屏舞台（`"lab"`）。 */
    kind?: "subpage" | "lab";
    /** `kind === "lab"` 时可选的完整 Lab 外链地址。 */
    openExternalUrl?: string;
}

interface ArtifactFrameProps {
    /** 页面地址（产物接口的 `pageUrl`）；必填 */
    src: string;
    /** iframe 的可读名，例如“侧栏宽度方案 的页面”；必填 */
    title: string;
    /** 顶部说明文字；可选，默认 null；仅在显示工具条时展示 */
    note?: string | null;
    /** 是否显示内置舞台工具条；可选，默认 true（产物页传 false，控件合并进单顶栏） */
    toolbar?: boolean;
    /** 自适应视口下是否保留圆角外框；可选，默认 true（产物页传 false 贴边铺满） */
    framed?: boolean;
    /** 受控视口档位（v-model:viewport）；默认 "auto" */
    viewport?: ArtifactViewport;
    /** 受控全屏画布状态（v-model:fullscreen）；默认 false */
    fullscreen?: boolean;
    /** 是否处于页内标注模式（仅用于全屏子页顶栏状态与 Esc 优先级）；默认 false */
    annotateMode?: boolean;
    /** 是否允许在全屏子页里开启标注；默认 false */
    canAnnotate?: boolean;
    /** 当前产物的草稿标注条数（全屏子页顶栏计数显示）；默认 0 */
    annotationCount?: number;
    /** 响应 `window.nbdev.stage.openFullscreen` 弹出的同产物子页全屏预览（受控）；可选，默认 null */
    fullscreenSubpage?: FullscreenSubpage | null;
}

interface ArtifactFrameEmits {
    "update:viewport": [value: ArtifactViewport];
    "update:fullscreen": [value: boolean];
    "toggle-annotate": [viaKeyboard: boolean];
    "close-fullscreen-subpage": [];
}
```

没有插槽；attrs 落到外层 `section`。

```ts
interface ArtifactFrameExpose {
    /** 主 iframe 的窗口，还没挂上时是 null。 */
    contentWindow(): Window | null;
    /** 当前打开的全屏子页 iframe 窗口，未打开时是 null。 */
    subpageContentWindow(): Window | null;
    /** 把焦点交给当前活动的 iframe（子页优先），便于键盘直接进标注模式。 */
    focusFrame(): void;
}
```

## 状态

- **默认**：自适应宽度、非全屏；鼠标与键盘直接进入沙箱 iframe，不额外叠外层遮罩。
- **视口模拟（`1440` / `390`）**：iframe 外层呈现浅底托盘与居中视口框。
- **全屏画布 / 子页全屏预览**：直接切换定位覆盖视口，不做大幅位移过渡以免拖动滚动或 iframe 渲染抖动。

## 安全与外观的理由

- `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"`：产物来源（`:4401`）与面板来源（`:4400`）跨端口隔离，开启 `allow-same-origin` 以破除内部嵌套 `:4217` Lab iframe 继承 `Origin: null` 的沙箱死锁，同时配合 `:4401` 严格回环 CSP 禁绝外网出站；`:4400` 的 `HttpOnly; SameSite=Strict` Cookie、`Sec-Fetch-Site: same-origin`、`Origin` 与 `X-Nbdev-Csrf` 四重防线对 `:4401` 仍完全拦截。
- `referrerpolicy="no-referrer"`：产物页里的外链不带出面板地址与随机前缀。
- 定死 `color-scheme: light` 并垫白底：旧版产物页按亮色画、多半没有自己的底色；引入 `/_nbdev/libs/nb-ui-tokens.css` 并按 `window.nbdev.context.theme` 设 `body` 背景色的页面会自然覆盖垫底色。

## 隐藏通道理由

- `env:global`：在窗口上监听 `keydown`（仅响应 `Escape`）以关闭子页全屏预览或退出全屏画布；在 `onBeforeUnmount` 中解除监听。
- `env:global`：内部全屏开着时经 `useBackLayer` 在浏览器历史里垫一条记录，返回键先退出全屏；受控用法的全屏与子页预览由宿主登记。
- `src` 或子页地址变了时换一个新的 iframe 元素：改原元素的 `src` 会在浏览器历史里记一条，返回键先退回上一页的内容。

## 不支持

- 在页面里提交：页面里填的与标注都只进草稿，提交在产物页的侧栏。
- 不给按版本看页面：页面文件不按版本保存，只有磁盘上的当前版本。
