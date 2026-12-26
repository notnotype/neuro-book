---
标签: [state:external, state:inject]
别名: ["版本正文", "版本对照"]
---

# VersionText

一个版本的正文，或它与现在的对照。用在 [`VersionWindow`](VersionWindow.md) 的右栏。

- **对照**（`mode: "compare"`）：按段列。没变的连续几段收成一行“N 段没有变”，点开就展开；改了的段先写那时的、紧接着写现在的，段里改了的字另加底色，那时的再加删除线。长段里很长的一截没变的字收成“…”，点开看全。完全一样时写“与现在一样”。
- **只看这一版**（`mode: "read"`）：整篇正文，不显示开头的 YAML 头。

```ts
interface Props {
    /** 这一版的全文。 */
    version: string;
    /** 现在的全文。 */
    now: string;
    mode: "compare" | "read";
}
```

## 状态来源

- `state:external`：内容由 props 给；组件只记哪些没变的段被展开了，换了内容就清掉。
