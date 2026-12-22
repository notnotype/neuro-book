---
标签: [state:inject]
别名: ["还没有模型的第一屏", "Model Door"]
---

# ModelDoor

还没有模型时聊天区的第一屏（[`agent/conversation.md`](../../../../../../../docs/specs/agent/conversation.md) 输出 79，定稿 w00066 t15 `nomodel` v2）：一张 112 像素的插图、宋体标题“现在就能写”、一句“接上一个 AI 模型，某某就能陪你聊剧情、看稿子”、一个“接上模型”。只发事件，打开接上模型面板由宿主做。

## 布局与交互

- 竖直居中，底部留 11% 视口高的空，让视觉重心略偏上；暗色主题下插图压暗一点。
- 按钮高 36：`accent` 变体再铺 `--accent-bg` 浅底、字 600，悬停底色加深到强调色 18%。

## 数据

```ts
defineProps<{
    name: string;                 // 联系人的名字；空串时写“AI”
    avatar?: string | null;       // 别的 bot 的头像（裁成圆）；星璃与没有头像的为 null，画星璃的立绘
}>();
defineEmits<{(e: "connect"): void}>();
```

## 状态

- 没有自己的状态变化；出现与消失由宿主的盖层过渡负责（ContactCover 的换内容淡入淡出）。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
