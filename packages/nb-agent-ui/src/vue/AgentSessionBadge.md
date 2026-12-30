---
标签: []
别名: ["会话徽章", "Session badge"]
---

# AgentSessionBadge

一枚圆角方徽章：Bot 的头像、名字的首字或会话类型的图标，状态画成它外面的一圈。会话面板、会话列表与 Bot 名单都用它。

## 布局与交互

- 四档大小：`md` 28px、`sm` 24px、`xs` 20px、`2xs` 16px，圆角跟着大小走；没有描边，`2xs` 只画图标、不垫底。圈画在徽章外 3px 的留白里，出现与消失都不改变占位。
- 圈按 `status`（`data-badge-status`）：`running` 是信息色的一段弧，匀速转；`waiting` 是一整圈 1.5px 的柔和警示色；`interrupted` 是淡的细虚线；`error` 是危险色的断线；`idle` 没有圈。
- 旁边已经写出状态的字时不给 `statusLabel`，圈对读屏隐藏；没有写的（等用户的那种）给，圈就是一张带读屏名的图。

## 数据

```ts
type AgentSessionBadgeProps = {
    icon?: string;
    /** 头像地址；给了就不画图标。 */
    avatar?: string | null;
    /** 没有头像时写的首字。 */
    initial?: string | null;
    status?: AgentSessionListItem["status"];
    statusLabel?: string | null;
    size?: "md" | "sm" | "xs" | "2xs";
};
type AgentSessionBadgeEmits = {
    /** 头像取不出来；换成首字归调用方。 */
    (e: "avatar-error", event: Event): void;
};
```

## 状态

圈的出现与消失淡入淡出（`--motion-base`）；减少动效时弧不转，停在原处。

## 不支持

- 不能点、没有悬停说明：说明由所在的行写。
