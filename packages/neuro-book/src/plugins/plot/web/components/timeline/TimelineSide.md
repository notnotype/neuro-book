---
标签: []
别名: ["时间轴右栏", "Timeline side panel"]
---

# TimelineSide

时间轴的右栏：“这一拍”“没落格”“对不上”三段，后两段带数。

- 没落格的按原因分组：打架、历法里没有、只有先后、只有原话、没写时间、没排先后、设想。没写时间的写它在哪两拍之间；只有原话的把原话写出来。除了打架、没排先后与设想，每条旁边都有“写时间”。
- 对不上的每条写是什么问题，点开在中间对账。
- 一段里什么都没有时写一句。

## 数据

```ts
type TimelineSideProps = {desk: TimelineDesk; jumps: TimelineJumps};
```

停在哪一段记在 `desk.state.side`。没有事件。
