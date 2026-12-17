---
标签: [state:inject]
---

# WatchdogCapsule

顶栏的值守胶囊。胶囊本身说明当前状态：有未结告警时是赭色的“N 待结单”，全部结单后变成绿色的“值守安全”，QQ 通道断开时是“通道异常”。点开是值守面板：概况、告警单与结单按钮。列表一次只给最近 20 张，超出时胶囊上的数按值守状态报；“全部结单”结掉所有未结告警，不只列出来的这些。

## 数据

```ts
interface Props {
    /** 后端没有值守插件时为 null，胶囊显示“未值守”且打不开。 */
    status: WatchdogStatusView | null;
    /** 本次打开以来的告警单，已结的淡显。 */
    tickets: ReadonlyArray<Ticket>;
    /** 现在时刻（毫秒），算“几分钟前”。 */
    now: number;
}
type Emits = {
    resolve: [ids: string[] | "all"];
    refresh: [];
    /** 面板刚打开；上次结掉的单子可以清掉了。 */
    opened: [];
};
```

胶囊带 `data-cosmos-watchdog="<absent|pending|clear|degraded>"`；面板带 `data-cosmos-watchdog-panel`，每张单带 `data-cosmos-ticket="<id>"` 与 `data-resolved`。

## 隐藏通道理由

`state:inject`：读翻译端口。
