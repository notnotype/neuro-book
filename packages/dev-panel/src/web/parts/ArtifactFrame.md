---
标签: ["state:local", "env:global"]
---

# ArtifactFrame

产物的原页画布（t15 阶段 4 第 1 批抽出，t25 增加极克制的舞台工具条与全屏交互原型预览层）：顶部一条轻量舞台工具条，下面是沙箱 iframe。产物页左栏与 Task 页速览面板共用，两处的沙箱策略与底色一致。地址由产物接口给（`pageUrl`，产物来源上的随机前缀地址，见 docs/panel.md 的“产物来源”），零件不拼地址、不取数。

## 布局

纵向两段：

- **舞台工具条**（`toolbar` 为真时显示，默认开启）：单行条，左端显示可选说明（`note`）与已有图钉计数，右端依次是视口模拟分段开关（自适应 / `1440px` / `390px`）、图钉批注开关（仅 `pinnable` 为真时显示）与全屏画布开关。窄屏（`390×844`）下自动折行，不产生横向溢出。
- **画布区**：占满剩余高度（`flex-1 min-h-0`）。视口选“自适应”时 iframe 宽度 `100%`；选 `1440px` 或 `390px` 时外层带 `relative overflow-x-auto` 居中托盘，iframe 固定为目标宽度以便真实验证桌面与窄屏版式。开启全屏画布时，外层 `section` 切为 `fixed inset-0 z-40` 覆盖视口（低于登录失效阻挡层与 nb-ui 模态对话框），同一个 iframe 保持挂载不重载。
- **同产物子页全屏预览层**：当 `fullscreenSubpage` 有值时覆盖视口（`fixed inset-0 z-40`，`role="dialog"`、`aria-modal="true"`），顶栏含标题、视口模拟切换与关闭按钮，下方渲染独立的沙箱 iframe 载入目标子页，主评审板 iframe 在底层保持原状不卸载。

## 交互

- **视口模拟**：点击“自适应 / 1440px / 390px”切换画布宽度，当前项带 `aria-pressed="true"`。
- **全屏画布**：点击“全屏 / 退出全屏”切换；开启后按 `Esc` 退出全屏（iframe 获焦时键盘事件不冒泡，因此工具条始终保留可见的“退出全屏”按钮）。
- **图钉批注**（仅 `pinnable` 为真时）：点击“图钉批注”进入或退出批注模式。开启后在画布上方覆盖点击捕获层并显示已有图钉标记；点击画布任意位置弹出轻量输入框填写可选标签与一句批注，确认后发出 `add-pin` 事件；点击已有图钉可查看批注或删除（发出 `remove-pin`）；按 `Esc` 先关闭输入浮层，再按退出批注模式。
- **同产物子页全屏预览**：点击“关闭”按钮或按 `Esc` 发出 `close-fullscreen-subpage` 事件。

## 数据

```ts
export type ArtifactViewport = "auto" | "1440" | "390";

interface ArtifactPin {
    id: string;
    xPct: number;
    yPct: number;
    label: string;
    note: string;
}

interface ArtifactFrameProps {
    /** 页面地址（产物接口的 `pageUrl`）；必填 */
    src: string;
    /** iframe 的可读名，例如“侧栏宽度方案 的页面”；必填 */
    title: string;
    /** 顶部说明文字；可选，默认“页面是当前版本（磁盘上的）”，产物页传“…，题表是 vN 的”，null 或空不显示 */
    note?: string | null;
    /** 是否显示舞台工具条（视口模拟、全屏画布、图钉批注）；可选，默认 true */
    toolbar?: boolean;
    /** 是否允许在画布上插图钉批注（通常在可答复的产物页开启）；可选，默认 false */
    pinnable?: boolean;
    /** 当前已有的图钉列表（受控，由宿主与草稿备注同步）；可选，默认空数组 */
    pins?: readonly ArtifactPin[];
    /** 响应 `window.nbdev.stage.openFullscreen` 弹出的同产物子页全屏预览（受控）；可选，默认 null */
    fullscreenSubpage?: {url: string; title: string} | null;
}

interface ArtifactFrameEmits {
    /** 在图钉批注模式下确认新增一颗图钉时触发；宿主校验并同步进草稿备注 */
    "add-pin": [pin: {xPct: number; yPct: number; label: string; note: string}];
    /** 删除一颗已有图钉时触发 */
    "remove-pin": [id: string];
    /** 关闭同产物子页全屏预览层时触发 */
    "close-fullscreen-subpage": [];
}
```

没有插槽；attrs 落到外层 `section`。

```ts
interface ArtifactFrameExpose {
    /** 主 iframe 的窗口，还没挂上时是 null。产物页拿它和页面里的 `window.nbdev` 桥接脚本对话（t23、t25）：只收这个窗口发来的消息、只往它发 */
    contentWindow(): Window | null;
}
```

## 状态

- **默认**：自适应宽度、非全屏、图钉批注关闭（鼠标穿透到 iframe 内部，不阻碍原型交互）。
- **视口模拟（`1440` / `390`）**：iframe 外层呈现浅底托盘与居中视口框，方便检查宽屏与手机宽度下的布局。
- **图钉批注开启**：画布上方出现十字准星透明遮罩与已有图钉序号点；点选空位展开轻浮层输入批注，点选已有图钉展开详情与删除操作。
- **全屏画布 / 子页全屏预览**：直接切换定位覆盖视口，不做大幅位移过渡以免拖动滚动或 iframe 渲染抖动。

## 安全与外观的理由

- `sandbox="allow-scripts allow-forms allow-popups"`，**不给 `allow-same-origin`**：产物页的脚本是 Agent 写的，同源就能读面板的 cookie、调写接口。产物来源本来就是另一个端口加随机前缀（不透明来源），沙箱再隔一层；子页全屏预览层沿用同一沙箱策略。
- `referrerpolicy="no-referrer"`：产物页里的外链不带出面板地址与随机前缀。
- 定死 `color-scheme: light` 并垫白底：旧版产物页按亮色画、多半没有自己的底色（t11 实现审查第 5 条）；引入 `/_nbdev/libs/nb-ui-tokens.css` 并按 `window.nbdev.context.theme` 设 `body` 背景色的页面会自然覆盖垫底色。
- 答复只经外面的表单提交：页面里的答题控件与 `window.nbdev` SDK 发来的取值、说明与图钉只进草稿，由产物页校验来源与取值。零件自己不收 `postMessage`。

## 隐藏通道理由

- `env:global`：在窗口上监听 `keydown`（仅响应 `Escape`）以关闭子页全屏预览、退出全屏画布或退出图钉批注模式；在 `onBeforeUnmount` 中解除监听，避免内存泄漏与残留快捷键响应。

## 不支持

- 在页面里提交：页面里填的与图钉批注只进草稿，提交在产物页的侧栏（t23、t25）。
- 不给按版本看页面：页面文件不按版本保存，只有磁盘上的当前版本。
