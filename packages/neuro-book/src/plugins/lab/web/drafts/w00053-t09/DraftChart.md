---
标签: [state:local]
验证入口: StatsPageR1
---

# DraftChart

w00053 t09 静态稿：一张 ECharts 图的容器。调用方给按主题算配置的函数，这里建图、跟着容器改尺寸、换明暗时重读颜色重画、减弱动效时不放动画。

```ts
type Props = {
    build: (theme: ChartTheme, animation: boolean) => ChartOption;
    /** 读屏读到的名字。 */
    label: string;
    height: number;
};
```
