---
标签: [state:inject]
别名: ["状态灯", "Session lamp"]
---

# AgentSessionLamp

一行最右端的状态灯，只给 [`AgentSessionRow`](AgentSessionRow.md) 用。

## 布局与交互

固定一格，同时只亮一样：`status` 不是 `idle` 时画它，否则有没看过的画未读点，都没有时格子空着，行上别的不挪。等用户是带柔光的暖色点，在跑是转着的弧，中断是空心圈，出错是危险色点，未读是强调色点。

## 数据

```ts
type AgentSessionLampProps = {
    status?: AgentSessionListItem["status"];
    unread?: boolean;
    unreadLabel?: string;
    /** 未读几条；写在 `data-row-count` 上，不画出来。 */
    count?: number;
};
```

钩子：`data-lamp`（亮的是哪一样）、`data-row-state`（`role="img"`，读屏名是状态名）、`data-row-unread`、`data-row-count`（只给读屏的未读文字）。状态灯亮着时未读照样念得到。

## 状态

换灯淡入淡出（`--motion-fast`）；减少动效时弧不转、直接换。

## 隐藏通道理由

`state:inject`：翻译端口，由所在的名单提供。
