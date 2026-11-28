---
标签: [state:local]
---

# StatsSettingsDraft

w00053 t06 第 1 轮静态稿：设置窗口里的“统计”页内容区。一组“数据”里一行“清除全部统计数据”（`SettingsActionRow` 加危险按钮），点了弹 `AlertDialog` 确认，确认后行下写“已清除”。不接统计的接口。

```ts
type Props = {
    /** 画哪一步；默认 "idle"。 */
    step?: "idle" | "confirm" | "done";
};
```

没有 emits、slots、expose。
