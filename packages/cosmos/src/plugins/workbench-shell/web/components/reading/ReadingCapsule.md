---
标签: [state:inject]
---

# ReadingCapsule

精读弹层底部悬浮的磨砂胶囊条：多看、少看、推 QQ、摘录、研究 Bot 追问。目录收起的窄屏（960px 以下）进度也显示在这里。

## 数据

```ts
interface Props {
    progress: number;
    canRate: boolean;
    /** 词卡页没有可推送、可摘录的内容。 */
    canShare: boolean;
    researchOpen: boolean;
}
type Emits = {
    more: [];
    less: [];
    push: [];
    excerpt: [];
    research: [];
};
```

根元素带 `data-cosmos-capsule`。摘录按钮按下时不清掉正文里的选区。

## 隐藏通道理由

`state:inject`：读翻译端口。
