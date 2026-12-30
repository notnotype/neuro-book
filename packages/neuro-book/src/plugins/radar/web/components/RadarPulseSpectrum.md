---
标签: [state:local, state:inject]
标题: 整章段评谱
验证入口: RadarDashboard
---

# RadarPulseSpectrum

一章里每段的评论热度：柱高是该段评论数对章内中位的倍率，读不到倍率时改用评论数。组件有两个根节点：吸顶的谱卡与随正文滚走的突刺签。

## 布局

- 谱卡 `sticky top-0`，外层不透明，正文从它背后滚过时不会从圆角外露出来。
- 当前段是琥珀色，达到中位 3 倍的突刺是蓝色，其余是灰色；没读到评论数的段留白并画一截虚线，不画成零。
- 谱卡下方列出最多四个突刺段的编号与倍率，按段落先后排列；短句与章末求票的互动不算突刺。

## 交互

- 点击柱子或突刺签选中该段。
- 谱卡是一个 `slider`：聚焦后左右方向键逐段移动。柱子本身不进 Tab 序列。
- 超过 120 段时先显示区间峰值柱，点区间放大到前后各 30 段，再点「返回全章」。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarPulseSpectrumProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose。因为有两个根节点，不接收透传的 attrs。

## 状态

- 柱高变化走 `--motion-base`，颜色走 `--motion-fast`；减少动效时直接切换。

## 不支持

- 不推断某段为什么热，只给倍率。

## 隐藏通道理由

- `state:local`：持有长章的放大区间。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
