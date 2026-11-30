---
标签: [state:local]
---

# SurveyInviteR2

w00053 t04 第 2 轮静态稿：工作台右下角的问卷邀请，两种候选。`notice`：仍是工作台通知，Notification 换成中性色调（不带色调图标、不染底），动作“参加”，右上角关闭。`card`：问卷自己的邀请卡，两个有名字的按钮“关闭”“参加”，不进通知中心。背景是一块假的编辑区。

```ts
type Props = {
    variant?: "notice" | "card"; // 默认 "notice"
};
```

没有 emits、slots、expose。
