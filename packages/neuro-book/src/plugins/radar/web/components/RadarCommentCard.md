---
标签: [state:inject]
标题: 脱敏评论卡
验证入口: RadarDashboard
---

# RadarCommentCard

一条脱敏后的读者评论，段评、章评与书评共用。

## 布局

- 上行左侧是类别签（高赞热评绿底、高回复争议评琥珀底）与作者回复签，右侧是赞数、回复数与日期；下行是楷体正文。

## 交互

- 正文可以选中复制；卡片本身不可点。

## 数据

```ts
import type {RedactedComment} from "@notnotype/nb-radar/contracts";

interface RadarCommentCardProps {
    /** 脱敏评论。 */
    comment: RedactedComment;
    /** `liked` 高赞、`disputed` 回复多、`plain` 章评与书评。 */
    kind: "liked" | "disputed" | "plain";
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到根元素。

## 状态

- 静态内容，没有过渡。楷体不加斜体。

## 不支持

- 不显示读者昵称、编号、头像、属地或秒级时间。

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
