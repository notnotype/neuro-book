---
标签: [state:local]
---

# TelemetrySettingsDraft

w00053 t07 第 1 轮静态稿：设置窗口里 `nbook.telemetry` 的“隐私”页内容区。“数据发送”一组：基础统计、在线心跳、使用统计三个开关（后两个缩进、总开关关时不可用）与“最近一次发送”；“发送内容”一组：下一份将要发送的内容（点“查看”展开 JSON 全文，可复制），页底“查看完整说明”“隐私政策”。

```ts
type Props = {
    anonymous?: boolean;               // 默认 true
    heartbeat?: boolean;               // 默认 true
    usage?: boolean;                   // 默认 false
    build?: "release" | "dev";         // 默认 "release"
    next?: "pending" | "sent" | "none"; // 默认 "pending"
    expanded?: boolean;                // 默认 false
};
```

没有 emits、slots、expose。
