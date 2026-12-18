---
标签: ["state:local", "state:inject", "env:global", "env:portal"]
---

# ReasonTuningPopover

在推荐卡片上渲染可点击的人话推荐理由胶囊与「视野探索」徽章；点击理由胶囊展开纸墨悬浮调教弹层，透明展示六维得分拆解条、语义标签与快捷调教动作（多看/少看此主题、少看此作者、少看此来源、写入 `PROFILE.md`）。

## 布局

- 触发区：行内弹性排布，包含可点击的推荐语胶囊按钮与可选的「视野探索」温润徽章；
- 弹层主体：`312px` 宽（窄屏收敛至 `calc(100vw - 32px)`）的 16px 真圆角纸墨浮层，无硬横线与非对称彩条，按触发按钮相对视口右侧余量自动选择左对齐或右对齐；
- 内部自上而下分为：总分与标题行、六项得分进度条、语义标签选择区、快捷调教按钮区。

## 交互

- 点击推荐语胶囊切换弹层开关并阻止事件冒泡（不触发父卡片打开精读）；
- 弹层打开时按 `Escape` 或点击弹层外部区域关闭；销毁时解除全部全局监听；
- 点击任一快捷调教动作发出 `tune` 或 `addProfileTopic` 事件并自动收起弹层。

## 数据

```ts
interface Props {
    card: DeepArticleCard;
    canRate: boolean;
}

interface Emits {
    tune: [payload: {readonly signal: "more" | "less"; readonly scope: FeedbackScope; readonly targetValue?: string}];
    addProfileTopic: [topic: string];
}
```

- slots：无；expose：无；attrs：透传至外层相对定位容器。

## 状态

- 默认收起；点击展开浮层；若条目尚无 `scoreBreakdown` 则仅展示理由与快捷调教动作；无 `authorName`/`authorHandle` 时隐藏「少看此作者」按钮。
- 显隐使用短时长透明度过渡（`--motion-fast`），减弱动效时关闭过渡。

## 不支持

- 不直接发起网络请求或写入 store，全部调教与写入动作通过 emits 交由工作台状态收口。

## 隐藏通道理由

- `state:inject`：通过 `useCosmosText()` 读取界面文案与本地化格式。
- `env:global`：弹层打开期间在 `window` 上监听 `pointerdown`、`keydown`（`Escape`）、`resize` 与 `scroll` 以关闭或重算定位，关闭与卸载时立即解除。
- `env:portal`：弹层经 `<Teleport to="body">` 渲染至 `document.body` 并以视口固定坐标贴合触发按钮，避免被相邻期刊卡片的层叠上下文或父级裁切遮挡；若 `body` 不可用则不渲染弹层。
