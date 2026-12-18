---
标签: [state:local, state:inject]
---

# ArticleReader

深度长文、B 站视频与 X 推文精读视图：标题、来源与平台元信息（B 站 BV 号/UP 主/时长/播放量，X 作者与互动指标）、受控本地媒体画廊（封面图与多图，均来自 `cosmos.media`）、可收起的导读（含 B 站官方 AI 视频导读）、引用推文卡与纯净多段原文。示例条目的原文按 Markdown 渲染；实时订阅条目按纯文本分段原样显示。导读和原文之间只靠留白分隔，不画左边框装饰色条。

## 数据

```ts
interface Props {
    view: DeepReadView;
    sections: ReadonlyArray<ArticleSection>;
    plain: boolean;
    now: number;
}
```

slots：无；expose：无；attrs：透传至根 `<article>`。导读带 `data-cosmos-guide` 与 `data-open`；章节带 `data-toc-section="<id>"`，导读是 `guide`；媒体画廊带 `data-cosmos-reader-media`；引用推文带 `data-cosmos-reader-quoted`。

## 隐藏通道理由

`state:local`：导读是否收起只属于这次阅读。`state:inject`：读翻译端口。
