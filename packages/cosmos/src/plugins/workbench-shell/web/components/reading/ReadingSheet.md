---
标签: [state:local, state:inject, env:global, env:portal]
---

# ReadingSheet

92vw 大圆角精读浮岛（最宽 1280px，圆角 24px，`overflow: hidden`）。四类卡片各有自己的正文：长文（含 `cosmos.media` 高清真封面、B 站 AI 视频导读与 X 引用推文）、安全简报、群聊研报、词卡练习。

- 左侧独立纸墨目录栏（236px，960px 以下收起并由底部胶囊接管进度显示）：阅读进度优雅收进目录顶部小卡片与圆角进度条，零顶边圆角进度线 bug。
- 中央精读主栏：顶栏含类型与来源、无底槽浮纸字号三档（`ViewSwitch`，与右侧图标按钮等高）、昼夜切换与关闭，零硬横线；若文章属于跨源事件聚类，顶栏下方呈现「跨源多视角（N 篇）」纸墨胶囊，支持在同一精读浮岛内平滑切换到同事件的其他平台视角；正文下方悬浮居中磨砂胶囊条（研究 Bot、多看、少看、推 QQ、摘录）。
- 行为埋点：打开文章上报 `open`，滚动进度达 60% 即时上报 `read_progress` 并标已读，关闭或切换视角时收口停留时长与秒关退回信号。
- 研究栏从右侧平滑推开正文，不另开一层弹层。
- 从来源卡片 FLIP 平滑展开、关闭时收回；减弱动效时原地淡入淡出。
- 摘录优先取正文里选中的文字，没有选区时取导读或摘要。

弹层里零评论区。关闭后焦点回到打开它的地方。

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
