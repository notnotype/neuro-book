---
标签: [state:local]
---

# StoryBeatArrangeRuler

章节编排的全书章号条：外观与停靠位对齐因果网 `StoryBeatNetRail`——横排贴画布上沿、纵排贴画布右边，窄画布收成 12px 细轨并在悬停/聚焦/拖动时原地展开。标出全书卷与章、当前视野范围、以及选中那一拍讲在哪几章，支持点章跳章、按住视野框拖动与键盘步进。

## 布局

- **外框与尺寸**：面板底（`--bg-panel`）、朝向画布一侧的 1px 分隔线（`--divider`）；横排高 46px 贴画布上沿，纵排宽 46px 贴画布右边；窄画布（`thin`）平时收成 12px 细轨，悬停、键盘聚焦或拖动时过渡展开到 46px 并叠加内向轻影，不推动画布重排。
- **双层结构**：外侧标签层（横排在上、高 20px，纵排在左、18px 竖写）按卷只印一次卷名，卷名是按钮，点了到那一卷的第一章；内侧 20px 圆角浅灰轨道（细轨收成 8px）。
- **60 章以内（按章印号）**：轨道内按卷分段直印阿拉伯章号（`tabular-nums`），选中的拍讲在哪几章就在对应章号侧缘画强调细标，视野框（`1.5px` 强调描边 + `10%` 淡底、微探出轨道 2px）精确套住可见首尾章。空间不足时自动跟随滚出可见区。
- **超过 60 章（比例尺）**：轨道按各卷章数画交替淡带，标签层印卷名与起止章并在视野框正上方标出当前可见章范围，选中拍按章序画强调标，视野框保持最小 18px。
- **悬停气泡**：横排向下弹出、纵排向左弹出，夹紧在轨道两端内，报出“第 N 章 · 章名 · K 段”。

## 交互

- 单击轨道任意章跳到对应章；按住视野框沿轴向拖动连续滚动全书（离散档里在视野框内原地点按未拖动也跳到点中的那一章）。
- 轨道自身为 `role="slider"` 聚焦站（`data-ba-region="ruler"`，`F6` 可直达）：支持 `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`、`PageUp`/`PageDown` 与 `Home`/`End`。
- 悬停、聚焦与展开/收起过渡均消费 `--motion-fast` 与 `--ease-layout`，并遵守 `prefers-reduced-motion`。

## 数据

```ts
interface StoryBeatArrangeRulerProps {
    orientation?: "horizontal" | "vertical";
    thin?: boolean;
    groups: readonly VolumeGroup[];
    chapters: readonly BeatChapter[];
    chapterCounts: ReadonlyMap<string, number>;
    viewportFirst: number;
    viewportLast: number;
    /** 连续视野比例（0..1），用于比例尺与细轨模式的顺滑拖动与框位计算。 */
    viewportStartRatio: number;
    viewportSpanRatio: number;
    selectedBeatChapters: ReadonlySet<string>;
}

interface StoryBeatArrangeRulerEmits {
    (event: "jump", chapterId: string): void;
    (event: "scrub", ratio: number): void;
    /** 点了卷名；给卷 id。 */
    (event: "jump-volume", volumeId: string): void;
}
```

## 状态与边界

- 全书没有章（空书）时不渲染内容。
- 只有一章时视野框罩满该章，方向键步进不越界。
- 拖动采用 `setPointerCapture`，松手或 `pointercancel` 释放；离开轨道隐藏悬停气泡。

## 隐藏通道理由

`state:local`：悬停预览气泡、细轨展开态与指针拖动起点属于章号条自身的瞬时交互态，不上升到宿主状态。

`env:dom`：按章印号模式下量出每个章格的实际位置，让视野框紧贴章号，并在窄视口下将视野框滚入可见区。只在方向、细轨展开、章与卷、格宽变了，或 `ResizeObserver` 报轨道尺寸变了时量；视野（`viewportFirst`、`viewportLast`）变了只按量好的位置挪框，不读布局。
