---
标签: [state:local, state:inject, env:global, env:portal]
---

# ReadingSheet

精读弹层（92vw，最宽 1220px）。四类卡片各有自己的正文：长文、安全简报、群聊研报、词卡练习。

- 顶栏：类型与来源、字号三档、昼夜、关闭。顶栏和正文之间没有横线，正文滚离顶部后顶栏浮起阴影。
- 左侧目录与阅读进度（960px 以下收起，进度挪到底部胶囊）。
- 正文下方悬浮磨砂胶囊条：研究 Bot、多看、少看、推 QQ、摘录。
- 研究栏从右侧推开正文，不另开一层弹层。
- 从哪张卡片打开就从哪里展开、关闭时收回去；减弱动效时原地淡入淡出。
- 摘录优先取正文里选中的文字，没有选区时取导读或摘要。

弹层里不放评论区。关闭后焦点回到打开它的地方。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
```

弹层带 `data-cosmos-sheet="<卡片类型>"`，滚动区带 `data-cosmos-sheet-scroller`，关闭按钮带 `data-cosmos-sheet-close`。加载中带 `data-cosmos-sheet-loading`，失败带 `data-cosmos-sheet-failed`。

## 隐藏通道理由

- `state:local`：当前详情、字号档位、研究栏开合与滚动位置只属于弹层。
- `state:inject`：读翻译端口。
- `env:global`：读视口尺寸算展开起点、读页面选区做摘录。
- `env:portal`：经 `ModalDialog` 传送到 `body`。
