# NovelsReaderR3

`w00059 t05` 第 3 轮静态稿：沉浸阅读页纸面书房感精修、读者入口/切章/翻页动效与可选横排分页模式。

## 精修与交互特性

- **纸面书房感（零字面 hex，全消费 `nbook` token）**：桌面 `4px` 锐纸角、右底双层轻书叠影、顶部 `30px` 书眉与底部 `30px` 书脚、顶灯径向微光；停靠抽屉底面退至 `--bg-sidebar` 拉开“纸亮、器退”层级；正文消费 `--page-ink`、`--reading-measure`（34em）、中文两端对齐与标点挤压；摘录去灰框改为双端缩进 + 左 `2px` `--page-rule` + 楷体；作者的话改为双细线顶边手笺。
- **去框化页边批注**：常态去掉矩形框与气泡图标，在 `28×28` 热区内仅显淡墨 `tabular-nums` 数字 + 短底线；0 评段 `+` 悬停/聚焦淡入；双页对开模式下左页批注在左页白、右页批注在右页白，避开书脊中缝。
- **章扉双候选（`folioStyle`）**：`left`（左齐轻书扉，Fraunces `CH. 14`）vs `centered`（居中典籍章扉，Fraunces 大号 `14` + 菱星书饰）。
- **可选横排分页（`readingMode`）**：`scroll`（默认连续滚动）| `paged-single`（单页居中）| `paged-spread`（双页对开，带中缝折影与翻页阴影脉冲；开段评抽屉或 `<1160px` 自动退单页，390px 永远单页）。支持键盘 `←` / `→`、纸外左右缘热区与书脚翻页钮，跨首尾页自动切章。
- **动效（仅 `transform` / `opacity`，尊重 `prefers-reduced-motion`）**：详情 → 阅读展纸入场（`Aa` 浮层可一键重播）、滚动纵向切章、分页横向翻页。
- **零位移段评抽屉**：`409 revision_outdated` 收进常驻 `44px` 底部状态轨，彻底消除 `v-if` 插拔位移。

## Props

```ts
interface NovelsReaderR3Props {
    initialView?: "reader" | "detail";
    readingMode?: "scroll" | "paged-single" | "paged-spread";
    folioStyle?: "left" | "centered";
    initialChapterId?: string;
    initialPageIndex?: number;
    openParagraphKey?: string | null;
    drawerMode?: "paragraph" | "detached" | "toc";
    showBubbles?: boolean;
    outdatedError?: boolean;
}
```
