---
标签: [state:local, state:inject]
标题: 三段原文上下文
验证入口: RadarDashboard
---

# RadarParaContext

选中段与它的前一段、后一段放在同一张卡里连着读，末尾是可以展开的作者有话说。

## 布局

- 当前段是 `--accent-bg` 底加一圈等宽细线，字号大一级，上方写段号、倍率、段评数与最高赞；前后两段字色较浅。
- 章首没有前一段、章末没有后一段时写明边界，不跨章借段。

## 交互

- 点击前一段或后一段，把它设为当前段。
- 「作者有话说」由 `Collapsible` 展开与收起。

## 数据

```ts
import type {ChapterParagraphContextResponse} from "@notnotype/nb-radar/contracts";
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarParaContextProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
    /** 选中段及其前后段、作话与评论。 */
    context: ChapterParagraphContextResponse;
}
```

无自定义 emits、无 slots、无 expose。

## 状态

- 前后段悬停底色走 `--motion-fast`；换段时文字直接替换。

## 不支持

- 不用左侧彩色竖条标当前段。

## 隐藏通道理由

- `state:local`：持有作者有话说的展开状态。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
