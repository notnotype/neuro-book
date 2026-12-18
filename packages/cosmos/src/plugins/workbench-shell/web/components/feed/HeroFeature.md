---
标签: [state:inject]
---

# HeroFeature

头版焦点卡：得分最高的长文、B 站视频、X 推文或简报。有真实封面图（来自 `cosmos.media` 本地代理或示例封面）时在柔底纸墨画框内以 `object-contain` 完整展示横幅封面，避免少数派等带文字封面被裁切；无图时克制退回纯排版版面，不画占位水印。同时呈现 B 站视频元信息与 X 推文作者/引用摘要。

## 数据

```ts
interface Props {
    card: DeepArticleCard | InteractiveBriefCard;
    now: number;
    canRate: boolean;
}
type Emits = {
    open: [event: Event];
    mute: [];
};
```

slots：无；expose：无；attrs：透传至根 `<article>`。根元素带 `data-cosmos-card="<卡片身份>"` 与 `data-cosmos-hero`；封面图带 `data-cosmos-cover`。

## 隐藏通道理由

`state:inject`：读翻译端口。
